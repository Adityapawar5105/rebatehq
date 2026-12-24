// Sharing programme PR 4.4: brings the person's newest cloud copy to a computer that has no vault. It ends with the same encrypted file the other
// computer saved; opening it (with the passphrase or the recovery code) is the restore that a backup file goes through. The pieces go to disk as they
// arrive, so a vault of 512 MiB is never held in memory, and after a broken connection or a reload it goes on where it was.
import { PIECE_BYTES, PIECE_EXTRA, piecePath } from "./limits";
import { copyKey, manifestHash, openPiece, sliceHash } from "./pieces";
import type { VaultCopy, VaultHead } from "./protocol";
import type { RecordStore } from "./record";
import { SyncError, type SyncTransport } from "./upload";

/** The file the slices are written into. `write` returns once the slice is really on disk. */
export type Part = { read(n: number): Promise<Uint8Array<ArrayBuffer> | null>; write(n: number, slice: Uint8Array<ArrayBuffer>): Promise<void>; clear(): Promise<void> };
export type DownloadResult =
  /** The whole copy is in the part file and is the one the server names. */
  | { state: "ready"; copy: VaultCopy; bytes: number }
  | { state: "none" } | { state: "off" } | { state: "signin" } | { state: "stopped" }
  /** This computer has no room for it. */
  | { state: "full" }
  /** What the server holds is not the copy that was saved. Trying again does not help. */
  | { state: "damaged"; version: string | null }
  /** The connection failed; what arrived stays on disk. */
  | { state: "later" };
export type DownloadDeps = { transport: Pick<SyncTransport, "head" | "share" | "get">; record: RecordStore; part: Part; scope: string; tenantId: string; userId: string; signal: AbortSignal;
  wait?: (ms: number) => Promise<void>; progress?: (done: number, total: number) => void };

const TRIES = 4, REMEMBER_EVERY = 4, ROUNDS = 4, NEWER = 2;
class Stop extends Error { constructor(public result: DownloadResult) { super(result.state); } }
export const newestOf = (h: VaultHead): VaultCopy | null => h.copies.find(c => c.sequence === h.sequence) ?? null;
/** The size of the encrypted vault itself: what is stored, without what the second layer adds to each piece. Null when the numbers cannot be true. */
export function vaultBytes(c: Pick<VaultCopy, "chunks" | "bytes">): number | null { const n = c.bytes - c.chunks * PIECE_EXTRA; return n > (c.chunks - 1) * PIECE_BYTES && n <= c.chunks * PIECE_BYTES ? n : null; }

export async function download(d: DownloadDeps): Promise<DownloadResult> {
  const { transport: t, record, part } = d, wait = d.wait ?? (ms => new Promise<void>(r => setTimeout(r, ms)));
  const going = () => { if (d.signal.aborted) throw new Stop({ state: "stopped" }); };
  const again = async <T>(ask: () => Promise<T>): Promise<T> => {
    for (let n = 1; ; n++) { going(); try { return await ask(); } catch (e) { if (!(e instanceof SyncError && e.code === "NETWORK") || n >= TRIES) throw e; await wait(500 * 2 ** n); } }
  };
  const look = async (): Promise<VaultCopy> => { const h = await again(() => t.head()), c = newestOf(h); if (!h.ready) throw new Stop({ state: "off" }); if (!c) throw new Stop({ state: "none" }); last = c; return c; };
  /** The copy that was asked for last: a damaged one is named, so that nobody takes a later, good one for it. */
  let last: VaultCopy | null = null; const damaged = (): DownloadResult => ({ state: "damaged", version: last?.version ?? null });
  const forget = async () => { await part.clear(); await record.update(r => ({ ...r, fetching: null })); };

  /** One go at one copy. `null`: what was on disk from an earlier try was not this copy; it is gone now. */
  const fetchCopy = async (copy: VaultCopy): Promise<DownloadResult | null> => {
    const bytes = vaultBytes(copy); if (bytes === null) return damaged();
    let done = 0; const before = (await record.read()).fetching;
    if (before?.version === copy.version) done = Math.min(before.done, copy.chunks);
    else { await part.clear(); await record.update(r => ({ ...r, fetching: { version: copy.version, done: 0 } })); }
    const resumed = done > 0, key = await copyKey(await again(() => t.share(copy.version)), copy.version, d.scope), c = { version: copy.version, count: copy.chunks }, hashes: string[] = [];
    for (let n = 0; n < copy.chunks; n++) {
      going(); const size = n < copy.chunks - 1 ? PIECE_BYTES : bytes - n * PIECE_BYTES;
      // What is on disk is hashed again: the record says how far it came, never that it is right.
      let slice = n < done ? await part.read(n) : null; if (n < done && slice?.length !== size) { await forget(); return null; }
      if (!slice) {
        slice = await openPiece(key, c, n, await again(() => t.get(piecePath(d.tenantId, d.userId, copy.version, n))));
        if (slice?.length !== size) return damaged();
        await part.write(n, slice);
        if ((n + 1) % REMEMBER_EVERY === 0 || n + 1 === copy.chunks) await record.update(r => r.fetching?.version === copy.version ? { ...r, fetching: { version: copy.version, done: n + 1 } } : r);
      }
      hashes.push(await sliceHash(slice)); d.progress?.(n + 1, copy.chunks);
    }
    if (await manifestHash(bytes, hashes) === copy.manifestHash) return { state: "ready", copy, bytes };
    await forget(); return resumed ? null : damaged();
  };

  let newer = 0;
  for (let round = 0; ; round++) {
    try {
      const copy = await look(), r = await fetchCopy(copy);
      if (r === null) { if (round >= ROUNDS) return { state: "later" }; continue; }
      // Another computer may have saved while this ran: the person gets the newest. One that saves all the time must not keep them waiting for ever.
      if (r.state === "ready" && newer < NEWER && (await look()).version !== copy.version) { newer++; continue; }
      if (r.state === "damaged") { if ((await look()).version !== copy.version && round < ROUNDS) continue; await forget(); }
      return r;
    } catch (e) {
      if (e instanceof Stop) return e.result;
      if (d.signal.aborted) return { state: "stopped" };
      if (e instanceof DOMException && e.name === "QuotaExceededError") { await forget().catch(() => undefined); return { state: "full" }; }
      if (!(e instanceof SyncError)) throw e;
      if (e.code === "NETWORK" || e.code === "LIMIT") return { state: "later" };
      if (e.code === "OFF") return { state: "off" };
      if (e.code === "SIGNIN") return { state: "signin" };
      // MISSING or ACCESS: replaced by newer copies while it was fetched, or this computer lost its access. The next look says which.
      if (round >= ROUNDS) return e.code === "MISSING" ? damaged() : { state: "off" };
    }
  }
}
