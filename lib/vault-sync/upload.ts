// Sharing programme PR 4.3: sends one saved vault as the person's newest cloud copy. It works on the encrypted file on disk and needs neither the
// open vault nor its key, so it runs beside the person's work and can go on after the vault is locked. One upload at a time (the caller's lock).
// It never sends over a copy this computer does not know: the server refuses that, and this asks first.
import { piecePath, piecesOf } from "./limits";
import { copyKey, manifestHash, openPiece, sliceHash, sliceOf, wrapPiece } from "./pieces";
import type { SyncErrorCode, VaultCopy, VaultHead } from "./protocol";
import type { CloudRecord, RecordStore } from "./record";

export class SyncError extends Error { constructor(public code: SyncErrorCode | "NETWORK" | "EXISTS" | "MISSING") { super(code); } }
export type SyncTransport = {
  head(): Promise<VaultHead>; share(version: string): Promise<Uint8Array>;
  begin(expected: number, chunks: number, bytes: number): Promise<string>; advance(version: string, expected: number, manifest: string): Promise<number>; tidy(): Promise<number>; drop(all: boolean): Promise<number>;
  put(path: string, bytes: Uint8Array<ArrayBuffer>): Promise<void>; get(path: string): Promise<Uint8Array<ArrayBuffer>>; remove(paths: string[]): Promise<void>;
};
export type Snapshot = { name: string; generation: string; file: Blob };
export type UploadResult =
  | { state: "sent" | "current"; sequence: number }
  /** Another computer saved a copy this one has not seen. */
  | { state: "behind"; newest: VaultCopy }
  /** The person deleted their cloud copy. Nothing is sent until they ask for one again. */
  | { state: "deleted" }
  /** Copies are not allowed here now (licence, the Owner's setting, or this computer). */
  | { state: "off" } | { state: "signin" }
  /** The saved vault is no longer on disk: a newer one took its place. */
  | { state: "gone" } | { state: "stopped" } | { state: "full" }
  /** The connection failed; what arrived is remembered. */
  | { state: "later" };
export type UploadDeps = { transport: SyncTransport; record: RecordStore; scope: string; tenantId: string; userId: string; signal: AbortSignal;
  wait?: (ms: number) => Promise<void>; progress?: (done: number, total: number) => void };

const TRIES = 4, FRESH_STARTS = 2, REMEMBER_EVERY = 4, REMOVE_AT_ONCE = 100;
const newestOf = (h: VaultHead) => h.copies.find(c => c.sequence === h.sequence) ?? null;
class Stop extends Error { constructor(public result: UploadResult) { super(result.state); } }
/** Deletes the pieces of copies the server no longer keeps. They take room until then, and only a computer of the person can do it. */
export async function cleanUp(t: Pick<SyncTransport, "remove" | "tidy">, head: VaultHead, tenantId: string, userId: string, again: <T>(ask: () => Promise<T>) => Promise<T> = ask => ask()): Promise<void> {
  if (!head.replaced.length) return;
  for (const r of head.replaced) { const all = Array.from({ length: r.chunks }, (_, n) => piecePath(tenantId, userId, r.version, n)); for (let i = 0; i < all.length; i += REMOVE_AT_ONCE) await again(() => t.remove(all.slice(i, i + REMOVE_AT_ONCE))); }
  await again(() => t.tidy());
}

/**
 * After a new passphrase the copies from before still open with the earlier one. They go once the newest copy is the one this computer sent since: the
 * server then gives nobody its half of their key. What a lost connection stops is done after the next upload or unlock.
 */
export async function purgeOlder(t: Pick<SyncTransport, "head" | "drop" | "remove" | "tidy">, record: RecordStore, tenantId: string, userId: string, again: <T>(ask: () => Promise<T>) => Promise<T> = ask => ask()): Promise<boolean> {
  const r = await record.read(); if (r.purge === null || !r.sent || !r.agreed || BigInt(r.sent.generation) < BigInt(r.purge)) return false;
  const head = await again(() => t.head()); if (newestOf(head)?.version !== r.agreed.version) return false;
  await again(() => t.drop(false)); await record.update(x => x.purge === r.purge ? { ...x, purge: null } : x);
  await cleanUp(t, await again(() => t.head()), tenantId, userId, again); return true;
}

export async function upload(snapshot: Snapshot, d: UploadDeps): Promise<UploadResult> {
  const { transport: t, record } = d, wait = d.wait ?? (ms => new Promise<void>(r => setTimeout(r, ms)));
  const going = () => { if (d.signal.aborted) throw new Stop({ state: "stopped" }); };
  /** A connection that fails for a moment costs seconds, not the upload. Anything the server decided is not asked again. */
  const again = async <T>(ask: () => Promise<T>): Promise<T> => {
    for (let n = 1; ; n++) { going(); try { return await ask(); } catch (e) { if (!(e instanceof SyncError && e.code === "NETWORK") || n >= TRIES) throw e; await wait(500 * 2 ** n); } }
  };
  const clean = (head: VaultHead) => cleanUp(t, head, d.tenantId, d.userId, again);
  const purge = () => purgeOlder(t, record, d.tenantId, d.userId, again).catch(() => false);
  const agree = (version: string, sequence: number, p: { snapshot: string; generation: string }) => record.update(r => ({ ...r, agreed: { version, sequence }, sent: { snapshot: p.snapshot, generation: p.generation }, pending: null, behind: null, restart: null }));

  /** What the server has now, against what this computer knows. */
  const look = async (): Promise<{ head: VaultHead; known: CloudRecord }> => {
    const head = await again(() => t.head()), newest = newestOf(head); let known = await record.read();
    // The answer to the last step of an earlier upload was lost: the copy is ours.
    if (known.pending && newest?.version === known.pending.version) known = await agree(newest.version, newest.sequence, known.pending);
    if (!head.ready) throw new Stop({ state: "off" });
    if (head.sequence > 0 && !newest && known.restart !== head.sequence) throw new Stop({ state: "deleted" });
    if (newest && known.agreed?.version !== newest.version) throw new Stop({ state: "behind", newest });
    return { head, known };
  };

  const send = async (fresh: boolean): Promise<UploadResult | "again"> => {
    const { head, known } = await look(), { chunks, stored } = piecesOf(snapshot.file.size);
    if (known.sent?.snapshot === snapshot.name) { await purge(); return { state: "current", sequence: head.sequence }; }
    let version = "", done = 0; const p = known.pending;
    if (!fresh && p && p.snapshot === snapshot.name && p.bytes === snapshot.file.size && p.expected === head.sequence) { version = p.version; done = Math.min(p.done, chunks); }
    else {
      const reserve = () => again(() => t.begin(head.sequence, chunks, stored));
      version = await reserve().catch(async e => { if (!(e instanceof SyncError && e.code === "FULL")) throw e; await clean(head); return reserve(); });
      await record.update(r => ({ ...r, pending: { version, expected: head.sequence, snapshot: snapshot.name, generation: snapshot.generation, bytes: snapshot.file.size, done: 0 } }));
    }
    const copy = { version, count: chunks }, key = await copyKey(await again(() => t.share(version)), version, d.scope), hashes: string[] = [];
    for (let n = 0; n < chunks; n++) {
      going(); const slice = await sliceOf(snapshot.file, n).catch(() => { throw new Stop({ state: "gone" }); }); hashes.push(await sliceHash(slice));
      if (n >= done) {
        const path = piecePath(d.tenantId, d.userId, version, n), piece = await wrapPiece(key, copy, n, slice);
        try { await again(() => t.put(path, piece)); }
        catch (e) {
          if (!(e instanceof SyncError && e.code === "EXISTS")) throw e;
          // It may be ours, with the answer lost. Only what opens to the same bytes counts.
          const there = await openPiece(key, copy, n, await again(() => t.get(path)));
          if (!there || there.length !== slice.length || there.some((b, i) => b !== slice[i])) return "again";
        }
        if ((n + 1) % REMEMBER_EVERY === 0 || n + 1 === chunks) await record.update(r => r.pending?.version === version ? { ...r, pending: { ...r.pending, done: n + 1 } } : r);
      }
      d.progress?.(n + 1, chunks);
    }
    const manifest = await manifestHash(snapshot.file.size, hashes); going();
    const sequence = await again(() => t.advance(version, head.sequence, manifest));
    await agree(version, sequence, { snapshot: snapshot.name, generation: snapshot.generation });
    // The copy is safe; what follows only makes room, and the next upload does it again if it fails here.
    if (!await purge()) await again(() => t.head()).then(clean).catch(() => undefined);
    return { state: "sent", sequence };
  };

  for (let start = 0; ; start++) {
    try { const r = await send(start > 0); if (r !== "again") return r; if (start >= FRESH_STARTS) return { state: "later" }; }
    catch (e) {
      if (e instanceof Stop) return e.result;
      if (d.signal.aborted) return { state: "stopped" };
      if (!(e instanceof SyncError)) throw e;
      if (e.code === "NETWORK" || e.code === "LIMIT") return { state: "later" };
      if (e.code === "OFF") return { state: "off" };
      if (e.code === "SIGNIN") return { state: "signin" };
      if (e.code === "FULL") return { state: "full" };
      // ACCESS, CONFLICT, INCOMPLETE, MISSING: this upload is over (another computer saved first, or one was removed). `look` says what to do now.
      if (start >= FRESH_STARTS) return { state: "later" };
    }
  }
}
