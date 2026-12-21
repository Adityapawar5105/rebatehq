// Pilot plan item 3 (12 Dec 2026): the controller workbook, in real DuckDB, from a claim built the way the app builds it:
// purchases imported, claim frozen by its export, a credit recorded from a supplier statement, the rest written off.
// $100 expected, $60 received, $40 written off, $0 still owed; importing the same credit statement again changes nothing.
import test from "node:test";
import assert from "node:assert/strict";
import * as XLSX from "xlsx";
import type { Engine } from "../lib/vault/engine";
import { duckdbConnection, rows } from "./helpers/duckdb-node";
import { schemaSql, SCHEMA_VERSION, TABLES } from "../lib/vault/schema";
import * as supplier from "../lib/rebate/supplier";
import * as finance from "../lib/rebate/finance";
import { HEADERS, statementPayment, statementReview } from "../lib/rebate/reconciliation";
import { controllerFile, controllerRows, controllerTotals, CONTROLLER_CLAIM_HEADERS, CONTROLLER_ENTRY_HEADERS, CONTROLLER_EVIDENCE_HEADERS } from "../lib/rebate/controller";

const TODAY = "2026-11-20", AT = "2026-11-20T10:00:00Z";
async function fixture() {
  const c = await duckdbConnection(); c.query("DROP VIEW IF EXISTS rebate_sales"); for (const t of [...TABLES].reverse()) c.query("DROP TABLE IF EXISTS " + t);
  c.query(schemaSql(SCHEMA_VERSION));
  c.query(`INSERT INTO vault_meta(id,schema_version,tier,scope,audit_tip,currency) VALUES(1,${SCHEMA_VERSION},'professional','test','tip','CAD')`);
  // Synthetic purchases: $5,000 of receipts from one supplier in the quarter, so a 2% rebate earns exactly $100.00.
  c.query(`INSERT INTO source_files VALUES('po','po-receipts-q3.csv','item_master',1,'2026-10-02'); INSERT INTO source_kinds VALUES('po','purchases');
INSERT INTO purchases(source_id,line_id,receipt_ref,supplier,product_id,receipt_date,quantity,amount_cents,entry_kind,uom,source_row) VALUES
 ('po',1,'PO-1001','North Supply','P-1',DATE '2026-07-15',10,300000,'receipt','EA',2),
 ('po',2,'PO-1002','North Supply','P-2',DATE '2026-08-20',4,200000,'receipt','EA',3),
 ('po',3,'PO-1003','Other Supply','P-1',DATE '2026-08-21',1,99900,'receipt','EA',4)`);
  return { c, e: { conn: { query: async (s: string) => c.query(s) } } as unknown as Engine };
}
const statement = (...lines: string[]) => new File([[HEADERS.join(","), ...lines].join("\r\n") + "\r\n"], "north-credits.csv");

test("controller workbook: $100 expected, $60 received, $40 written off, $0 owed; the same credit imported again changes nothing", async () => {
  const { c, e } = await fixture();
  try {
    const run = (sql: string) => { if (sql) c.query(sql); };
    const saved = await supplier.saveSql(e, { reference: "NORTH-Q3", supplier: "North Supply", program: "Quarterly", type: "rebate", from: "2026-07-01", to: "2026-09-30", due: "2026-10-31", mode: "retroactive", eligible: "", excluded: "", requested: "", authorization: "", tiers: [{ from: "0", to: "", rate: "2" }], confirmed: true } as never, "owner");
    run(saved.sql);
    const draft = await controllerRows(e, TODAY, AT);
    assert.equal(draft.drafts, "1");
    assert.equal(draft.claims.length, 0);
    const draftBook = XLSX.read(new Uint8Array(await controllerFile(draft, TODAY).blob.arrayBuffer()), {type:"array"});
    assert.match(draftBook.Sheets["Read me"].A3.v, /Drafts excluded.*1/);
    const preview = await supplier.preview(e, saved.id);
    assert.equal(preview.live.earned, "10000", "2% of $5,000 is $100.00");
    const frozen = await supplier.exportPlan(e, saved.id, preview.fingerprint); run(frozen.sql);
    assert.equal((await controllerRows(e, TODAY, AT)).prepared, "1");
    run(await supplier.statusSql(e, saved.id, "submitted"));

    // The supplier's credit statement: one $60 credit memo against the claim.
    const file = statement('"North Supply",CM-60,2026-11-05,60.00,CAD,NORTH-Q3');
    let review = await statementReview(e, file, TODAY);
    assert.deepEqual(review.rows.map(r => r.status), ["partial"]);
    const credit = await statementPayment(e, file, review.rows[0].row, review.rows[0].token!, "accountant", AT, TODAY); run(credit.sql);
    // The rest is written off with a reason.
    const writeOff = await finance.adjustmentSql(e, { claim: saved.id, amount: "40.00", reason: "short_payment_accepted", note: "Supplier will not pay the rest" }, "controller", AT, TODAY); run(writeOff.sql);
    assert.equal(rows(c, `SELECT status FROM supplier_claims WHERE id='${saved.id}'`)[0].status, "paid");

    const expectBook = async () => {
      const data = await controllerRows(e, TODAY, AT);
      assert.deepEqual(controllerTotals(data), { expected: "10000", received: "6000", writtenOff: "4000", owed: "0" });
      assert.equal(data.claims.length, 1);
      const [claim] = data.claims;
      assert.equal(claim.status,"settled_with_write_off");
      const [exported]=await finance.financeRows(e,TODAY,"t");
      assert.deepEqual([exported.claim_status,exported.received_credit_memo,exported.received_transfer,exported.writeoff_reasons],[claim.status,"60.00","0.00","short_payment_accepted"]);
      assert.deepEqual([claim.reference, claim.expected, claim.received, claim.writtenOff, claim.owed, claim.evidenceLines, claim.evidenceSpend, claim.evidenceMatches],
        ["NORTH-Q3", "10000", "6000", "4000", "0", "2", "500000", true]);
      // Every difference carries its source: the credit memo number and the write-off reason. Nothing is still owed.
      assert.deepEqual(data.entries.map(x => [x.kind, x.amount, x.source, x.method, x.voided]),
        [["received", "6000", "CM-60", "credit_memo", false], ["written_off", "4000", "short_payment_accepted", "", false]]);
      // The purchase lines behind the claim, with the file and row they came from; the other supplier's line is not there.
      assert.deepEqual(data.evidence.map(x => [x.sourceFile, x.sourceRow, x.receiptRef, x.amount]),
        [["po-receipts-q3.csv", "2", "PO-1001", "300000"], ["po-receipts-q3.csv", "3", "PO-1002", "200000"]]);
      return data;
    };
    const before = await expectBook();

    // Importing the same statement again: the credit is already recorded, nothing can be recorded from it, and the numbers hold.
    review = await statementReview(e, file, TODAY);
    assert.deepEqual(review.rows.map(r => r.status), ["recorded"]);
    await assert.rejects(statementPayment(e, file, review.rows[0].row, review.rows[0].token ?? "stale", "accountant", AT, TODAY), /This match changed/);
    await assert.rejects(statementPayment(e, file, 2, credit.id, "accountant", AT, TODAY), /This match changed/);
    assert.equal(String(rows(c, "SELECT count(*) AS n FROM claim_payments")[0].n), "2");
    const after = await expectBook();
    assert.deepEqual(after, before);

    // The workbook: Claims adds up by formula, Differences and Evidence carry the sources, headings are stable.
    const out = controllerFile(after, TODAY);
    assert.equal(out.name, "rebatehq-controller-2026-11-20.xlsx");
    const book = XLSX.read(new Uint8Array(await out.blob.arrayBuffer()), { type: "array" });
    assert.deepEqual(book.SheetNames, ["Claims", "Differences", "Evidence", "Read me"]);
    const table = (name: string) => XLSX.utils.sheet_to_json<unknown[]>(book.Sheets[name], { header: 1, raw: true });
    const claims = table("Claims");
    assert.deepEqual(claims[0], CONTROLLER_CLAIM_HEADERS);
    const col = (h: string) => CONTROLLER_CLAIM_HEADERS.indexOf(h);
    assert.deepEqual(["expected", "received", "written_off", "still_owed", "check_zero"].map(h => claims[1][col(h)]), [100, 60, 40, 0, 0]);
    assert.equal(claims[1][col("evidence_unchanged")], "yes");
    assert.equal(book.Sheets.Claims.M2.f, "ROUND(I2-J2-K2-L2,2)", "the check is a formula the controller can see");
    assert.equal(book.Sheets.Claims["!autofilter"]?.ref, "A1:U2");
    assert.equal(book.Sheets.Claims.I5.f, "SUBTOTAL(109,I2:I2)");
    assert.equal(book.Sheets.Claims.A4.v, "Totals");
    assert.equal(book.Sheets.Claims.A5.v, "Filtered totals");
    assert.equal(book.Sheets.Claims.R2.v, after.claims[0].id);
    assert.equal(book.Sheets.Claims.I4.f, "SUM(I2:I2)");
    assert.deepEqual(["expected", "received", "written_off", "still_owed"].map(h => claims[3][col(h)]), [100, 60, 40, 0], "cached totals");
    const diffs = table("Differences");
    assert.deepEqual(diffs[0], CONTROLLER_ENTRY_HEADERS);
    assert.deepEqual(diffs.slice(1).map(r => [r[0], r[1], r[3], r[4]]), [["NORTH-Q3", "received", 60, "CM-60"], ["NORTH-Q3", "written_off", 40, "short_payment_accepted"]]);
    const evidence = table("Evidence");
    assert.deepEqual(evidence[0], CONTROLLER_EVIDENCE_HEADERS);
    assert.deepEqual(evidence.slice(1).map(r => [r[1], r[2], r[8]]), [["po-receipts-q3.csv", 2, 3000], ["po-receipts-q3.csv", 3, 2000]]);

    // A purchase line added after the claim was frozen: the claim's numbers stay, and the workbook says the evidence changed.
    c.query(`INSERT INTO purchases(source_id,line_id,receipt_ref,supplier,product_id,receipt_date,quantity,amount_cents,entry_kind,uom,source_row) VALUES('po',4,'PO-1004','North Supply','P-1',DATE '2026-09-01',1,1000,'receipt','EA',5)`);
    const changed = await controllerRows(e, TODAY, AT);
    assert.deepEqual(controllerTotals(changed), controllerTotals(before));
    assert.equal(changed.claims[0].evidenceMatches, false);
  } finally { c.close(); }
});

test("controller workbook: open balances are listed as still owed, voided payments count for nothing, cells are formula-safe", async () => {
  const { c, e } = await fixture();
  try {
    const run = (sql: string) => { if (sql) c.query(sql); };
    const saved = await supplier.saveSql(e, { reference: "=NORTH-OPEN", supplier: "North Supply", program: "Quarterly", type: "rebate", from: "2026-07-01", to: "2026-09-30", due: "2026-10-31", mode: "retroactive", eligible: "", excluded: "", requested: "", authorization: "", tiers: [{ from: "0", to: "", rate: "2" }], confirmed: true } as never, "owner");
    run(saved.sql);
    const preview = await supplier.preview(e, saved.id);
    run((await supplier.exportPlan(e, saved.id, preview.fingerprint)).sql);
    run(await supplier.statusSql(e, saved.id, "submitted"));
    const wrong = await finance.paymentSql(e, { claim: saved.id, received: "2026-11-01", amount: "90.00", reference: "REM-WRONG", method: "transfer" }, "accountant", AT, TODAY); run(wrong.sql);
    run((await finance.voidSql(e, wrong.id, { reason: "wrong_amount" }, "controller", AT, TODAY)).sql);
    run((await finance.paymentSql(e, { claim: saved.id, received: "2026-11-02", amount: "25.00", reference: "REM-2", method: "transfer" }, "accountant", AT, TODAY)).sql);
    const data = await controllerRows(e, TODAY, AT);
    assert.deepEqual(controllerTotals(data), { expected: "10000", received: "2500", writtenOff: "0", owed: "7500" });
    assert.equal(data.claims[0].daysPastDue, 20);
    assert.deepEqual(data.entries.map(x => [x.kind, x.amount, x.source, x.voided]),
      [["received", "9000", "REM-WRONG", true], ["received", "2500", "REM-2", false], ["still_owed", "7500", "", false]]);
    const book = XLSX.read(new Uint8Array(await controllerFile(data, TODAY).blob.arrayBuffer()), { type: "array" });
    assert.equal(book.Sheets.Claims.A2.v, "'=NORTH-OPEN", "a reference that looks like a formula is written as text");
    assert.equal(book.Sheets.Claims.A2.f, undefined);
  } finally { c.close(); }
});
