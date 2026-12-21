// Roadmap 15.3 (21 Nov 2026): claim payment tracking and the accrual export for finance. Local only: nothing is
// posted to an accounting system. Money is integer minor units; the export is exact decimal text, formula-safe.
// Pre-pilot audit B1/B2 (5 Dec 2026): evidence settles a claim. A remittance cannot be recorded twice on one claim, a
// retried request returns the first result, a short payment is closed only by an explicit adjustment with a reason, and
// every view uses the one balance formula in ./settlement.
import { decimalCell, reportSheet } from "./workbook";
import * as XLSX from "xlsx";
import type { Engine } from "../vault/engine";
import { sqlText as Q, minorUnits, validDate } from "../spike/exact";
import { rows } from "../pricing/rules";
import { cents, centsText, dec } from "../margin/decimal";
import { csvRow } from "../csv";
import { workspaceCurrency } from "../vault/currency";
import { VaultError } from "../vault/protocol";
import { msg } from "../i18n/core";
import { hasRebates } from "./input";
import { get, type ClaimStatus } from "./supplier";
import { EXPORT_SETTLED_SQL, RECEIPT_FIELDS, settlementLabel, ADJUST_REASONS, OPEN_SQL, REOPEN_REASONS, SETTLED_SQL, VOID_REASONS, normRef, type AdjustReason, type ReopenReason, type VoidReason } from "./settlement";

export const PAYMENT_METHODS = ["transfer", "cheque", "credit_memo", "deduction", "other"] as const;
export type PaymentMethod = typeof PAYMENT_METHODS[number];
/** `id` is created by the form when it opens: a retried request with the same id returns the first result. `split`
 * confirms that a remittance already recorded on another claim from the same supplier really covers both. */
export type PaymentInput = { claim: string; received: string; amount: string; reference: string; method: PaymentMethod; id?: string; split?: boolean };
export type AdjustmentInput = { claim: string; amount: string; reason: AdjustReason; note?: string; id?: string };
export type Payment = { id: string; kind: "payment" | "adjustment"; received: string; amount: string; reference: string; method: PaymentMethod; reason: string | null; note: string | null; recordedBy: string; recordedAt: string; voided: boolean; voidedBy: string | null; voidedAt: string | null; voidReason: string | null; voidNote: string | null };
/** claimed = paid + adjusted + outstanding, for every status with a frozen amount. `unsupported`: marked paid (before
 * v26) with less than the claimed amount received or adjusted. */
export type ClaimBalance = { claimed: string; paid: string; adjusted: string; outstanding: string; daysPastDue: number | null; unsupported: boolean; payments: Payment[] };
export type PaymentCheck = { duplicate: Payment | null; otherClaims: string[] };
export type SettlementException = { kind: "unsupported_paid" | "duplicate_payment"; claimId: string; claim: string; supplier: string; claimed: string; received: string; adjusted: string; open: string; remittance: string | null; entries: number; amount: string; actors: string; at: string };

function bad(): never { throw new VaultError("SUPPLIER", msg("payment.invalid")); }
const text = (v: unknown, max: number) => { if (typeof v !== "string" || !v.trim() || v.length > max || /[\x00-\x1f\x7f]/.test(v)) bad(); return v.trim(); };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const requestId = (v: unknown) => { if (v === undefined) return crypto.randomUUID(); if (typeof v !== "string" || !UUID.test(v)) bad(); return v.toLowerCase(); };
/** A reason code from `list`, and an optional note (required for "other"), at most 200 characters, no control characters. */
function reasoned<T extends string>(list: readonly T[], reason: unknown, note: unknown): { reason: T; note: string | null } {
  if (typeof reason !== "string" || !(list as readonly string[]).includes(reason)) throw new VaultError("SUPPLIER", msg("payment.reasonRequired"));
  const n = typeof note === "string" && note.trim() ? note.trim() : null;
  if (note !== undefined && note !== null && typeof note !== "string") bad();
  if (n && (n.length > 200 || /[\x00-\x1f\x7f]/.test(n))) bad();
  if (reason === "other" && !n) throw new VaultError("SUPPLIER", msg("payment.noteRequired"));
  return { reason: reason as T, note: n };
}
/** Statuses a payment or adjustment can be recorded against: the claim went to the supplier and is not closed. */
const PAYABLE: ClaimStatus[] = ["submitted", "approved"];
const days = (from: string, to: string) => Math.round((Date.parse(to + "T00:00:00Z") - Date.parse(from + "T00:00:00Z")) / 86_400_000);
const amountOf = (v: unknown) => { let a: bigint; try { a = minorUnits(text(v, 20)); } catch { bad(); } if (a <= BigInt(0)) bad(); return a; };
const str = (v: unknown) => v === null || v === undefined ? null : String(v);

export async function balance(e: Engine, claimId: string, today: string): Promise<ClaimBalance> {
  const c = await get(e, claimId);
  const list = (await rows(e, `SELECT p.id,p.kind,p.received_on::VARCHAR received,p.amount_cents::VARCHAR amount,p.reference,p.method,p.reason,p.note,coalesce(r.display_name,p.recorded_by) recorded_by,p.recorded_at,coalesce(v.display_name,p.voided_by) voided_by,p.voided_at,p.void_reason,p.void_note
 FROM claim_payments p LEFT JOIN role_assignments r ON r.user_id=p.recorded_by LEFT JOIN role_assignments v ON v.user_id=p.voided_by WHERE p.claim_id=${Q(c.id)} ORDER BY p.received_on,p.recorded_at,p.id`))
    .map(r => ({ id: String(r.id), kind: (r.kind === "adjustment" ? "adjustment" : "payment") as Payment["kind"], received: String(r.received), amount: String(r.amount), reference: String(r.reference), method: r.method as PaymentMethod, reason: str(r.reason), note: str(r.note), recordedBy: String(r.recorded_by), recordedAt: String(r.recorded_at), voided: r.voided_at !== null, voidedBy: str(r.voided_by), voidedAt: str(r.voided_at), voidReason: str(r.void_reason), voidNote: str(r.void_note) }));
  const s = (await rows(e, `SELECT coalesce(s.received,0)::VARCHAR received,coalesce(s.adjusted,0)::VARCHAR adjusted,${OPEN_SQL}::VARCHAR open FROM supplier_claims c LEFT JOIN (${SETTLED_SQL}) s ON s.claim_id=c.id WHERE c.id=${Q(c.id)}`))[0];
  const outstanding = BigInt(String(s.open));
  return { claimed: String(c.claimed ?? "0"), paid: String(s.received), adjusted: String(s.adjusted), outstanding: String(outstanding), daysPastDue: outstanding > BigInt(0) && today > c.due ? days(c.due, today) : null, unsupported: c.status === "paid" && outstanding > BigInt(0), payments: list };
}

/** Claims of the same supplier, other than `claimId`, that already hold a payment with this reference. */
async function otherClaimsWithRef(e: Engine, claimId: string, supplier: string, ref: string) {
  return (await rows(e, `SELECT DISTINCT c.reference FROM claim_payments p JOIN supplier_claims c ON c.id=p.claim_id WHERE p.voided_at IS NULL AND p.kind='payment' AND c.id<>${Q(claimId)} AND lower(trim(c.supplier))=${Q(normRef(supplier))} AND lower(trim(p.reference))=${Q(ref)} ORDER BY c.reference`)).map(r => String(r.reference));
}
/** What the form shows before recording: the same remittance already on this claim (refused), or on another claim of
 * the same supplier (allowed as a split once confirmed). Read-only. */
export async function paymentCheck(e: Engine, input: { claim: string; reference: string }, today: string): Promise<PaymentCheck> {
  if (!input || typeof input !== "object") bad();
  const c = await get(e, text(input.claim, 100)), ref = normRef(text(input.reference, 100)), b = await balance(e, c.id, today);
  return { duplicate: b.payments.find(p => p.kind === "payment" && !p.voided && normRef(p.reference) === ref) ?? null, otherClaims: await otherClaimsWithRef(e, c.id, c.supplier, ref) };
}

/** One payment against a submitted or approved claim, never more than the open balance. A claim the payments now
 * cover in full is marked paid. Returns the SQL for the caller's audited transaction; `sql` is empty for a retry of a
 * request already recorded. */
export async function paymentSql(e: Engine, input: PaymentInput, actor: string, at: string, today: string) {
  if (!input || typeof input !== "object") bad();
  const id = requestId(input.id), claimId = text(input.claim, 100);
  const prior = (await rows(e, `SELECT claim_id FROM claim_payments WHERE id=${Q(id)}`))[0];
  if (prior) { if (String(prior.claim_id) !== claimId) bad(); return { id, full: false, repeat: true, sql: "" }; }
  const c = await get(e, claimId);
  if (!PAYABLE.includes(c.status) || c.claimed === null) throw new VaultError("SUPPLIER", msg("payment.notPayable"));
  const received = text(input.received, 10); if (!validDate(received) || received > today) bad();
  const reference = text(input.reference, 100), method = input.method;
  if (!(PAYMENT_METHODS as readonly string[]).includes(method)) bad();
  const amount = amountOf(input.amount);
  const check = await paymentCheck(e, { claim: c.id, reference }, today);
  if (check.duplicate) throw new VaultError("SUPPLIER", msg("payment.duplicate", { reference: check.duplicate.reference, amount: centsText(BigInt(check.duplicate.amount)), date: check.duplicate.received }));
  if (check.otherClaims.length && input.split !== true) throw new VaultError("SUPPLIER", msg("payment.splitConfirm", { reference, claims: check.otherClaims.join(", ") }));
  const b = await balance(e, c.id, today);
  if (amount > BigInt(b.outstanding)) throw new VaultError("SUPPLIER", msg("payment.overBalance", { open: centsText(BigInt(b.outstanding)) }));
  const full = amount === BigInt(b.outstanding);
  return { id, full, repeat: false, sql: `INSERT INTO claim_payments(id,claim_id,received_on,amount_cents,reference,method,recorded_by,recorded_at,kind) VALUES(${Q(id)},${Q(c.id)},DATE ${Q(received)},${amount},${Q(reference)},${Q(method)},${Q(actor)},${Q(at)},'payment');${full ? `UPDATE supplier_claims SET status='paid',updated_at=${Q(at)} WHERE id=${Q(c.id)};` : ""}` };
}

/** Settles the rest of a claim the supplier will not pay in full: an explicit adjustment with a reason code, recorded
 * today, never more than the open balance. It replaces the old "Mark paid", which closed a claim with nothing recorded. */
export async function adjustmentSql(e: Engine, input: AdjustmentInput, actor: string, at: string, today: string) {
  if (!input || typeof input !== "object") bad();
  const id = requestId(input.id), claimId = text(input.claim, 100);
  const prior = (await rows(e, `SELECT claim_id FROM claim_payments WHERE id=${Q(id)}`))[0];
  if (prior) { if (String(prior.claim_id) !== claimId) bad(); return { id, full: false, repeat: true, reason: input.reason, sql: "" }; }
  const c = await get(e, claimId);
  if (!PAYABLE.includes(c.status) || c.claimed === null) throw new VaultError("SUPPLIER", msg("payment.notPayable"));
  const { reason, note } = reasoned(ADJUST_REASONS, input.reason, input.note), amount = amountOf(input.amount);
  const b = await balance(e, c.id, today);
  if (amount > BigInt(b.outstanding)) throw new VaultError("SUPPLIER", msg("payment.overBalance", { open: centsText(BigInt(b.outstanding)) }));
  const full = amount === BigInt(b.outstanding);
  return { id, full, repeat: false, reason, sql: `INSERT INTO claim_payments(id,claim_id,received_on,amount_cents,reference,method,recorded_by,recorded_at,kind,reason,note) VALUES(${Q(id)},${Q(c.id)},DATE ${Q(today)},${amount},${Q(reason)},'other',${Q(actor)},${Q(at)},'adjustment',${Q(reason)},${note === null ? "NULL" : Q(note)});${full ? `UPDATE supplier_claims SET status='paid',updated_at=${Q(at)} WHERE id=${Q(c.id)};` : ""}` };
}

/** A mistaken payment or adjustment is voided with a reason, never deleted; a paid claim it no longer covers goes back
 * to approved. */
export async function voidSql(e: Engine, paymentId: string, input: { reason: VoidReason; note?: string }, actor: string, at: string, today: string) {
  const r = (await rows(e, `SELECT claim_id,voided_at FROM claim_payments WHERE id=${Q(text(paymentId, 64))}`))[0];
  if (!r || r.voided_at !== null) bad();
  const { reason, note } = reasoned(VOID_REASONS, input?.reason, input?.note);
  const c = await get(e, String(r.claim_id)), b = await balance(e, c.id, today);
  const p = b.payments.find(x => x.id === paymentId)!, settled = BigInt(b.paid) + BigInt(b.adjusted) - BigInt(p.amount);
  const reopen = c.status === "paid" && settled < BigInt(c.claimed ?? "0");
  return { claim: c.id, reason, sql: `UPDATE claim_payments SET voided_by=${Q(actor)},voided_at=${Q(at)},void_reason=${Q(reason)},void_note=${note === null ? "NULL" : Q(note)} WHERE id=${Q(paymentId)};${reopen ? `UPDATE supplier_claims SET status='approved',updated_at=${Q(at)} WHERE id=${Q(c.id)};` : ""}` };
}

/** The correction path for a claim marked paid without the evidence to cover it: back to approved, with a reason code
 * in the audit log, so the missing payment can be recorded or the rest settled. A covered paid claim is reopened by
 * voiding the payment that should not be there. */
export async function reopenSql(e: Engine, claimId: string, reason: ReopenReason, at: string, today: string) {
  const c = await get(e, text(claimId, 100));
  if (typeof reason !== "string" || !(REOPEN_REASONS as readonly string[]).includes(reason)) throw new VaultError("SUPPLIER", msg("payment.reasonRequired"));
  const r = reason, b = await balance(e, c.id, today);
  if (!b.unsupported) throw new VaultError("SUPPLIER", msg("payment.reopenNotNeeded"));
  return { claim: c.id, reason: r, sql: `UPDATE supplier_claims SET status='approved',updated_at=${Q(at)} WHERE id=${Q(c.id)}` };
}

/** Settlement exceptions to clear before trusting the open balances: paid claims without full evidence, and one
 * remittance recorded more than once on the same claim. */
export async function exceptions(e: Engine): Promise<SettlementException[]> {
  const unsupported = await rows(e, `SELECT c.id,c.reference,c.supplier,c.amount_claimed::VARCHAR claimed,coalesce(s.received,0)::VARCHAR received,coalesce(s.adjusted,0)::VARCHAR adjusted,${OPEN_SQL}::VARCHAR open,c.updated_at last_at
 FROM supplier_claims c LEFT JOIN (${SETTLED_SQL}) s ON s.claim_id=c.id WHERE c.status='paid' AND ${OPEN_SQL}>0 ORDER BY c.reference LIMIT 500`);
  const twice = await rows(e, `SELECT c.id,c.reference,c.supplier,c.amount_claimed::VARCHAR claimed,min(p.reference) remittance,count(*)::INTEGER entries,sum(p.amount_cents)::VARCHAR amount,
 string_agg(DISTINCT coalesce(r.display_name,p.recorded_by),', ') actors,max(p.recorded_at) last_at
 FROM claim_payments p JOIN supplier_claims c ON c.id=p.claim_id LEFT JOIN role_assignments r ON r.user_id=p.recorded_by
 WHERE p.voided_at IS NULL AND p.kind='payment' GROUP BY c.id,c.reference,c.supplier,c.amount_claimed,lower(trim(p.reference)) HAVING count(*)>1 ORDER BY c.reference LIMIT 500`);
  const settled = new Map((await rows(e, SETTLED_SQL)).map(r => [String(r.claim_id), r]));
  return [
    ...unsupported.map(r => ({ kind: "unsupported_paid" as const, claimId: String(r.id), claim: String(r.reference), supplier: String(r.supplier), claimed: String(r.claimed), received: String(r.received), adjusted: String(r.adjusted), open: String(r.open), remittance: null, entries: 0, amount: String(r.open), actors: "", at: String(r.last_at) })),
    ...twice.map(r => { const s = settled.get(String(r.id)); return { kind: "duplicate_payment" as const, claimId: String(r.id), claim: String(r.reference), supplier: String(r.supplier), claimed: String(r.claimed ?? "0"), received: String(s?.received ?? "0"), adjusted: String(s?.adjusted ?? "0"), open: "0", remittance: String(r.remittance), entries: Number(r.entries), amount: String(r.amount), actors: String(r.actors), at: String(r.last_at) }; }),
  ];
}

export const FINANCE_HEADERS = ["record_type", "period", "reference", "counterparty", "currency", "booking_mode", "accrued", "booked", "adjustment", "liability", "claim_status", "due_date", "claimed", "paid", "written_off", "outstanding", "days_past_due", "exported_at", ...RECEIPT_FIELDS, "writeoff_reasons"];
/** Customer rebate accruals by programme and sale month (the adjustment and liability finance books), then supplier
 * claims sent to suppliers with what was paid, what was written off by an explicit adjustment and what is still owed
 * (claimed = paid + written_off + outstanding on every row). Exact decimal text; no note or free text but references
 * and names the person entered. */
export async function financeRows(e: Engine, today: string, at: string) {
  const currency = await workspaceCurrency(e), out: Record<string, string>[] = [];
  if (await hasRebates(e)) for (const r of await rows(e, `SELECT strftime(s.sale_date,'%Y-%m') period,p.reference,p.customer_id,p.booking_mode,sum(a.accrued_cents)::VARCHAR accrued,sum(a.booked_cents)::VARCHAR booked,
 sum(CASE WHEN p.booking_mode='replace' THEN a.accrued_cents-a.booked_cents ELSE a.accrued_cents END)::VARCHAR adjustment
 FROM rebate_accruals a JOIN rebate_programs p ON p.id=a.program_id AND p.enabled JOIN sales_lines s ON s.source_id=a.source_id AND s.line_id=a.line_id GROUP BY ALL ORDER BY p.reference,period`)) {
    const booked = BigInt(String(r.booked)), adjustment = BigInt(String(r.adjustment));
    out.push({ record_type: "customer_accrual", period: String(r.period), reference: String(r.reference), counterparty: String(r.customer_id), currency, booking_mode: String(r.booking_mode), accrued: centsText(BigInt(String(r.accrued))), booked: centsText(booked), adjustment: centsText(adjustment), liability: centsText(booked + adjustment), exported_at: at });
  }
  for (const c of await rows(e, `SELECT c.reference,c.supplier,c.status,c.due_date::VARCHAR due,
 ${RECEIPT_FIELDS.map(field=>"coalesce(s."+field+",0)::VARCHAR AS "+field).join(",")},s.writeoff_reasons,strftime(c.period_end,'%Y-%m') period,coalesce(c.amount_claimed,0)::VARCHAR claimed,coalesce(s.received,0)::VARCHAR paid,coalesce(s.adjusted,0)::VARCHAR adjusted,${OPEN_SQL}::VARCHAR open
 FROM supplier_claims c LEFT JOIN (${EXPORT_SETTLED_SQL}) s ON s.claim_id=c.id WHERE c.status IN ('submitted','approved','paid') ORDER BY c.due_date,c.reference`)) {
    const open = BigInt(String(c.open));
    out.push({ record_type: "supplier_claim", period: String(c.period), reference: String(c.reference), counterparty: String(c.supplier), currency, claim_status: settlementLabel(String(c.status),open,BigInt(String(c.adjusted)),BigInt(String(c.paid))),
      ...Object.fromEntries(RECEIPT_FIELDS.map(field=>[field,centsText(BigInt(String(c[field])))])),
      writeoff_reasons:String(c.writeoff_reasons??""), due_date: String(c.due), claimed: centsText(BigInt(String(c.claimed))), paid: centsText(BigInt(String(c.paid))), written_off: centsText(BigInt(String(c.adjusted))), outstanding: centsText(open), days_past_due: open > BigInt(0) && today > String(c.due) ? String(days(String(c.due), today)) : "", exported_at: at });
  }
  return out;
}
export function financeFile(data: Record<string, string>[], format: "csv" | "xlsx", today: string) {
  const table = [FINANCE_HEADERS, ...data.map(r => FINANCE_HEADERS.map(k => r[k] ?? ""))];
  let blob: Blob;
  if (format === "xlsx") {
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, reportSheet(table), "Rebates");
    const controls = [["record_type", "measure", "rows", "currency", "total"]];
    for (const [kind, keys] of [["customer_accrual", ["accrued","booked","adjustment","liability"]],
      ["supplier_claim", ["claimed","paid","written_off","outstanding",...RECEIPT_FIELDS]]] as const) {
      const records = data.filter(r => r.record_type === kind);
      if (!records.length) continue;
      for (const k of keys) {
        const sum = records.reduce((a, r) => a + cents(dec(r[k])), BigInt(0));
        controls.push([kind, k, String(records.length), records[0].currency, centsText(sum)]);
      }
    }
    const totals = reportSheet(controls);
    controls.slice(1).forEach((r, i) => {
      totals[`C${i + 2}`] = decimalCell(r[2], "0");
      totals[`E${i + 2}`] = decimalCell(r[4], "0.00");
    });
    XLSX.utils.book_append_sheet(wb, totals, "Control totals");
    blob = new Blob([XLSX.write(wb, { type: "array", bookType: "xlsx" })], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" });
  }
  else blob = new Blob(["﻿" + table.map(csvRow).join("\r\n") + "\r\n"], { type: "text/csv;charset=utf-8" });
  return { name: `rebatehq-rebate-finance-${today}.${format}`, blob, rows: String(data.length) };
}
