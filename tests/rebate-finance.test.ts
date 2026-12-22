// Roadmap 15.3: payments against supplier claims and the accrual export for finance, in real DuckDB.
import test from "node:test";
import assert from "node:assert/strict";
import * as XLSX from "xlsx";
import { duckdbConnection, rows } from "./helpers/duckdb-node";
import { schemaSql, TABLES, SCHEMA_VERSION } from "../lib/vault/schema";
import type { Engine } from "../lib/vault/engine";
import * as finance from "../lib/rebate/finance";
import * as rebates from "../lib/rebate/store";
import * as supplier from "../lib/rebate/supplier";
import { upgradeSql } from "../lib/vault/schema";

async function fixture() {
  const c = await duckdbConnection(); c.query("DROP VIEW IF EXISTS rebate_sales"); for (const t of [...TABLES].reverse()) c.query("DROP TABLE IF EXISTS " + t);
  c.query(schemaSql(SCHEMA_VERSION)); c.query(`INSERT INTO vault_meta(id,schema_version,tier,scope,audit_tip,currency) VALUES(1,${SCHEMA_VERSION},'professional','test','tip','CAD')`);
  return { c, e: { conn: { query: async (s: string) => c.query(s) } } as unknown as Engine };
}
const claim = (id: string, status: string, claimed: number | null, due = "2026-10-31") => `INSERT INTO supplier_claims VALUES('${id}','REF-${id}','North Supply','Q3','rebate',DATE '2026-07-01',DATE '2026-09-30',DATE '${due}','retroactive','[{"from":"0","to":null,"rate":"2"}]','','',NULL,'','${status}',${claimed ?? "NULL"},NULL,'actor','2026-10-01','2026-10-01')`;
const pay = (claimId: string, amount: string, extra: Partial<finance.PaymentInput> = {}): finance.PaymentInput => ({ claim: claimId, received: "2026-11-10", amount, reference: "REM-1", method: "transfer", ...extra });
const TODAY = "2026-11-22";

test("15.3 partial and full payments, the open balance, days past due, and a paid claim", async () => {
  const { c, e } = await fixture();
  try {
    c.query(claim("a", "submitted", 100000));
    let b = await finance.balance(e, "a", TODAY);
    assert.deepEqual([b.claimed, b.paid, b.outstanding, b.daysPastDue], ["100000", "0", "100000", 22]);
    let p = await finance.paymentSql(e, pay("a", "400.00"), "acct", "2026-11-22T10:00:00Z", TODAY); c.query(p.sql); assert.equal(p.full, false);
    b = await finance.balance(e, "a", TODAY); assert.deepEqual([b.paid, b.outstanding], ["40000", "60000"]);
    await assert.rejects(finance.paymentSql(e, pay("a", "600.01", { reference: "REM-2" }), "acct", "x", TODAY), /more than the open balance of 600\.00/);
    await assert.rejects(finance.paymentSql(e, pay("a", "0"), "acct", "x", TODAY), /Check the payment/);
    await assert.rejects(finance.paymentSql(e, pay("a", "10", { received: "2026-11-23" }), "acct", "x", TODAY), /Check the payment/, "a future date");
    await assert.rejects(finance.paymentSql(e, pay("a", "10", { method: "cash" as never }), "acct", "x", TODAY), /Check the payment/);
    await assert.rejects(finance.paymentSql(e, pay("a", "10", { reference: " " }), "acct", "x", TODAY), /Check the payment/);
    p = await finance.paymentSql(e, pay("a", "600.00", { method: "credit_memo", reference: "CM-9" }), "acct", "2026-11-22T11:00:00Z", TODAY); c.query(p.sql); assert.equal(p.full, true);
    assert.equal(rows(c, "SELECT status FROM supplier_claims WHERE id='a'")[0].status, "paid", "fully paid claims are marked paid");
    b = await finance.balance(e, "a", TODAY); assert.deepEqual([b.paid, b.adjusted, b.outstanding, b.unsupported, b.daysPastDue], ["100000", "0", "0", false, null]);
    await assert.rejects(finance.paymentSql(e, pay("a", "1"), "acct", "x", TODAY), /submitted or approved/);
    // A voided payment stays on record; the claim it no longer covers goes back to approved.
    await assert.rejects(finance.voidSql(e, b.payments[1].id, {} as never, "acct", "x", TODAY), /Choose a reason/, "a void needs a reason");
    const v = await finance.voidSql(e, b.payments[1].id, { reason: "wrong_amount", note: "Typed 600 for 60" }, "acct", "2026-11-22T12:00:00Z", TODAY); c.query(v.sql);
    b = await finance.balance(e, "a", TODAY);
    assert.equal(rows(c, "SELECT status FROM supplier_claims WHERE id='a'")[0].status, "approved");
    assert.deepEqual([b.paid, b.outstanding, b.payments.length, b.payments[1].voided, b.payments[1].voidReason, b.payments[1].voidNote], ["40000", "60000", 2, true, "wrong_amount", "Typed 600 for 60"]);
    await assert.rejects(finance.voidSql(e, b.payments[1].id, { reason: "duplicate" }, "acct", "x", TODAY), /Check the payment/, "voiding twice");
    // A claim closed as paid with less received (possible before v26) still shows what is owed, flagged as unsupported.
    c.query("UPDATE supplier_claims SET status='paid' WHERE id='a'"); b = await finance.balance(e, "a", TODAY); assert.deepEqual([b.outstanding, b.unsupported], ["60000", true]);
    c.query(claim("d", "draft", null)); await assert.rejects(finance.paymentSql(e, pay("d", "1"), "acct", "x", TODAY), /submitted or approved/);
  } finally { c.close(); }
});

test("15.3 finance export: customer accruals by programme and month, then supplier claims owed; exact and formula-safe", async () => {
  const { c, e } = await fixture();
  try {
    c.query(`INSERT INTO customers(customer_id) VALUES('=C1');INSERT INTO products(product_id) VALUES('A');INSERT INTO source_files VALUES('s','sales.csv','sales_history',1,'2026-11-01');
INSERT INTO sales_lines(source_id,line_id,product_id,customer_id,sale_date,quantity,list_cents,discount_cents,freight_cents,rebate_cents,cost_cents,source_row,invoice_id) VALUES
('s',1,'A','=C1','2026-09-10',1,100000,0,0,500,50000,2,'I1'),('s',2,'A','=C1','2026-10-05',1,50000,0,0,0,25000,3,'I2')`);
    const p = await rebates.saveSql(e, { reference: "NORTH-2026", customer: "=C1", mode: "retroactive", treatment: "replace", from: "2026-01-01", to: "2026-12-31", eligible: "", excluded: "", enabled: true, tiers: [{ from: "0", to: "", rate: "2" }] }, "actor");
    c.query(p.sql); await rebates.rebuildAccruals(e);
    c.query(claim("a", "approved", 100000, "2026-11-01")); c.query(claim("x", "draft", null));
    c.query((await finance.paymentSql(e, pay("a", "250.00"), "acct", "t", TODAY)).sql);
    const data = await finance.financeRows(e, TODAY, "2026-11-22T00:00:00Z");
    assert.deepEqual(data.map(r => [r.record_type, r.period, r.accrued ?? "", r.booked ?? "", r.adjustment ?? "", r.liability ?? "", r.outstanding ?? "", r.days_past_due ?? ""]), [
      ["customer_accrual", "2026-09", "20.00", "5.00", "15.00", "20.00", "", ""],
      ["customer_accrual", "2026-10", "10.00", "0.00", "10.00", "10.00", "", ""],
      ["supplier_claim", "2026-09", "", "", "", "", "750.00", "21"],
    ], "replace mode books the difference; drafts are left out");
    const bytes = new Uint8Array(await finance.financeFile(data, "csv", TODAY).blob.arrayBuffer()), csv = new TextDecoder().decode(bytes);
    assert.deepEqual([...bytes.slice(0, 3)], [0xef, 0xbb, 0xbf], "UTF-8 byte-order mark for Excel");
    assert.ok(csv.startsWith('"record_type","period","reference","counterparty"'), csv.slice(0, 60));
    assert.ok(csv.includes(`"'=C1"`), "a cell starting with = is neutralised");
    const wb = XLSX.read(new Uint8Array(await finance.financeFile(data, "xlsx", TODAY).blob.arrayBuffer()));
    assert.equal(XLSX.utils.sheet_to_json<string[]>(wb.Sheets.Rebates, { header: 1 }).length, 4);
  } finally { c.close(); }
});

const csvTotals = (data: Record<string, string>[]) => data.filter(r => r.record_type === "supplier_claim").map(r => [r.reference, r.claim_status, r.claimed, r.paid, r.written_off, r.outstanding]);
const adds = (r: string[]) => Math.round(Number(r[2]) * 100) === Math.round((Number(r[3]) + Number(r[4]) + Number(r[5])) * 100);

test("pre-pilot audit B1: one remittance cannot close a claim twice; a retry records once; a second remittance closes it", async () => {
  const { c, e } = await fixture();
  try {
    // $600 receipt, $60 return and a $10 credit memo at 2% claim $10.60 (the audit's reconciliation).
    c.query(claim("q", "submitted", 1060));
    const id = "6f1d8a52-0c4b-4c55-9d0e-2f6a7d3c1b10";
    let p = await finance.paymentSql(e, pay("q", "5.30", { reference: "REM-1048", id }), "acct", "t1", TODAY); c.query(p.sql);
    let b = await finance.balance(e, "q", TODAY); assert.deepEqual([b.paid, b.outstanding], ["530", "530"]);
    // The identical entry again: refused, and the balance does not move.
    await assert.rejects(finance.paymentSql(e, pay("q", "5.30", { reference: " rem-1048 " }), "acct", "t2", TODAY), /REM-1048 is already recorded on this claim \(5\.30 received 2026-11-10\)/);
    // The same request retried (a timeout, a double click): nothing new.
    p = await finance.paymentSql(e, pay("q", "5.30", { reference: "REM-1048", id }), "acct", "t3", TODAY); assert.deepEqual([p.repeat, p.sql], [true, ""]);
    await assert.rejects(finance.paymentSql(e, pay("x-other", "5.30", { id }), "acct", "t3", TODAY), /Check the payment/, "a request id belongs to one claim");
    b = await finance.balance(e, "q", TODAY); assert.deepEqual([b.paid, b.outstanding, b.payments.length], ["530", "530", 1]);
    assert.deepEqual(csvTotals(await finance.financeRows(e, TODAY, "t")), [["REF-q", "submitted", "10.60", "5.30", "0.00", "5.30"]]);
    // A distinct second remittance closes it.
    c.query((await finance.paymentSql(e, pay("q", "5.30", { reference: "REM-1049" }), "acct", "t4", TODAY)).sql);
    b = await finance.balance(e, "q", TODAY); assert.deepEqual([b.paid, b.outstanding, b.unsupported], ["1060", "0", false]);
    assert.deepEqual(csvTotals(await finance.financeRows(e, TODAY, "t")), [["REF-q", "paid", "10.60", "10.60", "0.00", "0.00"]]);
    // Voiding the duplicate-free second one reopens exactly 5.30.
    const v = await finance.voidSql(e, b.payments[1].id, { reason: "payment_returned" }, "acct", "t5", TODAY); c.query(v.sql);
    b = await finance.balance(e, "q", TODAY); assert.deepEqual([b.outstanding, rows(c, "SELECT status FROM supplier_claims WHERE id='q'")[0].status], ["530", "approved"]);
    // The same reference on another claim of the same supplier is a split remittance: allowed once confirmed.
    c.query(claim("r", "approved", 2000));
    assert.deepEqual((await finance.paymentCheck(e, { claim: "r", reference: "rem-1048" }, TODAY)).otherClaims, ["REF-q"]);
    await assert.rejects(finance.paymentSql(e, pay("r", "4.00", { reference: "REM-1048" }), "acct", "t6", TODAY), /Confirm it is one remittance split across claims/);
    c.query((await finance.paymentSql(e, pay("r", "4.00", { reference: "REM-1048", split: true }), "acct", "t6", TODAY)).sql);
    assert.equal((await finance.balance(e, "r", TODAY)).outstanding, "1600");
  } finally { c.close(); }
});

test("pre-pilot audit B2: no Mark paid; a short payment closes only by an explicit write-off with a reason; claimed = paid + written off + open", async () => {
  const { c, e } = await fixture();
  try {
    c.query(claim("s", "approved", 1060));
    await assert.rejects(supplier.statusSql(e, "s", "paid"), /status/i, "approved to paid by hand is gone");
    c.query((await finance.paymentSql(e, pay("s", "5.30", { reference: "REM-7" }), "acct", "t1", TODAY)).sql);
    await assert.rejects(finance.adjustmentSql(e, { claim: "s", amount: "5.30", reason: "" as never }, "acct", "t2", TODAY), /Choose a reason/);
    await assert.rejects(finance.adjustmentSql(e, { claim: "s", amount: "5.30", reason: "other" }, "acct", "t2", TODAY), /short note/);
    await assert.rejects(finance.adjustmentSql(e, { claim: "s", amount: "5.31", reason: "rounding" }, "acct", "t2", TODAY), /open balance of 5\.30/);
    const a = await finance.adjustmentSql(e, { claim: "s", amount: "5.30", reason: "short_payment_accepted", note: "Agreed with the supplier rep" }, "acct", "t2", TODAY); c.query(a.sql); assert.equal(a.full, true);
    const b = await finance.balance(e, "s", TODAY);
    assert.deepEqual([b.paid, b.adjusted, b.outstanding, rows(c, "SELECT status FROM supplier_claims WHERE id='s'")[0].status], ["530", "530", "0", "paid"]);
    assert.deepEqual([b.payments[1].kind, b.payments[1].reason, b.payments[1].note], ["adjustment", "short_payment_accepted", "Agreed with the supplier rep"]);
    const data = await finance.financeRows(e, TODAY, "t");
    assert.deepEqual(csvTotals(data), [["REF-s", "settled_with_write_off", "10.60", "5.30", "5.30", "0.00"]]);
    assert.deepEqual([data[0].received_transfer,data[0].received_credit_memo,data[0].writeoff_reasons],["5.30","0.00","short_payment_accepted"]);
    // The write-off does not count as a payment: the same reference text cannot be confused with a remittance.
    assert.equal((await finance.paymentCheck(e, { claim: "s", reference: "short_payment_accepted" }, TODAY)).duplicate, null);
    // Voiding the write-off reopens the claim.
    c.query((await finance.voidSql(e, b.payments[1].id, { reason: "other", note: "Supplier will pay after all" }, "acct", "t3", TODAY)).sql);
    const [reopened]=await finance.financeRows(e,TODAY,"t");
    assert.deepEqual([reopened.claim_status,reopened.written_off,reopened.writeoff_reasons],["approved","0.00",""]);
    assert.deepEqual([(await finance.balance(e, "s", TODAY)).outstanding, rows(c, "SELECT status FROM supplier_claims WHERE id='s'")[0].status], ["530", "approved"]);
  } finally { c.close(); }
});

test("pre-pilot audit: claims already closed are listed, never rewritten, and can be reopened with a reason; every export row adds up", async () => {
  const { c, e } = await fixture();
  try {
    // Before v26: one claim marked paid with nothing received, one remittance recorded twice.
    c.query(claim("l", "paid", 1060)); c.query(claim("d", "approved", 1060));
    c.query(`INSERT INTO claim_payments(id,claim_id,received_on,amount_cents,reference,method,recorded_by,recorded_at,kind) VALUES
('p1','d',DATE '2026-11-01',530,'REM-1048','transfer','acct','t1','payment'),('p2','d',DATE '2026-11-01',530,'rem-1048','transfer','acct','t2','payment')`);
    c.query("UPDATE supplier_claims SET status='paid' WHERE id='d'");
    const x = await finance.exceptions(e);
    assert.deepEqual(x.map(r => [r.kind, r.claim, r.open, r.remittance, r.entries, r.amount]), [["unsupported_paid", "REF-l", "1060", null, 0, "1060"], ["duplicate_payment", "REF-d", "0", "REM-1048", 2, "1060"]]);
    const data = await finance.financeRows(e, TODAY, "t");
    assert.deepEqual(csvTotals(data), [["REF-d", "paid", "10.60", "10.60", "0.00", "0.00"], ["REF-l", "balance_review_required", "10.60", "0.00", "0.00", "10.60"]], "a paid claim with nothing received still shows 10.60 owed");
    for (const r of csvTotals(data)) assert.ok(adds(r), "claimed = paid + written off + outstanding: " + r.join(","));
    const xlsx = XLSX.read(new Uint8Array(await finance.financeFile(data, "xlsx", TODAY).blob.arrayBuffer()));
    assert.equal(xlsx.Sheets["Control totals"].E2.t, "n");
    assert.equal(xlsx.Sheets.Rebates.P2.t, "n");
    assert.equal(xlsx.Sheets.Rebates.L2.t, "n");
    assert.ok(xlsx.Sheets.Rebates["!autofilter"]);
    const sheet = XLSX.utils.sheet_to_json<Record<string, string>>(xlsx.Sheets.Rebates, { raw: false });
    assert.deepEqual(sheet.map(r => [r.reference, r.claimed, r.paid, r.written_off, r.outstanding]), csvTotals(data).map(r => [r[0], r[2], r[3], r[4], r[5]]), "Excel matches CSV");
    // Correct the duplicate by voiding it; reopen the unsupported claim with a reason.
    c.query((await finance.voidSql(e, "p2", { reason: "duplicate" }, "acct", "t3", TODAY)).sql);
    assert.equal(rows(c, "SELECT status FROM supplier_claims WHERE id='d'")[0].status, "approved");
    await assert.rejects(finance.reopenSql(e, "l", "nope" as never, "t", TODAY), /Choose a reason/);
    c.query((await finance.reopenSql(e, "l", "no_payment_evidence", "t4", TODAY)).sql);
    assert.equal(rows(c, "SELECT status FROM supplier_claims WHERE id='l'")[0].status, "approved");
    await assert.rejects(finance.reopenSql(e, "l", "closed_in_error", "t5", TODAY), /Only a claim marked paid/);
    assert.deepEqual(await finance.exceptions(e), []);
  } finally { c.close(); }
});

test("v26 upgrade keeps every v25 payment as a payment and adds no table", async () => {
  const c = await duckdbConnection(); c.query("DROP VIEW IF EXISTS rebate_sales"); for (const t of [...TABLES].reverse()) c.query("DROP TABLE IF EXISTS " + t);
  try {
    c.query(schemaSql(25)); c.query(claim("a", "approved", 1000));
    c.query("INSERT INTO claim_payments VALUES('p','a',DATE '2026-11-01',400,'REM-1','transfer','acct','t',NULL,NULL)");
    c.query(upgradeSql(25));
    assert.deepEqual(rows(c, "SELECT kind,reason,void_reason FROM claim_payments"), [{ kind: "payment", reason: null, void_reason: null }]);
    assert.equal(SCHEMA_VERSION, 27); assert.equal(TABLES.length, 70);
  } finally { c.close(); }
});
test("pre-pilot audit: write-offs are never a duplicate remittance, and the Review Pack uses the same balance", async () => {
  const { c, e } = await fixture();
  try {
    const { claimTotals } = await import("../lib/reports/pack");
    // Two partial write-offs with the same reason on one claim share a reason code, not a remittance.
    c.query(claim("w", "approved", 100000));
    let a = await finance.adjustmentSql(e, { claim: "w", amount: "100.00", reason: "supplier_deduction" }, "acct", "2026-11-22T10:00:00Z", TODAY); c.query(a.sql);
    a = await finance.adjustmentSql(e, { claim: "w", amount: "50.00", reason: "supplier_deduction" }, "acct", "2026-11-22T10:01:00Z", TODAY); c.query(a.sql);
    assert.deepEqual(await finance.exceptions(e), [], "two write-offs with one reason are not listed as a remittance recorded twice");
    const b = await finance.balance(e, "w", TODAY); assert.deepEqual([b.paid, b.adjusted, b.outstanding], ["0", "15000", "85000"]);
    // The pack: a prepared claim counts in full; a part-paid claim counts only what it still owes; a claim closed by
    // the old Mark paid with nothing received still owes all of it; paid is cash received, not the amount claimed.
    c.query(claim("p", "prepared", 20000));
    c.query(claim("s", "submitted", 50000)); const p = await finance.paymentSql(e, pay("s", "200.00"), "acct", "2026-11-22T11:00:00Z", TODAY); c.query(p.sql);
    c.query(claim("old", "paid", 1060));
    c.query(claim("x", "cancelled", 99900));
    assert.deepEqual(await claimTotals(e), { cases: "4", unpaid: String(20000 + 85000 + 30000 + 1060), paid: "20000" });
  } finally { c.close(); }
});
test("finance XLSX keeps codes as text, signed cents numeric and overprecision explicit", async () => {
  const data = [{record_type:"customer_accrual", reference:"00042", counterparty:"Café", currency:"EUR",
    accrued:"20.00", booked:"18.00", adjustment:"-1.25", liability:"16.75"}];
  const book = XLSX.read(await finance.financeFile(data, "xlsx", TODAY).blob.arrayBuffer());
  assert.equal(book.Sheets.Rebates.C2.v, "00042");
  assert.equal(book.Sheets.Rebates.D2.v, "Café");
  assert.equal(book.Sheets.Rebates.I2.v, -1.25);
  assert.equal(book.Sheets["Control totals"].E5.v, 16.75);
  data[0].liability = "123456789012345.67";
  assert.throws(() => finance.financeFile(data, "xlsx", TODAY), /precision/);
  assert.match(await finance.financeFile(data, "csv", TODAY).blob.text(), /123456789012345\.67/);
});

test("Pilot claim reconciles through a duplicate refusal, void and supplier deduction", async () => {
  const { c, e } = await fixture();
  try {
    c.query(claim("pilot", "approved", 650936));
    const record = async (amount:string, reference:string, method:finance.PaymentInput["method"]) =>
      finance.paymentSql(e, pay("pilot", amount, {reference, method}), "acct", "2026-11-22T10:00:00Z", TODAY);
    const balance = () => finance.balance(e, "pilot", TODAY);
    c.query((await record("6000.00", "WIRE", "transfer")).sql);
    assert.equal((await balance()).outstanding, "50936");
    c.query((await record("300.00", "CM", "credit_memo")).sql);
    assert.equal((await balance()).outstanding, "20936");
    await assert.rejects(record("300.00", " cm ", "credit_memo"), /already recorded/);
    await assert.rejects(record("209.37", "EXTRA", "transfer"), /more than/);
    const b = await balance();
    assert.equal(b.outstanding, "20936");
    const memo = b.payments.find(p => p.reference === "CM")!;
    c.query((await finance.voidSql(e, memo.id, {reason:"wrong_amount"}, "acct", "2026-11-22T11:00:00Z", TODAY)).sql);
    assert.equal((await balance()).outstanding, "50936");
    c.query((await finance.adjustmentSql(e, {claim:"pilot",amount:"9.36",reason:"supplier_deduction"}, "acct", "2026-11-22T12:00:00Z", TODAY)).sql);
    assert.equal((await balance()).outstanding, "50000");
  } finally { c.close(); }
});

test("Pilot tiers use inclusive lower boundaries and round once per period", async () => {
  const { accrueCents } = await import("../lib/rebate/engine");
  const bands = [{from:"0",to:"10000000",rate:"2"},{from:"10000000",to:"50000000",rate:"3"},{from:"50000000",to:null,rate:"4"}];
  for (const spend of [49999999,50000000,50000001]) {
    assert.equal(accrueCents(BigInt(spend),"retroactive",bands).earned,spend < 50000000 ? "1500000" : "2000000");
    assert.equal(accrueCents(BigInt(spend),"incremental",bands).earned,"1400000");
  }
  assert.equal(accrueCents(BigInt(1675*3),"retroactive",[{from:"0",to:null,rate:"3"}]).earned,"151");
});

test("a full write-off and an open partial write-off are never labelled paid",async()=>{
 const {settlementLabel}=await import("../lib/rebate/settlement");
 assert.equal(settlementLabel("paid",BigInt(0),BigInt(200),BigInt(0)),"written_off");
 assert.equal(settlementLabel("approved",BigInt(50),BigInt(200),BigInt(0)),"partial_write_off");
});
