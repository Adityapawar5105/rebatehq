// Leak Report layout (14 Nov 2026): owner summary, priorities, recommended actions, selected scope and page numbers.
// Document format (30 Nov 2026): title block, contents with page numbers and bookmarks, actions that name what to
// change, who acts and where, with a page link to their evidence; no page breaks inside a section's last block;
// a report with no findings is one page.
import test from "node:test";
import assert from "node:assert/strict";
import { leakReport, type ReportInput } from "../lib/margin/report";
import type { Finding, LeakRow } from "../lib/margin/leaks";

const finding = (id: string, type: Finding["type"], cents: string, lines: string, title: string, scope: Record<string, string> = {}): Finding => ({ id, type, label: type, title, scope, lines, cents, formula: "f", detail: "d" });
const row = (product: string, customer: string, leak: string): LeakRow => ({ sourceFile: "sales.csv", sourceRow: "12", lineId: "1", invoice: "INV-1", date: "2026-05-01", product, category: "Valves", customer, tier: "T2",
  list: "10000", discount: "0", rebate: "0", freight: "0", cost: "0", pocket: "0", margin: "0", rate: "0", basis: "0", leak, engineLeak: leak });
const base = (findings: Finding[], scope?: ReportInput["scope"], extra: Partial<ReportInput> = {}): ReportInput => ({
  currency: "USD", locale: "en", generatedAt: "2026-11-14T12:00:00.000Z", sample: false, lines: "1000", from: "2026-01-01", to: "2026-10-31", sources: ["sales.csv"],
  waterfall: { filters: { by: [] }, lines: "1000", sales: { list: "1000000" } as never, credits: { lines: "0", pocket: "0" } as never, netPocket: "800000", costedLines: "1000", costedPocket: "800000", cost: "600000", margin: "200000", rate: "25.00",
    uncostedLines: "0", uncostedPocket: "0", steps: [{ key: "list", label: "List", kind: "start", cents: "1000000" }, { key: "margin", label: "Pocket margin", kind: "end", cents: "200000" }] as never, ms: 1 },
  leaks: { findings, totalCents: String(findings.reduce((a, f) => a + BigInt(f.cents), BigInt(0))), overlapCents: "0", overlapLines: "0", dedupedCents: String(findings.reduce((a, f) => a + BigInt(f.cents), BigInt(0))),
    checked: { saleLines: "1000", creditLines: "0", uncostedLines: "0", untieredLines: "0", tiers: "1" }, ms: 1 },
  roi: { identifiedCents: "0", findings: "0" } as never, evidence: {}, scope, ...extra,
});
const text = (b: Uint8Array) => new TextDecoder().decode(b);
/** Every text run of the document joined by spaces, so a sentence wrapped over several lines reads as one. */
const flat = (pdf: string) => [...pdf.matchAll(/\(((?:\\.|[^\\)])*)\) Tj/g)].map(m => m[1].replace(/\\([()\\])/g, "$1")).join(" ");
const pageCount = (pdf: string) => Number(/\/Type \/Pages \/Count (\d+)/.exec(pdf)![1]);
/** The content stream of each page, in page order (the writer has no images here, so every stream is a page). */
const pages = (pdf: string) => [...pdf.matchAll(/stream\n([\s\S]*?)\nendstream/g)].map(m => m[1]);
const three = () => [finding("below_cost|all", "below_cost", "6000", "10", "Lines priced below cost"), finding("unrecovered_freight|small_lines", "unrecovered_freight", "1500", "40", "Freight not billed back"), finding("negative_margin|cost_rise", "negative_margin", "500", "3", "Vendor cost rises")];

test("the report ranks findings with a priority and a specific next step", () => {
  const pdf = text(leakReport(base(three(), { chosen: 3, of: 3, affectedLines: "53" }))), out = flat(pdf);
  assert.ok(pdf.startsWith("%PDF-1.4") && pdf.trimEnd().endsWith("%%EOF"));
  for (const s of ["Executive summary", "Recommended actions", "Where the margin is leaking", "All findings in this report", "Scope: all 3 findings", "High", "Medium", "Low", "Next step",
    "Review 10 invoice lines sold below cost", "Consider billing freight back on small orders", "Consider passing recent supplier cost increases", "Vendors & inventory \\233 Vendor price review", "Margin \\233 Cost to serve",
    "$60.00", "75.0%", "Page 1 of"]) assert.ok(out.includes(s), s);
});
test("a next step names the customer and category, who acts, where, and the largest line", () => {
  const f = finding("below_floor|C104|Valves", "below_floor", "9000", "14", "C104: Valves lines priced below the tier floor", { customer: "C104 Harbor", category: "Valves" });
  const out = text(leakReport(base([f], undefined, { evidence: { [f.id]: [row("VLV-200", "C104 Harbor", "4000")] } }))), all = flat(out);
  assert.ok(all.includes("Review C104 Harbor's prices in Valves: 14 invoice lines are under the tier floor."));
  assert.ok(all.includes("Largest line: VLV-200 for C104 Harbor, $40.00 (row 12 of sales.csv)."));
  assert.ok(all.includes("Who: Pricing Owner \\267 Where in RebateHQ: Pricing \\233 Rules and previews"));
  // The action links to its evidence card on a later page.
  assert.match(out, /\(Evidence: page \d\) Tj/);
  assert.match(out, /\/Subtype \/Link \/Rect \[[^\]]+\] \/Border \[0 0 0\] \/Dest \[\d+ 0 R \/XYZ/);
});
test("every finding's full amount is printed, also for findings shown only in the table (PR #65 CI, 30 Nov 2026)", () => {
  // The browser gate looks for each Playground leak's dollars. A table cell once cut "$108,243.79" to "$108,24...".
  const amounts = ["123320176", "64972728", "23021196", "17931000", "10824379", "9999999999", "1000"];
  const many = amounts.map((c, i) => finding(`below_cost|${i}`, "below_cost", c, "3", `Finding ${i + 1}`));
  const out = text(leakReport(base(many)));
  for (const c of amounts) { const s = "$" + (Number(c) / 100).toLocaleString("en-US", { minimumFractionDigits: 2 }); assert.ok(out.includes(`(${s}) Tj`), `${s} is printed whole`); }
  assert.ok(!/\(\$[\d,.]*\.\.\.\) Tj/.test(out), "no amount is cut short");
});
test("a selection is named in the scope line and drives every total", () => {
  const out = text(leakReport(base([finding("below_cost|all", "below_cost", "6000", "10", "Lines priced below cost")], { chosen: 1, of: 4, affectedLines: "10" })));
  assert.ok(out.includes("Scope: 1 of 4 findings, as selected in RebateHQ"));
  assert.ok(out.includes("100.0%") && !out.includes("Start with the top"));
});
test("contents, bookmarks and page numbers: every section is listed with the page it starts on", () => {
  const out = text(leakReport(base(three(), { chosen: 3, of: 3, affectedLines: "53" }))), n = pageCount(out), streams = pages(out);
  assert.ok(n >= 2, "a report with findings runs to several pages");
  assert.match(out, /\/Outlines \d+ 0 R \/PageMode \/UseOutlines/);
  const titles = ["Executive summary", "Recommended actions", "Where the margin is leaking", "Margin waterfall: list price to pocket margin", "All findings in this report", "Evidence: the largest lines behind each finding", "How these numbers are found"];
  for (const [i, t] of titles.entries()) {
    assert.ok(out.includes(`/Title (${t})`), `bookmark ${t}`);
    const listed = new RegExp(`\\(${i + 1}\\. ${t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\) Tj[\\s\\S]*?\\((\\d+)\\) Tj`).exec(streams[0]);
    assert.ok(listed, `contents entry ${t}`);
    const page = Number(listed![1]); assert.ok(streams[page - 1].includes(`(${t}) Tj`), `${t} is on page ${page} as the contents says`);
  }
  for (let i = 0; i < n; i++) assert.ok(streams[i].includes(`(Page ${i + 1} of ${n}) Tj`), `page ${i + 1} is numbered`);
  // Pages after the first carry the running header; the RebateHQ mark is drawn in every footer of an internal report.
  for (let i = 1; i < n; i++) assert.ok(streams[i].includes("(Margin Leak Report) Tj"), `running header on page ${i + 1}`);
  assert.ok(streams.every(s => s.includes("f*") && s.includes("(Generated by RebateHQ on this device; nothing was uploaded. Confidential.) Tj")));
});
test("the method section is never split from its heading, and a long findings table repeats its heading row", () => {
  const many = Array.from({ length: 60 }, (_, i) => finding(`below_cost|${i}`, "below_cost", String(10000 - i * 10), "2", `Finding number ${i + 1} with a title long enough to wrap onto a second line in the table`));
  const out = text(leakReport(base(many))), streams = pages(out);
  const method = streams.findIndex(s => s.includes("(How these numbers are found) Tj"));
  assert.ok(method >= 0 && streams[method].includes("(These are findings to review"), "the closing line stays with the method");
  const heads = streams.filter(s => s.includes("(Priority) Tj") && s.includes("(Share) Tj")).length;
  assert.ok(heads >= 2, `the table heading repeats on each page of the table (${heads})`);
});
test("a report with no findings is one page with no contents list", () => {
  for (const locale of ["en", "es", "fr", "fr-CA"] as const) {
    const out = text(leakReport(base([], { chosen: 0, of: 0, affectedLines: "0" }, { locale })));
    assert.equal(pageCount(out), 1, `${locale}: one page`);
    if (locale === "en") { assert.ok(out.includes("No margin leaks were found")); assert.ok(!out.includes("(In this report) Tj")); }
  }
});
test("the workspace's company name heads the report; without branding the header has no company line", () => {
  const branded = text(leakReport(base(three(), undefined, { brand: { company: "Harbor Industrial Supply", logo: null } })));
  assert.ok(branded.includes("(Harbor Industrial Supply) Tj") && branded.includes("/Author (Harbor Industrial Supply)"));
  assert.ok(!text(leakReport(base(three()))).includes("Harbor Industrial Supply"));
});
