// QA 10 Dec 2026, RHQ-04: on Starter, Review packs and Team compliance showed "Customer rebates require
// Professional or Scale." Each gated page names itself. The gate itself is right (blueprint section 14).
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { en } from "../lib/i18n/locales/en";
import { es } from "../lib/i18n/locales/es";
import { fr } from "../lib/i18n/locales/fr";

const text = (catalog: Record<string, unknown>, key: string) => String(catalog[key]);

test("the Starter notices on Review packs and Team compliance are their own, in every language", () => {
  const source = readFileSync("components/local/ReportsView.tsx", "utf8");
  assert.ok(!source.includes("rebate.proRequired"), "ReportsView must not borrow the customer-rebates notice");
  assert.ok(source.includes("t('cadence.reviewNeedsPro')") && source.includes("t('cadence.scoreNeedsPro')"));
  for (const [name, catalog] of [["en", en], ["es", es], ["fr", fr]] as const) {
    for (const key of ["cadence.reviewNeedsPro", "cadence.scoreNeedsPro"]) {
      assert.notEqual(text(catalog, key), text(catalog, "rebate.proRequired"), `${name} ${key} still reads like the rebates notice`);
      assert.match(text(catalog, key), /Professional/, `${name} ${key} names the plan`);
    }
  }
  assert.equal(text(en, "cadence.reviewNeedsPro"), `${text(en, "cadence.reviewTab")} require Professional or Scale.`);
  assert.equal(text(en, "cadence.scoreNeedsPro"), `${text(en, "cadence.scoreTab")} requires Professional or Scale.`);
});
