// Stress test plan, Phase 2 (15 Dec 2026): import polish. F13 non-text files, F14 derived options for number columns only,
// F15 the currency list, F16 abbreviated headers, F17 no hidden characters in shown messages.
import test from "node:test";
import assert from "node:assert/strict";
import { Studio, isNumberCell, numericColumns } from "../lib/studio/studio";
import { binaryFormat } from "../lib/studio/text";
import { suggestMapping } from "../lib/studio/mapper";
import { CURRENCIES, STORED_CURRENCIES, batchFx, currencyChoices, currencyCode } from "../lib/vault/currency";
import { msg, plainText } from "../lib/i18n/core";
import { readable } from "../components/ui/readable";

const TAGS = /[\u{E0000}-\u{E007F}⁣]/u;
async function addError(file: File) {
  try { await new Studio().add([file], []); } catch (e) { return plainText((e as Error).message); }
  assert.fail(`${file.name} was accepted`);
}

test("F13: a PDF or workbook renamed .csv is refused by name, not shown as columns", async () => {
  const pdf = new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x37, 0x0a, 0x25, 0xe2, 0xe3, 0xcf, 0xd3, 0x0a, 0x31, 0x20, 0x30, 0x20, 0x6f, 0x62, 0x6a]);
  assert.match(await addError(new File([pdf], "report.csv")), /report\.csv: this is not a CSV or text file: it starts like a PDF file/);
  assert.match(await addError(new File([new Uint8Array([0x50, 0x4b, 0x03, 0x04, 1, 2, 3, 4])], "book.txt")), /starts like a XLSX \/ ZIP file/);
  const noise = new Uint8Array(4096).map((_, i) => (i * 7919) % 256);
  assert.match(await addError(new File([noise], "dump.csv")), /it holds binary data/);
});

test("F13: text in every supported encoding still reads as text", () => {
  const utf8 = new TextEncoder().encode("Invoice,Amount\nA-1,10.00\n\fpage 2\n");
  assert.equal(binaryFormat(utf8, "utf-8"), null);
  const utf16 = new Uint8Array([0xff, 0xfe, ...Array.from("Invoice,Amount\n").flatMap(c => [c.charCodeAt(0), 0])]);
  assert.equal(binaryFormat(utf16, "utf-16le"), null);
  assert.equal(binaryFormat(new Uint8Array([0x43, 0x61, 0x66, 0xe9, 0x2c, 0x31, 0x0a]), "windows-1252"), null);
});

test("F14: only number columns are offered for \"× quantity\" and \"% of list\"", async () => {
  assert.deepEqual(["12", "-3.50", "(1,200.00)", "$4.10", "EUR 9,95", "12%", "1 234,5", ".5", "100-"].map(isNumberCell), Array(9).fill(true));
  assert.deepEqual(["2026-10-01", "01/10/2026", "01.10.2026", "C-001", "Widget", "N/A", "-"].map(isNumberCell), Array(7).fill(false));
  assert.deepEqual(numericColumns(3, [["2026-10-01", "5", "A"], ["2026-10-02", "6", "B"]]), [false, true, false]);
  // One stray "N/A" in twenty filled cells is tolerated; an empty column counts as numeric.
  assert.deepEqual(numericColumns(2, [...Array.from({ length: 19 }, () => ["1", ""]), ["N/A", ""]]), [true, true]);
  const s = new Studio(); await s.add([new File(["Invoice Date,Customer,Item,Qty,Unit Price\n2026-10-01,C1,P1,2,5.00\n2026-10-02,C2,P2,1,7.50\n"], "sales.csv")], []);
  // QA retest N2: a quantity heading ("Qty") is a number column but not a money amount, so only "Unit Price" is offered.
  assert.deepEqual(s.state([]).files[0].moneyColumns, [false, false, false, false, true]);
});

test("F15: withdrawn currencies and non-cash units are not offered; a stored one keeps working", () => {
  for (const code of ["HRK", "XDR", "XSU", "CUC", "ZWL"]) assert.ok(!CURRENCIES.includes(code), code);
  for (const code of ["USD", "EUR", "CAD", "GBP", "MXN", "XCD"]) assert.ok(CURRENCIES.includes(code), code);
  assert.throws(() => currencyCode("HRK"), /currency/i);
  assert.ok(STORED_CURRENCIES.includes("HRK"));
  // A workspace set to HRK before the trim still imports in its own currency and shows it in the picker.
  assert.equal(batchFx("HRK", "HRK", "1").workspaceCurrency, "HRK");
  assert.throws(() => batchFx("HRK", "EUR", "7.5"));
  assert.equal(currencyChoices("HRK")[0], "HRK");
  assert.equal(currencyChoices("USD"), CURRENCIES);
});

test("F16: abbreviated sales headers map without manual choices", () => {
  const fields = Object.fromEntries(suggestMapping("sales_history", ["Inv #", "Inv Dt", "Cust", "SKU", "Qty", "Ext Amt", "Ext Cost", "Disc", "Frt"]).map(f => [f.field, f.source]));
  assert.deepEqual(fields.invoice_id, { kind: "column", index: 0 });
  assert.deepEqual(fields.sale_date, { kind: "column", index: 1 });
  assert.deepEqual(fields.customer_id, { kind: "column", index: 2 });
  assert.deepEqual(fields.product_id, { kind: "column", index: 3 });
  assert.deepEqual(fields.list_amount, { kind: "column", index: 5 });
  assert.deepEqual(fields.discount_amount, { kind: "column", index: 7 });
  assert.deepEqual(fields.freight_amount, { kind: "column", index: 8 });
});

test("F17: a worker message shown in a notice carries no hidden characters", async () => {
  const raw = msg("import.chooseANonEmpty", { name: "empty.csv" });
  assert.match(raw, TAGS);
  const shown = readable(raw) as string;
  assert.doesNotMatch(shown, TAGS);
  assert.equal(shown, "empty.csv: choose a non-empty file with a name under 200 characters.");
  const parts = readable(["Check failed: ", raw]) as string[];
  assert.ok(parts.every(p => !TAGS.test(p)));
  // The empty-file refusal the stress test copied from the screen.
  assert.doesNotMatch(readable((await addError(new File([""], "empty.csv")))) as string, TAGS);
  assert.equal(readable("plain text"), "plain text");
});
