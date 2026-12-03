import test from "node:test";
import assert from "node:assert/strict";
import * as XLSX from "xlsx";
import type { Engine } from "../lib/vault/engine";
import { duckdbConnection, rows } from "./helpers/duckdb-node";
import { schemaSql, SCHEMA_VERSION } from "../lib/vault/schema";
import { HEADERS, readStatement, statementPayment, statementReview } from "../lib/rebate/reconciliation";
import { balance } from "../lib/rebate/finance";

const today = "2026-11-10";
const transactionDate = today + "T10:00:00Z";
const csv = (...lines: string[]) => new File([[HEADERS.join(","), ...lines].join("\r\n") + "\r\n"], "statement.csv");
const line = (credit: string, amount: string, claim = "REF-a", code = "CAD", supplier = "North, Inc.", date = "2026-10-10") =>
  ['"' + supplier + '"', credit, date, amount, code, claim].join(",");
const workbook = (table: XLSX.CellObject[][] | (string | number)[][], customize?: (sheet: XLSX.WorkSheet) => void) => {
  const book = XLSX.utils.book_new(), sheet = XLSX.utils.aoa_to_sheet(table);
  customize?.(sheet);
  XLSX.utils.book_append_sheet(book, sheet, "Statement");
  return new File([XLSX.write(book, { type: "array", bookType: "xlsx", compression: true })], "statement.xlsx");
};
async function fixture() {
  const c = await duckdbConnection();
  c.query(schemaSql(SCHEMA_VERSION));
  c.query("INSERT INTO vault_meta(id,schema_version,tier,scope,audit_tip,currency) VALUES(1," + SCHEMA_VERSION + ",'professional','test','tip','CAD')");
  const add = (id: string, cents: number, supplier = "North, Inc.", status = "submitted") => c.query(
    "INSERT INTO supplier_claims VALUES('" + id + "','REF-" + id + "','" + supplier + "','Q3','rebate',DATE '2026-07-01',DATE '2026-09-30',DATE '2026-10-31','retroactive','[]','','',NULL,'','" + status + "'," + cents + ",NULL,'actor','2026-10-01','2026-10-01')"
  );
  const e = { conn: { query: async (s: string) => c.query(s) } } as unknown as Engine;
  return { c, e, add };
}
test("statement parser accepts the six-column CSV and XLSX and skips no unreported data", async () => {
  assert.deepEqual(await readStatement(csv(line("CM-1", "50.00"))), [
    { row: 2, supplier: "North, Inc.", credit: "CM-1", date: "2026-10-10", amount: "50.00", currency: "CAD", claimRef: "REF-a", invalid: false },
  ]);
  const data = [[...HEADERS], ["North, Inc.", "0007", "2026-10-10", 25.5, "CAD", "REF-a"]];
  const [record] = await readStatement(workbook(data));
  assert.deepEqual([record.credit, record.amount, record.invalid], ["0007", "25.5", false]);
  const [dated] = await readStatement(workbook(data, sheet => { sheet.C2 = { t: "n", v: 46305, z: "yyyy-mm-dd" }; }));
  assert.match(dated.date, /^2026-\d\d-\d\d$/);
  const [formula] = await readStatement(workbook(data, sheet => { sheet.D2 = { t: "n", v: 2, f: "1+1" }; }));
  assert.equal(formula.invalid, true);
  assert.equal(formula.amount, "");
  const [numeric] = await readStatement(workbook(data, sheet => { sheet.B2 = { t: "n", v: 7 }; }));
  assert.equal(numeric.invalid, true, "Excel-coerced references are not safe to match");
  await assert.rejects(readStatement(csv(line("X","10"), line("Y","10","REF-a","CAD","Other"))), /six template columns/);
  await assert.rejects(readStatement(csv(...Array.from({length: 201}, () => line("X", "10")))), /six template columns/);
  await assert.rejects(readStatement(csv()), /six template columns/);
  await assert.rejects(readStatement(new File([new Uint8Array(300000)], "statement.xlsx")), /256 KB/);
});
test("open supplier and currency must match; amounts and dates alone are suggestions, and duplicates are blocked", async () => {
  const { c, e, add } = await fixture();
  try {
    add("a", 10000); add("b", 20000); add("c", 20000);
    add("draft", 500, "North, Inc.", "draft"); add("other", 10000, "Other");
    const f = csv(line("PART", "60.00"), line("FULL", "100"), line("MON", "100", "", "USD"), line("POSSIBLE", "100", ""),
      line("AMB", "200", ""), line("OVER", "100.01"), line("WRONG", "100", "REF-other"), line("DRAFT", "5", "REF-draft"),
      line("DUP", "10"), line("dup", "30"), line("INVALID", "01.0"), line("FUTURE", "1", "REF-a", "CAD", "North, Inc.", "2026-12-10"));
    let review = await statementReview(e, f, today);
    assert.deepEqual(review.rows.map(r => r.status), ["partial", "exact", "currency", "possible", "ambiguous", "over", "unmatched", "unmatched", "duplicate", "duplicate", "invalid", "invalid"]);
    assert.equal(String(rows(c, "SELECT count(*) AS n FROM claim_payments")[0].n), "0");
    const part = review.rows[0], previouslyFull = review.rows[1];
    const pay = await statementPayment(e, f, part.row, part.token!, "reviewer", transactionDate, today);
    assert.equal(pay.claim, "a");
    assert.match(pay.statementHash, /^[a-f0-9]{64}$/);
    c.query(pay.sql);
    assert.equal((await balance(e, "a", today)).outstanding, "4000");
    await assert.rejects(statementPayment(e, f, part.row, part.token!, "reviewer", transactionDate, today), /This match changed/);
    await assert.rejects(statementPayment(e, f, previouslyFull.row, previouslyFull.token!, "reviewer", transactionDate, today), /This match changed/);
    await assert.rejects(statementPayment(e, f, 6, "not-a-token", "reviewer", transactionDate, today), /This match changed/);
    review = await statementReview(e, csv(line("PART","60","REF-b"),line("FINAL","40")), today);
    assert.deepEqual(review.rows.map(r => r.status), ["recorded", "exact"]);
    const finish = await statementPayment(e, csv(line("PART","60","REF-b"),line("FINAL","40")), 3, review.rows[1].token!, "reviewer", transactionDate, today);
    c.query(finish.sql);
    assert.equal(rows(c, "SELECT status FROM supplier_claims WHERE id='a'")[0].status, "paid");
    assert.equal((await balance(e, "a", today)).paid, "10000");
  } finally { c.close(); }
});
