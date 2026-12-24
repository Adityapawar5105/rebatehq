// Sub-tabs in the command palette (16 Nov 2026, blueprint section 22, item 33) and the sidebar (23 Nov 2026, item 36):
// the registry must match the views.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { DEMO_HIDDEN, MOVED, SUBTABS, matches, pageOfAnchor, pageOfHash, planOfPage, primarySection, sectionOfHash, sectionPages, visibleSubTabs, teamRoute, withoutTeam } from "../components/local/subtabs";
import { capsFor } from "../lib/roles/access";
import { en } from "../lib/i18n/locales/en";

const VIEW: Record<string, string> = {
  Margin: "components/local/MarginView.tsx", Pricing: "components/local/PricingView.tsx", Quotes: "components/local/QuotesView.tsx",
  "Rebates & Contracts": "components/local/RebatesView.tsx", Vendors: "components/local/VendorsView.tsx", Reports: "components/local/ReportsView.tsx",
  // Data Hub and Settings pages are chosen in the shell itself.
  "Data Hub": "components/local/VaultApp.tsx", Settings: "components/local/VaultApp.tsx",
};
const shell = readFileSync("components/local/VaultApp.tsx", "utf8");
const allUi = readdirSync("components/local").filter(f => f.endsWith(".tsx")).map(f => readFileSync("components/local/" + f, "utf8")).join("\n");

test("every tab hash opens a tab its view knows", () => {
  for (const s of SUBTABS.filter(x => x.hash)) {
    const src = readFileSync(VIEW[s.section], "utf8"), tab = s.hash!.split("-").pop()!; // "reports-roi-runs" is the ROI view's "runs"
    assert.ok(s.label in en, `${s.hash}: unknown label ${s.label}`);
    // The label is the sidebar link's text (23 Nov 2026); the view no longer draws its own tab row.
    const known = src.includes(`'${tab}'`) || src.includes(`"${tab}"`) || src.includes(`#${s.hash}`) || src.includes(`"${s.hash}"`) || ["waterfall", "customer", "review", "rules"].includes(tab) || shell.includes(`"${s.hash}"`);
    assert.ok(known, `${s.hash}: ${VIEW[s.section]} does not handle "${tab}"`);
  }
});

test("sub-tab ids are unique across sections (20 Nov 2026)", () => {
  const ids = SUBTABS.map(s => s.id);
  assert.deepEqual(ids.filter((id, i) => ids.indexOf(id) !== i), []);
});

test("every section anchor is a real heading id", () => {
  for (const s of SUBTABS.filter(x => x.anchor)) {
    assert.ok(s.label in en, `${s.anchor}: unknown label ${s.label}`);
    assert.ok(allUi.includes(`id="${s.anchor}"`) || allUi.includes(`headingId="${s.anchor}"`) || allUi.includes(`id: "${s.anchor}"`), `no heading with id ${s.anchor}`);
  }
});

test("sub-tabs follow the role and the licence tier", () => {
  const all = ["Home", "Data Hub", "Margin", "Pricing", "Quotes", "Rebates & Contracts", "Vendors", "Reports", "Settings"] as const;
  const owner = visibleSubTabs(all, { caps: ["cost", "pricing", "data", "quote", "quoteApprove", "audit", "backup"] as never, tier: "scale" });
  assert.ok(owner.some(s => s.hash === "rebates-purchases") && owner.some(s => s.hash === "pricing-planner"));
  const starter = visibleSubTabs(all, { caps: ["cost", "pricing", "quote"] as never, tier: "starter" });
  assert.ok(!starter.some(s => s.section === "Quotes" || s.section === "Vendors" || s.hash === "pricing-planner" || s.hash === "rebates-purchases"));
  // A Sales Rep never sees cost-only tabs, even on Scale, and only sections it can open.
  const rep = visibleSubTabs(["Home", "Pricing", "Quotes", "Rebates & Contracts", "Reports"], { caps: ["quote"] as never, tier: "scale" });
  assert.ok(!rep.some(s => ["rebates-claims", "reports-roi", "pricing-grid"].includes(s.hash ?? "") || s.section === "Data Hub" || s.section === "Settings"));
  assert.ok(rep.some(s => s.hash === "reports-scorecard"));
});

test("the palette matches every typed word and opens a sub-tab even when its hash is already set", () => {
  assert.ok(matches("Purchase receipts Rebates & Contracts", "purchase receipts"));
  assert.ok(matches("History Quotes", "quotes  history"));
  assert.ok(matches("Price grid Pricing", "PRICING grid"));
  assert.ok(!matches("History Quotes", "quotes grid"));
  assert.ok(matches("Pass", "pass"), "a word with an s is not split");
  const src = readFileSync("components/local/CommandPalette.tsx", "utf8");
  assert.match(src, /matches\(i\.group === "tab"/);
  assert.match(src, /window\.dispatchEvent\(new HashChangeEvent\("hashchange"\)\)/);
  assert.match(src, /visibleSubTabs\(sections, \{ caps, tier, demo, sharing, cloud \}\)/);
});

test("the open Playground hides its refused pages, and plan badges follow the sidebar's own rules (blueprint item 44)", () => {
  const owner = capsFor("owner", true), sections = ["Home", "Data Hub", "Margin", "Pricing", "Quotes", "Rebates & Contracts", "Vendors", "Reports", "Settings"] as const;
  const shown = visibleSubTabs(sections, { caps: owner, tier: "scale", demo: true }).map(s => s.id);
  for (const id of DEMO_HIDDEN) assert.ok(!shown.includes(id), `${id} shows in the Playground`);
  for (const anchor of ["studio", "playground", "sources"]) assert.ok(!shown.includes(anchor), `${anchor} (on the hidden import page) shows in the Playground`);
  for (const kept of ["claims", "sim", "leak", "settings-general", "data-fix"]) assert.ok(shown.includes(kept), `${kept} is missing from the Playground`);
  assert.deepEqual(sectionPages("Settings", { caps: owner, tier: "scale", demo: true }).map(p => p.hash), ["settings-general", "settings-currency", "settings-branding", "settings-glossary"]);
  // The app itself is unchanged.
  assert.ok(visibleSubTabs(sections, { caps: owner, tier: "scale" }).some(s => s.id === "settings-backup"));
  assert.equal(planOfPage("rebates-claims", owner), "professional");
  assert.equal(planOfPage("pricing-simulator", owner), "scale");
  assert.equal(planOfPage("margin-waterfall", owner), null);
  assert.equal(planOfPage("margin-bridge", owner), "professional");
});

test("every hash in the app and the browser gate resolves to its section and sub-page (23 Nov 2026)", () => {
  const owner = { caps: ["cost", "pricing", "data", "quote", "quoteApprove", "audit", "backup", "roles", "collaborate"] as never, tier: "scale" as const, sharing: true };
  const cases: [string, string | null, string | null][] = [
    ["#home", "Home", null], ["#data-hub", "Data Hub", "data-hub-import"], ["#data-hub-fix", "Data Hub", "data-hub-fix"], ["#data-hub-cleanup", "Data Hub", "data-hub-cleanup"],
    ["#margin", "Margin", "margin-waterfall"], ["#margin-health", "Margin", "margin-health"], ["#margin-bridge", "Margin", "margin-bridge"], ["#margin-competitors", "Margin", "margin-competitors"], ["#margin-service", "Margin", "margin-service"],
    ["#pricing", "Pricing", "pricing-rules"], ["#pricing-rules", "Pricing", "pricing-rules"], ["#pricing-versions", "Pricing", "pricing-versions"], ["#pricing-planner", "Pricing", "pricing-planner"], ["#pricing-exceptions", "Pricing", "pricing-exceptions"], ["#pricing-expiry", "Pricing", "pricing-expiry"],
    ["#quotes", "Quotes", "quotes-check"], ["#quotes-new", "Quotes", "quotes-new"], ["#quotes-open-Q%2D1", "Quotes", "quotes-new"], ["#quotes-check-product-SKU-1", "Quotes", "quotes-check"], ["#quotes-history", "Quotes", "quotes-history"],
    ["#rebates", "Rebates & Contracts", "rebates-customer"], ["#rebates-purchases", "Rebates & Contracts", "rebates-purchases"], ["#rebates-claims", "Rebates & Contracts", "rebates-claims"],
    ["#vendors", "Vendors", "vendors-review"], ["#vendors-ppv", "Vendors", "vendors-ppv"], ["#vendors-index", "Vendors", "vendors-index"], ["#vendors-dead", "Vendors", "vendors-dead"], ["#pricing-simulator", "Pricing", "pricing-simulator"],
    ["#reports", "Reports", "reports-review"], ["#reports-review", "Reports", "reports-review"], ["#reports-leak", "Reports", "reports-leak"], ["#reports-roi", "Reports", "reports-roi"], ["#reports-roi-runs", "Reports", "reports-roi"], ["#reports-scorecard", "Reports", "reports-scorecard"], ["#reports-audit", "Reports", "reports-audit"], ["#reports-benchmarks", "Reports", "reports-benchmarks"],
    ["#settings", "Settings", "settings-general"], ["#settings-currency", "Settings", "settings-currency"], ["#settings-passphrase", "Settings", "settings-passphrase"], ["#settings-backup", "Settings", "settings-backup"], ["#settings-storage", "Settings", "settings-storage"], ["#settings-offline", "Settings", "settings-offline"], ["#settings-team", "Settings", "settings-team"],
    ["#nowhere", null, null], ["", null, null],
  ];
  for (const [hash, section, page] of cases) {
    assert.equal(sectionOfHash(hash), section, hash);
    if (section && page) assert.equal(pageOfHash(hash, sectionPages(section as never, owner)), page, hash);
  }
});

test("the sidebar lists only pages, follows role and tier, and a one-page section has no sub-list", () => {
  const owner = sectionPages("Reports", { caps: ["cost", "quote", "audit"] as never, tier: "scale" });
  // UI audit S01 (4 Dec 2026): one page per report task; the ROI sub-views stay out of the sidebar.
  assert.deepEqual(owner.map(p => p.hash), ["reports-review", "reports-leak", "reports-roi", "reports-scorecard", "reports-audit", "reports-benchmarks"]);
  assert.deepEqual(sectionPages("Reports", { caps: ["cost", "quote", "audit"] as never, tier: "starter" }).map(p => p.hash), ["reports-review", "reports-leak", "reports-roi", "reports-scorecard", "reports-audit"], "Starter has no benchmarks");
  const rep = (s: string) => sectionPages(s as never, { caps: ["view", "guards", "collaborate", "rebates", "quote"] as never, tier: "scale" }).map(p => p.hash);
  assert.deepEqual(rep("Quotes"), ["quotes-check", "quotes-new", "quotes-history", "quotes-winloss"]);
  assert.deepEqual(rep("Pricing"), ["pricing-rules"]);
  assert.deepEqual(rep("Rebates & Contracts"), ["rebates-customer"]);
  assert.deepEqual(rep("Reports"), ["reports-scorecard"]);
  assert.deepEqual(sectionPages("Vendors", { caps: ["cost"] as never, tier: "starter" }), [], "Starter has no vendor pages");
  assert.deepEqual(sectionPages("Data Hub", { caps: ["data", "cost"] as never, tier: "starter" }).map(p => p.hash), ["data-hub-import", "data-hub-fix", "data-hub-cleanup", "data-hub-records"]);
  // 11 Dec 2026: one card per page, three groups; a role without backup, quote or sharing rights simply has fewer pages.
  // Simple sharing (15 Dec 2026): someone who opens Settings only to share (a Sales Rep) sees General and Sharing.
  assert.deepEqual(sectionPages("Settings", { caps: [] as never, tier: "starter" }).map(p => p.hash), ["settings-general"]);
  const repPages = sectionPages("Settings", { caps: ["view", "guards", "collaborate", "rebates", "quote"] as never, tier: "scale", sharing: true });
  assert.deepEqual(repPages.map(p => [p.hash, p.group ?? null]), [["settings-general", "nav.settings.general"], ["settings-sharing", "nav.group.team"]]);
  assert.deepEqual(sectionPages("Settings", { caps: ["view", "guards", "collaborate", "rebates", "quote"] as never, tier: "scale" }).map(p => p.hash), ["settings-general"], "no Sharing page while sharing is off");
  assert.deepEqual(sectionPages("Settings", { caps: ["backup", "quote", "roles", "collaborate"] as never, tier: "scale", sharing: true }).map(p => [p.hash, p.group ?? null]),
    [["settings-general", "nav.settings.general"], ["settings-currency", null], ["settings-branding", null], ["settings-glossary", null], ["settings-passphrase", "nav.settings.security"], ["settings-backup", null], ["settings-storage", null], ["settings-offline", null], ["settings-team", "nav.group.team"]], "PR 5.1b and 5.5: sharing, the table and the file are parts of the team page");
  for (const old of ["inbox", "inbox-sharing", "inbox-team", "inbox-for-you"]) assert.equal(MOVED[old], "settings-sharing", `#${old} opens Settings › Sharing`);
  assert.deepEqual(sectionPages("Settings", { caps: ["backup", "quote", "roles", "collaborate"] as never, tier: "scale" }).map(p => p.hash),
    ["settings-general", "settings-currency", "settings-branding", "settings-glossary", "settings-passphrase", "settings-backup", "settings-storage", "settings-offline", "settings-team"]);
  // An old address of a part opens the team page for whoever has it; a Sales Rep's Sharing page is a page of its own.
  const managers = sectionPages("Settings", { caps: ["backup", "quote", "roles", "collaborate"] as never, tier: "scale", sharing: true });
  assert.deepEqual(["#settings-sharing", "#settings-grid", "#settings-sharing-history", "#settings-handoff", "#settings-team", "#settings-general", "#settings-sharingx"].map(h => teamRoute(h, managers)), ["sharing", "grid", "history", "file", null, null, null]);
  // Everyone who had the page for the file has the team page: a Pricing Manager and an Accountant too, who have no Safety card.
  for (const role of ["pricing_manager", "accountant"] as const) assert.equal(teamRoute("#settings-handoff", sectionPages("Settings", { caps: capsFor(role, false), tier: "scale", sharing: true })), "file", role);
  assert.equal(teamRoute("#settings-sharing", repPages), null); assert.equal(pageOfHash("#settings-sharing", repPages), "settings-sharing"); assert.equal(pageOfHash("#settings-sharing-history", repPages), "settings-sharing");
  assert.deepEqual(["#settings-team", "settings-grid", "#settings-general"].map(h => pageOfHash(withoutTeam(h, repPages), repPages)), ["settings-sharing", "settings-sharing", "settings-general"], "a role that has just lost the team page stays with sharing");
  assert.equal(withoutTeam("#settings-team", managers), "#settings-team");
  // Each group opens with a page every role can see, so its label is never lost.
  for (const caps of [["audit"], ["backup", "quote", "roles", "collaborate"]]) {
    const pages = sectionPages("Settings", { caps: caps as never, tier: "scale" });
    assert.deepEqual(pages.filter(p => p.group).map(p => p.hash), ["settings-general", "settings-passphrase", "settings-team"]);
  }
  assert.equal(MOVED["settings-security"], "settings-backup", "the old Security link opens Backup and restore");
});

test("every heading sits on a page that exists, so an old link to it switches page first", () => {
  const pages = new Set(SUBTABS.filter(s => s.hash).map(s => s.hash));
  for (const s of SUBTABS.filter(x => x.anchor)) {
    const page = pageOfAnchor(s.anchor!);
    assert.ok(page && (pages.has(page) || sectionOfHash(page) === s.section), `${s.anchor} has no page`);
    assert.equal(sectionOfHash(page!), s.section, `${s.anchor} is on another section's page`);
  }
  // The old tab rows' test ids now live on the sidebar links, which the browser gate clicks.
  for (const id of ["ops-tab-health", "ops-tab-margin-bridge", "ops-tab-grid", "ops-tab-expiry", "vendor-tab-ppv", "ops-tab-sim", "reports-tab-leak", "reports-tab-audit", "supplier-tab-claims", "supplier-tab-purchases", "supplier-tab-progress"])
    assert.ok(SUBTABS.some(s => s.testId === id), `no sidebar link has test id ${id}`);
});

test("UI audit S08: the simulator is a Pricing page, old links follow it, and Vendors groups supplier cost apart from inventory (4 Dec 2026)", () => {
  const owner = { caps: ["cost", "pricing", "data", "quote"] as never, tier: "scale" as const };
  assert.ok(sectionPages("Pricing", owner).some(p => p.hash === "pricing-simulator"));
  assert.ok(!sectionPages("Vendors", owner).some(p => p.hash.includes("sim")));
  assert.deepEqual(sectionPages("Pricing", { caps: ["cost"] as never, tier: "scale" }).map(p => p.hash), ["pricing-rules"], "the simulator needs the pricing capability");
  // A moved link leaves its old page behind: either it opens another section, or (Settings, 11 Dec 2026) the old hash is no page any more.
  for (const [from, to] of Object.entries(MOVED)) { assert.ok(sectionOfHash(from) !== sectionOfHash(to) || !SUBTABS.some(s => s.hash === from), `${from} is still a page`); assert.ok(SUBTABS.some(s => s.hash === to), `${from} moves to a page that does not exist`); }
  const vendors = sectionPages("Vendors", owner);
  assert.deepEqual(vendors.map(p => p.group ?? null), ["nav.group.supplierCost", null, null, "nav.group.inventory"]);
  for (const p of vendors) if (p.group) assert.ok(p.group in en);
});

test("UI audit L01: a role's main section comes straight after Home (4 Dec 2026)", () => {
  assert.equal(primarySection(capsFor("sales_rep", false)), "Quotes");
  assert.equal(primarySection(capsFor("sales_manager", false)), "Quotes");
  assert.equal(primarySection(capsFor("accountant", false)), "Rebates & Contracts");
  for (const role of ["owner", "pricing_owner", "pricing_manager", "admin"] as const) assert.equal(primarySection(capsFor(role, false)), null, role);
  // Stress test S9 (17 Dec 2026): a Sales Rep named Pricing Owner gains nothing (decision 16), so Quotes stays first.
  assert.equal(primarySection(capsFor("sales_rep", true)), "Quotes", "a rep named Pricing Owner still works as a Sales Rep");
  assert.equal(primarySection(capsFor("sales_manager", true)), null, "another role named Pricing Owner works like a Pricing Owner");
});

test("PR 4.6: Settings has the cloud copy for every role and plan where the server keeps copies, and nowhere else", () => {
  for (const caps of [[], ["view", "quote"], ["backup", "roles"]] as never[]) for (const tier of ["starter", "professional"] as const) {
    assert.ok(sectionPages("Settings", { caps, tier, cloud: true }).some(p => p.hash === "settings-cloud"), "off and delete must always be reachable");
    assert.ok(!sectionPages("Settings", { caps, tier }).some(p => p.hash === "settings-cloud")); assert.ok(!sectionPages("Settings", { caps, tier, cloud: true, demo: true }).some(p => p.hash === "settings-cloud"));
  }
  assert.equal(sectionPages("Settings", { caps: [] as never, tier: "scale", cloud: true }).find(p => p.hash === "settings-cloud")?.group, "nav.settings.security", "it keeps its group label when it is the first page there");
});
