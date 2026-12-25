// Sharing programme 6.4: the closed months in this vault (table closed_months, local vault v32), apart from the live results: "use mine", sales that
// were removed or an Owner who starts again must not take a closed month along. 'waiting': closed here and not yet with the team. 'team': in the team's
// newest list. 'again': closed for the team, but missing in a newer list; whoever sends adds it again. 'lost': closed here, but a colleague was first.
import { sqlText as Q } from "../spike/exact";
import type { Engine } from "./engine";
import { rows } from "../pricing/rules";
import { byMonth, joinMonths, type ClosedMonth } from "../sharing/months";

export type MonthState = "waiting" | "team" | "again" | "lost";
/** `sender`: whose signature stood behind the list in which it first came here. */
export type StoredMonth = ClosedMonth & { state: MonthState; sender: string };
export const list = async (e: Engine): Promise<StoredMonth[]> => (await rows(e, "SELECT payload,state,sender FROM closed_months")).map(r => ({ ...JSON.parse(String(r.payload)) as ClosedMonth, state: r.state as MonthState, sender: String(r.sender) })).sort(byMonth);
const bare = ({ state: _, sender: __, ...m }: StoredMonth): ClosedMonth => m;
export const insert = (m: ClosedMonth, state: MonthState, sender: string, at: string) => `INSERT INTO closed_months VALUES(${[m.code, m.month].map(Q).join(",")},${Number(m.revision)},${[state, sender, JSON.stringify(m), at].map(Q).join(",")});`;
const setState = (code: string, state: MonthState) => `UPDATE closed_months SET state=${Q(state)} WHERE code=${Q(code)};`;
/** What counts as closed: also here, when it still has to reach the team. */
export const standing = (held: readonly StoredMonth[]) => held.filter(m => m.state !== "lost");
/** The newest list of the team was read. Nothing that was closed is dropped because it is not in it. */
export function taken(held: readonly StoredMonth[], team: readonly ClosedMonth[], sender: string, at: string): string {
  const now = new Set(team.map(m => m.code)), here = new Set(held.map(m => m.code)), first = (m: StoredMonth) => team.some(x => x.month === m.month && Number(x.revision) >= Number(m.revision));
  return team.map(m => here.has(m.code) ? setState(m.code, "team") : insert(m, "team", sender, at)).join("")
    + held.filter(m => !now.has(m.code)).map(m => m.state === "team" ? setState(m.code, "again") : m.state === "waiting" && first(m) ? setState(m.code, "lost") : "").join("");
}
/** The list this person owes the team, or null when the team's newest one has everything. */
export function owed(held: readonly StoredMonth[]): ClosedMonth[] | null {
  const next = joinMonths(standing(held)), team = new Set(held.filter(m => m.state === "team").map(m => m.code)); return next.every(m => team.has(m.code)) ? null : next.map(bare);
}
export const all = (held: readonly StoredMonth[]) => joinMonths(standing(held)).map(bare);
export const sent = (months: readonly ClosedMonth[]) => months.map(m => setState(m.code, "team")).join("");
export const NO_SENDER = "DELETE FROM closed_months WHERE state IN ('waiting','lost');", CLEAR = "DELETE FROM closed_months;";
/** The newest revision of a month, or none. */
export const current = (held: readonly StoredMonth[], month: string) => standing(held).find(m => m.month === month);
/** The review packs that must stay: those of the newest revisions, for two years. An older one may make room for a new document. */
export function keptPacks(held: readonly StoredMonth[]): Set<string> { const seen = new Map<string, string>(); for (const m of standing(held)) if (!seen.has(m.month)) seen.set(m.month, m.pack); return new Set([...seen.values()].slice(0, 24)); }
