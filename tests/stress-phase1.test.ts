// Stress test plan, Phase 1 (15 Dec 2026): F8 currency refusals name the row, the value and the column; F9 the spreadsheet
// library installs from the repository; F12 unreviewed languages are labelled as drafts.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { Studio } from "../lib/studio/studio";
import { StudioError } from "../lib/studio/formats";
import { LOCALES, LOCALE_NAMES, UNREVIEWED, plainText } from "../lib/i18n/core";

const HEADER = "Invoice Date,Invoice Number,Line,Customer Number,Item Number,Quantity,Extended Price,Extended Cost,ISO Currency";
const engine = { conn: { query: async () => ({ toArray: () => [{ currency: "USD" }] }) } };
// QA retest F8 (16 Dec 2026): a row in another currency is now left out and the rest load (tests/retest-phase2-import);
// the whole file is refused only when no row is in its own currency, and that refusal names its first row.
async function refusal(currency: string) {
  const rows = [HEADER, ...Array.from({ length: 4 }, (_, i) => `2026-10-0${i + 1},${i},1,C1,P1,1,100.00,80.00,${currency}`)].join("\n");
  const s = new Studio(); await s.add([new File([rows], "mixed.csv")], []);
  const f = s.state([]).files[0];
  await s.update(f.id, { sourceCurrency: "EUR", fxRate: "1.1", confirmed: true });
  try { await s.plan(engine as never, "scale", new AbortController().signal, () => undefined); }
  catch (e) { assert.ok(e instanceof StudioError, String(e)); return plainText(e.message); }
  assert.fail("a file with no row in its own currency was not refused");
}

test("F8: a row in another ISO currency names the row, the value found and the column", async () => {
  assert.match(await refusal("CAD"), /^Row 2 needs currency EUR, but column I \(ISO Currency\) says CAD\./);
});
test("F8: a currency the cent-based engine cannot convert is named, with its row and column", async () => {
  assert.match(await refusal("jpy"), /^Row 2 is in JPY \(column I \(ISO Currency\)\), and this file is set to EUR\./);
  assert.match(await refusal("XX$"), /^Row 2 is in XX\$ /);
  // Stress test S29 (17 Dec 2026): US$ is read as USD, so it is named as another currency, not an unreadable one.
  assert.match(await refusal("US$"), /^Row 2 needs currency EUR, but column I \(ISO Currency\) says USD\./);
});
test("F8: an empty currency cell names the row and the column", async () => {
  assert.match(await refusal(""), /^Row 2 needs currency EUR, but its cell in column I \(ISO Currency\) is empty\./);
});

test("F9: the spreadsheet library installs from the repository, with the integrity the CDN copy had", () => {
  const pkg = JSON.parse(readFileSync("package.json", "utf8")), lock = readFileSync("pnpm-lock.yaml", "utf8");
  assert.equal(pkg.dependencies.xlsx, "file:vendor/npm/xlsx-0.20.3.tgz");
  assert.ok(!lock.includes("cdn.sheetjs.com"), "the lockfile still downloads from cdn.sheetjs.com");
  const integrity = "sha512-" + createHash("sha512").update(readFileSync("vendor/npm/xlsx-0.20.3.tgz")).digest("base64");
  assert.equal(integrity, "sha512-oLDq3jw7AcLqKWH2AhCpVTZl8mf6X2YReP+Neh0SJUzV/BdZYjth94tG5toiMB1PPrYtxOCfaoUCkvtuH+3AJA==");
  assert.ok(lock.includes(`integrity: ${integrity}, tarball: file:vendor/npm/xlsx-0.20.3.tgz`));
});

test("F12: every language a native speaker has not reviewed is named as a draft in its own language", () => {
  for (const l of LOCALES) assert.equal(/borrador|brouillon/.test(LOCALE_NAMES[l]), UNREVIEWED.has(l), l);
  assert.equal(UNREVIEWED.has("en"), false);
});
