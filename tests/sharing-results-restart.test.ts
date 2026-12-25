// Sharing programme 6.4, faults found while building it: an Owner on a new, empty computer could never send results again (every try was refused as a
// conflict), and an edit found after an unlock was left unsaved, which refused everything the team sent until something else was saved.
import test from "node:test";
import assert from "node:assert/strict";
import { rows as q } from "./helpers/duckdb-node";
import { due, workspace } from "./helpers/send-workspace";
import { newComputer, type P } from "./helpers/document-team";
import { smallResults } from "./helpers/shared-results";
import { smallMonth } from "./helpers/closed-months";
import { sealMonth } from "../lib/sharing/months";
import { insert } from "../lib/vault/team-months";
import { saveOwn } from "../lib/vault/team-whole";

const own = (p: P, cents: number) => p.c.query(saveOwn("results", { data: smallResults(cents, { userId: p.actor.userId, deviceId: p.actor.deviceId, name: "x" }), at: "t", fingerprint: String(cents), over: null }));
const total = (p: P) => q(p.c, "SELECT payload FROM shared_copies WHERE pack='results' AND kind='team'").map(r => JSON.parse(String(r.payload)).all.totalCents)[0];
const months = (p: P) => q(p.c, "SELECT code,state FROM closed_months").map(r => [String(r.code), String(r.state)]);
const quiet = (p: P) => { p.s.workOutResults = async () => undefined; return p; }, turns = async (people: P[], n = 3) => { for (let i = 0; i < n; i++) for (const p of people) { due(p.s); await p.tick(); } };

for (const lost of ["still listed", "removed"]) test(`an Owner on a new, empty computer gets the team's results and closed months from a colleague, and can send again (lost computer ${lost})`, async () => {
  const w = await workspace(["owner", "pricing_owner", "sales_rep"]); try {
    const [owner, second] = w.people; for (const p of w.people) quiet(p); own(owner, 500); const m = await sealMonth({ ...smallMonth(), by: { userId: owner.actor.userId, deviceId: owner.actor.deviceId, name: "x" } }); owner.c.query(insert(m, "waiting", owner.actor.userId, "t"));
    await turns(w.people); assert.deepEqual([total(second), months(second)], ["500", [[m.code, "team"]]]); const back = quiet(await newComputer(w) as unknown as P); back.c.query("DELETE FROM shared_copies"); own(back, 900);
    const versions = (await w.versions("results")).length; due(back.s); await back.tick(); assert.equal((await w.versions("results")).length, versions, "it asks first, and replaces nothing");
    // The lost computer sent the last copy, so it is the one that is asked. A colleague who has the same copy answers after two minutes, or at once when it has left the team.
    await turns([second, back], 1); assert.equal((await w.versions("results")).length, versions); const real = Date.now, left = lost === "removed"; if (left) { await w.db.query("UPDATE public.licence_device SET status='revoked' WHERE id=$1::uuid", [owner.actor.deviceId]); const x = back.session(), v = await x.view(); await x.rotate(v.devices.map((d: { deviceId: string; fingerprint: string }) => ({ deviceId: d.deviceId, fingerprint: d.fingerprint })), (_: unknown, g: unknown) => g as never); } else Date.now = () => real() + 130_000;
    try { await turns([second, back]); } finally { Date.now = real; } // While the old computer is still in the team its results stand, as for any second computer of a person, until this one's are chosen (6.1).
    if (!left) { assert.deepEqual([total(back), months(back)], ["500", [[m.code, "team"]]]); const over = q(back.c, "SELECT version FROM shared_copies WHERE pack='results' AND kind='team'")[0].version; back.c.query(`UPDATE shared_copies SET chosen_over='${over}' WHERE pack='results' AND kind='own'`); await turns([back, second]); }
    assert.deepEqual([total(back), total(second), months(back), months(second)], ["900", "900", [[m.code, "team"]], [[m.code, "team"]]]);
  } finally { await w.close(); }
});
test("with nobody to ask, or without an answer for a day, the computer that made the newest keys begins again", async () => {
  for (const roles of [["owner", "sales_manager", "sales_rep"], ["owner", "pricing_owner", "sales_rep"]] as Parameters<typeof workspace>[0][]) {
    const w = await workspace(roles); try {
      const [owner, second] = w.people; for (const p of w.people) quiet(p); own(owner, 500); await turns(w.people); const ask = roles[1] === "pricing_owner"; const back = quiet(await (ask ? newComputer(w) : alone(w)) as unknown as P); back.c.query("DELETE FROM shared_copies"); own(back, 900);
      due(back.s); await back.tick(); if (ask) { assert.equal(total(back), undefined); back.s.startOverMs = -1; due(back.s); await back.tick(); } assert.equal(total(back), "900"); await turns([second, back], 2); assert.equal(total(second), "900");
    } finally { await w.close(); }
  }
});
/** As newComputer, where only the Owner may let a computer in: the old one does it, and the new one makes the next keys. */
async function alone(w: Awaited<ReturnType<typeof workspace>>) {
  const [owner] = w.people, empty = await w.backup(owner); for (const t of ["relay_state", "shared_books", "shared_pack_rows", "shared_published", "shared_copies", "shared_documents", "closed_months"]) empty.query(`DELETE FROM ${t}`);
  const back = await w.restore(0, empty); await back.session().register(); const turn = async (p: { session: P["session"] }) => { const x = p.session(), v = await x.view(); return x.rotate(v.devices.map((d: { deviceId: string; fingerprint: string }) => ({ deviceId: d.deviceId, fingerprint: d.fingerprint })), (_: unknown, g: unknown) => g as never); };
  const root = await turn(owner); await back.session().join(root.fingerprint); await turn(back); return back;
}
test("an edit that is found after an unlock is saved at once, so that the team's data can be taken in", async () => {
  const w = await workspace(["owner", "pricing_owner", "sales_rep"]); try {
    const [owner, second] = w.people; await turns([owner, second], 1); owner.c.query("UPDATE price_matrix SET price=11100 WHERE id='m1'"); const saves = owner.s.saves(); owner.s.publishDueAt = 0; assert.equal(await owner.s.findUnsent(), true); assert.deepEqual([owner.s.dirty, owner.s.saves()], [false, saves + 1]);
    second.c.query("UPDATE price_matrix SET price=22200 WHERE id='m2'"); await second.s.sharedChanged(); due(second.s); await second.tick(); await turns([owner, second], 2);
    for (const p of [owner, second]) assert.deepEqual(q(p.c, "SELECT price::VARCHAR AS x FROM price_matrix WHERE id IN ('m1','m2') ORDER BY id").map(r => String(r.x)), ["11100", "22200"]);
  } finally { await w.close(); }
});
