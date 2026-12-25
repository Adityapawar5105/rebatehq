// Margin Leak Report: a client-side PDF built in the vault worker from the leak finder,
// the waterfall and the ROI ledger. It is handed to the page as a Blob; nothing is uploaded.
// Chunk 7U: every sentence comes from a message key and every number, amount and date is
// formatted with Intl in the user's language (the finder's own text is a message reference).
// Layout (30 Nov 2026, the shared document format in lib/pdf/document.ts): a title block and a contents list,
// the executive summary, recommended actions that name the customer, category or item, who acts and where in
// RebateHQ, then where the margin leaks by type, the waterfall, every finding in scope, the evidence lines and
// the method. Each action points to the page of its evidence. A selection on screen limits the report to those findings.
import { Pdf, type Color } from "./pdf";
import type { Finding, LeakResult, LeakRow, LeakType } from "./leaks";
import { RULES } from "./leaks";
import type { Waterfall } from "./views";
import type { RoiSummary } from "./roi";
import { Doc, BODY, BRAND, INK, LOSS, MUTED, PANEL, RULE, WHITE, type Brand, type Cell } from "../pdf/document";
import { currency, dateTime, date, integer, percent, say, translate, type Locale, type MessageKey, type Params } from "../i18n/core";
export type ReportScope = { chosen: number; of: number; affectedLines: string };
export type ReportInput = { /** The version for the team (sharing programme 6.3): without invoices, their lines or the names of the source files. */ shared?: boolean; rejected?: number; skipped?: number; currency?: string; locale?: Locale; generatedAt: string; sample: boolean; lines: string; from: string | null; to: string | null; sources: string[]; waterfall: Waterfall; leaks: LeakResult; roi: RoiSummary; evidence: Record<string, LeakRow[]>; scope?: ReportScope;
  /** The workspace's document branding (company name and logo), shown in the header. */ brand?: Brand | null };
const BAR: Color = [0.75, 0.86, 0.87], LOSS_BAR: Color = [0.93, 0.76, 0.73];
const PRIORITY = { high: { key: "report.priority.high", color: [0.69, 0.16, 0.12] }, medium: { key: "report.priority.medium", color: [0.76, 0.45, 0.05] }, low: { key: "report.priority.low", color: [0.38, 0.42, 0.48] } } as const satisfies Record<string, { key: MessageKey; color: Color }>;
type Priority = keyof typeof PRIORITY;
type Place = [MessageKey, MessageKey];
const PRICING_RULES: Place = ["shell.section.pricing", "ops.rules"], VENDOR_REVIEW: Place = ["vendor.section", "vendor.review"];
const COST_TO_SERVE: Place = ["shell.section.margin", "pc2.service"], WATERFALL: Place = ["shell.section.margin", "margin.waterfall"];
/** The next step for each kind of finding: the sentence, who acts and where in RebateHQ. Specific to the finding's scope. */
const NEXT: Record<LeakType, { key: MessageKey; who: MessageKey; where: Place }> = {
  below_floor: { key: "report.next.belowFloor", who: "role.pricing_owner", where: PRICING_RULES },
  below_lower_tier: { key: "report.next.lowerTier", who: "role.pricing_owner", where: PRICING_RULES },
  discount_outlier: { key: "report.next.outlier", who: "role.sales_manager", where: PRICING_RULES },
  below_cost: { key: "report.next.belowCost", who: "role.pricing_owner", where: PRICING_RULES },
  negative_margin: { key: "report.next.negativeMargin", who: "role.pricing_owner", where: WATERFALL },
  unrecovered_freight: { key: "report.next.freight", who: "role.sales_manager", where: COST_TO_SERVE },
  small_order_loss: { key: "report.next.smallOrder", who: "role.sales_manager", where: COST_TO_SERVE },
  free_delivery_loss: { key: "report.next.freeDelivery", who: "role.sales_manager", where: COST_TO_SERVE },
};
const nextOf = (f: Finding) => f.id === "negative_margin|cost_rise" ? { ...NEXT.negative_margin, key: "report.next.costRise" as MessageKey, where: VENDOR_REVIEW }
  : f.type === "discount_outlier" && f.scope.pattern ? { ...NEXT.discount_outlier, key: "report.next.outlierLines" as MessageKey } : NEXT[f.type];
/** Share a/b as a percent with one decimal, exactly (half up); null when b is not positive. */
function share(a: bigint, b: bigint): string | null {
  if (b <= BigInt(0)) return null;
  const neg = a < BigInt(0), x = neg ? -a : a, tenths = (x * BigInt(1000) + b / BigInt(2)) / b;
  return `${neg ? "-" : ""}${tenths / BigInt(10)}.${tenths % BigInt(10)}`;
}
const priorityOf = (cents: bigint, total: bigint): Priority => total <= BigInt(0) ? "low" : cents * BigInt(4) >= total ? "high" : cents * BigInt(10) >= total ? "medium" : "low";

export function leakReport(r: ReportInput): Uint8Array {
  // A report with no findings is one page: if it does not fit, it is laid out once more a little tighter.
  const first = build(r, false);
  return !r.leaks.findings.length && first.pages > 1 ? build(r, true).bytes : first.bytes;
}
function build(r: ReportInput, compact: boolean): { bytes: Uint8Array; pages: number } {
  const locale: Locale = r.locale ?? "en";
  const tr = (key: MessageKey, params?: Params) => translate(locale, key, params), $ = (cents: string | bigint) => currency(locale, cents, r.currency ?? "USD"), n = (v: string | number) => integer(locale, v), text = (s: string) => say(locale, s);
  const pct = (v: string | null) => v === null ? tr("common.notApplicable") : percent(locale, v);
  const leaks = r.leaks, findings = [...leaks.findings].sort((a, b) => BigInt(b.cents) > BigInt(a.cents) ? 1 : BigInt(b.cents) < BigInt(a.cents) ? -1 : a.id < b.id ? -1 : 1);
  const sumOf = BigInt(leaks.totalCents), headline = BigInt(leaks.dedupedCents), w = r.waterfall, pocket = BigInt(w.netPocket);
  const doc = new Doc({ title: tr("report.marginLeakReport"), kind: "internal", brand: r.brand ?? null, date: date(locale, r.generatedAt.slice(0, 10)),
    labels: { page: (p, of) => tr("report.page", { page: n(p), pages: n(of) }), footer: tr(r.shared ? "docs.footer" : "report.footer"), contents: tr("report.contents") } });
  const { pdf, L, R, W } = doc;
  const pill = (x: number, y: number, p: Priority) => { const label = tr(PRIORITY[p].key), wd = Pdf.widthOf(label, 7) + 10; pdf.roundRect(x, y - 3, wd, 11, 2, PRIORITY[p].color); pdf.text(x + 5, y, label, 7, true, WHITE); return wd; };

  // ---------------------------------------------------------------- Title block and contents
  const scope = r.scope;
  doc.start([
    tr("report.generated", { when: dateTime(locale, r.generatedAt, true) }),
    tr(r.shared ? r.from ? "report.linesRangeShared" : "report.linesShared" : r.from ? "report.linesRangeSources" : "report.linesSources", { count: Number(r.lines), from: date(locale, r.from), to: date(locale, r.to), sources: r.sources.join(", ") }),
    scope && scope.chosen < scope.of ? tr("report.scopeSelected", { chosen: n(scope.chosen), total: n(scope.of) }) : tr(r.shared ? "report.scopeAllShared" : "report.scopeAll", { count: findings.length }),
    tr("fx.moneyNote", { code: r.currency ?? "USD" }),
  ]);
  if (r.rejected || r.skipped) doc.callout(tr("report.partialImport", {
    total: n(Number(r.lines) + (r.rejected ?? 0) + (r.skipped ?? 0)), loaded: n(Number(r.lines)),
    rejected: n(r.rejected ?? 0), skipped: n(r.skipped ?? 0),
  }), { tone: "loss", bold: true, size: 8.5 });
  if (r.sample) doc.callout(tr("report.sampleBanner"), { tone: "loss", bold: true, size: 8.5 });
  if (findings.length) doc.contents(7);

  // ---------------------------------------------------------------- 1. Executive summary
  doc.heading(tr("report.executiveSummary"), 100);
  doc.figures([
    // Red only when there is a leak: a clean report shows its zero in ink (30 Nov QA retest).
    { label: tr("report.kpi.leak"), value: $(headline), note: tr("report.kpi.leakHint", { count: findings.length }), tone: headline > BigInt(0) ? "loss" : "ink" },
    { label: tr("report.kpi.share"), value: pct(share(headline, pocket)), note: tr("report.kpi.shareHint", { pocket: $(pocket) }), tone: headline > BigInt(0) ? "loss" : "ink" },
    { label: tr("report.kpi.margin"), value: percent(locale, w.rate), note: tr("report.kpi.marginHint", { margin: $(w.margin) }) },
    { label: tr("report.kpi.lines"), value: n(scope?.affectedLines ?? "0"), note: tr("report.kpi.linesHint", { count: Number(w.lines) }) },
  ]);
  if (!findings.length) doc.callout(tr("report.summaryNone"), { tone: "brand", size: 10 });
  else {
    const first = findings[0], topN = findings.slice(0, Math.min(3, findings.length)), topSum = topN.reduce((a, f) => a + BigInt(f.cents), BigInt(0));
    doc.para(tr("report.summary", { amount: $(headline), share: pct(share(headline, pocket)) }), { size: 10, color: INK });
    if (findings.length > 1) doc.para(tr("report.summaryTop", { title: text(first.title), amount: $(first.cents), share: pct(share(BigInt(first.cents), sumOf)) }), { size: 10, color: INK });
    if (findings.length > 1) doc.para(tr("report.summaryTopN", { count: topN.length, share: pct(share(topSum, sumOf)) }), { size: 10, color: INK });
    if (leaks.overlapLines !== "0") doc.para(tr("report.overlapNote", { count: Number(leaks.overlapLines), overlapCents: $(leaks.overlapCents), totalCents: $(leaks.totalCents) }), { size: 8, color: MUTED });
  }

  // ---------------------------------------------------------------- 2. Recommended actions (specific to each finding)
  const refs: { id: string; page: number; x: number; y: number }[] = [];
  if (findings.length) {
    doc.space(4).heading(tr("report.recommendedActions"), 110);
    doc.para(tr("report.actionsHelp"), { size: 8, color: MUTED, after: 8 });
    findings.slice(0, 5).forEach((f, i) => {
      const p = priorityOf(BigInt(f.cents), sumOf), amount = $(f.cents), next = nextOf(f), top = r.evidence[f.id]?.[0];
      const sc = f.scope, step = tr(next.key, { count: Number(f.lines), customer: sc.customer ?? "", category: sc.category ?? "", tier: sc.tier ?? "", billedAs: sc.billedAs ?? "", share: RULES.freightShareBp / 100 })
        + (top ? " " + tr("report.next.largest", { product: top.product, customer: top.customer, amount: $(top.leak), row: n(top.sourceRow), file: top.sourceFile }) : "");
      const titleW = W - 40 - Pdf.widthOf(amount, 10.5) - 64, titleLines = Pdf.wrap(text(f.title), 10.5, titleW), stepLines = Doc.lines(step, 9, W - 22);
      const who = tr("report.next.whoWhere", { who: tr(next.who), where: `${tr(next.where[0])} › ${tr(next.where[1])}` }), whoLines = Pdf.wrap(who, 8, W - 130);
      const h = 12 + titleLines.length * 13.5 + 12 + 12 + stepLines.length * 12.6 + whoLines.length * 10.5 + 4 + 10;
      doc.block(h, () => {
        let y = doc.y;
        pdf.roundRect(L, y - 4.5, 15, 15, 7.5, BRAND); pdf.text(L + 7.5 - Pdf.widthOf(n(i + 1), 8) / 2, y, n(i + 1), 8, true, WHITE);
        const pw = pill(L + 22, y, p);
        titleLines.forEach((line, k) => pdf.text(L + 28 + pw, y - k * 13.5, line, 10.5, true, INK));
        pdf.text(R, y, amount, 10.5, true, LOSS, "right");
        y -= titleLines.length * 13.5;
        pdf.text(L + 22, y, Pdf.fit(tr("report.attentionMeta", { label: text(f.label), count: Number(f.lines), share: pct(share(BigInt(f.cents), sumOf)) }), 8, W - 22), 8, false, MUTED); y -= 14;
        pdf.text(L + 22, y, tr("report.nextStep"), 8, true, BRAND); y -= 12;
        for (const line of stepLines) { pdf.text(L + 22, y, line, 9, false, BODY); y -= 12.6; }
        refs.push({ id: f.id, page: pdf.pageIndex, x: R, y });
        for (const line of whoLines) { pdf.text(L + 22, y, line, 8, false, MUTED); y -= 10.5; }
        y -= 1.5; pdf.line(L, y + 2, R, y + 2, RULE, 0.5);
        doc.y = y - 10;
      });
    });
    if (findings.length > 5) doc.para(tr("report.moreFindings", { count: findings.length - 5 }), { size: 8, color: MUTED });

    // -------------------------------------------------------------- 3. Where the margin leaks, by type
    const byType = new Map<string, bigint>();
    for (const f of findings) byType.set(text(f.label), (byType.get(text(f.label)) ?? BigInt(0)) + BigInt(f.cents));
    const types = [...byType.entries()].sort((a, b) => b[1] > a[1] ? 1 : b[1] < a[1] ? -1 : 0), biggest = types[0]?.[1] ?? BigInt(1);
    doc.space(4).heading(tr("report.byType"), 40 + Math.min(4, types.length) * 18);
    doc.para(tr("report.byTypeHelp"), { size: 8, color: MUTED, after: 6 });
    for (const [label, cents] of types) {
      doc.need(18);
      pdf.text(L, doc.y, Pdf.fit(label, 9, 170), 9, false, INK);
      const len = biggest > BigInt(0) ? Number(cents * BigInt(1000) / biggest) / 1000 * 210 : 0; // drawing size only; amounts stay exact
      pdf.rect(L + 180, doc.y - 2, 210, 10, PANEL); pdf.rect(L + 180, doc.y - 2, Math.max(1, len), 10, LOSS_BAR);
      pdf.text(R - 52, doc.y, $(cents), 9, true, INK, "right"); pdf.text(R, doc.y, pct(share(cents, sumOf)), 9, false, MUTED, "right");
      doc.y -= 17;
    }
  }

  // ---------------------------------------------------------------- 4. Waterfall
  doc.space(findings.length ? 6 : 0).heading(tr("report.marginWaterfallListPrice"), 40 + w.steps.length * (compact ? 14 : 15.5));
  doc.para(tr("report.waterfallHelp"), { size: 8, color: MUTED, after: 6 });
  const scale = Math.max(1, Math.abs(Number(w.sales.list)));
  w.steps.forEach((s, i) => {
    doc.need(16);
    const v = Number(s.cents), len = Math.min(1, Math.abs(v) / scale) * 160, strong = s.kind === "subtotal" || s.kind === "end" || s.kind === "start";
    if (i % 2 === 0) pdf.rect(L, doc.y - 4.5, W, compact ? 14 : 15.5, PANEL);
    pdf.text(L + 6, doc.y, Pdf.fit(text(s.label), 9, 220), 9, strong, s.kind === "excluded" ? MUTED : INK);
    pdf.rect(L + 236, doc.y - 2, Math.max(0.5, len), 9, s.kind === "minus" || v < 0 ? LOSS_BAR : BAR); // bar length is a drawing size only; the amount stays exact
    pdf.text(R - 6, doc.y, $(s.cents), 9, strong, v < 0 ? LOSS : INK, "right");
    doc.y -= compact ? 14 : 15.5;
  });
  doc.space(6);

  // ---------------------------------------------------------------- 5. Every finding in scope
  const notes = [
    tr("report.moneyIsExactInteger"),
    tr("report.pocketMarginRateOf", { rate: percent(locale, w.rate), count: Number(w.uncostedLines) }),
    tr("report.returnsAndCreditsCredit", { count: Number(w.credits.lines), pocket: $(w.credits.pocket) }),
    tr("report.aTierSPeer", { minimum: $(String(RULES.modeMinListCents)) }),
    tr("report.overDiscountedAtLeast", { value: RULES.excessBp / 100, value2: RULES.patternShare * 100 }),
    tr("report.unrecoveredFreightFreightAbove", { value: RULES.freightShareBp / 100, count: Number(leaks.checked.uncostedLines) }),
    tr("report.returnsAndCreditsLines", { count: Number(leaks.checked.creditLines) }),
    // Priorities, the ROI tracker and "findings to review" only apply when there are findings.
    ...(findings.length ? [tr("report.priorityRule"), r.sample ? tr("report.sampleFindingsAreNot") : tr("report.roiTrackerFoundAcross", { identifiedCents: $(r.roi.identifiedCents), count: Number(r.roi.findings) })] : []),
  ], closing = findings.length ? tr("report.theseAreFindingsTo") : undefined;
  const methodHeight = Doc.columnsHeight(notes, compact ? 7.4 : 7.8, W, closing);
  const evidencePage: Record<string, { page: number; y: number }> = {};
  if (findings.length) {
    doc.space(6).heading(tr("report.allFindings"), 60);
    const totals: Cell[][] = [["", "", "", tr("report.sumOfFindings"), "", $(sumOf), ""]];
    if (leaks.overlapLines !== "0") totals.push(["", "", "", tr("report.lessOverlap"), "", $(-BigInt(leaks.overlapCents)), ""]);
    totals.push(["", "", "", { text: tr("report.kpi.leak"), color: LOSS }, "", { text: $(headline), color: LOSS }, ""]);
    doc.table([{ label: "#", width: 22 }, { label: tr("report.priority"), width: 56 }, { label: tr("report.type"), width: 98 }, { label: tr("report.finding"), width: 170 },
      { label: tr("report.lines"), width: 42, align: "right" }, { label: tr("report.leak2"), width: 78, align: "right" }, { label: tr("report.share"), width: 38, align: "right" }],
      findings.map((f, i) => { const p = priorityOf(BigInt(f.cents), sumOf); return [n(i + 1), { text: tr(PRIORITY[p].key), bold: true, color: PRIORITY[p].color }, text(f.label), text(f.title), n(f.lines), { text: $(f.cents), bold: true, color: LOSS }, pct(share(BigInt(f.cents), sumOf))]; }),
      { totals });

    // -------------------------------------------------------------- 6. Evidence for the largest findings
    if (r.shared) doc.para(tr("report.sharedNote"), { size: 8, color: MUTED, after: 8 });
    else { doc.space(4).heading(tr("report.evidence"), findings.length === 1 ? 270 + methodHeight : 150);
    doc.para(tr("report.evidenceHelp"), { size: 8, color: MUTED, after: 8 });
    const evCols = [{ label: tr("report.sourceFileRow"), width: 126 }, { label: tr("report.invoice"), width: 62 }, { label: tr("report.product"), width: 106 }, { label: tr("report.customer"), width: 102 },
      { label: tr("report.list"), width: 54, align: "right" as const }, { label: tr("report.leak"), width: 54, align: "right" as const }];
    for (const f of findings.slice(0, 6)) {
      const rows = (r.evidence[f.id] ?? []).slice(0, 5), formula = Doc.lines(text(f.formula), 8, W - 16), detail = Doc.lines(text(f.detail), 8, W - 16), more = Number(f.lines) > rows.length;
      const inputs = rows.flatMap(e => Doc.lines(tr("report.evidenceInputs", {
        row: Number(e.sourceRow), discount: $(e.discount), rebate: $(e.rebate), freight: $(e.freight),
        cost: e.cost === null ? tr("common.notApplicable") : $(e.cost), pocket: $(e.pocket),
      }), 7.5, W - 16));
      const cells = rows.map(e => [tr("report.row", { sourceFile: e.sourceFile, sourceRow: Number(e.sourceRow) }), e.invoice, e.product, e.customer, $(e.list), { text: $(e.leak), bold: true, color: LOSS }] as Cell[]);
      const tableOpts = { size: 7.5, maxLines: 1, compact: true, light: true }, h = 22 + 10 + (inputs.length + 1) * 10 + (formula.length + detail.length) * 10 + 4 + (cells.length ? Doc.tableHeight(evCols, cells, tableOpts) : 0) + (more ? 10 : 0) + 12;
      // Keep the final evidence with the method when both fit on a page.
      if (f === findings[Math.min(6, findings.length) - 1] && findings.length > 1 && h + methodHeight < 570)
        doc.need(h + methodHeight + 60);
      doc.block(h, () => {
        let y = doc.y; evidencePage[f.id] = { page: pdf.pageIndex, y };
        pdf.rect(L, y - 6, W, 19, PANEL); pdf.rect(L, y - 6, 3, 19, BRAND);
        pdf.text(L + 10, y, Pdf.fit(tr("report.findingHeading", { label: text(f.label), title: text(f.title) }), 9.5, W - 120), 9.5, true, INK); pdf.text(R - 8, y, $(f.cents), 9.5, true, LOSS, "right"); y -= 22;
        pdf.text(L + 8, y, tr("report.formulaLabel"), 8, true, BRAND); y -= 10;
        for (const line of formula) { pdf.text(L + 8, y, line, 8, false, INK); y -= 10; }
        for (const line of detail) { pdf.text(L + 8, y, line, 8, false, MUTED); y -= 10; }
        doc.y = y - 4;
        if (cells.length) doc.table(evCols, cells, tableOpts);
        pdf.text(L + 5, doc.y, tr("report.sampleRows", { shown: rows.length, total: Number(f.lines) }), 7.5, true, INK); doc.y -= 10;
        for (const line of inputs) { pdf.text(L + 5, doc.y, line, 7.5, false, INK); doc.y -= 10; }
        if (more) { pdf.text(L + 5, doc.y, tr("report.moreLines", { count: Number(f.lines) - rows.length }), 7, false, MUTED); doc.y -= 10; }
        doc.y -= 12;
      });
    }
    if (findings.length > 6) doc.para(tr("report.evidenceMore", { count: findings.length - 6 }), { size: 8, color: MUTED, after: 6 }); }
  }

  // ---------------------------------------------------------------- 7. Method, kept whole with its heading
  doc.space(2).heading(tr("report.howTheseNumbersAre"), methodHeight);
  doc.columns(notes, { size: compact ? 7.4 : 7.8, after: closing });

  // Page references from each action to its evidence, now that the evidence pages are known.
  for (const ref of refs) {
    const at = evidencePage[ref.id]; if (!at) continue;
    const label = tr("report.next.evidence", { page: n(at.page + 1) });
    pdf.onPage(ref.page, () => { pdf.text(ref.x, ref.y, label, 8, true, BRAND, "right"); pdf.link(ref.x - Pdf.widthOf(label, 8), ref.y - 3, Pdf.widthOf(label, 8), 11, at.page, at.y); });
  }
  const pages = pdf.pageCount;
  return { bytes: doc.finish({ subject: tr("report.subject") }), pages };
}
