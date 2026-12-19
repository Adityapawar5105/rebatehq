// Row pipeline shared by every format: preamble -> header block -> data rows.
// Blank, total and footer rows are skipped; malformed rows are rejected with a
// location. Writers emit clean UTF-8 CSV as Blob parts, never one giant string.
import { csvSafeCell } from "../csv";
import { FOOTER, TOTAL, classifyRow, headerNames, type Settings, type StudioIssue } from "./formats";
import { CsvTokenizer, FixedTokenizer, MAX_COLUMNS, decodeChunks } from "./text";
import type { Grid } from "./sheets";
import { msg } from "../i18n/core";
export const MAX_STORED_ISSUES = 10_000;
export type Stats = { read: number; skipped: number; rejected: number; issues: StudioIssue[]; issueCount: number; rejectedRows: number[] };
export const emptyStats = (): Stats => ({ read: 0, skipped: 0, rejected: 0, issues: [], issueCount: 0, rejectedRows: [] });
export function addIssue(stats: Stats, issue: StudioIssue) { stats.issueCount++; if (stats.issues.length < MAX_STORED_ISSUES) stats.issues.push(issue); }
type DataSink = (cells: string[], row: number) => void;
/** A row compared as text: trimmed cells, trailing blanks ignored. */
const rowKey = (cells: string[]) => { const v = cells.map(c => c.trim()); while (v.length && !v.at(-1)) v.pop(); return v.join(""); };
const UNNAMED = /^Column [A-Z]+$/;
/**
 * Leading unnamed columns that hold report section headings (QuickBooks "Sales by Item
 * Detail" puts the item, its group and type in rows of their own above the lines). A row
 * that fills exactly one such column and nothing else is a heading: its value is copied
 * into that column of the rows below until the next heading at that level or above.
 */
export function headingColumns(headers: string[]) {
  let lead = 0; while (lead < headers.length && UNNAMED.test(headers[lead])) lead++;
  return lead < headers.length ? lead : 0;
}
/** A heading row's level (column index), or null when the row is not a heading. */
export function headingLevel(cells: string[], lead: number) {
  if (!lead || cells.slice(lead).some(v => v.trim() !== "")) return null;
  const filled = cells.slice(0, lead).flatMap((v, i) => v.trim() ? [i] : []);
  if (filled.length !== 1) return null;
  const v = cells[filled[0]].trim();
  return TOTAL.test(v) || FOOTER.test(v) ? null : filled[0];
}
/** Feed raw records in order; emits headers once, then aligned data rows. */
export class Normalizer {
  headers: string[] | null = null;
  /** Section-heading rows copied down (counted in stats.skipped too). */
  headings = 0;
  /** 7F-2: header rows repeated further down (print reports and PDFs repeat them on every page), skipped. */
  repeatedHeaders = 0;
  private headerKeys = new Set<string>();
  private block: string[][] = [];
  private lead = 0;
  private carry: string[] = [];
  /** Rows whose only problem is a long cell in an unused column (an embedded image, a long note). */
  longCellsIgnored = 0;
  /**
   * allowLong: whether a row may load although these cells were cut at 4,000 characters.
   * The import passes "none of them is mapped"; the clean-CSV download never allows it.
   */
  constructor(private settings: Pick<Settings, "headerRow" | "headerDepth">, private onData: DataSink, public stats: Stats = emptyStats(), private letter: (index: number) => string = String, private allowLong: (cut: number[]) => boolean = () => false, private countDetail?: () => void) {}
  accept(cells: string[], row: number, index: number, oversized = false, cut: number[] = [], wide = false) {
    const { headerRow, headerDepth } = this.settings;
    if (!this.headers) {
      if (headerRow < 0) this.headers = headerNames([cells], headerRow, 1); // no header row: this row is data
      else {
        if (index < headerRow - headerDepth + 1) return; // preamble above the header block
        this.block.push(cells);
        if (index === headerRow) { this.headers = headerNames(this.block, this.block.length - 1, this.block.length); for (const r of this.block) { const k = rowKey(r); if (k) this.headerKeys.add(k); } this.block = []; this.lead = headingColumns(this.headers); }
        return;
      }
    }
    // Blank and footer rows are classified first so carried headings never fill them in.
    const early = classifyRow(cells, this.headers.length);
    if (early === "blank" || early === "footer") { this.stats.skipped++; return; }
    if (this.headerKeys.size && this.headerKeys.has(rowKey(cells))) { this.repeatedHeaders++; this.stats.skipped++; return; }
    if (this.lead) {
      const level = headingLevel(cells, this.lead);
      if (level !== null) { this.carry[level] = cells[level].trim(); this.carry.length = level + 1; this.headings++; this.stats.skipped++; return; }
      if (cells.slice(0, this.lead).some(v => TOTAL.test(v.trim()))) { this.stats.skipped++; return; }
      if (this.carry.length) { cells = [...cells]; for (let i = 0; i < this.lead; i++) if (!cells[i]?.trim() && this.carry[i]) cells[i] = this.carry[i]; }
    }
    const width = this.headers.length, verdict = classifyRow(cells, width);
    if (verdict !== "data") { this.stats.skipped++; return; }
    this.countDetail?.();
    this.stats.read++;
    if (oversized && cut.length && this.allowLong(cut)) { this.longCellsIgnored++; oversized = false; }
    if (wide) { this.reject(row); addIssue(this.stats, { row, column: "", message: msg("issue.row.tooManyColumns", { max: MAX_COLUMNS }) }); return; }
    if (oversized) { this.reject(row); addIssue(this.stats, { row, column: "", message: msg("issue.row.aCellIsLonger") }); return; }
    if (cells.length > width && cells.slice(width).some(v => v !== "")) { this.reject(row); addIssue(this.stats, { row, column: this.letter(width), message: msg("issue.row.theRowHasMore") }); return; }
    const out = cells.length === width ? cells : cells.length > width ? cells.slice(0, width) : [...cells, ...new Array(width - cells.length).fill("")];
    this.onData(out.map(v => v.trim()), row);
  }
  private reject(row: number) { this.stats.rejected++; if (this.stats.rejectedRows.length < MAX_STORED_ISSUES) this.stats.rejectedRows.push(row); }
  /** QA retest F8 (16 Dec 2026): a data row the caller refuses after reading it (a row in another currency). It counts as
   *  rejected, with its issue, and goes to Fix Later like a row with too many values; the other rows still load. */
  rejectRow(row: number, issue: StudioIssue) { this.reject(row); addIssue(this.stats, issue); }
}
/** Filter the canonical stream in bounded chunks before sending Fix Later
 * rows back to DuckDB. Embedded newlines must not shift source-row IDs. */
export async function rejectedCsv(file: Blob, ids: Set<number>, signal?: AbortSignal) {
  const out = new CsvWriter("internal");
  const parser = new CsvTokenizer(",", (cells, record, oversized) => {
    if (record === 1) { out.header(cells.slice(1)); return; }
    const id = Number(cells[0]);
    if (!ids.delete(id)) return;
    if (oversized) throw new Error(msg("import.reviewTheBatchAgain"));
    out.row(cells.slice(1), id);
  });
  for await (const { text } of decodeChunks(file, "utf-8", signal)) parser.push(text);
  parser.end();
  if (ids.size) throw new Error(msg("import.reviewTheBatchAgain"));
  return out.blob();
}

export async function streamText(file: Blob, settings: Settings, normalizer: Normalizer, signal?: AbortSignal, progress?: (bytes: number) => void) {
  let index = 0;
  const sink = (cells: string[], record: number, oversized: boolean, cut: number[], wide?: boolean) => { normalizer.accept(cells, record, index++, oversized, cut, wide); };
  const tokenizer = settings.layout === "fixed" ? new FixedTokenizer(settings.boundaries ?? [], sink) : new CsvTokenizer(settings.delimiter, sink);
  for await (const { text, bytes } of decodeChunks(file, settings.encoding, signal)) { tokenizer.push(text); progress?.(bytes); }
  tokenizer.end();
}
export function streamGrid(grid: Grid, normalizer: Normalizer, signal?: AbortSignal) {
  for (let i = 0; i < grid.rows.length; i++) { if (i % 10000 === 0) signal?.throwIfAborted(); normalizer.accept(grid.rows[i], grid.rowNumbers[i], i); }
}
const quote = (v: string) => `"${v.replaceAll('"', '""')}"`;
/**
 * internal: `__md_row` + c0..cN, values verbatim (read by DuckDB as VARCHAR).
 * download: real header names, formula-neutralised cells, CRLF, no row column.
 */
export class CsvWriter {
  private parts: Blob[] = []; private buffer: string[] = []; private size = 0; rows = 0;
  constructor(private mode: "internal" | "download") {}
  header(names: string[]) { this.push(this.mode === "internal" ? ["__md_row", ...names.map((_, i) => `c${i}`)].map(quote).join(",") : names.map(v => quote(csvSafeCell(v))).join(",")); }
  row(cells: string[], row: number) {
    this.rows++;
    if (this.mode !== "internal") return this.push(cells.map(v => quote(csvSafeCell(v))).join(","));
    // Build the same quoted record without allocating one string per cell.
    const body = cells.some(v => v.includes('"')) ? cells.map(quote).join(",") : '"' + cells.join('","') + '"';
    this.push(`"${row}",${body}`);
  }
  private push(line: string) {
    this.buffer.push(line); this.size += line.length;
    if (this.size > 1 << 20) this.flush();
  }
  private flush() { if (this.buffer.length) { this.parts.push(new Blob([this.buffer.join(this.mode === "internal" ? "\n" : "\r\n") + (this.mode === "internal" ? "\n" : "\r\n")])); this.buffer = []; this.size = 0; } }
  blob() { this.flush(); return new Blob(this.parts, { type: "text/csv;charset=utf-8" }); }
}
