// Stress test of 17 Dec 2026, Phase 2d: copy, Playground and engine fixes (S29, S30, S31).
import test from "node:test";
import assert from "node:assert/strict";
import { issueMessage } from "../lib/studio/load";
import { cleanNumber } from "../lib/studio/clean";
import { Studio, currencyCode, isNumberCell } from "../lib/studio/studio";
import { overallScore } from "../lib/studio/health";
import { StudioError, type Settings } from "../lib/studio/formats";
import { msg, plainText } from "../lib/i18n/core";

const settings: Settings = { sheet: null, headerRow: 0, headerDepth: 1, delimiter: ",", encoding: "utf-8", decimal: "dot", dateFormat: "YYYY-MM-DD" };

test("S29: a sales quantity of 0 is told it must be above zero; a purchases quantity keeps its own rule", () => {
  // The field was found by name across every role, so a sales quantity got the purchases rule ("non-negative").
  assert.match(plainText(issueMessage("quantity:invalid", settings, "sales_history")), /^Use a quantity above zero/);
  assert.match(plainText(issueMessage("quantity:invalid", settings, "purchases")), /^Use a non-negative number/);
  assert.match(plainText(issueMessage("on_hand:invalid", settings, "inventory")), /^Use a non-negative number/);
});

test("S29: US$ and other dollar signs with country letters are read in amounts and currency cells", () => {
  assert.deepEqual(cleanNumber("US$1,234.00", "dot").value, "1234.00");
  assert.deepEqual(cleanNumber("CA$ 12.50", "dot").value, "12.50");
  assert.deepEqual(cleanNumber("$5", "dot").value, "5");
  assert.ok(isNumberCell("US$1,234.00"), "US$1,234.00 is not seen as a number");
  for (const [cell, code] of [["US$", "USD"], ["us$", "USD"], ["C$", "CAD"], ["AU$", "AUD"], ["NZ$", "NZD"], ["€", "EUR"], ["£", "GBP"], ["usd", "USD"]])
    assert.equal(currencyCode(cell), code, cell);
  assert.equal(currencyCode("$"), "$", "a bare $ names no currency");
  assert.equal(currencyCode("XX$"), "XX$");
});

test("S29: the finance receipt has no refresh counter, and the vendor grid names a missing earlier cost", () => {
  const receipt = plainText(msg("finance.receipt", { currency: "USD", claims: "1,200", at: "18/12/2026, 10:00" }));
  assert.equal(receipt, "USD · Claims 1,200 · Made 18/12/2026, 10:00");
  assert.doesNotMatch(receipt, /Revision/);
  assert.equal(plainText(msg("vendor.noPreviousCost")), "None on file");
});

test("S30: the Playground bar says where exported files go", () => {
  const bar = plainText(msg("demo.bar.clears"));
  assert.match(bar, /files you export go only to your downloads/);
  assert.match(bar, /Closing this tab clears everything/);
});

test("S31: the health score shows 100 only when every part is 100", () => {
  assert.equal(overallScore([100, 100, 100, 100, 99]), 99);
  assert.equal(overallScore([100, 100, 100]), 100);
  assert.equal(overallScore([90, 80]), 85);
  assert.equal(overallScore([]), null);
});

test("S31: a second check of the batch is refused while one is running, and allowed once it ends", async () => {
  const s = new Studio();
  await s.add([new File(["Invoice Date,Invoice Number,Line,Customer Number,Item Number,Quantity,Extended Price\n2026-10-01,1,1,C1,P1,1,10.00"], "s.csv")], []);
  let release!: () => void;
  const gate = new Promise<void>(r => { release = r; });
  // The first check waits inside its first query; the second starts meanwhile.
  const engine = { conn: { query: async () => { await gate; throw new Error("stop"); } } };
  const first = s.plan(engine as never, "scale", new AbortController().signal, () => undefined);
  await assert.rejects(s.plan(engine as never, "scale", new AbortController().signal, () => undefined),
    (e: unknown) => e instanceof StudioError && /already running/.test(plainText(e.message)));
  release();
  await assert.rejects(first, /stop/);
  // After the first ends, a new check is allowed (it reaches the engine again rather than the guard).
  await assert.rejects(s.plan({ conn: { query: async () => { throw new Error("again"); } } } as never, "scale", new AbortController().signal, () => undefined), /again/);
});
