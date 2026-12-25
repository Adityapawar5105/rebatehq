// Sharing programme 6.3 (docs/evidence/SHARING_PROGRAMME_PROGRESS.md, "Design of PR 6.3"): the documents of the team, PDFs that RebateHQ made.
//
// A Sales Rep receives the data set 'documents', so their computer holds its key. A document that shows cost is therefore locked a second time, with
// a key made from the keys of every data set such a document draws on (NEEDS) of the same generation: opening one takes all of them, so what an Owner
// does not give a role does not reach it inside a report either. All of them stand in one closed field, present even when there is
// none, so that a computer without cost learns neither a title nor how many there are.
import { z } from "zod";
import { VaultError } from "../vault/protocol";
import { msg } from "../i18n/core";
import { b64, buf, sha256, unb64 } from "./bytes";

/** What shows cost is decided here, by the kind, and never by the person who shares. A kind nobody listed shows cost. */
const KINDS = { leak_report: true, review_pack: true, weekly_digest: true, quote: false } as const;
export type DocKind = keyof typeof KINDS;
/** The reports show cost, leak and margin results, and contract prices with their end dates. Supplier claims and rebate agreements are left out of them. */
export const NEEDS = ["cost", "results", "contracts"] as const;
export const opensAll = (packs: readonly string[]) => NEEDS.every(p => packs.includes(p));
export const showsCost = (kind: string): boolean => Object.hasOwn(KINDS, kind) ? KINDS[kind as DocKind] : true;
/** Every change sends the whole set, and every save of a vault carries it. */
export const DOC_LIMITS = { bytes: 2 * 1024 * 1024, total: 10 * 1024 * 1024, count: 60 } as const;

const day = z.iso.date().refine(d => d >= "1900-01-01" && d <= "2999-12-31").nullable(), text = (max: number) => z.string().max(max).regex(/^[^\u0000-\u001f\u007f]*$/);
const Doc = z.object({
  /** SHA-256 of the bytes: the same document shared twice is one document, and a closed month names its documents by it (PR 6.4). */
  id: z.string().regex(/^[0-9a-f]{64}$/), kind: z.string().regex(/^[a-z_]{1,40}$/), about: text(200), file: text(160).regex(/^[A-Za-z0-9._-]+\.pdf$/), from: day, to: day,
  by: z.object({ userId: z.uuid(), name: z.string().trim().min(1).max(320) }).strict(), at: z.iso.datetime(), bytes: z.number().int().min(1).max(DOC_LIMITS.bytes), sample: z.boolean(),
  /** Whom the sender had it from, when that was not the person in `by`: their word, shown beside the verified sender and never instead of it. */
  via: z.uuid().optional(),
  data: z.string().regex(/^[A-Za-z0-9+/]+={0,2}$/).max(Math.ceil(DOC_LIMITS.bytes / 3) * 4),
}).strict();
export type SharedDoc = z.infer<typeof Doc>;
export type DocInfo = Omit<SharedDoc, "data">;
/** `line` names this list from its first version on. Somebody who had to start a new list, because they could not read the old one, gives it another name:
 *  a colleague who comes back then knows that their documents were not taken back, and adds them again. `after` is the version it replaced: only who
 *  held that very version knows that nothing had been taken back since. */
const Line = z.object({ id: z.uuid(), after: z.string().regex(/^(0|[1-9][0-9]{0,18})$/) }).strict();
/** The documents that were taken back since this list began, so that nobody who was away adds one again. Kept in the closed field: a code of a report
 *  would tell a computer without cost that there had been one. */
export const MAX_GONE = 1000;
const Gone = z.array(z.string().regex(/^[0-9a-f]{64}$/)).max(MAX_GONE);
export type DocLine = z.infer<typeof Line> & { gone: string[] };
const Docs = z.array(Doc).max(DOC_LIMITS.count), Wire = z.object({ v: z.literal("1"), line: Line, open: Docs, locked: z.string().regex(/^[A-Za-z0-9+/]+={0,2}$/).max(32 * 1024 * 1024) }).strict();
const damaged = () => new VaultError("SHARE", msg("share.err.damaged"));

/** Documents as they may be sent, stored or shown: PDFs of the size and with the code they claim, each once, and within the limits together. */
export async function checkDocs(value: unknown): Promise<SharedDoc[]> {
  const r = Docs.safeParse(value); if (!r.success || new Set(r.data.map(d => d.id)).size !== r.data.length || r.data.reduce((n, d) => n + d.bytes, 0) > DOC_LIMITS.total) throw damaged();
  for (const d of r.data) { const v = unb64(d.data); if (v.length !== d.bytes || String.fromCharCode(...v.subarray(0, 5)) !== "%PDF-" || await sha256(v) !== d.id || (d.from !== null && d.to !== null && d.from > d.to)) throw damaged(); }
  return r.data;
}
async function costLock(keys: readonly string[], versionId: string) {
  if (keys.length !== NEEDS.length) throw damaged(); const parts = keys.map(unb64); if (parts.some(p => p.length !== 32)) throw damaged();
  const raw = new Uint8Array(32 * parts.length); parts.forEach((p, i) => { raw.set(p, 32 * i); p.fill(0); });
  try {
    const base = await crypto.subtle.importKey("raw", buf(raw), "HKDF", false, ["deriveKey"]), enc = new TextEncoder();
    return await crypto.subtle.deriveKey({ name: "HKDF", hash: "SHA-256", salt: buf(enc.encode(versionId)), info: buf(enc.encode("rehq.relay.costdocs.v1")) }, base, { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
  } finally { raw.fill(0); }
}
const aad = (versionId: string) => buf(new TextEncoder().encode(JSON.stringify(["rehq.relay.costdocs.v1", versionId])));
/** The size of the closed field is rounded up, so that it does not tell one short report from another. */
const PAD = 64 * 1024;
/** What travels: the open documents, and one closed field with those that show cost. */
export async function lockDocs(value: SharedDoc[], keys: readonly string[], versionId: string, line: DocLine) {
  const docs = await checkDocs(value), plain = new TextEncoder().encode(JSON.stringify({ gone: Gone.parse(line.gone), docs: docs.filter(d => showsCost(d.kind)) })), padded = new Uint8Array(Math.ceil((plain.length + 1) / PAD) * PAD).fill(0x20); padded.set(plain); plain.fill(0);
  const iv = crypto.getRandomValues(new Uint8Array(12)), ct = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv: buf(iv), additionalData: aad(versionId) }, await costLock(keys, versionId), buf(padded))); padded.fill(0);
  const all = new Uint8Array(12 + ct.length); all.set(iv); all.set(ct, 12); return { v: "1" as const, line: { id: line.id, after: line.after }, open: docs.filter(d => !showsCost(d.kind)), locked: b64(all) };
}
/** `keys`: those of NEEDS, in that order. Null: this computer lacks one of them. It gets the open documents, and the closed field is dropped here. */
export async function unlockDocs(value: unknown, keys: readonly string[] | null, versionId: string): Promise<{ docs: SharedDoc[]; line: DocLine }> {
  const r = Wire.safeParse(value); if (!r.success || r.data.open.some(d => showsCost(d.kind))) throw damaged(); if (keys === null) return { docs: await checkDocs(r.data.open), line: { ...r.data.line, gone: [] } };
  const all = unb64(r.data.locked); let closed: unknown;
  try { closed = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(await crypto.subtle.decrypt({ name: "AES-GCM", iv: buf(all.subarray(0, 12)), additionalData: aad(versionId) }, await costLock(keys, versionId), buf(all.subarray(12))))); } catch { throw damaged(); }
  const c = z.object({ gone: Gone, docs: z.array(z.unknown()) }).strict().safeParse(closed);
  if (!c.success || c.data.docs.some(d => !showsCost(String((d as { kind?: unknown })?.kind)))) throw damaged(); // something under the cost lock that does not belong there
  return { docs: await checkDocs([...r.data.open, ...c.data.docs]), line: { ...r.data.line, gone: c.data.gone } };
}
