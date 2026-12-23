import { ensureParquet } from '../vault/parquet-engine';
import { convertAmountParts } from '../vault/currency';
import {validateRebateGroups,rebateCommitSql} from '../rebate/import';
// DuckDB side of the Import Studio: stage converted files, validate exactly, find
// duplicates, then commit or remove with source tracking. Only row/column
// locations and fixed messages leave this module; engine errors (which can embed
// cell values) are replaced by generic text.
import * as duckdb from "@duckdb/duckdb-wasm";
import type { Engine } from "../vault/engine";
import { sqlText } from "../spike/exact";
import { StudioError, ROLE_FIELDS, columnLetter, type Alignment, type DateFormat, type Field, type Role, type Settings } from "./formats";
import { msg } from "../i18n/core";
// Staged values are canonical (cleaned in JS: dot decimals, ISO dates), one column per
// ROLE_FIELDS entry. `alignment` maps fields back to source columns for issue labels.
export type StagedFile = { ord: number; role: Role; name: string; bytes: number; fingerprint: string; alignment: Alignment; settings: Settings; keyed: boolean; headers: string[]; colOffset: number; generatedIds?: boolean;
  /** Sales fields taken from the batch's order header file (6A). */
  fromHeader?: string[];
  /** Cost is quantity x the item list's current cost (6A). */
  itemCost?: boolean };
const CANONICAL: Pick<Settings, "decimal" | "dateFormat"> = { decimal: "dot", dateFormat: "YYYY-MM-DD" };
const STRPTIME: Record<DateFormat, string> = { "YYYY-MM-DD": "%Y-%m-%d", "MM/DD/YYYY": "%m/%d/%Y", "DD/MM/YYYY": "%d/%m/%Y", "DD.MM.YYYY": "%d.%m.%Y", "DD-MM-YYYY": "%d-%m-%Y" };
const q = (name: string) => `"${name}"`;
const stage = (role: Role) => `st_${role}`, typed = (role: Role) => `ty_${role}`;
/** Output column name and SQL type for a canonical field (amounts become whole cents). */
export function output(field: Field) {
  if (field.type === "amount") return { name: field.name.replace(/_amount$/, "") + (field.name.endsWith("_amount") ? "_cents" : ""), type: "BIGINT" };
  return { name: field.name, type: field.type === "line_id" ? "BIGINT" : field.type === "date" ? "DATE" : field.type==='rate'?'DECIMAL(6,3)':field.type.startsWith("quantity") ? "DECIMAL(18,4)" : "VARCHAR" };
}
/** The most whole digits a quantity may have, imported or typed: up to 999,999,999.9999 (stress test S11). */
export const MAX_QUANTITY_DIGITS = 9;
/** ok and value of one staged field. An amount's value is a column (`__v_<field>`) that `pre` computes beforehand,
 * from its parsed text (`__m_<field>`, `micro`), so each amount is parsed once per row (QA 30 Nov 2026). */
function fieldSql(field: Field, settings: Pick<Settings, "decimal" | "dateFormat">, rate = "1"): { ok: string; value: string; micro?: string; pre?: string } {
  const x = q(field.name), sep = settings.decimal === "comma" ? "," : "\\.", fmt = sqlText(STRPTIME[settings.dateFormat]);
  const num = (digits: number, scale: number) => `regexp_full_match(${x},'^(0|[1-9][0-9]{0,${digits}})(${sep}[0-9]{1,${scale}})?$')`;
  const dec = (scale: number) => `try_cast(replace(${x},',','.') AS DECIMAL(18,${scale}))`;
  switch (field.type) {
    case "line_id": return { ok: `regexp_full_match(${x},'^[1-9][0-9]{0,17}$')`, value: `try_cast(${x} AS BIGINT)` };
    case "id": return { ok: `length(${x})<=64 AND NOT regexp_matches(${x},'[\\x00-\\x1f\\x7f]')`, value: x };
    case "text": case "code": return { ok: `length(${x})<=${field.max ?? 200}`, value: x };
    case "date": return { ok: `year(try_strptime(${x},${fmt})) BETWEEN 1900 AND 2100`, value: `CAST(try_strptime(${x},${fmt}) AS DATE)` };
    // Stress test S11 (17 Dec 2026): quantities up to 999,999,999.9999 (MAX_QUANTITY_DIGITS whole digits), so quantity x price
    // never overflows the exact sums that every report computes.
    case "quantity": return { ok: `${num(MAX_QUANTITY_DIGITS - 1, 4)} AND ${dec(4)}>0`, value: dec(4) };
    case "quantity0": return { ok: num(MAX_QUANTITY_DIGITS - 1, 4), value: dec(4) };
    case 'rate':return {ok:`${num(2,3)} AND ${dec(3)}<=100`,value:dec(3)};
    case "amount": { const parts = convertAmountParts(x, rate), m = q(`__m_${field.name}`), value = q(`__v_${field.name}`);
      // At rate one the converter already rounded to cents. The syntax guard
      // permits at most 13 whole digits and two decimals, so multiplication
      // by 100 is exact and fits a BIGINT without the micro-unit FX path.
      if (rate === "1" && settings.decimal === "dot") return {
        ok: `${num(12, 2)} AND ${value} IS NOT NULL`, value,
        pre: `CAST(try_cast(${x} AS DECIMAL(15,2)) * 100 AS BIGINT) AS ${value}`,
      };
      return { ok: `${num(12, rate === "1" ? 2 : 6)} AND ${value} IS NOT NULL`, value, micro: `${parts.micro} AS ${m}`, pre: `${parts.cents(m)} AS ${value}` }; }
  }
}
/** The message for an issue code. Pass the file's role: field names repeat across roles with other rules (a sales
 *  quantity must be above zero, a purchases quantity may be zero), and without it the first role's field is used. */
export function issueMessage(code: string, settings: Settings, role?: Role) {
  if(code==='entry_kind:invalid'||code==='quantity:receipt')return msg('supplier.purchaseIssue');
  if(code==='calculation_mode:invalid')return msg('rebate.modeIssue');
  if(code==='rebate_treatment:invalid')return msg('rebate.treatmentIssue');
  if(code==='party_type:invalid')return msg('rebate.partyIssue');
  if(code.startsWith('program_id:')&&!['program_id:required','program_id:invalid'].includes(code)||['calculation_mode:invalid','rebate_treatment:invalid','party_type:invalid','period_end:range','threshold_amount:required','rate_percent:invalid'].includes(code))return msg('rebate.agreementIssue');
  const [name, kind] = code.split(":"), field = (role ? ROLE_FIELDS[role] : Object.values(ROLE_FIELDS).flat()).find(f => f.name === name);
  if (code === "duplicate_row") return msg("issue.exactCopyOfAn");
  if (code === "duplicate_key") return msg("issue.repeatsTheKeyOf");
  if (code === "exists") return msg("issue.alreadyLoadedFromAnother");
  if (code === "scope") return msg("issue.giveAProductId");
  if (code === "valid_to:range") return msg("issue.validToMustBe");
  if (code === "no_header") return msg("issue.noRowInThe");
  if (kind === "required") return msg("issue.isRequiredButEmpty", { name });
  if (code === "credit:sign") return msg("issue.aReturnWithA");
  if (kind === "negative") return name === "quantity" ? msg("issue.negativeQuantityAReturn") : msg("issue.negativeOnAPositive", { name });
  switch (field?.type) {
    case "line_id": return msg("issue.useAPositiveWhole");
    case "id": return msg("issue.useAnIdOf");
    case "text": case "code": return msg("issue.useAtMostCharacters", { value: field.max ?? 200 });
    case "date": return msg("issue.useARealDate", { dateFormat: settings.dateFormat });
    case "quantity": return msg("issue.useAQuantityAbove", { value: msg(settings.decimal === "comma" ? "issue.decimalComma" : "issue.decimalDot") });
    case "quantity0": return msg("issue.useANonNegative2", { value: msg(settings.decimal === "comma" ? "issue.decimalComma" : "issue.decimalDot") });
    case "amount": return msg("issue.useANonNegative", { value: msg(settings.decimal === "comma" ? "issue.decimalComma" : "issue.decimalDot") });
  }
  return msg("issue.invalidValue");
}
/** Source column label for an error code: the letter (or field name for JSON/XML). */
export function issueColumn(code: string, file: StagedFile) {
  const name = code.split(":")[0], at = file.alignment.find(a => a.field === name);
  if (!at) return "";
  return file.keyed ? file.headers[at.index] : columnLetter(file.colOffset + at.index);
}
export const CODES = (role: Role) => [...ROLE_FIELDS[role].flatMap(f => [`${f.name}:required`, `${f.name}:invalid`, `${f.name}:negative`]), "duplicate_row", "duplicate_key", "exists", "scope", "valid_to:range", "no_header",...(role==='purchases'?['quantity:receipt']:[]),...(role==='rebate_agreement'?['program_id:incomplete','program_id:overlap','program_id:metadata','program_id:tiers','period_end:range']:[])];
const KEYS: Record<Role, string[]> = {
  purchases:["supplier","receipt_ref","line_id"], cost_index:["index_name","period_date"], inventory:["product_id","location"],
  rebate_agreement:['program_id','threshold_amount'],
  sales_history: ["line_id"], item_master: ["product_id"], customer_list: ["customer_id"], order_header: ["invoice_id"],
  vendor_cost: ["vendor", "product_id", "effective_date"], price_list: ["product_id", "category", "customer_id", "tier", "qty_break", "valid_from"],
  ar_aging: ["customer_id"],
};
export async function resetStage(engine: Engine) {
  for (const role of Object.keys(KEYS) as Role[]) await engine.conn.query(`DROP TABLE IF EXISTS temp.${stage(role)}; DROP TABLE IF EXISTS temp.${typed(role)}`);
  await engine.conn.query("DROP TABLE IF EXISTS temp.studio_files; DROP TABLE IF EXISTS temp.studio_messages; DROP TABLE IF EXISTS temp.studio_affected; DROP TABLE IF EXISTS temp.studio_headers; DROP TABLE IF EXISTS temp.studio_unjoined");
}
export async function createStage(engine: Engine, role: Role) {
  const cols = ROLE_FIELDS[role].map(f => `${q(f.name)} VARCHAR`).join(",");
  await engine.conn.query(`CREATE TEMP TABLE ${stage(role)}(file_ord INTEGER, src_row BIGINT, ${cols})`);
}
/** A converted CSV can be read directly by validation without materializing its raw strings in DuckDB. */
export async function openStageFile(engine: Engine, file: StagedFile, blob: Blob) {
  const path = `studio-${crypto.randomUUID()}.csv`, width = ROLE_FIELDS[file.role].length;
  await engine.db.registerFileHandle(path, new File([blob], path), duckdb.DuckDBDataProtocol.BROWSER_FILEREADER, true);
  const columns = ["__md_row", ...Array.from({ length: width }, (_, i) => `c${i}`)].map(c => `${sqlText(c)}:'VARCHAR'`).join(",");
  const values = ROLE_FIELDS[file.role].map((f, i) => `nullif(c${i},'') AS ${q(f.name)}`).join(",");
  const select = `SELECT ${file.ord} AS file_ord, CAST(__md_row AS BIGINT) AS src_row, ${values} FROM read_csv(${sqlText(path)},header=true,auto_detect=false,delim=',',quote='"',escape='"',strict_mode=true,columns={${columns}})`;
  return { select, close: async () => { await engine.db.dropFile(path); } };
}

/** Load a converted CSV into a mutable stage (used where header joins amend the raw rows). */
export async function stageFile(engine: Engine, file: StagedFile, blob: Blob) {
  const source = await openStageFile(engine, file, blob);
  try {
    await engine.conn.query(`INSERT INTO ${stage(file.role)} ${source.select}`);
  } finally { await source.close(); }
}
/** Build typed rows with the first failing field per row, then mark duplicates. */
export async function validate(engine: Engine, role: Role, files: StagedFile[], replaces: string | null, sources?: ReadonlyMap<number, string>) {
  const fields = ROLE_FIELDS[role];
  const parts = files.filter(f => f.role === role).map(file => {
    const sql = fields.map(f => ({ f, ...fieldSql(f, CANONICAL, file.settings.fxRate ?? "1"), out: output(f) }));
    const signed = (f: Field) => f.type === "amount" || f.type.startsWith("quantity");
    const err = `coalesce(${sql.map(s => `CASE WHEN ${q(s.f.name)} IS NULL THEN ${s.f.required ? sqlText(s.f.name + ":required") : "NULL"}${signed(s.f) ? ` WHEN ${q(s.f.name)} LIKE '-%' THEN ${sqlText(s.f.name + ":negative")}` : ""} WHEN NOT coalesce(${s.ok},false) THEN ${sqlText(s.f.name + ":invalid")} END`).join(",")})`;
    // Amounts are parsed (micro) and rounded (pre) in inner queries, so the checks below read columns, not text.
    const micro = sql.flatMap(s => s.micro ? [s.micro] : []), pre = sql.flatMap(s => s.pre ? [s.pre] : []);
    const source = sources ? `(${sources.get(file.ord)})` : `(SELECT * FROM ${stage(role)} WHERE file_ord=${file.ord})`;
    const from = `(SELECT *${pre.map(p => ", " + p).join("")} FROM (SELECT *${micro.map(p => ", " + p).join("")} FROM ${source}))`;
    return `SELECT file_ord, src_row, ${sql.map(s => `CASE WHEN ${q(s.f.name)} IS NOT NULL AND coalesce(${s.ok},false) THEN ${s.value} END::${s.out.type} AS ${q(s.out.name)}`).join(",")}, ${err} AS err FROM ${from}`;
  });
  await engine.conn.query(`CREATE TEMP TABLE ${typed(role)} AS ${parts.join(" UNION ALL ")}`);
  const t = typed(role), outs = fields.map(f => q(output(f).name)), key = KEYS[role].map(k => q(output(fields.find(f => f.name === k)!).name));
  if (role === "price_list") await engine.conn.query(`UPDATE ${t} SET err='scope' WHERE err IS NULL AND product_id IS NULL AND category IS NULL; UPDATE ${t} SET err='valid_to:range' WHERE err IS NULL AND valid_to IS NOT NULL AND valid_to<=valid_from`);
  if(role==='purchases')await engine.conn.query(`UPDATE ${t} SET err='entry_kind:invalid' WHERE err IS NULL AND (entry_kind IS NULL OR entry_kind NOT IN ('receipt','return','credit_memo'));UPDATE ${t} SET err='quantity:receipt' WHERE err IS NULL AND entry_kind IN ('receipt','return') AND quantity<=0`);
  const hash = `md5(concat_ws('|',${outs.map(c => `coalesce(${c}::VARCHAR,'\u0001')`).join(",")}))`;
  // 6A: a window over every row (1M rows with md5 strings) exhausted the 512 MB budget. A
  // 64-bit hash count finds the few keys that repeat; the exact window runs on those rows only.
  // A hash collision only adds rows to the exact check; it never marks a row by itself.
  const keyed = (cols: string[]) => `hash(${cols.map(k => `coalesce(${k}::VARCHAR,'')`).join(",")})`;
  const repeats = async (expr: string, where: string) => {
    await engine.conn.query(`DROP TABLE IF EXISTS temp.studio_repeats; CREATE TEMP TABLE studio_repeats AS SELECT ${expr} AS k FROM ${t} WHERE ${where} GROUP BY 1 HAVING count(*)>1`);
    return Number((await engine.conn.query("SELECT count(*)::VARCHAR AS n FROM studio_repeats")).toArray()[0].n) > 0;
  };
  if (await repeats(keyed(key), "err IS NULL")) await engine.conn.query(`UPDATE ${t} SET err=d.code FROM (
SELECT file_ord, src_row, CASE WHEN h=first_h THEN 'duplicate_row' ELSE 'duplicate_key' END AS code FROM (
 SELECT file_ord, src_row, ${hash} AS h, first_value(${hash}) OVER w AS first_h, row_number() OVER w AS rn FROM ${t} WHERE err IS NULL AND ${keyed(key)} IN (SELECT k FROM studio_repeats)
 WINDOW w AS (PARTITION BY ${key.map(k => `coalesce(${k}::VARCHAR,'')`).join(",")} ORDER BY file_ord, src_row)) WHERE rn>1) d
WHERE ${t}.file_ord=d.file_ord AND ${t}.src_row=d.src_row`);
  // The storage key is source + line_id: a line identifier must be unique within its file, too.
  if(role==='purchases')await engine.conn.query(`UPDATE ${t} SET err='duplicate_key' FROM (SELECT file_ord,src_row FROM (SELECT file_ord,src_row,row_number() OVER(PARTITION BY file_ord,line_id ORDER BY src_row) n FROM ${t} WHERE err IS NULL) WHERE n>1) d WHERE ${t}.file_ord=d.file_ord AND ${t}.src_row=d.src_row`);
  // Generated line IDs differ per row, so exact copies are found on every other field.
  const generated = files.filter(f => f.role === role && f.generatedIds).map(f => f.ord);
  if (role === "sales_history" && generated.length) {
    const others = outs.filter(c => c !== '"line_id"'), rest = `md5(concat_ws('|',${others.map(c => `coalesce(${c}::VARCHAR,'\u0001')`).join(",")}))`;
    const scope = `err IS NULL AND file_ord IN (${generated.join(",")})`;
    if (await repeats(keyed(others), scope)) await engine.conn.query(`UPDATE ${t} SET err='duplicate_row' FROM (
SELECT file_ord, src_row FROM (SELECT file_ord, src_row, row_number() OVER (PARTITION BY ${rest} ORDER BY file_ord, src_row) AS rn FROM ${t} WHERE ${scope} AND ${keyed(others)} IN (SELECT k FROM studio_repeats)) WHERE rn>1) d
WHERE ${t}.file_ord=d.file_ord AND ${t}.src_row=d.src_row`);
  }
  await engine.conn.query("DROP TABLE IF EXISTS temp.studio_repeats");
  // Rows of the file being replaced do not count as existing.
  const other = (alias = "") => replaces ? `${alias}source_id IS DISTINCT FROM ${sqlText(replaces)}` : "true";
  // PR 3.5: rows that came from the team are nobody's earlier file here: an import updates them (commitSql).
  const mine = (alias = "") => `${other(alias)} AND NOT ${TEAM(alias)}`;
  const exists: Record<typeof role, string> = {
    rebate_agreement:'false',
    cost_index: `EXISTS(SELECT 1 FROM cost_index_points x WHERE x.index_name=${t}.index_name AND x.period_date=${t}.period_date AND ${other('x.')})`,
    // A stock file is a snapshot: a newer import replaces the same item and location (commitSql), never "exists".
    inventory: 'false',
    purchases: `EXISTS(SELECT 1 FROM purchases p WHERE p.supplier=${t}.supplier AND p.receipt_ref=${t}.receipt_ref AND p.line_id=${t}.line_id AND ${other('p.')})`,
    sales_history: `line_id IN (SELECT line_id FROM sales_lines WHERE ${other()})`,
    item_master: `product_id IN (SELECT product_id FROM products WHERE source_id IS NOT NULL AND ${mine()})`,
    customer_list: `customer_id IN (SELECT customer_id FROM customers WHERE source_id IS NOT NULL AND ${mine()})`,
    vendor_cost: `EXISTS (SELECT 1 FROM vendor_costs v WHERE v.vendor=${t}.vendor AND v.product_id=${t}.product_id AND v.effective_date=${t}.effective_date AND ${mine("v.")})`,
    price_list: `EXISTS (SELECT 1 FROM price_matrix p WHERE p.product_id IS NOT DISTINCT FROM ${t}.product_id AND p.category IS NOT DISTINCT FROM ${t}.category AND p.customer_id IS NOT DISTINCT FROM ${t}.customer_id AND p.tier IS NOT DISTINCT FROM ${t}.tier AND p.qty_break=coalesce(${t}.qty_break,0) AND p.valid_from=${t}.valid_from AND ${mine("p.")})`,
    order_header: "false", // headers are never stored, so nothing can already exist
    // One AR aging profile per customer: a newer aging report replaces the old file (Replace…).
    ar_aging: `customer_id IN (SELECT customer_id FROM credit_profiles WHERE ${other()})`,
  };
  await engine.conn.query(`UPDATE ${t} SET err='exists' WHERE err IS NULL AND ${exists[role]}`);
  if(role==='rebate_agreement')await validateRebateGroups(engine,t,replaces);
}
const SALES = stage("sales_history"), TY_SALES = typed("sales_history");
/** Fix Later needs the original strings only for rejected rows. Drop the CSV handles after copying those rows. */
export async function retainRejectedSales(engine: Engine, sources: ReadonlyMap<number, string>,
  retain?: (ord: number, ids: Set<number>) => Promise<void>) {
  await createStage(engine, "sales_history");
  const files = await counts(engine, "sales_history");
  const rejected = files.filter(file => file.bad !== "0");
  const bad = rejected.reduce((n, f) => n + Number(f.bad), 0);
  if (bad) checkStageSize(files.reduce((n, f) => n + Number(f.ok), bad), 0, false, 0, bad);
  for (const { ord, ok, bad } of rejected) {
    if (retain && Number(ok) + Number(bad) >= 100_000) {
      const result = await engine.conn.query(`SELECT src_row FROM ${TY_SALES} WHERE file_ord=${ord} AND err IS NOT NULL`);
      await retain(ord, new Set(result.toArray().map(r => Number(r.src_row))));
      continue;
    }
    await engine.conn.query(`INSERT INTO ${SALES} SELECT s.* FROM (${sources.get(ord)}) s
 SEMI JOIN (SELECT src_row FROM ${TY_SALES} WHERE file_ord=${ord} AND err IS NOT NULL) r USING (src_row)`);
  }
}
/**
 * 6A header/line exports: fill the customer and date of staged sales lines from the
 * batch's valid order header rows, matched by invoice number. Call after the header
 * file is validated and before the sales lines are. Returns the invoice numbers'
 * coverage; lines without a header row are marked by markUnjoined after validation.
 */
export async function joinHeaders(engine: Engine, files: StagedFile[]) {
  await engine.conn.query("DROP TABLE IF EXISTS temp.studio_headers; DROP TABLE IF EXISTS temp.studio_unjoined");
  const joined = files.filter(f => f.role === "sales_history" && f.fromHeader?.length);
  if (!joined.length) return;
  await engine.conn.query(`CREATE TEMP TABLE studio_headers AS SELECT invoice_id, customer_id, strftime(sale_date,'%Y-%m-%d') AS sale_date, freight_cents FROM ${typed("order_header")} WHERE err IS NULL;
CREATE TEMP TABLE studio_unjoined AS SELECT file_ord, src_row FROM ${SALES} s WHERE file_ord IN (${joined.map(f => f.ord).join(",")}) AND NOT EXISTS (SELECT 1 FROM studio_headers h WHERE h.invoice_id=s.invoice_id)`);
  const out = new Map<number, { joined: number; unjoined: number }>();
  for (const f of joined) {
    const set = (f.fromHeader ?? []).filter(x => x === "customer_id" || x === "sale_date").map(x => `${q(x)}=h.${q(x)}`);
    if (set.length) await engine.conn.query(`UPDATE ${SALES} SET ${set.join(",")} FROM studio_headers h WHERE ${SALES}.file_ord=${f.ord} AND ${SALES}.invoice_id=h.invoice_id`);
    const r = (await engine.conn.query(`SELECT count(*)::VARCHAR AS n, (SELECT count(*) FROM studio_unjoined WHERE file_ord=${f.ord})::VARCHAR AS u FROM ${SALES} WHERE file_ord=${f.ord}`)).toArray()[0];
    out.set(f.ord, { joined: Number(r.n) - Number(r.u), unjoined: Number(r.u) });
  }
  return out;
}
/** Drop staged lines of one file outside a date range (dates that came from the header file). Returns how many. */
export async function dropOutsideRange(engine: Engine, ord: number, range: { from: string | null; to: string | null }) {
  const cond = [range.from ? `sale_date<${sqlText(range.from)}` : null, range.to ? `sale_date>${sqlText(range.to)}` : null].filter(Boolean).join(" OR ");
  if (!cond) return 0;
  const where = `file_ord=${ord} AND sale_date IS NOT NULL AND (${cond})`;
  const n = Number((await engine.conn.query(`SELECT count(*)::VARCHAR AS n FROM ${SALES} WHERE ${where}`)).toArray()[0].n);
  if (n) await engine.conn.query(`DELETE FROM ${SALES} WHERE ${where}; DELETE FROM studio_unjoined WHERE file_ord=${ord} AND src_row NOT IN (SELECT src_row FROM ${SALES} WHERE file_ord=${ord})`);
  return n;
}
/** Lines whose customer or date had to come from a header row that does not exist (after validation). */
export async function markUnjoined(engine: Engine, files: StagedFile[]) {
  const ords = files.filter(f => f.role === "sales_history" && f.fromHeader?.some(x => x === "customer_id" || x === "sale_date")).map(f => f.ord);
  if (!ords.length) return;
  await engine.conn.query(`UPDATE ${TY_SALES} SET err='no_header' WHERE file_ord IN (${ords.join(",")}) AND EXISTS (SELECT 1 FROM studio_unjoined u WHERE u.file_ord=${TY_SALES}.file_ord AND u.src_row=${TY_SALES}.src_row)`);
}
/**
 * Spread each header's freight over its valid lines in proportion to their list amounts
 * (equally when they are all zero). Whole cents: each line gets the floor of its share and
 * the leftover cents go to the largest remainders, so the lines add up to the header exactly.
 * Returns the number of headers with freight whose lines all failed (their freight is not loaded).
 */
export async function spreadFreight(engine: Engine, files: StagedFile[]) {
  const ords = files.filter(f => f.role === "sales_history" && f.fromHeader?.includes("freight_amount")).map(f => f.ord);
  if (!ords.length) return { spread: 0, unspread: 0 };
  const scope = `file_ord IN (${ords.join(",")})`;
  await engine.conn.query(`UPDATE ${TY_SALES} SET freight_cents=0 WHERE ${scope} AND err IS NULL`);
  // Keep every invoice together, including lines from different files. The two
  // allocation windows otherwise materialize the whole import at once.
  const lineCount=Number((await engine.conn.query(`SELECT count(*) AS n FROM ${TY_SALES} WHERE ${scope} AND err IS NULL`)).toArray()[0].n);
  const partitions=Math.max(1,Math.ceil(lineCount/50000));
  for(let part=0;part<partitions;part++){
    const bucket=partitions===1?"":`AND hash(t.invoice_id)%${partitions}=${part}`;
    await engine.conn.query(`UPDATE ${TY_SALES} SET freight_cents=a.cents FROM (
WITH l AS (SELECT t.file_ord, t.src_row, t.invoice_id, t.list_cents::HUGEINT AS list, h.freight_cents::HUGEINT AS f FROM ${TY_SALES} t JOIN studio_headers h ON h.invoice_id=t.invoice_id WHERE t.err IS NULL AND t.${scope} AND h.freight_cents>0 ${bucket}),
w AS (SELECT *, sum(list) OVER (PARTITION BY invoice_id) AS tot, count(*) OVER (PARTITION BY invoice_id) AS n FROM l),
b AS (SELECT *, CASE WHEN tot>0 THEN list ELSE 1 END AS wt, CASE WHEN tot>0 THEN tot ELSE n END AS den FROM w),
c AS (SELECT *, (f*wt)//den AS base, (f*wt)%den AS rem FROM b),
d AS (SELECT *, f-sum(base) OVER (PARTITION BY invoice_id) AS leftover, row_number() OVER (PARTITION BY invoice_id ORDER BY rem DESC, file_ord, src_row) AS rk FROM c)
SELECT file_ord, src_row, (base+CASE WHEN rk<=leftover THEN 1 ELSE 0 END)::BIGINT AS cents FROM d) a
WHERE ${TY_SALES}.file_ord=a.file_ord AND ${TY_SALES}.src_row=a.src_row`);
  }
  const r = (await engine.conn.query(`SELECT count(DISTINCT h.invoice_id) FILTER (WHERE v.invoice_id IS NOT NULL)::VARCHAR AS spread, count(DISTINCT h.invoice_id) FILTER (WHERE v.invoice_id IS NULL)::VARCHAR AS unspread
FROM studio_headers h JOIN (SELECT DISTINCT invoice_id FROM ${SALES} WHERE ${scope}) s ON s.invoice_id=h.invoice_id
LEFT JOIN (SELECT DISTINCT invoice_id FROM ${TY_SALES} WHERE ${scope} AND err IS NULL) v ON v.invoice_id=h.invoice_id WHERE h.freight_cents>0`)).toArray()[0];
  return { spread: Number(r.spread), unspread: Number(r.unspread) };
}
/**
 * 6A: cost from the item list. Valid lines of these files get quantity x the item's current
 * cost, rounded half away from zero to the cent: from a valid item list row in this batch,
 * else from the item already in the vault. Lines whose item has no cost stay unknown.
 */
export async function fillItemCost(engine: Engine, files: StagedFile[], batchItems: boolean) {
  const ords = files.filter(f => f.role === "sales_history" && f.itemCost).map(f => f.ord);
  if (!ords.length) return { costed: 0, unknown: 0 };
  const scope = `file_ord IN (${ords.join(",")})`;
  await engine.conn.query(`UPDATE ${TY_SALES} SET cost_cents=CAST(round(CAST(${TY_SALES}.quantity AS DECIMAL(38,4))*c.cost) AS BIGINT) FROM (
SELECT product_id, cost FROM (SELECT product_id, current_cost::DECIMAL(18,0) AS cost, 0 AS pri FROM ${batchItems ? `${typed("item_master")} WHERE err IS NULL AND current_cost IS NOT NULL` : "products WHERE false"}
 UNION ALL SELECT product_id, current_cost::DECIMAL(18,0), 1 FROM products WHERE current_cost IS NOT NULL) QUALIFY row_number() OVER (PARTITION BY product_id ORDER BY pri)=1) c
WHERE ${TY_SALES}.product_id=c.product_id AND ${TY_SALES}.${scope} AND ${TY_SALES}.quantity IS NOT NULL`);
  const r = (await engine.conn.query(`SELECT count(*) FILTER (WHERE cost_cents IS NOT NULL)::VARCHAR AS costed, count(*) FILTER (WHERE cost_cents IS NULL)::VARCHAR AS unknown FROM ${TY_SALES} WHERE ${scope} AND err IS NULL`)).toArray()[0];
  return { costed: Number(r.costed), unknown: Number(r.unknown) };
}
export async function counts(engine: Engine, role: Role) {
  return (await engine.conn.query(`SELECT file_ord, count(*) FILTER (WHERE err IS NULL)::VARCHAR AS ok, count(*) FILTER (WHERE err IS NOT NULL)::VARCHAR AS bad, count(*) FILTER (WHERE err='quantity:negative')::VARCHAR AS credits FROM ${typed(role)} GROUP BY file_ord`)).toArray().map(r => ({ ord: Number(r.file_ord), ok: String(r.ok), bad: String(r.bad), credits: String(r.credits) }));
}
/** Count all validation failures, independent of the row preview limit. */
export async function issueGroups(engine: Engine, file: StagedFile) {
  const result = await engine.conn.query(`SELECT err, count(*) AS n, min(src_row) AS first_row
    FROM ${typed(file.role)} WHERE file_ord=${file.ord} AND err IS NOT NULL
    GROUP BY err ORDER BY n DESC, err`);
  return result.toArray().map(row => ({
    count: Number(row.n), row: Number(row.first_row), column: issueColumn(String(row.err), file),
    message: issueMessage(String(row.err), file.settings, file.role)
  }));
}

export async function sampleIssues(engine: Engine, role: Role, ord: number, limit = 100) {
  return (await engine.conn.query(`SELECT src_row::VARCHAR AS row, err FROM ${typed(role)} WHERE file_ord=${ord} AND err IS NOT NULL ORDER BY src_row LIMIT ${limit}`)).toArray().map(r => ({ row: Number(r.row), code: String(r.err) }));
}
export async function salesRanges(engine: Engine, replaces: string | null) {
  // Every row with a readable date counts, so re-imported (rejected) rows still show overlap.
  const batch = (await engine.conn.query(`SELECT file_ord, min(sale_date)::VARCHAR AS a, max(sale_date)::VARCHAR AS b FROM ${typed("sales_history")} WHERE sale_date IS NOT NULL GROUP BY file_ord`)).toArray().map(r => ({ ord: Number(r.file_ord), from: String(r.a), to: String(r.b) }));
  const vault = (await engine.conn.query(`SELECT s.name, min(l.sale_date)::VARCHAR AS a, max(l.sale_date)::VARCHAR AS b FROM sales_lines l JOIN source_files s ON s.id=l.source_id WHERE ${replaces ? `l.source_id<>${sqlText(replaces)}` : "true"} GROUP BY s.name`)).toArray().map(r => ({ name: String(r.name), from: String(r.a), to: String(r.b) }));
  return { batch, vault };
}
export async function capUsage(engine: Engine, roles: Set<Role>, replaces: string | null) {
  const hasPurchases=(await engine.conn.query("SELECT count(*)::VARCHAR n FROM information_schema.tables WHERE table_catalog=current_database() AND table_name='purchases'")).toArray()[0].n==='1';
  const purchaseLines=hasPurchases?`(SELECT count(*) FROM purchases WHERE ${replaces?`source_id<>${sqlText(replaces)}`:'true'}) + ${roles.has('purchases')?'(SELECT count(*) FROM ty_purchases WHERE err IS NULL)':'0'}`:'0';
  const lines = (await engine.conn.query(`SELECT (SELECT count(*) FROM sales_lines WHERE ${replaces ? `source_id<>${sqlText(replaces)}` : "true"}) + ${purchaseLines} + ${roles.has("sales_history") ? `(SELECT count(*) FROM ${typed("sales_history")} WHERE err IS NULL)` : "0"} AS n`)).toArray()[0].n;
  const sources = ["SELECT product_id FROM products", ...(roles.has("purchases")?["SELECT product_id FROM ty_purchases WHERE err IS NULL"]:[]), ...(roles.has("sales_history") ? [`SELECT product_id FROM ${typed("sales_history")} WHERE err IS NULL`] : []), ...(roles.has("item_master") ? [`SELECT product_id FROM ${typed("item_master")} WHERE err IS NULL`] : [])];
  const products = (await engine.conn.query(`SELECT count(DISTINCT product_id) AS n FROM (${sources.join(" UNION ALL ")})`)).toArray()[0].n;
  return { lines: BigInt(lines), products: BigInt(products) };
}
const PRODUCT_RESET = "description='',category='',uom='EA',current_cost=NULL,list_price=NULL,source_id=NULL,source_row=NULL";
const CUSTOMER_RESET = "name='',tier='',branch='',region='',payment_terms='',source_id=NULL,source_row=NULL";
/**
 * Step 1 of removing a source: delete its child rows and un-own master rows. DuckDB
 * cannot delete a parent row in the transaction that deleted its children, so the
 * source row and now-unused products/customers go in step 2 (finishRemoval).
 */
/** Phase 16 audit: `barcode` (vault v22) is cleared with the other fields the removed item file supplied. */
export function removeChildrenSql(source: string,rebates=false,purchases=false,costIndex=false,inventory=false,barcode=false) {
  const s = sqlText(source);
  return `CREATE TEMP TABLE IF NOT EXISTS studio_affected(kind VARCHAR, id VARCHAR);
${costIndex?`DELETE FROM cost_index_points WHERE source_id=${s};`:''}
${inventory?`DELETE FROM inventory_levels WHERE source_id=${s};`:''}
${purchases?`INSERT INTO studio_affected SELECT DISTINCT 'p',product_id FROM purchases WHERE source_id=${s};DELETE FROM purchases WHERE source_id=${s};`:''}
INSERT INTO studio_affected SELECT DISTINCT 'p', product_id FROM sales_lines WHERE source_id=${s} UNION SELECT 'p', product_id FROM products WHERE source_id=${s}
 UNION SELECT DISTINCT 'c', customer_id FROM sales_lines WHERE source_id=${s} UNION SELECT 'c', customer_id FROM customers WHERE source_id=${s} UNION SELECT 'c', customer_id FROM credit_profiles WHERE source_id=${s};
${rebates?`DELETE FROM rebate_accruals WHERE source_id=${s} OR program_id IN(SELECT id FROM rebate_programs WHERE source_id=${s});DELETE FROM rebate_tiers WHERE program_id IN(SELECT id FROM rebate_programs WHERE source_id=${s});DELETE FROM rebate_programs WHERE source_id=${s};`:''}
DELETE FROM sales_lines WHERE source_id=${s}; DELETE FROM vendor_costs WHERE source_id=${s}; DELETE FROM price_matrix WHERE source_id=${s}; DELETE FROM credit_profiles WHERE source_id=${s}; DELETE FROM source_kinds WHERE source_id=${s};
UPDATE products SET ${PRODUCT_RESET}${barcode?",barcode=NULL":""} WHERE source_id=${s}; UPDATE customers SET ${CUSTOMER_RESET} WHERE source_id=${s};
DELETE FROM import_issues WHERE source_id=${s}; DELETE FROM import_batches WHERE source_id=${s}; DELETE FROM rejected_rows WHERE source_id=${s};`;
}
export function finishRemovalSql(source: string,purchases=false) {
  return `DELETE FROM source_files WHERE id=${sqlText(source)};
DELETE FROM products WHERE source_id IS NULL AND product_id IN (SELECT id FROM studio_affected WHERE kind='p') AND product_id NOT IN (SELECT product_id FROM sales_lines) ${purchases?'AND product_id NOT IN(SELECT product_id FROM purchases)':''};
DELETE FROM customers WHERE source_id IS NULL AND customer_id IN (SELECT id FROM studio_affected WHERE kind='c') AND customer_id NOT IN (SELECT customer_id FROM sales_lines);
DROP TABLE studio_affected;`;
}
// Conservative working-set estimates, not licence limits. Reserve headroom below 512 MB
// for indexes, sort buffers and the transaction. Validated with the Scale boundary fixtures.
const WORKING_BYTES = 448 * 1024 * 1024;
export function checkStageSize(lines: number, bytes: number, joined: boolean, headers: number, rejects = 0) {
  // Joins hold original strings, typed sales and a header lookup simultaneously.
  const estimate = Math.max(bytes, lines * 112) + lines * (joined ? 300 : 64)
    + headers * 256 + rejects * 1024;
  if (estimate > WORKING_BYTES) throw new StudioError(msg("import.memoryReview", { lines, headers, rejects }), "MEMORY");
}
export async function salesWorkload(engine: Engine, products: bigint, lines: bigint, rejected: bigint) {
  const r = (await engine.conn.query(`SELECT count(*) AS n, count(DISTINCT customer_id) AS customers,
    coalesce(sum(greatest(length(product_id)-12,0)+greatest(length(customer_id)-12,0)+greatest(length(invoice_id)-12,0)),0) AS wide
    FROM ${TY_SALES} WHERE err IS NULL`)).toArray()[0];
  const count = Number(r.n), customers = Number(r.customers);
  const estimate = count * 140 + Number(r.wide) + (customers + Number(products)) * 512
    + Number(rejected) * 768 + Math.max(0, Number(lines) - count) * 40;
  return { compact: estimate >= 224 * 1024 * 1024, fits: estimate <= WORKING_BYTES, customers };
}

/** Reclaim the typed staging table before a large transaction builds its indexes.
 * This file lives in DuckDB-Wasm's volatile filesystem. Never register a disk path.
 * The ordered row groups let each range read only the groups it needs. */
export async function compactSales(engine: Engine) {
  await ensureParquet(engine);
  const file = `stage-${crypto.randomUUID()}.parquet`;
  const release = async () => {
    await engine.conn.query(`DROP VIEW IF EXISTS temp.${TY_SALES}`).catch(() => undefined);
    await engine.db.dropFile(file).catch(() => undefined);
  };
  try {
    await engine.conn.query(`COPY ${TY_SALES} TO ${sqlText(file)} (FORMAT PARQUET, ROW_GROUP_SIZE 24576);
DROP TABLE temp.${TY_SALES};
CREATE TEMP VIEW ${TY_SALES} AS SELECT * FROM read_parquet(${sqlText(file)})`);
    return release;
  } catch (error) { await release(); throw error; }
}
type SalesRange = { file: number; first: number; last: number };
const SALES_INSERT_ROWS = 50_000;

/** Keep sort/constraint input bounded while the whole import remains one transaction. */
export async function salesInsertRanges(engine: Engine): Promise<SalesRange[]> {
  const rows = await engine.conn.query(`SELECT file_ord, min(src_row) AS first_row, max(src_row) AS last_row
FROM ${TY_SALES} WHERE err IS NULL GROUP BY file_ord, src_row // ${SALES_INSERT_ROWS} ORDER BY file_ord, first_row`);
  return rows.toArray().map(row => ({ file: Number(row.file_ord), first: Number(row.first_row), last: Number(row.last_row) }));
}

/** PR 3.5: a row that came from the team (lib/sharing/packs.ts tags it). An import of the same item, price or cost updates it in place. It stays
 *  the team's row, so removing the file later does not delete it for everyone; and a blank or missing column leaves the team's value. */
const TEAM = (alias = "") => `coalesce(${alias}source_id,'') LIKE 'shared:%'`;
const PRICE_KEY = (p: string) => `p.product_id IS NOT DISTINCT FROM t.product_id AND p.category IS NOT DISTINCT FROM t.category AND p.customer_id IS NOT DISTINCT FROM t.customer_id AND p.tier IS NOT DISTINCT FROM t.tier AND p.qty_break=coalesce(t.qty_break,0) AND p.valid_from=t.valid_from`.replaceAll("p.", `${p}.`);
const COST_KEY = (p: string) => `${p}.vendor=t.vendor AND ${p}.product_id=t.product_id AND ${p}.effective_date=t.effective_date`;
const owner = (table: string) => `source_row=CASE WHEN ${TEAM(`${table}.`)} THEN ${table}.source_row ELSE t.src_row END,source_id=CASE WHEN ${TEAM(`${table}.`)} THEN ${table}.source_id ELSE t.source_id END`;
/** Insert valid typed rows for every role in the batch (inside the caller's transaction). */
export function commitSql(roles: Set<Role>, salesRanges: SalesRange[] = [], rejectedRoles = roles) {
  const v = (role: Role, scope = "") => `(SELECT t.*, m.source_id FROM ${typed(role)} t JOIN studio_files m USING(file_ord) WHERE t.err IS NULL${scope})`;
  const out: string[] = [];
  if(roles.has('purchases'))out.push(`INSERT INTO products(product_id) SELECT DISTINCT product_id FROM ${v('purchases')} WHERE product_id NOT IN(SELECT product_id FROM products);
 INSERT INTO purchases(source_id,line_id,receipt_ref,supplier,product_id,receipt_date,quantity,amount_cents,entry_kind,uom,source_row) SELECT source_id,line_id,receipt_ref,supplier,product_id,receipt_date,CASE WHEN entry_kind='receipt' THEN quantity ELSE -quantity END,CASE WHEN entry_kind='receipt' THEN purchase_cents ELSE -purchase_cents END,entry_kind,coalesce(uom,''),src_row FROM ${v('purchases')} ORDER BY supplier,receipt_date,line_id;`);
  if(roles.has('rebate_agreement'))out.push(rebateCommitSql(v('rebate_agreement')));
  if(roles.has('inventory'))out.push(`DELETE FROM inventory_levels WHERE (product_id,location) IN (SELECT product_id,coalesce(location,'') FROM ${v('inventory')});`);
  if(roles.has('inventory'))out.push(`INSERT INTO inventory_levels(source_id,product_id,location,on_hand,source_row) SELECT source_id,product_id,coalesce(location,''),on_hand,src_row FROM ${v('inventory')};`);
  if(roles.has('cost_index'))out.push(`INSERT INTO cost_index_points(source_id,index_name,period_date,index_value,source_row) SELECT source_id,index_name,period_date,index_value,src_row FROM ${v('cost_index')};`);
  if (roles.has("sales_history")) {
    const referenced = (column: "product_id" | "customer_id", master: "products" | "customers") => `
SELECT DISTINCT ${column}
FROM (SELECT DISTINCT file_ord, ${column} FROM ${TY_SALES} WHERE err IS NULL) ids
WHERE file_ord IN (SELECT file_ord FROM studio_files) AND ${column} NOT IN (SELECT ${column} FROM ${master})`;
    out.push(`INSERT INTO products(product_id) ${referenced("product_id", "products")};
INSERT INTO customers(customer_id) ${referenced("customer_id", "customers")};`);
    const scopes = salesRanges.length > 1
      ? salesRanges.map(({ file, first, last }) => ` AND t.file_ord=${file} AND t.src_row BETWEEN ${first} AND ${last}`)
      : [""];
    for (const scope of scopes) out.push(`INSERT INTO sales_lines(source_id,line_id,product_id,customer_id,sale_date,quantity,list_cents,discount_cents,freight_cents,rebate_cents,cost_cents,source_row,invoice_id)
 SELECT source_id,line_id,product_id,customer_id,sale_date,quantity,list_cents,coalesce(discount_cents,0),coalesce(freight_cents,0),coalesce(rebate_cents,0),cost_cents,src_row,invoice_id FROM ${v("sales_history", scope)} ORDER BY customer_id,sale_date,line_id;`);
  }
  if (roles.has("item_master")) out.push(`UPDATE products SET description=coalesce(t.description,products.description),category=coalesce(t.category,products.category),uom=coalesce(t.uom,products.uom),current_cost=coalesce(t.current_cost,products.current_cost),list_price=coalesce(t.list_price,products.list_price),barcode=coalesce(nullif(trim(t.barcode),''),products.barcode),${owner("products")} FROM ${v("item_master")} t WHERE products.product_id=t.product_id;
INSERT INTO products(product_id,description,category,uom,current_cost,list_price,barcode,source_id,source_row) SELECT product_id,coalesce(description,''),coalesce(category,''),coalesce(uom,'EA'),current_cost,list_price,nullif(trim(barcode),''),source_id,src_row FROM ${v("item_master")} WHERE product_id NOT IN (SELECT product_id FROM products);`);
  if (roles.has("customer_list")) out.push(`UPDATE customers SET name=coalesce(t.name,customers.name),tier=coalesce(t.tier,customers.tier),branch=coalesce(t.branch,customers.branch),region=coalesce(t.region,customers.region),payment_terms=coalesce(t.payment_terms,customers.payment_terms),${owner("customers")} FROM ${v("customer_list")} t WHERE customers.customer_id=t.customer_id;
INSERT INTO customers(customer_id,name,tier,branch,region,payment_terms,source_id,source_row) SELECT customer_id,coalesce(name,''),coalesce(tier,''),coalesce(branch,''),coalesce(region,''),coalesce(payment_terms,''),source_id,src_row FROM ${v("customer_list")} WHERE customer_id NOT IN (SELECT customer_id FROM customers);`);
  if (roles.has("vendor_cost")) out.push(`INSERT INTO vendor_costs(id,vendor,product_id,cost,effective_date,source_file,source_id,source_row) SELECT gen_random_uuid()::VARCHAR,vendor,product_id,cost,effective_date,(SELECT name FROM studio_files f WHERE f.file_ord=t.file_ord),source_id,src_row FROM ${v("vendor_cost")} t WHERE NOT EXISTS(SELECT 1 FROM vendor_costs c WHERE ${TEAM("c.")} AND ${COST_KEY("c")});
UPDATE vendor_costs SET cost=t.cost FROM ${v("vendor_cost")} t WHERE ${TEAM("vendor_costs.")} AND ${COST_KEY("vendor_costs")};`);
  if (roles.has("price_list")) out.push(`INSERT INTO price_matrix(id,product_id,category,customer_id,tier,qty_break,price,valid_from,valid_to,source_id,source_row) SELECT gen_random_uuid()::VARCHAR,product_id,category,customer_id,tier,coalesce(qty_break,0),price,valid_from,valid_to,source_id,src_row FROM ${v("price_list")} t WHERE NOT EXISTS(SELECT 1 FROM price_matrix p WHERE ${TEAM("p.")} AND ${PRICE_KEY("p")});
UPDATE price_matrix SET price=t.price,valid_to=coalesce(t.valid_to,price_matrix.valid_to) FROM ${v("price_list")} t WHERE ${TEAM("price_matrix.")} AND ${PRICE_KEY("price_matrix")};`);
  if (roles.has("ar_aging")) out.push(`INSERT INTO customers(customer_id) SELECT DISTINCT customer_id FROM ${v("ar_aging")} WHERE customer_id NOT IN (SELECT customer_id FROM customers);
INSERT INTO credit_profiles(customer_id,as_of,current_cents,d1_30_cents,d31_60_cents,d61_90_cents,d90_plus_cents,credit_limit_cents,dso_days,source_id,source_row) SELECT customer_id,as_of_date,coalesce(current_cents,0),coalesce(due_1_30_cents,0),coalesce(due_31_60_cents,0),coalesce(due_61_90_cents,0),coalesce(due_over_90_cents,0),credit_limit_cents,dso_days,source_id,src_row FROM ${v("ar_aging")};`);
  for (const role of rejectedRoles) out.push(`INSERT INTO import_issues(id,source_id,row_number,column_name,message,status,code) SELECT gen_random_uuid()::VARCHAR, m.source_id, t.src_row, s.column_name, s.message, 'open', t.err FROM ${typed(role)} t JOIN studio_files m USING(file_ord) JOIN studio_messages s ON s.file_ord=t.file_ord AND s.code=t.err WHERE t.err IS NOT NULL;
${keepRejectedSql(role)}`);
  return out.join("\n");
}
/** Keep every rejected staged row (canonical values) so Fix Later can correct and reload it. */
function keepRejectedSql(role: Role) {
  const fields = ROLE_FIELDS[role], slots = Array.from({ length: 12 }, (_, i) => i < fields.length ? `s.${q(fields[i].name)}` : "NULL").join(",");
  return `INSERT INTO rejected_rows SELECT m.source_id, s.src_row, ${sqlText(role)}, t.err, ${slots}, 'open' FROM ${stage(role)} s JOIN ${typed(role)} t ON t.file_ord=s.file_ord AND t.src_row=s.src_row JOIN studio_files m ON m.file_ord=s.file_ord WHERE t.err IS NOT NULL ON CONFLICT DO NOTHING;`;
}
