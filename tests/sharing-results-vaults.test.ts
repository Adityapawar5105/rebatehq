// Sharing programme 6.1: the results of the person who imported the sales reach the vaults of the people who see cost, through real vault
// services on the real relay store: the same total to the cent, never merged, never replaced by nothing, gone when the role loses cost.
import test from "node:test";
import assert from "node:assert/strict";
import { rows as q } from "./helpers/duckdb-node";
import { workspace } from "./helpers/send-workspace";
import { REBUILD_SQL } from "../lib/margin/aggregate";
import { monitoringWindow } from "../lib/margin/monitor";

type W = Awaited<ReturnType<typeof workspace>>; type P = W["people"][number];
/** Six sales lines, two of them below cost, inside the 90 days; `extra` cents make one person's results differ from another's. */
const sales = (p: P, extra = 0) => {
  const day = monitoringWindow().from;
  p.c.query(`INSERT INTO source_files VALUES('sf${extra}','sales.csv','sales_history',1,'2026-12-01T00:00:00Z');INSERT INTO import_batches(id,source_id,rows_loaded,rows_rejected,imported_at) VALUES('b${extra}','sf${extra}',6,2,'2026-12-01T00:00:00Z');
INSERT INTO products(product_id,category) SELECT 'P1','Valves' WHERE NOT EXISTS(SELECT 1 FROM products WHERE product_id='P1');INSERT INTO customers(customer_id,tier) SELECT 'C1','T01' WHERE NOT EXISTS(SELECT 1 FROM customers WHERE customer_id='C1');
INSERT INTO sales_lines(source_id,line_id,invoice_id,product_id,customer_id,sale_date,quantity,list_cents,discount_cents,freight_cents,rebate_cents,cost_cents,source_row,line_kind) SELECT 'sf${extra}',i,'INV-SECRET-'||i,'P1','C1',DATE '${day}'+CAST(i AS INTEGER),1,20000,1000,100,0,CASE WHEN i<=2 THEN 19000+${extra} ELSE 9000 END,i,'sale' FROM range(1,7) t(i);`);
  p.c.query(REBUILD_SQL); p.s.dataVersion++;
};
const row = (p: P, kind = "team") => q(p.c, `SELECT payload,version FROM shared_copies WHERE kind='${kind}'`).map(r => ({ ...JSON.parse(String(r.payload)), version: String(r.version) }))[0];
const total = (p: P) => row(p)?.all.totalCents;
/** The name the vault of `p` has for `who` in its team list: what its pages show. */
const named = (p: P, who: P) => String(q(p.c, `SELECT display_name AS n FROM role_assignments WHERE user_id='${who.actor.userId}'`)[0].n);
const versions = async (w: W) => (await w.versions("results")).map(v => v.v);
const screen = async (p: P) => { const own = await p.s.leaks(); return own.result.totalCents as string; };

test("6.1: the Accountant's vault gets the importer's totals to the cent, without an invoice; the Sales Rep's vault gets nothing", async () => {
  const w = await workspace(["owner", "accountant", "sales_rep"]); try {
    const [owner, accountant, rep] = w.people; sales(owner); await owner.tick(); await accountant.tick(); await rep.tick();
    const shown = await screen(owner), got = await accountant.s.resultsState(); assert.ok(BigInt(shown) > BigInt(0));
    assert.equal(got.team.all.totalCents, shown); assert.equal(got.team.recent.totalCents, (await owner.s.homeMonitor()).leaks.totalCents); assert.equal(got.team.margin.margin, (await owner.s.marginWaterfall()).margin);
    assert.deepEqual([got.team.by, got.team.mine, got.team.rejected, got.sends, got.canUseMine, got.hasSales], [named(accountant, owner), false, "2", false, false, false]);
    const list = await accountant.s.resultsFindings("all"); assert.equal(list.rows.reduce((n: bigint, f: { cents: string }) => n + BigInt(f.cents), BigInt(0)).toString(), shown);
    assert.equal(String(q(rep.c, "SELECT count(*) AS n FROM shared_copies")[0].n), "0"); assert.ok(!rep.session().heldPacks().includes("results"));
    assert.ok(!JSON.stringify(row(accountant)).includes("INV-SECRET")); assert.ok(!JSON.stringify(w.bodies).includes("INV-SECRET") && !JSON.stringify(w.bodies).includes(shown + '"'));
    // The copy stays apart from the Accountant's own findings and recovery log.
    for (const t of ["sales_lines", "roi_ledger", "agent_inbox"]) assert.equal(String(q(accountant.c, `SELECT count(*) AS n FROM ${t}`)[0].n), "0", t);
  } finally { await w.close(); }
});
test("6.1: nothing is sent or scanned again while nothing changed; a changed line goes out once", async () => {
  const w = await workspace(["owner", "accountant", "sales_rep"]); try {
    const [owner, accountant] = w.people; sales(owner); await owner.tick(); assert.deepEqual(await versions(w), [1]);
    let scans = 0; const real = owner.s.leakFor.bind(owner.s); owner.s.leakFor = (...a: unknown[]) => { scans++; return real(...a); };
    for (let i = 0; i < 3; i++) await owner.tick(); owner.s.dataVersion++; await owner.tick(); assert.equal(scans, 0, "a scan without a change"); assert.deepEqual(await versions(w), [1]);
    owner.c.query("UPDATE sales_lines SET cost_cents=cost_cents+500 WHERE line_id=1"); owner.c.query(REBUILD_SQL); owner.s.dataVersion++; await owner.tick(); await accountant.tick();
    assert.equal((await versions(w)).at(-1), 2); assert.equal(total(accountant), await screen(owner));
  } finally { await w.close(); }
});
test("6.1: while the app is in use no scan starts; it waits until nobody has used it for a while", async () => {
  const w = await workspace(["owner", "accountant", "sales_rep"]); try {
    const [owner] = w.people; sales(owner); owner.s.lastActive = Date.now(); await owner.tick(); assert.deepEqual(await versions(w), []);
    owner.s.lastActive = Date.now() - 30_000; await owner.tick(); assert.deepEqual(await versions(w), [1]);
  } finally { await w.close(); }
});
test("6.1: a second importer never replaces the team's results, or adds to them, without choosing to", async () => {
  const w = await workspace(["owner", "pricing_owner", "sales_rep"]); try {
    const [owner, second] = w.people; sales(owner); await owner.tick(); const first = total(owner);
    sales(second, 700); for (let i = 0; i < 2; i++) for (const p of [second, owner]) await p.tick();
    assert.deepEqual([total(owner), total(second)], [first, first]); assert.deepEqual(await versions(w), [1]);
    const s = await second.s.resultsState(); assert.deepEqual([s.canUseMine, s.team.by, s.team.mine], [true, named(second, owner), false]); assert.equal((await owner.s.resultsState()).canUseMine, false);
    await second.s.resultsUse(); await second.tick(); await owner.tick(); const own = await screen(second); assert.notEqual(own, first);
    assert.deepEqual([total(owner), total(second), (await owner.s.resultsState()).team.by], [own, own, named(owner, second)]);
    // And the first importer does not take it back by being open, only by choosing.
    for (let i = 0; i < 2; i++) for (const p of [owner, second]) await p.tick(); assert.equal(total(second), own); assert.equal((await owner.s.resultsState()).canUseMine, true);
    await assert.rejects(second.s.resultsUse(), { code: "INPUT" });
  } finally { await w.close(); }
});
test("6.1: when access is renewed, a sender without sales passes the copy on unchanged, with the first person's name", async () => {
  const w = await workspace(["owner", "pricing_owner", "accountant"]); try {
    const [owner, second, accountant] = w.people; sales(owner); await owner.tick(); await second.tick(); const before = row(second);
    const x = second.session(); await x.sync(); const view = await x.view(); await x.rotate(view.devices.map((d: any) => ({ deviceId: d.deviceId, fingerprint: d.fingerprint })), (_: string[], prev: any) => prev); await second.s.publishAll(x, true); await second.tick();
    await accountant.tick(); const after = row(accountant); assert.ok(after, "the newcomer cannot read the copy from before"); assert.deepEqual([after.by, after.at, after.all.totalCents], [before.by, before.at, before.all.totalCents]); const seen = (await accountant.s.resultsState()).team; assert.deepEqual([seen.by, seen.passedBy], [named(accountant, owner), named(accountant, second)], "a newcomer is told who passed it on"); assert.deepEqual([(await owner.tick(), await owner.s.resultsState()).team.mine, (await second.s.resultsState()).team.passedBy], [true, null], "a vault that held the author's copy still knows it as theirs"); assert.ok(Number(after.version) > Number(before.version));
  } finally { await w.close(); }
});
test("6.1: nobody can put a colleague's name on figures of their own: only a copy the author signed, or one already held from them, counts as theirs", async () => {
  const w = await workspace(["owner", "pricing_owner", "accountant"]); try {
    const [owner, second, accountant] = w.people; sales(owner); await owner.tick(); await accountant.tick(); await second.tick();
    let s = await accountant.s.resultsState(); assert.deepEqual([s.team.by, s.team.passedBy], [named(accountant, owner), null]);
    // The second sender's own figures under the Owner's name and ID, in a correctly signed copy.
    const x = second.session(); await x.sync(); const { version: _v, ...real } = row(second), forged = structuredClone(real); for (const l of [forged.all, forged.recent]) { l.findings = []; Object.assign(l, { totalCents: "0", overlapCents: "0", dedupedCents: "0" }); } forged.by.name = "Person 9";
    await x.wholePublish("results", forged); await accountant.tick(); await owner.tick(); s = await accountant.s.resultsState();
    assert.equal(s.team.all.totalCents, "0"); assert.equal(s.team.passedBy, named(accountant, second), "a forged copy is shown as the author's own"); assert.ok(!JSON.stringify(s).includes("Person 9"), "a name from inside the copy is shown");
    // The Owner's vault neither takes it for its own nor signs it again: it puts the real results back, and everyone sees them as the Owner's.
    await accountant.tick(); s = await accountant.s.resultsState(); assert.deepEqual([s.team.all.totalCents, s.team.by, s.team.passedBy], [await screen(owner), named(accountant, owner), null]);
  } finally { await w.close(); }
});
test("6.1: a false copy in the Owner's name does not become genuine when the Owner renews access", async () => {
  const w = await workspace(["owner", "pricing_owner", "accountant"]); try {
    const [owner, second, accountant] = w.people; sales(owner); await owner.tick(); await second.tick(); const x = second.session(); await x.sync(); const { version: _v, ...forged } = row(second);
    for (const l of [forged.all, forged.recent]) { l.findings = []; Object.assign(l, { totalCents: "0", overlapCents: "0", dedupedCents: "0" }); } await x.wholePublish("results", forged);
    // The Owner's vault holds the false copy and has no results of its own to send: the worst case.
    owner.c.query("DELETE FROM shared_copies WHERE kind='own'"); owner.s.lastActive = Date.now(); const o = owner.session(); await o.sync(); await owner.s.receiveAll(o, undefined, true); await owner.s.wholeTurn(o, 'results'); assert.equal(total(owner), "0");
    const view = await o.view(); await o.rotate(view.devices.map((d: any) => ({ deviceId: d.deviceId, fingerprint: d.fingerprint })), (_: string[], prev: any) => prev); await owner.s.publishAll(o, true); const sent = (await versions(w)).at(-1); await owner.s.wholeTurn(o, 'results'); assert.equal((await versions(w)).at(-1), sent, "the Owner signed the false copy");
    await accountant.tick(); assert.notEqual((await accountant.s.resultsState()).team?.passedBy, null, "the false copy counts as the Owner's own");
  } finally { await w.close(); }
});
test("6.1: a role that loses cost loses the results with it", async () => {
  const w = await workspace(["owner", "accountant", "sales_rep"]); try {
    const [owner, accountant] = w.people; sales(owner); await owner.tick(); await accountant.tick(); assert.ok(row(accountant));
    const x = owner.session(); await x.sync(); const view = await x.view(); await x.rotate(view.devices.map((d: any) => ({ deviceId: d.deviceId, fingerprint: d.fingerprint })), (_: string[], prev: any) => ({ ...prev, people: prev.people.map((p: any) => p.userId === accountant.actor.userId ? { ...p, role: "sales_rep" } : p) }));
    await owner.s.publishAll(x, true); await owner.tick(); await accountant.tick(); assert.equal(row(accountant), undefined); assert.ok(!accountant.session().heldPacks().includes("results"));
  } finally { await w.close(); }
});
test("6.1: a damaged copy keeps the one before, and a good one follows by itself", async () => {
  const w = await workspace(["owner", "accountant", "sales_rep"]); try {
    const [owner, accountant] = w.people; sales(owner); await owner.tick(); await accountant.tick(); const good = total(accountant);
    owner.c.query("UPDATE sales_lines SET cost_cents=cost_cents+900 WHERE line_id=2"); owner.c.query(REBUILD_SQL); owner.s.dataVersion++; await owner.tick(); await w.damage("results");
    await accountant.tick(); assert.equal(total(accountant), good, "a damaged copy was taken in"); await owner.tick(); await accountant.tick(); assert.equal(total(accountant), await screen(owner));
  } finally { await w.close(); }
});
test("6.1: someone who removes their sales says so; the team does not go on seeing results of data that is gone", async () => {
  const w = await workspace(["owner", "accountant", "sales_rep"]); try {
    const [owner, accountant] = w.people; sales(owner); await owner.tick(); await accountant.tick();
    owner.c.query("DELETE FROM sales_lines;DELETE FROM import_batches;DELETE FROM source_files"); owner.c.query(REBUILD_SQL); owner.s.dataVersion++; await owner.tick(); await accountant.tick();
    const s = await accountant.s.resultsState(); assert.deepEqual([s.team.all.totalCents, s.team.all.checked.saleLines, s.team.all.from], ["0", "0", null]);
  } finally { await w.close(); }
});
