// Sharing programme 6.1: the leak and margin results a vault keeps for the team, beside its own data and never mixed with it (local vault v30).
// 'team' is the newest copy on the server, sent from here or received. 'own' is the last finished result of this person's own sales, kept so that
// sending never waits for a scan. Which of the two the team gets is decided here, in one place and without the network.
import { sqlText as Q } from "../spike/exact";
import type { Engine } from "./engine";
import { businessToday } from "./today";
import { checkResults, resultsText, sameResults, type SharedResults } from "../sharing/results";

/** `sender`: whose signature stands behind what the copy says. For a copy passed on after access was renewed that is the author only when this vault
 *  already held the same copy from them; otherwise it is the person who passed it on, and the page says so. The name inside a copy proves nothing. */
export type TeamCopy = { results: SharedResults; at: string; version: string; epoch: string; sender: string };
export const vouchedBy = (got: { results: SharedResults; sender: string }, held: TeamCopy | null) => held && resultsText(got.results) === resultsText(held.results) ? held.sender : got.sender;
export type OwnCopy = { results: SharedResults; at: string; fingerprint: string; /** The version of the team's copy this person chose to replace. */ over: string | null };
const row = async (e: Engine, kind: "team" | "own") => (await e.conn.query(`SELECT * FROM shared_copies WHERE pack='results' AND kind=${Q(kind)}`)).toArray()[0] as Record<string, unknown> | undefined;
/** A stored copy that this version can no longer read counts as none: the next one from the team or from the own sales takes its place. */
const read = (r: Record<string, unknown>): SharedResults | null => { try { return checkResults(JSON.parse(String(r.payload))); } catch { return null; } };
export async function teamCopy(e: Engine): Promise<TeamCopy | null> {
  const r = await row(e, "team"), results = r && read(r); return results ? { results, at: String(r.stored_at), version: String(r.version), epoch: String(r.epoch), sender: String(r.sender) } : null;
}
export async function ownCopy(e: Engine): Promise<OwnCopy | null> {
  const r = await row(e, "own"), results = r && read(r); return results ? { results, at: String(r.stored_at), fingerprint: String(r.fingerprint), over: r.chosen_over === null ? null : String(r.chosen_over) } : null;
}
const put = (kind: string, results: SharedResults, at: string, rest: (string | null)[]) => `DELETE FROM shared_copies WHERE pack='results' AND kind=${Q(kind)};INSERT INTO shared_copies VALUES(${["results", kind, JSON.stringify(results), at, ...rest].map(v => v === null ? "NULL" : Q(v)).join(",")});`;
export const saveTeam = (c: TeamCopy) => put("team", c.results, c.at, [c.version, c.epoch, c.sender, null, null]);
export const saveOwn = (c: OwnCopy) => put("own", c.results, c.at, [null, null, null, c.fingerprint, c.over]);
export const chooseOwn = (version: string) => `UPDATE shared_copies SET chosen_over=${Q(version)} WHERE pack='results' AND kind='own'`;
export const CLEAR_RESULTS = "DELETE FROM shared_copies WHERE pack='results';", CLEAR_OWN = "DELETE FROM shared_copies WHERE pack='results' AND kind='own';";
export const hasResults = async (e: Engine) => Number((await e.conn.query("SELECT count(*) AS n FROM shared_copies WHERE pack='results'")).toArray()[0].n) > 0;
export const hasSales = async (e: Engine) => (await e.conn.query("SELECT 1 FROM sales_lines WHERE line_kind='sale' LIMIT 1")).toArray().length > 0;

/**
 * Everything the results are worked out from, as one short text: when it is the same, so are they, and nothing is scanned again. A line changes
 * only with its file or with the summary table, which is rebuilt after every import, clean-up, cost and rebate change. The day is part of it,
 * because the 90 days move with it.
 */
export async function fingerprint(e: Engine, plan: string, currency: string): Promise<string> {
  const sum = (table: string, columns = "t", where = "TRUE") => `(SELECT concat(count(*),':',coalesce(sum(hash(${columns}))::VARCHAR,'')) FROM ${table} t WHERE ${where})`;
  const r = (await e.conn.query(`SELECT concat_ws('|',${[
    sum("source_files", "id,name,imported_at", "role='sales_history'"), sum("import_batches"), sum("agg_cpm"),
    sum("products", "product_id,category"), sum("customers", "customer_id,tier"), sum("vendor_costs", "product_id,cost,effective_date"), sum("price_guardrails", "tier,category,floor"), sum("sales_service_flags"),
  ].join(",")}) AS f`)).toArray()[0];
  return [plan, currency, businessToday(), String(r.f)].join("|");
}

/** The person's own copy: worked out by them on this computer, or on one of theirs that is no longer in the team. */
export const isMine = (c: TeamCopy, me: { userId: string; deviceId: string }, devices: readonly string[]) => c.sender === me.userId && c.results.by.userId === me.userId && (c.results.by.deviceId === me.deviceId || !devices.includes(c.results.by.deviceId));
export type Choice = { send: SharedResults; why: "first" | "changed" | "chosen" | "access" } | null;
/**
 * What a person who sends owes the team now.
 * - Nobody has sent results yet, or the team's are this person's: their newest own result, when it says something else.
 * - The team's are someone else's: nothing, until this person chooses theirs over exactly that version.
 * - Access was renewed: the computer that did it sends the team's copy again as it is, with the first person's name, so that newcomers can read
 *   it. A sender without sales of their own therefore never replaces results with nothing.
 * - The team's carry this person's name and this computer, but someone else's signature: they are never signed again from here, which would make a
 *   false copy genuine. This person's real results take their place, or nothing goes out.
 */
export function owed(x: { team: TeamCopy | null; own: OwnCopy | null; me: { userId: string; deviceId: string }; devices: readonly string[]; epoch: string; signer: boolean; again: boolean }): Choice {
  const { team, own } = x, renew = !!team && (x.again || (x.signer && team.epoch !== x.epoch));
  if (team && team.results.by.userId === x.me.userId && team.sender !== x.me.userId) {
    const here = team.results.by.deviceId === x.me.deviceId || !x.devices.includes(team.results.by.deviceId);
    return own && (here || own.over === team.version) && (renew || !sameResults(own.results, team.results)) ? { send: own.results, why: here ? "changed" : "chosen" } : null;
  }
  if (own && !team) return { send: own.results, why: "first" };
  if (own && team && !sameResults(own.results, team.results)) {
    if (isMine(team, x.me, x.devices)) return { send: own.results, why: "changed" };
    if (own.over === team.version) return { send: own.results, why: "chosen" };
  }
  return team && renew ? { send: team.results, why: "access" } : null;
}
