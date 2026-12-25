// Every sub-page and on-page section of the app, for the sidebar and the command palette (16 Nov 2026, blueprint
// section 22, item 33; the sidebar since 23 Nov 2026, item 36). A sub-page opens through its hash (each view reads it
// on hashchange); an anchor is a section heading on one of those pages, opened by switching to `page` and scrolling.
// The visibility rules mirror each view's own tab rules; tests/subtabs.test.ts checks every hash and label against the view.
import type { MessageKey } from "@/lib/i18n";
import type { Cap } from "@/lib/roles/access";
import type { Tier } from "@/lib/vault/protocol";
import type { Section } from "./VaultApp";

/** `demo`: the open Playground (blueprint item 44), which hides the pages it cannot do (DEMO_HIDDEN). `sharing`: the
 *  server has team sharing on (or the lab) and this role and plan can share, so Settings › Sharing is shown. */
export type SubTabContext = { caps: readonly Cap[]; tier: Tier | undefined; demo?: boolean; sharing?: boolean;
  /** PR 4.6: the server keeps cloud copies (or the lab does), so everybody has Settings › Cloud copy, whatever their role and plan: off and delete always work. */
  cloud?: boolean };
/**
 * Pages the open Playground leaves out: importing files (Phase 2 brings its own audit), sharing, team and
 * roles, backups, the passphrase, storage, the offline copy and benchmarks. The worker refuses their commands as well.
 */
export const DEMO_HIDDEN: ReadonlySet<string> = new Set(["settings-sharing", "documents", "studio", "playground", "sources", "settings-passphrase", "settings-backup", "settings-cloud", "settings-storage", "settings-offline", "settings-team", "settings-handoff", "settings-grid", "bench"]);
const hiddenInDemo = (s: SubTab) => DEMO_HIDDEN.has(s.id) || (!!s.page && SUBTABS.some(t => t.hash === s.page && DEMO_HIDDEN.has(t.id)));
const shownIn = (s: SubTab, c: SubTabContext) => !(c.demo && hiddenInDemo(s)) && (!s.show || s.show(c));
/** `nav: false` keeps an entry out of the sidebar (palette only); `testId` is the sidebar link's test id; `group` starts a
 *  labelled group of sub-pages in the sidebar (UI audit S08: Vendors keeps supplier cost and inventory apart). */
export type SubTab = { id: string; section: Section; label: MessageKey; show?: (c: SubTabContext) => boolean; testId?: string; nav?: false; group?: MessageKey }
  & ({ hash: string; anchor?: never; page?: never } | { anchor: string; page: string; hash?: never });

const has = (cap: Cap) => (c: SubTabContext) => c.caps.includes(cap);
const paid = (c: SubTabContext) => c.tier === "professional" || c.tier === "scale";
const notStarter = (c: SubTabContext) => c.tier !== "starter";
/** Settings pages for the people who manage the workspace. Since simple sharing (15 Dec 2026) anyone who can share opens
 *  Settings for its Sharing page; other people see only General and Sharing there. */
const admin = (c: SubTabContext) => c.caps.includes("roles") || c.caps.includes("backup") || c.caps.includes("audit");
const all = (...rules: ((c: SubTabContext) => boolean)[]) => (c: SubTabContext) => rules.every(r => r(c));

/** The hash that opens each section; a sub-page hash starts with it ("data-hub-fix", "rebates-claims"). */
export const SECTION_HASH: Record<Section, string> = { Home: "home", "Data Hub": "data-hub", Margin: "margin", Pricing: "pricing", Quotes: "quotes", "Rebates & Contracts": "rebates", Vendors: "vendors", Reports: "reports", Settings: "settings" };

export const SUBTABS: readonly SubTab[] = [
  // Data Hub: four pages (23 Nov 2026, D1) holding the sections that were one long page
  { id: "data-import", section: "Data Hub", label: "nav.data.import", hash: "data-hub-import" },
  { id: "data-fix", section: "Data Hub", label: "nav.data.fix", hash: "data-hub-fix" },
  { id: "data-cleanup", section: "Data Hub", label: "nav.data.cleanup", hash: "data-hub-cleanup" },
  { id: "data-records", section: "Data Hub", label: "nav.data.records", hash: "data-hub-records", show: has("data") },
  { id: "studio", section: "Data Hub", label: "studio.importStudio", anchor: "studio-heading", page: "data-hub-import" },
  { id: "playground", section: "Data Hub", label: "studio.playground", anchor: "playground-heading", page: "data-hub-import" },
  { id: "sources", section: "Data Hub", label: "studio.importedFiles", anchor: "sources-heading", page: "data-hub-import" },
  { id: "fix", section: "Data Hub", label: "studio.fixLater", anchor: "fix-heading", page: "data-hub-fix" },
  { id: "recon", section: "Data Hub", label: "studio.reconciliation", anchor: "recon-heading", page: "data-hub-fix" },
  { id: "data-health", section: "Data Hub", label: "studio.dataHealth", anchor: "health-heading", page: "data-hub-fix" },
  { id: "cleanup", section: "Data Hub", label: "cleanup.itemMasterCleanup", anchor: "cleanup-heading", page: "data-hub-cleanup" },
  { id: "basis", section: "Data Hub", label: "basis.costBasis", anchor: "basis-heading", page: "data-hub-cleanup", show: has("cost") },
  { id: "customers", section: "Data Hub", label: "notes.customers", anchor: "customers-heading", page: "data-hub-records", show: has("data") },
  { id: "items", section: "Data Hub", label: "notes.items", anchor: "items-heading", page: "data-hub-records", show: has("data") },
  // Margin
  { id: "waterfall", section: "Margin", label: "margin.waterfall", hash: "margin-waterfall", testId: "ops-tab-waterfall" },
  { id: "margin-health", section: "Margin", label: "monitor.healthTab", hash: "margin-health", testId: "ops-tab-health" },
  { id: "bridge", section: "Margin", label: "ops.bridge", hash: "margin-bridge", show: paid, testId: "ops-tab-margin-bridge" },
  { id: "competitors", section: "Margin", label: "pc2.competitors", hash: "margin-competitors", show: paid, testId: "ops-tab-competitors" },
  { id: "service", section: "Margin", label: "pc2.service", hash: "margin-service", show: paid, testId: "ops-tab-service" },
  // Pricing
  { id: "rules", section: "Pricing", label: "ops.rules", hash: "pricing-rules", testId: "ops-tab-rules" },
  { id: "grid", section: "Pricing", label: "pc2.grid", hash: "pricing-grid", show: has("pricing"), testId: "ops-tab-grid" },
  { id: "landed", section: "Pricing", label: "pc2.landed", hash: "pricing-landed", show: all(has("pricing"), paid), testId: "ops-tab-landed" },
  { id: "planner", section: "Pricing", label: "ops.planner", hash: "pricing-planner", show: all(has("pricing"), paid), testId: "ops-tab-planner" },
  { id: "versions", section: "Pricing", label: "ops.versions", hash: "pricing-versions", show: all(has("pricing"), paid), testId: "ops-tab-versions" },
  { id: "exceptions", section: "Pricing", label: "ops.exceptions", hash: "pricing-exceptions", show: all(has("pricing"), paid), testId: "ops-tab-exceptions" },
  { id: "expiry", section: "Pricing", label: "ops.expiry", hash: "pricing-expiry", show: all(has("pricing"), paid), testId: "ops-tab-expiry" },
  // UI audit S08 (4 Dec 2026): scenario planning is a Pricing page; Vendor review links to it. Its old hash redirects (MOVED).
  { id: "sim", section: "Pricing", label: "sim.tab", hash: "pricing-simulator", show: all(notStarter, has("pricing")), testId: "ops-tab-sim" },
  // Quotes (Professional and Scale)
  { id: "check", section: "Quotes", label: "quotes.tab.check", hash: "quotes-check", show: notStarter, testId: "quotes-tab-check" },
  { id: "new", section: "Quotes", label: "quotes.tab.new", hash: "quotes-new", show: notStarter, testId: "quotes-tab-new" },
  { id: "inbox", section: "Quotes", label: "quotes.tab.inbox", hash: "quotes-inbox", show: all(notStarter, has("quoteApprove")), testId: "quotes-tab-inbox" },
  { id: "history", section: "Quotes", label: "quotes.tab.history", hash: "quotes-history", show: notStarter, testId: "quotes-tab-history" },
  { id: "winloss", section: "Quotes", label: "winloss.tab", hash: "quotes-winloss", show: notStarter, testId: "quotes-tab-winloss" },
  // Rebates & Contracts
  { id: "customer", section: "Rebates & Contracts", label: "rebate.heading", hash: "rebates-customer", testId: "supplier-tab-customer" },
  { id: "claims", section: "Rebates & Contracts", label: "supplier.claims", hash: "rebates-claims", show: all(has("cost"), notStarter), testId: "supplier-tab-claims" },
  { id: "purchases", section: "Rebates & Contracts", label: "supplier.purchases", hash: "rebates-purchases", show: all(has("cost"), notStarter), testId: "supplier-tab-purchases" },
  { id: "supplier", section: "Rebates & Contracts", label: "supplier.progress", hash: "rebates-supplier", show: all(has("cost"), notStarter), testId: "supplier-tab-progress" },
  // Vendors (Professional and Scale)
  { id: "vendor-review", section: "Vendors", label: "vendor.review", hash: "vendors-review", show: notStarter, testId: "vendor-tab-review", group: "nav.group.supplierCost" },
  { id: "ppv", section: "Vendors", label: "vendor.ppv", hash: "vendors-ppv", show: notStarter, testId: "vendor-tab-ppv" },
  { id: "index", section: "Vendors", label: "index.tab", hash: "vendors-index", show: notStarter, testId: "vendor-tab-index" },
  { id: "dead", section: "Vendors", label: "dead.tab", hash: "vendors-dead", show: notStarter, testId: "vendor-tab-dead", group: "nav.group.inventory" },
  // Reports. UI audit S01 (4 Dec 2026): the Leak Report, the audit and the benchmarks each have a named page, not a
  // card under the tabs. Benchmarks comes last: it is an opt-in, not a report.
  { id: "review-pack", section: "Reports", label: "cadence.reviewTab", hash: "reports-review", show: has("cost"), testId: "reports-tab-review" },
  { id: "leak", section: "Reports", label: "nav.reports.leak", hash: "reports-leak", show: has("cost"), testId: "reports-tab-leak" },
  { id: "roi", section: "Reports", label: "cadence.roiTab", hash: "reports-roi", show: has("cost"), testId: "reports-tab-roi" },
  { id: "roi-findings", section: "Reports", label: "cadence.findings", hash: "reports-roi-findings", show: has("cost"), nav: false },
  { id: "roi-runs", section: "Reports", label: "cadence.runs", hash: "reports-roi-runs", show: has("cost"), nav: false },
  { id: "roi-recoveries", section: "Reports", label: "cadence.recoveries", hash: "reports-roi-recoveries", show: has("cost"), nav: false },
  { id: "scorecard", section: "Reports", label: "cadence.scoreTab", hash: "reports-scorecard", show: has("quote"), testId: "reports-tab-scorecard" },
  { id: "audit", section: "Reports", label: "nav.reports.audit", hash: "reports-audit", show: has("audit"), testId: "reports-tab-audit" },
  // Sharing programme 6.3: the documents of the team, for every role where sharing is on. What shows cost is not even counted for a role without it.
  { id: "documents", section: "Reports", label: "docs.title", hash: "reports-documents", show: c => !!c.sharing, testId: "reports-tab-documents" },
  { id: "bench", section: "Reports", label: "nav.reports.bench", hash: "reports-benchmarks", show: all(has("cost"), notStarter), testId: "reports-tab-bench" },
  // Settings (11 Dec 2026): one card per page, in three groups, after the team test found three long stacked pages too cluttered.
  // The first page of General and of Team keep their old hashes, and #settings-security now opens Backup (see MOVED). The account
  // pages follow in the sidebar (A1). A group's label is drawn above its first page, so a group starts with a page every role sees.
  { id: "settings-general", section: "Settings", label: "shell.prefs.heading", hash: "settings-general", group: "nav.settings.general" },
  { id: "settings-currency", section: "Settings", label: "fx.workspace", hash: "settings-currency", show: admin },
  { id: "settings-branding", section: "Settings", label: "qdoc.brandingTitle", hash: "settings-branding", show: all(admin, has("quote"), notStarter) },
  { id: "settings-glossary", section: "Settings", label: "glossary.heading", hash: "settings-glossary", show: admin },
  { id: "settings-passphrase", section: "Settings", label: "passphrase.heading", hash: "settings-passphrase", group: "nav.settings.security", show: admin },
  { id: "settings-backup", section: "Settings", label: "backup.encryptedBackupAndRestore", hash: "settings-backup", show: has("backup") },
  { id: "settings-cloud", section: "Settings", label: "cloudset.nav", hash: "settings-cloud", group: "nav.settings.security", show: c => !!c.cloud },
  { id: "settings-storage", section: "Settings", label: "shell.storage.heading", hash: "settings-storage", show: admin },
  { id: "settings-offline", section: "Settings", label: "offline.heading", hash: "settings-offline", show: admin },
  // PR 5.1b (24 Dec 2026): one page for the team. For whoever has it, Sharing and Who receives what are parts of it (teamRoute).
  { id: "settings-team", section: "Settings", label: "roles.teamAndRoles", hash: "settings-team", group: "nav.group.team", show: admin },
  // Simple sharing (15 Dec 2026): this device's sharing set-up, status and keys, which were Inbox › Sharing. Approvals
  // moved to Quotes › Approval inbox. Shown while sharing is on to those who can share and have no team page.
  { id: "settings-sharing", section: "Settings", label: "nav.settings.sharing", hash: "settings-sharing", testId: "settings-tab-sharing", group: "nav.group.team", show: c => !admin(c) && !!c.sharing && notStarter(c) && c.caps.includes("collaborate") },
  // Team sharing S1: the encrypted hand-off file (Professional and Scale; the worker checks the tier and role)
  { id: "settings-handoff", section: "Settings", label: "share.heading", hash: "settings-handoff", nav: false, show: all(admin, notStarter) },
  { id: "settings-grid", section: "Settings", label: "share.grid.heading", hash: "settings-grid", nav: false, show: c => !!c.sharing && notStarter(c) && c.caps.includes("roles") && c.caps.includes("collaborate") },
];

/** Palette search: every word typed must appear in the item's text, so "purchase receipts" and "pricing grid" both match. */
export const matches = (text: string, query: string) => { const hay = text.toLocaleLowerCase(); return query.toLocaleLowerCase().split(/\s+/).filter(Boolean).every(word => hay.includes(word)); };

/** The sub-tabs and sections this role can open, in registry order. */
export function visibleSubTabs(sections: readonly Section[], ctx: SubTabContext) {
  return SUBTABS.filter(s => sections.includes(s.section) && shownIn(s, ctx));
}

/**
 * The plan a page needs, for the Playground's plan badges: "professional" when Starter does not have it, "scale" when only
 * Scale does, null on every plan. Read from the same rules as the sidebar (an Owner's capabilities), plus the simulator,
 * which its view limits to Scale.
 */
export function planOfPage(hash: string, caps: readonly Cap[]): "professional" | "scale" | null {
  if (hash === "pricing-simulator") return "scale";
  const tab = SUBTABS.find(s => s.hash === hash);
  if (!tab?.show) return null;
  const on = (tier: Tier) => tab.show!({ caps, tier });
  return on("starter") ? null : on("professional") ? "professional" : on("scale") ? "scale" : null;
}

export type NavPage = SubTab & { hash: string };
/** The sidebar's sub-pages for one section, in order. A section with a single page shows no sub-list. A group label is
 *  kept only on the first shown page that carries it, so a group can name more than one possible first page. */
export function sectionPages(section: Section, ctx: SubTabContext): NavPage[] {
  let group: MessageKey | undefined;
  return SUBTABS.filter((s): s is NavPage => s.section === section && !!s.hash && s.nav !== false && shownIn(s, ctx))
    .map(s => { if (!s.group) return s; if (s.group === group) { const { group: _drop, ...rest } = s; void _drop; return rest as NavPage; } group = s.group; return s; });
}

const SECTIONS = Object.keys(SECTION_HASH) as Section[];
/**
 * UI audit L01 (4 Dec 2026): the section a role mostly works in comes straight after Home in the sidebar, so a Sales Rep
 * or Sales Manager starts from Quotes and an Accountant from Rebates & Contracts. Owners and pricing roles keep the
 * standard order. Every section stays reachable; only the order changes.
 */
export function primarySection(caps: readonly Cap[]): Section | null {
  if (caps.includes("quote") && !caps.includes("pricing")) return "Quotes";
  if (caps.includes("rebateManage") && !caps.includes("pricing") && !caps.includes("quote")) return "Rebates & Contracts";
  return null;
}

/** Pages that moved (UI audit S08, 4 Dec 2026; Settings, 11 Dec 2026): an old link or bookmark opens the new place. */
export const MOVED: Readonly<Record<string, string>> = { "vendors-sim": "pricing-simulator", "settings-security": "settings-backup", "inbox": "settings-sharing", "inbox-sharing": "settings-sharing", "inbox-for-you": "settings-sharing", "inbox-team": "settings-sharing" };
export type TeamPart = "sharing" | "grid" | "file" | "history";
/** PR 5.1b: the part of the team page an address of its own opens, for whoever has that page. Everyone else keeps Settings › Sharing. */
export function teamRoute(raw: string, pages: readonly { hash: string }[]): TeamPart | null {
  const value = raw.replace(/^#/, ""); if (!pages.some(p => p.hash === "settings-team") || pages.some(p => p.hash === value)) return null;
  return value === "settings-grid" ? "grid" : value === "settings-sharing-history" ? "history" : value === "settings-sharing" ? "sharing" : value === "settings-handoff" ? "file" : null;
}
/** The way back: someone whose role has no team page (or lost it a moment ago, by joining a team) gets the Sharing page for its address. */
export const withoutTeam = (raw: string, pages: readonly { hash: string }[]) =>
  /^#?settings-(team|grid)$/.test(raw) && !pages.some(p => p.hash === "settings-team") && pages.some(p => p.hash === "settings-sharing") ? "settings-sharing" : raw;
/** The section a hash belongs to ("quotes-open-12" is Quotes, "data-hub" is Data Hub), or null for an unknown hash. */
export function sectionOfHash(raw: string): Section | null {
  const value = raw.replace(/^#/, "");
  return SECTIONS.find(s => value === SECTION_HASH[s] || value.startsWith(SECTION_HASH[s] + "-")) ?? null;
}

// Hashes that open a page under another name: an opened quote shows on the Quote page, a filled check on Price Check.
const ALIAS: [string, string][] = [["quotes-open-", "quotes-new"], ["quotes-check-", "quotes-check"]];
/** Which of a section's pages a hash shows; the first page when the hash names only the section. */
export function pageOfHash(raw: string, pages: readonly { hash: string }[]): string | null {
  if (!pages.length) return null;
  const value = raw.replace(/^#/, "");
  const exact = pages.find(p => p.hash === value);
  if (exact) return exact.hash;
  for (const [prefix, target] of ALIAS) if (value.startsWith(prefix) && pages.some(p => p.hash === target)) return target;
  const prefixed = pages.filter(p => value.startsWith(p.hash + "-")).sort((a, b) => b.hash.length - a.hash.length)[0];
  return prefixed ? prefixed.hash : pages[0].hash;
}

/** The page that holds a section heading, so a link to the heading can switch page first. */
export function pageOfAnchor(anchor: string): string | null {
  return SUBTABS.find(s => s.anchor === anchor)?.page ?? null;
}

/** Fired when a view changes its own sub-page without a hash change (an opened quote), so the sidebar follows. */
export const SUBPAGE_EVENT = "rebatehq-subpage";
/** Puts a sub-page's hash in the address bar without reloading the view, and tells the sidebar. */
export function markSubPage(hash: string) {
  if (typeof location === "undefined" || location.hash === "#" + hash) return;
  history.replaceState(null, "", "#" + hash);
  window.dispatchEvent(new Event(SUBPAGE_EVENT));
}
