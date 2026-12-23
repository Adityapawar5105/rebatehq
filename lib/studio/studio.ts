import { currencyHeader, unresolvedCurrencyHeader, isNetHeader } from "./mapper";
import { CURRENCIES, batchFx, workspaceCurrency } from '../vault/currency';
import {rebuildAccruals} from '../rebate/store';
import {hasSupplier} from '../rebate/input';
import {hasRebates} from '../rebate/input';
import { fitsLicenceCapacity, importLimit } from "../licence-policy";
import { addDays, businessToday } from "../vault/today";
// Import Studio orchestration inside the vault worker. Files stay in worker memory
// (File handles; bounded grids for spreadsheets/JSON/XML) and nothing is uploaded.
import JSZip from "jszip";
import type { Engine } from "../vault/engine";
import { sqlText } from "../spike/exact";
import { appendAudit } from "../vault/audit";
import { CAPS, type Tier } from "../vault/protocol";
import {
  DATE_FORMATS, DELIMITERS, LOADABLE, USABLE, ROLES, ROLE_FIELDS, ROLE_LABELS, SPREADSHEET, StudioError, TEXT, canonicalValue, columnLetter, detectDateFormat, detectDecimal,
  NO_HEADER, detectHeader, fingerprint, headerNames, isoDate, kindOf, normalizeHeader, type FieldType, type Kind, type Role, type Settings, type SettingsPatch, type StudioIssue,
} from "./formats";
import { ALTERNATIVES, PROFILES, PROFILE_IDS, columnOf, detectProfile, detectRole, identifierHeader, lineIdFor, mappingProblems, needsConfirmation, suggestMapping, type ErpProfile, type FieldSource, type MappedField } from "./mapper";
import { NOTE_TEXT, cleanDate, cleanId, cleanNumber, cleanPercent, lineTotal, shareOf, toCents, type CleanNote } from "./clean";
import { MAX_COLUMNS, binaryFormat, bomLength, detectDelimiter, detectEncoding, detectLayout, sampleFixed, sampleRows, widestRow } from "./text";
import { PDF_MIN_GAP, checkBoundaries, detectBoundaries, pdfGrid, type Line } from "./layout";
import { readParquet, type ParquetReader } from "./parquet";
import { MAX_DOC_BYTES, MAX_SHEET_BYTES, MAX_SHEET_ROWS, checkZip, jsonGrid, sheetGrid, sheetList, xmlGrid, type Grid } from "./sheets";
import { sampleSheet, sheetSize, streamSheet } from "./xlsxstream";
import { CsvWriter, rejectedCsv, MAX_STORED_ISSUES, Normalizer, emptyStats, headingColumns, headingLevel, streamGrid, streamText, type Stats } from "./rows";
/** Line types that are product lines; with a line type column mapped, other lines (G/L accounts, charges, comments) are skipped. */
const ITEM_LINE = new Set(["item", "items", "inventory", "inventorypart", "noninventorypart", "noninventory", "product", "stock", "nonstock", "goods", "merchandise", "part", "assembly", "kit", "artikel"]);
export const isItemLine = (value: string) => ITEM_LINE.has(normalizeHeader(value));
import { CODES, capUsage, checkStageSize, salesWorkload, compactSales, commitSql, counts, createStage, dropOutsideRange, fillItemCost, finishRemovalSql, issueColumn, issueGroups, issueMessage, joinHeaders, markUnjoined, openStageFile, removeChildrenSql, resetStage, retainRejectedSales, salesInsertRanges, salesRanges, sampleIssues, spreadFreight, stageFile, validate, type StagedFile } from "./load";
import { msg, tierRef } from "../i18n/core";

export const MAX_TEXT_BYTES = 256 * 1024 * 1024, MAX_FILES = 64, SAMPLE_BYTES = 256 * 1024;
export type Recipe = { id: string; name: string; profile: string; settings: Settings & { kind: Kind; role: Role | null; erp?: ErpProfile; mapping?: Record<string, FieldSource> } };
/** One canonical field's mapping as shown to the user. `options` lists allowed non-column sources. */
export type FieldMapView = { field: string; required: boolean; source: FieldSource; header: string | null; column: string | null; confidence: number; reason: string; options: FieldSource["kind"][] };
export type FileView = {
  id: string; name: string; bytes: string; kind: Kind; sheets: string[]; hiddenSheets: string[]; settings: Settings; role: Role | null; roleConfidence: number;
  roleScores: Record<Role, number>; headers: string[]; mapped: { field: string; header: string; column: string }[]; missing: string[]; ignored: string[];
  fields: FieldMapView[]; erp: ErpProfile; erpOptions: { id: ErpProfile; label: string; note: string }[]; needsConfirmation: boolean; confirmed: boolean;
  preview: { row: number; cells: string[] }[]; headerRowNumber: number; headerRowOptions: { index: number; row: number }[]; notices: string[];
  issues: StudioIssue[]; loadable: boolean; reason: string | null; /** F6: a header and no data rows. */ noData: boolean; estimatedRows: string; recipe: { id: string; name: string } | null;
  appliedRecipe: string | null; replaces: string | null; fixedLayout: boolean; textFormat: boolean; columnLabels: string[];
  /** 7F-2: column layout of a text file or PDF; raw lines of a fixed-width file for the boundary ruler. */
  layout: { mode: "delimited" | "fixed" | "pdf"; boundaries: number[]; raw: string[] } | null;
  range: { from: string | null; to: string | null };
  /** 8.6: pages of a PDF with no text layer (scanned), left out of the import; 0 for every other file. */
  skippedPages: number;
  /** Stress test F14 and QA retest N2: per column, whether it can be a money amount ("× quantity", "% of list" and
   *  "share of list" are offered only for these): its sampled values are numbers and its heading is not an identifier. */
  moneyColumns: boolean[];
};
/** A cell that reads as an amount or quantity: signs, brackets, a currency sign or code, grouping, a trailing %. Dates are not numbers. */
// Check explicit codes before cleaning strips them. A bare $ is ambiguous.
/** Stress test S29 (17 Dec 2026): dollar signs with their country letters, read as the ISO code they stand for. "$" alone
 *  names no currency and is left as it is. */
const DOLLAR_PREFIX: Record<string, string> = { US: "USD", CA: "CAD", C: "CAD", AU: "AUD", A: "AUD", NZ: "NZD", HK: "HKD", S: "SGD", MX: "MXN" };
const SIGN_CODE: Record<string, string> = { "£": "GBP", "€": "EUR", "₹": "INR" };
/** A currency cell ("usd", "US$", "€") as an ISO code, upper case; anything else upper case as written. */
export function currencyCode(raw: string) {
  const v = raw.trim().toUpperCase(), dollar = /^([A-Z]{1,2})\$$/.exec(v);
  return dollar && DOLLAR_PREFIX[dollar[1]] ? DOLLAR_PREFIX[dollar[1]] : SIGN_CODE[v] ?? v;
}
function conflictingCurrency(raw: string, want: string) {
  if (!/[a-z£€₹¥]/i.test(raw) || !/\d/.test(raw) || /[a-z]{4}/i.test(raw)) return null;
  for (const token of raw.match(/(?:us|ca|au|nz|hk|mx|c|a|s)\$|[a-z]{3}|[£€₹¥]/gi) ?? []) {
    const code = token.endsWith("$") ? DOLLAR_PREFIX[token.slice(0, -1).toUpperCase()] : SIGN_CODE[token] ?? token.toUpperCase();
    if (code !== want) return code;
  }
  return null;
}

const NUMBER_CELL = /^[-+(]?\s*(?:[A-Za-z]{3}\s?|[A-Za-z]{1,2}(?=\$))?[$€£¥₹]?\s*[-+]?(?:\d[\d.,' \u00a0]*|[.,]\d+)\s*%?\)?-?$/;
const DATE_CELL = /^\d{1,4}[./-]\d{1,2}[./-]\d{1,4}$/;
export function isNumberCell(value: string) { const v = value.trim(); return NUMBER_CELL.test(v) && !DATE_CELL.test(v) && /\d/.test(v); }
/** Stress test F14: a column counts as numeric when at least 90% of its filled sample cells are numbers (a stray "N/A" is tolerated); an empty column counts as numeric. */
export function numericColumns(width: number, rows: string[][]) {
  return Array.from({ length: width }, (_, i) => {
    let filled = 0, numbers = 0;
    for (const r of rows) { const v = (r[i] ?? "").trim(); if (v) { filled++; if (isNumberCell(v)) numbers++; } }
    return numbers * 10 >= filled * 9;
  });
}
/** Amounts of 100 million or more (in cents) on one line: a typo or a unit mix-up rather than a sale (QA retest N8). */
export const UNLIKELY_LINE_CENTS = BigInt(10_000_000_000);
/**
 * QA retest N8 (16 Dec 2026): per staged sales file, the valid rows dated more than 20 years back (before 1 January of
 * that year) or more than a year ahead, and the rows with any amount of 100 million or more. They load: one bad row can
 * swamp a period's totals, so the review warns with a count instead of refusing (and a folder pickup waits for review).
 */
export async function unlikelyValues(engine: Engine, today = businessToday()) {
  const from = `${Number(today.slice(0, 4)) - 20}-01-01`, to = addDays(today, 366);
  const big = ["list_cents", "discount_cents", "freight_cents", "rebate_cents", "cost_cents"].map(c => `abs(coalesce(${c}, 0)::HUGEINT) >= ${UNLIKELY_LINE_CENTS}`).join(" OR ");
  const rows = (await engine.conn.query(`SELECT file_ord, count(*) FILTER (WHERE sale_date < DATE ${sqlText(from)} OR sale_date > DATE ${sqlText(to)})::VARCHAR AS dates,
 count(*) FILTER (WHERE ${big})::VARCHAR AS amounts, count(*) FILTER (WHERE cost_cents IS NULL)::VARCHAR AS missing_cost FROM ty_sales_history WHERE err IS NULL GROUP BY file_ord ORDER BY file_ord`)).toArray();
  return rows.map(r => ({ ord: Number(r.file_ord), dates: Number(r.dates), amounts: Number(r.amounts), missingCost: Number(r.missing_cost), from, to }));
}
/** QA retest N2 (16 Dec 2026): number columns whose heading does not name an identifier, quantity or date ("Invoice
 *  Number", "Line", "Qty"), so "Invoice Number × quantity" and "% of list" on an ID column are never offered. */
export function moneyColumns(headers: string[], rows: string[][]) {
  return numericColumns(headers.length, rows).map((numeric, i) => numeric && !identifierHeader(headers[i] ?? ""));
}
export type FileReport = { groups?: (StudioIssue & {count:number})[]; returnSample?: {row:number; quantity:string; list:string}[]; credits?: string; id: string; name: string; role: Role; rowsRead: string; rowsLoaded: string; rowsRejected: string; rowsSkipped: string; issueCount: string; issues: StudioIssue[]; dateRange: { from: string; to: string } | null; fx: {sourceCurrency:string;workspaceCurrency:string;fxRate:string}; cleaned: { field: string; note: string; count: string }[] };
export type BatchReport = { usage?: { input:number; batch:number; projected:number; limit:number }; rebateTerms?:boolean; /** 8.6: a PDF in the batch had scanned pages; their rows are not imported. */ skippedPages?: boolean; files: FileReport[]; warnings: string[]; loaded: string; rejected: string; capOk: boolean; capMessage: string | null; replaces: string | null };
export type StudioState = { capacity?: { remaining: number; limit: number; batch: number }; files: FileView[]; report: BatchReport | null; recipes: { id: string; name: string; role: Role | null }[] };
export type SourceView = { id: string; name: string; role: string; importedAt: string; rowsLoaded: string; rowsRejected: string; rowsSkipped: string; issues: string; sourceCurrency: string; workspaceCurrency: string; fxRate: string; headerFx: string };
/** What a progress step is (audit B-12): "save" writes the encrypted snapshot and offers no Cancel; "sim" and "check"
 * name their own Cancel button (a simulation or a report check). Anything else is an import or a long job. */
export type ProgressKind = "restore" | "save" | "sim" | "check" | "cloud";
export type Progress = (stage: string, done: string, total: string, kind?: ProgressKind) => void;
type Entry = {
  id: string; file: File; kind: Kind; settings: Settings; role: Role | null; roleManual: boolean; sheets: string[]; hiddenSheets: string[]; zipNotices: string[];
  bytes: Uint8Array | null; grid: Grid | null; sample: string[][]; sampleBytes: number; sampleRecords: number; notices: string[]; replaces: string | null; appliedRecipe: string | null;
  erp: ErpProfile; overrides: Record<string, FieldSource>; confirmed: boolean;
  /** Leading unnamed columns that carry report section headings in the sample (6A). */
  headings: number[];
  /** Sales files only: import just these dates (ISO, inclusive); null = no limit (blueprint engine rule 9). */
  range: DateRange;
  /** 7F-2: the decoded sample of a text file (for re-slicing fixed-width columns) and a PDF's positioned lines. */
  text: string; positioned: Line[] | null; pages: number; blankPages: number[];
};
/** 7F-2: readers that need the vault worker's engine (Parquet goes through DuckDB). */
export type Readers = { parquet?: ParquetReader };
export type DateRange = { from: string | null; to: string | null };
const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/;
type Notes = Map<string, Map<CleanNote, number>>;
function note(notes: Notes, field: string, list: CleanNote[]) {
  if (!list.length) return;
  let m = notes.get(field); if (!m) notes.set(field, m = new Map());
  for (const n of list) m.set(n, (m.get(n) ?? 0) + 1);
}
function clean(type: FieldType, value: string, settings: Settings, notes: Notes, field: string) {
  // Canonical positive decimals and digit-only identifiers need no normalization.
  if ((type === "id" || type === "line_id") && /^\d+$/.test(value)) return value;
  if ((type === "amount" || type.startsWith("quantity")) && settings.decimal === "dot" && /^(?:0|[1-9]\d*)(?:\.\d+)?$/.test(value)) return value;
  const r = type === "date" ? cleanDate(value, settings.dateFormat) : type === "rate" ? cleanPercent(value, settings.decimal) : type === "amount" || type.startsWith("quantity") ? cleanNumber(value, settings.decimal) : type === "id" || type === "line_id" ? cleanId(value) : { value, notes: [] };
  note(notes, field, r.notes); return r.value;
}
/**
 * Stress test S20: headings that appear more than once (headerNames renames the later ones "Price (2)"). Automatic
 * matching takes the first; the person is told which columns share the heading. Columns are 0-based.
 */
export function duplicateHeadings(headers: string[]) {
  const groups = new Map<string, { heading: string; columns: number[] }>();
  headers.forEach((name, c) => {
    const base = /^(.*) \((\d+)\)$/.exec(name), key = normalizeHeader(base && Number(base[2]) > 1 ? base[1] : name);
    if (!key || /^column[a-z]+$/.test(key)) return;
    const g = groups.get(key); if (g) g.columns.push(c); else groups.set(key, { heading: base && Number(base[2]) > 1 ? base[1] : name, columns: [c] });
  });
  return [...groups.values()].filter(g => g.columns.length > 1);
}
/**
 * Build one canonical row (ROLE_FIELDS order) from source cells using the mapping:
 * cleaned values, unit x quantity totals, zero/unknown defaults and generated line IDs.
 */
/** Non-item rows when a line type column is mapped: a non-item type, or a blank type on a row with no product (a comment). */
export function nonItemLine(role: Role, mapping: Record<string, FieldSource>, cells: string[]) {
  const t = mapping.line_type, p = mapping.product_id;
  if (role !== "sales_history" || t?.kind !== "column") return false;
  const type = (cells[t.index] ?? "").trim(), product = p ? (cells[columnOf(p) ?? -1] ?? "").trim() : "";
  return type ? !isItemLine(type) : !product;
}
const STEP: Partial<Record<FieldSource["kind"], number>> = { unit: 1, generate: 1, percent: 2, fraction: 2 };
/** @internal exported for unit tests. */
function columnValue(f: (typeof ROLE_FIELDS)[Role][number], raw: string, settings: Settings, notes: Notes) {
  // SQL still checks date validity, ranges and precision. These values are
  // already in canonical form and cannot generate a cleanup note.
  if (f.type === "date" && settings.dateFormat === "YYYY-MM-DD" && /^\d{4}-\d{2}-\d{2}$/.test(raw)) return raw;
  if (f.type === "amount" && settings.decimal === "dot" && /^(?:0|[1-9]\d*)(?:\.\d{1,2})?$/.test(raw)) return raw;
  const v = clean(f.type, raw, settings, notes, f.name);
  // Money stored with 4 decimals (SQL Server "money", ERP extended amounts) rounds to the cent; unit prices keep theirs.
  const cents = f.type === "amount" && (!settings.fxRate || settings.fxRate === "1") ? toCents(v) : null;
  if (cents !== null && cents !== v) note(notes, f.name, ["rounded"]);
  return cents ?? v;
}

// Independent columns need neither a per-row Map nor dependency resolution.
function directConverter(role: Role, mapping: Record<string, FieldSource>, settings: Settings, notes: Notes) {
  const fields = ROLE_FIELDS[role];
  const sources = fields.map(f => mapping[f.name]);
  if (sources.some(s => s && !["column", "none", "zero"].includes(s.kind))) return null;
  return (cells: string[]) => fields.map((f, i) => {
    const source = sources[i];
    return source?.kind === "column" ? columnValue(f, cells[source.index] ?? "", settings, notes)
      : source?.kind === "zero" ? "0" : "";
  });
}

function conversionOrder(role: Role, mapping: Record<string, FieldSource>) {
  return [...ROLE_FIELDS[role]].sort((a, b) => (STEP[mapping[a.name]?.kind ?? "none"] ?? 0) - (STEP[mapping[b.name]?.kind ?? "none"] ?? 0));
}

export function canonicalRow(role: Role, mapping: Record<string, FieldSource>, settings: Settings, cells: string[], row: number, invoiceLines: Map<string, number>, notes: Notes, order = conversionOrder(role, mapping)) {
  const fields = ROLE_FIELDS[role], values = new Map<string, string>();
  const cell = (s: FieldSource) => { const i = columnOf(s); return i === null ? "" : cells[i] ?? ""; };
  // Columns first, then unit x quantity and generated IDs, then shares of the list amount.

  for (const f of order) {
    const s = mapping[f.name] ?? { kind: "none" as const };
    if (s.kind === "column") {
      values.set(f.name, columnValue(f, cell(s), settings, notes));
    }
    else if (s.kind === "zero") values.set(f.name, "0");
    else if (s.kind === "none" || s.kind === "header" || s.kind === "item_cost") values.set(f.name, ""); // header and item cost are filled in SQL
    else if (s.kind === "unit") {
      const unit = clean("amount", cell(s), settings, notes, f.name), total = lineTotal(unit, values.get("quantity") ?? "");
      values.set(f.name, total ?? unit);
    } else if (s.kind === "percent" || s.kind === "fraction") {
      // Stress test S13: "5%" is five percent whether the column is mapped as a percent or as a 0-1 fraction.
      const r = cleanPercent(cell(s), settings.decimal); note(notes, f.name, r.notes);
      values.set(f.name, r.value === "" ? "" : shareOf(values.get("list_amount") ?? "", r.value, s.kind === "percent" || r.sign ? 100 : 1) ?? r.value);
    } else {
      const invoice = values.get("invoice_id") ?? "";
      let key: string;
      if (!invoice) key = `row\u0001${row}`;
      else if (s.lineNo !== null) key = `${invoice}\u0001${cleanId(cells[s.lineNo] ?? "").value}`;
      else { const k = (invoiceLines.get(invoice) ?? 0) + 1; invoiceLines.set(invoice, k); key = `${invoice}\u0001#${k}`; }
      values.set(f.name, lineIdFor(key));
    }
  }
  return fields.map(f => values.get(f.name) ?? "");
}
const id = () => crypto.randomUUID();
/** Size plus SHA-256 of the first and last 64 KiB: catches renamed or re-saved copies without hashing huge files. */
export async function fileFingerprint(file: Blob) {
  const edge = 65536, head = await file.slice(0, edge).arrayBuffer(), tail = file.size > edge ? await file.slice(Math.max(edge, file.size - edge)).arrayBuffer() : new ArrayBuffer(0);
  const both = new Uint8Array(head.byteLength + tail.byteLength); both.set(new Uint8Array(head)); both.set(new Uint8Array(tail), head.byteLength);
  const hash = new Uint8Array(await crypto.subtle.digest("SHA-256", both));
  return `${file.size}:${[...hash].map(b => b.toString(16).padStart(2, "0")).join("")}`;
}
const clip = (v: string) => v.length > 120 ? v.slice(0, 117) + "..." : v;
export function safeName(name: string) { return name.replace(/[\\/:*?"<>|\u0000-\u001f]+/g, "_").slice(0, 120) || "converted"; }

/** Stress test S12: say which sheets Excel hides, and say so when the person opens one of them. */
function withHiddenNotice(grid: Grid, entry: Entry, sheet: string): Grid {
  if (!entry.hiddenSheets.length) return grid;
  grid.notices.unshift(entry.hiddenSheets.includes(sheet) ? msg("sheet.hiddenChosen", { sheet }) : msg("sheet.hiddenSkipped", { sheets: entry.hiddenSheets.join(", "), sheet }));
  return grid;
}
export { importLimit };

export function detailBudget(tier: Tier) {
  const rowCap = importLimit(tier);
  let read = 0;
  return () => {
    if (++read > rowCap) throw new StudioError(msg("import.thisBatchHasMore", { rowCap, tier: tierRef(tier) }), "ROW_CAP");
  };
}

export class Studio {
  private entries = new Map<string, Entry>();
  private order: string[] = [];
  private report: BatchReport | null = null;
  private staged: { compact: boolean; files: StagedFile[]; stats: Map<number, Stats>; entries: Entry[]; replaces: string | null; roles: Set<Role> } | null = null;
  /** QA 30 Nov 2026: milliseconds per step of the last plan (convert, stage, validate, report), for the benchmarks. */
  timings: Record<string, number> = {};

  clear() { this.entries.clear(); this.order = []; this.report = null; this.staged = null; }
  /** Stress test plan F7: set the staged files aside while something else uses the Studio; the returned function puts them
   *  back, unreviewed (a plan made before the vault changed is never reused). */
  hold() { const entries = new Map(this.entries), order = [...this.order]; return () => { this.entries = entries; this.order = order; this.invalidate(); }; }
  private invalidate() { this.report = null; this.staged = null; }
  private get(fileId: string) { const e = this.entries.get(fileId); if (!e) throw new StudioError(msg("import.thatFileIsNo2")); return e; }

  async add(files: File[], recipes: Recipe[], replaces: string | null = null, currency = "USD", readers: Readers = {}) {
    if (!files.length) throw new StudioError(msg("import.chooseAtLeastOne"));
    if (replaces && (files.length !== 1 || this.order.length)) throw new StudioError(msg("import.replaceOneImportedFile"));
    if (this.order.length && [...this.entries.values()].some(e => e.replaces)) throw new StudioError(msg("import.finishOrClearThe"));
    if (this.order.length + files.length > MAX_FILES) throw new StudioError(msg("import.addAtMostFiles", { maxfiles: MAX_FILES }));
    const added: Entry[] = [];
    for (const file of files) { const entry = await this.inspect(file, recipes, replaces, readers); entry.settings.sourceCurrency = currency; entry.settings.fxRate = "1"; added.push(entry); };
    for (const e of added) { this.entries.set(e.id, e); this.order.push(e.id); }
    this.invalidate();
  }
  /** 7F-2 folder re-import: add only the files a saved recipe recognises, and say why the others were left out. */
  async addMatching(files: File[], recipes: Recipe[], currency = "USD", readers: Readers = {}) {
    if ([...this.entries.values()].some(e => e.replaces)) throw new StudioError(msg("import.finishOrClearThe"));
    const added: Entry[] = [], skipped: { name: string; reason: string }[] = [];
    for (const file of files) {
      if (this.order.length + added.length >= MAX_FILES) { skipped.push({ name: file.name, reason: msg("folder.skipLimit", { max: MAX_FILES }) }); continue; }
      try {
        const entry = await this.inspect(file, recipes, null, readers);
        if (!entry.appliedRecipe) { skipped.push({ name: file.name, reason: msg("folder.skipNoRecipe") }); continue; }
        entry.settings.sourceCurrency = currency; entry.settings.fxRate = "1"; added.push(entry);
      } catch (error) { skipped.push({ name: file.name, reason: error instanceof StudioError ? error.message.replace(file.name + ": ", "") : msg("folder.skipUnreadable") }); }
    }
    for (const e of added) { this.entries.set(e.id, e); this.order.push(e.id); }
    if (added.length) this.invalidate();
    return { added: added.map(e => e.file.name), skipped };
  }
  private async inspect(file: File, recipes: Recipe[], replaces: string | null, readers: Readers = {}): Promise<Entry> {
    const kind = kindOf(file.name);
    if (!kind) throw new StudioError(msg("import.useCsvTsvTxt", { name: file.name }));
    if (file.name.length > 200 || file.size < 1) throw new StudioError(msg("import.chooseANonEmpty", { name: file.name }));
    const limit = TEXT.includes(kind) ? MAX_TEXT_BYTES : SPREADSHEET.includes(kind) ? MAX_SHEET_BYTES : MAX_DOC_BYTES;
    if (file.size > limit) throw new StudioError(msg(TEXT.includes(kind) ? "import.tooLargeText" : "import.tooLargeSheet", { name: file.name, value: Math.round(limit / 1048576) }));
    const entry: Entry = { id: id(), file, kind, role: null, roleManual: false, sheets: [], hiddenSheets: [], zipNotices: [], bytes: null, grid: null, sample: [], sampleBytes: 0, sampleRecords: 1, notices: [], replaces, appliedRecipe: null, erp: "generic", overrides: {}, confirmed: false, headings: [], range: { from: null, to: null }, text: "", positioned: null, pages: 0, blankPages: [],
      settings: { sheet: null, headerRow: 0, headerDepth: 1, delimiter: kind === "tsv" ? "\t" : ",", encoding: "utf-8", decimal: "dot", dateFormat: "YYYY-MM-DD" } };
    try {
      if (TEXT.includes(kind)) {
        const head = new Uint8Array(await file.slice(0, 4096).arrayBuffer());
        entry.settings.encoding = detectEncoding(head).encoding;
        const binary = binaryFormat(head, entry.settings.encoding);
        // QA retest N4 (16 Dec 2026): the message names the file itself and starts with it, so it is not prefixed again below.
        if (binary !== null) throw new StudioError(binary ? msg("import.notTextKnown", { name: file.name, format: binary }) : msg("import.notText", { name: file.name }), "NOT_TEXT");
        const text = await this.sampleText(entry);
        entry.settings.delimiter = detectDelimiter(text, kind === "tsv" ? "\t" : undefined);
        // 7F-2: a print-to-file report has no delimiter; aligned blank gaps give its columns.
        const layout = kind === "csv" || kind === "tsv" ? { layout: "delimited" as const, boundaries: [] } : detectLayout(text, entry.settings.delimiter, kind === "prn");
        entry.settings.layout = layout.layout; entry.settings.boundaries = layout.boundaries;
        entry.sample = this.sampleOf(entry);
      } else if (SPREADSHEET.includes(kind)) {
        entry.bytes = new Uint8Array(await file.arrayBuffer());
        if (kind !== "xls") entry.zipNotices = await checkZip(entry.bytes, kind);
        const list = sheetList(entry.bytes);
        entry.sheets = list.names; entry.hiddenSheets = list.hidden;
        entry.settings.sheet = list.names.find(n => !list.hidden.includes(n)) ?? list.names[0];
        entry.grid = await this.loadSheet(entry, entry.settings.sheet);
      } else if (kind === "pdf") {
        const { pdfLines } = await import("./pdf"); // pdf.js loads only when a PDF is added
        const read = await pdfLines(new Uint8Array(await file.arrayBuffer()));
        entry.positioned = read.lines; entry.pages = read.pages; entry.blankPages = read.empty; entry.settings.boundaries = detectBoundaries(read.lines, PDF_MIN_GAP);
        entry.grid = pdfGrid(read.lines, entry.settings.boundaries, read.pages, read.empty);
      } else if (kind === "parquet") {
        entry.grid = await readParquet(readers.parquet, new Uint8Array(await file.arrayBuffer()));
      } else {
        const text = await file.text();
        entry.grid = kind === "json" ? jsonGrid(text) : xmlGrid(text);
      }
    } catch (error) {
      if (error instanceof StudioError) throw new StudioError(error.code === "NOT_TEXT" ? error.message : `${file.name}: ${error.message}`, error.code);
      throw new StudioError(msg("import.theFileCouldNot", { name: file.name, kind: kind.toUpperCase() }));
    }
    this.detect(entry);
    const match = this.matchRecipe(entry, recipes);
    if (match) this.applySettings(entry, match);
    return entry;
  }
  private async sampleText(entry: Entry) {
    const head = new Uint8Array(await entry.file.slice(0, SAMPLE_BYTES).arrayBuffer());
    const text = new TextDecoder(entry.settings.encoding).decode(head.subarray(bomLength(head, entry.settings.encoding)), { stream: true });
    entry.sampleBytes = head.length; entry.sampleRecords = Math.max(1, text.split("\n").length - (text.endsWith("\n") ? 1 : 0));
    entry.text = text;
    return text;
  }
  private rows(entry: Entry) { return entry.grid ? entry.grid.rows : entry.sample; }
  /**
   * Stress test plan F6 (15 Dec 2026): a file with a header and no data rows below it. A header-only file used to match every
   * column and then fail at review with "No valid rows. Fix the issues listed" and no issue to fix. Text files are judged only
   * when the sample read the whole file; sheets by their row count. Blank rows do not count as data.
   */
  private noData(entry: Entry) {
    const below = (rows: string[][]) => rows.slice(entry.settings.headerRow + 1).every(r => r.every(c => !String(c ?? "").trim()));
    if (entry.grid) return entry.grid.streamed ? entry.grid.streamed.totalRows - entry.settings.headerRow - 1 <= 0 : below(entry.grid.rows);
    return TEXT.includes(entry.kind) && entry.sampleBytes >= entry.file.size && below(entry.sample);
  }
  /** The preview rows of a text file in its current layout. */
  private sampleOf(entry: Entry) { return entry.settings.layout === "fixed" ? sampleFixed(entry.text, entry.settings.boundaries ?? [], 60) : sampleRows(entry.text, entry.settings.delimiter, 60); }
  /** Re-slice after a layout or boundary change (text sample, or the PDF's grid). */
  private relayout(entry: Entry) {
    if (entry.positioned) entry.grid = pdfGrid(entry.positioned, entry.settings.boundaries ?? [], entry.pages, entry.blankPages);
    else if (TEXT.includes(entry.kind)) entry.sample = this.sampleOf(entry);
  }
  private rowNumber(entry: Entry, index: number) { return entry.grid ? entry.grid.rowNumbers[index] ?? index + 1 : index + 1; }
  private detect(entry: Entry) {
    const rows = this.rows(entry);
    if (entry.grid?.keyed) { entry.settings.headerRow = 0; entry.settings.headerDepth = 1; }
    else { const h = detectHeader(rows, !!entry.grid?.merged); entry.settings.headerRow = h.headerRow; entry.settings.headerDepth = h.headerDepth; }
    const data = rows.slice(entry.settings.headerRow + 1, entry.settings.headerRow + 200);
    entry.settings.decimal = detectDecimal(data, entry.grid ? "," : entry.settings.delimiter);
    const date = detectDateFormat(data);
    entry.settings.dateFormat = date.format;
    entry.notices = date.ambiguous ? [msg("import.datesSuchAs03", { format: date.format })] : date.mixed ? [msg("import.datesMixed", { format: date.format })] : [];
    const headers = this.headers(entry);
    this.findHeadings(entry, headers);
    if (!entry.roleManual) entry.role = detectRole(entry.file.name, headers).role;
    entry.erp = detectProfile(headers); entry.overrides = {}; entry.confirmed = false;
  }
  /** Report section headings in leading unnamed columns (QuickBooks-style): copied down at import. */
  private findHeadings(entry: Entry, headers: string[]) {
    const lead = entry.settings.headerRow === NO_HEADER ? 0 : headingColumns(headers), levels = new Set<number>();
    if (lead) for (const cells of this.rows(entry).slice(entry.settings.headerRow + 1, entry.settings.headerRow + 400)) { const l = headingLevel(cells, lead); if (l !== null) levels.add(l); }
    entry.headings = [...levels].sort((a, b) => a - b);
  }
  private structureNotices(entry: Entry, headers: string[]) {
    const out: string[] = [];
    if (entry.settings.headerRow === NO_HEADER) out.push(msg("import.noHeaderRowWas"));
    if (entry.headings.length) out.push(msg("import.rowsThatFillOnly", { value: entry.headings.map(i => headers[i]?.replace("Column ", "") ?? "").join(", ") }));
    // Stress test S20: a heading used twice, and a text file wider than RebateHQ reads, are said rather than handled silently.
    const letter = (i: number) => columnLetter((entry.grid?.colOffset ?? 0) + i);
    if (!entry.grid?.keyed) for (const d of duplicateHeadings(headers)) out.push(msg("import.duplicateHeading", { heading: d.heading, columns: d.columns.map(letter).join(", "), first: letter(d.columns[0]) }));
    if (TEXT.includes(entry.kind) && entry.settings.layout !== "fixed" && headers.length >= MAX_COLUMNS) {
      const widest = widestRow(entry.text, entry.settings.delimiter);
      if (widest > MAX_COLUMNS) out.push(msg("import.tooManyColumns", { count: widest, max: MAX_COLUMNS }));
    }
    return out;
  }
  /** Suggested mapping for the current role/headers/ERP profile, with the user's choices applied. */
  private mapping(entry: Entry): MappedField[] {
    if (!entry.role) return [];
    const headers = this.headers(entry);
    return suggestMapping(entry.role, headers, entry.erp).map(m => this.refine(entry, m)).map(m => {
      const o = entry.overrides[m.field], at = o ? columnOf(o) : null;
      if (!o || (at !== null && at >= headers.length)) return m;
      return { ...m, source: o, confidence: 1, reason: msg("import.chosenByYou") };
    });
  }
  /** Suggestions that need sample values: the item from section headings, and a discount stored as a 0-1 share. */
  private refine(entry: Entry, m: MappedField): MappedField {
    if (entry.role === "sales_history" && m.field === "product_id" && m.source.kind === "none" && entry.headings.length)
      return { field: m.field, source: { kind: "column", index: entry.headings.at(-1)! }, confidence: 0.7, reason: msg("import.takenFromTheReport") };
    // 6A: a lines file without customer, date or freight takes them from an order header file in the batch.
    if (entry.role === "sales_history" && ["customer_id", "sale_date", "freight_amount"].includes(m.field) && (m.source.kind === "none" || m.source.kind === "zero")) {
      const header = this.others(entry).find(e => e.role === "order_header");
      if (header && this.mappingOf(header)[m.field]?.kind === "column")
        return { field: m.field, source: { kind: "header" }, confidence: 0.7, reason: m.field === "freight_amount" ? msg("import.fromTheOrderHeader2") : msg("import.fromTheOrderHeader") };
    }
    // 6A: no cost in the sales file, but an item list in the batch has one: quantity x that cost.
    if (entry.role === "sales_history" && m.field === "cost_amount" && m.source.kind === "none") {
      const items = this.others(entry).find(e => e.role === "item_master");
      if (items && this.mappingOf(items).current_cost?.kind === "column")
        return { field: m.field, source: { kind: "item_cost" }, confidence: 0.7, reason: msg("import.notInThisFile") };
    }
    // Only a loosely named column ("discount"), never "discount_amount" or "Disc Amt": small amounts are real amounts.
    // Stress test S13: a "Discount %" column whose values are all 0-1 shares (0.05) is a fraction of list, not 0.05 percent.
    if (m.field === "discount_amount" && (m.source.kind === "column" || m.source.kind === "percent") && m.confidence < 1 && !/amount|amt|value|total|\$/i.test(this.headers(entry)[m.source.index] ?? "")) {
      const at = m.source.index, values = this.rows(entry).slice(entry.settings.headerRow + 1, entry.settings.headerRow + 200)
        .map(r => cleanNumber(r[at] ?? "", entry.settings.decimal).value).filter(v => /^-?\d+(\.\d+)?$/.test(v)).map(Number);
      if (values.length >= 3 && values.every(v => v >= 0 && v <= 1) && values.some(v => v > 0 && v < 1))
        return { field: m.field, source: { kind: "fraction", index: at }, confidence: 0.7, reason: msg("import.valuesAreBetween0") };
    }
    return m;
  }
  private others(entry: Entry) { return this.order.flatMap(x => { const e = this.entries.get(x); return e && e !== entry ? [e] : []; }); }
  private mappingOf(entry: Entry) { return Object.fromEntries(this.mapping(entry).map(m => [m.field, m.source])) as Record<string, FieldSource>; }
  private headers(entry: Entry) {
    const rows = this.rows(entry);
    return rows.length ? headerNames(rows, Math.min(entry.settings.headerRow, rows.length - 1), entry.settings.headerDepth) : [];
  }
  private matchRecipe(entry: Entry, recipes: Recipe[]) {
    for (const recipe of recipes) {
      if (recipe.settings.kind !== entry.kind) continue;
      if (entry.grid && !entry.grid.keyed && recipe.settings.sheet !== entry.settings.sheet) continue;
      const fixed = (recipe.settings.layout ?? "delimited") === "fixed";
      const rows = entry.positioned ? pdfGrid(entry.positioned, recipe.settings.boundaries ?? [], entry.pages).rows
        : entry.grid ? entry.grid.rows
        : fixed ? sampleFixed(entry.text, recipe.settings.boundaries ?? [], 60)
        : entry.settings.delimiter === recipe.settings.delimiter ? (entry.settings.layout === "fixed" ? sampleRows(entry.text, recipe.settings.delimiter, 60) : entry.sample) : null;
      if (!rows?.length) continue;
      const headers = headerNames(rows, Math.min(recipe.settings.headerRow, rows.length - 1), recipe.settings.headerDepth);
      if (fingerprint(entry.kind, headers) === recipe.profile) return recipe;
    }
    return null;
  }
  private applySettings(entry: Entry, recipe: Recipe) {
    const { kind: _kind, role, erp, mapping, sourceCurrency: _currency, fxRate: _fx, ...settings } = recipe.settings;
    entry.settings = { ...entry.settings, ...settings, sheet: entry.settings.sheet };
    // A recipe saved before 7F-2 is delimited; fixed-width and PDF recipes carry their column boundaries.
    if (TEXT.includes(entry.kind)) { entry.settings.layout = settings.layout ?? "delimited"; entry.settings.boundaries = settings.boundaries ?? []; }
    this.relayout(entry);
    if (role) { entry.role = role; entry.roleManual = true; }
    if (erp && PROFILE_IDS.includes(erp)) entry.erp = erp;
    // A saved recipe was checked when it was saved, so its mapping counts as confirmed.
    entry.overrides = mapping ? { ...mapping } : {}; entry.confirmed = !!mapping;
    entry.appliedRecipe = recipe.name;
  }
  async update(fileId: string, patch: SettingsPatch & { role?: Role | null; erp?: ErpProfile; field?: { name: string; source: FieldSource }; confirmed?: boolean; range?: DateRange }) {
    const entry = this.get(fileId), before = entry.settings;
    if (patch.range) {
      const { from, to } = patch.range, ok = (d: string | null) => d === null || (ISO_DAY.test(d) && isoDate(d, "YYYY-MM-DD") === d);
      if (!ok(from) || !ok(to) || (from && to && from > to)) throw new StudioError(msg("import.chooseARealStart"));
      entry.range = { from, to }; this.invalidate(); return;
    }
    if (patch.erp && PROFILE_IDS.includes(patch.erp)) { entry.erp = patch.erp; entry.overrides = {}; entry.confirmed = false; }
    if (patch.field) { this.setField(entry, patch.field.name, patch.field.source); entry.confirmed = false; }
    if (patch.confirmed !== undefined) {
      if (patch.confirmed && entry.role && mappingProblems(entry.role, this.mappingOf(entry)).length) throw new StudioError(msg("import.mapEveryRequiredField"));
      entry.confirmed = patch.confirmed;
    }
    if ((patch.erp || patch.field || patch.confirmed !== undefined) && Object.keys(patch).every(k => ["erp","field","confirmed"].includes(k))) { entry.appliedRecipe = null; this.invalidate(); return; }
    const next: Settings = { ...before };
    if (patch.sheet !== undefined && entry.sheets.includes(String(patch.sheet))) next.sheet = String(patch.sheet);
    if (patch.encoding && ["utf-8", "utf-16le", "utf-16be", "windows-1252"].includes(patch.encoding)) next.encoding = patch.encoding;
    if (patch.delimiter && DELIMITERS.includes(patch.delimiter)) next.delimiter = patch.delimiter;
    if (patch.decimal === "dot" || patch.decimal === "comma") next.decimal = patch.decimal;
    if (patch.dateFormat && DATE_FORMATS.includes(patch.dateFormat)) next.dateFormat = patch.dateFormat;
    if (patch.headerDepth === 1 || patch.headerDepth === 2 || patch.headerDepth === 3) next.headerDepth = patch.headerDepth;
    if (patch.headerRow !== undefined && Number.isInteger(patch.headerRow) && patch.headerRow >= NO_HEADER && patch.headerRow < 40) next.headerRow = patch.headerRow;
    if (patch.sourceCurrency !== undefined) next.sourceCurrency = patch.sourceCurrency;
    if (patch.fxRate !== undefined) next.fxRate = patch.fxRate;
    // 7F-2: fixed-width text and PDF tables. boundaries: null asks for detection again.
    const columns = TEXT.includes(entry.kind) || !!entry.positioned;
    if (patch.layout !== undefined) { if (!TEXT.includes(entry.kind) || !["delimited", "fixed"].includes(patch.layout)) throw new StudioError(msg("layout.notHere")); next.layout = patch.layout; }
    if (patch.boundaries !== undefined) { if (!columns) throw new StudioError(msg("layout.notHere")); next.boundaries = patch.boundaries === null ? undefined : checkBoundaries(patch.boundaries); }
    entry.settings = next;
    if (TEXT.includes(entry.kind) && next.encoding !== before.encoding) await this.sampleText(entry);
    const relaid = columns && (patch.layout !== undefined || patch.boundaries !== undefined) || (TEXT.includes(entry.kind) && next.layout === "fixed" && next.encoding !== before.encoding);
    if (relaid) {
      if (next.boundaries === undefined || (next.layout === "fixed" && before.layout !== "fixed" && patch.boundaries === undefined))
        next.boundaries = entry.positioned ? detectBoundaries(entry.positioned, PDF_MIN_GAP) : detectLayout(entry.text, next.delimiter, true).boundaries;
      this.relayout(entry); this.detect(entry);
    }
    if (next.sheet !== before.sheet && entry.bytes) { entry.grid = await this.loadSheet(entry, next.sheet!); this.detect(entry); }
    else if (!relaid && TEXT.includes(entry.kind) && (next.encoding !== before.encoding || next.delimiter !== before.delimiter)) entry.sample = this.sampleOf(entry);
    if (patch.role !== undefined) { entry.role = patch.role && ROLES.includes(patch.role) ? patch.role : null; entry.roleManual = true; }
    else if (!entry.roleManual) entry.role = detectRole(entry.file.name, this.headers(entry)).role;
    // Column indexes or the role may have changed: drop column choices and re-check.
    const moved = relaid || next.sheet !== before.sheet || next.headerRow !== before.headerRow || next.headerDepth !== before.headerDepth || next.delimiter !== before.delimiter || next.encoding !== before.encoding || patch.role !== undefined;
    if (moved) { entry.overrides = {}; entry.confirmed = false; this.findHeadings(entry, this.headers(entry)); if (patch.role === undefined) entry.erp = detectProfile(this.headers(entry)); }
    entry.appliedRecipe = null; this.invalidate();
  }
  private setField(entry: Entry, name: string, source: FieldSource) {
    if (!entry.role) throw new StudioError(msg("import.chooseWhatThisFile3"));
    const field = ROLE_FIELDS[entry.role].find(f => f.name === name), width = this.headers(entry).length;
    if (!field) throw new StudioError(msg("import.unknownFieldForThis"));
    const allowed = ALTERNATIVES[entry.role]?.[name] ?? [];
    const ok = source.kind === "column" ? Number.isInteger(source.index) && source.index >= 0 && source.index < width
      : source.kind === "unit" || source.kind === "percent" || source.kind === "fraction" ? allowed.includes(source.kind) && Number.isInteger(source.index) && source.index >= 0 && source.index < width
      : source.kind === "generate" ? allowed.includes("generate") && (source.lineNo === null || (Number.isInteger(source.lineNo) && source.lineNo >= 0 && source.lineNo < width))
      : source.kind === "zero" || source.kind === "header" || source.kind === "item_cost" ? allowed.includes(source.kind) : source.kind === "none" ? !field.required || allowed.includes("none") : false;
    if (!ok) throw new StudioError(msg("import.thatSourceIsNot", { name }));
    entry.overrides[name] = source;
  }
  drop(fileId: string) { this.get(fileId); this.entries.delete(fileId); this.order = this.order.filter(x => x !== fileId); this.invalidate(); }

  view(entry: Entry, recipes: Recipe[]): FileView {
    const rows = this.rows(entry), headers = this.headers(entry), detected = detectRole(entry.file.name, headers);
    const role = entry.role, mapped = this.mapping(entry), mapping = Object.fromEntries(mapped.map(m => [m.field, m.source])) as Record<string, FieldSource>;
    const idx = (s: FieldSource) => s.kind === "generate" ? s.lineNo : columnOf(s);
    const used = new Set(mapped.flatMap(m => { const i = idx(m.source); return i === null ? [] : [i]; })), missing = role ? mappingProblems(role, mapping) : [];
    const letter = (i: number) => entry.grid?.keyed ? headers[i] : columnLetter((entry.grid?.colOffset ?? 0) + i);
    const start = Math.max(0, entry.settings.headerRow - entry.settings.headerDepth + 1 - 2);
    const confirm = needsConfirmation(mapped);
    const empty = this.noData(entry);
    const reason = empty ? msg("import.noDataRowsIn", { name: entry.file.name }) : !role ? msg("import.chooseWhatThisFile2") : !USABLE.includes(role) ? msg("import.filesCanBeConverted", { value: ROLE_LABELS[role] })
      : missing.length ? msg("import.mapTheseFieldS", { missing: missing.join(", ") }) : confirm && !entry.confirmed ? msg("import.checkTheColumnMapping2") : null;
    // Text files: records in the 256 KiB sample scaled to the file size (exact for small files).
    const dataRows = entry.grid ? (entry.grid.streamed?.totalRows ?? entry.grid.rows.length) - entry.settings.headerRow - 1 : Math.round(entry.file.size * entry.sampleRecords / Math.max(1, entry.sampleBytes)) - entry.settings.headerRow - 1;
    const recipe = this.matchRecipe(entry, recipes);
    return {
      id: entry.id, name: entry.file.name, bytes: String(entry.file.size), kind: entry.kind, sheets: entry.sheets, hiddenSheets: entry.hiddenSheets, settings: entry.settings, role,
      roleConfidence: role ? detected.scores[role] : 0, roleScores: detected.scores, headers,
      mapped: mapped.flatMap(m => m.source.kind === "column" ? [{ field: m.field, header: headers[m.source.index], column: letter(m.source.index) }] : []), missing,
      ignored: headers.filter((_, i) => !used.has(i)), headerRowNumber: this.rowNumber(entry, entry.settings.headerRow),
      fields: role ? mapped.map(m => { const i = idx(m.source); return { field: m.field, required: !!ROLE_FIELDS[role].find(f => f.name === m.field)?.required, source: m.source, header: i === null ? null : headers[i] ?? null, column: i === null ? null : letter(i), confidence: m.confidence, reason: m.reason, options: ALTERNATIVES[role]?.[m.field] ?? [] }; }) : [],
      erp: entry.erp, erpOptions: PROFILE_IDS.map(p => ({ id: p, label: PROFILES[p].label, note: PROFILES[p].note })), needsConfirmation: confirm, confirmed: entry.confirmed,
      headerRowOptions: rows.slice(0, 40).map((_, i) => ({ index: i, row: this.rowNumber(entry, i) })),
      moneyColumns: moneyColumns(headers, rows.slice(entry.settings.headerRow + 1, entry.settings.headerRow + 201)),
      preview: rows.slice(start, start + 22).map((cells, i) => ({ row: this.rowNumber(entry, start + i), cells: cells.slice(0, 30).map(clip) })),
      notices: [...(entry.grid?.notices ?? []), ...entry.notices, ...this.structureNotices(entry, headers), ...(entry.appliedRecipe ? [msg("import.recipeWasApplied", { appliedRecipe: entry.appliedRecipe })] : [])],
      issues: (entry.grid?.issues ?? []).slice(0, 50), loadable: reason === null, reason, noData: empty, estimatedRows: String(Math.max(0, dataRows)),
      recipe: recipe && recipe.name !== entry.appliedRecipe ? { id: recipe.id, name: recipe.name } : null, appliedRecipe: entry.appliedRecipe,
      replaces: entry.replaces, fixedLayout: !!entry.grid?.keyed, textFormat: TEXT.includes(entry.kind),
      layout: entry.positioned ? { mode: "pdf", boundaries: entry.settings.boundaries ?? [], raw: [] }
        : TEXT.includes(entry.kind) ? { mode: entry.settings.layout ?? "delimited", boundaries: entry.settings.boundaries ?? [], raw: entry.settings.layout === "fixed" ? entry.text.split(/\r\n|\n|\r/).slice(0, 24).map(l => l.slice(0, 240)) : [] } : null,
      range: entry.range, skippedPages: entry.blankPages.length,
      columnLabels: Array.from({ length: Math.min(30, Math.max(0, ...rows.slice(start, start + 22).map(r => r.length))) }, (_, i) => letter(i)),
    };
  }
  state(recipes: Recipe[]): StudioState {
    return { files: this.order.map(x => this.view(this.entries.get(x)!, recipes)), report: this.report, recipes: recipes.map(r => ({ id: r.id, name: r.name, role: r.settings.role })) };
  }
  recipeFor(fileId: string, name: string): Omit<Recipe, "id"> {
    const entry = this.get(fileId), label = name.trim();
    if (!label || label.length > 80) throw new StudioError(msg("import.nameTheRecipeAfter"));
    if (entry.role && needsConfirmation(this.mapping(entry)) && !entry.confirmed) throw new StudioError(msg("import.confirmTheColumnMapping"));
    const {sourceCurrency: _currency, fxRate: _fx, ...portable} = entry.settings;
    return { name: label, profile: fingerprint(entry.kind, this.headers(entry)), settings: { ...portable, kind: entry.kind, role: entry.role, erp: entry.erp, mapping: this.mappingOf(entry) } };
  }
  /** Playground phase 3: the recipe plus the header names it was made from, for a recipe file the owner keeps. */
  recipeExport(fileId: string, name: string) {
    const recipe = this.recipeFor(fileId, name);
    return { recipe, headers: this.headers(this.get(fileId)) };
  }
  apply(fileId: string, recipe: Recipe) {
    const entry = this.get(fileId);
    if (this.matchRecipe(entry, [recipe])?.id !== recipe.id) throw new StudioError(msg("import.thisRecipeSHeaders"));
    this.applySettings(entry, recipe); this.invalidate();
  }

  /** XLSX/XLSM sheets over the grid limit are previewed from their first rows and streamed at import (6A). */
  private async loadSheet(entry: Entry, sheet: string): Promise<Grid> {
    if (entry.kind === "xlsx" || entry.kind === "xlsm") {
      const size = await sheetSize(entry.bytes!, sheet).catch(() => null);
      if (size && size.lastRow - size.firstRow + 1 > MAX_SHEET_ROWS) { const grid = await sampleSheet(entry.bytes!, sheet); grid.notices.unshift(...entry.zipNotices); return withHiddenNotice(grid, entry, sheet); }
    }
    return withHiddenNotice(sheetGrid(entry.bytes!, sheet, entry.zipNotices), entry, sheet);
  }
  /** Feed every row to the normalizer. Returns the cell issues found while reading (null: they are in the grid). */
  private async run(entry: Entry, normalizer: Normalizer, signal: AbortSignal, progress?: (bytes: number) => void): Promise<{ issues: StudioIssue[]; count: number } | null> {
    if (entry.grid?.streamed) { const issues: StudioIssue[] = []; const r = await streamSheet(entry.bytes!, entry.settings.sheet!, (cells, row, index) => normalizer.accept(cells, row, index), issues, signal); return { issues, count: r.issueCount }; }
    if (entry.grid) streamGrid(entry.grid, normalizer, signal);
    else await streamText(entry.file, entry.settings, normalizer, signal, progress);
    return null;
  }
  /** Clean, formula-safe UTF-8 CSV of one file for download. */
  async download(fileId: string, signal: AbortSignal) {
    const entry = this.get(fileId), writer = new CsvWriter("download");
    let headed = false, types: (FieldType | null)[] = [];
    const normalizer = new Normalizer(entry.settings, (cells, row) => {
      if (!headed) {
        writer.header(normalizer.headers!); headed = true;
        const fields = entry.role ? ROLE_FIELDS[entry.role] : [], mapping = this.mappingOf(entry);
        types = normalizer.headers!.map((_, i) => fields.find(f => { const s = mapping[f.name]; return s?.kind === "column" && s.index === i; })?.type ?? null);
      }
      writer.row(cells.map((v, i) => types[i] ? canonicalValue(types[i]!, v, entry.settings) : v), row);
    });
    await this.run(entry, normalizer, signal);
    if (!headed && normalizer.headers) writer.header(normalizer.headers);
    const base = entry.file.name.replace(/\.[^.]+$/, ""), sheet = entry.sheets.length > 1 ? ` - ${entry.settings.sheet}` : "";
    return { name: safeName(base + sheet) + ".csv", blob: writer.blob(), rows: String(writer.rows), rejected: String(normalizer.stats.rejected) };
  }
  async zip(signal: AbortSignal) {
    if (!this.order.length) throw new StudioError(msg("import.addFilesToConvert"));
    const zip = new JSZip(), names = new Set<string>();
    for (const x of this.order) {
      const file = await this.download(x, signal);
      let name = file.name; for (let n = 2; names.has(name.toLowerCase()); n++) name = file.name.replace(/\.csv$/, ` (${n}).csv`);
      names.add(name.toLowerCase()); zip.file(name, file.blob);
    }
    return { name: "rebatehq-converted.zip", blob: await zip.generateAsync({ type: "blob", compression: "DEFLATE" }) };
  }

  private planning = false;
  /** Stress test S31 (17 Dec 2026): checks one batch at a time. The staging tables are shared, and a second check
   *  started while one runs would reset them under it. The app's worker runs one request at a time, so this guards
   *  other callers of the service. */
  async plan(engine: Engine, tier: Tier, signal: AbortSignal, progress: Progress, corrections = false) {
    if (this.planning) throw new StudioError(msg("import.planRunning"));
    this.planning = true;
    try { return await this.planBatch(engine, tier, signal, progress, corrections); } finally { this.planning = false; }
  }
  private async planBatch(engine: Engine, tier: Tier, signal: AbortSignal, progress: Progress, corrections: boolean) {
    const issueLimit = corrections ? MAX_STORED_ISSUES : 100;
    this.invalidate();
    const currency = await workspaceCurrency(engine);
    const entries = this.order.map(x => this.entries.get(x)!);
    if (!entries.length) throw new StudioError(msg("import.addFilesToImport"));
    const warnings: string[] = [], replaces = entries.find(e => e.replaces)?.replaces ?? null;
    for (const e of entries) {
      const fx = batchFx(e.settings.sourceCurrency ?? currency, currency, e.settings.fxRate ?? '1');
      e.settings = {...e.settings, sourceCurrency: fx.sourceCurrency, fxRate: fx.fxRate};
      if (!e.role) throw new StudioError(msg("import.chooseWhatThisFile", { name: e.file.name }));
      if (!USABLE.includes(e.role)) continue;
      if (this.noData(e)) throw new StudioError(msg("import.noDataRowsIn", { name: e.file.name }));
      const mapped = this.mapping(e), missing = mappingProblems(e.role, this.mappingOf(e));
      if (missing.length) throw new StudioError(msg("import.mapInPreviewAnd", { name: e.file.name, missing: missing.join(", ") }));
      if (needsConfirmation(mapped) && !e.confirmed) throw new StudioError(msg("import.checkTheColumnMapping", { name: e.file.name }));
    }
    const load = entries.filter(e => USABLE.includes(e.role!));
    for (const e of entries.filter(x => !USABLE.includes(x.role!))) warnings.push(msg("import.filesAreConvertedOnly", { name: e.file.name, value: ROLE_LABELS[e.role!] }));
    if (!load.some(e => LOADABLE.includes(e.role!))) throw new StudioError(load.length ? msg("import.orderHeaderFilesOnly") : msg("import.noFileInThis"));
    const headerFile = load.some(e => e.role === "order_header");
    const headerMapped = load.find(e => e.role === "sales_history" && Object.values(this.mappingOf(e)).some(s => s.kind === "header"));
    if (headerMapped && !headerFile) throw new StudioError(msg("import.someFieldsComeFrom", { name: headerMapped.file.name }));
    if (headerFile && !headerMapped)
      warnings.push(msg("import.theOrderHeaderFile"));
    if (replaces) {
      const role = (await engine.conn.query(`SELECT coalesce(k.kind, s.role) AS role FROM source_files s LEFT JOIN source_kinds k ON k.source_id=s.id WHERE s.id=${sqlText(replaces)}`)).toArray()[0]?.role;
      if (!role) throw new StudioError(msg("import.theFileBeingReplaced"));
      if (role !== load[0].role) throw new StudioError(msg("import.theReplacementMustAlso", { value: ROLE_LABELS[role as Role] ?? role }));
    }
    const roles = new Set(load.map(e => e.role!)), files: StagedFile[] = [], stats = new Map<number, Stats>(), cleanups = new Map<number, FileReport["cleaned"]>();
    // Sales already containing their own header fields can be typed from the converted CSV.
    const rawSales = new Map<number, Blob>();
    const salesScans = new Map<number, string>();
    const closeScans: (() => Promise<void>)[] = [];
    // Staging more data rows than the plan's line cap cannot load and can exhaust the 512 MB
    // engine budget, so the batch stops with the cap message instead (6A).
    let salesCount = 0, salesBytes = 0, headerCount = 0;
    const consume = detailBudget(tier);
    let input = 0;
    const countDetail = () => { consume(); input++; };
    const dateAt = ROLE_FIELDS.sales_history.findIndex(f => f.name === "sale_date");
    const timings: Record<string, number> = { convert: 0, stage: 0, validate: 0, report: 0 }; this.timings = timings;
    let clock = performance.now(); const lap = (step: string) => { const now = performance.now(); timings[step] = Math.round(timings[step] + now - clock); clock = now; };
    try {
      await resetStage(engine);
      for (const role of roles) if (role !== "sales_history" || headerMapped) await createStage(engine, role);
      for (let ord = 0; ord < load.length; ord++) {
        const e = load[ord], writer = new CsvWriter("internal"), role = e.role!, mapping = this.mappingOf(e), canonical = ROLE_FIELDS[role].map(f => f.name);
        progress(msg("import.convertingOf2", { name: e.file.name, value: ord + 1, length: load.length }), "0", String(e.file.size));
        const letter = (i: number) => e.grid?.keyed ? (this.headers(e)[i] ?? "") : columnLetter((e.grid?.colOffset ?? 0) + i);
        const keys = role === "sales_history" ? this.headers(e).map(normalizeHeader) : [];
        const unknownCurrency = keys.findIndex(unresolvedCurrencyHeader);
        if (unknownCurrency >= 0) throw new StudioError(msg("own.currencyHeader", { column: letter(unknownCurrency) }));
        const currencies = keys.flatMap((key, index) => currencyHeader(key) ? [{ index, amount: false }] : []);
        const want = e.settings.sourceCurrency ?? currency;
        for (const field of ROLE_FIELDS[role]) {
          const source = mapping[field.name];
          if (field.type === "amount" && (source?.kind === "column" || source?.kind === "unit"))
            currencies.push({ index: source.index, amount: true });
        }
        // Also protect previously saved mappings.
        if ((mapping.list_amount?.kind === "column" || mapping.list_amount?.kind === "unit") && isNetHeader(keys[mapping.list_amount.index]) &&
            mapping.discount_amount && mapping.discount_amount.kind !== "zero") throw new StudioError(msg("own.net"));
        const invoiceLines = new Map<string, number>(), notes: Notes = new Map(), order = conversionOrder(role, mapping);
        const direct = directConverter(role, mapping, e.settings, notes);
        writer.header(canonical);
        let nonItem = 0, outside = 0, otherCurrency = 0, firstCurrency = "";
        const used = new Set(Object.values(mapping).flatMap(s => { const i = s.kind === "generate" ? s.lineNo : columnOf(s); return i === null ? [] : [i]; }));
        const range = role === "sales_history" && (e.range.from || e.range.to) ? e.range : null;
        const normalizer: Normalizer = new Normalizer(e.settings, (cells, row) => {
          // A mapped line type skips G/L account, charge and comment lines: they are not product sales.
          if (nonItemLine(role, mapping, cells)) { nonItem++; normalizer.stats.read--; normalizer.stats.skipped++; return; }
          // Stress test plan F8 (15 Dec 2026): name the row, the value found and the column, not only "choose a currency".
          // QA retest F8 (16 Dec 2026): a row in another currency is left out with that reason, and the other rows still
          // load; only a file with no row in its own currency is refused whole (its currency setting is likely wrong).
          let refused = false;
          for (const { index: i, amount } of currencies) {
            const raw = cells[i] ?? "";
            const currencyCell = amount ? conflictingCurrency(raw, want) : currencyCode(raw);
            if (currencyCell === null || currencyCell === want) continue;
            const column = `${letter(i)} (${clip(this.headers(e)[i] ?? "")})`, found = currencyCell.slice(0, 12);
            const [whole, issue] = !currencyCell ? [msg("own.currencyBlank", { currency: want, row, column }), msg("issue.row.currencyBlank", { currency: want })]
              : !CURRENCIES.includes(currencyCell) ? [msg("own.currencyUnsupported", { currency: want, row, column, found }), msg("issue.row.currencyUnsupported", { found })]
              : [msg("own.currencyMismatch", { currency: want, row, column, found }), msg("issue.row.currencyOther", { currency: want, found })];
            if (!otherCurrency++) firstCurrency = whole;
            normalizer.rejectRow(row, { row, column: letter(i), message: issue });
            refused = true; break;
          }
          if (refused) return;
          const out = direct ? direct(cells) : canonicalRow(role, mapping, e.settings, cells, row, invoiceLines, notes, order);
          // Rows outside the chosen dates are skipped; an unreadable date still goes to validation (and Fix Later).
          const day = range ? out[dateAt] : "";
          if (range && ISO_DAY.test(day) && ((range.from && day < range.from) || (range.to && day > range.to))) { outside++; normalizer.stats.read--; normalizer.stats.skipped++; return; }
          writer.row(out, row);
        }, emptyStats(), letter, cut => cut.every(i => !used.has(i)),
          role === "sales_history" || role === "purchases" ? countDetail : undefined);
        const read = await this.run(e, normalizer, signal, bytes => progress(msg("import.convertingOf", { name: e.file.name, value: ord + 1, length: load.length }), String(bytes), String(e.file.size)));
        if (otherCurrency && !writer.rows) throw new StudioError(firstCurrency);
        const headers = normalizer.headers ?? [];
        for (const issue of read?.issues ?? e.grid?.issues ?? []) normalizer.stats.issues.push(issue);
        normalizer.stats.issueCount += read?.count ?? e.grid?.issues.length ?? 0;
        const alignment = Object.entries(mapping).flatMap(([field, s]) => { const index = columnOf(s); return index === null ? [] : [{ field, index }]; });
        const staged: StagedFile = { ord, role, name: e.file.name, bytes: e.file.size, fingerprint: await fileFingerprint(e.file), alignment, settings: e.settings, keyed: !!e.grid?.keyed, headers, colOffset: e.grid?.colOffset ?? 0, generatedIds: mapping.line_id?.kind === "generate" && mapping.line_id.lineNo === null,
          fromHeader: Object.entries(mapping).flatMap(([field, s]) => s.kind === "header" ? [field] : []), itemCost: mapping.cost_amount?.kind === "item_cost" };
        signal.throwIfAborted(); lap("convert");
        if (role === "sales_history" || role === "order_header") {
          if (role === "sales_history") { salesCount += writer.rows; salesBytes += writer.blob().size; }
          else headerCount += writer.rows;
          checkStageSize(salesCount, salesBytes, !!headerMapped, headerCount);
        }
        if (role === "sales_history" && !headerMapped) {
          const csv = writer.blob();
          rawSales.set(ord, csv);
          const source = await openStageFile(engine, staged, csv);
          salesScans.set(ord, source.select);
          closeScans.push(source.close);
        } else await stageFile(engine, staged, writer.blob());
        lap("stage");
        const structure = [...(normalizer.headings ? [{ field: "rows", note: msg("import.sectionHeadingsCopiedInto"), count: String(normalizer.headings) }] : []),
          ...(nonItem ? [{ field: "line_type", note: msg("import.skippedLinesThatAre"), count: String(nonItem) }] : []),
          ...(outside ? [{ field: "sale_date", note: msg("import.skippedRowsOutsideThe2", { value: range!.from ?? msg("import.rangeStart"), value2: range!.to ?? msg("import.rangeEnd") }), count: String(outside) }] : []),
          ...(normalizer.longCellsIgnored ? [{ field: "rows", note: msg("import.loadedRowsWithA"), count: String(normalizer.longCellsIgnored) }] : [])];
        files.push(staged); stats.set(ord, normalizer.stats); cleanups.set(ord, [...structure, ...[...notes].flatMap(([field, m]) => [...m].map(([n, count]) => ({ field, note: NOTE_TEXT[n], count: String(count) })))]);
      }
      if(roles.has("rebate_agreement"))warnings.push(msg("rebate.importWarning"));
      progress(msg("import.checkingValuesDuplicatesAnd"), "0", "1");
      // Headers and item lists first: sales lines take customer, date and freight from the one and cost from the other.
      const sequence = (["order_header", "item_master", "customer_list", "ar_aging", "vendor_cost", "price_list", "sales_history", "rebate_agreement", "purchases", "cost_index", "inventory"] as const).filter(r => roles.has(r));
      for (const role of sequence) {
        signal.throwIfAborted();
        if (role === "sales_history") {
          const joins = await joinHeaders(engine, files);
          for (const [ord, j] of joins ?? []) {
            const f = files[ord], st = stats.get(ord)!, notes = cleanups.get(ord)!;
            if (j.joined) notes.push({ field: (f.fromHeader ?? []).join(", "), note: msg("import.filledFromTheOrder"), count: String(j.joined) });
            const range = load[ord].range;
            if (f.fromHeader?.includes("sale_date") && (range.from || range.to)) {
              const dropped = await dropOutsideRange(engine, ord, range);
              if (dropped) { st.read -= dropped; st.skipped += dropped; notes.push({ field: "sale_date", note: msg("import.skippedRowsOutsideThe", { value: range.from ?? msg("import.rangeStart"), value2: range.to ?? msg("import.rangeEnd") }), count: String(dropped) }); }
            }
          }
        }
        const scans = role === "sales_history" && salesScans.size ? salesScans : undefined;
        await validate(engine, role, files, replaces, scans);
        if (role === "sales_history") {
          await markUnjoined(engine, files);
          const freight = await spreadFreight(engine, files);
          if (freight.spread) for (const f of files.filter(x => x.fromHeader?.includes("freight_amount"))) cleanups.get(f.ord)!.push({ field: "freight_amount", note: msg("import.orderFreightSpreadOver"), count: msg("import.orders", { spread: freight.spread }) });
          if (freight.unspread) warnings.push(msg("import.freightOnOrderS", { unspread: freight.unspread }));
          const cost = await fillItemCost(engine, files, roles.has("item_master"));
          if (cost.costed || cost.unknown) for (const f of files.filter(x => x.itemCost)) {
            if (cost.costed) cleanups.get(f.ord)!.push({ field: "cost_amount", note: msg("import.quantityXTheItem"), count: String(cost.costed) });
            if (cost.unknown) cleanups.get(f.ord)!.push({ field: "cost_amount", note: msg("import.leftUnknownTheItem"), count: String(cost.unknown) });
          }
          if (scans) await retainRejectedSales(engine, scans, async (ord, ids) => {
            await stageFile(engine, files[ord], await rejectedCsv(rawSales.get(ord)!, ids, signal));
          });
          else {
            // Header values have been applied. Only Fix Later needs original strings now.
            await engine.conn.query("DROP TABLE IF EXISTS temp.studio_headers; DROP TABLE IF EXISTS temp.studio_unjoined");
            const countsByFile = await counts(engine, role);
            const bad = countsByFile.reduce((n, f) => n + Number(f.bad), 0);
            checkStageSize(salesCount, salesBytes, true, headerCount, bad);
            if (!bad) {
              await engine.conn.query("DROP TABLE temp.st_sales_history");
              await createStage(engine, role); // structural rejections may still use the empty stage
            }
          }
        }
      }
      lap("validate");
      const reports: FileReport[] = [];
      let loaded = BigInt(0), rejected = BigInt(0);
      for (const f of files) if (f.role === "order_header") cleanups.get(f.ord)!.push({ field: "rows", note: msg("import.orderHeaderRowsOnly"), count: "all" });
      for (const role of sequence) for (const c of await counts(engine, role)) {
        const file = files[c.ord], st = stats.get(c.ord)!, sampled = await sampleIssues(engine, role, c.ord, issueLimit);
        const issues = [...st.issues.slice(0, issueLimit), ...sampled.map(s => ({ row: s.row, column: issueColumn(s.code, file), message: issueMessage(s.code, file.settings, role) }))].sort((a, b) => a.row - b.row).slice(0, issueLimit);
        const bad = BigInt(c.bad) + BigInt(st.rejected);
        if (role !== "order_header") { loaded += BigInt(c.ok); rejected += bad; }
        const returnSample = role === "sales_history" && Number(c.credits) > 0
          ? (await engine.conn.query(`SELECT s.src_row, s.quantity, s.list_amount FROM st_sales_history s
              JOIN (SELECT src_row FROM ty_sales_history WHERE file_ord=${c.ord} AND err='quantity:negative' ORDER BY src_row LIMIT 3) t USING(src_row)
              WHERE s.file_ord=${c.ord} ORDER BY s.src_row`)).toArray()
              .map(r => ({row:Number(r.src_row),quantity:String(r.quantity),list:String(r.list_amount ?? "—")}))
          : undefined;
        const groups = c.bad !== "0" ? await issueGroups(engine,file) : [];
        if (st.rejected) groups.push({count:st.rejected, row:st.rejectedRows[0], column:"", message:msg("preflight.sourceRows")});
        reports.push({ groups, returnSample, credits: role === "sales_history" ? c.credits : "0", id: load[c.ord].id, name: file.name, role, fx: batchFx(file.settings.sourceCurrency ?? currency,currency,file.settings.fxRate ?? "1"), rowsRead: String(st.read), rowsLoaded: c.ok, rowsRejected: String(bad), rowsSkipped: String(st.skipped), issueCount: String(BigInt(c.bad) + BigInt(st.issueCount)), issues, dateRange: null, cleaned: cleanups.get(c.ord) ?? [] });
      }
      for (const f of files) if (!reports.some(r => r.id === load[f.ord].id)) {
        const st = stats.get(f.ord)!; rejected += BigInt(st.rejected);
        reports.push({ groups:st.rejected ? [{count:st.rejected,row:st.rejectedRows[0],column:"",message:msg("preflight.sourceRows")}] : [], id: load[f.ord].id, name: f.name, role: f.role, fx: batchFx(f.settings.sourceCurrency ?? currency,currency,f.settings.fxRate ?? "1"), rowsRead: String(st.read), rowsLoaded: "0", rowsRejected: String(st.rejected), rowsSkipped: String(st.skipped), issueCount: String(st.issueCount), issues: st.issues.slice(0, issueLimit), dateRange: null, cleaned: cleanups.get(f.ord) ?? [] });
      }
      if (roles.has("sales_history")) {
        const ranges = await salesRanges(engine, replaces);
        for (const r of ranges.batch) { const rep = reports.find(x => x.id === load[r.ord].id); if (rep) rep.dateRange = { from: r.from, to: r.to }; }
        for (let i = 0; i < ranges.batch.length; i++) {
          const a = ranges.batch[i];
          for (const b of ranges.batch.slice(i + 1)) if (a.from <= b.to && b.from <= a.to) warnings.push(msg("import.andCoverOverlappingDates", { name: files[a.ord].name, name2: files[b.ord].name, from: a.from, to: a.to, from2: b.from, to2: b.to }));
          for (const v of ranges.vault) if (a.from <= v.to && v.from <= a.to) warnings.push(msg("import.overlapsTheDatesOf", { name: files[a.ord].name, name2: v.name, from: v.from, to: v.to }));
        }
        for (const r of await unlikelyValues(engine)) {
          if (r.dates) warnings.push(msg("import.datesOutOfRange", { name: files[r.ord].name, count: r.dates, from: r.from, to: r.to }));
          if (r.missingCost) warnings.push(msg("preflight.noCost",{name:files[r.ord].name,rows:r.missingCost}));
          if (r.amounts) warnings.push(msg("import.amountsOutOfRange", { name: files[r.ord].name, count: r.amounts }));
        }
      }
      const seen = new Map<string,string>();
      for (const f of files) {
        const key = JSON.stringify([f.fingerprint,f.role,f.settings.sheet]);
        const previous = seen.get(key);
        if (previous !== undefined) warnings.push(msg("preflight.similar",{first:previous,second:f.name}));
        else seen.set(key,f.name);
      }
      const prints = files.map(f => sqlText(f.fingerprint)).join(",");
      for (const r of (await engine.conn.query(`SELECT b.fingerprint, s.name, s.imported_at FROM import_batches b JOIN source_files s ON s.id=b.source_id WHERE b.fingerprint IN (${prints})${replaces ? ` AND s.id<>${sqlText(replaces)}` : ""}`)).toArray())
        warnings.push(msg("import.looksIdenticalToA", { name: String(r.name), value: String(r.imported_at).slice(0, 10) }));
      const usage = await capUsage(engine, roles, replaces), cap = CAPS[tier];
      const licensed = fitsLicenceCapacity(tier,usage.products,usage.lines);
      const workload = licensed && salesCount ? await salesWorkload(engine, usage.products, usage.lines, rejected) : null;
      const capOk = licensed && (workload?.fits ?? true);
      this.report = { usage:{ input,batch:importLimit(tier),projected:Number(usage.lines),limit:cap.lines }, rebateTerms:roles.has("rebate_agreement"),skippedPages:load.some(e => e.blankPages.length > 0),files: reports.sort((a, b) => load.findIndex(e => e.id === a.id) - load.findIndex(e => e.id === b.id)), warnings, loaded: loaded.toString(), rejected: rejected.toString(), capOk,
        capMessage: capOk ? null : workload ? msg("import.memoryBudget", {
          lines: salesCount, products: String(usage.products), customers: workload.customers, rejects: String(rejected)
        }) : msg("import.thisImportExceedsYour", { tier: tierRef(tier), lines: cap.lines, products: cap.products, lines2: Number(usage.lines), products2: Number(usage.products) }), replaces };
      this.staged = { compact: !!workload?.compact, files, stats, entries: load, replaces, roles }; lap("report");
      return this.report;
    } catch (error) { await resetStage(engine).catch(() => undefined); throw error; }
    finally { for (const close of closeScans) await close().catch(() => undefined); }
  }
  /** Commit the planned batch. The caller made the engine writable and saves afterwards. */
  async commit(engine: Engine, acknowledge: boolean) {
    const staged = this.staged, report = this.report;
    if (!staged || !report) throw new StudioError(msg("import.reviewTheBatchAgain"));
    if (report.loaded === "0") throw new StudioError(msg("import.noValidRowsTo"));
    if (report.rejected !== "0" && !acknowledge) throw new StudioError(msg("import.confirmThatRejectedRows"));
    if(staged.roles.has("rebate_agreement")&&!acknowledge)throw new StudioError(msg("rebate.importWarning"));
    if (!report.capOk) throw new StudioError(report.capMessage!);
    // Order header files only filled in sales lines during review; they are not stored as sources.
    const kept = staged.files.filter(f => f.role !== "order_header"), headerNames = staged.files.filter(f => f.role === "order_header").map(f => f.name).join(", ");
    const now = new Date().toISOString(), sources = kept.map(() => id());
    const values = kept.map((f, i) => `(${f.ord},${sqlText(sources[i])},${sqlText(f.name)})`).join(",");
    const messages = kept.flatMap(f => CODES(f.role).map(code => `(${f.ord},${sqlText(code)},${sqlText(issueColumn(code, f))},${sqlText(issueMessage(code, f.settings, f.role))})`)).join(",");
    const compact = staged.compact;
    let release: (() => Promise<void>) | undefined;
    try {
      if (compact) release = await compactSales(engine);
      await engine.conn.query("BEGIN");
      if (staged.replaces) await engine.conn.query(removeChildrenSql(staged.replaces,await hasRebates(engine),await hasSupplier(engine),await hasCostIndex(engine),await hasInventory(engine),await hasBarcode(engine)));
      await engine.conn.query(`CREATE TEMP TABLE studio_files AS SELECT * FROM (VALUES ${values}) v(file_ord, source_id, name);
CREATE TEMP TABLE studio_messages AS SELECT * FROM (VALUES ${messages}) v(file_ord, code, column_name, message)`);
      for (const [i, f] of kept.entries()) {
        const r = report.files.find(x => x.id === staged.entries[f.ord].id)!;
        await engine.conn.query(`INSERT INTO source_files VALUES (${sqlText(sources[i])},${sqlText(f.name)},${sqlText(["ar_aging","rebate_agreement","purchases","cost_index","inventory"].includes(f.role) ? "customer_list" : f.role)},${f.bytes},${sqlText(now)});${["ar_aging","rebate_agreement","purchases","cost_index","inventory"].includes(f.role) ? `INSERT INTO source_kinds VALUES (${sqlText(sources[i])},${sqlText(f.role)});` : ""}
INSERT INTO import_batches(id,source_id,rows_loaded,rows_rejected,imported_at,content_sha256,fingerprint,rows_skipped,source_currency,workspace_currency,fx_rate,header_fx) VALUES (${sqlText(id())},${sqlText(sources[i])},${r.rowsLoaded},${r.rowsRejected},${sqlText(now)},NULL,${sqlText(f.fingerprint)},${r.rowsSkipped},${sqlText(f.settings.sourceCurrency ?? "USD")},${sqlText(await workspaceCurrency(engine))},${sqlText(f.settings.fxRate ?? "1")},${sqlText(JSON.stringify(staged.files.filter(h=>h.role === "order_header").map(h=>({sourceCurrency:h.settings.sourceCurrency,fxRate:h.settings.fxRate}))))})`);
      }
      const roles = new Set<Role>([...staged.roles].filter(r => r !== "order_header"));
      const saleRanges = roles.has("sales_history") ? await salesInsertRanges(engine) : [];
      const rejectedRoles = new Set(report.files.filter(f => roles.has(f.role) && f.rowsRejected !== "0").map(f => f.role));
      await engine.conn.query(commitSql(roles, saleRanges, rejectedRoles));
      await rebuildAccruals(engine);
      for (const [i, f] of kept.entries()) {
        const issues = staged.stats.get(f.ord)!.issues;
        for (let at = 0; at < issues.length; at += 500) await engine.conn.query(`INSERT INTO import_issues(id,source_id,row_number,column_name,message,status,code) VALUES ${issues.slice(at, at + 500).map(x => `(${sqlText(id())},${sqlText(sources[i])},${Math.max(1, x.row)},${sqlText(x.column)},${sqlText(x.message)},'open','structure')`).join(",")}`);
        // Rows rejected before mapping (wrong column count, oversized cells) can only be dismissed in Fix Later.
        const rows = staged.stats.get(f.ord)!.rejectedRows;
        for (let at = 0; at < rows.length; at += 500) await engine.conn.query(`INSERT INTO rejected_rows VALUES ${rows.slice(at, at + 500).map(r => `(${sqlText(sources[i])},${Math.max(1, r)},${sqlText(f.role)},'structure',${Array(12).fill("NULL").join(",")},'open')`).join(",")} ON CONFLICT DO NOTHING`);
        const r = report.files.find(x => x.id === staged.entries[f.ord].id)!;
        await appendAudit(engine, "import.committed", { source_id: sources[i], ...(!["rebate_agreement","purchases"].includes(f.role)?{file_name:f.name}:{}), role: f.role, rows_loaded: r.rowsLoaded, rows_rejected: r.rowsRejected, ...(staged.replaces ? { replaces: staged.replaces } : {}), ...(f.fromHeader?.length && headerNames ? { header_files: headerNames } : {}), ...(f.itemCost ? { cost_source: msg("import.itemListCurrentCost") } : {}) });
      }
      await engine.conn.query("COMMIT");
    } catch (error) {
      await engine.conn.query("ROLLBACK").catch(() => undefined);
      if (compact) this.invalidate();
      throw error;
    } finally { await release?.(); }
    let cleanup = true;
    if (staged.replaces) {
      try { await engine.conn.query(`BEGIN; ${finishRemovalSql(staged.replaces,await hasSupplier(engine))} COMMIT`); } catch { await engine.conn.query("ROLLBACK").catch(() => undefined); cleanup = false; }
    }
    await resetStage(engine).catch(() => undefined);
    const returns = kept.flatMap((file,i) => {
      const r = report.files.find(x => x.id === staged.entries[file.ord].id);
      return r?.credits && r.credits !== "0" ? [{sourceId:sources[i],name:file.name,count:r.credits}] : [];
    });
    const result = { returns, loaded: report.loaded, rejected: report.rejected, files: String(kept.length), cleanup };
    this.clear(); return result;
  }
}
/** Remove one imported file and exactly its rows (two transactions; see finishRemovalSql). */
/** 8B-1: cost index points exist from vault v18. */
async function hasBarcode(engine: Engine) { return (await engine.conn.query("SELECT count(*)::VARCHAR n FROM information_schema.columns WHERE table_name='products' AND column_name='barcode'")).toArray()[0].n === "1"; }
async function hasInventory(engine: Engine) { return (await engine.conn.query("SELECT count(*)::VARCHAR n FROM information_schema.tables WHERE table_catalog=current_database() AND table_name='inventory_levels'")).toArray()[0].n === "1"; }
async function hasCostIndex(engine: Engine) { return (await engine.conn.query("SELECT count(*)::VARCHAR n FROM information_schema.tables WHERE table_catalog=current_database() AND table_name='cost_index_points'")).toArray()[0].n === "1"; }
export async function removeSource(engine: Engine, source: string) {
  const row = (await engine.conn.query(`SELECT s.name,coalesce(k.kind,s.role) AS role FROM source_files s LEFT JOIN source_kinds k ON k.source_id=s.id WHERE s.id=${sqlText(source)}`)).toArray()[0];
  if (!row) throw new StudioError(msg("import.thatFileIsNo"));
  await engine.conn.query("BEGIN");
  try {
    await engine.conn.query(removeChildrenSql(source,await hasRebates(engine),await hasSupplier(engine),await hasCostIndex(engine),await hasInventory(engine),await hasBarcode(engine)));
    await rebuildAccruals(engine);
    await appendAudit(engine, "import.removed", { source_id: source, ...(!["rebate_agreement","purchases"].includes(String(row.role))?{file_name:String(row.name)}:{}) });
    await engine.conn.query("COMMIT");
  } catch (error) { await engine.conn.query("ROLLBACK").catch(() => undefined); throw error; }
  try { await engine.conn.query(`BEGIN; ${finishRemovalSql(source,await hasSupplier(engine))} COMMIT`); return true; }
  catch { await engine.conn.query("ROLLBACK").catch(() => undefined); return false; }
}
export async function listSources(engine: Engine): Promise<SourceView[]> {
  return (await engine.conn.query(`SELECT s.id, s.name, coalesce(k.kind, s.role) AS role, s.imported_at, coalesce(b.rows_loaded,0)::VARCHAR AS loaded, coalesce(b.rows_rejected,0)::VARCHAR AS rejected, coalesce(b.rows_skipped,0)::VARCHAR AS skipped, b.source_currency, b.workspace_currency, b.fx_rate, b.header_fx,
(SELECT count(*) FROM import_issues i WHERE i.source_id=s.id)::VARCHAR AS issues FROM source_files s LEFT JOIN source_kinds k ON k.source_id=s.id LEFT JOIN import_batches b ON b.source_id=s.id ORDER BY s.imported_at DESC, s.name`)).toArray()
    .map(r => ({ id: String(r.id), name: String(r.name), role: String(r.role), importedAt: String(r.imported_at), rowsLoaded: String(r.loaded), rowsRejected: String(r.rejected), rowsSkipped: String(r.skipped), issues: String(r.issues), sourceCurrency: String(r.source_currency ?? "USD"), workspaceCurrency: String(r.workspace_currency ?? "USD"), fxRate: String(r.fx_rate ?? "1"), headerFx: String(r.header_fx ?? "[]") }));
}
export async function loadRecipes(engine: Engine): Promise<Recipe[]> {
  const rows = (await engine.conn.query("SELECT id, name, profile, settings FROM converter_recipes ORDER BY name LIMIT 200")).toArray();
  return rows.flatMap(r => {
    try {
      const s = recipeSettings(JSON.parse(String(r.settings)));
      return s ? [{ id: String(r.id), name: String(r.name), profile: String(r.profile), settings: s }] : [];
    } catch { return []; }
  });
}
/** A stored or imported recipe's settings, cleaned: null when they cannot be used. Mappings are re-checked against the
 *  file when applied, so only well-formed sources are kept here. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function recipeSettings(s: any): Recipe["settings"] | null {
  if (!s || typeof s !== "object" || Array.isArray(s)) return null;
  const valid = DELIMITERS.includes(s.delimiter) && DATE_FORMATS.includes(s.dateFormat) && ["dot", "comma"].includes(s.decimal) && [1, 2, 3].includes(s.headerDepth) && Number.isInteger(s.headerRow) && s.headerRow >= 0 && kindOf("x." + s.kind) === s.kind && (s.role === null || ROLES.includes(s.role)) && (s.sheet === null || s.sheet === undefined || typeof s.sheet === "string") && ["utf-8", "utf-16le", "utf-16be", "windows-1252"].includes(s.encoding);
  if (!valid) return null;
  const sourceOk = (x: FieldSource) => x && typeof x === "object" && ["column", "unit", "percent", "fraction", "zero", "none", "generate", "header", "item_cost"].includes(x.kind) && (!("index" in x) || (Number.isInteger(x.index) && x.index >= 0)) && (!("lineNo" in x) || x.lineNo === null || Number.isInteger(x.lineNo));
  if (s.mapping && (typeof s.mapping !== "object" || Array.isArray(s.mapping) || !Object.values(s.mapping as Record<string, FieldSource>).every(sourceOk))) delete s.mapping;
  if (s.erp && !PROFILE_IDS.includes(s.erp)) delete s.erp;
  if (s.layout !== undefined && !["delimited", "fixed"].includes(s.layout)) return null;
  if (s.boundaries !== undefined) { try { checkBoundaries(s.boundaries); } catch { return null; } }
  return s;
}
export function recipeSql(recipe: Omit<Recipe, "id">) {
  const now = new Date().toISOString();
  return `DELETE FROM converter_recipes WHERE name=${sqlText(recipe.name)} AND profile=${sqlText(recipe.profile)};
INSERT INTO converter_recipes VALUES (${sqlText(id())},${sqlText(recipe.name)},${sqlText(recipe.profile)},${sqlText(JSON.stringify(recipe.settings))},${sqlText(now)})`;
}
