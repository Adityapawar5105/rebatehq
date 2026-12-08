// Pilot format only. Statement files and match decisions stay in the vault worker.
import Papa from "papaparse";
import * as XLSX from "xlsx";
import type { Engine } from "../vault/engine";
import { rows } from "../pricing/rules";
import { minorUnits, sqlText as Q, validDate } from "../spike/exact";
import { centsText } from "../margin/decimal";
import { checkZip } from "../studio/sheets";
import { workspaceCurrency } from "../vault/currency";
import { digest } from "../vault/crypto";
import { VaultError } from "../vault/protocol";
import { msg, type MessageKey } from "../i18n/core";
import { paymentSql } from "./finance";
import { OPEN_SQL, SETTLED_SQL } from "./settlement";

export const HEADERS = ["supplier", "credit_reference", "credit_date", "amount", "currency", "claim_reference"] as const;
const MAX_ROWS = 200;
const MAX_BYTES = 256 * 1024;
const MAX_CLAIMS = 1000;
const norm = (text: string) => text.trim().toLowerCase();
const headerKey = (text: string) => text.toLowerCase().replace(/[^a-z0-9]/g, "");
// Common spellings of each template column, compared with spaces, case and punctuation ignored. This is a fixed list, not a guess:
// a header that is not here is refused by name, and the column rules below still apply to whatever the file holds.
const ALIASES: Record<(typeof HEADERS)[number], string[]> = {
  supplier: ["supplier", "suppliername", "vendor", "vendorname"],
  credit_reference: ["creditreference", "creditref", "creditmemo", "creditmemono", "creditmemonumber", "creditnote", "creditnoteno", "creditnotenumber", "creditnumber", "creditid", "memonumber", "memoref"],
  credit_date: ["creditdate", "date", "memodate", "creditmemodate", "creditnotedate", "receiveddate", "received"],
  amount: ["amount", "creditamount", "creditmemoamount", "creditnoteamount", "memoamount", "total"],
  currency: ["currency", "currencycode", "curr", "ccy"],
  claim_reference: ["claimreference", "claimref", "claim", "claimno", "claimnumber", "claimid"],
};
const shown = (text: string) => text.replace(/[\x00-\x1f\x7f]/g, " ").trim().slice(0, 40);

export type StatementColumn = { field: (typeof HEADERS)[number]; header: string; renamed: boolean };
// The columns may come in any order and with these alternative headings; every column must be present once.
export function readHeader(values: string[]): { order: number[]; columns: StatementColumn[] } {
  if (values.length !== HEADERS.length) return fail("creditReview.headerCount", { found: values.length, columns: HEADERS.join(", ") });
  const order: number[] = [], columns: StatementColumn[] = [], seen = new Map<string, number>();
  values.forEach((value, i) => {
    const key = headerKey(value);
    const field = HEADERS.find(h => ALIASES[h].includes(key));
    if (!field) fail("creditReview.headerUnknown", { column: i + 1, header: shown(value), columns: HEADERS.join(", ") });
    const known = field as (typeof HEADERS)[number];
    if (seen.has(known)) fail("creditReview.headerDuplicate", { first: seen.get(known)! + 1, second: i + 1, field: known });
    seen.set(known, i);
    columns.push({ field: known, header: shown(value), renamed: norm(value) !== known });
  });
  // order[n] = where in the file column n of the template sits.
  for (const h of HEADERS) order.push(seen.get(h)!);
  return { order, columns };
}
const clean = (text: string, max: number) => text.length > 0 && text.length <= max && !/[\x00-\x1f\x7f]/.test(text);
const fail = (key: MessageKey, params: Record<string, string | number> = {}): never => { throw new VaultError("SUPPLIER", msg(key, params)); };
const dateOkay = (s: string) => { try { return validDate(s); } catch { return false; } };

type Source = { row: number; supplier: string; credit: string; date: string; amount: string; currency: string; claimRef: string; invalid: boolean };
type Candidate = { id: string; reference: string; first: string; last: string; due: string; open: string };
type MatchStatus = "invalid" | "currency" | "duplicate" | "recorded" | "unmatched" | "ambiguous" | "over" | "partial" | "exact" | "possible";
type Match = Source & { status: MatchStatus; cents: string | null; candidate?: Candidate; alternatives?: number; token?: string };

type Raw = { index: number; values: string[]; invalid: boolean };

async function spreadsheet(bytes: Uint8Array): Promise<{ header: string[]; data: Raw[] }> {
  if ((await checkZip(bytes, "xlsx", 2 * 1024 * 1024)).length) fail("creditReview.fileError");
  const wb = XLSX.read(bytes, { type: "array", cellFormula: true, cellNF: true, cellStyles: true, cellHTML: false, cellDates: false, sheetRows: MAX_ROWS + 2 });
  if (wb.SheetNames.length !== 1 || wb.Workbook?.Sheets?.[0]?.Hidden) fail("creditReview.fileError");
  const sheet = wb.Sheets[wb.SheetNames[0]];
  if (!sheet?.["!ref"] || sheet["!merges"]?.length || sheet["!rows"]?.some(row => row?.hidden) || sheet["!cols"]?.some(col => col?.hidden)) fail("creditReview.fileError");
  const range = XLSX.utils.decode_range(sheet["!fullref"] || sheet["!ref"]);
  if (range.s.r !== 0 || range.s.c !== 0) fail("creditReview.fileError");
  // Say how many columns there are before anything else, so a seventh column is named rather than refused as a bad file.
  if (range.e.c !== HEADERS.length - 1) fail("creditReview.headerCount", { found: range.e.c + 1, columns: HEADERS.join(", ") });
  if (range.e.r > MAX_ROWS) fail("creditReview.rowLimit", { limit: MAX_ROWS });
  const headerCells = Array.from({ length: HEADERS.length }, (_, c) => sheet[XLSX.utils.encode_cell({ r: 0, c })]);
  if (headerCells.some(cell => !cell || cell.f || cell.F || cell.t !== "s")) fail("creditReview.fileError");
  const header = headerCells.map(cell => String(cell!.v ?? ""));
  // Cells are read in file order; the caller puts them in template order once the headings have been matched.
  const { order } = readHeader(header);
  const data = Array.from({ length: range.e.r }, (_, n) => {
    const r = n + 1;
    let invalid = false;
    const values = HEADERS.map((_, col) => {
      const cell = sheet[XLSX.utils.encode_cell({ r, c: order[col] })];
      if (!cell) return "";
      if (cell.f || cell.F || !["n", "s", "z"].includes(cell.t)) { invalid = true; return ""; }
      if (cell.t === "n" && cell.z && XLSX.SSF.is_date(cell.z)) {
        if (col !== 2 || Number(cell.v) % 1 !== 0) { invalid = true; return ""; }
        const date = XLSX.SSF.parse_date_code(Number(cell.v), { date1904: Boolean(wb.Workbook?.WBProps?.date1904) });
        if (!date) { invalid = true; return ""; }
        return [date.y, date.m, date.d].map((v, i) => String(v).padStart(i === 0 ? 4 : 2, "0")).join("-");
      }
      // Text fields must remain text, so an Excel-converted ID with lost leading zeroes never matches.
      if (cell.t === "n" && col !== 3) { invalid = true; return ""; }
      return String(cell.v ?? "");
    });
    return { index: r + 1, values, invalid };
  });
  return { header, data };
}

// Returns the rows and how each column of the file was read, so the screen can show it before anything is saved.
export async function readStatementFile(file: File): Promise<{ rows: Source[]; columns: StatementColumn[] }> {
  if (!(file instanceof File) || file.size < 1 || file.size > MAX_BYTES) return fail("creditReview.fileError");
  let header: string[], data: Raw[];
  try {
    if (/\.xlsx$/i.test(file.name)) ({ header, data } = await spreadsheet(new Uint8Array(await file.arrayBuffer())));
    else if (/\.csv$/i.test(file.name)) {
      const input = new TextDecoder("utf-8", { fatal: true }).decode(await file.arrayBuffer());
      const parsed = Papa.parse<string[]>(input, { delimiter: ",", dynamicTyping: false });
      if (parsed.errors.length) return fail("creditReview.fileError");
      // Use logical record numbers; reject embedded newlines so they also remain source line numbers.
      if (parsed.data.some(r => r.some(cell => /[\r\n]/.test(cell)))) return fail("creditReview.fileError");
      header = parsed.data[0] ?? [];
      if (!header.some(cell => cell.trim())) return fail("creditReview.noRows");
      const { order } = readHeader(header);
      // A row with the wrong number of cells is flagged, never padded; a wholly blank line is not a row.
      data = parsed.data.slice(1).map((values, i) => ({
        index: i + 2, invalid: values.length !== HEADERS.length && values.some(v => v.trim()), values: order.map(c => values[c] ?? ""),
      }));
      if (data.length > MAX_ROWS + 1) return fail("creditReview.rowLimit", { limit: MAX_ROWS });
    } else return fail("creditReview.fileError");
  } catch (err) {
    if (err instanceof VaultError) throw err;
    return fail("creditReview.fileError");
  }
  const { columns } = readHeader(header);
  while (data.length && !data.at(-1)!.invalid && data.at(-1)!.values.every(v => !v.trim())) data.pop();
  if (!data.length) return fail("creditReview.noRows");
  if (data.length > MAX_ROWS) return fail("creditReview.rowLimit", { limit: MAX_ROWS });
  const result = data.filter(r => r.invalid || r.values.some(v => v.trim())).map(({ values, index, invalid }) => {
    const [supplier, credit, date, amount, currency, claimRef] = HEADERS.map((_, i) => (values[i] ?? "").trim());
    return { row: index, supplier: supplier.slice(0, 64), credit: credit.slice(0, 100), date: date.slice(0, 10), amount: amount.slice(0, 16), currency: currency.slice(0, 3).toUpperCase(), claimRef: claimRef.slice(0, 100), invalid: invalid || !clean(supplier, 64) || !clean(credit, 100) || !clean(date, 10) || !/^(?:0|[1-9]\d{0,11})(?:\.\d{1,2})?$/.test(amount) || !/^[A-Z]{3}$/i.test(currency) || (!!claimRef && !clean(claimRef, 100)) };
  });
  const names = new Map(result.filter(r => r.supplier).map(r => [norm(r.supplier), r.supplier]));
  if (!result.length) return fail("creditReview.noRows");
  if (names.size > 1) { const [first, second] = [...names.values()]; return fail("creditReview.oneSupplier", { first: shown(first), second: shown(second) }); }
  return { rows: result, columns };
}

export async function readStatement(file: File): Promise<Source[]> { return (await readStatementFile(file)).rows; }

async function openClaims(e: Engine, supplier: string): Promise<Candidate[]> {
  // Compare a full supplier name; intentionally no fuzzy name matching.
  // The one balance formula (./settlement): payments and explicit adjustments both reduce what is open.
  const out = await rows(e, "SELECT c.id,c.reference,c.period_start::VARCHAR AS lo,c.period_end::VARCHAR AS hi,c.due_date::VARCHAR AS due," +
    OPEN_SQL + "::VARCHAR AS open FROM supplier_claims c LEFT JOIN (" + SETTLED_SQL + ") s ON s.claim_id=c.id " +
    "WHERE lower(trim(c.supplier))=" + Q(supplier) + " AND c.status IN ('submitted','approved') AND c.amount_claimed IS NOT NULL AND " + OPEN_SQL + ">0 " +
    "ORDER BY c.due_date,c.reference LIMIT " + (MAX_CLAIMS + 1));
  if (out.length > MAX_CLAIMS) return fail("creditReview.tooManyClaims");
  return out.map(c => ({ id: String(c.id), reference: String(c.reference), first: String(c.lo), last: String(c.hi), due: String(c.due), open: String(c.open) }));
}

export async function statementReview(e: Engine, file: File, today: string) {
  const { rows: source, columns } = await readStatementFile(file), currency = await workspaceCurrency(e), supplier = norm(source.find(r => r.supplier)?.supplier ?? "");
  const candidates = await openClaims(e, supplier);
  const allRefs = new Set(source.map(r => norm(r.credit)).filter(Boolean));
  const prior = new Set((await rows(e, "SELECT DISTINCT lower(trim(p.reference)) AS ref FROM claim_payments p JOIN supplier_claims c ON c.id=p.claim_id WHERE p.voided_at IS NULL AND p.kind='payment' AND " +
    "lower(trim(c.supplier))=" + Q(supplier) + (allRefs.size ? " AND lower(trim(p.reference)) IN (" + [...allRefs].map(Q).join(",") + ")" : " AND false"))).map(r => String(r.ref)));
  const counts = new Map<string, number>();
  for (const r of source) { const key = norm(r.credit); counts.set(key, (counts.get(key) ?? 0) + 1); }
  const reviewed = await Promise.all(source.map(async (r): Promise<Match> => {
    const result = (status: MatchStatus, cents: string | null = null, extra: Partial<Match> = {}): Match => ({ ...r, status, cents, ...extra });
    if (r.invalid || !dateOkay(r.date) || r.date > today) return result("invalid");
    const amount = minorUnits(r.amount), cents = String(amount);
    if (amount <= BigInt(0)) return result("invalid");
    if (r.currency !== currency) return result("currency", cents);
    if ((counts.get(norm(r.credit)) ?? 0) > 1) return result("duplicate", cents);
    if (prior.has(norm(r.credit))) return result("recorded", cents);
    const explicit = r.claimRef !== "";
    const options = explicit
      ? candidates.filter(c => norm(c.reference) === norm(r.claimRef))
      : candidates.filter(c => c.open === cents && r.date >= c.first && Math.abs(Date.parse(r.date) - Date.parse(c.due)) <= 30 * 86400000);
    if (!options.length) return result("unmatched", cents);
    if (options.length > 1) return result("ambiguous", cents, { alternatives: options.length });
    const candidate = options[0];
    if (r.date < candidate.first) return result("unmatched", cents);
    if (amount > BigInt(candidate.open)) return result("over", cents, { candidate });
    const status = !explicit ? "possible" : cents === candidate.open ? "exact" : "partial";
    const token = await digest(JSON.stringify([r, cents, candidate, status]));
    return result(status, cents, { candidate, token });
  }));
  return { currency, rows: reviewed, columns };
}

export async function statementPayment(e: Engine, file: File, rowNumber: number, token: string, actor: string, at: string, today: string) {
  // Recompute in the same serial worker queue used by manual payments. Reject a stale claim or already-recorded credit.
  const review = await statementReview(e, file, today);
  const row = review.rows.find(r => r.row === rowNumber);
  if (!row?.candidate || !row.token || row.token !== token || row.cents === null) return fail("creditReview.changed");
  const payment = await paymentSql(e, {
    claim: row.candidate.id, received: row.date, reference: row.credit,
    amount: centsText(BigInt(row.cents)), method: "credit_memo",
  }, actor, at, today);
  return { ...payment, claim: row.candidate.id, sourceRow: row.row, statementHash: await digest(new Uint8Array(await file.arrayBuffer())) };
}
