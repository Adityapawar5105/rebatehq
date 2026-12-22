// Sharing programme PR 1.5 (22 Dec 2026): what a computer may do while it waits for an Owner's approval. It sets up its own empty vault
// and registers its key; every other write stays refused, and only a signed, current "waiting" answer opens even that.
import test from "node:test";
import assert from "node:assert/strict";
import { VaultLicence } from "../lib/vault/licence";
import { ACTIONS } from "../lib/roles/access";
import { asRelay } from "./helpers/relay-fixtures";
import { relayDeviceState, relayPost } from "../lib/relay/store";
import { RelaySession } from "../lib/relay/session";
import { ask, signal, stored, workspace } from "./helpers/approve-workspace";

const now = () => Math.floor(Date.now() / 1000);
function licence(change: Record<string, unknown> = {}, offline = false) {
  const l = new VaultLicence("unused"); l.offline = offline;
  l.claims = { v: 1, sub: "u", workspace: "t", device: "d", tier: "professional", state: "readonly", issued: now(), expires: now() + 900, offlineUntil: now() + 900, reason: "devicePending", ...change } as never; return l;
}

test("only a signed, current answer that this computer is waiting lets it set up a vault", async () => {
  const l = licence(); assert.equal(l.awaiting, true); assert.equal(l.writable, false); assert.equal(l.view().awaiting, true);
  const allowed = Object.entries(ACTIONS).filter(([, a]) => a.mode === "write").map(([name]) => name).filter(name => { try { l.guard(name as never); return true; } catch { return false; } });
  assert.deepEqual(allowed.sort(), ["create", "deviceWait"], "no other write opens");
  assert.throws(() => l.assert(), "outside those two commands a write is still refused");
  await l.whileWaiting(async () => l.assert()); assert.throws(() => l.assert(), "and refused again right after");
  await assert.rejects(l.whileWaiting(async () => { throw new Error("stopped"); })); assert.throws(() => l.assert(), "also when the work failed");
  for (const [why, other] of [["revoked", licence({ reason: "deviceRevoked" })], ["no seat", licence({ reason: "noSeat" })], ["too many waiting", licence({ reason: "tooManyPending" })], ["expired", licence({ issued: now() - 9000, expires: now() - 3600, offlineUntil: now() - 3600 })], ["offline copy", licence({}, true)], ["no licence", new VaultLicence("unused")]] as const) {
    assert.equal(other.awaiting, false, why); assert.throws(() => other.guard("create" as never), why); await assert.rejects(other.whileWaiting(async () => other.assert()), why);
  }
  const active = licence({ state: "active", reason: "" }); assert.equal(active.awaiting, false); active.guard("create" as never);
});

test("a waiting computer registers its key and name once, says who approves, and is ready the moment the Owner approves", async () => {
  const w = await workspace();
  try {
    await w.db.query("UPDATE public.membership SET display_name='Adi Owner' WHERE user_id=$1", [w.boss.userId]);
    const owner = await w.open(w.boss), rep = await w.open(w.rep), names: string[] = []; await w.start(owner); let posts = 0;
    rep.s.licence.whileWaiting = (work: () => Promise<unknown>) => work(); rep.c.query(`INSERT INTO role_assignments VALUES('${w.rep.userId}','Maria Rep','owner','x','2026-01-01')`);
    const call = <T>(work: () => Promise<T>) => asRelay(w.db, w.rep, work);
    rep.s.relaySession = async (sig: AbortSignal) => new RelaySession(w.rep, stored(rep.c), { directory: async () => { throw new Error("a waiting computer is refused the directory"); }, page: async () => { throw new Error("unused"); }, post: async v => { posts++; await call(() => relayPost(w.db, w.rep, v)); }, deviceState: () => call(() => relayDeviceState(w.db, w.rep)), setName: async n => { names.push(n); } }, rep.s.relaySaver(), sig);
    const first = await rep.s.deviceWait(signal()); assert.deepEqual([first.device, first.registered, first.included, first.owner, names], ["pending", true, false, "Adi Owner", ["Maria Rep"]]); assert.ok(first.code);
    await rep.s.deviceWait(signal()); assert.equal(posts, 1, "asking again sends nothing");
    const row = (await owner.s.deviceList(signal())).waiting[0]; assert.equal(row.code, first.code, "both screens show the same code"); assert.equal(row.known, false);
    await owner.s.deviceApprove(ask(w, row), signal()); const after = await rep.s.deviceWait(signal()); assert.deepEqual([after.device, after.included], ["active", true]);
  } finally { await w.close(); }
});
