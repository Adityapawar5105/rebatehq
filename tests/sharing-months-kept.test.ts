// Sharing programme 6.4: a closed month outlasts new access, another person's results, a list without it, an empty computer and a restored backup; it goes
// with the role that may read it; and nobody can close one in another person's name.
import test from "node:test";
import assert from "node:assert/strict";
import { rows as q } from "./helpers/duckdb-node";
import { due, workspace } from "./helpers/send-workspace";
import { newComputer, role, ticks, type P } from "./helpers/document-team";
import { DAYS, check, close, codes, held, rounds, sales, start } from "./helpers/month-team";
import { smallResults } from "./helpers/shared-results";

test("6.4: closed months outlast new access, another person's results, a list without them and an Owner's empty computer", async () => {
  const w = await start("pricing_owner"); try {
    const [owner, second] = w.people; await close(owner); await rounds(w); const [code] = codes(owner);
    // A list without the month (a version of 6.1, or a program that leaves it out): whoever sends adds it again.
    const x = second.session(); await x.sync(); await x.wholePublish("results", smallResults(700, { userId: second.actor.userId, deviceId: second.actor.deviceId, name: "Second" })); await owner.tick(); assert.deepEqual(codes(owner), [code]); await rounds(w, 3);
    for (const p of [owner, second]) assert.deepEqual([codes(p), held(p)[0][2]], [[code], "team"]);
    sales(second, DAYS, 200); await rounds(w); if ((await second.s.resultsState()).canUseMine) await second.s.resultsUse(); await rounds(w); assert.deepEqual(codes(owner), [code]);
    const back = await newComputer(w) as unknown as P; for (let i = 0; i < 4; i++) for (const p of [back, second]) { due(p.s); await p.tick(); } assert.deepEqual([codes(back), codes(second)], [[code], [code]]);
  } finally { await w.close(); }
});
test("6.4: a role that loses the results loses the closed months, and gets the same code back later", async () => {
  const w = await start(); try {
    const [owner, accountant] = w.people; await close(owner); await rounds(w); const [code] = codes(accountant); await ticks(w, "accountant", "results"); await rounds(w); assert.deepEqual(held(accountant), []); assert.deepEqual(codes(owner), [code]);
    await role(w, accountant, "sales_manager"); await rounds(w); const row = (await accountant.s.monthList()).rows[0]; assert.equal(row.code, code); assert.ok(row.pack, "a Sales Manager receives the review pack as well"); await role(w, accountant, "sales_rep"); await rounds(w); assert.deepEqual(held(accountant), []);
  } finally { await w.close(); }
});
test("6.4: a colleague who closes a month in the Owner's name does not make it the Owner's, not even when the Owner's computer sends the list on", async () => {
  const w = await workspace(["owner", "pricing_owner", "sales_manager"]); try {
    const [owner, second, manager] = w.people; sales(owner); await rounds(w); const c = await check(owner), { sealMonth } = await import("../lib/sharing/months"), { smallMonth } = await import("./helpers/closed-months"); assert.ok(c.id);
    const forged = await sealMonth({ ...smallMonth(), month: "2026-09", by: { userId: owner.actor.userId, deviceId: owner.actor.deviceId, name: "Adi Owner" } }), x = second.session(); await x.sync(); const live = JSON.parse(String(q(second.c, "SELECT payload FROM shared_copies WHERE pack='results' AND kind='team'")[0].payload));
    await x.wholePublish("results", live, null, [{ month: forged, via: null }]); await owner.tick(); let row = (await owner.s.monthList()).rows[0]; assert.ok(row.passedBy, "it stands as the Owner's own on the Owner's computer");
    await close(owner); await rounds(w); row = (await manager.s.monthList()).rows.find((r: { month: string }) => r.month === "2026-09"); assert.ok(row.passedBy || row.hadFrom, "sent on, it became the Owner's"); const own = (await manager.s.monthList()).rows.find((r: { month: string }) => r.month === "2026-11"); assert.deepEqual([own.passedBy, own.hadFrom], [null, null]);
  } finally { await w.close(); }
});
test("6.4: the only person who sends restores a backup on another computer: what was closed, and what still waited, survives and reaches the team", async () => {
  const w = await start(); try {
    const [owner, accountant] = w.people; await close(owner); await rounds(w); sales(owner, ["2026-10-05"]); await rounds(w); await close(owner, "2026-10"); assert.deepEqual(held(owner), [["2026-10", 1, "waiting"], ["2026-11", 1, "team"]]);
    const back = await w.restore(0, await w.backup(owner)); await back.tick().catch(() => undefined); assert.deepEqual(held(back).map(h => h[0]), ["2026-10", "2026-11"], "gone before the new keys came");
    await back.session().register(); await back.tick().catch(() => undefined); assert.deepEqual(held(back).map(h => h[0]), ["2026-10", "2026-11"]);
    const x = owner.session(), v = await x.view(); await x.rotate(v.devices.map((d: { deviceId: string; fingerprint: string }) => ({ deviceId: d.deviceId, fingerprint: d.fingerprint })), (_: unknown, g: unknown) => g as never);
    for (let i = 0; i < 4; i++) for (const p of [back, accountant]) { due(p.s); await p.tick(); } assert.deepEqual(held(back), [["2026-10", 1, "team"], ["2026-11", 1, "team"]]); assert.deepEqual(codes(accountant), codes(back));
  } finally { await w.close(); }
});
