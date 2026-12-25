// Sharing programme PR 1.3 (22 Dec 2026): the expected rights of all seven roles, written out by hand and compared with what the
// code gives (lib/roles/matrix.ts, the sidebar's page registry and the worker's own checks). Change a rule and this table together.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { BUILT_PACKS, ROLE_MATRIX, mayDo, packCell, type PackCell, type RoleAction } from "../lib/roles/matrix";
import { ALL_PACKS, COST_PACKS, VAULT_ROLES, packsFor, RECOMMENDED, type AnyPack, type RoleId } from "../lib/sharing/catalog";
import { ACTIONS, capsFor, intersect, sectionsFor, type Cap } from "../lib/roles/access";
import { ROLE_IDS, SCHEMA_VERSION, schemaSql } from "../lib/vault/schema";
import { SECTION_HASH, SUBTABS, sectionPages } from "../components/local/subtabs";
import { VaultService } from "../lib/vault/service";
import { duckdbConnection } from "./helpers/duckdb-node";

const ROLES = ["owner", "pricing_owner", "pricing_manager", "sales_manager", "sales_rep", "accountant", "admin"] as const;
// Y received, o the Owner can turn it on, # never, - would be received but is not sent yet. Columns in the order of ROLES.
const PACKS: Record<AnyPack, string> = {
  items: "Y Y Y Y Y Y Y", customers: "Y Y Y Y Y Y o", book: "Y Y Y Y Y Y Y", contracts: "Y Y Y Y Y Y o", guards: "Y Y Y Y Y o o",
  cost: "Y Y Y Y # Y #", cost_floors: "Y Y Y Y # o #", supplier: "Y Y Y o # Y #", rules: "- - - o # o #", competitors: "- - - o # o #", documents: "Y Y Y Y Y o o", results: "Y Y Y Y # Y #",
};
const CELL: Record<string, PackCell> = { Y: "yes", o: "off", "#": "locked", "-": "later" };
const DOES: Record<RoleAction, string> = {
  seeCost: "Y Y Y Y . Y .", checkPrice: "Y Y Y Y Y . .", changePrices: "Y Y Y . . . .", approvePrices: ". Y . . . . .", approveQuotes: "Y Y . Y . . .", importFiles: "Y Y Y . . . .",
  exportFinance: "Y Y Y Y . Y .", manageClaims: "Y Y Y . . Y .", changeRoles: "Y Y . . . . Y", openAudit: "Y Y Y . . Y Y", backUp: "Y Y . . . . Y", sendToTeam: "Y Y . . . . .",
};
const margin = ["margin-waterfall", "margin-health", "margin-bridge", "margin-competitors", "margin-service"], data = ["data-hub-import", "data-hub-fix", "data-hub-cleanup", "data-hub-records"];
const pricing = ["pricing-rules", "pricing-grid", "pricing-landed", "pricing-planner", "pricing-versions", "pricing-exceptions", "pricing-expiry", "pricing-simulator"];
const quotes = ["quotes-check", "quotes-new", "quotes-history", "quotes-winloss"], rebates = ["rebates-customer", "rebates-claims", "rebates-purchases", "rebates-supplier"], vendors = ["vendors-review", "vendors-ppv", "vendors-index", "vendors-dead"];
const reports = ["reports-review", "reports-leak", "reports-roi", "reports-benchmarks"], shared = "reports-documents", own = ["settings-general", "settings-cloud"];
const manage = ["settings-currency", "settings-glossary", "settings-passphrase", "settings-storage", "settings-offline", "settings-team"];
const everything = [...data, ...margin, ...pricing, ...quotes, "quotes-inbox", ...rebates, ...vendors, ...reports, "reports-scorecard", "reports-audit", shared, ...own, ...manage, "settings-branding", "settings-backup"];
/** PR 5.1b: sharing is a part of the team page; only the two roles without that page have Settings › Sharing. */
/** Every page each role opens on Scale with team sharing on (Home has no sub-page). */
const PAGES: Record<RoleId, string[]> = {
  owner: everything, pricing_owner: everything, pricing_manager: everything.filter(p => !["quotes-inbox", "settings-backup"].includes(p)),
  sales_manager: [...margin, "pricing-rules", ...quotes, "quotes-inbox", ...rebates, ...vendors, ...reports, "reports-scorecard", shared, ...own, "settings-sharing"],
  sales_rep: ["pricing-rules", ...quotes, "rebates-customer", "reports-scorecard", shared, ...own, "settings-sharing"],
  accountant: [...margin, "pricing-rules", ...rebates, ...vendors, ...reports, "reports-audit", shared, ...own, ...manage],
  admin: ["pricing-rules", "reports-audit", shared, ...manage, "settings-general", "settings-backup", "settings-cloud"],
};
const pagesFor = (caps: Cap[]) => sectionsFor(caps).flatMap(s => sectionPages(s as never, { caps, tier: "scale", sharing: true, cloud: true }).map(p => p.hash));

test("the seven roles are the same seven everywhere", () => {
  assert.deepEqual([...VAULT_ROLES], [...ROLES]); assert.deepEqual([...ROLE_IDS], [...ROLES]); assert.deepEqual(ROLE_MATRIX.map(r => r.role), [...ROLES]);
});

test("the data each role receives is the written table, and is what a signed grid with the default ticks gives", () => {
  assert.deepEqual(Object.keys(PACKS), [...ALL_PACKS]);
  ROLES.forEach((role, i) => {
    for (const p of ALL_PACKS) assert.equal(packCell(role, p), CELL[PACKS[p].split(" ")[i]], `${role} · ${p}`);
    assert.deepEqual(packsFor(role, false, RECOMMENDED).filter(p => BUILT_PACKS.includes(p)), ALL_PACKS.filter(p => packCell(role, p) === "yes"), role);
    // Whatever an Owner ticks, a locked cell stays closed.
    const all = Object.fromEntries(ROLES.map(r => [r, ALL_PACKS])); assert.deepEqual(ALL_PACKS.filter(p => !packsFor(role, false, all, ALL_PACKS).includes(p)), ALL_PACKS.filter(p => packCell(role, p) === "locked"), role);
  });
  for (const role of ["sales_rep", "admin"] as const) for (const p of COST_PACKS) assert.equal(packCell(role, p), "locked", "decision 16");
});

test("what each role may do is the written table", () => {
  for (const [action, row] of Object.entries(DOES) as [RoleAction, string][]) ROLES.forEach((role, i) => assert.equal(mayDo(role, action), row.split(" ")[i] === "Y", `${role} · ${action}`));
  assert.ok(capsFor("owner", true).includes("approve"), "an Owner approves price changes once named Pricing Owner"); assert.ok(!capsFor("sales_rep", true).includes("cost"), "a Sales Rep gains nothing by being named");
});

test("each role opens exactly the written pages, and no page is missing from the table", () => {
  for (const role of ROLES) assert.deepEqual(pagesFor(capsFor(role, false)).sort(), [...PAGES[role]].sort(), role);
  assert.deepEqual(SUBTABS.filter(s => s.hash && s.nav !== false).map(s => s.hash).sort(), [...everything, "settings-sharing"].sort(), "a new page is added to this table");
  for (const role of ROLES) for (const s of sectionsFor(capsFor(role, false))) assert.ok(s in SECTION_HASH, `${role}: unknown section ${s}`);
});

type Conn = Awaited<ReturnType<typeof duckdbConnection>>;
async function as(c: Conn, role: RoleId) {
  c.query(`DELETE FROM role_assignments; INSERT INTO role_assignments VALUES('me','Me','${role}','x','2026-01-01'),('boss','Boss','owner','x','2026-01-01')`);
  const s = new VaultService(() => undefined) as unknown as Record<string, unknown> & Pick<VaultService, "access" | "guard" | "rolePreview" | "roleList">;
  s.engine = { conn: { query: async (sql: string) => c.query(sql) } }; s.identity = { userId: "me", tenantId: "t" }; s.licence = { tier: "scale", assert() {}, guard() {}, view: () => null, claims: { tier: "scale" }, writable: true };
  return s;
}
test("the worker allows and refuses each role what the table says, and an Owner can preview all seven", async () => {
  const c = await duckdbConnection();
  try {
    c.query(`ATTACH ':memory:' AS matrix_${process.pid}; USE matrix_${process.pid};`); c.query(schemaSql(SCHEMA_VERSION)); c.query(`INSERT INTO vault_meta(id,schema_version,tier,scope,audit_tip,audit_count,pricing_revision) VALUES(1,${SCHEMA_VERSION},'scale','unit','tip',0,0)`);
    for (const role of ROLES) {
      const s = await as(c, role), access = await s.access(); assert.deepEqual([access.role, access.sections], [role, ROLE_MATRIX.find(r => r.role === role)!.sections]);
      for (const [action, { cap }] of Object.entries(ACTIONS)) if (cap) {
        const allowed = capsFor(role, false).includes(cap); if (allowed) await s.guard(cap); else await assert.rejects(s.guard(cap), /cannot do this/, `${role} · ${action}`);
      }
      // Only an Owner may look through another role; anyone may leave a preview.
      if (role !== "owner") { await assert.rejects(s.rolePreview("sales_rep"), /Only an Owner/); assert.equal((await s.rolePreview(null)).canPreview, false); }
    }
    const owner = await as(c, "owner"); assert.equal((await owner.roleList()).canPreview, true);
    for (const role of ROLES) {
      const list = await owner.rolePreview(role); assert.equal(list.canPreview, true, "still the Owner underneath");
      assert.deepEqual([list.you.role, list.you.viewAs], [role, role]); assert.deepEqual(pagesFor(list.you.caps).sort(), [...PAGES[role]].sort(), `preview ${role}`);
      assert.deepEqual(list.you.caps, intersect(capsFor("owner", false), capsFor(role, false)), "a preview only removes");
    }
    await assert.rejects(owner.rolePreview("boss" as never)); assert.equal((await owner.rolePreview(null)).you.viewAs, null);
  } finally { c.close(); }
});

test("the preview is announced once, and only an Owner is offered it", () => {
  const shell = readFileSync("components/local/VaultApp.tsx", "utf8"), roles = readFileSync("components/local/RolesView.tsx", "utf8");
  assert.equal(shell.match(/data-testid="preview-banner"/g)?.length, 1); assert.doesNotMatch(roles, /previewingThatRole/, "no second message on the page");
  assert.match(roles, /\{list\.canPreview && <label/); assert.match(readFileSync("components/local/ShareGrid.tsx", "utf8"), /from "@\/lib\/roles\/matrix"/, "the sharing table uses the same lock");
});
