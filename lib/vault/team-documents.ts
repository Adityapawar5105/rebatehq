// Sharing programme 6.3: the documents of the team in this vault (table shared_documents, local vault v31). Several people add to them, so nobody's
// copy replaces another's: what a person did here waits as 'waiting' (to be shared) or 'leaving' (to be taken back) and is applied to the team's
// newest list when it is sent. A list made from "my documents" would let a person's second computer delete what the first one shared.
import { sqlText as Q } from "../spike/exact";
import type { Engine } from "./engine";
import { rows } from "../pricing/rules";
import { DOC_LIMITS, showsCost, type DocInfo, type DocLine, type SharedDoc } from "../sharing/documents";

export type DocState = "team" | "waiting" | "leaving";
/** `from_sender`: who signed the copy in which it first came here, when that is not the person it names as its maker. It is verified, and stays here. */
export type StoredDoc = DocInfo & { state: DocState; from_sender?: string };
const info = ({ data: _, ...rest }: SharedDoc): DocInfo => rest;
const read = (r: Record<string, unknown>): StoredDoc => ({ ...JSON.parse(String(r.info)) as DocInfo & { from_sender?: string }, state: r.state as DocState });
/** Without the bytes, newest first. */
export const list = async (e: Engine) => (await rows(e, "SELECT info,state FROM shared_documents")).map(read).sort((a, b) => a.at < b.at ? 1 : a.at > b.at ? -1 : a.id < b.id ? -1 : 1);
/** As they are sent on. What a document claims about whom it came from is not repeated, only what was checked here. */
export async function full(e: Engine, ids?: readonly string[]): Promise<SharedDoc[]> {
  return (await rows(e, `SELECT info,state,to_base64(data) AS data FROM shared_documents${ids ? ` WHERE id IN (${ids.map(Q).join(",") || "NULL"})` : ""} ORDER BY id`)).map(r => { const { state: _, from_sender, via: __, ...d } = read(r); return { ...d, ...(from_sender ? { via: from_sender } : {}), data: String(r.data) }; });
}
export const insert = (d: SharedDoc, state: DocState, from_sender?: string) => `INSERT INTO shared_documents VALUES(${Q(d.id)},${Q(d.kind)},${Q(state)},${Q(JSON.stringify({ ...info(d), ...(from_sender ? { from_sender } : {}) }))},from_base64(${Q(d.data)}));`;
export const setState = (id: string, state: DocState) => `UPDATE shared_documents SET state=${Q(state)} WHERE id=${Q(id)};`;
export const remove = (ids: readonly string[]) => ids.length ? `DELETE FROM shared_documents WHERE id IN (${ids.map(Q).join(",")});` : "";
/** Which version of the team's list this vault holds, and whether it could open all of it: a list with a part missing is never sent on. The bytes are not in it, because it is read at every look. */
export async function head(e: Engine): Promise<{ version: string; epoch: string; whole: boolean; line: DocLine } | null> { const r = (await rows(e, "SELECT payload,version,epoch,fingerprint FROM shared_copies WHERE pack='documents' AND kind='team'"))[0]; return r ? { version: String(r.version), epoch: String(r.epoch), whole: r.fingerprint === "whole", line: JSON.parse(String(r.payload)).line as DocLine } : null; }
export const saveHead = (h: { version: string; epoch: string; sender: string; whole: boolean; line: DocLine }, at: string) => `DELETE FROM shared_copies WHERE pack='documents';INSERT INTO shared_copies VALUES('documents','team',${Q(JSON.stringify({ line: h.line }))},${Q(at)},${Q(h.version)},${Q(h.epoch)},${Q(h.sender)},${h.whole ? "'whole'" : "NULL"},NULL);`;
export const PARTIAL = "UPDATE shared_copies SET fingerprint=NULL WHERE pack='documents';";
export const CLEAR = "DELETE FROM shared_documents;DELETE FROM shared_copies WHERE pack='documents';";

/** The team's newest list was read: this vault holds exactly it, and keeps what still waits here. `again`: a colleague had to begin a new list
 *  without the old one, so what is missing there was not taken back, and this person, who sends, adds it again. All of it when they held the very list
 *  that was replaced; otherwise something may have been taken back meanwhile, and they add only what they made themselves. What they had taken back and not sent yet is still
 *  sent, so that the new list remembers it too. */
export function taken(held: readonly StoredDoc[], team: readonly SharedDoc[], sender: string, again: { all: boolean; me: string; gone: readonly string[] } | null = null): string {
  const now = new Set(team.map(d => d.id)), here = new Map(held.map(d => [d.id, d.state]));
  const gone = held.filter(d => !now.has(d.id) && d.state !== "waiting"), back = again ? gone.filter(d => d.state === "team" && !again.gone.includes(d.id) && (again.all || d.by.userId === again.me)) : [];
  return remove(gone.filter(d => !back.includes(d) && !(again && d.state === "leaving")).map(d => d.id)) + back.map(d => setState(d.id, "waiting")).join("") + team.map(d => { const s = here.get(d.id); return s === undefined ? insert(d, "team", sender === d.by.userId ? undefined : sender) : s === "waiting" ? setState(d.id, "team") : ""; }).join("");
}
/** A person who no longer sends: what waited here goes nowhere, and what was to be taken back stays. */
export const NO_SENDER = "DELETE FROM shared_documents WHERE state='waiting';UPDATE shared_documents SET state='team' WHERE state='leaving';";
/** What a list and its size are after what waits here is applied. */
export const size = (docs: readonly { bytes: number }[]) => ({ count: docs.length, bytes: docs.reduce((n, d) => n + d.bytes, 0) });
export const fits = (docs: readonly { bytes: number }[]) => { const s = size(docs); return s.count <= DOC_LIMITS.count && s.bytes <= DOC_LIMITS.total; };
export const visible = (docs: readonly StoredDoc[], cost: boolean) => docs.filter(d => cost || !showsCost(d.kind));
