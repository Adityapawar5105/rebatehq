// Sharing programme 6.1 and 6.2: the whole copies a vault keeps for the team, beside its own data and never mixed with it (local vault v30, table
// shared_copies). 'team' is the newest copy on the server, sent from here or received. 'own' is the last finished one of this person's own data,
// kept so that sending never waits for it to be worked out. Which of the two the team gets is decided here, in one place and without the network.
import { sqlText as Q } from "../spike/exact";
import type { Engine } from "./engine";
import type { WholeId } from "../sharing/catalog";
import { checkWhole, sameWhole, wholeText, type WholeData } from "../sharing/whole";

/** `sender`: whose signature stands behind what the copy says. For a copy passed on after access was renewed that is the author only when this vault
 *  already held the same copy from them; otherwise it is the person who passed it on, and the page says so. The name inside a copy proves nothing. */
export type TeamCopy<K extends WholeId = WholeId> = { data: WholeData[K]; at: string; version: string; epoch: string; sender: string };
export const vouchedBy = <K extends WholeId>(pack: K, got: { data: WholeData[K]; sender: string }, held: TeamCopy<K> | null) => held && wholeText(pack, got.data) === wholeText(pack, held.data) ? held.sender : got.sender;
export type OwnCopy<K extends WholeId = WholeId> = { data: WholeData[K]; at: string; fingerprint: string; /** The version of the team's copy this person chose to replace. */ over: string | null };
const where = (pack: WholeId, kind?: "team" | "own") => `WHERE pack=${Q(pack)}${kind ? ` AND kind=${Q(kind)}` : ""}`;
const row = async (e: Engine, pack: WholeId, kind: "team" | "own") => (await e.conn.query(`SELECT * FROM shared_copies ${where(pack, kind)}`)).toArray()[0] as Record<string, unknown> | undefined;
/** A stored copy that this version can no longer read counts as none: the next one from the team or from this person's own data takes its place. */
const read = <K extends WholeId>(pack: K, r: Record<string, unknown>): WholeData[K] | null => { try { return checkWhole(pack, JSON.parse(String(r.payload))); } catch { return null; } };
export async function teamCopy<K extends WholeId>(e: Engine, pack: K): Promise<TeamCopy<K> | null> {
  const r = await row(e, pack, "team"), data = r && read(pack, r); return data ? { data, at: String(r.stored_at), version: String(r.version), epoch: String(r.epoch), sender: String(r.sender) } : null;
}
export async function ownCopy<K extends WholeId>(e: Engine, pack: K): Promise<OwnCopy<K> | null> {
  const r = await row(e, pack, "own"), data = r && read(pack, r); return data ? { data, at: String(r.stored_at), fingerprint: String(r.fingerprint), over: r.chosen_over === null ? null : String(r.chosen_over) } : null;
}
const put = (pack: WholeId, kind: "team" | "own", data: unknown, at: string, rest: (string | null)[]) => `DELETE FROM shared_copies ${where(pack, kind)};INSERT INTO shared_copies VALUES(${[pack, kind, JSON.stringify(data), at, ...rest].map(v => v === null ? "NULL" : Q(v)).join(",")});`;
export const saveTeam = <K extends WholeId>(pack: K, c: TeamCopy<K>) => put(pack, "team", c.data, c.at, [c.version, c.epoch, c.sender, null, null]);
export const saveOwn = <K extends WholeId>(pack: K, c: OwnCopy<K>) => put(pack, "own", c.data, c.at, [null, null, null, c.fingerprint, c.over]);
export const chooseOwn = (pack: WholeId, version: string) => `UPDATE shared_copies SET chosen_over=${Q(version)} ${where(pack, "own")}`;
export const clearCopies = (pack: WholeId) => `DELETE FROM shared_copies ${where(pack)};`;
export const clearOwn = (pack: WholeId) => `DELETE FROM shared_copies ${where(pack, "own")};`;
export const hasCopies = async (e: Engine, pack: WholeId) => Number((await e.conn.query(`SELECT count(*) AS n FROM shared_copies ${where(pack)}`)).toArray()[0].n) > 0;

/** The person's own copy: worked out by them on this computer, or on one of theirs that is no longer in the team. */
export const isMine = (c: { data: { by: { userId: string; deviceId: string } }; sender: string }, me: { userId: string; deviceId: string }, devices: readonly string[]) => c.sender === me.userId && c.data.by.userId === me.userId && (c.data.by.deviceId === me.deviceId || !devices.includes(c.data.by.deviceId));
export type Choice<K extends WholeId> = { send: WholeData[K]; why: "first" | "changed" | "chosen" | "access" } | null;
/**
 * What a person who sends owes the team now, for one data set (written for the results, and the same for the supplier claims).
 * - Nobody has sent results yet, or the team's are this person's: their newest own result, when it says something else.
 * - The team's are someone else's: nothing, until this person chooses theirs over exactly that version.
 * - Access was renewed: the computer that did it sends the team's copy again as it is, with the first person's name, so that newcomers can read
 *   it. A sender without sales of their own therefore never replaces results with nothing.
 * - The team's carry this person's name and this computer, but someone else's signature: they are never signed again from here, which would make a
 *   false copy genuine. This person's real results take their place, or nothing goes out.
 */
export function owed<K extends WholeId>(pack: K, x: { team: TeamCopy<K> | null; own: OwnCopy<K> | null; me: { userId: string; deviceId: string }; devices: readonly string[]; epoch: string; signer: boolean; again: boolean }): Choice<K> {
  const { team, own } = x, renew = !!team && (x.again || (x.signer && team.epoch !== x.epoch));
  if (team && team.data.by.userId === x.me.userId && team.sender !== x.me.userId) {
    const here = team.data.by.deviceId === x.me.deviceId || !x.devices.includes(team.data.by.deviceId);
    return own && (here || own.over === team.version) && (renew || !sameWhole(pack, own.data, team.data)) ? { send: own.data, why: here ? "changed" : "chosen" } : null;
  }
  if (own && !team) return { send: own.data, why: "first" };
  if (own && team && !sameWhole(pack, own.data, team.data)) {
    if (isMine(team, x.me, x.devices)) return { send: own.data, why: "changed" };
    if (own.over === team.version) return { send: own.data, why: "chosen" };
  }
  return team && renew ? { send: team.data, why: "access" } : null;
}
