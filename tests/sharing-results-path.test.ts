// Sharing programme 6.1: one whole copy of the results through real relay sessions, on the migrated schema and with the Storage rule Supabase
// applies: signed, encrypted, read by the roles that see cost and by nobody else.
import test from "node:test";
import assert from "node:assert/strict";
import { smallResults } from "./helpers/shared-results";
import { team } from "./helpers/whole-copy-team";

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
