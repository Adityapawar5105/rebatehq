// Pilot plan item 3 (12 Dec 2026): one Excel workbook a controller can check by hand. For every supplier claim that went
// to the supplier it shows what was expected, what was received, what was written off and what is still owed, and behind
// each difference the source it came from: the remittance or credit memo reference, the write-off reason, and the
// purchase lines (file and row) the claim was built from. Totals are formulas, so the controller sees them add up.
// Local only and read-only. Money is integer minor units until the sheet is written.
import * as XLSX from "xlsx";
import type { Engine } from "../vault/engine";
import { sqlText as Q } from "../spike/exact";
import { rows } from "../pricing/rules";
import { csvSafeCell } from "../csv";
import { workspaceCurrency } from "../vault/currency";
import { digest } from "../vault/crypto";
import { translate, type Locale, type MessageKey, type Params } from "../i18n/core";
import { decimalCell, reportCell } from "./workbook";
import { centsText } from "../margin/decimal";
import { eligibleWhere, get, MAX_CLAIM_EXPORT_ROWS, type ClaimSnapshot } from "./supplier";
import { OPEN_SQL, SETTLED_SQL, settlementLabel } from "./settlement";

export type ControllerClaim = {
  id: string; basis: string; tiers: string; reference: string; supplier: string; program: string; periodStart: string; periodEnd: string; status: string; due: string;
  expected: string; received: string; writtenOff: string; owed: string; daysPastDue: number | null;
  evidenceLines: string; evidenceSpend: string; evidenceHash: string; evidenceMatches: boolean | null;
};
export type ControllerEntry = {
  claimId: string; claim: string; kind: "received" | "written_off" | "still_owed"; date: string; amount: string; source: string;
  method: string; note: string; recordedBy: string; recordedAt: string; voided: boolean; voidReason: string;
};
export type ControllerEvidence = {
  claimId: string; claim: string; sourceFile: string; sourceRow: string; lineId: string; receiptRef: string; productId: string;
  receiptDate: string; quantity: string; amount: string; entryKind: string;
};
export type ControllerData = { drafts?: string; prepared?: string; currency: string; exportedAt: string; claims: ControllerClaim[]; entries: ControllerEntry[]; evidence: ControllerEvidence[]; evidenceCapped: boolean };

/** Evidence rows across all claims; past this the evidence sheet says it was cut and the claim's own export has them. */
export const MAX_CONTROLLER_EVIDENCE = MAX_CLAIM_EXPORT_ROWS;
const days = (from: string, to: string) => Math.round((Date.parse(to + "T00:00:00Z") - Date.parse(from + "T00:00:00Z")) / 86_400_000);
const s = (v: unknown) => v === null || v === undefined ? "" : String(v);

export async function controllerRows(e: Engine, today: string, at: string): Promise<ControllerData> {
  const currency = await workspaceCurrency(e);
  const exclusions = (await rows(e, `SELECT count(*) FILTER (WHERE status='draft') AS drafts,
    count(*) FILTER (WHERE status='prepared') AS prepared FROM supplier_claims`))[0];
  const list = await rows(e, `SELECT c.id,c.reference,c.supplier,c.program,c.period_start::VARCHAR lo,c.period_end::VARCHAR hi,c.status,c.due_date::VARCHAR due,
 coalesce(c.amount_claimed,0)::VARCHAR claimed,coalesce(s.received,0)::VARCHAR received,coalesce(s.adjusted,0)::VARCHAR adjusted,${OPEN_SQL}::VARCHAR open,c.snapshot_json
 FROM supplier_claims c LEFT JOIN (${SETTLED_SQL}) s ON s.claim_id=c.id WHERE c.status IN ('submitted','approved','paid') ORDER BY c.supplier,c.period_end,c.reference`);
  const claims: ControllerClaim[] = [], entries: ControllerEntry[] = [], evidence: ControllerEvidence[] = [];
  let capped = false;
  for (const r of list) {
    const reference = s(r.reference), open = BigInt(s(r.open));
    const snap: ClaimSnapshot | null = r.snapshot_json ? JSON.parse(s(r.snapshot_json)) : null;
    // The same lines, in the same order, that froze the claim's amount; the hash says whether they are unchanged since.
    const claim = await get(e, s(r.id));
    const lines = await rows(e, `SELECT p.source_id,p.line_id::VARCHAR line_id,p.receipt_ref,p.product_id,p.receipt_date::VARCHAR receipt_date,p.quantity::VARCHAR quantity,p.amount_cents::VARCHAR amount_cents,p.entry_kind,p.uom,f.name AS source_file,p.source_row::VARCHAR source_row FROM purchases p JOIN source_files f ON f.id=p.source_id WHERE ${eligibleWhere(claim)} ORDER BY p.source_id,p.line_id LIMIT ${MAX_CLAIM_EXPORT_ROWS + 1}`);
    const matches = snap ? lines.length <= MAX_CLAIM_EXPORT_ROWS && await digest(JSON.stringify(lines)) === snap.evidenceHash : null;
    claims.push({
      id: s(r.id), basis: claim.type === "rebate" ? claim.mode : "manual_authorized",
      tiers: claim.tiers.map(t => `[${centsText(BigInt(t.from))},${t.to === null ? "..." : centsText(BigInt(t.to))}) ${t.rate}%`).join(" | "),
      reference, supplier: s(r.supplier), program: s(r.program), periodStart: s(r.lo), periodEnd: s(r.hi), status: settlementLabel(s(r.status),open,BigInt(s(r.adjusted)),BigInt(s(r.received))), due: s(r.due),
      expected: s(r.claimed), received: s(r.received), writtenOff: s(r.adjusted), owed: String(open), daysPastDue: open > BigInt(0) && today > s(r.due) ? days(s(r.due), today) : null,
      evidenceLines: snap?.count ?? "", evidenceSpend: snap?.spend ?? "", evidenceHash: snap?.evidenceHash ?? "", evidenceMatches: matches,
    });
    for (const p of await rows(e, `SELECT p.kind,p.received_on::VARCHAR received,p.amount_cents::VARCHAR amount,p.reference,p.method,p.reason,p.note,coalesce(a.display_name,p.recorded_by) recorded_by,p.recorded_at,p.voided_at,p.void_reason
 FROM claim_payments p LEFT JOIN role_assignments a ON a.user_id=p.recorded_by WHERE p.claim_id=${Q(s(r.id))} ORDER BY p.received_on,p.recorded_at,p.id`)) {
      const adjustment = p.kind === "adjustment";
      entries.push({
        claimId: s(r.id), claim: reference, kind: adjustment ? "written_off" : "received", date: s(p.received), amount: s(p.amount),
        // A payment's source is its remittance or credit memo number; a write-off's is its reason code.
        source: adjustment ? s(p.reason) : s(p.reference), method: adjustment ? "" : s(p.method), note: s(p.note),
        recordedBy: s(p.recorded_by), recordedAt: s(p.recorded_at), voided: p.voided_at !== null, voidReason: s(p.void_reason),
      });
    }
    if (open > BigInt(0)) entries.push({ claimId: s(r.id), claim: reference, kind: "still_owed", date: s(r.due), amount: String(open), source: "", method: "", note: "", recordedBy: "", recordedAt: "", voided: false, voidReason: "" });
    for (const l of lines) {
      if (evidence.length >= MAX_CONTROLLER_EVIDENCE) { capped = true; break; }
      evidence.push({ claimId: s(r.id), claim: reference, sourceFile: s(l.source_file), sourceRow: s(l.source_row), lineId: s(l.line_id), receiptRef: s(l.receipt_ref), productId: s(l.product_id), receiptDate: s(l.receipt_date), quantity: s(l.quantity), amount: s(l.amount_cents), entryKind: s(l.entry_kind) });
    }
  }
  return { currency, drafts: String(exclusions.drafts), prepared: String(exclusions.prepared), exportedAt: at, claims, entries, evidence, evidenceCapped: capped };
}

const COL = (n: number) => XLSX.utils.encode_col(n);
const money = (cents: string): XLSX.CellObject => decimalCell(centsText(BigInt(cents)), "#,##0.00");
const txt = (v: string): XLSX.CellObject => ({ t: "s", v: csvSafeCell(v) });
const num = (v: number): XLSX.CellObject => ({ t: "n", v });
function sheet(head: string[], body: XLSX.CellObject[][], widths: number[]) {
  const ws = XLSX.utils.aoa_to_sheet([head.map(txt), ...body]);
  ws["!cols"] = widths.map(wch => ({ wch }));
  ws["!autofilter"] = { ref: `A1:${COL(head.length - 1)}${Math.max(1, body.length + 1)}` };
  return ws;
}

/** Column headings, in the workbook's order. Kept stable: a controller's checks may point at them. */
export const CONTROLLER_CLAIM_HEADERS = ["claim_reference", "supplier", "program", "period_start", "period_end", "status", "due_date", "currency", "expected", "received", "written_off", "still_owed", "check_zero", "days_past_due", "evidence_lines", "evidence_spend", "evidence_unchanged", "claim_id", "calculation_basis", "tiers", "evidence_sha256"];
export const CONTROLLER_ENTRY_HEADERS = ["claim_reference", "difference", "date", "amount", "source_reference", "method", "note", "recorded_by", "recorded_at", "voided", "void_reason", "claim_id"];
export const CONTROLLER_EVIDENCE_HEADERS = ["claim_reference", "source_file", "source_row", "line_id", "receipt_ref", "product_id", "receipt_date", "quantity", "amount", "entry_kind", "claim_id"];

export function controllerFile(data: ControllerData, today: string, locale: Locale = "en") {
  const msg = (key: MessageKey, params?: Params) => translate(locale, key, params);
  const n = data.claims.length, last = n + 1;
  const claimRows: XLSX.CellObject[][] = data.claims.map((c, i) => {
    const row = i + 2;
    return [txt(c.reference), txt(c.supplier), txt(c.program), reportCell("period_start", c.periodStart), reportCell("period_end", c.periodEnd), txt(c.status), reportCell("due_date", c.due), txt(data.currency),
      money(c.expected), money(c.received), money(c.writtenOff), money(c.owed),
      // Expected less received, written off and still owed: zero on every row. A formula, so the controller can see it.
      { t: "n", v: Number(BigInt(c.expected) - BigInt(c.received) - BigInt(c.writtenOff) - BigInt(c.owed)) / 100, f: `ROUND(I${row}-J${row}-K${row}-L${row},2)`, z: "#,##0.00" },
      c.daysPastDue === null ? txt("") : num(c.daysPastDue), c.evidenceLines ? num(Number(c.evidenceLines)) : txt(""), c.evidenceSpend ? money(c.evidenceSpend) : txt(""),
      txt(c.evidenceMatches === null ? "" : c.evidenceMatches ? "yes" : "no"), txt(c.id), txt(c.basis), txt(c.tiers), txt(c.evidenceHash)];
  });
  const sum = (col: string): XLSX.CellObject => ({ t: "n", v: 0, f: n ? `SUM(${col}2:${col}${last})` : "0", z: "#,##0.00" });
  const totals: XLSX.CellObject[] = [txt(msg("controller.totals")), txt(""), txt(""), txt(""), txt(""), txt(""), txt(""), txt(data.currency), sum("I"), sum("J"), sum("K"), sum("L"), sum("M"), txt(""), txt(""), txt(""), txt("")];
  const totalsComputed = (k: "expected" | "received" | "writtenOff" | "owed") => data.claims.reduce((a, c) => a + BigInt(c[k]), BigInt(0));
  // Cached totals so a viewer that does not recalculate still shows the right figures.
  (["expected", "received", "writtenOff", "owed"] as const).forEach((k, i) => { totals[8 + i].v = money(String(totalsComputed(k))).v; });
  totals[12].v = claimRows.reduce((a, row) => a + Number(row[12].v), 0);
  const filtered = totals.map((cell, i) => i === 0 ? txt(msg("controller.filtered")) : cell.f
    ? { ...cell, f: `SUBTOTAL(109,${COL(i)}2:${COL(i)}${last})` } : cell);
  const claims = sheet(CONTROLLER_CLAIM_HEADERS, claimRows, [22, 22, 18, 18, 16, 14, 16, 14, 16, 16, 16, 16, 16, 18, 18, 20, 24, 40, 24, 44, 68]);
  // Excel expands the filter to contiguous rows when opening. Leave a blank row before totals.
  if (n) XLSX.utils.sheet_add_aoa(claims, [totals, filtered], { origin: last + 1 });
  const entries = sheet(CONTROLLER_ENTRY_HEADERS, data.entries.map(x => [txt(x.claim), txt(x.kind), txt(x.date), money(x.amount), txt(x.source), txt(x.method), txt(x.note), txt(x.recordedBy), txt(x.recordedAt), txt(x.voided ? "yes" : "no"), txt(x.voidReason), txt(x.claimId)]), [18, 12, 12, 14, 22, 12, 30, 18, 28, 10, 18, 40]);
  const evidenceBody = data.evidence.map(x => [txt(x.claim), txt(x.sourceFile), num(Number(x.sourceRow)), txt(x.lineId), txt(x.receiptRef), txt(x.productId), txt(x.receiptDate), txt(x.quantity), money(x.amount), txt(x.entryKind), txt(x.claimId)]);
  if (data.evidenceCapped) evidenceBody.push([txt(msg("controller.evidenceCapped", { count: MAX_CONTROLLER_EVIDENCE }))]);
  const evidence = sheet(CONTROLLER_EVIDENCE_HEADERS, evidenceBody, [18, 26, 10, 10, 16, 14, 12, 10, 14, 12, 40]);
  const about = XLSX.utils.aoa_to_sheet([
    [msg("controller.aboutTitle")], [msg("controller.aboutExported", { at: data.exportedAt, currency: data.currency })],
    [msg("controller.excluded", { drafts: Number(data.drafts ?? 0), prepared: Number(data.prepared ?? 0) })],
    ...(data.evidenceCapped ? [[msg("controller.evidenceCapped", { count: MAX_CONTROLLER_EVIDENCE })]] : []),
    [msg("controller.aboutClaims")], [msg("controller.aboutDifferences")], [msg("controller.aboutEvidence")], [msg("controller.aboutCheck")],
  ].map(r => r.map(csvSafeCell)));
  about["!cols"] = [{ wch: 110 }];
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, claims, "Claims");
  XLSX.utils.book_append_sheet(wb, entries, "Differences");
  XLSX.utils.book_append_sheet(wb, evidence, "Evidence");
  XLSX.utils.book_append_sheet(wb, about, "Read me");
  const blob = new Blob([XLSX.write(wb, { type: "array", bookType: "xlsx", compression: true })], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" });
  return { name: `rebatehq-controller-${today}.xlsx`, blob, drafts: data.drafts ?? "0", prepared: data.prepared ?? "0", claims: String(n), entries: String(data.entries.length), evidence: String(data.evidence.length) };
}

/** Exact totals in minor units for the regression test and the UI line: expected = received + written off + still owed. */
export const controllerTotals = (data: ControllerData) => {
  const t = (k: "expected" | "received" | "writtenOff" | "owed") => String(data.claims.reduce((a, c) => a + BigInt(c[k]), BigInt(0)));
  return { expected: t("expected"), received: t("received"), writtenOff: t("writtenOff"), owed: t("owed") };
};
