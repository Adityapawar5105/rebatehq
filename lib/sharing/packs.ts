// Team sharing (SHARING_DESIGN.md, blueprint section 22 item 38): what each data pack carries, how it is read on the
// publishing device and how it is applied on a receiving one. Every column a pack carries is listed here (an allow-list);
// tests/sharing.test.ts fails when a column of a source table is neither carried nor held back, so a new column is never
// shared by accident. Packs without cost never carry a cost column (decision 16); the scan below runs before every export.
import { sqlText as Q } from "../spike/exact";
import { VaultError } from "../vault/protocol";
import { capsFor, type RoleId } from "../roles/access";
import { msg } from "../i18n/core";
import type { Engine } from "../vault/engine";

export const PACK_IDS = ["items", "customers", "book", "contracts", "guards", "cost", "cost_floors"] as const;
export type PackId = typeof PACK_IDS[number];
export const PACK_LABEL = { items: "share.pack.items", customers: "share.pack.customers", book: "share.pack.book", contracts: "share.pack.contracts", guards: "share.pack.guards", cost: "share.pack.cost", cost_floors: "share.pack.cost_floors" } as const satisfies Record<PackId, string>;
/** A "flag" is yes or no and nothing else. */
export type ColType = "text" | "money" | "decimal" | "date" | "flag" | "json";
type Part = {
  /** Source table and the rows of it this pack covers. */
  table: string; where: string;
  /** Carried columns: name, type, and the expression read on the publishing device (defaults to the column). */
  columns: Array<{ name: string; type: ColType; read?: string }>;
  /** How many columns the pack had before its last one was added: a copy made by an earlier version is still taken, without that column. */
  before?: number;
  /** Columns that identify a row on the receiving device; a received row replaces the device's own row with the same key. */
  key: string[];
};
export type PackDef = { id: PackId; cost: boolean; needs: PackId[]; parts: Part[] };
const col = (name: string, type: ColType = "text", read?: string) => ({ name, type, ...(read ? { read } : {}) });

export const PACKS: Record<PackId, PackDef> = {
  // PR 3.2b: cost_on_file says only whether the team has a cost for the item, so that a quote by a person who is never sent costs needs
  // approval for a missing cost, and not for every line. The amount travels in the cost pack alone.
  items: { id: "items", cost: false, needs: [], parts: [{ table: "products", where: "TRUE", key: ["product_id"], before: 6,
    columns: [col("product_id"), col("description"), col("category"), col("uom"), col("list_price", "money"), col("barcode"), col("cost_on_file", "flag", "current_cost IS NOT NULL")] }] },
  customers: { id: "customers", cost: false, needs: [], parts: [{ table: "customers", where: "TRUE", key: ["customer_id"],
    columns: [col("customer_id"), col("name"), col("tier"), col("branch"), col("region"), col("payment_terms")] }] },
  book: { id: "book", cost: false, needs: [], parts: [{ table: "price_matrix", where: "customer_id IS NULL", key: ["product_id", "category", "tier", "qty_break", "valid_from"],
    columns: [col("id"), col("product_id"), col("category"), col("tier"), col("qty_break", "decimal"), col("price", "money"), col("valid_from", "date"), col("valid_to", "date")] }] },
  contracts: { id: "contracts", cost: false, needs: [], parts: [{ table: "price_matrix", where: "customer_id IS NOT NULL", key: ["product_id", "category", "customer_id", "tier", "qty_break", "valid_from"],
    columns: [col("id"), col("product_id"), col("category"), col("customer_id"), col("tier"), col("qty_break", "decimal"), col("price", "money"), col("valid_from", "date"), col("valid_to", "date")] }] },
  // A floor flagged as based on cost is never sent without cost: the pack carries the target in its place, so a
  // receiving rep treats anything under target as needing approval (fail closed). The real floor travels in cost_floors.
  guards: { id: "guards", cost: false, needs: [], parts: [{ table: "price_guardrails", where: "tier IS NOT NULL", key: ["tier", "category"],
    columns: [col("tier"), col("category"), col("start", "money"), col("target", "money"), col("floor", "money", "CASE WHEN floor_from_cost THEN target ELSE floor END")] }] },
  cost: { id: "cost", cost: true, needs: ["items"], parts: [
    { table: "products", where: "current_cost IS NOT NULL", key: ["product_id"], columns: [col("product_id"), col("current_cost", "money")] },
    { table: "vendor_costs", where: "TRUE", key: ["id"], columns: [col("id"), col("vendor"), col("product_id"), col("cost", "money"), col("effective_date", "date")] },
    { table: "cost_basis_settings", where: "TRUE", key: ["product_group"], columns: [col("product_group"), col("basis")] },
  ] },
  cost_floors: { id: "cost_floors", cost: true, needs: ["guards"], parts: [{ table: "price_guardrails", where: "tier IS NOT NULL AND floor_from_cost", key: ["tier", "category"],
    columns: [col("tier"), col("category"), col("floor", "money")] }] },
};

/**
 * PR 3.5: two more parts travel with every pack, after its own: when each row was last edited, and the change history. They belong to no
 * table: the vault keeps them with the team's agreed copy. A copy from an earlier version has neither.
 * Every value in them is a value of one of the pack's own columns, checked as that column (scanPack), so they can say no more than the pack.
 */
const STAMPS: Part = { table: "", where: "", key: ["part", "row_key"], columns: [col("part"), col("row_key"), col("at", "money"), col("id"), col("gone", "flag"), col("detail", "json")] };
const HISTORY: Part = { table: "", where: "", key: ["id", "part", "row_key"], columns: [col("id"), col("part"), col("row_key"), col("at", "money"), col("seen", "money"), col("by_user"), col("by_name"), col("kind"), col("before_rows", "json"), col("after_rows", "json"), col("n", "money")] };
export const KINDS = ["edit", "add", "delete", "bulk"] as const;
export const partsOf = (pack: PackId): readonly Part[] => [...PACKS[pack].parts, STAMPS, HISTORY];
export const stampsPart = (pack: PackId) => PACKS[pack].parts.length, historyPart = (pack: PackId) => PACKS[pack].parts.length + 1;
/** The columns a person edits: not the key, and not an ID made by the vault that first held the row or a yes or no worked out from cost. */
export const DERIVED: Partial<Record<PackId, readonly string[]>> = { items: ["cost_on_file"], book: ["id"], contracts: ["id"] };
export const editable = (pack: PackId, part: number) => { const p = PACKS[pack].parts[part]; return p.columns.flatMap((c, i) => p.key.includes(c.name) || (DERIVED[pack] ?? []).includes(c.name) ? [] : [{ name: c.name, at: i, type: c.type }]); };

/**
 * Every column of every source table, carried by a pack or held back with a reason. tests/sharing.test.ts compares this
 * with the real schema, so adding a column to one of these tables fails until it is classified here.
 */
export const HELD: Record<string, Record<string, string>> = {
  products: { source_id: "where the row came from on this device", source_row: "where the row came from on this device", notes: "row notes stay on the device that wrote them (7V-3b)" },
  customers: { source_id: "provenance", source_row: "provenance", notes: "row notes stay on the device that wrote them (7V-3b)" },
  price_matrix: { source_id: "provenance; set to shared:<pack> on the receiving device", source_row: "provenance" },
  price_guardrails: { id: "a new ID is made on the receiving device", scope: "always unit_price for tier guardrails", floor_from_cost: "decides which pack a floor travels in" },
  vendor_costs: { source_file: "a file name on the publishing device", source_id: "provenance", source_row: "provenance" },
  cost_basis_settings: {},
};
export const SOURCE_TABLES = Object.keys(HELD);

/** The cost lock (decision D18): a pack with cost is never sent to, or loaded by, a role without the cost capability. */
export const packAllowed = (pack: PackId, role: RoleId, namedOwner = false) => !PACKS[pack].cost || capsFor(role, namedOwner).includes("cost");

const bad = (text: string): never => { throw new VaultError("SHARE", text); };
/** A pack selection in canonical order, with every pack's prerequisites present. */
export function selection(packs: unknown): PackId[] {
  if (!Array.isArray(packs) || !packs.length || packs.some(p => !(PACK_IDS as readonly string[]).includes(p as string))) return bad(msg("share.err.choosePacks"));
  const chosen = PACK_IDS.filter(p => packs.includes(p));
  for (const p of chosen) for (const n of PACKS[p].needs) if (!chosen.includes(n)) bad(msg("share.err.needs", { pack: msg(PACK_LABEL[p]), needs: msg(PACK_LABEL[n]) }));
  return chosen;
}

export type PackData = { part: number; columns: string[]; rows: Array<Array<string | null>> }[];
const rows = async (e: Engine, sql: string) => (await e.conn.query(sql)).toArray().map(r => Object.fromEntries(Object.entries(r)));
/** Read one pack on the publishing device. Values are strings (money and counts are exact), or null. */
export async function readPack(e: Engine, pack: PackId): Promise<PackData> {
  const out: PackData = [];
  for (const [i, p] of PACKS[pack].parts.entries()) {
    const select = p.columns.map(c => `CAST(${c.read ?? c.name} AS VARCHAR) AS ${c.name}`).join(",");
    const found = await rows(e, `SELECT ${select} FROM ${p.table} WHERE ${p.where} ORDER BY ${p.key.join(",")}`);
    out.push({ part: i, columns: p.columns.map(c => c.name), rows: found.map(r => p.columns.map(c => r[c.name] === null || r[c.name] === undefined ? null : String(r[c.name]))) });
  }
  scanPack(pack, out);
  return out;
}

/** The columns a copy may have: all of them, or those of the version before the last one was added. */
export function columnsOf(p: Part, width: number) { const all = p.columns.map(c => c.name); return width === p.before ? all.slice(0, width) : all; }

/**
 * The decision 16 scan, run before export and again before a pack is applied: a pack's columns are exactly its
 * allow-list, a pack without cost has no column named like cost or margin unless it can hold only yes or no, and every
 * value has the declared type.
 */
export function scanPack(pack: PackId, data: PackData) {
  const def = PACKS[pack];
  const all = partsOf(pack);
  if (!Array.isArray(data) || (data.length !== def.parts.length && data.length !== all.length)) bad(msg("share.err.damaged"));
  for (const [i, p] of all.slice(0, data.length).entries()) {
    const d = data[i];
    if (!d || d.part !== i || !Array.isArray(d.columns) || JSON.stringify(d.columns) !== JSON.stringify(columnsOf(p, d.columns.length)) || !Array.isArray(d.rows)) bad(msg("share.err.damaged"));
    if (!def.cost && d.columns.some((c, j) => /cost|margin/i.test(c) && p.columns[j].type !== "flag")) bad(msg("share.err.costInPack"));
    for (const r of d.rows) {
      if (!Array.isArray(r) || r.length !== d.columns.length) bad(msg("share.err.damaged"));
      r.forEach((v, j) => { if (!valid(p.columns[j].type, v)) bad(msg("share.err.damaged")); });
      if (i >= def.parts.length && !validExtra(pack, i, r)) bad(msg("share.err.damaged"));
    }
  }
}
const ID = /^[0-9a-f-]{36}$/, TIME = /^(0|[1-9]\d{0,12})$/;
const parsed = (v: string | null): unknown => { try { return v === null ? null : JSON.parse(v); } catch { return undefined; } };
/** A row (or only its key) of one of the pack's own parts: every value has its column's type. */
const typedRow = (p: Part, row: unknown) => Array.isArray(row) && row.length === columnsOf(p, row.length).length && row.every((v, j) => valid(p.columns[j].type, v));
const typedKey = (p: Part, key: unknown) => Array.isArray(key) && key.length === p.key.length && key.every((v, j) => valid(p.columns.find(c => c.name === p.key[j])!.type, v));
function validExtra(pack: PackId, i: number, r: Array<string | null>) {
  const history = i === historyPart(pack), [part, key] = history ? [r[1], r[2]] : [r[0], r[1]];
  if (part === null || !/^\d$/.test(part)) return false;
  const p = PACKS[pack].parts[Number(part)]; if (!p) return false;
  // A saved row belongs to the key it is filed under, or an edit of one row could rename or replace another.
  const own = (row: unknown) => typedRow(p, row) && JSON.stringify(p.key.map(k => (row as Array<string | null>)[p.columns.findIndex(c => c.name === k)] ?? null)) === key;
  if (history) {
    const [id, , , at, seen, by, name, kind, before, after, n] = r, bulk = kind === "bulk";
    if (!ID.test(id ?? "") || !TIME.test(at ?? "") || !TIME.test(seen ?? "") || !ID.test(by ?? "") || (name ?? "").length > 160 || !(KINDS as readonly (string | null)[]).includes(kind)) return false;
    // A large change is one line with a count and no values.
    if (bulk) return key === "[]" && before === null && after === null && TIME.test(n ?? "");
    const b = parsed(before), a = parsed(after);
    return n === null && typedKey(p, parsed(key)) && Array.isArray(b) && Array.isArray(a) && [...b, ...a].every(own);
  }
  const [, , at, id, , detail] = r, d = parsed(detail) as { f?: Record<string, unknown>; w?: unknown; r?: Record<string, unknown>; d?: unknown } | null | undefined, stamp = (v: unknown) => Array.isArray(v) && v.length === 2 && TIME.test(String(v[0])) && (v[1] === "" || ID.test(String(v[1])));
  if (!typedKey(p, parsed(key)) || !TIME.test(at ?? "") || !(id === "" || ID.test(id ?? "")) || d === undefined) return false;
  if (d === null) return true;
  if (typeof d !== "object" || Array.isArray(d) || Object.keys(d).some(k => !["f", "w", "r", "d"].includes(k))) return false;
  const fields = new Map(editable(pack, Number(part)).map(c => [c.name, c.type]));
  return Object.entries(d.f ?? {}).every(([k, v]) => fields.has(k) && stamp(v))
    && Object.entries(d.r ?? {}).every(([k, v]) => fields.has(k) && valid(fields.get(k)!, v)) && (d.w === undefined || own(d.w)) && (d.d === undefined || stamp(d.d));
}
function valid(type: ColType, v: unknown) {
  if (type === "flag") return v === "true" || v === "false";
  if (v === null) return true;
  if (typeof v !== "string" || v.length > (type === "json" ? 60_000 : 4000)) return false;
  if (type === "money") return /^-?(0|[1-9]\d{0,17})$/.test(v);
  if (type === "decimal") return /^-?\d{1,14}(\.\d{1,4})?$/.test(v);
  if (type === "date") return /^\d{4}-\d\d-\d\d$/.test(v);
  return !/[\x00-\x08\x0b\x0c\x0e-\x1f]/.test(v);
}
const literal = (type: ColType, v: string | null) => v === null ? "NULL" : type === "text" ? Q(v) : type === "date" ? `DATE ${Q(v)}` : type === "decimal" ? `CAST(${Q(v)} AS DECIMAL(18,4))` : v;
const keyMatch = (key: string[], a: string, b: string) => key.map(k => `${a}.${k} IS NOT DISTINCT FROM ${b}.${k}`).join(" AND ");

/** PR 3.5: a price list that a person imports replaces the team's price for the same item, tier, quantity and start date, as an edit of it would;
 *  otherwise both rows would stand and it would be chance which one a quote uses. A received row is always older than one beside it. Only a row
 *  of the same list counts, and never a received one: a customer's contract price says nothing about the book price. */
export async function importedOverShared(e: Engine) {
  for (const pack of ["book", "contracts"] as const) { const p = PACKS[pack].parts[0], tag = Q(`shared:${pack}`);
    await e.conn.query(`DELETE FROM price_matrix t WHERE t.source_id=${tag} AND EXISTS(SELECT 1 FROM price_matrix n WHERE n.${p.where} AND coalesce(n.source_id,'') NOT LIKE 'shared:%' AND ${keyMatch(p.key, "n", "t")})`); }
}

/** What applying a pack changed: prices for the price packs, a count for the others. */
export type Change = { key: string; before: string | null; after: string | null };
const qty = (v: unknown) => v === null || v === undefined ? "" : String(v).replace(/(\.\d*?)0+$/, "$1").replace(/\.$/, "");
const CHANGED: Partial<Record<PackId, { value: string; label: (r: Record<string, unknown>) => string }>> = {
  book: { value: "price", label: r => [r.product_id ?? r.category, r.tier, qty(r.qty_break)].filter(v => v !== null && v !== undefined && v !== "").join(" · ") },
  contracts: { value: "price", label: r => [r.customer_id, r.product_id ?? r.category, qty(r.qty_break)].filter(v => v !== null && v !== undefined && v !== "").join(" · ") },
  guards: { value: "target", label: r => [r.tier, r.category].join(" · ") },
};
export const CHANGE_LIMIT = 2000;

/**
 * PR 1.2: deletes what a cost pack put in a receiving vault, inside the caller's transaction, when the seat no longer receives
 * it. `products` are the items whose cost the pack carried; null when that is no longer known (a seat whose role was lowered
 * before this existed kept no list), and then every item's cost goes, because the team's cannot be told from the vault's own.
 * A floor based on cost becomes the target, as the guardrails pack without cost has it (fail closed), never the real floor.
 */
export async function removeCostPack(e: Engine, pack: PackId, products: string[] | null, vendorRows: string[] = []) {
  if (pack === "cost") {
    await e.conn.query("DELETE FROM vendor_costs WHERE source_id='shared:cost'; DELETE FROM cost_basis_settings");
    for (let i = 0; i < vendorRows.length; i += 500) await e.conn.query(`DELETE FROM vendor_costs WHERE id IN (${vendorRows.slice(i, i + 500).map(Q).join(",")})`);
    if (products === null) await e.conn.query("UPDATE products SET current_cost=NULL WHERE current_cost IS NOT NULL");
    else for (let i = 0; i < products.length; i += 500) await e.conn.query(`UPDATE products SET current_cost=NULL WHERE product_id IN (${products.slice(i, i + 500).map(Q).join(",")})`);
  } else if (pack === "cost_floors") await e.conn.query("UPDATE price_guardrails SET floor=target,floor_from_cost=false WHERE tier IS NOT NULL AND coalesce(floor_from_cost,false)");
}

/**
 * PR 3.5: puts single rows of a pack into the vault of a person who also sends it, inside the caller's transaction. Only these rows are
 * touched, so an edit of theirs that has not been sent stays. `floors` are the team's floors for people without cost, for a guardrail whose
 * floor is no longer based on cost. Items and customers are never deleted, because sales lines may still point at them.
 */
export async function applyRows(e: Engine, pack: PackId, list: readonly { part: number; after: Array<Array<string | null>>; key: string }[], floors: ReadonlyMap<string, string | null> = new Map()): Promise<Change[]> {
  const def = PACKS[pack], out: Change[] = [], tag = Q(`shared:${pack}`);
  for (const [i, p] of def.parts.entries()) {
    const mine = list.filter(c => c.part === i); if (!mine.length) continue;
    const types = p.key.map(k => p.columns.find(c => c.name === k)!.type), names = p.columns.map(c => c.name), cols = names.join(","), keys = `md_keys_${pack}_${i}`, tmp = `md_rows_${pack}_${i}`;
    const sql = (t: ColType) => t === "flag" ? "BOOLEAN" : t === "money" ? "BIGINT" : t === "decimal" ? "DECIMAL(18,4)" : t === "date" ? "DATE" : "VARCHAR";
    await e.conn.query(`DROP TABLE IF EXISTS ${keys}; CREATE TEMP TABLE ${keys}(${p.key.map((k, j) => `${k} ${sql(types[j])}`).join(",")},gone BOOLEAN,floor BIGINT); DROP TABLE IF EXISTS ${tmp}; CREATE TEMP TABLE ${tmp}(${p.columns.map(c => `${c.name} ${sql(c.type)}`).join(",")})`);
    for (let at = 0; at < mine.length; at += 500) await e.conn.query(`INSERT INTO ${keys} VALUES ${mine.slice(at, at + 500).map(c => `(${(JSON.parse(c.key) as Array<string | null>).map((v, j) => literal(types[j], v)).join(",")},${!c.after.length},${floors.get(c.key) ?? "NULL"})`).join(",")}`);
    const all = mine.flatMap(c => c.after);
    for (let at = 0; at < all.length; at += 500) await e.conn.query(`INSERT INTO ${tmp} VALUES ${all.slice(at, at + 500).map(r => `(${p.columns.map((c, j) => literal(c.type, r[j] ?? null)).join(",")})`).join(",")}`);
    const watch = i === 0 ? CHANGED[pack] : undefined, value = async () => new Map(watch ? (await rows(e, `SELECT ${p.key.map(k => `CAST(t.${k} AS VARCHAR) AS ${k}`).join(",")},CAST(t.${watch.value} AS VARCHAR) AS v FROM ${p.table} t JOIN ${keys} k ON ${keyMatch(p.key, "k", "t")} WHERE ${p.where.replace(/(customer_id|tier) IS/, "t.$1 IS")} LIMIT ${CHANGE_LIMIT}`)).map(r => [watch.label(r), String(r.v)]) : []);
    const was = await value();
    if (pack === "items" || pack === "customers") {
      const id = p.key[0], rest = names.filter(n => n !== id);
      await e.conn.query(`UPDATE ${p.table} SET ${rest.map(n => `${n}=s.${n}`).join(",")} FROM ${tmp} s WHERE ${p.table}.${id}=s.${id};
        INSERT INTO ${p.table}(${cols},source_id) SELECT ${cols},${tag} FROM ${tmp} s WHERE NOT EXISTS(SELECT 1 FROM ${p.table} t WHERE t.${id}=s.${id})`);
    } else if (pack === "cost" && p.table === "products") {
      await e.conn.query(`UPDATE products SET current_cost=s.current_cost FROM ${tmp} s WHERE products.product_id=s.product_id; UPDATE products SET current_cost=NULL FROM ${keys} k WHERE k.gone AND products.product_id=k.product_id`);
    } else if (pack === "cost_floors") {
      await e.conn.query(`UPDATE price_guardrails SET floor=least(s.floor,target),floor_from_cost=true FROM ${tmp} s WHERE price_guardrails.tier=s.tier AND price_guardrails.category IS NOT DISTINCT FROM s.category;
        UPDATE price_guardrails SET floor=least(coalesce(k.floor,target),target),floor_from_cost=false FROM ${keys} k WHERE k.gone AND price_guardrails.tier=k.tier AND price_guardrails.category IS NOT DISTINCT FROM k.category`);
    } else if (pack === "guards") {
      await e.conn.query(`DROP TABLE IF EXISTS md_rows_keep; CREATE TEMP TABLE md_rows_keep AS SELECT t.tier,t.category,t.floor FROM price_guardrails t JOIN ${keys} k ON ${keyMatch(p.key, "k", "t")} WHERE coalesce(t.floor_from_cost,false);
        DELETE FROM price_guardrails t USING ${keys} k WHERE ${keyMatch(p.key, "k", "t")};
        INSERT INTO price_guardrails(id,scope,start,target,floor,tier,category,floor_from_cost) SELECT 'shared-'||md5(s.tier||'|'||coalesce(s.category,'')),'unit_price',s.start,s.target,least(coalesce(k.floor,s.floor),s.target),s.tier,s.category,k.floor IS NOT NULL
          FROM ${tmp} s LEFT JOIN md_rows_keep k ON k.tier=s.tier AND k.category IS NOT DISTINCT FROM s.category;
        DROP TABLE md_rows_keep`);
    } else {
      // A row that comes with an ID another row here already has gets a new one: the ID only names the row in the vault that made it.
      const own = names.includes("id") && !p.key.includes("id"), read = own ? names.map(n => n === "id" ? `CASE WHEN n>1 OR EXISTS(SELECT 1 FROM ${p.table} x WHERE x.id=s.id) THEN gen_random_uuid()::VARCHAR ELSE s.id END` : `s.${n}`).join(",") : cols;
      const extra = pack === "cost" ? p.table === "vendor_costs" ? [",source_file,source_id", `,'shared',${tag}`] : ["", ""] : [",source_id", `,${tag}`];
      await e.conn.query(`DELETE FROM ${p.table} t USING ${keys} k WHERE ${keyMatch(p.key, "k", "t")} AND (${p.where.replace(/customer_id IS/, "t.customer_id IS")});
        INSERT INTO ${p.table}(${cols}${extra[0]}) SELECT ${read}${extra[1]} FROM ${own ? `(SELECT *,row_number() OVER(PARTITION BY id) AS n FROM ${tmp}) s` : tmp}`);
    }
    const now = await value();
    for (const key of new Set([...was.keys(), ...now.keys()])) if (was.get(key) !== now.get(key)) out.push({ key, before: was.get(key) ?? null, after: now.get(key) ?? null });
    await e.conn.query(`DROP TABLE ${tmp}; DROP TABLE ${keys}`);
  }
  return out;
}

/**
 * SQL-backed apply of one pack inside the caller's transaction. A received row replaces the device's own row with the
 * same key; rows from an earlier copy of the same pack that the new copy no longer has are removed (prices, guardrails
 * and vendor costs). Items and customers are never deleted, because sales lines may still point at them.
 */
export async function applyPack(e: Engine, pack: PackId, data: PackData): Promise<{ rows: number; changes: Change[] }> {
  scanPack(pack, data);
  const def = PACKS[pack], tag = Q(`shared:${pack}`);
  let changes: Change[] = [];
  for (const [i, p] of def.parts.entries()) {
    const d = data[i], tmp = `md_share_${pack}_${i}`, held = p.columns.slice(0, d.columns.length);
    await e.conn.query(`DROP TABLE IF EXISTS ${tmp}; CREATE TEMP TABLE ${tmp}(${held.map(c => `${c.name} ${c.type === "flag" ? "BOOLEAN" : c.type === "money" ? "BIGINT" : c.type === "decimal" ? "DECIMAL(18,4)" : c.type === "date" ? "DATE" : "VARCHAR"}`).join(",")})`);
    for (let at = 0; at < d.rows.length; at += 500)
      await e.conn.query(`INSERT INTO ${tmp} VALUES ${d.rows.slice(at, at + 500).map(r => `(${r.map((v, j) => literal(p.columns[j].type, v)).join(",")})`).join(",")}`);
    const names = held.map(c => c.name), cols = names.join(",");
    const watch = i === 0 ? CHANGED[pack] : undefined;
    if (watch) await e.conn.query(`DROP TABLE IF EXISTS md_share_before; CREATE TEMP TABLE md_share_before AS SELECT ${p.key.join(",")},CAST(${watch.value} AS VARCHAR) AS v FROM ${p.table} WHERE ${p.where}`);
    if (pack === "items" || pack === "customers") {
      const id = p.key[0], rest = names.filter(n => n !== id);
      await e.conn.query(`UPDATE ${p.table} SET ${rest.map(n => `${n}=s.${n}`).join(",")} FROM ${tmp} s WHERE ${p.table}.${id}=s.${id};
        INSERT INTO ${p.table}(${cols},source_id) SELECT ${cols},${tag} FROM ${tmp} s WHERE NOT EXISTS(SELECT 1 FROM ${p.table} t WHERE t.${id}=s.${id})`);
    } else if (pack === "cost" && p.table === "products") {
      await e.conn.query(`UPDATE products SET current_cost=s.current_cost FROM ${tmp} s WHERE products.product_id=s.product_id`);
    } else if (pack === "cost" && p.table === "cost_basis_settings") {
      await e.conn.query(`DELETE FROM cost_basis_settings; INSERT INTO cost_basis_settings SELECT ${cols} FROM ${tmp}`);
    } else if (pack === "cost") {
      await e.conn.query(`DELETE FROM vendor_costs WHERE source_id=${tag} OR id IN (SELECT id FROM ${tmp});
        INSERT INTO vendor_costs(${cols},source_file,source_id) SELECT ${cols},'shared',${tag} FROM ${tmp}`);
    } else if (pack === "cost_floors") {
      await e.conn.query(`UPDATE price_guardrails SET floor=s.floor,floor_from_cost=true FROM ${tmp} s WHERE price_guardrails.tier=s.tier AND price_guardrails.category IS NOT DISTINCT FROM s.category AND s.floor<=price_guardrails.target`);
    } else if (pack === "guards") {
      // A copy without cost carries the target in place of a floor based on cost. A floor this device already holds as
      // based on cost is kept (while it is still at or under the new target), so a publisher who imports a sales copy
      // never loses real floors; cost_floors, when present, then sets them from the file.
      await e.conn.query(`DROP TABLE IF EXISTS md_share_keep; CREATE TEMP TABLE md_share_keep AS SELECT tier,category,floor FROM price_guardrails WHERE tier IS NOT NULL AND coalesce(floor_from_cost,false);
        DELETE FROM price_guardrails t WHERE tier IS NOT NULL AND (EXISTS(SELECT 1 FROM ${tmp} s WHERE ${keyMatch(p.key, "s", "t")}) OR t.id LIKE 'shared-%');
        INSERT INTO price_guardrails(id,scope,start,target,floor,tier,category,floor_from_cost) SELECT 'shared-'||md5(s.tier||'|'||coalesce(s.category,'')),'unit_price',s.start,s.target,
          CASE WHEN k.floor IS NOT NULL AND k.floor<=s.target THEN k.floor ELSE s.floor END,s.tier,s.category,coalesce(k.floor<=s.target,false)
          FROM ${tmp} s LEFT JOIN md_share_keep k ON k.tier=s.tier AND k.category IS NOT DISTINCT FROM s.category;
        DROP TABLE md_share_keep`);
    } else {
      await e.conn.query(`DELETE FROM price_matrix t WHERE ${p.where} AND (t.source_id=${tag} OR EXISTS(SELECT 1 FROM ${tmp} s WHERE ${keyMatch(p.key, "s", "t")}) OR t.id IN (SELECT id FROM ${tmp}));
        INSERT INTO price_matrix(${cols},source_id) SELECT ${cols},${tag} FROM ${tmp}`);
    }
    if (watch) {
      const found = await rows(e, `SELECT ${p.key.map(k => `CAST(coalesce(n.${k},b.${k}) AS VARCHAR) AS ${k}`).join(",")},b.v AS before,CAST(n.${watch.value} AS VARCHAR) AS after
        FROM (SELECT * FROM ${p.table} WHERE ${p.where}) n FULL OUTER JOIN md_share_before b ON ${keyMatch(p.key, "n", "b")}
        WHERE b.v IS DISTINCT FROM CAST(n.${watch.value} AS VARCHAR) ORDER BY 1,2 LIMIT ${CHANGE_LIMIT}`);
      changes = found.map(r => ({ key: watch.label(r), before: r.before === null ? null : String(r.before), after: r.after === null ? null : String(r.after) }));
      await e.conn.query("DROP TABLE md_share_before");
    }
    await e.conn.query(`DROP TABLE ${tmp}`);
  }
  return { rows: data.reduce((n, d) => n + d.rows.length, 0), changes };
}
