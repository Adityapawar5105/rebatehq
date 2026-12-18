// Stress test of 17 Dec 2026, Phase 2a: S20 (dates that read two ways, a heading used twice and a file wider than 256
// columns were handled with no word) and S21 (zero-width and text-direction characters kept in IDs, so "C1" and "C​1"
// were two customers). The Playground shows the same notices before its check (gate: importNotices).
import { test } from "node:test";
import assert from "node:assert/strict";
import { Studio, duplicateHeadings } from "../lib/studio/studio";
import { detectDateFormat } from "../lib/studio/formats";
import { cleanId } from "../lib/studio/clean";
import { CsvTokenizer, MAX_COLUMNS, widestRow } from "../lib/studio/text";
import { Normalizer, emptyStats } from "../lib/studio/rows";
import { plainText } from "../lib/i18n/core";

const HEADER = "Invoice Date,Invoice Number,Line,Customer Number,Item Number,Quantity,Extended Price,Extended Cost";
async function fileView(name: string, text: string) {
  const s = new Studio(); await s.add([new File([text], name)], []);
  return { studio: s, view: s.state([]).files[0] };
}

test("S21: zero-width, byte-order and text-direction characters are removed from IDs, and the cleaning is reported", () => {
  for (const hidden of ["\u200B", "\u200C", "\u200D", "\u200E", "\u200F", "\u202A", "\u202B", "\u202C", "\u202D", "\u202E", "\u2060", "\u2066", "\u2067", "\u2068", "\u2069", "\uFEFF", "\u00AD", "\u061C"]) {
    const out = cleanId(`C${hidden}1`);
    assert.equal(out.value, "C1", `U+${hidden.codePointAt(0)!.toString(16).toUpperCase()} stayed in the ID`);
    assert.deepEqual(out.notes, ["hidden"]);
  }
  assert.deepEqual(cleanId("\u202EP-00001\u202C"), { value: "P-00001", notes: ["hidden"] });
  assert.deepEqual(cleanId("C1"), { value: "C1", notes: [] }, "a clean ID is left alone");
  assert.deepEqual(cleanId("Ünïcødé-Kunde 7"), { value: "Ünïcødé-Kunde 7", notes: [] }, "visible letters are kept");
  // A hidden character next to a space still lets the other cleaning run.
  assert.deepEqual(cleanId("\u200B 'C1"), { value: "C1", notes: ["hidden", "apostrophe"] });
});

test("S21: two rows whose customer differs only by a hidden character load as one customer", async () => {
  const lines = [HEADER, "2026-10-01,1,1,C1,P1,1,100.00,80.00", "2026-10-02,2,1,C\u200B1,P\u202E1,1,100.00,80.00"].join("\n");
  const { studio } = await fileView("sales.csv", lines);
  await studio.update(studio.state([]).files[0].id, { confirmed: true });
  let staged = "";
  const engine = { conn: { query: async () => ({ toArray: () => [{ currency: "USD" }] }) },
    db: { registerFileHandle: async (_: string, file: File) => { staged = await file.text(); throw new Error("staged"); }, dropFile: async () => undefined } };
  await assert.rejects(studio.plan(engine as never, "scale", new AbortController().signal, () => undefined), (e: Error) => e.message === "staged");
  assert.doesNotMatch(staged, /[\u200B\u202E]/, "a hidden character reached the vault");
  const body = staged.trim().split("\n").slice(1);
  assert.equal(body.length, 2);
  for (const row of body) { assert.match(row, /"C1"|,C1,/); assert.match(row, /"P1"|,P1,/); }
});

test("S20: dates that can only be read one way each, in both orders, are flagged as mixed; one-way and ambiguous dates are unchanged", () => {
  assert.deepEqual(detectDateFormat([["13/04/2026"], ["04/13/2026"]]), { format: "MM/DD/YYYY", ambiguous: false, mixed: true });
  assert.deepEqual(detectDateFormat([["13-04-2026"], ["04-13-2026"]]), { format: "DD-MM-YYYY", ambiguous: false, mixed: true });
  assert.deepEqual(detectDateFormat([["13.04.2026"], ["04.13.2026"]]), { format: "DD.MM.YYYY", ambiguous: false, mixed: true });
  assert.deepEqual(detectDateFormat([["03/04/2026"]]), { format: "MM/DD/YYYY", ambiguous: true });
  assert.deepEqual(detectDateFormat([["25/03/2026"]]), { format: "DD/MM/YYYY", ambiguous: false });
  assert.deepEqual(detectDateFormat([["2026-03-05"], ["2026-12-31"]]), { format: "YYYY-MM-DD", ambiguous: false });
});

test("S20: the file view says when dates read two ways, are ambiguous, or are mixed", async () => {
  const amb = (await fileView("amb.csv", [HEADER, "03/04/2026,1,1,C1,P1,1,100,80"].join("\n"))).view;
  assert.ok(amb.notices.some(n => /could be day-first or month-first/.test(plainText(n))));
  const mixed = (await fileView("mixed.csv", [HEADER, "13/04/2026,1,1,C1,P1,1,100,80", "04/16/2026,2,1,C1,P1,1,100,80"].join("\n"))).view;
  const notice = mixed.notices.map(plainText).find(n => /only be day-first/.test(n));
  assert.ok(notice, "no notice for a mixed date order");
  assert.match(notice!, /MM\/DD\/YYYY was assumed, so rows written the other way will be left out/);
});

test("S20: a heading used twice names its columns and the one matched automatically", async () => {
  assert.deepEqual(duplicateHeadings(["Date", "Price", "Price (2)", "Cost", "price (3)", "Column F", "Column G"]), [{ heading: "Price", columns: [1, 2, 4] }]);
  assert.deepEqual(duplicateHeadings(["Date", "Price (2)"]), [], "a heading that merely ends in (2) is not a duplicate");
  const { view } = await fileView("dup.csv", ["Invoice Date,Invoice Number,Line,Customer Number,Item Number,Quantity,Extended Price,Extended Price,Extended Cost",
    "2026-04-03,1,1,C1,P1,1,100,999,80"].join("\n"));
  const notice = view.notices.map(plainText).find(n => /is used by columns/.test(n));
  assert.equal(notice, "The heading \"Extended Price\" is used by columns G, H. Column G is matched automatically: check that it is the one you want.");
  assert.equal(view.fields.find(f => f.field === "list_amount")?.column, "G", "the first of the two is the one matched");
});

test("S20: a file wider than 256 columns says how wide it is, and its rows are left out for their column count", async () => {
  const names = Array.from({ length: 2000 }, (_, i) => i < 8 ? HEADER.split(",")[i] : `Extra ${i}`);
  const data = names.map((_, i) => i < 8 ? ["2026-04-03", "1", "1", "C1", "P1", "1", "100", "80"][i] : "x");
  const text = [names.join(","), data.join(",")].join("\n");
  assert.equal(widestRow(text, ","), 2000);
  assert.equal(widestRow([HEADER, "a,b"].join("\n"), ","), 8);
  const { view } = await fileView("wide.csv", text);
  assert.ok(view.notices.map(plainText).includes("This file has 2,000 columns, and RebateHQ reads up to 256. Rows with more than 256 values will be left out. Save the file with only the columns you need."));
  // The row itself: rejected for its width, not for "a cell longer than 4,000 characters".
  const stats = emptyStats(), loaded: string[][] = [];
  const normalizer = new Normalizer({ headerRow: 0, headerDepth: 1 }, cells => { loaded.push(cells); }, stats);
  let index = 0;
  const tokenizer = new CsvTokenizer(",", (cells, record, oversized, cut, wide) => normalizer.accept(cells, record, index++, oversized, cut, wide));
  tokenizer.push(text); tokenizer.end();
  assert.equal(loaded.length, 0);
  assert.equal(stats.rejected, 1);
  assert.equal(plainText(stats.issues[0].message), `This row has more than ${MAX_COLUMNS} columns, and RebateHQ reads up to ${MAX_COLUMNS}. The row was not loaded: save the file with only the columns you need.`);
  // A file within the limit gets no such notice.
  const narrow = (await fileView("narrow.csv", [HEADER, "2026-04-03,1,1,C1,P1,1,100,80"].join("\n"))).view;
  assert.ok(!narrow.notices.some(n => /columns, and RebateHQ reads up to/.test(plainText(n))));
});
