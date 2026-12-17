// Stress test of 17 Dec 2026, Phase 1b, S11: a 12-digit quantity gave a raw database overflow ("Overflow in multiplication
// of DECIMAL(18)") on a quote. Quantities are now limited to 999,999,999.9999, typed or imported, a quote line's total to
// under a trillion, and every report widens the quantity before scaling it, so an older vault's larger quantities still add up.
import test from "node:test";
import assert from "node:assert/strict";
import { duckdbConnection } from "./helpers/duckdb-node";
import { schemaSql, tablesFor, SCHEMA_VERSION } from "../lib/vault/schema";
import { type RoleId } from "../lib/roles/access";
import { VaultService } from "../lib/vault/service";
import { dispatch } from "../lib/vault/dispatch";
import { VaultError, type Request } from "../lib/vault/protocol";
import { createStage, resetStage, validate, MAX_QUANTITY_DIGITS, type StagedFile } from "../lib/studio/load";
import type { Engine } from "../lib/vault/engine";
import { msg } from "../lib/i18n/core";

type Conn = Awaited<ReturnType<typeof duckdbConnection>>;
const people: Record<string, RoleId> = { owner1: "owner", po: "pricing_owner", rep: "sales_rep", rep2: "sales_rep" };
const COST = "4321";
async function vault() {
  const c = await duckdbConnection();
  for (const table of [...tablesFor(SCHEMA_VERSION)].reverse()) c.query(`DROP TABLE IF EXISTS ${table}`);
  c.query(schemaSql(SCHEMA_VERSION));
  c.query(`INSERT INTO vault_meta(id,schema_version,tier,scope,audit_tip,audit_count,pricing_revision) VALUES(1,${SCHEMA_VERSION},'professional','unit','tip',0,0);
INSERT INTO pricing_settings VALUES(1,'po','Pat Owner',7);
INSERT INTO role_assignments VALUES ${Object.entries(people).map(([id, role]) => `('${id}','${id}','${role}','owner1','2025-01-01')`).join(",")};
INSERT INTO products(product_id,description,category,uom,current_cost,list_price,barcode) VALUES('P1','Ball valve','Valves','EA',${COST},12000,'0012345678905'),('P2','Gate valve','Valves','EA',NULL,9000,NULL),('P3','Hose','Hoses','EA',100,500,NULL);
INSERT INTO customers(customer_id,name,tier,branch,region) VALUES('C1','Acme','T01','North','East'),('C2','Beta','T02','South','West'),('C3','Corex','T01','North','East');
INSERT INTO price_guardrails(id,scope,start,target,floor,tier,category) VALUES('g1','unit_price',11000,10000,8000,'T01','Valves');
INSERT INTO price_matrix(id,product_id,category,customer_id,tier,qty_break,price,valid_from,valid_to) VALUES
 ('m1','P1','Valves',NULL,'T01',0,10500,'2025-01-01',NULL),('m3','P1','Valves','C3',NULL,0,10200,'2025-01-01',NULL);`);
  return c;
}
function serviceFor(c: Conn, userId: string, tier = "professional") {
  const s = new VaultService(() => undefined) as unknown as Record<string, unknown>;
  s.engine = { conn: { query: async (sql: string) => c.query(sql) } }; s.identity = { userId, tenantId: "t" };
  s.licence = { tier, assert() {}, guard() {}, view: () => null, claims: { tier } };
  s.writable = async () => s.engine; s.save = async () => undefined; s.touch = () => undefined;
  return s as unknown as VaultService;
}
const call = <A extends Request["action"]>(s: VaultService, action: A, data: Extract<Request, { action: A }>["data"]) =>
  dispatch(s, { id: "1", action, data } as Request, { signal: () => new AbortController().signal, progress: () => undefined }) as Promise<never>;
const code = (c: string) => (e: unknown) => e instanceof VaultError && e.code === c;
type V = { id: string; number: string; status: string; lines: { productId: string; quantity: string; unitCents: string; guard: string }[]; validUntil: string | null; expired: boolean; revisionOf: { id: string; number: string } | null; allowedNext: string[]; decidedAt: string | null };

const message = (key: Parameters<typeof msg>[0], vars?: Record<string, string>) => (e: unknown) => e instanceof VaultError && e.message === msg(key, vars as never);

test("S11: a quantity over 999,999,999 is refused in plain words on Price Check and on a quote line", async () => {
  const c = await vault();
  try {
    for (const who of ["po", "rep"]) {
      const s = serviceFor(c, who), q = await call(s, "quoteCreate", { customerId: "C1" }) as V;
      for (const qty of ["1000000000", "999999999999", "9999999999999", "99999999999.9999"]) {
        await assert.rejects(call(s, "priceCheck" as never, { productId: "P1", customerId: "C1", quantity: qty } as never), message("quote.quantityInvalid"), `${who} Price Check ${qty}`);
        await assert.rejects(call(s, "quoteLines", { id: q.id, lines: [{ productId: "P1", quantity: qty, unitCents: "12000" }] }), message("quote.quantityInvalid"), `${who} quote ${qty}`);
      }
      // The largest quantity is accepted, and its total is exact: 999,999,999.9999 x $120.00 = $119,999,999,999.99 (half away from zero).
      const v = await call(s, "quoteLines", { id: q.id, lines: [{ productId: "P1", quantity: "999999999.9999", unitCents: "12000" }] }) as V;
      assert.equal(v.lines[0].quantity.replace(/0+$/, "").replace(/\.$/, ""), "999999999.9999");
      const listed = (await call(s, "quoteList", { pendingOnly: false }) as { id: string; totalCents: string }[]).find(x => x.id === q.id)!;
      assert.equal(listed.totalCents, "11999999999999");
    }
  } finally { c.close(); }
});

test("S11: a quote line whose quantity times price reaches a trillion is refused before the database", async () => {
  const c = await vault();
  try {
    const s = serviceFor(c, "po"), q = await call(s, "quoteCreate", { customerId: "C1" }) as V;
    await assert.rejects(call(s, "quoteLines", { id: q.id, lines: [{ productId: "P3", quantity: "1", unitCents: "500" }, { productId: "P1", quantity: "100", unitCents: "1000000000000" }] }),
      message("quote.lineTooLarge", { line: "2" }), "100 x $10,000,000,000.00 is a trillion");
    const ok = await call(s, "quoteLines", { id: q.id, lines: [{ productId: "P1", quantity: "99", unitCents: "1000000000000" }] }) as V;
    assert.equal(ok.lines.length, 1, "99 x $10 billion is under the limit");
  } finally { c.close(); }
});

test("S11: an older vault's quote line above the new limit still totals instead of overflowing", async () => {
  const c = await vault();
  try {
    const s = serviceFor(c, "po"), q = await call(s, "quoteCreate", { customerId: "C1" }) as V;
    // As an earlier version could store it: 13 whole digits, one cent each.
    c.query(`INSERT INTO quote_lines VALUES('${q.id}',1,'P3',9999999999999,1,500,'list',NULL,NULL,NULL,'unset',100)`);
    const listed = (await call(s, "quoteList", { pendingOnly: false }) as { id: string; totalCents: string }[]).find(x => x.id === q.id)!;
    assert.equal(listed.totalCents, "9999999999999");
  } finally { c.close(); }
});

test("S11: an imported quantity has at most nine whole digits; a larger one is a row issue, not a database error", async () => {
  assert.equal(MAX_QUANTITY_DIGITS, 9);
  const c = await duckdbConnection();
  try {
    for (const table of [...tablesFor(SCHEMA_VERSION)].reverse()) c.query(`DROP TABLE IF EXISTS ${table}`);
    c.query(schemaSql(SCHEMA_VERSION));
    const engine = { conn: { query: async (sql: string) => c.query(sql) } } as unknown as Engine;
    await resetStage(engine); await createStage(engine, "sales_history");
    const qtys = ["1", "999999999", "999999999.9999", "1000000000", "999999999999", "99999999999999"];
    // line_id, invoice_id, product_id, customer_id, sale_date, quantity, list, discount, freight, rebate, cost, line_type
    c.query(`INSERT INTO st_sales_history VALUES ${qtys.map((q, n) => `(0,${n + 2},'${n + 1}','INV${n}','P1','C1','2026-10-01','${q}','100.00','0','0','0','1',NULL)`).join(",")}`);
    const file: StagedFile = { ord: 0, role: "sales_history", name: "s.csv", bytes: 1, fingerprint: "", alignment: [], settings: { sheet: null, headerRow: 0, headerDepth: 1, delimiter: ",", encoding: "utf-8", decimal: "dot", dateFormat: "YYYY-MM-DD" }, keyed: false, headers: [], colOffset: 0 };
    await validate(engine, "sales_history", [file], null);
    const errs = c.query("SELECT s.quantity, t.err FROM st_sales_history s JOIN ty_sales_history t USING(src_row) ORDER BY src_row").toArray().map(r => [String(r.quantity), r.err === null ? null : String(r.err)]);
    assert.deepEqual(errs, [["1", null], ["999999999", null], ["999999999.9999", null], ["1000000000", "quantity:invalid"], ["999999999999", "quantity:invalid"], ["99999999999999", "quantity:invalid"]]);
    assert.match(msg("issue.useAQuantityAbove", { value: "." }), /up to 999,999,999/);
  } finally { c.close(); }
});
