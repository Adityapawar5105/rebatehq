// Sharing programme 6.1: one whole copy of the results through real relay sessions, on the migrated schema and with the Storage rule Supabase
// applies: signed, encrypted, read by the roles that see cost and by nobody else.
import test from "node:test";
import assert from "node:assert/strict";
import { testDatabase } from "./helpers/database";
import { relayFixture, asRelay } from "./helpers/relay-fixtures";
import { smallResults } from "./helpers/shared-results";
import { relayPost, relayPage, relayPackPage, relayDirectory } from "../lib/relay/store";
import { RelaySession, emptyRelay } from "../lib/relay/session";
import type { Grid } from "../lib/relay/protocol";
import { RECOMMENDED } from "../lib/sharing/catalog";
import { ROLE_IDS } from "../lib/vault/schema";

async function team() {
  const db = await testDatabase(), { actors } = await relayFixture(db), [owner, second, rep] = actors, saved = new Map<string, any>(), objects = new Map<string, Uint8Array>();
  const allowed = async (user: string, path: string, write: boolean) => { await db.exec("BEGIN"); try {
    await db.query("SELECT set_config('request.jwt.claim.sub',$1,true)", [user]); await db.exec("SET LOCAL ROLE authenticated");
    return (await db.query("SELECT rebatehq_storage.relay_storage_allowed($1,$2) AS ok", [path, write])).rows[0].ok as boolean; } finally { await db.exec("ROLLBACK"); } };
  const client = (p: typeof owner) => new RelaySession(p.actor, structuredClone(saved.get(p.actor.deviceId) ?? emptyRelay()), {
    directory: () => asRelay(db, p.actor, () => relayDirectory(db, p.actor)), page: (after, epoch) => asRelay(db, p.actor, () => relayPage(db, p.actor, after, epoch)), packPage: (pack, after) => asRelay(db, p.actor, () => relayPackPage(db, p.actor, pack, after)),
    async post(value) { await asRelay(db, p.actor, () => relayPost(db, p.actor, value)); },
    chunks: { async put(path, bytes) { if (!await allowed(p.actor.userId, path, true)) throw new Error("403"); objects.set(path, new Uint8Array(bytes)); }, async get(path) { if (!await allowed(p.actor.userId, path, false)) throw new Error("403"); return objects.get(path)!; } },
  }, async v => { saved.set(p.actor.deviceId, structuredClone(v)); }, new AbortController().signal);
  for (const p of actors) await client(p).register();
  const role = (u: string): Grid["people"][number]["role"] => u === owner.actor.userId ? "owner" : u === second.actor.userId ? "accountant" : "sales_rep";
  const root = await client(owner).rotate((await client(owner).view()).devices.map(d => ({ deviceId: d.deviceId, fingerprint: d.fingerprint })), (users, prev) => prev ?? { v: "1", namedOwner: null, people: users.map(u => ({ userId: u, role: role(u), extras: [] })), ticks: ROLE_IDS.map(r => [r, [...RECOMMENDED[r]]]) as Grid["ticks"] });
  await client(second).join(root.fingerprint); await client(rep).join(root.fingerprint);
  return { db, owner, accountant: second, rep, client, objects, saved, allowed };
}

test("6.1: the Accountant receives the importer's results to the cent; the Sales Rep has no key and may not even fetch them", async () => {
  const w = await team(); try {
    const sent = smallResults(123456), r = await w.client(w.owner).wholePublish("results", sent); assert.deepEqual([r.version, r.kind, r.rows], ["1", "snapshot", "2"]);
    const s = w.client(w.accountant); await s.sync(); const got = await s.wholeReceive("results"); assert.deepEqual(got!.data, sent); assert.equal(got!.sender, w.owner.actor.userId);
    await s.packMarkApplied("results", got!.version, got!.head); assert.equal(await w.client(w.accountant).wholeReceive("results"), null, "a copy that was taken in is not new again");
    const rep = w.client(w.rep); await rep.sync(); assert.ok(!rep.heldPacks().includes("results")); assert.equal(await rep.wholeReceive("results").catch(() => null), null);
    for (const path of w.objects.keys()) { assert.equal(await w.allowed(w.rep.actor.userId, path, false), false, "a Sales Rep may fetch the encrypted results"); assert.equal(await w.allowed(w.accountant.actor.userId, path, false), true); }
    assert.equal(w.objects.size, 1); for (const b of w.objects.values()) assert.ok(!Buffer.from(b).includes("SECRET-RESULT-MARK"));
    for (const t of ["relay_pack_version", "relay_pack_wrap", "relay_event"]) assert.ok(!JSON.stringify((await w.db.query(`SELECT * FROM public.${t}`)).rows).includes("SECRET-RESULT-MARK"), t);
  } finally { await w.db.close(); }
});
test("6.1: a newer copy replaces the older one whole, and a computer that was away gets only the newest", async () => {
  const w = await team(); try {
    for (const c of [100, 200, 300]) await w.client(w.owner).wholePublish("results", smallResults(c));
    const s = w.client(w.accountant); await s.sync(); const got = await s.wholeReceive("results"); assert.deepEqual([got!.version, got!.data.all.totalCents, got!.data.all.findings.length], ["3", "300", 1]);
  } finally { await w.db.close(); }
});
test("6.1: someone who only receives cannot send results, and a sender who has not taken in the newest copy is told", async () => {
  const w = await team(); try {
    await w.client(w.owner).wholePublish("results", smallResults(100));
    await assert.rejects(w.client(w.accountant).wholePublish("results", smallResults(1)), { code: "ACCESS" });
    const state = w.saved.get(w.owner.actor.deviceId); state.packApplied.results = "0"; delete state.packHeads.results;
    await assert.rejects(w.client(w.owner).wholePublish("results", smallResults(2)), { code: "CONFLICT" });
  } finally { await w.db.close(); }
});
test("6.1: a stored copy that was changed is refused whole", async () => {
  const w = await team(); try {
    await w.client(w.owner).wholePublish("results", smallResults(100));
    for (const b of w.objects.values()) b[b.length - 1] ^= 1;
    const s = w.client(w.accountant); await s.sync(); await assert.rejects(s.wholeReceive("results"));
  } finally { await w.db.close(); }
});
