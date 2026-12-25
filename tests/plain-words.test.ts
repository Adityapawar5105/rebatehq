// Sharing programme PR 5.3 (24 Dec 2026): normal screens speak plainly. "Pack" is "data set"; publishing, rotating, fingerprints, keys and the
// signed grid are how it works inside. The few texts for support staff stand under "Details for support" and are listed here by name.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { en } from "../lib/i18n/locales/en";
import { es } from "../lib/i18n/locales/es";
import { fr } from "../lib/i18n/locales/fr";
import { catalog } from "../lib/i18n/core";

/** Shown only inside the closed "Technical details" of "Details for support" (RelayPanel). */
const SUPPORT = ["relay.currentVerificationHeadEpoch", "relay.compareThisHeadWith"];
/** Benchmarks really are published: anonymous figures for everyone who takes part. */
const PUBLIC_FIGURES = /^bench\./;
/** Reports are called packs on purpose: the review pack and the audit pack, also where one is shared (PR 6.3) or belongs to a closed month (PR 6.4). */
const REPORT_PACKS = /^(auditpack|cadence)\.|^docs\.(emptyHelp|kind\.review_pack)|^months\.(pack|packTo|packNobody|noPack|takeBackPack|err\.packStays)$|^pagedesc\.reports|^glossary\.auditChain/;
const SHARING = /^(share|months|claims|results|docs|relay|people|devices|team|live|history|sees|quotes|users|licencePanel|api|vault\.crypto)\./;

const texts = (m: unknown): string[] => typeof m === "string" ? [m] : Object.values(m as Record<string, string>);
/** The words of a text without the names of its placeholders ({pack}). */
const words = (m: unknown) => texts(m).join(" ").replace(/\{[a-zA-Z]+\}/g, "");
const offending = (catalog: Record<string, unknown>, bad: RegExp, only?: RegExp) => Object.entries(catalog).filter(([k, m]) => (!only || (only.test(k) && !REPORT_PACKS.test(k))) && !SUPPORT.includes(k) && !PUBLIC_FIGURES.test(k) && bad.test(words(m))).map(([k, m]) => `${k}: ${words(m).slice(0, 90)}`);

test("no normal screen uses the words for how sharing works inside", () => {
  assert.deepEqual(offending(en, /\bpublish\w*|\brotat\w*|\bfingerprints?\b|\bkey versions?\b|\bepochs?\b|\brelays?\b|\bverification heads?\b/i), []);
  assert.deepEqual(offending(en, /\bpacks?\b/i).filter(x => !REPORT_PACKS.test(x.split(": ")[0])), []);
  assert.deepEqual(offending(en, /\bkeys?\b|\bsigned (?!in\b|out\b)|\bgrids?\b|\badministrators?\b/i, SHARING), []);
});

test("nor does the Spanish or the French", () => {
  // \b does not take é for a letter, so whole words are found by the letters around them.
  const word = (w: string) => new RegExp(`(?<!\\p{L})(?:${w})(?!\\p{L})`, "iu");
  assert.ok(word("clés?").test("la clé du") && !word("signée?s?").test("désigné"));
  assert.deepEqual(offending(es, word("paquetes?|publica\\p{L}*|claves?|huellas?|rotaci\\p{L}*|rotar|cuadrículas?|firmad[oa]s?"), SHARING), []);
  assert.deepEqual(offending(fr, word("paquets?|publi(?:er|é|ée|és|ées|ication|cation|cations)|clés?|empreintes?|rotations?|grilles?|signée?s?"), SHARING), []);
  // Canadian French keeps texts of its own for some keys, so it is read as people get it.
  assert.deepEqual(offending(catalog("fr-CA"), word("paquets?|publi(?:er|é|ée|és|ées|ication|cation|cations)|clés?|empreintes?|rotations?|grilles?|signée?s?"), SHARING), []);
});

test("no text promises that data never leaves the computer: the team's prices do, encrypted, and so does a cloud copy (owner's decision D11)", () => {
  const promise: Record<string, RegExp> = { en: /never leaves? (this|your) (device|computer|browser)|never uploaded|(prices|costs?|invoices)[^.]* never sent|kept only in this browser/i,
    es: /nunca sal(e|en) de este|nunca se suben|(precios|costos|facturas)[^.]* nunca se env/i, fr: /ne quitte(nt)? jamais cet|jamais téléversé|(prix|coûts|factures)[^.]* jamais envoy/i, "fr-CA": /ne quitte(nt)? jamais cet|jamais téléversé|(prix|coûts|factures)[^.]* jamais envoy/i };
  // Two are true: the passphrase of a vault never leaves, and cost never goes to a role that cannot see it.
  for (const l of ["en", "es", "fr", "fr-CA"] as const) assert.deepEqual(Object.entries(catalog(l)).filter(([k, m]) => !["onboard.vaultBody", "share.exportBody"].includes(k) && promise[l].test(words(m))).map(([k, m]) => `${k}: ${words(m).slice(0, 120)}`), [], l);
});

test("the technical texts stand inside the closed details only", () => {
  const panel = readFileSync("components/local/RelayPanel.tsx", "utf8"), from = panel.indexOf('data-testid="relay-support"'), inner = panel.indexOf("relay.techDetails"), end = panel.indexOf("</details>", inner);
  assert.ok(from > 0 && inner > from); for (const k of SUPPORT) { const at = panel.indexOf(k); assert.ok(at > inner && at < end, k); assert.equal(panel.indexOf(k, at + 1), -1, `${k} is used once`); }
});

test("what the sharing card says about prices is true: prices, customers and cost are shared, invoice lines are not", async () => {
  const { PACKS } = await import("../lib/sharing/packs");
  const tables = Object.values(PACKS).flatMap(p => p.parts.map(x => x.table)); assert.ok(tables.includes("products")); assert.ok(!tables.some(t => /sales|invoice|purchases/.test(t)), tables.join());
  assert.doesNotMatch(words(en["relay.onboard.notShared"]), /never sent/i);
});
