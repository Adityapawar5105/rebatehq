// Sharing programme PR 3.5, case 12 and the traps around it: cost stays with the roles that may see it, a vault from the version before
// repairs a wiped workspace, and nothing that goes missing by itself is taken for a deletion.
import test from "node:test";
import assert from "node:assert/strict";
import { rows as q } from "./helpers/duckdb-node";
import { change, count, history, prices, send, sentCount, setPrice, settle, start, value } from "./helpers/two-publishers";
import { stored } from "./helpers/send-workspace";
import { assertNoRelayPlaintext, scanRelayDatabase } from "../scripts/relay-privacy-scan.mjs";

const COST = "432198";
const all = (p: any) => ["shared_pack_rows", "shared_edits", "shared_changes", "products", "vendor_costs", "price_guardrails"].map(t => JSON.stringify(q(p.c, `SELECT * FROM ${t}`), (_k, v) => typeof v === "bigint" ? String(v) : v)).join("\n");

test("12. cost and its history reach only roles that may see cost, and a lowered Pricing Owner loses both", async () => {
  const w = await start(["owner", "pricing_owner", "sales_rep"]);
  try {
    const [owner, po, rep] = w.people; await change(owner, `UPDATE products SET current_cost=${COST} WHERE product_id='P2'`); await send(owner); await settle(w);
    assert.equal(Number(q(po.c, "SELECT current_cost AS c FROM products WHERE product_id='P2'")[0].c), Number(COST)); assert.deepEqual(history(po, "cost", 4).map(h => h.kind), ["edit"]); assert.ok(!all(rep).includes(COST));
    const seen = async (p: typeof rep) => JSON.stringify([await p.s.shareHistory(), await p.s.shareState()]); assert.ok((await seen(po)).includes(COST)); assert.ok(!(await seen(rep)).includes(COST)); assert.ok(!(await seen(rep)).includes('"cost'));
    await assert.rejects(rep.s.shareRestore((await owner.s.shareHistory()).rows.find((r: any) => r.pack === "cost")), (e: any) => e.code === "FORBIDDEN");
    await change(po, "UPDATE products SET current_cost=555444 WHERE product_id='P3'"); // typed, but not sent before the role changes
    await owner.s.gridChange([{ kind: "role", userId: po.actor.userId, role: "sales_rep" }]); await owner.tick(); await settle(w);
    for (const secret of [COST, "555444", "4321"]) assert.ok(!all(po).includes(secret), secret); assert.equal(count(po, "products", "current_cost IS NOT NULL"), 0); assert.equal(prices(po), 5);
    assert.equal(count(owner, "products", "current_cost IS NOT NULL"), 5, "the team keeps its costs");
    const n = await sentCount(w); await setPrice(po, "P1", 1); await send(po); await settle(w); assert.equal(await sentCount(w), n, "a rep sends nothing"); assert.equal(rep.price(), "10500");
  } finally { await w.close(); }
});

test("an Owner who looks at the app as a Sales Rep keeps every cost, here and for the team", async () => {
  const w = await start();
  try {
    const [owner, po] = w.people; owner.s.viewAs = "sales_rep"; owner.s.accessCache = null; await setPrice(po, "P1", 9900); await send(po); for (let i = 0; i < 3; i++) await owner.tick(); owner.s.viewAs = null; owner.s.accessCache = null; await send(owner); await settle(w);
    for (const p of [owner, po]) assert.equal(count(p, "products", "current_cost IS NOT NULL"), 5); assert.equal(owner.price(), "9900");
  } finally { await w.close(); }
});

test("a price that is gone without anyone deleting it stops that pack; either answer works", async () => {
  const w = await start();
  try {
    const [owner, po, rep] = w.people; po.c.query("DELETE FROM price_matrix WHERE product_id IN ('P4','P5')"); assert.equal(await po.s.findUnsent(), false);
    const n = await sentCount(w); await send(po); assert.equal(await sentCount(w), n); assert.deepEqual((await po.s.shareState()).missing, [{ pack: "book", rows: 2 }]); assert.equal(prices(rep), 5);
    po.s.viewAs = "sales_rep"; po.s.accessCache = null; await assert.rejects(po.s.shareMissing("book", "remove"), (e: any) => e.code === "FORBIDDEN", "it needs the right to change prices"); po.s.viewAs = null; po.s.accessCache = null; po.s.requireOwnerNamed = async () => undefined;
    await po.s.shareMissing("book", "back"); assert.equal(prices(po), 5); assert.deepEqual((await po.s.shareState()).missing, []); await send(po); assert.equal(await sentCount(w), n);
    po.c.query("DELETE FROM price_matrix WHERE product_id='P5'"); await po.s.findUnsent(); await po.s.shareMissing("book", "remove"); await send(po); await settle(w); for (const p of [owner, po, rep]) assert.equal(prices(p), 4);
  } finally { await w.close(); }
});

test("items arrive but the cost copy fails: no item is reported as having no cost", async () => {
  const w = await start();
  try {
    const [owner, po, rep] = w.people; await change(owner, "UPDATE products SET description='Changed',current_cost=1 WHERE product_id='P2'"); await send(owner); await w.damage("cost");
    await change(po, "UPDATE products SET description='Mine' WHERE product_id='P3'"); await send(po); await settle(w); assert.equal(count(rep, "products", "cost_on_file"), 5); await settle(w);
    for (const p of [owner, po, rep]) assert.equal(count(p, "products", "description IN ('Mine','Changed')"), 2);
  } finally { await w.close(); }
});

test("a workspace that was wiped before this version is repaired by the Owner's vault, which still has the prices", async () => {
  const w = await start();
  try {
    const [owner, po, rep] = w.people;
    // As the version before left it: the Pricing Owner's empty vault sent a full copy, and the Owner's vault never took anything in.
    const s = po.session(); await s.sync(); await s.packPublish("book", [{ part: 0, columns: ["id", "product_id", "category", "tier", "qty_break", "price", "valid_from", "valid_to"], rows: [] }]);
    owner.c.query("UPDATE shared_published SET merged=NULL"); await rep.sync(); assert.equal(prices(rep), 0);
    await owner.tick(); assert.equal(prices(owner), 5, "nothing is deleted here"); await send(owner); await rep.sync(); assert.equal(prices(rep), 5);
  } finally { await w.close(); }
});

const BASE = ["id", "product_id", "category", "tier", "qty_break", "price", "valid_from", "valid_to"], row = (n: number, cents: number) => ["m" + n, "P" + n, "Valves", "T01", "0.0000", String(cents), "2025-01-01", null];
test("the update day: copies from the version before are read, a waiting edit from it arrives, and no row is lost", async () => {
  const w = await start();
  try {
    const [owner, po, rep] = w.people, s = owner.session(); await s.sync();
    // The server holds a full copy as the version before made it: the pack's own columns, no edit times and no history. Every vault read it then.
    const v = await s.packPublish("book", [{ part: 0, columns: BASE, rows: [1, 2, 3, 4, 5].map(n => row(n, n === 2 ? 8000 : 10500)) }]);
    q(owner.c, "UPDATE price_matrix SET price=8000 WHERE product_id='P2'"); await rep.sync();
    const forget = stored(po.c); delete forget.packApplied?.book; delete forget.packHeads?.book; po.c.query(`UPDATE relay_state SET payload='${JSON.stringify(forget).replace(/'/g, "''")}'; DELETE FROM shared_books WHERE pack='book'`);
    for (const p of [owner, po]) p.c.query(`DELETE FROM shared_pack_rows WHERE pack='book'; DELETE FROM shared_edits; DELETE FROM shared_published WHERE pack='book'`);
    const delta = await import("../lib/sharing/delta"), old = delta.toRows("book", [{ part: 0, columns: BASE, rows: [1, 2, 3, 4, 5].map(n => row(n, n === 2 ? 8000 : 10500)) }]);
    for (const [k, r] of old[0]) owner.c.query(`INSERT INTO shared_pack_rows VALUES('book',0,'${k.replace(/'/g, "''")}','${r.replace(/'/g, "''")}')`);
    owner.c.query(`INSERT INTO shared_published(pack,epoch,version,hash,snapshot_version,snapshot_at,deltas_since,merged) VALUES('book','','${v.version}','${v.hash}','${v.version}','2026-12-01T00:00:00.000Z',0,NULL)`);
    // Typed in the old version and not sent; and the Pricing Owner, whose vault never received, still has the older price of P2.
    q(owner.c, "UPDATE price_matrix SET price=9900 WHERE product_id='P1'"); q(po.c, "UPDATE price_matrix SET source_id=NULL");
    await owner.tick(); await owner.s.sharedChanged(); await send(owner); await settle(w); await setPrice(po, "P3", 7700); await send(po); await settle(w);
    for (const p of [owner, po, rep]) { assert.equal(prices(p), 5); assert.deepEqual(["P1", "P2", "P3"].map(id => value(p, id)), ["9900", "8000", "7700"]); }
  } finally { await w.close(); }
});

test("14. no edit time, name, old value or new value is readable on the server or in anything that is sent", async () => {
  const w = await start();
  try {
    const [, po, rep] = w.people, NAME = "Zephyrine Quillfeather", OLD = "918273645", NEW = "817263549";
    q(po.c, `UPDATE role_assignments SET display_name='${NAME}' WHERE user_id='${po.actor.userId}'`);
    await setPrice(po, "P1", Number(OLD)); await send(po); await settle(w); await setPrice(po, "P1", Number(NEW)); await send(po); await settle(w); assert.equal(rep.price(), NEW);
    const got = q(rep.c, "SELECT row_json FROM shared_pack_rows WHERE pack='book' AND part=2").map(r => String(r.row_json)), last = got.map(r => JSON.parse(r)).find(r => r[9]?.includes(NEW))!;
    for (const x of [NAME, OLD, NEW]) assert.ok(got.join().includes(x), "the rep has it: " + x);
    const at = Number(last[3]), secrets = [NAME, "Zephyrine", OLD, NEW, String(at), new Date(at).toISOString()];
    assert.ok(w.bodies.length > 3 && w.objects.size > 0); assertNoRelayPlaintext(w.bodies, secrets, "bodies");
    for (const [path, bytes] of w.objects) assertNoRelayPlaintext([path, bytes, Buffer.from(bytes).toString("latin1")], secrets, "storage");
    await scanRelayDatabase(w.db, w.tenantId, secrets, ["relay_device_key", "relay_epoch", "relay_pack_wrap", "relay_pack_version"]);
    assert.throws(() => assertNoRelayPlaintext(last, secrets), /Private fixture content/, "the scan finds what is there");
  } finally { await w.close(); }
});

test("a full copy right after the version held here cannot bring a new history line in someone else's name", async () => {
  const w = await start();
  try {
    const [owner, po, rep] = w.people, delta = await import("../lib/sharing/delta"), team = await import("../lib/vault/team-copy"); await setPrice(owner, "P1", 9900); await send(owner); await settle(w);
    const s = po.session(); await s.sync(); const rows = await team.packRows(po.s.engine as never, "book"), data = delta.toData("book", rows), mine = data[2].rows[0], forged = [...mine]; forged[0] = crypto.randomUUID(); forged[6] = "Olive";
    data[2].rows.push(forged); assert.equal(mine[5], owner.actor.userId); await s.packPublish("book", data);
    const before = history(rep).length; await rep.sync(); assert.equal(history(rep).length, before); assert.equal(value(rep, "P1"), "9900");
  } finally { await w.close(); }
});
