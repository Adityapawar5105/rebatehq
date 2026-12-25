// Real vaults of three people that share documents (sharing programme 6.3), for the two test files.
import { rows as q } from "./duckdb-node";
import { stored, workspace, due } from "./send-workspace";
import { smallDoc } from "./shared-documents";
import { insert } from "../../lib/vault/team-documents";
import type { Grid } from "../../lib/relay/protocol";

export type W = Awaited<ReturnType<typeof workspace>>; export type P = W["people"][number];
/** As docShare leaves it: made here, and waiting to be sent. */
export const share = async (p: P, kind: string, text: string) => { const d = await smallDoc(kind, text, { userId: p.actor.userId, name: "x" }); p.c.query(insert(d, "waiting")); await p.s.sharedChanged(false); due(p.s); return d.id; };
export const list = async (p: P) => { p.s.rebateTier = () => undefined; return p.s.docList(); };
export const kinds = async (p: P) => (await list(p)).rows.map((r: { kind: string }) => r.kind).sort();
export const versions = async (w: W) => (await w.versions("documents")).map(v => v.v);
export const held = (p: P) => q(p.c, "SELECT id,state FROM shared_documents ORDER BY id").map(r => [String(r.id), String(r.state)]);
/** The Owner gives a person another role, as a role change does. */
export async function role(w: W, who: P, to: Grid["people"][number]["role"], send = true) {
  const owner = w.people[0], x = owner.session(), v = await x.view(); await x.rotate(v.devices.map((d: { deviceId: string; fingerprint: string }) => ({ deviceId: d.deviceId, fingerprint: d.fingerprint })), (_: string[], g: Grid | null) => ({ ...g!, people: g!.people.map(p => p.userId === who.actor.userId ? { ...p, role: to } : p) }));
  if (send) { await owner.s.publishAll(x, true); await owner.tick(); }
}
/** The Owner changes what a role receives. */
export async function ticks(w: W, of: string, without: string) {
  const owner = w.people[0], x = owner.session(), v = await x.view(); await x.rotate(v.devices.map((d: { deviceId: string; fingerprint: string }) => ({ deviceId: d.deviceId, fingerprint: d.fingerprint })), (_: string[], g: Grid | null) => ({ ...g!, ticks: g!.ticks.map(([r, p]) => [r, r === of ? p.filter(k => k !== without) : p]) as Grid["ticks"] }));
  await owner.s.publishAll(x, true); await owner.tick();
}

/** The Owner loses their computer and starts with an empty vault on a new one, which is let in and makes the newest keys. */
export async function newComputer(w: W) {
  const [owner, second] = w.people, empty = await w.backup(owner); for (const t of ["relay_state", "shared_books", "shared_pack_rows", "shared_published", "shared_copies", "shared_documents", "closed_months"]) empty.query(`DELETE FROM ${t}`);
  const back = await w.restore(0, empty); await back.session().register(); const turn = async (p: { session: P["session"] }) => { const x = p.session(), v = await x.view(); await x.rotate(v.devices.map((d: { deviceId: string; fingerprint: string }) => ({ deviceId: d.deviceId, fingerprint: d.fingerprint })), (_: string[], g: Grid | null) => g!); return v; };
  await turn(second); const pin = stored(second.c).epochs[0].epoch, mine = back.session(); await mine.join((await mine.view()).devices.find((d: { deviceId: string }) => d.deviceId === pin.signerDevice)!.fingerprint); await turn(back); return back;
}
