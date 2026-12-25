// Sharing programme 6.1 (docs/evidence/SHARING_PROGRAMME_PROGRESS.md, "Design of PR 6.1"): what a shared copy of the leak and margin results
// holds. It is one whole snapshot by one person, never rows that are merged: the findings of two people would add up to a total that nobody
// calculated. The numbers are the ones on that person's own screens and are never worked out again on the other side.
//
// Every field is named here (strict schemas), so nothing else can travel: no invoice, line or source file, and no time a scan took, which would
// make every look a change. The data set is locked like cost (lib/sharing/catalog.ts).
import { z } from "zod";
import type { LeakResult } from "../margin/leaks";
import type { Waterfall } from "../margin/views";
import { VaultError } from "../vault/protocol";
import { msg } from "../i18n/core";

/** Findings are one per customer and rule at most; the limit only keeps a damaged or hostile copy from filling a vault. */
export const MAX_FINDINGS = 50_000;
export const count = z.string().regex(/^(0|[1-9][0-9]{0,17})$/);
export const cents = z.string().regex(/^(0|-?[1-9][0-9]{0,29})$/);
const text = z.string().max(2000);
// Real days only, in years a page can draw: a copy with "2026-02-31" would stop the page of everyone who receives it.
const day = z.iso.date().refine(d => d >= "1900-01-01" && d <= "2999-12-31").nullable();
export const LEAK_TYPES = ["small_order_loss", "free_delivery_loss", "below_floor", "discount_outlier", "unrecovered_freight", "negative_margin", "below_lower_tier", "below_cost"] as const satisfies readonly LeakResult["findings"][number]["type"][];
const STEPS = ["list", "discount", "rebate", "freight", "salesPocket", "credits", "netPocket", "uncostedPocket", "costedPocket", "cost", "margin"] as const satisfies readonly Waterfall["steps"][number]["key"][];
export const Finding = z.object({ id: z.string().min(1).max(600), type: z.enum(LEAK_TYPES), label: text, title: text, scope: z.array(z.tuple([z.string().max(60), z.string().max(400)])).max(6), lines: count, cents, formula: text, detail: text }).strict();
const Leaks = z.object({
  from: day, to: day, findings: z.array(Finding).max(MAX_FINDINGS), totalCents: cents, overlapCents: cents, overlapLines: count, dedupedCents: cents, affectedLines: count,
  checked: z.object({ saleLines: count, creditLines: count, uncostedLines: count, untieredLines: count, tiers: count }).strict(),
}).strict();
const Comp = z.object({ lines: count, list: cents, discount: cents, rebate: cents, freight: cents, pocket: cents }).strict();
export const Margin = z.object({
  lines: count, sales: Comp, credits: Comp, netPocket: cents, costedLines: count, costedPocket: cents, cost: cents, margin: cents, rate: z.string().regex(/^(n\/a|-?\d{1,12}(\.\d{1,4})?%)$/), uncostedLines: count, uncostedPocket: cents,
  steps: z.array(z.object({ key: z.enum(STEPS), label: text, cents, kind: z.enum(["start", "minus", "plus", "subtotal", "excluded", "end"]) }).strict()).length(STEPS.length),
}).strict();
export const person = z.object({ userId: z.uuid(), deviceId: z.uuid(), name: z.string().trim().min(1).max(320) }).strict();
const Shared = z.object({
  v: z.literal("1"), by: person, at: z.iso.datetime(), currency: z.string().regex(/^[A-Z]{3}$/),
  /** Only made-up Playground data; rows of the sales files that were left out. */
  sample: z.boolean(), rejected: count, skipped: count,
  /** The 90 days of Home, and everything that was imported. */
  recent: Leaks, all: Leaks, margin: Margin,
}).strict();
export type SharedResults = z.infer<typeof Shared>;
export type SharedLeaks = z.infer<typeof Leaks>;

const n = BigInt, damaged = () => new VaultError("SHARE", msg("share.err.damaged"));
/** The sums on the page must be the sums of what is under them. A copy that does not add up is refused as damaged. */
function addsUp(r: SharedResults): boolean {
  for (const l of [r.recent, r.all]) {
    if (l.findings.reduce((s, f) => s + n(f.cents), n(0)) !== n(l.totalCents) || n(l.totalCents) - n(l.overlapCents) !== n(l.dedupedCents)) return false;
    if (new Set(l.findings.map(f => f.id)).size !== l.findings.length || (l.from !== null && l.to !== null && l.from > l.to)) return false;
  }
  return marginAddsUp(r.margin);
}
export function marginAddsUp(m: z.infer<typeof Margin>): boolean {
  const step = Object.fromEntries(m.steps.map(s => [s.key, n(s.cents)]));
  return m.steps.every((s, i) => s.key === STEPS[i]) && n(m.sales.lines) + n(m.credits.lines) === n(m.lines) && n(m.costedLines) + n(m.uncostedLines) === n(m.lines)
    && n(m.sales.pocket) + n(m.credits.pocket) === n(m.netPocket) && n(m.costedPocket) + n(m.uncostedPocket) === n(m.netPocket) && n(m.costedPocket) - n(m.cost) === n(m.margin)
    && step.netPocket === n(m.netPocket) && step.costedPocket === n(m.costedPocket) && -step.cost === n(m.cost) && step.margin === n(m.margin);
}
/** A copy as it may be stored, sent or shown: exactly the fields above, in their order, and adding up. Used before sending and after receiving. */
export function checkResults(value: unknown): SharedResults {
  const r = Shared.safeParse(value);
  if (!r.success || !addsUp(r.data)) throw damaged();
  return r.data;
}
/** One text for one content, whatever order the fields came in: the base of the comparison here. */
export const resultsText = (r: SharedResults) => JSON.stringify(checkResults(r));
/** Whether two copies say the same, whoever worked them out and when. */
export const sameResults = (a: SharedResults, b: SharedResults) => { const bare = (r: SharedResults) => resultsText({ ...r, by: a.by, at: a.at }); return bare(a) === bare(b); };

export const findingOf = (f: LeakResult["findings"][number]) => ({ id: f.id, type: f.type, label: f.label, title: f.title, scope: Object.entries(f.scope).sort(([a], [b]) => a < b ? -1 : 1), lines: f.lines, cents: f.cents, formula: f.formula, detail: f.detail });
type Range = { from: string | null; to: string | null };
const leaksOf = (l: LeakResult, range: Range): SharedLeaks => ({
  from: range.from, to: range.to,
  findings: l.findings.map(findingOf),
  totalCents: l.totalCents, overlapCents: l.overlapCents, overlapLines: l.overlapLines, dedupedCents: l.dedupedCents, affectedLines: l.affectedLines ?? "0",
  checked: { saleLines: l.checked.saleLines, creditLines: l.checked.creditLines, uncostedLines: l.checked.uncostedLines, untieredLines: l.checked.untieredLines, tiers: l.checked.tiers },
});
const compOf = (c: Waterfall["sales"]) => ({ lines: c.lines, list: c.list, discount: c.discount, rebate: c.rebate, freight: c.freight, pocket: c.pocket });
export const buildMargin = (m: Waterfall) => ({ lines: m.lines, sales: compOf(m.sales), credits: compOf(m.credits), netPocket: m.netPocket, costedLines: m.costedLines, costedPocket: m.costedPocket, cost: m.cost, margin: m.margin, rate: m.rate, uncostedLines: m.uncostedLines, uncostedPocket: m.uncostedPocket,
  steps: m.steps.map(s => ({ key: s.key, label: s.label, cents: s.cents, kind: s.kind })) });
/** The copy one person shares, from the very results their own Home, Margin and Leak Report pages show. */
export function buildResults(x: { by: { userId: string; deviceId: string; name: string }; at: string; currency: string; sample: boolean; rejected: number; skipped: number; recent: { leaks: LeakResult; range: Range }; all: { leaks: LeakResult; range: Range }; margin: Waterfall }): SharedResults {
  const m = x.margin;
  if (m.filters.by.length || m.filters.from || m.filters.to) throw new VaultError("INPUT", msg("vault.badInput"));
  return checkResults({
    v: "1", by: { userId: x.by.userId, deviceId: x.by.deviceId, name: x.by.name }, at: x.at, currency: x.currency, sample: x.sample, rejected: String(x.rejected), skipped: String(x.skipped),
    recent: leaksOf(x.recent.leaks, x.recent.range), all: leaksOf(x.all.leaks, x.all.range),
    margin: { lines: m.lines, sales: compOf(m.sales), credits: compOf(m.credits), netPocket: m.netPocket, costedLines: m.costedLines, costedPocket: m.costedPocket, cost: m.cost, margin: m.margin, rate: m.rate, uncostedLines: m.uncostedLines, uncostedPocket: m.uncostedPocket,
      steps: m.steps.map(s => ({ key: s.key, label: s.label, cents: s.cents, kind: s.kind })) },
  });
}
