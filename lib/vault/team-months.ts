// Sharing programme 6.4: the closed months in this vault (table closed_months, local vault v32), apart from the live results: "use mine", sales that
// were removed or an Owner who starts again must not take a closed month along. 'waiting': closed here and not yet with the team. 'team': in the team's
// newest list. 'again': closed for the team, but missing in a newer list; whoever sends adds it again. 'lost': closed here, but a colleague was first.
import { sqlText as Q } from "../spike/exact";
import type { Engine } from "./engine";
import { rows } from "../pricing/rules";
import { MAX_MONTHS, byMonth, isOver, joinMonths, type ClosedMonth, type PassedMonth } from "../sharing/months";
import type { DocInfo } from "../sharing/documents";

export type MonthState = "waiting" | "team" | "again" | "lost";
/** `sender`: whose signature stood behind the list in which it came here, and `via` whom they had it from, as they say. Only a month that its own person
 *  signed, as theirs, counts as closed by them; everything else is shown as passed on. */
export type StoredMonth = ClosedMonth & { state: MonthState; sender: string; via: string | null };
export const list = async (e: Engine): Promise<StoredMonth[]> => (await rows(e, "SELECT payload,state,sender,via FROM closed_months")).map(r => ({ ...JSON.parse(String(r.payload)) as ClosedMonth, state: r.state as MonthState, sender: String(r.sender), via: r.via === null ? null : String(r.via) })).sort(byMonth);
const bare = ({ state: _, sender: __, via: ___, ...m }: StoredMonth): ClosedMonth => m;
/** Whether its own person was seen to sign it. */
export const genuine = (m: { by: { userId: string }; sender: string; via: string | null }) => m.sender === m.by.userId && m.via === null;
/** As it is sent on: with the word of whom it came from, unless its own person signed it. */
const pass = (m: StoredMonth): PassedMonth => ({ month: bare(m), via: genuine(m) ? null : m.sender });
export const insert = (m: ClosedMonth, state: MonthState, sender: string, at: string, via: string | null = null) => `INSERT INTO closed_months VALUES(${[m.code, m.month].map(Q).join(",")},${Number(m.revision)},${[state, sender].map(Q).join(",")},${via === null ? "NULL" : Q(via)},${[JSON.stringify(m), at].map(Q).join(",")});`;
const setState = (code: string, state: MonthState) => `UPDATE closed_months SET state=${Q(state)} WHERE code=${Q(code)};`;
/** What counts as closed: also here, when it still has to reach the team. */
export const standing = (held: readonly StoredMonth[]) => held.filter(m => m.state !== "lost");
/** Closed here, but a colleague closed the same month first. */
export const beaten = (held: readonly StoredMonth[], team: readonly PassedMonth[]) => held.filter(m => m.state === "waiting" && !team.some(x => x.month.code === m.code) && team.some(x => x.month.month === m.month && Number(x.month.revision) >= Number(m.revision)));
/** The newest list of the team was read. Nothing that was closed is dropped because it is not in it, or because the list is full of others. */
export function taken(held: readonly StoredMonth[], team: readonly PassedMonth[], sender: string, at: string, today: string): string {
  const real = team.filter(x => isOver(x.month.month, today)), now = new Set(real.map(x => x.month.code)), here = new Map(held.map(m => [m.code, m])), lost = new Set(beaten(held, real).map(m => m.code)); let room = MAX_MONTHS - held.length;
  return real.map(({ month: m, via }) => { const h = here.get(m.code); if (h) return setState(m.code, "team") + (!genuine(h) && genuine({ by: m.by, sender, via }) ? `UPDATE closed_months SET sender=${Q(sender)},via=NULL WHERE code=${Q(m.code)};` : ""); return room-- > 0 ? insert(m, "team", sender, at, via) : ""; }).join("")
    + held.filter(m => !now.has(m.code)).map(m => m.state === "team" ? setState(m.code, "again") : lost.has(m.code) ? setState(m.code, "lost") : "").join("");
}
/** Whether the team's newest list lacks a month that stands here. A full list adds nothing by itself: two full ones that differ would go back and forth for ever. */
export const owes = (held: readonly StoredMonth[]) => held.some(m => m.state === "waiting") || (held.length < MAX_MONTHS && held.some(m => m.state === "again"));
export const all = (held: readonly StoredMonth[]): PassedMonth[] => joinMonths(standing(held)).map(pass);
export const sent = (months: readonly PassedMonth[]) => months.map(m => setState(m.month.code, "team")).join("");
export const NO_SENDER = "DELETE FROM closed_months WHERE state IN ('waiting','lost');", CLEAR = "DELETE FROM closed_months;";
/** The newest revision of a month, or none. */
export const current = (held: readonly StoredMonth[], month: string) => standing(held).find(m => m.month === month);
const lastDay = (month: string) => new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0)).toISOString().slice(0, 10);
/** Whether this document really is the review pack of that month, by the person who closed it: a month that names any other keeps nothing. */
export const isPackOf = (m: ClosedMonth, d: DocInfo) => d.id === m.pack && d.kind === "review_pack" && d.by.userId === m.by.userId && d.from === m.month + "-01" && d.to === lastDay(m.month);
/** The review packs that stay with the newest revisions, for two years. An older one may make room for a new document, and an Owner may take back any. */
export function keptPacks(held: readonly StoredMonth[], docs: readonly DocInfo[]): Set<string> {
  const seen = new Map<string, StoredMonth>(); for (const m of standing(held)) if (!seen.has(m.month)) seen.set(m.month, m);
  return new Set([...seen.values()].slice(0, 24).filter(m => docs.some(d => isPackOf(m, d))).map(m => m.pack));
}
