// Pre-pilot audit B1/B2 (5 Dec 2026): one balance formula for every place a supplier claim's money is shown, the review,
// the claims grid, statement matching and the finance export. A claim is settled by evidence only:
//   claimed = received (payments) + adjusted (explicit, reasoned write-offs) + open
// Voided rows count for nothing. The open balance is shown for every status that has a frozen amount, `paid` included, so
// a claim closed without evidence (possible before v26) shows what is really still owed instead of zero.

/** Statuses whose claimed amount is owed by the supplier: the claim went out and was not rejected or cancelled. */
export const OWED_STATUSES = ["submitted", "approved", "paid"] as const;

/** Per claim: received and adjusted, non-voided rows only. Join it on claim_id. */
const settlementSql = (extra:string) => `SELECT claim_id,
 coalesce(sum(CASE WHEN kind='payment' THEN amount_cents END),0) AS received,
 coalesce(sum(CASE WHEN kind='adjustment' THEN amount_cents END),0) AS adjusted${extra}
 FROM claim_payments WHERE voided_at IS NULL GROUP BY claim_id`;

export const SETTLED_SQL = settlementSql("");
export const RECEIPT_FIELDS = ["received_transfer","received_cheque","received_credit_memo","received_deduction","received_other"] as const;
export const EXPORT_SETTLED_SQL = settlementSql(
  RECEIPT_FIELDS.map(field => ", coalesce(sum(amount_cents) FILTER (WHERE kind='payment' AND method='"+field.slice(9)+"'),0) AS "+field).join("") +
  ", string_agg(DISTINCT reason, '|' ORDER BY reason) FILTER (WHERE kind='adjustment') AS writeoff_reasons"
);

// The stored state 'paid' is also used when the supplier short-pays.
export function settlementLabel(status:string,open:bigint,adjusted:bigint,received:bigint) {
  if(open>BigInt(0) && status==="paid") return "balance_review_required";
  if(adjusted===BigInt(0)) return status;
  if(open>BigInt(0)) return "partial_write_off";
  return received>BigInt(0) ? "settled_with_write_off" : "written_off";
}

/** The open balance of claim alias `c` joined to SETTLED_SQL as alias `s` (either side may be missing). */
export const OPEN_SQL = `(CASE WHEN c.status IN ('submitted','approved','paid') AND c.amount_claimed IS NOT NULL
 THEN greatest(c.amount_claimed-coalesce(s.received,0)-coalesce(s.adjusted,0),0) ELSE 0 END)`;

/** The same balance as OPEN_SQL, for a claim that is not in this vault (a copy shared by a colleague). */
export function openCents(status: string, claimed: bigint | null, received: bigint, adjusted: bigint): bigint {
  if (!(OWED_STATUSES as readonly string[]).includes(status) || claimed === null) return BigInt(0);
  const open = claimed - received - adjusted; return open > BigInt(0) ? open : BigInt(0);
}

/** Same comparison as statement matching: a remittance reference ignoring case and surrounding spaces. */
export const normRef = (text: string) => text.trim().toLowerCase();

/** Reason codes. Codes, not free text, go into the audit log; an optional note stays in the payment row. */
export const ADJUST_REASONS = ["short_payment_accepted", "supplier_deduction", "dispute_written_off", "rounding", "other"] as const;
export const VOID_REASONS = ["duplicate", "wrong_amount", "wrong_claim", "payment_returned", "other"] as const;
export const REOPEN_REASONS = ["no_payment_evidence", "wrong_amount", "closed_in_error", "other"] as const;
export type AdjustReason = typeof ADJUST_REASONS[number];
export type VoidReason = typeof VOID_REASONS[number];
export type ReopenReason = typeof REOPEN_REASONS[number];
