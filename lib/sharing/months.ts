// Sharing programme 6.4 (docs/evidence/SHARING_PROGRAMME_PROGRESS.md, "Design of PR 6.4"): a closed month. Its figures are frozen when somebody
// closes it, and the check code is the SHA-256 of exactly these fields: every computer works it out again, so the same code means the same figures.
// Closed months travel beside the live results (the data set `results`, lib/sharing/publish.ts) as a set that only grows. A correction is a new
// revision that names the code of the one before; nothing is ever changed or removed.
//
// As with the results, every field is named here (strict schemas), so no invoice, line or source file can travel, and the sums must add up.
import { z } from "zod";
import type { Waterfall } from "../margin/views";
import type { LeakResult } from "../margin/leaks";
import { Finding, LEAK_TYPES, Margin, buildMargin, cents, count, findingOf, marginAddsUp, person } from "./results";
import { sha256 } from "./bytes";
import { VaultError } from "../vault/protocol";
import { msg } from "../i18n/core";

/** Twenty years of months. More cannot be closed, so a list always fits. */
export const MAX_MONTHS = 240;
export const TOP_FINDINGS = 10;
const hash = z.string().regex(/^[0-9a-f]{64}$/), n = BigInt, damaged = () => new VaultError("SHARE", msg("share.err.damaged"));
const Leaks = z.object({
  types: z.array(z.object({ type: z.enum(LEAK_TYPES), findings: count, lines: count, cents }).strict()).max(LEAK_TYPES.length), top: z.array(Finding).max(TOP_FINDINGS),
  findings: count, totalCents: cents, overlapCents: cents, overlapLines: count, dedupedCents: cents, affectedLines: count, saleLines: count,
}).strict();
const Content = z.object({
  v: z.literal("1"), month: z.string().regex(/^(19|20)\d\d-(0[1-9]|1[0-2])$/), revision: z.string().regex(/^[1-9]\d{0,2}$/), /** The code of the revision this one corrects. */ replaces: hash.nullable(),
  by: person, at: z.iso.datetime(), currency: z.string().regex(/^[A-Z]{3}$/), sample: z.boolean(),
  /** Whether it was closed although the monthly check had something open, and how many differences there were. */
  acknowledged: z.boolean(), openIssues: count,
  leaks: Leaks, margin: Margin, /** The code of the month's review pack among the shared documents (6.3). */ pack: hash,
}).strict();
export type MonthContent = z.infer<typeof Content>;
export type ClosedMonth = MonthContent & { code: string };
const Wire = Content.extend({ code: hash }).strict();

function addsUp(m: MonthContent): boolean {
  const l = m.leaks, sum = (key: "findings" | "cents") => l.types.reduce((s, t) => s + n(t[key]), n(0));
  return new Set(l.types.map(t => t.type)).size === l.types.length && sum("cents") === n(l.totalCents) && sum("findings") === n(l.findings) && n(l.totalCents) - n(l.overlapCents) === n(l.dedupedCents)
    && n(l.top.length) <= n(l.findings) && new Set(l.top.map(f => f.id)).size === l.top.length && l.top.every(f => l.types.some(t => t.type === f.type)) && marginAddsUp(m.margin) && (m.revision === "1") === (m.replaces === null);
}
const checked = (value: unknown): MonthContent => { const r = Content.safeParse(value); if (!r.success || !addsUp(r.data)) throw damaged(); return r.data; };
/** The code covers every field, in the fixed order of the schema, whatever order they came in. */
export const monthCode = (value: unknown) => sha256(new TextEncoder().encode(JSON.stringify(checked(value))));
export async function sealMonth(content: MonthContent): Promise<ClosedMonth> { const c = checked(content); return { ...c, code: await monthCode(c) }; }
/** A closed month as it may be stored, sent or shown. One changed figure gives another code, and it is refused. */
export async function checkMonth(value: unknown): Promise<ClosedMonth> {
  const r = Wire.safeParse(value); if (!r.success) throw damaged(); const { code, ...content } = r.data;
  if (await monthCode(content) !== code) throw damaged(); return { ...checked(content), code };
}
/** A closed month on its way. `via`: whom the sender had it from, when they have not seen it signed by the person it names. Without it, somebody could close
 *  a month in another person's name, and that person's own computer would make it genuine by sending the list on. */
export type PassedMonth = { month: ClosedMonth; via: string | null };
const Passed = z.object({ month: z.unknown(), via: z.uuid().nullable() }).strict();
export async function checkMonths(value: unknown): Promise<PassedMonth[]> {
  if (!Array.isArray(value) || value.length > MAX_MONTHS) throw damaged(); const out: PassedMonth[] = [];
  for (const x of value) { const p = Passed.safeParse(x); if (!p.success) throw damaged(); out.push({ month: await checkMonth(p.data.month), via: p.data.via }); }
  if (new Set(out.map(m => m.month.code)).size !== out.length) throw damaged(); return out;
}
/** Whether a month is over by this computer's day. A clock or a time zone may be a day off; a month that lies ahead was never closed by the app. */
export const isOver = (month: string, today: string) => month < new Date(Date.parse(today + "T00:00:00Z") + 86_400_000).toISOString().slice(0, 7);
type Key = { month: string; revision: string; code: string };
/** Newest month first, its newest revision first. The code decides the rest, so that every computer has the same order. */
export const byMonth = (a: Key, b: Key) => a.month !== b.month ? (a.month < b.month ? 1 : -1) : a.revision !== b.revision ? Number(b.revision) - Number(a.revision) : a.code < b.code ? -1 : a.code > b.code ? 1 : 0;
/** Every month of both lists, once. All computers that hold the same months make the same list, so sending them comes to an end. */
export function joinMonths<T extends Key>(...lists: readonly (readonly T[])[]): T[] { return [...new Map(lists.flat().map(m => [m.code, m])).values()].sort(byMonth).slice(0, MAX_MONTHS); }
/** Whether two closings of a month have the same figures, whoever made them and when. Both were checked already, so their fields stand in one order. */
export const sameFigures = (a: MonthContent, b: MonthContent) => { const f = (m: MonthContent) => JSON.stringify([m.month, m.currency, m.sample, m.acknowledged, m.openIssues, m.leaks, m.margin]); return f(a) === f(b); };

/** The closed month, from the very monthly check and the margin figures the person has on their screen. */
export function buildMonth(x: { month: string; revision: string; replaces: string | null; by: { userId: string; deviceId: string; name: string }; at: string; currency: string; sample: boolean; acknowledged: boolean; openIssues: number; leaks: Omit<LeakResult, "findings"> & { findings: LeakResult["findings"]; findingCount: string; types: { type: string; findings: string; lines: string; cents: string }[] }; margin: Waterfall; pack: string }): MonthContent {
  const f = x.margin.filters, l = x.leaks;
  if (f.by.length || f.from !== x.month || f.to !== x.month) throw new VaultError("INPUT", msg("vault.badInput"));
  return checked({
    v: "1", month: x.month, revision: x.revision, replaces: x.replaces, by: { userId: x.by.userId, deviceId: x.by.deviceId, name: x.by.name }, at: x.at, currency: x.currency, sample: x.sample, acknowledged: x.acknowledged, openIssues: String(x.openIssues),
    leaks: { types: l.types, top: l.findings.slice(0, TOP_FINDINGS).map(findingOf), findings: l.findingCount, totalCents: l.totalCents, overlapCents: l.overlapCents, overlapLines: l.overlapLines, dedupedCents: l.dedupedCents, affectedLines: l.affectedLines ?? "0", saleLines: l.checked.saleLines },
    margin: buildMargin(x.margin), pack: x.pack,
  });
}
