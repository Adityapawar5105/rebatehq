// Sharing programme PR 3.2: a price or floor that changes while a quote is open never re-prices it silently and never slips past the floor.
import test from "node:test";
import assert from "node:assert/strict";
import { duckdbConnection } from "./helpers/duckdb-node";
import { schemaSql, tablesFor, SCHEMA_VERSION } from "../lib/vault/schema";
import { VaultService } from "../lib/vault/service";
import { dispatch } from "../lib/vault/dispatch";
import { VaultError, type Request } from "../lib/vault/protocol";
import { plainText } from "../lib/i18n/core";
import type { QuoteView } from "../lib/quotes/quotes";

const COST = "4321";
async function vault() {
  const c = await duckdbConnection();
  for (const table of [...tablesFor(SCHEMA_VERSION)].reverse()) c.query(`DROP TABLE IF EXISTS ${table}`);
  c.query(schemaSql(SCHEMA_VERSION));
  c.query(`INSERT INTO vault_meta(id,schema_version,tier,scope,audit_tip,audit_count,pricing_revision) VALUES(1,${SCHEMA_VERSION},'professional','unit','tip',0,0);
INSERT INTO pricing_settings VALUES(1,'po','Pat Owner',7);
INSERT INTO role_assignments VALUES ('rep','rep','sales_rep','po','2025-01-01'),('po','po','pricing_owner','po','2025-01-01');
INSERT INTO products(product_id,description,category,uom,current_cost,list_price) VALUES('P1','Ball valve','Valves','EA',${COST},12000),('P2','Gate valve','Valves','EA',${COST},9000),('P3','Hose','Hoses','EA',100,500);
INSERT INTO customers(customer_id,name,tier) VALUES('C1','Acme','T01'),('C3','Corex','T01');
INSERT INTO price_guardrails(id,scope,start,target,floor,tier,category) VALUES('g1','unit_price',11000,9000,8000,'T01','Valves');
INSERT INTO price_matrix(id,product_id,category,customer_id,tier,qty_break,price,valid_from,valid_to) VALUES
 ('m1','P1','Valves',NULL,'T01',0,10500,'2025-01-01',NULL),('m2','P1','Valves',NULL,'T01',100,9900,'2025-01-01',NULL),('m3','P1','Valves','C3',NULL,0,10200,'2025-01-01',NULL);`);
  const as = (userId: string) => {
    const s = new VaultService(() => undefined) as unknown as Record<string, unknown>;
    s.engine = { conn: { query: async (sql: string) => c.query(sql) } }; s.identity = { userId, tenantId: "t" };
    s.licence = { tier: "professional", assert() {}, guard() {}, view: () => null, claims: { tier: "professional" } };
    s.writable = async () => s.engine; s.save = async () => undefined; s.touch = () => undefined;
    return <A extends Request["action"]>(action: A, data: Extract<Request, { action: A }>["data"]) =>
      dispatch(s as unknown as VaultService, { id: "1", action, data } as Request, { signal: () => new AbortController().signal, progress: () => undefined }) as unknown as Promise<QuoteView>;
  };
  return { c, rep: as("rep"), po: as("po") };
}
const draft = async (call: Awaited<ReturnType<typeof vault>>["rep"], lines: { productId: string; quantity: string; unitCents?: string | null }[], customerId = "C1") =>
  call("quoteLines", { id: (await call("quoteCreate", { customerId })).id, lines });
const as = (v: QuoteView) => v.lines.map(l => ({ productId: l.productId, quantity: l.quantity.replace(/\.0+$/, ""), unitCents: l.unitCents }));
const unit = (v: QuoteView) => v.lines.map(l => l.unitCents);
const waits = (e: unknown) => e instanceof VaultError && e.code === "QUOTE" && /changed since you last saved/.test(plainText(e.message));

test("a new book price: nothing moves by itself, and the two choices do what they say", async () => {
  const { c, rep } = await vault();
  try {
    const saved = await draft(rep, [{ productId: "P1", quantity: "10" }, { productId: "P1", quantity: "5", unitCents: "9800" }, { productId: "P3", quantity: "1" }]);
    assert.deepEqual(saved.changes, [], "a quote just saved has nothing to answer");
    c.query("UPDATE price_matrix SET price=11200 WHERE id='m1'");
    const open = await rep("quoteGet", { id: saved.id });
    assert.deepEqual(unit(open), ["10500", "9800", "500"], "the saved prices stand"); assert.equal(open.totalCents, saved.totalCents);
    assert.deepEqual(open.changes.map(x => [x.lineNo, x.bookWas, x.bookNow, x.limits, x.gone]), [[1, "10500", "11200", false, false], [2, "10500", "11200", false, false]]);
    // Without an answer nothing is saved or sent, whatever the page does.
    await assert.rejects(rep("quoteSubmit", { id: saved.id, reason: "Because" }), waits);
    await assert.rejects(rep("quoteLines", { id: saved.id, lines: as(open) }), waits);
    await assert.rejects(rep("quoteLines", { id: saved.id, lines: [...as(open), { productId: "P2", quantity: "1" }] }), waits, "adding a line must not hide the change");
    await assert.rejects(rep("quoteLines", { id: saved.id, lines: as(open), choice: "yes" as never }), (e: unknown) => e instanceof VaultError && e.code === "QUOTE");
    assert.deepEqual((await rep("quoteGet", { id: saved.id })).changes.length, 2, "still waiting"); assert.equal((await rep("quoteGet", { id: saved.id })).status, "draft");
    const moved = await rep("quoteLines", { id: saved.id, lines: as(open), choice: "update" });
    assert.deepEqual(unit(moved), ["11200", "9800", "500"], "only the line at the old book price follows"); assert.deepEqual(moved.changes, []);
    c.query("UPDATE price_matrix SET price=11500 WHERE id='m1'");
    const kept = await rep("quoteLines", { id: saved.id, lines: as(moved), choice: "keep" });
    assert.deepEqual(unit(kept), ["11200", "9800", "500"]); assert.equal(kept.lines[0].bookCents, "11500"); assert.deepEqual(kept.changes, []);
    assert.equal((await rep("quoteSubmit", { id: saved.id, reason: null })).status, "submitted");
    c.query("UPDATE price_matrix SET price=11900 WHERE id='m1'");
    assert.deepEqual((await rep("quoteGet", { id: saved.id })).changes, [], "a sent quote is not asked about");
  } finally { c.close(); }
});

test("a raised floor holds for both choices", async () => {
  for (const choice of ["update", "keep"] as const) {
    const { c, rep } = await vault();
    try {
      const saved = await draft(rep, [{ productId: "P1", quantity: "1", unitCents: "9200" }]); assert.equal(saved.worst, "green");
      c.query("UPDATE price_guardrails SET floor=9500, target=10000 WHERE id='g1'");
      const open = await rep("quoteGet", { id: saved.id });
      assert.deepEqual([open.changes[0].limits, open.changes[0].approvalNow, open.changes[0].bookNow], [true, true, "10500"]);
      await assert.rejects(rep("quoteSubmit", { id: saved.id, reason: null }), waits, "the zone saved before the floor rose must not send the quote");
      const chosen = await rep("quoteLines", { id: saved.id, lines: as(open), choice });
      assert.deepEqual(unit(chosen), ["9200"]); assert.equal(chosen.lines[0].guard, "red"); assert.equal(chosen.needsApproval, true);
      await assert.rejects(rep("quoteSubmit", { id: saved.id, reason: null }), (e: unknown) => e instanceof VaultError && !waits(e), "a reason is needed");
      assert.equal((await rep("quoteSubmit", { id: saved.id, reason: "Match" })).status, "pending", "and approval");
    } finally { c.close(); }
  }
});

test("a book price that is gone never becomes zero, and a removed item or customer does not lock the quote", async () => {
  const { c, rep } = await vault();
  try {
    const saved = await draft(rep, [{ productId: "P3", quantity: "2" }, { productId: "P1", quantity: "1" }, { productId: "P2", quantity: "1" }]);
    c.query("UPDATE products SET list_price=NULL WHERE product_id='P3'");
    let open = await rep("quoteGet", { id: saved.id }); assert.deepEqual([open.changes[0].bookWas, open.changes[0].bookNow], ["500", null]);
    open = await rep("quoteLines", { id: saved.id, lines: as(open), choice: "update" }); assert.deepEqual(unit(open), ["500", "10500", "9000"]);
    // One item is deleted while another line's price changes: the line can be removed first, and the other change is still there to answer.
    c.query("DELETE FROM products WHERE product_id='P2'"); c.query("UPDATE price_matrix SET price=10900 WHERE id='m1'");
    open = await rep("quoteGet", { id: saved.id }); assert.deepEqual(open.changes.map(x => [x.productId, x.gone]), [["P1", false], ["P2", true]]);
    await assert.rejects(rep("quoteLines", { id: saved.id, lines: [{ ...as(open)[0], unitCents: "1" }, as(open)[1]] }), waits, "a removal cannot carry another edit");
    open = await rep("quoteLines", { id: saved.id, lines: as(open).slice(0, 2) });
    assert.deepEqual(open.lines.map(l => [l.lineNo, l.productId, l.unitCents, l.bookCents]), [[1, "P3", "500", null], [2, "P1", "10500", "10500"]]); assert.deepEqual(open.changes.map(x => x.productId), ["P1"]);
    open = await rep("quoteLines", { id: saved.id, lines: as(open).slice(1) }); assert.deepEqual(open.changes.map(x => [x.lineNo, x.bookNow]), [[1, "10900"]]);
    c.query("DELETE FROM products WHERE product_id='P1'"); open = await rep("quoteGet", { id: saved.id }); assert.equal(open.changes[0].gone, true);
    assert.equal((await rep("quoteSubmit", { id: saved.id, reason: "Agreed by phone" })).status, "pending", "an item that is gone still needs a reason and approval, as before");
    const other = await draft(rep, [{ productId: "P3", quantity: "1", unitCents: "500" }]); c.query("DELETE FROM customers WHERE customer_id='C1'"); assert.deepEqual((await rep("quoteGet", { id: other.id })).changes, []);
  } finally { c.close(); }
});

test("no false alarm: quantity breaks, customer prices, a copy and a withdrawn quote", async () => {
  const { c, rep } = await vault();
  try {
    assert.deepEqual((await draft(rep, [{ productId: "P1", quantity: "150" }, { productId: "P1", quantity: "99.5" }])).changes, []);
    const v = await draft(rep, [{ productId: "P1", quantity: "1", unitCents: "7000" }], "C3"); assert.equal(v.lines[0].bookCents, "10200"); assert.deepEqual(v.changes, []);
    await rep("quoteSubmit", { id: v.id, reason: "Match" }); c.query("UPDATE price_matrix SET price=10300 WHERE id='m3'");
    assert.deepEqual((await rep("quoteCopy", { id: v.id })).changes, [], "a copy is checked against today when it is made");
    assert.equal((await rep("quoteWithdraw", { id: v.id })).changes.length, 1, "a draft again, so it is asked about");
  } finally { c.close(); }
});

test("decision 16: a Sales Rep is never told that cost, or a floor worked out from it, moved", async () => {
  const { c, rep, po } = await vault();
  try {
    c.query("UPDATE price_guardrails SET floor_from_cost=true WHERE id='g1'");
    const theirs = await draft(rep, [{ productId: "P1", quantity: "1", unitCents: "9200" }]), mine = await draft(po, [{ productId: "P1", quantity: "1", unitCents: "9200" }]);
    c.query("UPDATE products SET current_cost=8765 WHERE product_id='P1'"); c.query("UPDATE price_guardrails SET floor=8765 WHERE id='g1'");
    const seen = await rep("quoteGet", { id: theirs.id }); assert.deepEqual(seen.changes, []); assert.ok(!/8765|4321|cost/i.test(JSON.stringify(seen.changes) + JSON.stringify(seen.lines)));
    assert.deepEqual((await po("quoteGet", { id: theirs.id })).changes, [], "an approver sees no false changes on someone else's quote");
    assert.equal((await po("quoteGet", { id: mine.id })).changes[0].limits, true);
    // A cost that passes the price turns the line red for a person who sees cost, with no other change to point to.
    await po("quoteLines", { id: mine.id, lines: as(mine), choice: "keep" }); c.query("UPDATE products SET current_cost=9999 WHERE product_id='P1'");
    assert.deepEqual((await po("quoteGet", { id: mine.id })).changes.map(x => [x.limits, x.bookWas === x.bookNow, x.approvalNow]), [[false, true, true]]);
    await assert.rejects(po("quoteSubmit", { id: mine.id, reason: null }), waits); assert.deepEqual((await rep("quoteGet", { id: theirs.id })).changes, []);
    await po("quoteLines", { id: mine.id, lines: as(mine), choice: "keep" }); c.query("UPDATE products SET current_cost=100 WHERE product_id='P1'");
    assert.deepEqual((await po("quoteGet", { id: mine.id })).changes, [], "a check that only got better asks nothing");
  } finally { c.close(); }
});

test("a full quote of 200 lines is checked in good time", async () => {
  const { c, rep } = await vault();
  try {
    const v = await draft(rep, Array.from({ length: 200 }, () => ({ productId: "P1", quantity: "1" })));
    c.query("UPDATE price_matrix SET price=10600 WHERE id='m1'"); const t = Date.now(), open = await rep("quoteGet", { id: v.id }), took = Date.now() - t;
    assert.equal(open.changes.length, 200); console.log(`200 changed lines read in ${took} ms`); assert.ok(took < 15_000);
  } finally { c.close(); }
});
