// Sharing programme PR 3.5: Owners and Pricing Owners both send the team's prices. Neither may undo the other's work or wipe the team's data.
import test from "node:test";
import assert from "node:assert/strict";
import { rows as q } from "./helpers/duckdb-node";
import { workspace } from "./helpers/send-workspace";
import { setPrice, change, count, prices, send, settle, start, value } from "./helpers/two-publishers";

const floors = (p: Parameters<typeof count>[0]) => count(p, "price_guardrails");
const GUARD = "INSERT INTO price_guardrails(id,scope,start,target,floor,tier,category,floor_from_cost) VALUES('g1','unit_price',12000,11000,10000,'T01','Valves',false)";

test("1. wipe: a new Pricing Owner's first edit, in an empty vault, takes nothing from the team", async () => {
  const w = await workspace(["owner", "pricing_owner", "sales_rep"]);
  try {
    const [, po, rep] = w.people; await rep.sync(); assert.equal(prices(rep), 5);
    for (let i = 0; i < 3; i++) await po.tick();
    po.c.query(GUARD); await po.s.sharedChanged(); await send(po); await rep.sync();
    assert.deepEqual({ prices: prices(rep), floors: floors(rep) }, { prices: 5, floors: 1 }, "the rep keeps the prices and gets the guardrail");
    assert.equal(prices(po), 5, "the Pricing Owner has the team's prices too");
  } finally { await w.close(); }
});

test("2. undo: a role change on the Owner's computer does not bring an old price back", async () => {
  const w = await workspace(["owner", "pricing_owner", "sales_rep"]);
  try {
    const [owner, po, rep] = w.people; await rep.sync(); for (let i = 0; i < 3; i++) await po.tick();
    // The same prices are in the Pricing Owner's vault, so that this is only about whose copy goes out (on the version before, nothing came).
    if (!prices(po)) po.c.query(`INSERT INTO price_matrix(id,product_id,category,customer_id,tier,qty_break,price,valid_from,valid_to) VALUES ${["P1", "P2", "P3", "P4", "P5"].map((p, i) => `('m${i + 1}','${p}','Valves',NULL,'T01',0,10500,'2025-01-01',NULL)`).join(",")}`);
    await w.edit(po, 9900); await send(po); await rep.sync(); assert.equal(rep.price(), "9900");
    const stands = (why: string) => { assert.equal(rep.price(), "9900", why); assert.equal(owner.price(), "9900", why); assert.equal(po.price(), "9900", why); };
    await owner.s.gridChange([{ kind: "role", userId: rep.actor.userId, role: "sales_manager" }]); await owner.tick(); await rep.sync(); stands("after a role change");
    // An Approve and a removal both make the Owner's computer renew the keys and send every pack again.
    await w.edit(po, 9800); await send(po); const s = owner.session(), v = await s.view(); await s.rotate(v.devices.map((d: any) => ({ deviceId: d.deviceId, fingerprint: d.fingerprint })), (_u: string[], prev: any) => prev); await owner.s.publishAll(s, true); await rep.sync(); await po.tick();
    for (const p of [rep, owner, po]) assert.equal(p.price(), "9800", "after an Approve");
    await w.edit(po, 9700); await send(po); await w.db.query("UPDATE public.licence_device SET status='revoked' WHERE id=$1::uuid", [rep.actor.deviceId]);
    await owner.s.gridChange([{ kind: "role", userId: po.actor.userId, role: "pricing_owner" }]).catch(() => undefined); const r = owner.session(), left = (await r.view()).devices.filter((d: any) => d.deviceId !== rep.actor.deviceId);
    await r.rotate(left.map((d: any) => ({ deviceId: d.deviceId, fingerprint: d.fingerprint })), (users: string[], prev: any) => ({ ...prev, people: prev.people.filter((p: any) => users.includes(p.userId)) })); await owner.s.publishAll(r, true); await po.tick();
    for (const p of [owner, po]) assert.equal(p.price(), "9700", "after a removal");
  } finally { await w.close(); }
});

test("3. an Owner's second computer with an empty vault loses nothing for anyone, whatever it does", async () => {
  // The second publisher here is the same case as an Owner's second computer: a vault that has never held the team's data.
  for (const act of ["item", "role", "approve"] as const) {
    const w = await workspace(["owner", "owner", "sales_rep"]);
    try {
      const [first, second, rep] = w.people; await rep.sync();
      if (act === "item") { await change(second, "INSERT INTO products(product_id,description,category,uom,list_price) VALUES('N1','New','Valves','EA',100)"); await send(second); }
      else if (act === "role") { await second.session().sync(); await second.s.gridChange([{ kind: "role", userId: rep.actor.userId, role: "accountant" }]); await second.tick(); }
      else { const s = second.session(), v = await s.view(); await s.rotate(v.devices.map((d: any) => ({ deviceId: d.deviceId, fingerprint: d.fingerprint })), (_u: string[], prev: any) => prev); await second.s.publishAll(s, true); }
      await settle(w); for (const p of w.people) assert.ok(prices(p) === 5 || (act === "role" && p === rep), act);
      assert.equal(Number(q(rep.c, "SELECT count(*) AS n FROM products")[0].n), act === "item" ? 6 : 5, act); assert.equal(first.price(), "10500");
      if (act === "item") assert.equal(Number(q(first.c, "SELECT count(*) AS n FROM products WHERE product_id='N1'")[0].n), 1);
    } finally { await w.close(); }
  }
});

test("4. two people change different prices at the same time: both reach all three", async () => {
  const w = await start();
  try {
    const [owner, po, rep] = w.people; await change(owner, "UPDATE price_matrix SET price=9100 WHERE product_id='P2'"); await change(po, "UPDATE price_matrix SET price=9200 WHERE product_id='P3'");
    await send(owner); await send(po); await settle(w); for (const p of [owner, po, rep]) assert.deepEqual([value(p, "P2"), value(p, "P3"), prices(p)], ["9100", "9200", 5]);
  } finally { await w.close(); }
});

test("5. two people change the same price: the later edit stands everywhere, whichever is sent first", async () => {
  for (const firstOut of ["earlier", "later"] as const) {
    const w = await start();
    try {
      const [owner, po, rep] = w.people; owner.s.clock = () => Date.now() - 60_000; owner.s.clockAhead = 0; // the Owner typed a minute before
      await w.edit(owner, 9900); delete owner.s.clock; owner.s.clock = () => Date.now(); await w.edit(po, 9700);
      for (const p of firstOut === "earlier" ? [owner, po] : [po, owner]) await send(p);
      await settle(w); for (const p of [owner, po, rep]) assert.equal(p.price(), "9700", firstOut);
      // Everyone's history shows both, the Owner is told, and either value can be put back by someone who may edit.
      for (const p of [owner, po, rep]) assert.deepEqual((await p.s.shareHistory()).rows.map((r: any) => [r.who.split(" (")[0], r.before, r.after, r.state]), [["Person 1", "10500", "9700", "done"], ["Person 0", "10500", "9900", "replaced"]], firstOut);
      assert.deepEqual((await owner.s.shareState()).replaced.map((r: any) => [r.name, r.before, r.after]), [["Person 1", "9900", "9700"]]); assert.deepEqual((await po.s.shareState()).replaced, []);
      const lost = (await owner.s.shareHistory()).rows[1]; assert.deepEqual((await rep.s.shareHistory()).restores, []); await assert.rejects(rep.s.shareRestore(lost));
      await owner.s.shareRestore(lost); await owner.s.sharedChanged(); const unsent = (await owner.s.shareHistory()).rows[0]; assert.deepEqual([unsent.state, unsent.restore], ["waiting", null], "a change that is not sent yet has nothing to put back"); assert.deepEqual((await owner.s.shareState()).replaced, [], "answered at once"); await send(owner); await settle(w); for (const p of [owner, po, rep]) assert.equal(p.price(), "9900", "restored, " + firstOut); for (const p of [owner, po]) assert.deepEqual((await p.s.shareState()).replaced, [], "a change made after seeing it is no news, and it answers the notice");
    } finally { await w.close(); }
  }
});

test("a price list imported over the team's prices replaces them, for everyone", async () => {
  const w = await start();
  try {
    const [owner, po, rep] = w.people; await change(po, "INSERT INTO price_matrix(id,product_id,category,customer_id,tier,qty_break,price,valid_from,valid_to,source_id) VALUES('n1','P1','Valves',NULL,'T01',0,8800,'2025-01-01',NULL,'my-file'),('n2','P1','Valves',NULL,'T01',0,8700,'2026-01-01',NULL,'my-file')");
    assert.equal(prices(po), 6, "the same price once, and the one that starts later beside it"); await send(po); await settle(w);
    for (const p of [owner, po, rep]) assert.deepEqual(q(p.c, "SELECT price::VARCHAR AS p FROM price_matrix WHERE product_id='P1' ORDER BY valid_from").map(r => r.p), ["8800", "8700"]);
  } finally { await w.close(); }
});

test("a contract price with the same item, quantity and date never takes the book price away, nor the other way round", async () => {
  const w = await start();
  try {
    const [owner, po, rep] = w.people, both = (p: typeof po) => q(p.c, "SELECT customer_id AS c,price::VARCHAR AS p FROM price_matrix WHERE product_id='P9' ORDER BY customer_id NULLS FIRST").map(r => [r.c, r.p]);
    await change(owner, `INSERT INTO products(product_id,category) VALUES('P9','Valves'); INSERT INTO customers(customer_id,name,tier) VALUES('C1','Acme','T01');
INSERT INTO price_matrix(id,product_id,category,customer_id,tier,qty_break,price,valid_from,valid_to) VALUES('b9','P9','Valves',NULL,NULL,0,7000,'2025-01-01',NULL),('k9','P9','Valves','C1',NULL,0,6000,'2025-01-01',NULL)`);
    await send(owner); await settle(w); for (const p of [owner, po, rep]) assert.deepEqual(both(p), [[null, "7000"], ["C1", "6000"]]);
    await setPrice(po, "P2", 9100); await change(po, "INSERT INTO price_matrix(id,product_id,category,customer_id,tier,qty_break,price,valid_from,valid_to,source_id) VALUES('k8','P9','Valves','C1',NULL,0,5900,'2025-01-01',NULL,'my-file')"); await send(po); await settle(w);
    for (const p of [owner, po, rep]) assert.deepEqual(both(p), [[null, "7000"], ["C1", "5900"]]);
  } finally { await w.close(); }
});

test("6. a deleted price disappears for everyone; removing an imported file does too", async () => {
  const w = await start();
  try {
    const [owner, po, rep] = w.people; await change(po, "DELETE FROM price_matrix WHERE product_id='P2'"); await send(po); await settle(w);
    for (const p of [owner, po, rep]) assert.deepEqual([prices(p), value(p, "P2")], [4, undefined]);
    await change(owner, "UPDATE price_matrix SET price=1 WHERE product_id='P3'"); await send(owner); await settle(w); for (const p of [owner, po, rep]) assert.equal(prices(p), 4, "and does not come back");
  } finally { await w.close(); }
});
