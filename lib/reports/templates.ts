// Chunk 8C-1: documents generated locally in the vault worker, in the user's language. A vendor negotiation sheet
// (one vendor's cost history, the last 12 months of purchases and cheaper quotes from other vendors) and a rebate
// agreement drawn from a customer rebate program. Exact integer cents; no notes; PDF text only (no actions).
// 30 Nov 2026 document format (lib/pdf/document.ts):
// - The negotiation sheet is internal: it lists other vendors' prices and our talking points, so it carries the
//   company's name in the header, the RebateHQ mark in the footer and "for internal use". Its talking points are
//   worked out from its own figures: cost rises ranked by what they cost a year, items another vendor sells for less,
//   and last year's volume.
// - The rebate agreement goes to the customer: the company's letterhead only, numbered clauses, the tier table and
//   signature blocks side by side.
import type { Engine } from "../vault/engine";
import { sqlText as Q } from "../spike/exact";
import { rhaSql } from "../margin/sql";
import { basisPointsDecimal } from "../margin/decimal";
import { Doc, LOSS, BODY, MUTED, type Cell } from "../pdf/document";
import { documentBrand } from "../quotes/documents";
import { VaultError } from "../vault/protocol";
import { currency, date, decimal, integer, percent, translate, msg, type Locale, type MessageKey, type Params } from "../i18n/core";
import { businessToday } from "../vault/today";

const rows = async (e: Engine, sql: string) => (await e.conn.query(sql)).toArray().map(r => ({ ...r }) as Record<string, unknown>);
const S = (v: unknown) => v === null || v === undefined ? "" : String(v);
export const SHEET_ROWS = 200;
const big = (v: unknown) => BigInt(S(v) || "0");

/** Vendor negotiation sheet for one vendor (its newest cost per item, the previous cost, purchases in the last 365 days). */
export async function negotiationSheet(e: Engine, vendor: unknown, locale: Locale, code: string, today = businessToday()) {
  if (typeof vendor !== "string" || !vendor || vendor.length > 200) throw new VaultError("TEMPLATE", msg("templates.invalid"));
  const v = Q(vendor), since = `DATE ${Q(today)} - INTERVAL 365 DAY`;
  const items = await rows(e, `WITH c AS (SELECT vendor, product_id, cost, effective_date, lag(cost) OVER (PARTITION BY vendor, product_id ORDER BY effective_date, id) AS prev,
 row_number() OVER (PARTITION BY vendor, product_id ORDER BY effective_date DESC, id DESC) AS n FROM vendor_costs WHERE effective_date <= DATE ${Q(today)}),
mine AS (SELECT * FROM c WHERE n = 1 AND vendor = ${v}),
other AS (SELECT product_id, min(cost) AS best FROM c WHERE n = 1 AND vendor <> ${v} GROUP BY product_id),
bought AS (SELECT product_id, sum(quantity) AS qty, sum(amount_cents) AS spend FROM purchases WHERE supplier = ${v} AND receipt_date > ${since} AND receipt_date <= DATE ${Q(today)} GROUP BY product_id)
SELECT m.product_id, coalesce(p.description,'') AS description, m.cost::VARCHAR AS cost, m.prev::VARCHAR AS prev, m.effective_date::VARCHAR AS since,
 CASE WHEN m.prev > 0 THEN ${rhaSql("CAST(m.cost - m.prev AS HUGEINT) * 10000", "m.prev")} END::VARCHAR AS change_bp, o.best::VARCHAR AS best,
 coalesce(b.qty, 0)::VARCHAR AS qty, coalesce(b.spend, 0)::VARCHAR AS spend,
 CASE WHEN o.best < m.cost THEN ${rhaSql("CAST(m.cost - o.best AS HUGEINT) * CAST(coalesce(b.qty,0) * 10000 AS HUGEINT)", "10000")} ELSE 0 END::VARCHAR AS gap,
 CASE WHEN m.prev IS NOT NULL AND m.cost > m.prev THEN ${rhaSql("CAST(m.cost - m.prev AS HUGEINT) * CAST(coalesce(b.qty,0) * 10000 AS HUGEINT)", "10000")} ELSE 0 END::VARCHAR AS rise
FROM mine m LEFT JOIN products p USING (product_id) LEFT JOIN other o USING (product_id) LEFT JOIN bought b USING (product_id)
ORDER BY coalesce(b.spend, 0) DESC, m.product_id`);
  if (!items.length) throw new VaultError("TEMPLATE", msg("templates.noVendor"));
  const sum = (k: string) => items.reduce((s, r) => s + big(r[k]), BigInt(0)), money = (c: string | bigint) => currency(locale, c, code);
  const rises = items.filter(r => r.change_bp !== null && big(r.change_bp) > BigInt(0)).length, cheaper = items.filter(r => r.best !== null && big(r.best) < big(r.cost)).length;
  const facts = { items: items.length, spend: sum("spend").toString(), gap: sum("gap").toString(), rises, cheaper };
  const tr = (k: MessageKey, p?: Params) => translate(locale, k, p), n = (x: number) => integer(locale, x);
  const label = (r: Record<string, unknown>) => S(r.product_id) + (r.description ? " · " + S(r.description) : "");
  const qtyText = (r: Record<string, unknown>) => decimal(locale, S(r.qty).replace(/(\.\d*?)0+$/, "$1").replace(/\.$/, ""));
  const title = tr("templates.sheetTitle", { vendor });
  const doc = new Doc({ title, kind: "internal", brand: await documentBrand(e), date: date(locale, today),
    labels: { page: (p, of) => tr("report.page", { page: n(p), pages: n(of) }), footer: tr("templates.footerInternal"), contents: tr("report.contents") } });
  doc.start([tr("templates.generated", { date: date(locale, today) }), tr("fx.moneyNote", { code })]);

  doc.heading(tr("templates.summary"), 110);
  doc.figures([
    { label: tr("templates.kpi.spend"), value: money(facts.spend), note: tr("templates.kpi.spendNote", { count: facts.items }) },
    { label: tr("templates.kpi.rises"), value: n(rises), note: tr("templates.kpi.risesNote", { value: money(sum("rise")) }), tone: rises ? "loss" : "ink" },
    { label: tr("templates.kpi.cheaper"), value: n(cheaper), note: tr("templates.kpi.cheaperNote"), tone: cheaper ? "loss" : "ink" },
    { label: tr("templates.kpi.saving"), value: money(facts.gap), note: tr("templates.kpi.savingNote"), tone: "brand" },
  ]);
  doc.para(tr("templates.sheetSpend", { spend: money(facts.spend), items: n(facts.items) }), { size: 9.5 });
  doc.para(tr("templates.sheetRises", { count: n(rises) }), { size: 9.5 });
  doc.para(tr("templates.sheetCheaper", { count: n(cheaper), gap: money(facts.gap) }), { size: 9.5, after: 8 });

  // Talking points from this vendor's own figures, largest first; then the volume and the close.
  const points: { value: bigint; text: string }[] = [];
  for (const r of items) {
    const q = /[1-9]/.test(S(r.qty)); // quantities are decimals: any non-zero digit means some were bought
    if (r.change_bp !== null && big(r.change_bp) > BigInt(0)) points.push({ value: big(r.rise), text: tr(q ? "templates.tp.rise" : "templates.tp.riseNoQty", { item: label(r), prev: money(S(r.prev)), cost: money(S(r.cost)), change: percent(locale, basisPointsDecimal(big(r.change_bp))), since: date(locale, S(r.since)), qty: qtyText(r), value: money(S(r.rise)) }) });
    if (r.best !== null && big(r.best) < big(r.cost)) points.push({ value: big(r.gap), text: tr(q ? "templates.tp.match" : "templates.tp.matchNoQty", { vendor, item: label(r), best: money(S(r.best)), cost: money(S(r.cost)), qty: qtyText(r), value: money(S(r.gap)) }) });
  }
  points.sort((a, b) => b.value > a.value ? 1 : b.value < a.value ? -1 : 0);
  const list = points.slice(0, 5).map(p => p.text);
  if (!list.length) list.push(tr("templates.point1"), tr("templates.point2"));
  if (big(facts.spend) > BigInt(0)) list.push(tr("templates.tp.volume", { vendor, spend: money(facts.spend), items: n(facts.items) }));
  list.push(tr("templates.point3"));
  doc.heading(tr("templates.points"), 60);
  list.forEach((p, i) => doc.para(`${n(i + 1)}. ${p}`, { size: 9.5, after: 5 }));
  if (points.length > 5) doc.para(tr("templates.tp.more", { count: points.length - 5 }), { size: 8, color: [0.42, 0.45, 0.49] });

  doc.heading(tr("templates.items"), 60);
  const body: Cell[][] = items.slice(0, SHEET_ROWS).map(r => [label(r), money(S(r.cost)), r.prev === null ? "-" : money(S(r.prev)),
    r.change_bp === null ? "-" : { text: percent(locale, basisPointsDecimal(big(r.change_bp))), color: big(r.change_bp) > BigInt(0) ? LOSS : undefined }, r.best === null ? "-" : money(S(r.best)), qtyText(r), money(S(r.spend))]);
  doc.table([{ label: tr("templates.colItem"), width: 170 }, { label: tr("templates.colCost"), width: 56, align: "right" }, { label: tr("templates.colPrevious"), width: 56, align: "right" }, { label: tr("templates.colChange"), width: 50, align: "right" },
    { label: tr("templates.colBest"), width: 58, align: "right" }, { label: tr("templates.colQty"), width: 50, align: "right" }, { label: tr("templates.colSpend"), width: 64, align: "right" }], body,
    { size: 8, totals: [[tr("templates.total"), "", "", "", "", "", money(facts.spend)]] });
  if (items.length > SHEET_ROWS) doc.para(tr("templates.topRows", { shown: n(SHEET_ROWS), total: n(items.length) }), { size: 8 });

  doc.heading(tr("templates.agreed"), 100);
  doc.blank(tr("templates.agreedCost"));
  doc.block(24, () => {
    doc.y -= 8;
    for (const [i, key] of (["templates.agreedFrom", "templates.agreedBy"] as const).entries()) {
      const x = doc.L + i * 258;
      doc.pdf.text(x, doc.y, tr(key), 9, false, BODY);
      doc.pdf.line(x + 102, doc.y - 2, x + 246, doc.y - 2, MUTED, 0.6);
    }
    doc.y -= 16;
  });
  doc.blank(tr("templates.riskCoverage"), 200);
  doc.blank(tr("templates.followUp"), 200);
  return { name: `rebatehq-negotiation-${vendor.replace(/[^A-Za-z0-9_-]+/g, "-").slice(0, 40) || "vendor"}.pdf`, bytes: doc.finish({ subject: title }), facts };
}

/** Rebate agreement drawn from a customer rebate program: parties, term, tiers, scope, settlement and signatures. */
export async function rebateAgreement(e: Engine, id: unknown, locale: Locale, code: string, today = businessToday()) {
  if (typeof id !== "string" || !id || id.length > 200) throw new VaultError("TEMPLATE", msg("templates.invalid"));
  const p = (await rows(e, `SELECT r.*, r.period_start::VARCHAR AS from_d, r.period_end::VARCHAR AS to_d, coalesce(c.name,'') AS customer_name FROM rebate_programs r LEFT JOIN customers c USING (customer_id) WHERE r.id = ${Q(id)}`))[0];
  if (!p) throw new VaultError("TEMPLATE", msg("templates.noProgram"));
  const tiers = await rows(e, `SELECT from_cents::VARCHAR AS f, to_cents::VARCHAR AS t, rate_milli FROM rebate_tiers WHERE program_id = ${Q(id)} ORDER BY from_cents`);
  const money = (c: string) => currency(locale, c, code), rate = (m: unknown) => percent(locale, (Number(m) / 1000).toFixed(3).replace(/\.?0+$/, ""));
  const tr = (k: MessageKey, x?: Params) => translate(locale, k, x), n = (x: number) => integer(locale, x), brand = await documentBrand(e);
  const title = tr("templates.agreementTitle"), clause = (i: number, k: MessageKey) => tr("templates.clause", { n: n(i), title: tr(k) });
  const doc = new Doc({ title, kind: "external", brand, date: date(locale, today),
    labels: { page: (pg, of) => tr("report.page", { page: n(pg), pages: n(of) }), footer: tr("templates.agreementFooter", { reference: S(p.reference) }), contents: tr("report.contents") } });
  doc.start([S(p.reference) + " · " + S(p.name), tr("fx.moneyNote", { code })], { address: brand?.address ?? [] });
  doc.callout(tr("templates.draftNotice", { date: date(locale, today) }), { tone: "brand", size: 9 });

  doc.heading(clause(1, "templates.parties"), 50);
  if (brand?.company) doc.para(tr("templates.supplierNamed", { name: brand.company }), { size: 10 }); else doc.blank(tr("templates.supplier"), 70);
  doc.para(tr("templates.customer", { name: S(p.customer_name) || S(p.customer_id), id: S(p.customer_id) }), { size: 10, after: 6 });
  doc.heading(clause(2, "templates.term"), 30);
  doc.para(tr("templates.termBody", { from: date(locale, S(p.from_d)), to: date(locale, S(p.to_d)) }), { size: 10, after: 6 });
  doc.heading(clause(3, "templates.calculation"), 60 + tiers.length * 18);
  doc.para(tr(p.mode === "retroactive" ? "templates.retroactive" : "templates.incremental"), { size: 10, after: 6 });
  doc.table([{ label: tr("templates.colFrom"), width: 200, align: "right" }, { label: tr("templates.colTo"), width: 200, align: "right" }, { label: tr("templates.colRate"), width: 104, align: "right" }],
    tiers.map(t => [money(S(t.f)), t.t === null ? tr("templates.noLimit") : money(S(t.t)), { text: rate(t.rate_milli), bold: true }]), { size: 9 });
  doc.heading(clause(4, "templates.scope"), 30);
  doc.para(tr("templates.eligible", { list: S(p.eligible_skus) || tr("templates.allItems") }), { size: 10 }); if (S(p.excluded_skus)) doc.para(tr("templates.excluded", { list: S(p.excluded_skus) }), { size: 10 });
  // The settlement clause keeps with the signatures, so a signature block never stands on a page by itself.
  doc.heading(clause(5, "templates.settlement"), Doc.paraHeight(tr("templates.settlementBody"), 10, doc.W) + 26 + 36 + Doc.signaturesHeight(3));
  doc.para(tr("templates.settlementBody"), { size: 10 }); doc.blank(tr("templates.paymentTerms"));
  doc.heading(clause(6, "templates.signatures"), Doc.signaturesHeight(3));
  doc.signatures([{ title: tr("templates.forSupplier") + (brand?.company ? ": " + brand.company : ""), lines: [tr("templates.signature"), tr("templates.nameTitle"), tr("templates.dateSigned")] },
    { title: tr("templates.forCustomer") + ": " + (S(p.customer_name) || S(p.customer_id)), lines: [tr("templates.signature"), tr("templates.nameTitle"), tr("templates.dateSigned")] }]);
  return { name: `rebatehq-rebate-agreement-${S(p.reference).replace(/[^A-Za-z0-9_-]+/g, "-").slice(0, 40) || "program"}.pdf`, bytes: doc.finish({ subject: title }), tiers: tiers.length };
}
