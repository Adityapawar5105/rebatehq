// Text exports (CSV/TSV/TXT): encoding detection, chunked decoding and a streaming
// RFC 4180 tokenizer. Never holds a whole large file as one string or row array.
import { DELIMITERS, StudioError, type Delimiter, type Encoding } from "./formats";
import { msg } from "../i18n/core";
import { detectBoundaries, fixedSegments, sliceFixed } from "./layout";
export const MAX_COLUMNS = 256, MAX_CELL = 4000, CHUNK_BYTES = 4 * 1024 * 1024;

export function detectEncoding(head: Uint8Array): { encoding: Encoding; bom: number } {
  if (head[0] === 0xef && head[1] === 0xbb && head[2] === 0xbf) return { encoding: "utf-8", bom: 3 };
  if (head[0] === 0xff && head[1] === 0xfe) return { encoding: "utf-16le", bom: 2 };
  if (head[0] === 0xfe && head[1] === 0xff) return { encoding: "utf-16be", bom: 2 };
  const n = Math.min(head.length, 4096);
  let even = 0, odd = 0;
  for (let i = 0; i < n; i++) if (head[i] === 0) i % 2 ? odd++ : even++;
  if (n >= 16 && odd > n / 8 && even < n / 64) return { encoding: "utf-16le", bom: 0 };
  if (n >= 16 && even > n / 8 && odd < n / 64) return { encoding: "utf-16be", bom: 0 };
  // stream:true buffers an incomplete trailing sequence instead of failing on it.
  try { new TextDecoder("utf-8", { fatal: true }).decode(head, { stream: true }); return { encoding: "utf-8", bom: 0 }; }
  catch { return { encoding: "windows-1252", bom: 0 }; }
}
/**
 * Stress test F13: a PDF, workbook, archive or image renamed to .csv used to show binary garbage as column names. Known
 * signatures are named; other files are binary when control bytes (other than tab, line breaks and form feed) make up
 * more than 1% of the first 4 KiB. UTF-16 text has a zero in every other byte, so it is checked by its encoding first.
 */
const SIGNATURES: Array<[string, number[]]> = [
  ["PDF", [0x25, 0x50, 0x44, 0x46]], ["XLSX / ZIP", [0x50, 0x4b, 0x03, 0x04]], ["XLS", [0xd0, 0xcf, 0x11, 0xe0]],
  ["Parquet", [0x50, 0x41, 0x52, 0x31]], ["PNG", [0x89, 0x50, 0x4e, 0x47]], ["JPEG", [0xff, 0xd8, 0xff]], ["GIF", [0x47, 0x49, 0x46, 0x38]],
  ["GZIP", [0x1f, 0x8b]], ["7Z", [0x37, 0x7a, 0xbc, 0xaf]], ["RAR", [0x52, 0x61, 0x72, 0x21]],
];
export function binaryFormat(head: Uint8Array, encoding: Encoding): string | null {
  for (const [name, sig] of SIGNATURES) if (head.length >= sig.length && sig.every((b, i) => head[i] === b)) return name;
  if (encoding === "utf-16le" || encoding === "utf-16be") return null;
  const n = Math.min(head.length, 4096);
  let control = 0;
  for (let i = 0; i < n; i++) { const b = head[i]; if (b < 0x20 && b !== 0x09 && b !== 0x0a && b !== 0x0d && b !== 0x0c) control++; }
  return n && control * 100 > n ? "" : null;
}
export function bomLength(head: Uint8Array, encoding: Encoding) {
  if (encoding === "utf-8") return head[0] === 0xef && head[1] === 0xbb && head[2] === 0xbf ? 3 : 0;
  if (encoding === "utf-16le") return head[0] === 0xff && head[1] === 0xfe ? 2 : 0;
  if (encoding === "utf-16be") return head[0] === 0xfe && head[1] === 0xff ? 2 : 0;
  return 0;
}
/** Decode a Blob in bounded chunks; multi-byte characters split across chunks are kept whole. */
export async function* decodeChunks(file: Blob, encoding: Encoding, signal?: AbortSignal, limit = Infinity) {
  const head = new Uint8Array(await file.slice(0, 4).arrayBuffer());
  const decoder = new TextDecoder(encoding, { fatal: encoding !== "windows-1252" });
  const end = Math.min(file.size, limit);
  try {
    for (let at = bomLength(head, encoding); at < end; at += CHUNK_BYTES) {
      signal?.throwIfAborted();
      const bytes = new Uint8Array(await file.slice(at, Math.min(end, at + CHUNK_BYTES)).arrayBuffer());
      const text = decoder.decode(bytes, { stream: at + CHUNK_BYTES < end });
      if (text) yield { text, bytes: Math.min(end, at + CHUNK_BYTES) };
    }
  } catch (error) {
    if (signal?.aborted) throw error;
    if (error instanceof TypeError) throw new StudioError(msg("issue.text.theFileIsNot", { encoding: encoding.toUpperCase() }));
    throw error;
  }
}
/**
 * cut: indexes of cells truncated at MAX_CELL; oversized is also true when the row had too many columns, and then wide
 * is true (stress test S20: such a row is rejected for its column count, not for a long cell).
 */
export type RowSink = (cells: string[], record: number, oversized: boolean, cut: number[], wide?: boolean) => void;
/**
 * Streaming CSV tokenizer. `record` is the 1-based record number; blank lines count
 * as records so numbers match an editor's line numbers when no field spans lines.
 */
export class CsvTokenizer {
  private row: string[] = []; private field = ""; private inQuotes = false; private quoteSeen = false;
  private pendingCR = false; private oversized = false; private wide = false; private cut: number[] = []; private record = 1; private started = false;
  /** Fields in the current row, including any past MAX_COLUMNS; the most in any row so far (stress test S20). */
  private fields = 0; widest = 0;
  constructor(private delimiter: Delimiter, private sink: RowSink) {}
  push(text: string) {
    const d = this.delimiter.charCodeAt(0), n = text.length;
    let i = 0;
    if (this.pendingCR) { this.pendingCR = false; if (text.charCodeAt(0) === 10) i = 1; }
    while (i < n) {
      if (this.inQuotes) {
        const q = text.indexOf('"', i);
        if (q < 0) { this.append(text.slice(i)); return; }
        this.append(text.slice(i, q));
        if (q + 1 >= n) { this.quoteSeen = true; this.inQuotes = false; return; } // decided by next chunk
        if (text.charCodeAt(q + 1) === 34) { this.append('"'); i = q + 2; continue; }
        this.inQuotes = false; i = q + 1; continue;
      }
      if (this.quoteSeen) {
        this.quoteSeen = false;
        if (text.charCodeAt(i) === 34) { this.append('"'); this.inQuotes = true; i++; continue; } // escaped quote across chunks
      }
      let j = i;
      while (j < n) { const c = text.charCodeAt(j); if (c === d || c === 10 || c === 13 || (c === 34 && !this.started && j === i)) break; j++; }
      if (j > i) { this.append(text.slice(i, j)); this.started = true; }
      if (j >= n) return;
      const c = text.charCodeAt(j);
      if (c === 34) { this.inQuotes = true; this.started = true; i = j + 1; continue; }
      if (c === d) { this.endField(); i = j + 1; continue; }
      this.endField(); this.endRow();
      if (c === 13) { if (j + 1 >= n) { this.pendingCR = true; return; } i = text.charCodeAt(j + 1) === 10 ? j + 2 : j + 1; }
      else i = j + 1;
    }
  }
  end() { this.quoteSeen = false; if (this.started || this.row.length) { this.endField(); this.endRow(); } }
  private append(s: string) {
    if (this.field.length + s.length > MAX_CELL) { this.oversized = true; if (this.cut.at(-1) !== this.row.length) this.cut.push(this.row.length); this.field += s.slice(0, Math.max(0, MAX_CELL - this.field.length)); }
    else this.field += s;
  }
  private endField() {
    this.fields++;
    if (this.row.length >= MAX_COLUMNS) { this.oversized = true; this.wide = true; } else this.row.push(this.field);
    this.field = ""; this.started = false;
  }
  private endRow() {
    const blank = this.row.length === 1 && this.row[0] === "";
    // A row with too many columns reports no cut list: it is always rejected.
    if (this.fields > this.widest) this.widest = this.fields;
    this.sink(blank ? [] : this.row, this.record, this.oversized, this.wide ? [] : this.cut, this.wide);
    this.row = []; this.oversized = false; this.wide = false; this.cut = []; this.fields = 0; this.record++;
  }
}
/** Tokenize a small decoded sample completely (bounded by `maxRows`). */
export function sampleRows(text: string, delimiter: Delimiter, maxRows = 200) {
  const rows: string[][] = [];
  const t = new CsvTokenizer(delimiter, cells => { if (rows.length < maxRows) rows.push(cells); });
  t.push(text); t.end();
  return rows;
}
/** Stress test S20: the most fields in any of the first `maxRows` records, counting those past MAX_COLUMNS. */
export function widestRow(text: string, delimiter: Delimiter, maxRows = 200) {
  let rows = 0;
  const t = new CsvTokenizer(delimiter, () => { rows++; });
  // Records are counted as they end; stop feeding once enough have been read.
  for (let i = 0; i < text.length && rows < maxRows; i += 65_536) t.push(text.slice(i, i + 65_536));
  if (rows < maxRows) t.end();
  return t.widest;
}
/** Pick the delimiter that gives the most consistent multi-column rows in the sample. */
export function detectDelimiter(text: string, preferred?: Delimiter): Delimiter {
  let best: Delimiter = preferred || ",", bestScore = 0;
  for (const d of DELIMITERS) {
    const counts = new Map<number, number>();
    for (const row of sampleRows(text, d, 100)) if (row.length > 1) counts.set(row.length, (counts.get(row.length) || 0) + 1);
    let mode = 0, freq = 0;
    for (const [cols, n] of counts) if (n > freq || (n === freq && cols > mode)) { mode = cols; freq = n; }
    const score = freq * Math.min(mode, 50) + (d === preferred ? 0.5 : 0);
    if (score > bestScore) { best = d; bestScore = score; }
  }
  return best;
}

// ---- 7F-2: fixed-width print reports ----------------------------------------------------------------------------
/** Longest line kept from a fixed-width file; anything longer is cut and the row rejected as oversized. */
export const MAX_FIXED_LINE = MAX_CELL * 16;
/** Streaming fixed-width reader: splits lines (LF, CRLF or CR) and slices each at the boundaries. */
export class FixedTokenizer {
  private pending = ""; private record = 1; private pendingCR = false; private long = false;
  constructor(private boundaries: number[], private sink: RowSink) {}
  push(text: string) {
    let i = 0;
    if (this.pendingCR) { this.pendingCR = false; if (text.charCodeAt(0) === 10) i = 1; }
    while (i < text.length) {
      let j = i; while (j < text.length) { const c = text.charCodeAt(j); if (c === 10 || c === 13) break; j++; }
      this.append(text.slice(i, j));
      if (j >= text.length) return;
      this.emit();
      if (text.charCodeAt(j) === 13) { if (j + 1 >= text.length) { this.pendingCR = true; return; } i = text.charCodeAt(j + 1) === 10 ? j + 2 : j + 1; }
      else i = j + 1;
    }
  }
  end() { if (this.pending) this.emit(); }
  private append(s: string) {
    if (this.pending.length + s.length > MAX_FIXED_LINE) { this.long = true; this.pending += s.slice(0, Math.max(0, MAX_FIXED_LINE - this.pending.length)); }
    else this.pending += s;
  }
  private emit() {
    const cells = sliceFixed(this.pending, this.boundaries), cut = cells.flatMap((v, i) => v.length > MAX_CELL ? [i] : []);
    this.sink(cut.length ? cells.map(v => v.slice(0, MAX_CELL)) : cells, this.record, this.long || cut.length > 0, this.long ? [] : cut);
    this.pending = ""; this.long = false; this.record++;
  }
}
/** Fixed-width rows of a small decoded sample. */
export function sampleFixed(text: string, boundaries: number[], maxRows = 200) {
  const rows: string[][] = [];
  const t = new FixedTokenizer(boundaries, cells => { if (rows.length < maxRows) rows.push(cells); });
  t.push(text); t.end();
  return rows;
}
/**
 * Fixed-width or delimited? A file is fixed-width when no delimiter splits most lines into three or more columns,
 * while aligned blank gaps do (and give more columns than the delimiter). `.prn` prefers fixed-width.
 */
export function detectLayout(text: string, delimiter: Delimiter, preferFixed = false): { layout: "delimited" | "fixed"; boundaries: number[] } {
  const lines = text.split(/\r\n|\n|\r/).slice(0, 200).filter((l, i, all) => i < all.length - 1 || l.length);
  const used = lines.filter(l => l.trim());
  if (used.length < 2) return { layout: "delimited", boundaries: [] };
  const counts = new Map<number, number>();
  for (const row of sampleRows(text, delimiter, 200)) if (row.length) counts.set(row.length, (counts.get(row.length) || 0) + 1);
  let mode = 1, freq = 0; for (const [n, f] of counts) if (f > freq) { mode = n; freq = f; }
  if (mode >= 3 && freq >= used.length * 0.6 && !preferFixed) return { layout: "delimited", boundaries: [] };
  const boundaries = detectBoundaries(used.map((l, i) => ({ row: i + 1, segments: fixedSegments(l) })), 1);
  const multi = used.filter(l => sliceFixed(l, boundaries).filter(Boolean).length >= 2).length;
  if (boundaries.length >= 2 && boundaries.length + 1 > mode && multi >= used.length * 0.6) return { layout: "fixed", boundaries };
  if (preferFixed && boundaries.length >= 1) return { layout: "fixed", boundaries };
  return { layout: "delimited", boundaries: [] };
}
