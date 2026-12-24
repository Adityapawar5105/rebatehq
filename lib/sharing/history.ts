// Sharing programme PR 3.5: the change history as people read it: one line for each value that changed, with who, when, the old value and the
// new one, and the value that lost to someone's later edit. Pure functions over the history lines of the packs (lib/sharing/merge.ts).
import { editable, PACKS, type ColType, type PackId } from "./packs";
import type { Row } from "./delta";
import type { Edit } from "./merge";

export type Line = { id: string; part: number; key: string; at: number; seen: number; user: string; name: string; kind: "edit" | "add" | "delete" | "bulk"; before: Row[]; after: Row[]; n: number };
export type Entry = { ref: string; pack: PackId; id: string; part: number; key: string; field: string; what: string; at: string; who: string; kind: Line["kind"]; type: ColType; before: string | null; after: string | null; n: string | null; state: "done" | "replaced" | "waiting"; restore: "before" | "after" | null };

export const line = (r: Row): Line => ({ id: r[0]!, part: Number(r[1]), key: r[2]!, at: Number(r[3]), seen: Number(r[4]), user: r[5]!, name: r[6] ?? "", kind: r[7] as Line["kind"], before: r[8] ? JSON.parse(r[8]) : [], after: r[9] ? JSON.parse(r[9]) : [], n: Number(r[10] ?? 0) });
export const waitingLine = (e: Edit): Line => ({ ...e, kind: e.kind as Line["kind"], at: Math.max(e.at, e.seen + 1), n: 0 });
const cell = (pack: PackId, part: number, row: Row | undefined, name: string) => row?.[PACKS[pack].parts[part].columns.findIndex(c => c.name === name)] ?? null;
const quantity = (v: string | null) => v === null || /^0(\.0+)?$/.test(v) ? null : v.replace(/\.?0+$/, "");
/** What a row is about, as people say it: the item, customer, tier or vendor, never an ID made by a computer. */
export function subject(pack: PackId, part: number, row: Row | undefined): string {
  const names = PACKS[pack].parts[part].columns.map(c => c.name), pick = pack === "contracts" ? ["customer_id", "product_id", "tier"] : pack === "cost" && part === 1 ? ["vendor", "product_id"] : pack === "cost" && part === 2 ? ["product_group"] : ["product_id", "customer_id", "tier"];
  const out = pick.filter(n => names.includes(n)).map(n => n === "tier" && pack === "customers" ? null : cell(pack, part, row, n));
  if (names.includes("category") && !cell(pack, part, row, "product_id")) out.push(cell(pack, part, row, "category"));
  return [...out, names.includes("qty_break") ? quantity(cell(pack, part, row, "qty_break")) : null].filter(Boolean).join(" · ");
}
/** The value that stands for a whole row when it was added or deleted. */
const MAIN: Record<PackId, string[]> = { items: ["list_price"], customers: ["name"], book: ["price"], contracts: ["price"], guards: ["target"], cost: ["current_cost", "cost", "basis"], cost_floors: ["floor"] };
export function fieldsOf(pack: PackId, l: Line): { name: string; type: ColType }[] {
  const all = editable(pack, l.part);
  if (l.kind === "edit" && l.before.length === 1 && l.after.length === 1) return all.filter(c => (l.before[0][c.at] ?? null) !== (l.after[0][c.at] ?? null));
  return all.filter(c => c.name === MAIN[pack][pack === "cost" ? l.part : 0]);
}
/** A later edit of the same value (`field`) whose author had not seen this one: this one did not stay. */
export const replacedBy = (pack: PackId, l: Line, all: readonly Line[], field: string) => { const whole = l.kind !== "edit";
  return all.filter(o => o.kind !== "bulk" && o.user !== l.user && o.part === l.part && o.key === l.key && (o.at > l.at || (o.at === l.at && o.id > l.id)) && o.seen < l.at && (whole || o.kind !== "edit" || fieldsOf(pack, o).some(f => f.name === field))).sort((a, b) => b.at - a.at)[0] ?? null; };

/** Who made a change. The team list's name comes first. Where the list knows a person only by email, the name they gave is used: with the
 *  email beside it in the history (`full`), so nobody can pass as someone else, and alone in the short notice. A name that belongs to someone else on
 *  the list is never shown as given: the email stands instead, or for a person no longer listed the start of their sign-in ID beside it. */
const plain = (s: string) => s.normalize("NFKC").replace(/\s+/g, " ").trim().toLowerCase();
export function nameOf(l: Line, names: ReadonlyMap<string, string>, full: boolean): string {
  const listed = names.get(l.user), taken = [...names].some(([user, name]) => user !== l.user && plain(name) === plain(l.name));
  if (!listed) return taken ? `${l.name} (${l.user.slice(0, 8)})` : l.name; if (!listed.includes("@") || !l.name || l.name === listed || taken) return listed;
  return full ? `${l.name} (${listed})` : l.name;
}

export function entries(pack: PackId, lines: readonly Line[], waiting: readonly Line[], names: ReadonlyMap<string, string>): Entry[] {
  return [...lines, ...waiting].flatMap((l): Entry[] => {
    const unsent = waiting.includes(l), base = { pack, id: l.id, part: l.part, key: l.key, at: new Date(l.at).toISOString(), who: nameOf(l, names, true), kind: l.kind };
    if (l.kind === "bulk") return [{ ...base, state: unsent ? "waiting" : "done", ref: `${l.id}|${l.part}`, field: "", what: "", type: "text" as const, before: null, after: null, n: String(l.n), restore: null }];
    return fieldsOf(pack, l).map(f => { const before = cell(pack, l.part, l.before[0], f.name), after = cell(pack, l.part, l.after[0], f.name), lost = !!replacedBy(pack, l, lines, f.name);
      // The value to go back to is the one that does not stand now: the old one, or the new one when it was replaced. A row that was added has no older value.
      const restore = unsent ? null : lost ? l.after.length === 1 ? "after" as const : null : l.before.length === 1 ? "before" as const : null;
      return { ...base, state: unsent ? "waiting" as const : lost ? "replaced" as const : "done" as const, ref: `${l.id}|${l.part}|${l.key}|${f.name}`, field: f.name, what: subject(pack, l.part, l.after[0] ?? l.before[0]), type: f.type, before, after, n: null, restore }; });
  }).sort((a, b) => a.at < b.at ? 1 : a.at > b.at ? -1 : a.ref < b.ref ? -1 : 1);
}
export type Told = { ref: string; pack: PackId; what: string; field: string; type: ColType; name: string; at: string; before: string | null; after: string | null };
/** The notice for the person whose value was replaced by someone who had not seen it, until anyone changes that value again knowing both. */
export function told(pack: PackId, lines: readonly Line[], me: string, names: ReadonlyMap<string, string>): Told[] {
  return lines.filter(l => l.user === me && l.kind !== "bulk").flatMap(l => {
    const f = fieldsOf(pack, l).find(x => replacedBy(pack, l, lines, x.name)), by = f && replacedBy(pack, l, lines, f.name); if (!by || lines.some(o => o.kind !== "bulk" && o.part === l.part && o.key === l.key && o.at > by.at && o.seen >= by.at && (o.kind !== "edit" || fieldsOf(pack, o).some(x => x.name === f!.name)))) return [];
    return [{ ref: `${l.id}|${by.id}|${l.part}|${l.key}`, pack, what: subject(pack, l.part, by.after[0] ?? l.after[0] ?? l.before[0]), field: f.name, type: f.type, name: nameOf(by, names, false), at: new Date(by.at).toISOString(), before: cell(pack, l.part, l.after[0], f.name), after: cell(pack, l.part, by.after[0], f.name) }];
  }).sort((a, b) => a.at < b.at ? 1 : -1);
}
/** The data sets a person means by "prices". None of them holds cost, so everyone may be told. */
export const PRICE_PACKS = ["book", "contracts", "guards"] as const satisfies readonly PackId[];
/** Who last changed something in these lines, and when; null when nothing was ever changed. */
export function latest(lines: readonly Line[], me: string, names: ReadonlyMap<string, string>): { at: string; name: string; you: boolean } | null {
  const l = lines.reduce<Line | null>((m, x) => !m || x.at > m.at || (x.at === m.at && x.id > m.id) ? x : m, null);
  return l && { at: new Date(l.at).toISOString(), name: nameOf(l, names, false), you: l.user === me };
}
/** The row to put back for one line and field: only that value changes, or the whole row comes back when it was deleted. */
export function restored(pack: PackId, l: Line, side: "before" | "after", field: string, current: Row[]): Row | null {
  const old = l[side][0], at = editable(pack, l.part).find(c => c.name === field)?.at; if (!old || at === undefined || current.length > 1) return null;
  if (!current.length) return [...old];
  const row = [...current[0]]; row[at] = old[at] ?? null; return row;
}
