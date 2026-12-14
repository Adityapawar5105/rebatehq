// Open Playground Phase 2 (blueprint section 22, item 44 (4)): the owner's own invoice file, checked in the tab.
import { currencyHeader, unresolvedCurrencyHeader } from "../lib/studio/mapper";
import { normalizeHeader } from "../lib/studio/formats";
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DEFINITE_LEAKS, DEMO_BLOCKED, monthsBack, needsCheck, splitAudit } from "../lib/vault/demo";
import { VaultService } from "../lib/vault/service";
import { Studio } from "../lib/studio/studio";
import type { Finding } from "../lib/margin/leaks";

const finding = (type: string, cents: string) => ({ id: type + cents, type, cents, lines: "1", label: "", title: "", scope: {}, formula: "", detail: "" }) as Finding;

test("definite losses are negative margins; the rest is worth reviewing, biggest first", () => {
  assert.deepEqual([...DEFINITE_LEAKS].sort(), ["below_cost", "negative_margin"]);
  const out = splitAudit([finding("discount_outlier", "500"), finding("below_cost", "4250"), finding("unrecovered_freight", "4000"), finding("small_order_loss", "90000"), finding("below_floor", "120")]);
  assert.deepEqual(out.definite.map(f => f.cents), ["4250"]);
  assert.deepEqual(out.review.map(f => f.type), ["small_order_loss", "unrecovered_freight", "discount_outlier", "below_floor"]);
  assert.equal(out.definiteCents, "4250"); assert.equal(out.reviewCents, "94620");
});

test("a typical invoice export maps with no check screen; a missing required column asks for one", async () => {
  const csv = "Invoice Date,Invoice Number,Line,Customer Number,Item Number,Quantity,Extended Price,Extended Cost,Freight\n2026-10-01,10001,1,C100,ITEM-1,2,100.00,80.00,0\n";
  const studio = new Studio(); await studio.add([new File([csv], "invoice-lines.csv")], []);
  const ok = studio.state([]).files[0];
  assert.equal(ok.role, "sales_history"); assert.equal(needsCheck(ok), false, JSON.stringify(ok.fields.map(f => [f.field, f.source.kind, f.confidence])));
  const noCustomer = new Studio(); await noCustomer.add([new File(["Invoice Date,Invoice Number,Item Number,Quantity,Extended Price\n2026-10-01,1,ITEM-1,2,100.00\n"], "lines.csv")], []);
  assert.equal(needsCheck(noCustomer.state([]).files[0]), true);
});

test("invoice currency codes are recognized or held for review, never confused with amounts", () => {
  for (const label of ["ISO Currency", "ISO_Currency_Code", "ISO 4217 Currency", "Document Currency", "Currency ISO Code"]) {
    assert.equal(currencyHeader(normalizeHeader(label)), true, label);
    assert.equal(unresolvedCurrencyHeader(normalizeHeader(label)), false, label);
  }
  for (const label of ["ERP Currency ID", "Accounting Currency", "Base CCY"]) {
    assert.equal(unresolvedCurrencyHeader(normalizeHeader(label)), true, label);
  }
  for (const label of ["Currency Amount", "Currency Rate", "Extended Cost", ""]) {
    assert.equal(unresolvedCurrencyHeader(normalizeHeader(label)), false, label);
  }
});

test("net imports ignore informational discounts and billed shipping is not a freight expense", async () => {
  for (const [amount, expected] of [["Net Price", "zero"], ["Net Unit Price", "zero"], ["Net Sales", "zero"], ["Net Amount", "zero"], ["Gross Amount", "column"]]) {
    const csv = "Invoice Date,Invoice Number,Line,Customer Number,Item Number,Quantity," + amount + ",Extended Cost,Discount Amount,Delivery Charge,Currency\n2026-10-01,101,1,C1,P1,1,90,85,10,5,EUR";
    const studio = new Studio();
    await studio.add([new File([csv], "sales.csv")], []);
    const fields = studio.state([]).files[0].fields;
    assert.equal(fields.find(f => f.field === "discount_amount")?.source.kind, expected);
    assert.equal(fields.find(f => f.field === "freight_amount")?.source.kind, "zero");
  }
});

test("a file over the tab's limit is checked on its recent months, counted from the first of the month", () => {
  assert.equal(monthsBack("2026-12-11", 3), "2026-10-01");
  assert.equal(monthsBack("2026-12-11", 12), "2026-01-01");
  assert.equal(monthsBack("2026-02-28", 6), "2025-09-01");
});

test("the own-file commands work only in a Playground worker and are never on the blocked list", async () => {
  assert.equal(DEMO_BLOCKED.has("demoClear"), false); assert.equal(DEMO_BLOCKED.has("demoAudit"), false);
  const s = new VaultService(() => undefined);
  await assert.rejects(s.demoClear(), (e: { code?: string }) => e.code === "DEMO");
  await assert.rejects(s.demoAudit(), (e: { code?: string }) => e.code === "DEMO");
  // The drop zone says only what the browser gate proves (P4), word for word.
  const en = readFileSync(new URL("../lib/i18n/locales/en.ts", import.meta.url), "utf8");
  assert.match(en, /"own\.privacy": "Your file is read by this browser tab\. RebateHQ's servers never receive it\."/);
  assert.doesNotMatch(en.match(/"own\.[^"]+": "[^"]*"/g)!.join("\n"), /never leaves your device|never leaves your computer/i, "the wider claim is the owner's decision D11");
});
