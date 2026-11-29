// QA report (29 Nov 2026): branch-level "Show the math" ran out of the vault's 512 MB at 1M and 2M lines, because
// the source-row page carried five per-row subqueries that DuckDB materialised for every matching line. The page
// is now chosen from the grid's own columns, and the details are read for its 25 rows only.
// At 200k lines (about 64 MB of uncompressed data) the old query needed more than 160 MB; the new one fits in 96 MB.
// This test runs it under 128 MB. Each test file runs in its own process, so the limit stays inside this file.
import test from "node:test";
import assert from "node:assert/strict";
import { duckdbConnection } from "./helpers/duckdb-node";
import { schemaSql, tablesFor, SCHEMA_VERSION } from "../lib/vault/schema";
import { REBUILD_SQL } from "../lib/margin/aggregate";
import { math } from "../lib/margin/views";
import type { Engine } from "../lib/vault/engine";

async function fixture(lines: number) {
  const c = await duckdbConnection();
  c.query("DROP VIEW IF EXISTS rebate_sales"); for (const t of [...tablesFor(SCHEMA_VERSION)].reverse()) c.query(`DROP TABLE IF EXISTS ${t}`);
  c.query(schemaSql(SCHEMA_VERSION));
  c.query(`INSERT INTO vault_meta(id,schema_version,tier,scope,audit_tip,audit_count) VALUES(1,${SCHEMA_VERSION},'scale','unit','tip',0);
INSERT INTO products(product_id, category) SELECT 'P' || (i+1), 'Cat ' || (i % 40) FROM range(1000)t(i);
INSERT INTO customers(customer_id, tier, branch) SELECT 'C' || (i+1), 'T', CASE i % 3 WHEN 0 THEN 'North' WHEN 1 THEN 'South' ELSE 'West' END FROM range(300)t(i);
INSERT INTO source_files VALUES('src','synthetic.csv','sales_history',0,'2026-11-04');
INSERT INTO sales_lines(source_id,line_id,product_id,customer_id,sale_date,quantity,list_cents,discount_cents,freight_cents,rebate_cents,cost_cents,source_row,invoice_id,line_kind)
SELECT 'src', i+1, 'P' || ((i % 1000)+1), 'C' || ((i*13 % 300)+1), DATE '2026-01-01', (i%5)+1, 10000+(i%997)*29, 100, 50, CASE WHEN i%7=0 THEN 200 ELSE 0 END, 6000+(i%991)*23, i+2, 'INV-' || (i+1), 'sale' FROM range(${lines})t(i)`);
  c.query(REBUILD_SQL);
  return { c, e: { conn: { query: async (s: string) => c.query(s) } } as unknown as Engine };
}
const west = { by: [{ dim: "branch" as const, value: "West" }] };

test("QA 29 Nov: branch Show the math pages 200k lines inside 128 MB and agrees with the totals", async () => {
  const { c, e } = await fixture(200_000);
  try {
    c.query("INSERT INTO import_batches(id,source_id,rows_loaded,rows_rejected,imported_at) VALUES('b1','src',200000,0,'2026-11-04')");
    c.query("SET memory_limit='128MB'");
    const m = await math(e, "margin", west);
    assert.equal(m.rowCount, "66666");
    assert.equal(m.rowsAgree, true); assert.equal(m.check.agrees, true); assert.equal(m.grid?.matched, "66666");
    assert.equal(m.rows.length, 25);
    // Largest contribution first, then source row: the same order as before the change.
    const sums = m.rows.map(r => BigInt(r.contribution));
    for (let i = 1; i < sums.length; i++) assert.ok(sums[i - 1] >= sums[i], "ordered by contribution");
    const top = c.query(`SELECT s.line_id::VARCHAR id, (s.list_cents - s.discount_cents - s.rebate_cents - s.freight_cents - s.cost_cents)::VARCHAR m FROM sales_lines s JOIN customers c ON c.customer_id=s.customer_id
 WHERE c.branch='West' ORDER BY abs(s.list_cents - s.discount_cents - s.rebate_cents - s.freight_cents - s.cost_cents) DESC, s.source_id, s.source_row LIMIT 1`).toArray()[0];
    assert.equal(m.rows[0].lineId, String(top.id)); assert.equal(m.rows[0].margin, String(top.m)); assert.equal(m.rows[0].contribution, String(top.m));
    for (const r of m.rows) { assert.equal(r.kind, "sale"); assert.equal(r.sourceFile, "synthetic.csv"); assert.equal(r.recordedRebate, r.rebate); assert.match(r.quantity, /^\d\.0000$/); assert.equal(r.fxRate, "1"); }
    // A later page, sorted and filtered by the grid, with totals, stays inside the limit too.
    const p = await math(e, "margin", west, 25, { sort: { col: "invoice", dir: "asc" }, filters: [{ col: "product_id", values: ["P2", "P5"] }], totals: ["contribution"] });
    assert.ok(p.rows.length > 0 && p.rows.every(r => r.product === "P2" || r.product === "P5"));
    const inv = p.rows.map(r => r.invoice); assert.deepEqual(inv, [...inv].sort());
    assert.equal(p.grid?.totals?.contribution.count, p.grid?.matched);
  } finally { c.query("SET memory_limit='512MB'"); c.close(); }
});

test("QA 29 Nov: page details keep each file's own currency, from its earliest import", async () => {
  const { c, e } = await fixture(30);
  try {
    c.query(`INSERT INTO source_files VALUES('cad','cad.csv','sales_history',0,'2026-11-05');
INSERT INTO sales_lines(source_id,line_id,product_id,customer_id,sale_date,quantity,list_cents,discount_cents,freight_cents,rebate_cents,cost_cents,source_row,invoice_id,line_kind)
VALUES('cad',1,'P1','C3','2026-01-01',1,99999900,0,0,0,1,2,'CAD-1','sale');
INSERT INTO import_batches(id,source_id,rows_loaded,rows_rejected,imported_at,source_currency,workspace_currency,fx_rate) VALUES
 ('b1','src',30,0,'2026-11-04','USD','USD','1'),('z-first','cad',1,0,'2026-11-05','CAD','USD','0.5'),('a-later','cad',1,0,'2026-11-06','EUR','USD','2')`);
    c.query(REBUILD_SQL);
    const m = await math(e, "list", west);
    assert.equal(m.rows[0].sourceFile, "cad.csv"); assert.equal(m.rows[0].sourceCurrency, "CAD"); assert.equal(m.rows[0].fxRate, "0.5");
    assert.equal(m.rows[1].sourceFile, "synthetic.csv"); assert.equal(m.rows[1].sourceCurrency, "USD");
    assert.equal(m.rowsAgree, true);
  } finally { c.close(); }
});
