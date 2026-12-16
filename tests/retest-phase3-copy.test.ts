// QA retest, Phase 3 (16 Dec 2026): copy and polish. N3 the Playground points to Back to the sample instead of a reload;
// N4 a file refused as it is read names itself, starting with a capital; N5 the amount help matches what the import does;
// N7 the valid-rows button counts one left-out row in the singular.
import test from "node:test";
import assert from "node:assert/strict";
import { Studio } from "../lib/studio/studio";
import { cleanNumber } from "../lib/studio/clean";
import { LOCALES, say, msg } from "../lib/i18n/core";

const locales = LOCALES.filter(l => l !== "en");

test("N3: the Playground never tells the person to reload the page to see the sample again", () => {
  for (const locale of LOCALES) for (const key of ["own.home.role", "own.replaces"] as const) {
    const text = say(locale, msg(key));
    assert.doesNotMatch(text, /reload|recargue|rechargez/i, `${locale} ${key}: ${text}`);
  }
  assert.match(say("en", msg("own.replaces")), /Back to the sample/);
  assert.match(say("en", msg("own.home.role")), /Data Hub › Import files and choose Back to the sample/);
  assert.match(say("es", msg("own.home.role")), /Volver a la muestra/);
  assert.match(say("fr", msg("own.home.role")), /Revenir à l'exemple/);
});

test("N4: a PDF renamed .csv is refused with a message that starts with the file's name, not a lowercase word", async () => {
  const s = new Studio();
  const error = await s.add([new File([new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x37, 0x0a])], "report.csv")], []).then(() => null, e => e as Error & { code?: string });
  assert.ok(error, "the PDF was not refused");
  assert.equal(error.code, "NOT_TEXT");
  assert.match(error.message, /^report\.csv is not a CSV or text file: it starts like a PDF file\./);
  assert.doesNotMatch(error.message, /^report\.csv: /, "the name is not repeated as a prefix");
  for (const locale of locales) assert.match(say(locale, error.message), /^report\.csv /, `${locale} does not start with the file name`);
});

test("N5: the amount help no longer says currency symbols are not allowed, because the import removes them", () => {
  assert.deepEqual(cleanNumber("$99.10", "dot"), { value: "99.10", notes: ["symbols"] });
  assert.deepEqual(cleanNumber("USD 1,234.50", "dot"), { value: "1234.50", notes: ["symbols", "grouping"] });
  assert.deepEqual(cleanNumber("1.234,50 €", "comma"), { value: "1234.50", notes: ["symbols", "grouping"] });
  for (const locale of LOCALES) {
    for (const text of [say(locale, msg("shell.columns.note")), say(locale, msg("issue.useANonNegative", { value: msg("issue.decimalDot") }))]) {
      assert.doesNotMatch(text, /no currency symbols|sin símbolos de moneda|sans symbole monétaire/i, `${locale}: ${text}`);
    }
  }
  assert.match(say("en", msg("shell.columns.note")), /currency sign or code and thousands separators: RebateHQ removes them, rounds to the cent/);
  assert.match(say("en", msg("issue.useANonNegative", { value: msg("issue.decimalDot") })), /with a dot as the decimal separator/);
});

test("N7: the valid-rows button counts one left-out row in the singular, in every language", () => {
  assert.equal(say("en", msg("own.loadValid", { loaded: "9", rejected: "1", count: 1 })), "Check the 9 valid rows and leave out the one row that failed");
  assert.equal(say("en", msg("own.loadValid", { loaded: "8", rejected: "2", count: 2 })), "Check the 8 valid rows and leave out the 2 rows that failed");
  for (const locale of LOCALES) assert.doesNotMatch(say(locale, msg("own.loadValid", { loaded: "9", rejected: "1", count: 1 })), /\b1 (others|otras|autres)\b|otras 1\b/, locale);
});
