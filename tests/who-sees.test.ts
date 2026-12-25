// Sharing programme PR 5.2 (24 Dec 2026): the "Who sees what" table (lib/roles/who-sees.ts) against one written out by hand, and its PDF.
import test from "node:test";
import assert from "node:assert/strict";
import { SEES_ROWS, labelsFor, whoSees, type SeesCell } from "../lib/roles/who-sees";
import { whoSeesPdf, HEAD_SIZE, ROLE_COL } from "../lib/reports/who-sees";
import { BUILT_PACKS, packCell } from "../lib/roles/matrix";
import { ROLE_LABEL } from "../lib/roles/access";
import { ALL_PACKS, RECOMMENDED, VAULT_ROLES, type AnyPack, type RoleId } from "../lib/sharing/catalog";
import type { Grid } from "../lib/relay/protocol";
import { schemaSql, SCHEMA_VERSION } from "../lib/vault/schema";
import type { Engine } from "../lib/vault/engine";
import { Pdf } from "../lib/margin/pdf";
import { say, translate } from "../lib/i18n/core";
import { duckdbConnection } from "./helpers/duckdb-node";

const ROLES = ["owner", "pricing_owner", "pricing_manager", "sales_manager", "sales_rep", "accountant", "admin"] as const;
// Y yes, R read only (with what is left out), o off, # never, - not shared yet. Columns in the order of ROLES.
const TABLE: Record<string, string[]> = {
  prices: ["Y", "Y", "R", "R", "R", "R guards", "R contracts,guards"], customers: ["Y", "Y", "R", "R", "R", "R", "o"], cost: ["Y", "Y", "R", "R", "#", "R cost_floors", "#"],
  supplier: ["Y", "Y", "R", "o", "#", "R", "#"], results: ["Y", "Y", "R", "R", "#", "R", "#"], documents: ["Y", "Y", "R", "R", "R", "o", "o"], quotes: ["Y", "Y", "Y", "Y", "Y", "#", "#"], reports: ["Y", "Y", "Y", "Y", "#", "Y", "#"],
};
const CODE: Record<SeesCell["state"], string> = { yes: "Y", read: "R", off: "o", never: "#", later: "-" };
const written = (c: SeesCell) => CODE[c.state] + (c.without.length ? " " + c.without.join(",") : "");
const row = (g: Grid | null, id: string) => { const r = whoSees(g).rows.find(x => x.id === id)!; return ROLES.map(role => written(r.cells[role])); };
const signed = (ticks: Partial<Record<RoleId, AnyPack[]>> = {}, people: Grid["people"] = [], namedOwner: string | null = null): Grid =>
  ({ v: "1", namedOwner, people, ticks: VAULT_ROLES.map(r => [r, ticks[r] ?? [...RECOMMENDED[r]]]) as Grid["ticks"] });

test("the standard table is the written one, with sharing not started and with the standard ticks signed", () => {
  assert.deepEqual(SEES_ROWS.map(r => r.id), Object.keys(TABLE));
  for (const id of Object.keys(TABLE)) { assert.deepEqual(row(null, id), TABLE[id], id); assert.deepEqual(row(signed(), id), TABLE[id], id); }
  assert.equal(whoSees(null).own, false); assert.equal(whoSees(signed()).own, true); assert.deepEqual(whoSees(signed()).people, []);
});

test("whatever an Owner ticks, a Sales Rep and Admin / IT never see cost, supplier terms or results", () => {
  const all = signed(Object.fromEntries(ROLES.map(r => [r, [...ALL_PACKS]])));
  for (const id of ["cost", "supplier", "results"]) { const cells = row(all, id); assert.equal(cells[4], "#", id); assert.equal(cells[6], "#", id); }
  assert.deepEqual(row(all, "prices"), ["Y", "Y", "R", "R", "R", "R", "R"]);
  // Nothing ticked: off where it can be turned on. What is not built stays "not shared yet".
  const none = signed(Object.fromEntries(ROLES.map(r => [r, []])));
  assert.deepEqual(row(none, "prices"), ["Y", "Y", "o", "o", "o", "o", "o"]); assert.deepEqual(row(none, "cost"), ["Y", "Y", "o", "o", "#", "o", "#"]); assert.deepEqual(row(none, "supplier"), ["Y", "Y", "o", "o", "#", "o", "#"]);
});

test("the table follows this workspace's ticks and names the people it does not tell about", () => {
  assert.equal(row(signed({ sales_rep: ["items", "customers", "book", "guards"] }), "prices")[4], "R contracts", "an unticked data set is named");
  assert.equal(row(signed({ admin: ["items", "book", "customers"] }), "customers")[6], "R");
  const g = signed({}, [{ userId: "a", role: "accountant", extras: ["guards"] }, { userId: "b", role: "sales_manager", extras: [] }, { userId: "c", role: "admin", extras: ["cost"] }, { userId: "d", role: "owner", extras: [] },
    { userId: "e", role: "accountant", extras: ["items", "documents", "competitors"] }, { userId: "f", role: "sales_rep", extras: [] }] as Grid["people"], "b");
  assert.deepEqual(whoSees(g).people.map(p => [p.userId, p.named, p.more]), [["a", false, ["guards"]], ["b", true, []], ["e", false, ["documents"]]], "only what a person really receives on top of the role");
  assert.deepEqual(whoSees({ ...g, namedOwner: "f" }).people.map(p => p.userId), ["a", "e"], "naming a Sales Rep gives them nothing");
});

test("the table says of every data set what the matrix and the cost lock say", () => {
  const { rows } = whoSees(signed());
  for (const p of BUILT_PACKS) for (const role of ROLES) {
    const c = rows.find(r => r.packs.includes(p))!.cells[role], m = packCell(role, p), where = `${role} ${p}`;
    if (m === "locked") assert.equal(c.state, "never", where); else if (m === "yes") assert.ok(["yes", "read"].includes(c.state) && !c.without.includes(p), where); else { assert.equal(m, "off", where); assert.ok(c.state === "off" || c.without.includes(p), where); }
  }
});

test("the PDF calls people what the page calls them, and only people of the signed list", () => {
  const g = signed({}, [{ userId: "a", role: "accountant", extras: ["guards"] }, { userId: "b", role: "sales_rep", extras: [] }, { userId: "c", role: "admin", extras: [] }] as Grid["people"]), stored = new Map([["a", "Ana"], ["b", "Ben"]]);
  assert.deepEqual([...labelsFor(g, stored, { a: "Ana (ana@example.invalid)\n", b: 7, z: "Stranger" })], [["a", "Ana (ana@example.invalid)"], ["b", "Ben"], ["c", "c"]]);
  for (const bad of [null, undefined, "x", ["a"], { a: " " }, { a: "x".repeat(401) }]) assert.equal(labelsFor(g, stored, bad).get("a"), "Ana"); assert.equal(labelsFor(null, stored, { a: "A" }).size, 0);
});

test("every data set this release sends stands in exactly one row", () => {
  const shown = SEES_ROWS.flatMap(r => "packs" in r ? [...r.packs] : []) as AnyPack[];
  assert.equal(new Set(shown).size, shown.length); assert.deepEqual(BUILT_PACKS.filter(p => !shown.includes(p)), []);
});

const pdfText = (bytes: Uint8Array) => [...Buffer.from(bytes).toString("latin1").matchAll(/\(((?:\\.|[^\\)])*)\) Tj/g)].map(m => m[1].replace(/\\([0-7]{3}|.)/g, (_, x: string) => x.length === 3 ? String.fromCharCode(parseInt(x, 8)) : x)).join(" ");
test("the PDF has every role in full, in each language, and no question mark for a letter it cannot write", async () => {
  const c = await duckdbConnection(); c.query(schemaSql(SCHEMA_VERSION));
  const e = { conn: { query: async (s: string) => c.query(s) } } as unknown as Engine;
  const g = signed({}, [{ userId: "a", role: "accountant", extras: ["guards"] }] as Grid["people"]);
  for (const locale of ["en", "es", "fr", "fr-CA"] as const) {
    const f = await whoSeesPdf(e, whoSees(g), new Map([["a", "Ana"]]), locale, "2026-12-24"), text = pdfText(f.bytes);
    assert.equal(f.name, "rebatehq-who-sees-what-2026-12-24.pdf"); assert.equal(Buffer.from(f.bytes.slice(0, 4)).toString(), "%PDF");
    for (const r of ROLES) for (const word of say(locale, ROLE_LABEL[r]).split(/\s+/)) { assert.ok(Pdf.widthOf(word, HEAD_SIZE) * 1.08 <= ROLE_COL - 10, `${locale}: ${word} fits its column`); assert.ok(text.includes(word), `${locale}: ${word}`); }
    assert.ok(text.includes("Ana")); assert.ok(!text.includes("?"), locale + ": a letter the PDF cannot write");
    for (const k of ["sees.never", "sees.later"] as const) assert.ok(text.includes(translate(locale, k).split(" ")[0]), `${locale} ${k}`);
  }
});
