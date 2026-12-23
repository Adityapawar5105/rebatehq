// Sharing programme PR 3.5, cases 7 to 11 and 13: people who are away, lines that fail, computers with a wrong clock, and two open vaults with
// nothing to say.
import test from "node:test";
import assert from "node:assert/strict";
import { change, count, history, prices, send, sentCount, setPrice, settle, start, value } from "./helpers/two-publishers";
import { due } from "./helpers/send-workspace";

test("7. an edit typed offline yesterday goes out, but not over a price changed after it", async () => {
  const w = await start();
  try {
    const [owner, po, rep] = w.people; po.s.clock = () => Date.now() - 86_400_000; await setPrice(po, "P1", 9900); await setPrice(po, "P3", 9300); po.s.clock = () => Date.now();
    await setPrice(owner, "P1", 9700); await setPrice(owner, "P2", 9200); await send(owner); await send(po); await settle(w);
    for (const p of [owner, po, rep]) assert.deepEqual(["P1", "P2", "P3"].map(x => value(p, x)), ["9700", "9200", "9300"]);
    for (const p of [owner, po, rep]) assert.deepEqual(history(p).filter(h => ["9900", "9700"].includes(String(h.after))).map(h => [h.by, h.before, h.after]), [[po.actor.userId, "10500", "9900"], [owner.actor.userId, "10500", "9700"]], "the offline price is in everyone's history");
  } finally { await w.close(); }
});

test("8. while the team's newest copy cannot be received, nothing is sent, and the edit goes out once it can", async () => {
  const w = await start();
  try {
    const [owner, po, rep] = w.people; await setPrice(owner, "P2", 9200); await send(owner); await w.damage("book"); await setPrice(po, "P3", 9300); const before = (await w.versions("book")).at(-1)!.v;
    await send(po); assert.equal((await w.versions("book")).at(-1)!.v, before, "a damaged copy"); assert.equal(value(po, "P3"), "9300"); assert.equal(count(po, "shared_edits", "kind<>'kept'"), 1); assert.ok(po.s.republishAt > 0, "it is tried again by itself");
    await owner.tick(); po.s.republishAt = 1; await po.tick(); await settle(w); // the Owner's computer answers the request with a fresh copy
    for (const p of [owner, po, rep]) assert.deepEqual([value(p, "P2"), value(p, "P3")], ["9200", "9300"]);
    await setPrice(owner, "P4", 9400); await send(owner); await setPrice(po, "P5", 9500); w.net.down = true; await send(po); w.net.down = false;
    const real = po.s.takeIn; po.s.takeIn = async () => { const { VaultError } = await import("../lib/vault/protocol"); throw new VaultError("LICENCE", "full"); }; const n = (await w.versions("book")).at(-1)!.v; due(po.s); po.s.publishDueAt = 1; await po.tick(); assert.equal((await w.versions("book")).at(-1)!.v, n, "over this vault's capacity");
    po.s.takeIn = real; po.s.capacityRefused.clear(); po.s.publishDueAt = 1; await po.tick(); await settle(w); for (const p of [owner, po, rep]) assert.deepEqual([value(p, "P4"), value(p, "P5")], ["9400", "9500"]);
  } finally { await w.close(); }
});

test("9. a version that arrives between receiving and sending is received first; no full copy goes over it", async () => {
  const w = await start();
  try {
    const [owner, po, rep] = w.people, open = po.s.relaySession; let moved = 0;
    po.s.relaySession = async (signal: AbortSignal) => { const s = await open(signal), publish = s.packPublish.bind(s); s.packPublish = async (...a: any[]) => { if (!moved++) { await setPrice(owner, "P2", 9200); await send(owner); } return publish(...a as [any, any]); }; return s; };
    await setPrice(po, "P1", 9900); const was = (await w.versions("book")).at(-1)!.v; await send(po); assert.ok(moved > 1, "it tried again"); po.s.relaySession = open;
    assert.deepEqual((await w.versions("book")).filter(v => v.v > was).map(v => [v.kind, v.d]), [["delta", owner.actor.deviceId], ["delta", po.actor.deviceId]]); await settle(w);
    for (const p of [owner, po, rep]) assert.deepEqual([value(p, "P1"), value(p, "P2")], ["9900", "9200"]);
  } finally { await w.close(); }
});

test("10. locking with an edit waiting follows the same rules; without a network it goes out after the next unlock", async () => {
  const w = await start();
  try {
    const [owner, po, rep] = w.people, engine = po.s.engine, dispose = po.s.dispose; po.s.status = async () => ({}); po.s.closeMemory = undefined; po.s.dispose = async () => undefined;
    await setPrice(owner, "P2", 9200); await send(owner); await setPrice(po, "P1", 9900); await po.s.lock(); po.s.engine = engine; await settle(w);
    for (const p of [owner, rep]) assert.deepEqual([value(p, "P1"), value(p, "P2")], ["9900", "9200"], "the lock received first, then sent");
    await setPrice(owner, "P2", 9100); await send(owner); await setPrice(po, "P3", 9300); w.net.down = true; await po.s.lock(); w.net.down = false; po.s.engine = engine; po.s.dispose = dispose; po.s.publishDueAt = 0; po.s.republishAt = 0;
    assert.equal(await po.s.findUnsent(), true); await send(po); await settle(w); for (const p of [owner, po, rep]) assert.deepEqual([value(p, "P2"), value(p, "P3")], ["9100", "9300"]);
  } finally { await w.close(); }
});

test("11. two open vaults with nothing new send nothing, also after an item the team removed stays in one of them", async () => {
  const w = await start();
  try {
    const [owner, po] = w.people, ticks = async () => { for (let i = 0; i < 10; i++) { await owner.tick(); await po.tick(); } };
    let n = await sentCount(w); await ticks(); assert.equal(await sentCount(w), n);
    for (const p of [owner, po]) assert.equal(await p.s.findUnsent(), false, "nor after an unlock");
    // Different vaults give the same price different IDs; that is no difference either.
    owner.c.query("UPDATE price_matrix SET id='other-'||id"); await change(owner, "SELECT 1"); await send(owner); assert.equal(await sentCount(w), n);
    // The Owner removes an item that the Pricing Owner's vault keeps for its sales lines.
    await change(owner, "DELETE FROM price_matrix WHERE product_id='P5'; DELETE FROM products WHERE product_id='P5'"); await send(owner); await settle(w); assert.equal(prices(po), 4); assert.equal(count(po, "products", "product_id='P5'"), 1);
    n = await sentCount(w); await ticks(); await setPrice(po, "P2", 9000); await send(po); await settle(w); assert.equal(await sentCount(w), n + 1, "one price, one version"); assert.equal(count(owner, "products", "product_id='P5'"), 0, "the removed item is not sent back");
  } finally { await w.close(); }
});

test("13. a computer whose clock is two hours fast does not win over a later edit, whether or not the server's time is known yet", async () => {
  for (const known of [true, false]) {
    const w = await start();
    try {
      const [owner, po, rep] = w.people; owner.s.clock = () => Date.now() + 7_200_000; if (known) await owner.tick(); else owner.s.clockAhead = null;
      await setPrice(owner, "P1", 9900); await new Promise(r => setTimeout(r, 20)); await setPrice(po, "P1", 9700); await send(owner); await send(po); await settle(w);
      for (const p of [owner, po, rep]) assert.equal(p.price(), "9700", String(known)); assert.ok(history(rep).every(h => h.at <= Date.now() + 1000), "no time in the future");
    } finally { await w.close(); }
  }
});
