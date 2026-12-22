// PR 3.2b: a Sales Rep's computer is told whether the team has a cost for an item, never the amount, so a good price needs no approval.
import test from "node:test";
import assert from "node:assert/strict";
import { duckdbConnection } from "./helpers/duckdb-node";
import { schemaSql, tablesFor, SCHEMA_VERSION } from "../lib/vault/schema";
import { applyPack, PACK_IDS, PACKS, readPack, scanPack, type PackData } from "../lib/sharing/packs";
import { applyDelta, checkDelta, diffPack, packDigest, toData, toRows, type DeltaData } from "../lib/sharing/delta";
import { needsApproval } from "../lib/quotes/quotes";
import { VaultService } from "../lib/vault/service";
import { dispatch } from "../lib/vault/dispatch";
import { VaultError, type Request } from "../lib/vault/protocol";
import type { Engine } from "../lib/vault/engine";
import type { QuoteSummary, QuoteView } from "../lib/quotes/quotes";

const COST = "7654";
type Conn = Awaited<ReturnType<typeof duckdbConnection>>;
const engine = (c: Conn) => ({ conn: { query: async (sql: string) => c.query(sql) } }) as unknown as Engine;
async function fresh() {
  const c = await duckdbConnection();
  for (const table of [...tablesFor(SCHEMA_VERSION)].reverse()) c.query(`DROP TABLE IF EXISTS ${table}`);
  c.query(schemaSql(SCHEMA_VERSION));
  c.query(`INSERT INTO vault_meta(id,schema_version,tier,scope,audit_tip,audit_count,pricing_revision) VALUES(1,${SCHEMA_VERSION},'professional','unit','tip',0,0);`);
  return c;
}
/** What the Owner's vault sends to a rep: the packs without cost. P2 has no cost anywhere. */
async function sent(change = "") {
  const c = await fresh();
  try {
    c.query(`INSERT INTO products(product_id,description,category,uom,current_cost,list_price) VALUES('P1','Ball valve','Valves','EA',${COST},12000),('P2','Gate valve','Valves','EA',NULL,12000);
INSERT INTO customers(customer_id,name,tier) VALUES('C1','Acme','T01');
INSERT INTO price_guardrails(id,scope,start,target,floor,tier,category) VALUES('g1','unit_price',11000,10000,8000,'T01','Valves');
INSERT INTO price_matrix(id,product_id,category,customer_id,tier,qty_break,price,valid_from,valid_to) VALUES('m1','P1','Valves',NULL,'T01',0,10500,'2025-01-01',NULL);${change}`);
    return Object.fromEntries(await Promise.all((["items", "customers", "book", "guards"] as const).map(async p => [p, await readPack(engine(c), p)]))) as Record<"items" | "customers" | "book" | "guards", PackData>;
  } finally { c.close(); }
}
async function seat(packs: Awaited<ReturnType<typeof sent>>) {
  const c = await fresh();
  c.query("INSERT INTO pricing_settings VALUES(1,'po','Pat Owner',7); INSERT INTO role_assignments VALUES('rep','rep','sales_rep','po','2025-01-01'),('sm','sm','sales_manager','po','2025-01-01')");
  for (const p of ["items", "customers", "book", "guards"] as const) await applyPack(engine(c), p, packs[p]);
  const as = (userId: string) => {
    const s = new VaultService(() => undefined) as unknown as Record<string, unknown>;
    s.engine = engine(c); s.identity = { userId, tenantId: "t" }; s.licence = { tier: "professional", assert() {}, guard() {}, view: () => null, claims: { tier: "professional" } };
    s.writable = async () => s.engine; s.save = async () => undefined; s.touch = () => undefined; s.sharedGuard = async () => undefined;
    return <A extends Request["action"], T = QuoteView>(action: A, data: Extract<Request, { action: A }>["data"]) => dispatch(s as unknown as VaultService, { id: "1", action, data } as Request, { signal: () => new AbortController().signal, progress: () => undefined }) as unknown as Promise<T>;
  };
  return { c, rep: as("rep"), sm: as("sm") };
}
const quote = async (call: Awaited<ReturnType<typeof seat>>["rep"], productId: string, unitCents: string) => call("quoteLines", { id: (await call("quoteCreate", { customerId: "C1" })).id, lines: [{ productId, quantity: "1", unitCents }] });
const refused = (c: string) => (e: unknown) => e instanceof VaultError && e.code === c;
/** The item list as the version before this one sent it. */
const older = (d: PackData): PackData => d.map(p => ({ ...p, columns: p.columns.slice(0, -1), rows: p.rows.map(r => r.slice(0, -1)) }));

test("on a rep's computer a good price goes through; a low price and an item with no cost still need approval", async () => {
  const { c, rep, sm } = await seat(await sent());
  try {
    assert.deepEqual(c.query("SELECT product_id,current_cost,cost_on_file FROM products ORDER BY 1").toArray().map(r => ({ ...r })), [{ product_id: "P1", current_cost: null, cost_on_file: true }, { product_id: "P2", current_cost: null, cost_on_file: false }]);
    const good = await quote(rep, "P1", "10500"); assert.deepEqual([good.worst, good.needsApproval, good.warnings], ["green", false, []]);
    assert.equal((await rep<"quoteList", QuoteSummary[]>("quoteList", {}))[0].worst, "green", "the list agrees with the quote");
    assert.ok(!/cost|margin/i.test(JSON.stringify([good.lines, good.changes])), "decision 16"); assert.equal((await rep("quoteSubmit", { id: good.id, reason: null })).status, "submitted");
    const low = await quote(rep, "P1", "7900"); assert.equal(low.needsApproval, true); await assert.rejects(rep("quoteSubmit", { id: low.id, reason: null }), refused("QUOTE")); assert.equal((await rep("quoteSubmit", { id: low.id, reason: "Match" })).status, "pending");
    const none = await quote(rep, "P2", "12000"); assert.equal(none.needsApproval, true, "nobody has a cost for this item"); await assert.rejects(rep("quoteSubmit", { id: none.id, reason: null }), refused("QUOTE"));
    // Someone who may see costs is compared with the cost itself, so a yes is not enough for them.
    assert.equal((await quote(sm, "P1", "10500")).needsApproval, true); assert.equal(needsApproval("green", BigInt(10500), "10500", null, true, true), "red");
  } finally { c.close(); }
});

test("only yes or no travels: the amount changes nothing in the item list, and no other value fits", async () => {
  const items = (await sent()).items, flag = PACKS.items.parts[0].columns.at(-1)!;
  assert.deepEqual([flag.name, flag.type], ["cost_on_file", "flag"]); assert.deepEqual(items[0].rows.map(r => r.at(-1)), ["true", "false"]); assert.ok(!JSON.stringify(items).includes(COST));
  assert.deepEqual((await sent("UPDATE products SET current_cost=9999 WHERE product_id='P1'")).items, items, "a new amount sends a rep nothing");
  for (const v of [COST, "1", "0", "TRUE", "", null, true]) assert.throws(() => scanPack("items", [{ ...items[0], rows: [[...items[0].rows[0].slice(0, -1), v as string]] }]), refused("SHARE"), String(v));
  assert.deepEqual(PACK_IDS.filter(p => !PACKS[p].cost).flatMap(p => PACKS[p].parts.flatMap(x => x.columns.filter(k => k.type === "flag").map(k => `${p}.${k.name}`))), ["items.cost_on_file"]);
});

test("a copy from the version before is still taken, and leaves the old rule in place until a new one arrives", async () => {
  const now = await sent(), { c, rep } = await seat({ ...now, items: older(now.items) });
  try {
    const v = await quote(rep, "P1", "10500"); assert.equal(v.needsApproval, true, "not known, so approval as before");
    await applyPack(engine(c), "items", now.items); assert.equal((await quote(rep, "P1", "10500")).needsApproval, false);
    const open = await rep("quoteGet", { id: v.id }); assert.deepEqual(open.changes, [], "an open quote is not held up by it"); assert.equal((await rep("quoteLines", { id: v.id, lines: [{ productId: "P1", quantity: "1", unitCents: "10500" }] })).needsApproval, false);
    await applyPack(engine(c), "items", older(now.items)); assert.equal((await quote(rep, "P1", "10500")).needsApproval, false, "an older copy does not take the answer away");
    assert.throws(() => scanPack("items", [{ ...now.items[0], columns: now.items[0].columns.slice(0, 5), rows: now.items[0].rows.map(r => r.slice(0, 5)) }]), refused("SHARE"));
    assert.throws(() => scanPack("items", [{ ...now.items[0], columns: older(now.items)[0].columns }]), refused("SHARE"), "rows and columns must agree");
  } finally { c.close(); }
});

test("the first update after the upgrade replaces every item, and updates between equal versions still work", async () => {
  const now = (await sent()).items, was = older(now), before = toRows("items", was), after = toRows("items", now);
  assert.deepEqual(toData("items", before)[0].columns.length, 6); scanPack("items", toData("items", before)); scanPack("items", toData("items", after));
  const apply = async (from: typeof before, to: typeof before) => { const { size, total, ...d } = await diffPack("items", from, to, "1"); void total; return { size, rows: await applyDelta("items", from, checkDelta("items", JSON.parse(JSON.stringify(d)) as DeltaData)) }; };
  const up = await apply(before, after); assert.equal(up.size, 2); assert.equal(await packDigest("items", up.rows), await packDigest("items", after));
  const changed = toRows("items", [{ ...now[0], rows: [[...now[0].rows[0].slice(0, -1), "false"], now[0].rows[1]] }]); assert.equal((await apply(after, changed)).size, 1);
});
