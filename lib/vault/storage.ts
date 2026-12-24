// Chromium File System Access async iteration is not yet in TypeScript DOM.
declare global { interface FileSystemDirectoryHandle { entries(): AsyncIterableIterator<[string, FileSystemHandle]>; } }
import { decrypt, digest, encrypt, type Key } from "./crypto";
import { VaultError, type Scope, type StorageStatus } from "./protocol";
import { msg } from "../i18n/core";
export type Head = { format: 1; current: string; previous: string | null; sequence: string; savedAt: string };
const validName = (name: unknown): name is string => typeof name === "string" && /^snapshot-[0-9a-f-]{36}\.enc$/.test(name);
const VAULTS_DIR = "rebatehq-vaults", LEGACY_VAULTS_DIR = "margindesk-vaults";
const isNotFound = (e: unknown) => e instanceof DOMException && e.name === "NotFoundError";
const child = async (parent: FileSystemDirectoryHandle, name: string) => {
  try { return await parent.getDirectoryHandle(name); } catch (e) { if (isNotFound(e)) return null; throw e; }
};
/** Chromium cannot rename OPFS directories, so a vault saved before the RebateHQ rename stays in the legacy folder and is never copied; new vaults go in the new one. */
export async function openVaultDirectory(root: FileSystemDirectoryHandle, name: string) {
  const current = await child(root, VAULTS_DIR);
  const own = current && await child(current, name);
  if (own) return own;
  const legacy = await child(root, LEGACY_VAULTS_DIR);
  const old = legacy && await child(legacy, name);
  if (old) return old;
  return (current ?? await root.getDirectoryHandle(VAULTS_DIR, { create: true })).getDirectoryHandle(name, { create: true });
}
export class VaultStorage {
  activeHead: Head | null = null;
  /** PR 4.3: the snapshot a cloud copy is being made of. Saves leave its file alone until the upload has ended. */
  sending: string | null = null;
  constructor(public directory: FileSystemDirectoryHandle, public scope: string) {}
  static async open(scope: Scope) {
    if (!/^[a-zA-Z0-9-]{1,80}$/.test(scope.userId) || !/^[a-zA-Z0-9-]{1,80}$/.test(scope.tenantId)) throw new VaultError("SCOPE", msg("vault.storage.aSignedInWorkspace"));
    const name = await digest(JSON.stringify([scope.userId, scope.tenantId]));
    return new VaultStorage(await openVaultDirectory(await navigator.storage.getDirectory(), name), name);
  }
  async readHead(name = "head.json"): Promise<Head | null> {
    try {
      const file = await (await this.directory.getFileHandle(name)).getFile();
      if (file.size > 4096) throw new Error("head");
      const head: Head = JSON.parse(await file.text());
      if (head.format !== 1 || !validName(head.current) || (head.previous !== null && !validName(head.previous)) || !/^\d{1,18}$/.test(head.sequence) || typeof head.savedAt !== "string") throw new Error("head");
      return head;
    } catch (e) { if (e instanceof DOMException && e.name === "NotFoundError") return null; throw new VaultError("MANIFEST", msg("vault.storage.theVaultPointerIs")); }
  }
  async candidates() {
    let head: Head | null = null, backup: Head | null = null;
    try { head = await this.readHead(); } catch { /* fallback is explicit and reported */ }
    try { backup = await this.readHead("head.previous.json"); } catch { /* never trust invalid pointers */ }
    const candidates: Array<{ name: string; sequence: string | null; recovered: boolean; savedAt: string | null }> = [];
    if (head) candidates.push({ name: head.current, sequence: head.sequence, recovered: false, savedAt: head.savedAt });
    if (head?.previous) candidates.push({ name: head.previous, sequence: null, recovered: true, savedAt: backup?.current === head.previous ? backup.savedAt : null });
    if (backup && (!head || head.previous)) candidates.push({ name: backup.current, sequence: backup.sequence, recovered: true, savedAt: backup.savedAt });
    return candidates.filter((v, i, a) => a.findIndex(x => x.name === v.name) === i);
  }
  async exists() {
    for await (const [name, entry] of this.directory.entries()) if (entry.kind === "file" && (validName(name) || name === "head.json")) return true;
    return false;
  }
  async publish(bytes: Uint8Array, key: Key, sequence: string, verify?: { passphrase: string; code?: string }): Promise<Head> {
    let old: Head | null = this.activeHead;
    if (!old) try { old = await this.readHead(); } catch { old = await this.readHead("head.previous.json"); }
    const name = `snapshot-${crypto.randomUUID()}.enc`;
    const handle = await this.directory.getFileHandle(name, { create: true });
    // createWritable commits an atomic replacement at close. Never edit a live
    // snapshot in place; old pointers remain valid if any earlier write fails.
    const head: Head = { format: 1, current: name, previous: verify ? null : old?.current || null, sequence, savedAt: new Date().toISOString() };
    try {
      await encrypt(bytes, await handle.createWritable(), key, this.scope, sequence);
      if (verify) {
        // Verify the sealed file before switching pointers. No second full
        // plaintext snapshot is required, even for the largest vaults.
        const file = await handle.getFile();
        await decrypt(file, verify.passphrase, this.scope, false, true);
        if (verify.code) await decrypt(file, verify.code, this.scope, true, true);
      } else if (old) await this.writeJson("head.previous.json", old);
      await this.writeJson("head.json", head);
    } catch (error) {
      // Remove only this unpublished attempt. In particular an initial failed
      // creation must not strand an empty pointer that blocks a safe retry.
      let current: Head | null = null;
      try { current = await this.readHead(); } catch { /* old snapshot is untouched */ }
      if (current?.current !== name) {
        await this.directory.removeEntry(name).catch(() => undefined);
        if (!old && !current) await this.directory.removeEntry("head.json").catch(() => undefined);
      }
      throw error;
    }
    this.activeHead = head;
    // Retention is bounded. Cleanup failure is not a failed durable commit.
    const keep = new Set([head.current, head.previous, old?.previous]);
    try { for await (const [file, entry] of this.directory.entries()) if (entry.kind === "file" && validName(file) && !keep.has(file) && file !== this.sending) await this.directory.removeEntry(file); } catch { /* retry on next save */ }
    return head;
  }
  /**
   * PR 4.3: a save needs the room of the snapshot that is kept for an upload. Only a snapshot that no pointer names may go: often the one being
   * sent is the newest saved vault itself, and until the next save has succeeded it is all the person has. False: nothing was deleted.
   */
  async discard(name: string): Promise<boolean> {
    const named = new Set([this.activeHead?.current, this.activeHead?.previous]);
    // A pointer that cannot be read may name it.
    for (const file of ["head.json", "head.previous.json"]) try { const h = await this.readHead(file); named.add(h?.current); named.add(h?.previous); } catch { return false; }
    if (!validName(name) || named.has(name)) return false;
    try { await this.directory.removeEntry(name); return true; } catch { return false; }
  }
  private async writeJson(name: string, value: Head) {
    const stream = await (await this.directory.getFileHandle(name, { create: true })).createWritable();
    try { await stream.write(JSON.stringify(value)); await stream.close(); } catch (e) { await stream.abort(); throw e; }
  }
  /** "Start again on this device" (audit B-3): remove this vault's snapshots and pointers. The caller holds the vault lease. */
  async clear() {
    const names: string[] = [];
    for await (const [name, entry] of this.directory.entries()) if (entry.kind === "file") names.push(name);
    for (const name of names) await this.directory.removeEntry(name);
    this.activeHead = null;
  }
  /** After a passphrase change (audit B-3): keep only the snapshot written with the new key, so the old passphrase opens nothing here. */
  async dropOlder() {
    const head = this.activeHead;
    if (!head) throw new Error("head");
    const only: Head = { ...head, previous: null };
    await this.writeJson("head.json", only);
    this.activeHead = only;
    await this.directory.removeEntry("head.previous.json").catch(e => { if (!isNotFound(e)) throw e; });
    const names: string[] = [];
    for await (const [name, entry] of this.directory.entries()) if (entry.kind === "file" && validName(name) && name !== head.current) names.push(name);
    for (const name of names) await this.directory.removeEntry(name);
  }
  async file(name: string) { if (!validName(name)) throw new Error("snapshot name"); return (await this.directory.getFileHandle(name)).getFile(); }
}
export async function storageStatus(): Promise<StorageStatus> {
  const persistent = await navigator.storage.persisted();
  let bytes = 0, files = 0;
  async function count(directory: FileSystemDirectoryHandle) { for await (const [, entry] of directory.entries()) { if (entry.kind === "directory") await count(entry as FileSystemDirectoryHandle); else { bytes += (await (entry as FileSystemFileHandle).getFile()).size; files++; } } }
  await count(await navigator.storage.getDirectory());
  const estimate = await navigator.storage.estimate();
  return { persistent, usage: String(estimate.usage || 0), quota: String(estimate.quota || 0), namedOpfsBytes: String(bytes), files: String(files) };
}
/** PR 4.7: is any vault kept in this browser? For a page where no vault can run. */
export async function vaultHere(): Promise<boolean> {
  try {
    const root = await navigator.storage.getDirectory();
    for (const name of [VAULTS_DIR, LEGACY_VAULTS_DIR]) {
      const all = await root.getDirectoryHandle(name).catch(() => null); if (!all) continue;
      for await (const h of (all as unknown as { values(): AsyncIterable<FileSystemHandle> }).values()) if (h.kind === "directory" && await (h as FileSystemDirectoryHandle).getFileHandle("head.json").then(() => true, () => false)) return true;
    }
  } catch { /* no such storage */ }
  return false;
}
