import test from "node:test";
import assert from "node:assert/strict";
import * as XLSX from "xlsx";
import type { Engine } from "../lib/vault/engine";
import { duckdbConnection, rows } from "./helpers/duckdb-node";
import { schemaSql, SCHEMA_VERSION } from "../lib/vault/schema";
import { HEADERS, readStatement, readStatementFile, statementPayment, statementReview } from "../lib/rebate/reconciliation";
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
  await assert.rejects(readStatement(csv(line("X","10"), line("Y","10","REF-a","CAD","Other"))), /more than one supplier \(“North, Inc\.” and “Other”\)/);
  await assert.rejects(readStatement(csv(...Array.from({length: 201}, () => line("X", "10")))), /more than 200 rows/);
  await assert.rejects(readStatement(csv()), /no credit rows/);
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
    // The same rows under common spellings, in another column order, review to the same statuses, and the review says how it read them.
    const heads = ["Credit Note No", "Vendor", "Claim Ref", "Credit Amount", "Curr", "Date"];
    const crlf = String.fromCharCode(13, 10);
    const swapped = new File([heads.join(",") + crlf + 'PART,"North, Inc.",REF-a,60.00,CAD,2026-10-10' + crlf], "statement.csv");
    const aliased = await statementReview(e, swapped, today);
    assert.deepEqual(aliased.rows.map(r => [r.credit, r.status]), [["PART", "partial"]]);
    assert.deepEqual(aliased.columns.map(c => c.field), ["credit_reference", "supplier", "claim_reference", "amount", "currency", "credit_date"]);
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
test("common header spellings are read in any order, and the review says how each column was read", async () => {
  const body = ["North, Inc.", "CM-9", "2026-10-10", "50.00", "CAD", "REF-a"];
  const reordered = (heads: string[], values: string[]) => new File([heads.join(",") + "\r\n" + values.map(v => JSON.stringify(v)).join(",") + "\r\n"], "statement.csv");
  const spelled = ["Vendor Name", "Credit Memo #", "Date", "Credit Amount", "Curr", "Claim Ref"];
  const { rows, columns } = await readStatementFile(reordered(spelled, body));
  assert.deepEqual(rows, [{ row: 2, supplier: "North, Inc.", credit: "CM-9", date: "2026-10-10", amount: "50.00", currency: "CAD", claimRef: "REF-a", invalid: false }]);
  assert.deepEqual(columns.map(c => [c.header, c.field, c.renamed]), spelled.map((h, i) => [h, HEADERS[i], true]));
  // Columns in another order still land in the right fields.
  const order = [3, 0, 5, 1, 4, 2];
  const shuffled = await readStatementFile(reordered(order.map(i => HEADERS[i]), order.map(i => body[i])));
  assert.deepEqual(shuffled.rows, rows);
  assert.deepEqual(shuffled.columns.map(c => c.renamed), [false, false, false, false, false, false]);
  // The same applies to a workbook; the date column is found by its heading, not its position.
  const table = [order.map(i => spelled[i]), [50.5, "North, Inc.", "REF-a", "CM-9", "CAD", "2026-10-10"]];
  const [fromBook] = await readStatement(workbook(table));
  assert.deepEqual([fromBook.supplier, fromBook.credit, fromBook.amount, fromBook.date, fromBook.invalid], ["North, Inc.", "CM-9", "50.5", "2026-10-10", false]);
  const dated = table.map(r => [...r]);
  dated[1][5] = 46305;
  const [datedRow] = await readStatement(workbook(dated, sheet => { sheet.F2 = { t: "n", v: 46305, z: "yyyy-mm-dd" }; }));
  assert.match(datedRow.date, /^2026-\d\d-\d\d$/);
  // The existing template reads exactly as before.
  const plain = await readStatementFile(csv(line("CM-1", "50.00")));
  assert.deepEqual(plain.columns.map(c => c.renamed), [false, false, false, false, false, false]);
});
test("a statement is refused by naming the heading, the column or the row limit", async () => {
  const heads = [...HEADERS];
  const file = (h: string[]) => new File([h.join(",") + "\r\n" + line("CM-1", "5") + "\r\n"], "statement.csv");
  await assert.rejects(readStatement(file(heads.map((h, i) => i === 3 ? "Value" : h))), /Column 4 is headed “Value”/);
  await assert.rejects(readStatement(file(heads.map((h, i) => i === 5 ? "Vendor" : h))), /Columns 1 and 6 both read as supplier/);
  await assert.rejects(readStatement(file(heads.slice(0, 5))), /has 5 columns; it needs exactly six/);
  await assert.rejects(readStatement(file([...heads, "Notes"])), /has 7 columns; it needs exactly six/);
  // A heading that is a formula or a number is not a heading.
  await assert.rejects(readStatement(workbook([[...HEADERS.slice(0, 5), 7], ["North, Inc.", "CM-1", "2026-10-10", "5", "CAD", "REF-a"]])), /six template columns/);
  await assert.rejects(readStatement(workbook([[...HEADERS.slice(0, 5), "Surprise"], ["North, Inc.", "CM-1", "2026-10-10", "5", "CAD", "REF-a"]])), /Column 6 is headed “Surprise”/);
  // Control characters in a heading are not echoed back.
  await assert.rejects(readStatement(file(heads.map((h, i) => i === 0 ? "Bad\u0001Name" : h))), /Column 1 is headed “Bad Name”/);
  // A row with a missing cell is still flagged on its own row, never padded.
  const ragged = await readStatement(new File([heads.join(",") + "\r\nNorth,CM-1,2026-10-10,5,CAD\r\n"], "statement.csv"));
  assert.equal(ragged[0].invalid, true);
});
