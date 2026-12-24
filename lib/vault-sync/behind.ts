// Sharing programme PR 4.5: one computer writes at a time. A computer is behind when the person's newest cloud copy is not the one its vault agrees
// with. It then shows everything and refuses the person's own changes, until it has the newer copy. This file only compares and remembers.
import { newestOf, vaultBytes } from "./download";
import type { VaultCopy, VaultHead } from "./protocol";
import type { CloudRecord, RecordStore } from "./record";
import { SyncError, type SyncTransport } from "./upload";

export type Newer = NonNullable<CloudRecord["behind"]>;
/** What a computer remembers of a newer copy. */
export const newer = (c: VaultCopy): Newer => ({ version: c.version, sequence: c.sequence, savedAt: c.savedAt, bytes: vaultBytes(c) ?? 0 });
/** The copy this vault has to take first, or null. "Off", "no copy" and "deleted" are null too: read-only always has a way out. */
export function newerCopy(head: VaultHead, r: CloudRecord): Newer | null {
  const c = head.ready ? newestOf(head) : null;
  // Our own upload whose last answer was lost, or one that finished while this question was on its way.
  if (!c || !r.on || c.version === r.agreed?.version || c.version === r.pending?.version || (r.agreed && r.agreed.sequence > c.sequence)) return null;
  return newer(c);
}
/** Asks the server and notes the answer. Without one, what was known stays: a computer known to be behind is not let on by a lost connection. */
export async function checkBehind(transport: Pick<SyncTransport, "head">, record: RecordStore): Promise<Newer | null> {
  const known = await record.read(); if (!known.on) return null;
  let head: VaultHead | null;
  try { head = await transport.head(); }
  catch (e) { if (!(e instanceof SyncError)) throw e; if (e.code !== "OFF") return known.behind; head = null; }
  const same = (r: CloudRecord, next: Newer | null) => r.behind?.version === next?.version;
  const next = head && newerCopy(head, known); if (same(known, next)) return next;
  // Compared again with what the record says now: an upload may have finished in between.
  return (await record.update(r => { const now = head && newerCopy(head, r); return same(r, now) ? r : { ...r, behind: now }; })).behind;
}
