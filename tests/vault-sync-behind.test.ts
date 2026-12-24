// Sharing programme PR 4.5: one computer writes at a time. When a computer is behind, what it then refuses, and how that ends.
import "./helpers/locks";
import test from "node:test";
import assert from "node:assert/strict";
import { ACTIONS } from "../lib/roles/access";
import { dispatch } from "../lib/vault/dispatch";
import { VaultService } from "../lib/vault/service";
import type { Action } from "../lib/vault/protocol";
import { checkBehind, newerCopy } from "../lib/vault-sync/behind";
import { isOwnChange } from "../lib/vault-sync/own";
import type { VaultHead } from "../lib/vault-sync/protocol";
import { EMPTY_RECORD, recordFile, type CloudRecord } from "../lib/vault-sync/record";
import { SyncError } from "../lib/vault-sync/upload";

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`, savedAt = "2026-12-24T04:00:00.000Z";
const head = (n: number, over: Partial<VaultHead> = {}): VaultHead => ({ ready: true, sequence: n, replaced: [], copies: n ? [{ version: id(n), sequence: n, chunks: 1, bytes: 100, manifestHash: "0".repeat(64), deviceId: id(99), savedAt }] : [], ...over });
const on: CloudRecord = { ...EMPTY_RECORD, on: true }, agreed = (n: number) => ({ version: id(n), sequence: n }), newer = (n: number) => ({ ...agreed(n), savedAt, bytes: 72 });
const memory = (r: CloudRecord) => { const m = { now: r, writes: 0, store: { read: async () => m.now, update: async (change: (r: CloudRecord) => CloudRecord) => { m.writes++; return m.now = change(m.now); } } }; return m; };

test("behind means: the newest copy is not the one this vault agrees with", () => {
  assert.deepEqual(newerCopy(head(3), { ...on, agreed: agreed(2) }), newer(3)); assert.deepEqual(newerCopy(head(3), on), newer(3), "a computer that knows nothing never goes first");
  assert.equal(newerCopy(head(2), { ...on, agreed: agreed(2) }), null); assert.equal(newerCopy(head(2), { ...on, agreed: agreed(3) }), null, "an old answer");
  assert.equal(newerCopy(head(3), { ...on, agreed: agreed(2), pending: { version: id(3), expected: 2, snapshot: "s", generation: "1", bytes: 1, done: 1 } }), null, "our own copy, with the answer lost");
  for (const h of [head(3, { ready: false }), head(0), head(4, { copies: [] })]) assert.equal(newerCopy(h, { ...on, agreed: agreed(2) }), null, "off, none and deleted leave nothing to wait for");
  assert.equal(newerCopy(head(3), { ...EMPTY_RECORD, agreed: agreed(2) }), null, "someone who keeps no copy is never behind");
});

test("known to be behind, a computer stays so without a connection; the server's no lifts it; an upload that finished meanwhile wins", async () => {
  const m = memory({ ...on, agreed: agreed(2) }); assert.deepEqual(await checkBehind({ head: async () => head(3) }, m.store), newer(3)); assert.deepEqual(m.now.behind, newer(3)); const writes = m.writes;
  assert.deepEqual(await checkBehind({ head: async () => head(3) }, m.store), newer(3)); assert.equal(m.writes, writes, "the same answer writes nothing");
  for (const code of ["NETWORK", "LIMIT", "SIGNIN", "ACCESS"] as const) assert.deepEqual(await checkBehind({ head: async () => { throw new SyncError(code); } }, m.store), newer(3), code);
  assert.equal(await checkBehind({ head: async () => { throw new SyncError("OFF"); } }, m.store), null); assert.equal(m.now.behind, null);
  await checkBehind({ head: async () => head(3) }, m.store); assert.equal(await checkBehind({ head: async () => head(5, { copies: [] }) }, m.store), null, "deleted");
  const race = memory({ ...on, agreed: agreed(2) }); assert.equal(await checkBehind({ head: async () => { race.now = { ...race.now, agreed: agreed(4) }; return head(3); } }, race.store), null); assert.equal(race.now.behind, null);
  let asked = 0; assert.equal(await checkBehind({ head: async () => { asked++; return head(3); } }, memory(EMPTY_RECORD).store), null); assert.equal(asked, 0, "off means no request");
});

/** Just enough of a folder for the record. */
function folder() { const files = new Map<string, string>(); return { files, getFileHandle: async (name: string, o?: { create?: boolean }) => { if (!files.has(name) && !o?.create) throw new DOMException("none", "NotFoundError"); return { getFile: async () => new Blob([files.get(name) ?? ""]), createWritable: async () => { let text = ""; return { write: async (x: string) => { text += x; }, close: async () => { files.set(name, text); }, abort: async () => undefined }; } }; } } as never as FileSystemDirectoryHandle; }

test("a record that is replaced while it is read is read again, never taken for an empty one", async () => {
  const directory = folder(), scope = crypto.randomUUID(), store = recordFile(directory, scope); await store.update(r => ({ ...r, on: true, behind: newer(3) }));
  const real = (directory as any).getFileHandle; let broken = 1; (directory as any).getFileHandle = async (n: string, o?: { create?: boolean }) => { const h = await real(n, o); return { ...h, getFile: async () => { if (broken-- > 0) throw new DOMException("changed", "NotReadableError"); return h.getFile(); } }; };
  assert.deepEqual((await store.read()).behind, newer(3)); (directory as any).getFileHandle = real; assert.deepEqual(await recordFile(folder(), scope).read(), EMPTY_RECORD, "none is none");
});

test("a computer that is behind refuses every change of the person's, in plain words, and nothing else", async () => {
  const directory = folder(), scope = crypto.randomUUID(), store = recordFile(directory, scope), s = new VaultService(() => undefined) as any; s.storage = { directory, scope }; s.engine = {};
  const refused = async (a: Action) => await s.behindGuard(a).then(() => false, (e: any) => { assert.equal(e.code, "BEHIND"); return true; });
  assert.equal(await refused("guardSet"), false, "without a record"); await store.update(r => ({ ...r, on: true, behind: newer(3) }));
  for (const a of Object.keys(ACTIONS) as Action[]) assert.equal(await refused(a), isOwnChange(a), a);
  for (const a of ["backupExport", "backupSaved", "cloudNewer", "cloudFile", "cloudTake", "cloudKeep", "lock", "relaySync", "quoteGet"] as Action[]) assert.equal(await refused(a), false, a + " is the way out, or not theirs");
  s.guard = s.sharedGuard = async () => undefined; s.licenceGuard = s.demoGuard = () => undefined; let ran = 0; s.noteSet = async () => { ran++; };
  const note = () => dispatch(s, { id: "1", action: "noteSet", data: {} } as never, { signal: () => new AbortController().signal, progress: () => undefined }); await assert.rejects(note(), (e: any) => e.code === "BEHIND"); assert.equal(ran, 0);
  await store.update(r => ({ ...r, on: false })); assert.equal(await refused("guardSet"), false, "copies switched off here"); await store.update(r => ({ ...r, on: true, behind: null })); assert.equal(await refused("guardSet"), false);
});

test("saving the vault as a file without the backup right: only while a newer copy would replace changes that are in no copy", async () => {
  const directory = folder(), scope = crypto.randomUUID(), store = recordFile(directory, scope), s = new VaultService(() => undefined) as any; s.storage = { directory, scope }; const why: string[] = []; s.backupExport = async (w: string) => { why.push(w); return {}; };
  const code = () => s.cloudFile().then(() => "file", (e: any) => e.code), set = (r: Partial<CloudRecord>) => store.update(() => ({ ...on, ...r })); await set({ behind: newer(3), edit: "2" }); assert.equal(await code(), "LOCKED"); s.engine = {};
  for (const r of [{}, { edit: "2" }, { behind: newer(3) }, { behind: newer(3), edit: "2", sent: { snapshot: "s", generation: "2" } }, { on: false, behind: newer(3), edit: "2" }]) { await set(r); assert.equal(await code(), "FORBIDDEN", JSON.stringify(r)); }
  assert.deepEqual(why, []); await set({ behind: newer(3), edit: "2", sent: { snapshot: "s", generation: "1" } }); assert.equal(await code(), "file"); assert.deepEqual(why, ["backup.cloud_kept"], "with its own line in the log");
});
