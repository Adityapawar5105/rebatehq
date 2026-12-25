// Sharing programme 6.4: closing a month through real vault services on the real relay store: frozen on both computers whatever is imported later,
// the same check code for everyone, gone for a role that loses the results, and never lost when somebody else's results or an empty computer follow.
import test from "node:test";
import assert from "node:assert/strict";
import { rows as q } from "./helpers/duckdb-node";
import { due, workspace } from "./helpers/send-workspace";
import { newComputer, role, ticks, type P, type W } from "./helpers/document-team";
import { REBUILD_SQL } from "../lib/margin/aggregate";
import { smallResults } from "./helpers/shared-results";

const DAYS = ["2026-10-31", "2026-11-01", "2026-11-15", "2026-11-30", "2026-12-01"];
/** One line below cost on each of these days: the last day of October and the first of December must not count for November. */
let lot = 0;
function sales(p: P, days = DAYS, extra = 0) {
  const f = `m${lot++}`; p.c.query(`INSERT INTO source_files VALUES('${f}','sales.csv','sales_history',1,'2026-12-01T00:00:00Z');INSERT INTO import_batches(id,source_id,rows_loaded,rows_rejected,imported_at) VALUES('${f}','${f}',${days.length},0,'2026-12-01T00:00:00Z');
INSERT INTO products(product_id,category) SELECT 'P1','Valves' WHERE NOT EXISTS(SELECT 1 FROM products WHERE product_id='P1');INSERT INTO customers(customer_id,tier) SELECT 'C1','T01' WHERE NOT EXISTS(SELECT 1 FROM customers WHERE customer_id='C1');
${days.map((d, i) => `INSERT INTO sales_lines(source_id,line_id,invoice_id,product_id,customer_id,sale_date,quantity,list_cents,discount_cents,freight_cents,rebate_cents,cost_cents,source_row,line_kind) VALUES('${f}',${lot * 1000 + i},'INV-SECRET-${lot}-${i}','P1','C1',DATE '${d}',1,20000,1000,100,0,${19500 + extra + i},${i + 1},'sale');`).join("")}`);
  p.c.query(REBUILD_SQL); p.s.dataVersion++;
}
const check = (p: P, month = "2026-11") => p.s.reportCheck("monthly", month, new AbortController().signal, () => undefined);
const close = async (p: P, month = "2026-11") => { const c = await check(p, month); return { c, list: await p.s.monthClose({ id: c.id, acknowledge: true, locale: "en" }) }; };
const rounds = async (w: W, n = 2) => { for (let i = 0; i < n; i++) for (const p of w.people) { due(p.s); await p.tick(); } };
const held = (p: P) => q(p.c, "SELECT code,month,revision,state FROM closed_months ORDER BY month,revision,code").map(r => [String(r.month), Number(r.revision), String(r.state)]);
const codes = (p: P) => q(p.c, "SELECT code FROM closed_months WHERE state<>'lost' ORDER BY code").map(r => String(r.code));
const start = async (a: "accountant" | "pricing_owner" = "accountant") => { const w = await workspace(["owner", a, "sales_rep"]); sales(w.people[0]); await rounds(w); return w; };

test("6.4: November is frozen for the Owner and the Accountant; a later import changes only the live figures; the Sales Rep has no trace", async () => {
  const w = await start(); try {
    const [owner, accountant, rep] = w.people, { c, list } = await close(owner); assert.equal(list.rows[0].state, "waiting"); await rounds(w);
    const mine = (await owner.s.monthList()).rows[0], theirs = (await accountant.s.monthList()).rows[0]; assert.equal(mine.state, "team"); assert.equal(theirs.code, mine.code); assert.deepEqual([theirs.passedBy, theirs.newest, theirs.twice], [null, true, false]);
    // To the cent what the review pack of that month says, and three lines: neither 31 October nor 1 December.
    const m = await accountant.s.monthOpen(theirs.code); assert.deepEqual([m.leaks.dedupedCents, m.leaks.totalCents, m.leaks.saleLines, m.margin.lines], [c.leaks.dedupedCents, c.leaks.totalCents, "3", "3"]); assert.ok(BigInt(m.leaks.dedupedCents) > BigInt(0));
    assert.equal(m.leaks.types.reduce((s: bigint, t: { cents: string }) => s + BigInt(t.cents), BigInt(0)).toString(), c.leaks.totalCents); assert.ok(m.leaks.types.every((t: { label: string }) => t.label));
    const before = (await owner.s.resultsState()).team.all.totalCents; sales(owner, ["2026-11-20"]); await rounds(w); assert.notEqual((await accountant.s.resultsState()).team.all.totalCents, before);
    for (const p of [owner, accountant]) { assert.deepEqual(await p.s.monthOpen(mine.code), m); assert.deepEqual(held(p), [["2026-11", 1, "team"]]); }
    // The Accountant has the figures and the code, and not the review pack: that is a shared document (table 5.4).
    assert.equal(theirs.pack, null); assert.equal(mine.pack, m.pack);
    assert.deepEqual(held(rep), []); assert.ok(!JSON.stringify([...w.bodies, q(accountant.c, "SELECT payload FROM closed_months")]).includes("INV-SECRET")); assert.ok(!JSON.stringify(w.bodies).includes(mine.code));
    const n = (await w.versions("results")).length; await rounds(w, 3); assert.equal((await w.versions("results")).length, n, "sent again without a reason");
  } finally { await w.close(); }
});
test("6.4: what cannot be closed is refused, and a correction stands beside the first closing", async () => {
  const w = await start("pricing_owner"); try {
    const [owner, second, rep] = w.people, no = (p: P, i: object) => assert.rejects(p.s.monthClose(i), { code: "REPORT" });
    await no(owner, { id: "x" }); const dec = await check(owner, new Date().toISOString().slice(0, 7)); await no(owner, { id: dec.id, acknowledge: true }); const empty = await check(owner, "2025-01"); await no(owner, { id: empty.id, acknowledge: true });
    const week = await owner.s.reportCheck("weekly", undefined, new AbortController().signal, () => undefined); await no(owner, { id: week.id, acknowledge: true });
    // The team sees the Owner's results: a second person who sends cannot close a month with theirs.
    sales(second, DAYS, 200); await rounds(w); await assert.rejects(close(second), { code: "REPORT" }); assert.equal((await second.s.monthList()).canClose, false); assert.ok((await second.s.monthList()).whose);
    await assert.rejects(rep.s.monthClose({ id: "x" }), { code: "INPUT" });
    const { c } = await close(owner); await no(owner, { id: c.id, acknowledge: true }); await rounds(w); const first = (await owner.s.monthList()).rows[0]; await assert.rejects(close(owner), { code: "REPORT" });
    sales(owner, ["2026-11-20"]); await rounds(w); await close(owner); await rounds(w); assert.deepEqual(held(second), [["2026-11", 1, "team"], ["2026-11", 2, "team"]]);
    const rows = (await second.s.monthList()).rows; assert.deepEqual(rows.map((r: { revision: string; newest: boolean }) => [r.revision, r.newest]), [["2", true], ["1", false]]); assert.equal((await second.s.monthOpen(rows[0].code)).replaces, first.code);
    // The figures stay when an Owner takes the pack back, and the page says that it is one of a closed month. The newest closing's pack is the one that counts.
    const two = rows[0].pack, doc = async (p: P, id: string) => (await p.s.docList()).rows.find((d: { id: string }) => d.id === id); assert.deepEqual([(await doc(owner, two)).closed, (await doc(owner, two)).canTakeBack, (await doc(owner, (await owner.s.monthOpen(first.code)).pack)).closed], [true, true, false]);
    await owner.s.docTakeBack(two); await rounds(w); assert.equal((await second.s.monthList()).rows[0].pack, null); assert.equal((await second.s.monthOpen(rows[0].code)).revision, "2");
  } finally { await w.close(); }
});
test("6.4: two people close the same month at once: the first one stands, the other is told, and sending ends", async () => {
  const w = await start("pricing_owner"); try {
    const [owner, second] = w.people; sales(second, DAYS, 200); await rounds(w); const real = second.s.wholeState.bind(second.s); await second.s.resultsUse(); // now both believe that the team sees theirs
    const a = await close(owner); second.s.wholeState = async (k: string) => ({ ...await real(k), mine: true }); const b = await close(second); second.s.wholeState = real; assert.notEqual(a.list.rows[0].code, b.list.rows[0].code);
    due(owner.s); await owner.tick(); await rounds(w, 3); assert.deepEqual(codes(owner), [a.list.rows[0].code]); assert.deepEqual(codes(second), codes(owner));
    // The review pack of the closing that was not used is nowhere, or the team would have two for November with other figures.
    const pack = (await owner.s.monthOpen(codes(owner)[0])).pack, packs = (p: P) => q(p.c, "SELECT id,state FROM shared_documents").map(x => [String(x.id), String(x.state)]); for (const p of [owner, second]) assert.deepEqual(packs(p), [[pack, "team"]]);
    const s = await second.s.monthList(); assert.deepEqual([s.lost.length, s.lost[0].month, s.rows.length], [1, "2026-11", 1]); assert.equal((await second.s.monthSeen()).lost.length, 0); const n = (await w.versions("results")).length; await rounds(w, 3); assert.equal((await w.versions("results")).length, n);
  } finally { await w.close(); }
});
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
test("6.4: a month that was closed just before the app went away is found and sent; without the right to send it goes nowhere", async () => {
  const w = await start("pricing_owner"); try {
    const [owner, second] = w.people; await close(owner); owner.s.publishDueAt = 0; assert.equal(await owner.s.findUnsent(), true); assert.ok(owner.s.publishDueAt > 0); await rounds(w); assert.equal(codes(second).length, 1); owner.s.publishDueAt = 0; assert.equal(await owner.s.findUnsent(), false);
    sales(second, DAYS, 200); await rounds(w); await second.s.resultsUse(); await rounds(w); sales(second, ["2026-10-02"]); await rounds(w); await close(second, "2026-10"); assert.equal(held(second).filter(h => h[2] === "waiting").length, 1); await role(w, second, "sales_manager"); await second.tick(); assert.deepEqual(held(second).map(h => h[2]), ["team"]);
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

test("6.4: somebody who checks a month right after an import cannot close it yet, and can with the very same check once their results are with the team", async () => {
  const w = await workspace(["owner", "accountant", "sales_rep"]); try {
    const [owner, accountant] = w.people; sales(owner); const c = await check(owner); let l = await owner.s.monthList(); assert.deepEqual([l.sends, l.canClose, l.whose], [true, false, null]); await assert.rejects(owner.s.monthClose({ id: c.id, acknowledge: true }), { code: "REPORT" });
    due(owner.s); await owner.tick(); l = await owner.s.monthList(); assert.equal(l.canClose, true); assert.equal((await owner.s.reportState()).ready?.id, c.id, "the check has to be made again"); await owner.s.monthClose({ id: c.id, acknowledge: true, locale: "en" }); await rounds(w); assert.equal(codes(accountant).length, 1);
  } finally { await w.close(); }
});
