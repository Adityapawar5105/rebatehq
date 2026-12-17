// Stress test of 17 Dec 2026, Phase 1c. S12: a workbook whose first sheet is hidden opened that hidden sheet. S13: a
// percent column refused "5%" and read 0.05 as 0.05%.
import test from "node:test";
import assert from "node:assert/strict";
import * as XLSX from "xlsx";
import { Studio, canonicalRow } from "../lib/studio/studio";
import { cleanPercent, isPercentFormat, percentText, cleanNumber } from "../lib/studio/clean";
import { ROLE_FIELDS, type Settings } from "../lib/studio/formats";
import type { FieldSource } from "../lib/studio/mapper";
import { sheetList } from "../lib/studio/sheets";
import { msg, plainText } from "../lib/i18n/core";

function workbook(sheets: [string, string[][], number][], bookType: XLSX.BookType = "xlsx") {
  const wb = XLSX.utils.book_new();
  for (const [name, rows] of sheets) XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(rows), name);
  wb.Workbook = { Sheets: sheets.map(([, , hidden]) => ({ Hidden: hidden as 0 | 1 | 2 })) };
  return new Uint8Array(XLSX.write(wb, { type: "array", bookType }));
}
const SALES = [["Invoice Number", "Item Number", "Quantity"], ["1001", "P1", "2"]];

test("S12: hidden and very hidden sheets are listed as such, in workbook order", () => {
  const bytes = workbook([["Lookup", [["x"]], 1], ["Sales", SALES, 0], ["Config", [["y"]], 2]]);
  assert.deepEqual(sheetList(bytes), { names: ["Lookup", "Sales", "Config"], hidden: ["Lookup", "Config"] });
  assert.deepEqual(sheetList(workbook([["Only", SALES, 0]])), { names: ["Only"], hidden: [] });
});

test("S12: the first visible sheet opens by default, with a notice naming the hidden ones", async () => {
  for (const [bookType, name] of [["xlsx", "book.xlsx"], ["xls", "book.xls"]] as const) {
    const s = new Studio();
    await s.add([new File([workbook([["Lookup", [["secret"], ["1"]], 1], ["Sales", SALES, 0]], bookType)], name)], []);
    const f = s.state([]).files[0];
    assert.equal(f.settings.sheet, "Sales", bookType);
    assert.deepEqual(f.hiddenSheets, ["Lookup"]);
    assert.ok(f.preview.some(r => r.cells[0] === "1001"), `${bookType}: the rows come from Sales`);
    assert.ok(f.notices.some(n => plainText(n) === plainText(msg("sheet.hiddenSkipped", { sheets: "Lookup", sheet: "Sales" }))), bookType);
    // Choosing the hidden sheet is still allowed, and says so.
    await s.update(f.id, { sheet: "Lookup" });
    const chosen = s.state([]).files[0];
    assert.equal(chosen.settings.sheet, "Lookup");
    assert.ok(chosen.notices.some(n => plainText(n) === plainText(msg("sheet.hiddenChosen", { sheet: "Lookup" }))));
  }
});

test("S12: a workbook with no hidden sheet opens its first sheet with no notice", async () => {
  const s = new Studio();
  await s.add([new File([workbook([["Sales", SALES, 0], ["Other", [["z"]], 0]])], "plain.xlsx")], []);
  const f = s.state([]).files[0];
  assert.equal(f.settings.sheet, "Sales"); assert.deepEqual(f.hiddenSheets, []);
  assert.ok(!f.notices.some(n => /hide|hidden/i.test(plainText(n))));
});

// S13
const BASE: Settings = { sheet: null, headerRow: 0, headerDepth: 1, delimiter: ",", encoding: "utf-8", decimal: "dot", dateFormat: "YYYY-MM-DD" };

test("S13: percent helpers read a % sign and show an Excel percent cell as Excel does", () => {
  assert.deepEqual(cleanPercent("5%", "dot"), { value: "5", notes: ["percent"], sign: true });
  assert.deepEqual(cleanPercent(" 12,5 % ", "comma"), { value: "12.5", notes: ["percent"], sign: true });
  assert.deepEqual(cleanPercent("0.05", "dot"), { value: "0.05", notes: [], sign: false });
  assert.equal(cleanPercent("abc%", "dot").sign, false, "a % on something that is not a number is left for the import to refuse");
  assert.equal(cleanNumber("5%", "dot").value, "5%", "an amount or quantity column still refuses a percent sign");
  for (const [stored, shown] of [["0.05", "5%"], ["0.125", "12.5%"], ["1", "100%"], ["-0.05", "-5%"], ["0", "0%"], ["0.0001", "0.01%"], ["12", "1200%"]]) assert.equal(percentText(stored), shown, stored);
  for (const code of ["0%", "0.00%", 9, 10, '#,##0.0%;[Red]-#,##0.0%']) assert.ok(isPercentFormat(code as string), String(code));
  for (const code of ["0.00", '0.00" %"', "0.00\\%", 14, undefined]) assert.ok(!isPercentFormat(code as string), String(code));
});

test("S13: a discount of \"5%\" is five percent of list, whether the column is mapped as a percent or as a fraction", () => {
  const mapping: Record<string, FieldSource> = { line_id: { kind: "generate", lineNo: null }, invoice_id: { kind: "column", index: 0 }, product_id: { kind: "column", index: 1 }, customer_id: { kind: "column", index: 2 }, sale_date: { kind: "column", index: 3 }, quantity: { kind: "column", index: 4 }, list_amount: { kind: "unit", index: 5 }, discount_amount: { kind: "percent", index: 6 } };
  const settings = BASE;
  const at = (cell: string, kind: "percent" | "fraction") => canonicalRow("sales_history", { ...mapping, discount_amount: { kind, index: 6 } }, settings, ["1001", "A-1", "C-1", "2026-01-05", "3", "10.00", cell], 2, new Map(), new Map())[ROLE_FIELDS.sales_history.findIndex(f => f.name === "discount_amount")];
  assert.equal(at("5%", "percent"), "1.50"); assert.equal(at("5%", "fraction"), "1.50");
  assert.equal(at("5", "percent"), "1.50"); assert.equal(at("0.05", "fraction"), "1.50");
  assert.equal(at("12.5 %", "percent"), "3.75");
});

test("S13: a rebate rate column accepts \"5%\" as 5", () => {
  const rate = ROLE_FIELDS.rebate_agreement.findIndex(f => f.name === "rate_percent");
  const mapping = Object.fromEntries(ROLE_FIELDS.rebate_agreement.map((f, i) => [f.name, { kind: "column", index: i } as FieldSource]));
  const row = ROLE_FIELDS.rebate_agreement.map(f => f.name === "rate_percent" ? "2.5%" : f.name === "period_start" ? "2026-01-01" : f.name === "period_end" ? "2026-12-31" : "x");
  const notes = new Map();
  assert.equal(canonicalRow("rebate_agreement", mapping, BASE, row, 2, new Map(), notes)[rate], "2.5");
  assert.equal(notes.get("rate_percent")?.get("percent"), 1, "the cleaning summary says the sign was read");
});

test("S13: an Excel cell formatted as a percent is read as it is shown (0.05 is 5%)", async () => {
  const ws = XLSX.utils.aoa_to_sheet([["Invoice Number", "Item Number", "Quantity", "Unit Price", "Discount %"], ["1001", "P1", "3", "10.00", 0.05], ["1002", "P2", "1", "4.00", 0.125]]);
  ws["E2"].z = "0%"; ws["E3"].z = "0.0%";
  const wb = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb, ws, "Sales");
  const s = new Studio();
  await s.add([new File([new Uint8Array(XLSX.write(wb, { type: "array", bookType: "xlsx" }))], "pct.xlsx")], []);
  const f = s.state([]).files[0];
  assert.deepEqual(f.preview.filter(r => r.cells[0] !== "Invoice Number").map(r => r.cells[4]), ["5%", "12.5%"]);
  const d = f.fields.find(x => x.field === "discount_amount");
  assert.equal(d?.source.kind, "percent", "shown as percents, they stay a percent column");
});

test("S13: a \"Discount %\" column of 0-1 shares is suggested as a fraction of list, not 0.05 percent", async () => {
  const csv = "Invoice,Item,Customer,Date,Qty,Unit Price,Discount %\n1,A,C1,2026-01-05,3,10.00,0.05\n2,B,C1,2026-01-05,1,4.00,0.1\n3,C,C2,2026-01-06,2,5.00,0\n4,D,C2,2026-01-06,2,5.00,0.25\n";
  const s = new Studio(); await s.add([new File([csv], "pct.csv")], []);
  const d = s.state([]).files[0].fields.find(x => x.field === "discount_amount")!;
  assert.deepEqual(d.source, { kind: "fraction", index: 6 });
  const whole = csv.replace(/,0\.05\n/, ",5\n").replace(/,0\.1\n/, ",10\n").replace(/,0\.25\n/, ",25\n");
  const t = new Studio(); await t.add([new File([whole], "pct.csv")], []);
  assert.deepEqual(t.state([]).files[0].fields.find(x => x.field === "discount_amount")!.source, { kind: "percent", index: 6 }, "whole numbers stay percents");
});

test("S13: the streamed reader for large sheets reads percent cells the same way", async () => {
  const { sampleSheet } = await import("../lib/studio/xlsxstream");
  const ws = XLSX.utils.aoa_to_sheet([["Item Number", "Discount %", "Price"], ["P1", 0.05, 10], ["P2", 0.125, 4]]);
  ws["B2"].z = "0%"; ws["B3"].z = "0.00%"; ws["C2"].z = "0.00";
  const wb = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb, ws, "Sales");
  const grid = await sampleSheet(new Uint8Array(XLSX.write(wb, { type: "array", bookType: "xlsx", cellStyles: true })), "Sales");
  assert.deepEqual(grid.rows.slice(1).map(r => [r[1], r[2]]), [["5%", "10"], ["12.5%", "4"]]);
});
