// Sharing programme PR 3.5: the people who send the team's data also receive it, and the last edit wins. Pure functions; the vault service
// (lib/vault/service.ts) stores what they return.
//
// A copy of a pack is its rows, when each field of a row was last edited, and the change history. An edit is applied field by field: it
// takes effect where nobody edited that field later. The result depends only on which edits were made, never on the order in which they
// arrive (tests/sharing-merge.test.ts tries every order), so every vault ends with the same values.
import { DERIVED, editable, historyPart, PACKS, stampsPart, type PackId } from "./packs";
import { rowKey, type PackRows, type Row } from "./delta";

/** When, in milliseconds on the server's clock, and which edit; the edit's random ID settles equal times the same way everywhere. */
export type Stamp = readonly [at: number, id: string];
export const NEVER: Stamp = [0, ""];
export const later = (a: Stamp, b: Stamp) => a[0] !== b[0] ? a[0] > b[0] : a[1] > b[1];
const newest = (all: readonly Stamp[]) => all.reduce((m, s) => later(s, m) ? s : m, NEVER);

/** What a person changed: the rows of one key before and after. `seen` is when the row they were looking at was last edited, so an edit
 *  always counts as later than what it replaced, even from a computer whose clock is slow. `kept` is no edit: a difference this vault
 *  must keep (an item the team removed that its own sales lines still use) and never sends. */
export type Edit = { pack: PackId; id: string; part: number; key: string; at: number; seen: number; user: string; name: string; kind: "edit" | "add" | "delete" | "kept"; before: Row[]; after: Row[]; bulk: boolean };
/** `all`: the row was added then, with every field. `gone`: it was deleted then; a later edit brings it back. `last` is the newest edit's row
 *  as that person saw it, and `raw` the latest value of a field that is not shown, because together the values break a rule; both only when
 *  they differ from what is shown. */
type Mark = { all: Stamp; gone: Stamp; fields: Map<string, Stamp>; last: Row | null; raw: Map<string, string | null> };
type Group = { rows: Row[]; mark: Mark | null };
export type Copy = { groups: Map<string, Group>[]; history: Map<string, Row> };

export const HISTORY_LIMIT = 1000, BULK_ROWS = 100, CLASH_LINES = 100, GONE_KEPT_MS = 365 * 86_400_000;
const text = (r: Row) => JSON.stringify(r);
const mark = (): Mark => ({ all: NEVER, gone: NEVER, fields: new Map(), last: null, raw: new Map() });
const stampOf = (m: Mark | null, field: string) => { const s = m?.fields.get(field); return m ? s && later(s, m.all) ? s : m.all : NEVER; };
export const lastEdit = (m: Mark | null): Stamp => m ? newest([m.all, ...m.fields.values()]) : NEVER;

/** The rows without what no person chose, in a fixed order: equal when they mean the same. */
export function meaning(pack: PackId, part: number, rows: readonly Row[]) {
  const names = DERIVED[pack] ?? [], cols = PACKS[pack].parts[part].columns;
  return JSON.stringify(rows.map(r => JSON.stringify(cols.map((c, i) => names.includes(c.name) ? 0 : r[i] ?? null))).sort());
}
const changed = (pack: PackId, part: number, a: Row, b: Row) => editable(pack, part).filter(c => (a[c.at] ?? null) !== (b[c.at] ?? null));
/** A guardrail starts at or above its target, and its floor is never above its target (guardSql refuses anything else). */
export function allowed(pack: PackId, part: number, row: Row) {
  if (pack !== "guards") return true;
  const at = (n: string) => { const v = row[PACKS.guards.parts[part].columns.findIndex(c => c.name === n)]; return v === null || v === undefined ? null : BigInt(v); };
  const start = at("start"), target = at("target"), floor = at("floor");
  return (floor === null || target === null || floor <= target) && (target === null || start === null || target <= start);
}

export function groupRows(pack: PackId, part: number, rows: Iterable<string>) {
  const out = new Map<string, Row[]>();
  for (const t of rows) { const row = JSON.parse(t) as Row, key = rowKey(pack, part, row), g = out.get(key); if (g) g.push(row); else out.set(key, [row]); }
  return out;
}
/** A stored or received copy, ready to be merged. */
export function open(pack: PackId, rows: PackRows): Copy {
  const copy: Copy = { groups: PACKS[pack].parts.map((_, i) => new Map([...groupRows(pack, i, rows[i]?.values() ?? [])].map(([k, g]) => [k, { rows: g, mark: null }]))), history: new Map() };
  for (const t of rows[stampsPart(pack)]?.values() ?? []) {
    const [part, key, at, id, gone, detail] = JSON.parse(t) as Row, d = detail ? JSON.parse(detail) as { f?: Record<string, [number, string]>; w?: Row; r?: Record<string, string | null>; d?: [number, string] } : {};
    const own: Stamp = id || at !== "0" ? [Number(at), id ?? ""] : NEVER, m: Mark = { all: gone === "true" ? NEVER : own, gone: gone === "true" ? own : d.d ?? NEVER, fields: new Map(Object.entries(d.f ?? {})), last: d.w ?? null, raw: new Map(Object.entries(d.r ?? {})) };
    const groups = copy.groups[Number(part)], g = groups?.get(key!); if (g) g.mark = m; else if (m.gone !== NEVER) groups?.set(key!, { rows: [], mark: m });
  }
  for (const [k, t] of rows[historyPart(pack)] ?? []) copy.history.set(k, JSON.parse(t) as Row);
  return copy;
}
/** Back to rows, for sending and storing. Old history goes first; it never decides who wins, so cutting it is safe. */
export function close(pack: PackId, copy: Copy, now = Date.now()): PackRows {
  const store = (part: number, rows: Row[]) => { const seen = new Map<string, Row[]>(); for (const r of rows) { const k = rowKey(pack, part, r), g = seen.get(k); if (g) g.push(r); else seen.set(k, [r]); }
    const out = new Map<string, string>(); for (const [k, g] of seen) g.map(text).sort().forEach((r, n) => out.set(JSON.stringify([...JSON.parse(k) as Row, String(n)]), r)); return out; };
  const sorted = <T>(m: Map<string, T>) => Object.fromEntries([...m].sort(([a], [b]) => a < b ? -1 : 1)), stamps: Row[] = [];
  copy.groups.forEach((groups, part) => { for (const [key, { rows, mark: m }] of groups) {
    if (!m || (!rows.length && (m.gone === NEVER || now - m.gone[0] > GONE_KEPT_MS))) continue;
    const fields = new Map([...m.fields].filter(([, s]) => later(s, m.all))), own = rows.length ? m.all : m.gone, d = { ...(rows.length && m.gone !== NEVER ? { d: m.gone } : {}), ...(fields.size ? { f: sorted(fields) } : {}), ...(m.last ? { w: m.last } : {}), ...(m.raw.size ? { r: sorted(m.raw) } : {}) };
    stamps.push([String(part), key, String(own[0]), own[1], String(!rows.length), Object.keys(d).length ? JSON.stringify(d) : null]);
  } });
  const history = [...copy.history.values()].sort((a, b) => Number(b[3]) - Number(a[3]) || (a[0]! < b[0]! ? 1 : -1)).slice(0, HISTORY_LIMIT);
  return [...copy.groups.map((g, i) => store(i, [...g.values()].flatMap(x => x.rows))), store(stampsPart(pack), stamps), store(historyPart(pack), history)];
}

const latestOf = (pack: PackId, part: number, g: Group) => { const row = [...g.rows[0]]; for (const c of editable(pack, part)) if (g.mark?.raw.has(c.name)) row[c.at] = g.mark.raw.get(c.name)!; return row; };

/**
 * Applies one edit to a copy. True when it met an edit by someone else that its author had not seen. What a row shows depends only on the
 * newest deletion, the newest edit of each field and the newest edit as a whole: a field keeps its newest value if that came after the
 * deletion, and otherwise has the value that the newest edit's author saw.
 */
function apply(pack: PackId, copy: Copy, e: Edit): boolean {
  const s: Stamp = [Math.max(e.at, e.seen + 1), e.id], groups = copy.groups[e.part], g = groups.get(e.key) ?? { rows: [], mark: null }, m = g.mark ?? mark(), top = lastEdit(m), clash = newest([top, m.gone])[0] > e.seen;
  g.mark = m; groups.set(e.key, g);
  // Rows that share a key cannot be told apart field by field: the later edit's rows stand.
  if (g.rows.length > 1 || e.after.length > 1 || e.before.length > 1) {
    if (later(s, top) && later(s, m.gone)) { g.rows = e.after; g.mark = { ...mark(), ...(e.after.length ? { all: s } : { gone: s }) }; }
    return clash;
  }
  const cols = editable(pack, e.part);
  let row = g.rows.length ? latestOf(pack, e.part, g) : null, last = g.rows.length ? m.last ?? g.rows[0] : null;
  if (!e.after.length) { if (later(s, m.gone)) m.gone = s; }
  else {
    if (!later(s, m.gone)) return clash;
    const mine = e.after[0], add = !e.before.length;
    if (!row) { row = [...mine]; if (!add && m.gone === NEVER) m.gone = [1, ""]; } // removed by a version that kept no time
    if (!last || later(s, top)) last = mine;
    for (const c of add ? cols : changed(pack, e.part, e.before[0], mine)) if (later(s, stampOf(m, c.name))) { row[c.at] = mine[c.at] ?? null; if (!add) m.fields.set(c.name, s); }
    if (add && later(s, m.all)) m.all = s;
  }
  if (m.gone !== NEVER) {
    for (const [name, at] of m.fields) if (!later(at, m.gone)) m.fields.delete(name);
    if (!later(m.all, m.gone)) m.all = NEVER;
    if (!row || lastEdit(m) === NEVER) { g.rows = []; m.last = null; m.raw = new Map(); return clash; }
    for (const c of cols) if (stampOf(m, c.name) === NEVER) row[c.at] = last![c.at] ?? null;
  }
  const shown = [...last!]; m.raw = new Map();
  if (allowed(pack, e.part, row!)) for (const c of cols) shown[c.at] = row![c.at] ?? null;
  else for (const c of cols) if ((shown[c.at] ?? null) !== (row![c.at] ?? null)) m.raw.set(c.name, row![c.at] ?? null);
  g.rows = [shown]; m.last = changed(pack, e.part, last!, shown).length ? last : null;
  return clash;
}

/** The team's copy with a person's edits in it: what is sent, and what their vault shows. Edits that lose stay in the history. */
export function withEdits(pack: PackId, team: Copy, edits: readonly Edit[]): Copy {
  const copy: Copy = { groups: team.groups.map(m => new Map([...m].map(([k, g]) => [k, { rows: g.rows, mark: g.mark && { ...g.mark, fields: new Map(g.mark.fields), raw: new Map(g.mark.raw) } }]))), history: new Map(team.history) };
  const line = (r: Row) => copy.history.set(JSON.stringify([r[0], r[1], r[2], "0"]), r), bulk = new Map<string, { e: Edit; n: number; clashes: number }>();
  for (const e of [...edits].filter(x => x.kind !== "kept" && meaning(pack, x.part, x.before) !== meaning(pack, x.part, x.after)).sort((a, b) => a.at - b.at || (a.id < b.id ? -1 : 1))) {
    const clash = apply(pack, copy, e), at = String(Math.max(e.at, e.seen + 1)), b = e.bulk ? bulk.get(e.id) ?? { e, n: 0, clashes: 0 } : null;
    if (b) { b.n++; bulk.set(e.id, b); }
    // Of a large change only the rows that met someone else's edit get a line of their own, up to a limit.
    if (!b || (clash && b.clashes++ < CLASH_LINES)) line([e.id, String(e.part), e.key, at, String(e.seen), e.user, e.name, e.kind, JSON.stringify(e.before), JSON.stringify(e.after), null]);
  }
  for (const { e, n } of bulk.values()) line([e.id, String(e.part), "[]", String(e.at), "0", e.user, e.name, "bulk", null, null, String(n)]);
  return copy;
}

/**
 * Whether the times and the history in one received version can be true; `known` is the history before it, and takes in its lines. No time may
 * be later than when the server received the version, so nobody can win every later edit with a date in the future. A line already known stays
 * word for word. A new line in a small copy was written by whoever signed it; a full copy also carries lines from versions this vault never saw,
 * which cannot be tied to a signature (`signer` null).
 */
export function credible(known: Map<string, string>, stamps: Iterable<Row>, lines: Iterable<Row>, until: number, signer: string | null, removed: Iterable<Row> | null = null, coming: ReadonlyMap<string, string> = new Map()): boolean {
  const ok = (v: unknown) => Number(v) <= until, now = new Set<string>();
  for (const [, , at, , , detail] of stamps) { const d = detail ? JSON.parse(detail) as { f?: Record<string, [number, string]>; d?: [number, string] } : {}; if (!ok(at) || !Object.values(d.f ?? {}).every(s => ok(s[0])) || !ok(d.d?.[0] ?? 0)) return false; }
  for (const r of lines) {
    const k = JSON.stringify([r[0], r[1], r[2]]), was = known.get(k), t = JSON.stringify(r);
    if (was !== undefined ? was !== t : !ok(r[3]) || !ok(r[4]) || (signer !== null && r[5] !== signer)) return false;
    known.set(k, t); now.add(k);
  }
  // A walk that starts again from an older full copy has not reached the newest lines yet: one that a later step of the same walk brings unaltered is not gone.
  // Lines leave the history only at its limit, and the oldest first (close). Anything else would hide who changed what. `removed` is null for a full copy.
  const gone = removed ? [...removed].map(r => JSON.stringify([r[0], r[1], r[2]])).filter(k => known.has(k) && !now.has(k)) : [...known.keys()].filter(k => !now.has(k) && coming.get(k) !== known.get(k)); if (!gone.length) return true;
  const at = (k: string) => Number(JSON.parse(known.get(k)!)[3]), latest = Math.max(...gone.map(at)); for (const k of gone) known.delete(k);
  return known.size >= HISTORY_LIMIT && [...known.keys()].every(k => at(k) >= latest);
}

export type Change = { part: number; key: string; before: Row[]; after: Row[] };
/** The rows that differ between two copies. */
export function changes(pack: PackId, from: Copy, to: Copy): Change[] {
  return to.groups.flatMap((groups, part) => [...new Set([...from.groups[part].keys(), ...groups.keys()])].flatMap(key => {
    const before = from.groups[part].get(key)?.rows ?? [], after = groups.get(key)?.rows ?? [];
    return meaning(pack, part, before) === meaning(pack, part, after) ? [] : [{ part, key, before, after }];
  }));
}
