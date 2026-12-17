// QA retest (30 Nov 2026): the leak finder's discount rules now read the lines three times instead of seven
// (lf_rates, lf_cc and one INSERT of every discount hit), and cost-to-serve groups orders on the invoice key's
// columns. This fixture hits every rule: a customer billed at a better tier's rate, a customer far off any tier,
// a category below the tier floor, scattered lines far above the tier, a configured guardrail floor, unrecovered
// freight, a vendor cost rise, a line below cost, other losses and a small order lost to freight. The expected
// findings, hits and allocations were produced by the finder before the change (commit 7a733c4) and must not move.
import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { duckdbConnection } from "./helpers/duckdb-node";
import { schemaSql, TABLES, SCHEMA_VERSION } from "../lib/vault/schema";
import { REBUILD_SQL } from "../lib/margin/aggregate";
import { findLeaks } from "../lib/margin/leaks";
import { VaultError } from "../lib/vault/protocol";
import type { Engine } from "../lib/vault/engine";

async function fixture() {
  const c = await duckdbConnection();
  c.query("DROP VIEW IF EXISTS rebate_sales"); for (const t of [...TABLES].reverse()) c.query(`DROP TABLE IF EXISTS ${t}`);
  c.query(schemaSql(SCHEMA_VERSION));
  c.query(`INSERT INTO vault_meta(id,schema_version,tier,scope,audit_tip,audit_count) VALUES(1,${SCHEMA_VERSION},'scale','unit','tip',0);
INSERT INTO source_files VALUES('s1','a.csv','sales_history',0,'2026-11-30'),('s2','b.csv','sales_history',0,'2026-11-30');
INSERT INTO products(product_id, category) SELECT 'P' || i, CASE WHEN i <= 10 THEN 'Valves' ELSE 'Pipes' END FROM range(1, 21) t(i);
INSERT INTO customers(customer_id, tier) VALUES ('C1','T1'),('C2','T1'),('C3','T1'),('C4','T2'),('C5','T2'),('C6','T2'),('C7','T1'),('C8','T1'),('C9','T1'),('C10','T1'),('C11','');
INSERT INTO price_guardrails(id, scope, start, target, floor, tier, category) VALUES ('g','unit_price',30000,25000,17000,'T2','Pipes');
INSERT INTO vendor_costs(id, vendor, product_id, cost, effective_date, source_file) VALUES ('v1','V','P3',9000,'2026-01-01','x'),('v2','V','P3',12000,'2026-03-01','x');`);
  // [customer, lines, product offset, discount bp, cost, freight]; the line's list is 20000 cents and its quantity 1.
  const plan: Array<[string, number, number, number, number, number]> = [
    ["C1", 8, 1, 1000, 10000, 100], ["C2", 8, 3, 1000, 10000, 100], ["C3", 8, 11, 1000, 10000, 100],
    ["C4", 8, 1, 2000, 10000, 100], ["C5", 8, 12, 2000, 10000, 100], ["C6", 8, 2, 2000, 10000, 100],
    ["C4", 4, 15, 1800, 10000, 100], // T2 Pipes under the configured 170.00 floor: 4 lines at 164.00
    ["C7", 6, 2, 2000, 10000, 100], // a T1 customer billed at T2's rate
    ["C8", 6, 4, 1500, 10000, 100], // far off every tier
    ["C9", 5, 5, 1300, 10000, 100], ["C9", 5, 13, 1000, 10000, 100], // Valves below the T1 floor, Pipes normal
    ["C10", 4, 14, 1000, 10000, 100], ["C10", 1, 16, 1700, 10000, 100], // one scattered line 7 points above
    ["C1", 3, 6, 1000, 10000, 2500], // freight above 10% of list
    ["C2", 2, 3, 1000, 19000, 100], ["C3", 2, 7, 1000, 18500, 100], // P3 after the cost rise; below cost
    ["C11", 3, 8, 1000, 10000, 100], // no tier
  ];
  let id = 0;
  for (const [customer, lines, product, bp, cost, freight] of plan) for (let k = 0; k < lines; k++) {
    id++; const p = "P" + (((product - 1 + k) % 20) + 1), list = 20000, discount = list * bp / 10000;
    c.query(`INSERT INTO sales_lines(source_id,line_id,product_id,customer_id,sale_date,quantity,list_cents,discount_cents,freight_cents,rebate_cents,cost_cents,source_row,invoice_id,line_kind)
VALUES('${id % 2 ? "s1" : "s2"}',${id},'${p}','${customer}',DATE '2026-04-01' + ${id % 20},1,${list},${discount},${freight},0,${cost},${id + 1},${id % 9 === 0 ? "NULL" : `'INV-${Math.floor(id / 2)}'`},'sale')`);
  }
  // A small order lost only to freight (cost-to-serve), and a credit line that is never a leak.
  c.query(`INSERT INTO sales_lines(source_id,line_id,product_id,customer_id,sale_date,quantity,list_cents,discount_cents,freight_cents,rebate_cents,cost_cents,source_row,invoice_id,line_kind) VALUES
('s1',900,'P9','C1','2026-05-02',1,12000,1200,2000,0,10000,901,'SMALL','sale'),('s1',901,'P9','C1','2026-05-02',1,8000,800,1000,0,6800,902,'SMALL','sale'),
('s2',902,'P1','C2','2026-05-03',-1,-20000,-2000,0,0,-10000,903,'RET','credit')`);
  c.query(REBUILD_SQL);
  return { c, e: { conn: { query: async (s: string) => c.query(s) } } as unknown as Engine };
}
const digest = (c: Awaited<ReturnType<typeof duckdbConnection>>, sql: string) => createHash("sha256").update(JSON.stringify(c.query(sql).toArray().map(r => Object.fromEntries(Object.entries({ ...r }).map(([k, v]) => [k, v === null ? null : String(v)]))))).digest("hex").slice(0, 16);

test("QA 30 Nov: the leak finder's fewer passes give the same findings, hits and allocations on every rule", async () => {
  const { c, e } = await fixture();
  const steps: string[] = [];
  const r = await findLeaks(e, true, undefined, { progress: (stage, done, total, kind) => steps.push(`${done}/${total}/${kind}`) });
  assert.deepEqual(r.findings.map(f => `${f.id}:${f.lines}:${f.cents}`), EXPECTED.findings);
  assert.deepEqual([r.totalCents, r.overlapCents, r.overlapLines, r.dedupedCents], EXPECTED.totals);
  assert.deepEqual(r.checked, EXPECTED.checked);
  assert.equal(digest(c, "SELECT h, sid, line_id, leak, basis_bp FROM lf_hits ORDER BY ALL"), EXPECTED.hits);
  assert.equal(digest(c, "SELECT * FROM lf_service_alloc ORDER BY ALL"), EXPECTED.alloc);
  // Every rule fired, and the scan reported its steps as a cancellable check.
  for (const type of ["below_lower_tier", "discount_outlier", "below_floor", "unrecovered_freight", "negative_margin", "below_cost", "small_order_loss"]) assert.ok(r.findings.some(f => f.type === type), type);
  assert.ok(r.findings.some(f => f.id.endsWith("|lines")), "scattered lines");
  assert.ok(steps.length >= 20 && steps.every(s => s.endsWith("/check")), "progress steps");
});

test("QA 30 Nov: a cancelled leak scan stops with its own message and the next scan runs in full", async () => {
  const { e } = await fixture();
  const controller = new AbortController(); let seen = 0;
  await assert.rejects(findLeaks(e, true, undefined, { signal: controller.signal, progress: () => { if (++seen === 5) controller.abort(); } }), (x: unknown) => x instanceof VaultError && x.code === "CANCELLED");
  const r = await findLeaks(e);
  assert.deepEqual(r.findings.map(f => `${f.id}:${f.lines}:${f.cents}`), EXPECTED.findings);
});

// Produced by findLeaks at 7a733c4 (before the change) on this fixture.
const EXPECTED = {
  findings: ["below_lower_tier|C7|T2:6:12000", "unrecovered_freight|small_lines:5:10500", "below_floor|C5|Pipes:8:8000", "discount_outlier|C8:6:6000", "below_floor|C9|Valves:5:3000",
    "below_floor|C4|Pipes:4:2400", "below_cost|all:3:2300", "negative_margin|other:2:1800", "small_order_loss|all:2:1800", "discount_outlier|C10|lines:1:1400", "negative_margin|cost_rise:1:1100"],
  totals: ["50300", "3600", "2", "46700"],
  checked: { saleLines: "91", creditLines: "1", uncostedLines: "0", untieredLines: "3", tiers: "2" },
  hits: "0aa5b9aa86da5d61",
  alloc: "83bade71443700f8",
};

test("Stress test S17 (17 Dec 2026): the leak result counts the distinct lines with leakage", async () => {
  const { c, e } = await fixture();
  const r = await findLeaks(e, true);
  const distinct = String(c.query("SELECT count(*) AS n FROM (SELECT DISTINCT sid, line_id FROM lf_hits)").toArray()[0].n);
  const hits = r.findings.reduce((s, f) => s + Number(f.lines), 0);
  assert.equal(r.affectedLines, distinct);
  assert.ok(Number(r.affectedLines) > 0 && Number(r.affectedLines) < hits, "lines hit by two rules are counted once");
  assert.ok(Number(r.affectedLines) >= hits - Number(r.overlapLines) * r.findings.length);
});
