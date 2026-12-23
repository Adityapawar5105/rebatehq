// Sharing programme PR 3.5: what the vault of a person who sends the team's data keeps about it. The team's copy (shared_pack_rows, described
// by shared_published) is the last one this vault and the server agreed on; shared_edits is what the person changed since. Only those two
// are ever sent. The vault's own tables are read to find edits, never to be sent as they are, so an empty or old vault cannot wipe or undo
// anything. Used by lib/vault/service.ts alone.
import { sqlText as Q } from "../spike/exact";
import type { Engine } from "./engine";
import type { RelayState } from "../relay/session";
import { line, type Line } from "../sharing/history";
import { historyPart, partsOf, readPack, type PackId } from "../sharing/packs";
import { toRows, type PackRows } from "../sharing/delta";
import { BULK_ROWS, changes, lastEdit, meaning, open, withEdits, type Change, type Copy, type Edit } from "../sharing/merge";

export type Agreed = { copy: Copy; rows: PackRows; epoch: string; version: string; hash: string; snapshotVersion: string; snapshotAt: string; deltas: number; merged: boolean };
const all = async (e: Engine, sql: string) => (await e.conn.query(sql)).toArray();

export async function packRows(e: Engine, p: PackId): Promise<PackRows> {
  const rows = partsOf(p).map(() => new Map<string, string>());
  for (const r of await all(e, `SELECT part,row_key,row_json FROM shared_pack_rows WHERE pack=${Q(p)}`)) rows[Number(r.part)]?.set(String(r.row_key), String(r.row_json));
  return rows;
}
/** Stores a copy; with the one before it, only what differs is written, so one price in a large book is one row. */
export async function savePackRows(e: Engine, p: PackId, rows: PackRows, was?: PackRows): Promise<void> {
  const gone: string[] = [], add: string[] = []; let total = 0;
  rows.forEach((m, i) => { total += m.size; for (const [k, v] of m) if (was?.[i]?.get(k) !== v) { add.push(`(${Q(p)},${i},${Q(k)},${Q(v)})`); if (was?.[i]?.has(k)) gone.push(`(${i},${Q(k)})`); } });
  was?.forEach((m, i) => { for (const k of m.keys()) if (!rows[i]?.has(k)) gone.push(`(${i},${Q(k)})`); });
  if (!was || add.length + gone.length > Math.max(200, total / 2)) return was ? savePackRows(e, p, rows) : (await e.conn.query(`DELETE FROM shared_pack_rows WHERE pack=${Q(p)}`), insert(e, "shared_pack_rows", add));
  for (let i = 0; i < gone.length; i += 500) await e.conn.query(`DELETE FROM shared_pack_rows WHERE pack=${Q(p)} AND (part,row_key) IN (${gone.slice(i, i + 500).join(",")})`);
  await insert(e, "shared_pack_rows", add);
}
async function insert(e: Engine, table: string, values: string[]) { for (let i = 0; i < values.length; i += 500) await e.conn.query(`INSERT INTO ${table} VALUES ${values.slice(i, i + 500).join(",")}`); }

/** The team's copy this vault holds, when it is the version the relay state says was applied; null when it holds none. */
export async function agreed(e: Engine, p: PackId, state: RelayState): Promise<Agreed | null> {
  const applied = state.packApplied?.[p]; if (!applied) return null;
  const sent = (await all(e, `SELECT epoch,version,hash,snapshot_version,snapshot_at,deltas_since,merged FROM shared_published WHERE pack=${Q(p)}`))[0];
  if (sent && String(sent.version) === applied) { const rows = await packRows(e, p); return { copy: open(p, rows), rows, epoch: String(sent.epoch), version: applied, hash: String(sent.hash), snapshotVersion: String(sent.snapshot_version), snapshotAt: String(sent.snapshot_at), deltas: Number(sent.deltas_since), merged: sent.merged === true }; }
  // A person who received this pack and now sends it: the received copy is the agreed one. Its epoch is not kept, so their first send is full.
  const book = (await all(e, `SELECT version,published_at FROM shared_books WHERE pack=${Q(p)} AND via='relay'`))[0];
  if (!book || String(book.version) !== applied) return null;
  const rows = await packRows(e, p); return { copy: open(p, rows), rows, epoch: "", version: applied, hash: state.packHeads?.[p]?.hash ?? "", snapshotVersion: applied, snapshotAt: String(book.published_at), deltas: 0, merged: true };
}
export async function saveAgreed(e: Engine, p: PackId, a: Omit<Agreed, "copy" | "rows" | "merged">, rows: PackRows, was?: PackRows) {
  await savePackRows(e, p, rows, was);
  await e.conn.query(`DELETE FROM shared_published WHERE pack=${Q(p)};INSERT INTO shared_published VALUES(${[p, a.epoch, a.version, a.hash, a.snapshotVersion, a.snapshotAt].map(Q).join(",")},${a.deltas},true)`);
}

export async function edits(e: Engine, p: PackId): Promise<Edit[]> {
  return (await all(e, `SELECT id,part,row_key,kind,edited_at::VARCHAR AS edited_at,seen::VARCHAR AS seen,user_id,user_name,before_json,after_json,bulk FROM shared_edits WHERE pack=${Q(p)} ORDER BY edited_at,id,part,row_key`)).map(r => ({ pack: p, id: String(r.id), part: Number(r.part), key: String(r.row_key), kind: String(r.kind) as Edit["kind"], at: Number(r.edited_at), seen: Number(r.seen), user: String(r.user_id), name: String(r.user_name), before: JSON.parse(String(r.before_json)), after: JSON.parse(String(r.after_json)), bulk: r.bulk === true }));
}
export const saveEdits = (e: Engine, list: readonly Edit[], raw = false) => insert(e, "shared_edits", list.map(x => `(${[x.pack, x.id].map(Q).join(",")},${x.part},${Q(x.key)},${Q(x.kind)},${Math.max(0, Math.round(x.at))},${x.seen},${raw && x.kind !== "kept"},${Q(x.user)},${Q(x.name.slice(0, 160))},${Q(JSON.stringify(x.before))},${Q(JSON.stringify(x.after))},${x.bulk})`));
export const own = async (e: Engine, p: PackId): Promise<Copy> => open(p, toRows(p, await readPack(e, p)));

/** The change history of a pack as this vault last received or sent it. */
export const historyLines = async (e: Engine, p: PackId): Promise<Line[]> => (await all(e, `SELECT row_json FROM shared_pack_rows WHERE pack=${Q(p)} AND part=${historyPart(p)}`)).map(r => line(JSON.parse(String(r.row_json))));

export type Who = { user: string; name: string; at: number };
export function asEdits(p: PackId, known: Copy, list: readonly Change[], who: Who): Edit[] {
  const id = crypto.randomUUID(), bulk = list.length > BULK_ROWS;
  return list.map(c => { const m = known.groups[c.part].get(c.key)?.mark ?? null; return { pack: p, id, part: c.part, key: c.key, kind: !c.before.length ? "add" as const : !c.after.length ? "delete" as const : "edit" as const, at: who.at, seen: Math.max(lastEdit(m)[0], m?.gone[0] ?? 0), user: who.user, name: who.name, before: c.before, after: c.after, bulk }; });
}
/**
 * How this vault differs from the team's copy with the person's edits in it, leaving out what is already known not to be an edit. After an edit
 * command that is what the person just did.
 */
export async function unnoted(e: Engine, p: PackId, a: Agreed): Promise<{ known: Copy; list: Change[] }> {
  const list = await edits(e, p), known = withEdits(p, a.copy, list), kept = new Map(list.filter(x => x.kind === "kept").map(x => [`${x.part} ${x.key}`, meaning(p, x.part, x.after)]));
  return { known, list: changes(p, known, await own(e, p)).filter(c => kept.get(`${c.part} ${c.key}`) !== meaning(p, c.part, c.after)) };
}
