// Sharing programme 6.2: the supplier claims of the person who keeps them reach the vaults of the people who may read them, through real vault
// services on the real relay store: the same balance to the cent, again when a payment is recorded, never joined, and gone when it is taken away.
import test from "node:test";
import assert from "node:assert/strict";
import { rows as q } from "./helpers/duckdb-node";
import { workspace, due } from "./helpers/send-workspace";
import { claims as ownClaims, saveSql, preview, exportPlan, statusSql } from "../lib/rebate/supplier";
import { smallTerms } from "./helpers/shared-terms";
import { businessToday } from "../lib/vault/today";
import type { Grid } from "../lib/relay/protocol";

type W = Awaited<ReturnType<typeof workspace>>; type P = W["people"][number];
/** Purchases of $32,500.00 at 4%: a claim of $1,300.00 that went to the supplier. */
async function claim(p: P, reference = "HAR-1", id = "11111111-1111-4111-8111-1111111111aa") {
  const e = p.s.engine; p.c.query(`INSERT INTO source_files SELECT 'pf','SECRET-FILE.csv','vendor_cost',1,'2026-12-01T00:00:00Z' WHERE NOT EXISTS(SELECT 1 FROM source_files WHERE id='pf');INSERT INTO purchases SELECT 'pf',1,'SECRET-RECEIPT','Harborline','P1',DATE '2026-07-05',10,3250000,'receipt','EA',1 WHERE NOT EXISTS(SELECT 1 FROM purchases)`);
  const saved = await saveSql(e, { reference, supplier: "Harborline", program: reference, type: "rebate", from: "2026-07-01", to: "2026-09-30", due: "2026-10-31", mode: "retroactive", eligible: "", excluded: "", requested: "", authorization: "", tiers: [{ from: "0", to: "", rate: "4" }], confirmed: true }, p.actor.userId, id);
  p.c.query(saved.sql); const plan = await exportPlan(e, id, (await preview(e, id)).fingerprint); p.c.query(plan.sql!); p.c.query(await statusSql(e, id, "submitted")); p.s.dataVersion++; return id;
}
const pay = async (p: P, id: string, amount: string, reference: string) => { p.s.rebateTier = () => undefined; await p.s.supplierPaymentRecord({ claim: id, received: "2026-10-20", amount, reference, method: "credit_memo", note: "SECRET-NOTE" }); await p.s.sharedChanged(false); };
const list = async (p: P) => { p.s.rebateTier = () => undefined; return p.s.teamClaims(); };
const versions = async (w: W) => (await w.versions("supplier")).map(v => v.v);

test("6.2: the Accountant reads the claims with no import, and a payment recorded by the Owner changes the open amount within one send", async () => {
  const w = await workspace(["owner", "accountant", "sales_rep"]); try {
    const [owner, accountant, rep] = w.people, id = await claim(owner); for (const p of w.people) await p.tick();
    const own = (await ownClaims(owner.s.engine)).rows[0], got = await list(accountant); assert.equal(got.rows.length, 1);
    assert.deepEqual([got.rows[0].open, got.rows[0].claimed, got.team.open, got.team.late], [String(own.outstanding), "130000", "130000", "130000"]); assert.equal(got.rows[0].late, String(own.days_past_due));
    assert.deepEqual([got.team.mine, got.sends, got.canUseMine, got.hasOwn], [false, false, false, false]); assert.equal(got.team.by, String(q(accountant.c, `SELECT display_name AS n FROM role_assignments WHERE user_id='${owner.actor.userId}'`)[0].n));
    await pay(owner, id, "950.00", "CM-1"); assert.ok(owner.s.publishDueAt > 0 && owner.s.publishDueAt - Date.now() < 16_000, "it goes out as soon as a price does"); due(owner.s); await owner.tick(); await accountant.tick();
    const after = await list(accountant); assert.deepEqual([after.rows[0].open, after.rows[0].received], ["35000", "95000"]);
    const one = await accountant.s.teamClaim(id); assert.deepEqual([one.payments.length, one.payments[0].amount, one.payments[0].by, one.live.spend], [1, "95000", after.team.by, "3250000"]);
    // Nothing the design leaves out has travelled, and nothing of it stands in the Accountant's own tables.
    const kept = JSON.stringify(q(accountant.c, "SELECT payload FROM shared_copies")); for (const secret of ["SECRET-RECEIPT", "SECRET-FILE", "SECRET-NOTE"]) assert.ok(!kept.includes(secret), secret);
    for (const t of ["supplier_claims", "claim_payments", "purchases", "rebate_programs"]) assert.equal(String(q(accountant.c, `SELECT count(*) AS n FROM ${t}`)[0].n), "0", t);
    assert.deepEqual([(await ownClaims(accountant.s.engine)).rows.length, (await accountant.s.supplierSettlementExceptions()).length], [0, 0]);
    assert.ok(!JSON.stringify(w.bodies).includes("Harborline")); assert.ok(!rep.session().heldPacks().includes("supplier")); assert.equal(String(q(rep.c, "SELECT count(*) AS n FROM shared_copies")[0].n), "0"); assert.equal((await list(rep)).team, null);
  } finally { await w.close(); }
});
test("6.2: a price edit sends no claims again, and removing the last claim says so", async () => {
  const w = await workspace(["owner", "accountant", "sales_rep"]); try {
    const [owner, accountant] = w.people; await claim(owner); await owner.tick(); assert.deepEqual(await versions(w), [1]);
    await w.edit(owner, 10700); due(owner.s); await owner.tick(); owner.s.dataVersion++; await owner.tick(); assert.deepEqual(await versions(w), [1]);
    owner.c.query("DELETE FROM supplier_claims"); owner.s.dataVersion++; await owner.tick(); await accountant.tick(); const got = await list(accountant); assert.deepEqual([got.team.claims, got.rows.length], [0, 0]); assert.equal((await versions(w)).at(-1), 2);
  } finally { await w.close(); }
});
test("6.2: a second person's claims never join the team's list or replace it without choosing to", async () => {
  const w = await workspace(["owner", "pricing_owner", "sales_rep"]); try {
    const [owner, second] = w.people; await claim(owner); await owner.tick(); await claim(second, "OTHER-1", "22222222-2222-4222-8222-2222222222aa"); for (let i = 0; i < 2; i++) for (const p of [second, owner]) await p.tick();
    const seen = await list(second); assert.deepEqual(seen.rows.map((r: { reference: string }) => r.reference), ["HAR-1"]); assert.deepEqual([seen.canUseMine, seen.hasOwn, seen.team.mine], [true, true, false]); assert.deepEqual(await versions(w), [1]);
    assert.ok((await second.s.teamClaimsUse()).chosen); await second.tick(); await owner.tick(); const now = await list(owner); assert.deepEqual(now.rows.map((r: { reference: string }) => r.reference), ["OTHER-1"]); assert.equal(now.team.mine, false);
    assert.equal(String(q(owner.c, "SELECT count(*) AS n FROM supplier_claims")[0].n), "1", "the Owner keeps their own"); await assert.rejects(second.s.teamClaimsUse(), { code: "INPUT" });
  } finally { await w.close(); }
});
test("6.2: the Owner takes the claims away from a role that keeps cost: only that copy goes", async () => {
  const w = await workspace(["owner", "accountant", "sales_rep"]); try {
    const [owner, accountant] = w.people; await claim(owner); await owner.tick(); await accountant.tick(); assert.equal((await list(accountant)).rows.length, 1);
    const x = owner.session(), v = await x.view(); await x.rotate(v.devices.map((d: { deviceId: string; fingerprint: string }) => ({ deviceId: d.deviceId, fingerprint: d.fingerprint })), (_: string[], g: Grid | null) => ({ ...g!, ticks: g!.ticks.map(([r, p]) => [r, r === "accountant" ? p.filter(k => k !== "supplier") : p]) as Grid["ticks"] }));
    await owner.s.publishAll(x, true); await owner.tick(); await accountant.tick(); assert.ok(!accountant.session().heldPacks().includes("supplier") && accountant.session().heldPacks().includes("cost"));
    assert.equal((await list(accountant)).team, null); assert.equal(String(q(accountant.c, "SELECT count(*) AS n FROM shared_copies WHERE pack='supplier'")[0].n), "0"); assert.equal(String(q(accountant.c, "SELECT current_cost AS c FROM products WHERE product_id='P1'")[0].c), "4321", "cost stays");
  } finally { await w.close(); }
});
test("6.2: a damaged copy is refused and asked for again, and the results of the team are not held up by it", async () => {
  const w = await workspace(["owner", "accountant", "sales_rep"]); try {
    const [owner, accountant] = w.people; await claim(owner); await owner.tick(); await w.damage("supplier"); await accountant.tick(); assert.equal((await list(accountant)).team, null);
    await owner.tick(); await accountant.tick(); assert.equal((await list(accountant)).rows.length, 1); assert.equal((await versions(w)).at(-1), 2);
  } finally { await w.close(); }
});
test("6.2: a send that breaks off, or a copy signed by someone who may not send, changes nothing", async () => {
  const w = await workspace(["owner", "accountant", "sales_rep"]); try {
    const [owner, accountant] = w.people; await claim(owner); await owner.tick(); await accountant.tick(); const x = accountant.session(); await x.sync();
    await assert.rejects(x.wholePublish("supplier", smallTerms()), { code: "ACCESS" }); assert.deepEqual(await versions(w), [1]); assert.equal((await list(accountant)).rows[0].reference, "HAR-1"); assert.ok(businessToday() > "2026-10-31");
  } finally { await w.close(); }
});
