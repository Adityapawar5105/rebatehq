// QA retest of 16 Dec 2026, Phase 2: rows in another currency are left out instead of refusing the file (F8), dates and
// amounts outside a sensible range are counted in a warning (N8), derived options only on money columns (N2) and
// short forms of the line number (N6). The full path (review, "check the valid rows", warnings on screen) runs in the
// Playground gate in Chromium and Firefox.
import test from "node:test";
import assert from "node:assert/strict";
import { Studio, moneyColumns, unlikelyValues } from "../lib/studio/studio";
import { StudioError, ROLE_FIELDS } from "../lib/studio/formats";
import { identifierHeader, suggestMapping } from "../lib/studio/mapper";
import { issueGroups, createStage, resetStage, validate, type StagedFile } from "../lib/studio/load";
import { schemaSql, tablesFor, SCHEMA_VERSION } from "../lib/vault/schema";
import type { Engine } from "../lib/vault/engine";
import { msg, plainText } from "../lib/i18n/core";
import { duckdbConnection } from "./helpers/duckdb-node";

const HEADER = "Invoice Date,Invoice Number,Line,Customer Number,Item Number,Quantity,Extended Price,Extended Cost,ISO Currency";

test("F8: rows in another currency are left out at conversion and the rows in the file's own currency go on", async () => {
  const lines = [HEADER, "2026-10-01,1,1,C1,P1,1,100.00,80.00,EUR", "2026-10-02,2,1,C1,P1,1,100.00,80.00,CAD", "2026-10-03,3,1,C1,P1,1,100.00,80.00,EUR",
    "2026-10-04,4,1,C1,P1,1,100.00,80.00,", "2026-10-05,5,1,C1,P1,1,100.00,80.00,JPY", "2026-10-06,6,1,C1,P1,1,100.00,80.00,EUR"].join("\n");
  const s = new Studio(); await s.add([new File([lines], "mixed.csv")], []);
  await s.update(s.state([]).files[0].id, { sourceCurrency: "EUR", fxRate: "1.1", confirmed: true });
  // The conversion hands its CSV to the engine; stop there and read what would be staged.
  let staged = "";
  const engine = { conn: { query: async () => ({ toArray: () => [{ currency: "USD" }] }) },
    db: { registerFileHandle: async (_: string, file: File) => { staged = await file.text(); throw new Error("staged"); }, dropFile: async () => undefined } };
  await assert.rejects(s.plan(engine as never, "scale", new AbortController().signal, () => undefined), (e: Error) => e.message === "staged", "the file was refused before staging");
  const rows = staged.trim().split("\n").slice(1).map(l => l.split(",")[0].replaceAll('"', ""));
  assert.deepEqual(rows, ["2", "4", "7"], "only the EUR rows (file rows 2, 4 and 7) are staged");
});

test("F8: each left-out row has its own reason; the whole-file messages stay for a file with no row in its currency", () => {
  assert.match(plainText(msg("issue.row.currencyOther", { currency: "EUR", found: "CAD" })), /^This row is in CAD, and this file is set to EUR\. The row was left out/);
  assert.match(plainText(msg("issue.row.currencyBlank", { currency: "EUR" })), /^This row's currency cell is empty/);
  assert.match(plainText(msg("issue.row.currencyUnsupported", { found: "JPY" })), /^This row is in JPY\. RebateHQ converts only ISO currencies with two decimal places/);
});

test("F8: a file with no row in its own currency is still refused whole, naming its first row", async () => {
  const lines = [HEADER, "2026-10-01,1,1,C1,P1,1,100.00,80.00,CAD", "2026-10-02,2,1,C1,P1,1,100.00,80.00,CAD"].join("\n");
  const s = new Studio(); await s.add([new File([lines], "cad.csv")], []);
  await s.update(s.state([]).files[0].id, { sourceCurrency: "EUR", fxRate: "1.1", confirmed: true });
  const engine = { conn: { query: async () => ({ toArray: () => [{ currency: "USD" }] }) } };
  await assert.rejects(s.plan(engine as never, "scale", new AbortController().signal, () => undefined),
    (e: unknown) => e instanceof StudioError && /^Row 2 needs currency EUR, but column I \(ISO Currency\) says CAD\./.test(plainText(e.message)));
});

test("N8: valid sales rows dated far back or far ahead, or with an amount of 100 million or more, are counted", async () => {
  const c = await duckdbConnection();
  try {
    for (const table of [...tablesFor(SCHEMA_VERSION)].reverse()) c.query(`DROP TABLE IF EXISTS ${table}`);
    c.query(schemaSql(SCHEMA_VERSION));
    const engine = { conn: { query: async (sql: string) => c.query(sql) } } as unknown as Engine;
    await resetStage(engine); await createStage(engine, "sales_history");
    // line_id, invoice_id, product_id, customer_id, sale_date, quantity, list, discount, freight, rebate, cost, line_type
    const row = (n: number, date: string, list: string, cost = "1") => `(0,${n + 1},'${n}','INV${n}','P1','C1','${date}','1','${list}','0','0','0','${cost}',NULL)`;
    c.query(`INSERT INTO st_sales_history VALUES ${[row(1, "2026-10-01", "100.00"), row(2, "1900-01-01", "100.00"), row(3, "2099-01-01", "100.00"),
      row(4, "2006-01-01", "100.00"), row(5, "2005-12-31", "100.00"), row(6, "2026-10-02", "1000000000000.00"), row(7, "2026-10-03", "99999999.99"),
      row(8, "2026-10-04", "100.00", "100000000.00"), row(10, "2026-10-05", "100.00", "-100000000.00"), row(9, "not a date", "100.00")].join(",")}`);
    assert.equal(ROLE_FIELDS.sales_history.length, 12);
    const file: StagedFile = { ord: 0, role: "sales_history", name: "s.csv", bytes: 1, fingerprint: "", alignment: [], settings: { sheet: null, headerRow: 0, headerDepth: 1, delimiter: ",", encoding: "utf-8", decimal: "dot", dateFormat: "YYYY-MM-DD" }, keyed: false, headers: [], colOffset: 0 };
    await validate(engine, "sales_history", [file], null);
    const groups = await issueGroups(engine,file);
    assert.equal(groups.reduce((n,g)=>n+g.count,0),2);
    await engine.conn.query("UPDATE ty_sales_history SET cost_cents=NULL WHERE src_row=2");
    const [r] = await unlikelyValues(engine, "2026-12-16");
    assert.deepEqual(r, { ord: 0, dates: 3, amounts: 2, missingCost: 1, from: "2006-01-01", to: "2027-12-17" },
      "1900, 2099 and 2005-12-31 are out of range, 2006-01-01 is not; $1 trillion and a cost of exactly 100 million count, 99,999,999.99 does not; invalid rows (an unreadable date, a negative cost) count nothing");
    const warning = plainText(msg("import.datesOutOfRange", { name: "s.csv", count: 3, from: r.from, to: r.to }));
    assert.match(warning, /^s\.csv: 3 rows are dated before 2006-01-01 or after 2027-12-17\. They are not refused/);
    assert.match(plainText(msg("import.amountsOutOfRange", { name: "s.csv", count: 1 })), /^s\.csv: one row has an amount of 100 million or more/);
  } finally { c.close(); }
});

test("N2: an identifier, quantity or date heading is never a money column, even when its values are numbers", () => {
  const headers = ["Invoice Number", "Line", "Ln", "Qty", "Item Number", "Customer Number", "UPC", "Unit Price", "Extended Price", "Discount %", "Cost Center"];
  const rows = [["100045", "1", "1", "2", "5001", "77", "012345678905", "5.00", "10.00", "5", "410"], ["100046", "2", "2", "1", "5002", "78", "012345678912", "7.50", "7.50", "0", "410"]];
  assert.deepEqual(moneyColumns(headers, rows), [false, false, false, false, false, false, false, true, true, true, true],
    "a money heading the mapper does not know (Cost Center) stays offered: only known identifier headings are left out");
  for (const h of ["Invoice No", "Inv #", "Line No", "Quantity", "SKU", "Account", "Date"]) assert.ok(identifierHeader(h), h);
  for (const h of ["Unit Price", "Net Amount", "Line Total", "Extended Cost", "Discount"]) assert.ok(!identifierHeader(h), h);
});

test("N2: the mapping screen offers \"× quantity\" and \"% of list\" only on money columns", async () => {
  const s = new Studio();
  await s.add([new File(["Invoice Number,Ln,Item,Customer,Date,Qty,Unit Price,Disc %\n100045,1,P1,C1,2026-10-01,2,5.00,5\n100046,1,P2,C2,2026-10-02,1,7.50,0\n"], "sales.csv")], []);
  assert.deepEqual(s.state([]).files[0].moneyColumns, [false, false, false, false, false, false, true, true]);
});

test("N6: a column headed Ln (or Ln #, Line Nbr, Seq No) is taken as the line number for generated line IDs", () => {
  for (const ln of ["Ln", "Ln #", "LN NO", "Line Nbr", "Seq No"]) {
    const headers = ["Invoice Number", ln, "Item", "Customer", "Date", "Qty", "Extended Price"];
    const line = suggestMapping("sales_history", headers).find(m => m.field === "line_id")!;
    assert.deepEqual(line.source, { kind: "generate", lineNo: 1 }, ln);
  }
});

for (const declared of [false, true]) test("reject conflicting money codes with currency column present = " + declared, async () => {
  const lines = [declared ? HEADER : HEADER.replace(",ISO Currency", ""),
    ...["EUR 100,110", "100,110 cad", "100 USD,110", "(eur\u00a0100),110", "100,USD 110 CAD", "100,JPY 110", "100,110", "MD-PRIVATE-123abc,110"].map(
      (pair, i) => "2026-10-01," + i + ",1,C1,EUR,1," + pair + (declared ? ",USD" : ""))];
  const s = new Studio();
  await s.add([new File([lines.join("\n")], "money.csv")], []);
  await s.update(s.state([]).files[0].id, { sourceCurrency: "USD", fxRate: "1", confirmed: true });
  let staged = "";
  const engine = { conn: { query: async () => ({ toArray: () => [{ currency: "USD" }] }) },
    db: { registerFileHandle: async (_: string, file: File) => { staged = await file.text(); throw new Error("staged"); }, dropFile: async () => undefined } };
  await assert.rejects(s.plan(engine as never, "scale", new AbortController().signal, () => undefined), /staged/);
  assert.deepEqual(staged.trim().split("\n").slice(1).map(l => l.split(",")[0].replaceAll('"', "")), ["4", "8", "9"], "invalid text stays available for amount validation");
});
