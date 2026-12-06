// The Playground's supplier case (pre-pilot audit fix plan, phase 3.1, 6 Dec 2026). It continues the public
// walkthrough's fictional example (lib/rebate/public-sample.mjs), so the numbers a visitor saw before signing in are the
// ones the Playground shows: Harborline's Q3 receipts of $32,500 at 4% make a $1,300 claim, credit memo CM-3098 paid
// $950 of it, and $350 is still owed. A Q2 claim of $1,100 has received nothing, so one claim is unpaid and past due.
// Claims are created through the same steps a person takes (save, export to freeze the amount, submit, record the
// credit), and Remove sample data deletes them with the purchases file. Professional and Scale only, like the claims.
import type { Engine } from "../vault/engine";
import { sample } from "../rebate/public-sample.mjs";
import * as supplier from "../rebate/supplier";
import * as finance from "../rebate/finance";
import { centsText } from "../margin/decimal";
import { PLAYGROUND_PREFIX } from "./playground";
import { appendAudit } from "../vault/audit";

/** Claim ids of the supplier case start with this, so removing the sample data finds them. */
export const PLAYGROUND_CLAIM_PREFIX = "playground-";
const PROGRAM = "Volume rebate";
type Receipt = { receipt: string; date: string; cents: number };
/** Q2 receipts: the claim for them was submitted and nothing has arrived. */
const Q2: Receipt[] = [
  { receipt: "PO-0917 / 1", date: "2026-04-16", cents: 980000 },
  { receipt: "PO-0968 / 1", date: "2026-05-21", cents: 745000 },
  { receipt: "PO-1004 / 2", date: "2026-06-18", cents: 1025000 },
];
const SKUS = ["P-00010", "P-00020", "P-00030"];
type CaseClaim = { id: string; reference: string; from: string; to: string; due: string; receipts: Receipt[] };
export const PLAYGROUND_CLAIMS: CaseClaim[] = [
  { id: `${PLAYGROUND_CLAIM_PREFIX}harborline-2026-q3`, reference: "HAR-2026-Q3", from: "2026-07-01", to: "2026-09-30", due: "2026-10-31", receipts: sample.purchases },
  { id: `${PLAYGROUND_CLAIM_PREFIX}harborline-2026-q2`, reference: "HAR-2026-Q2", from: "2026-04-01", to: "2026-06-30", due: "2026-07-31", receipts: Q2 },
];
/** The credit memo the walkthrough shows, recorded against the Q3 claim. */
export const PLAYGROUND_CREDIT = sample.credits[0];

/** The purchases file, imported with the other Playground files: one receipt line per walkthrough receipt. */
export function playgroundPurchasesFile() {
  const lines = ["line_id,receipt_ref,supplier,product_id,receipt_date,quantity,purchase_amount,entry_kind,uom"];
  let id = 0;
  for (const c of PLAYGROUND_CLAIMS) for (const [k, r] of c.receipts.entries()) {
    const [po] = r.receipt.split(" / ");
    lines.push([++id, po, sample.supplier, SKUS[k % SKUS.length], r.date, 100, centsText(BigInt(r.cents)), "receipt", "EA"].join(","));
  }
  return { name: `${PLAYGROUND_PREFIX}Harborline purchases 2026.csv`, text: lines.join("\n") + "\n" };
}

/** Creates the two claims and records the credit, after the purchases file is imported. One transaction. */
export async function loadPlaygroundClaims(e: Engine, actor: string, today: string) {
  await e.conn.query("BEGIN");
  try {
    for (const c of PLAYGROUND_CLAIMS) {
      const saved = await supplier.saveSql(e, { id: undefined, reference: c.reference, supplier: sample.supplier, program: PROGRAM, type: "rebate", from: c.from, to: c.to, due: c.due, mode: "retroactive", eligible: "", excluded: "", requested: "", authorization: "", tiers: [{ from: "0", to: "", rate: String(sample.ratePct) }], confirmed: true }, actor, c.id);
      await e.conn.query(saved.sql);
      const view = await supplier.preview(e, c.id), plan = await supplier.exportPlan(e, c.id, view.fingerprint);
      if (plan.sql) await e.conn.query(plan.sql);
      await e.conn.query(await supplier.statusSql(e, c.id, "submitted"));
    }
    const pay = await finance.paymentSql(e, { claim: PLAYGROUND_CLAIMS[0].id, received: PLAYGROUND_CREDIT.date, amount: centsText(BigInt(PLAYGROUND_CREDIT.cents)), reference: PLAYGROUND_CREDIT.reference, method: "credit_memo" }, actor, new Date().toISOString(), today);
    if (pay.sql) await e.conn.query(pay.sql);
    await appendAudit(e, "playground.supplier_case", { claims: PLAYGROUND_CLAIMS.map(c => c.id).join(","), actor });
    await e.conn.query("COMMIT");
  } catch (error) { await e.conn.query("ROLLBACK").catch(() => undefined); throw error; }
}

/** Remove sample data: the case's payments and claims. The purchases go with their file. */
export const REMOVE_PLAYGROUND_CLAIMS_SQL = `DELETE FROM claim_payments WHERE starts_with(claim_id, '${PLAYGROUND_CLAIM_PREFIX}'); DELETE FROM supplier_claims WHERE starts_with(id, '${PLAYGROUND_CLAIM_PREFIX}');`;
