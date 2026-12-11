// 11 Dec 2026: the leak finder, run in Node on the Playground's generated files, finds each planted leak exactly as the
// committed manifest states it. The browser gates check the same through the real import path; this catches a generator
// change in seconds.
import test from 'node:test';
import assert from 'node:assert/strict';
import { duckdbConnection } from './helpers/duckdb-node';
import { schemaSql, TABLES, SCHEMA_VERSION } from '../lib/vault/schema';
import type { Engine } from '../lib/vault/engine';
import { findLeaks } from '../lib/margin/leaks';
import { PLAYGROUND_REFERENCE_DATE, generatePlayground, playgroundRebateFile } from '../lib/studio/playground';
const cents = (v: string) => { const neg = v.startsWith('-'), [w, f = ''] = v.replace('-', '').split('.'); const n = BigInt(w) * BigInt(100) + BigInt((f + '00').slice(0, 2)); return neg ? -n : n; };
const csv = (text: string) => text.trim().split(/\r?\n/).slice(1).map(l => l.split(','));
const q = (s: string) => `'${s.replaceAll("'", "''")}'`;
test('Playground: the leak finder finds every planted leak with the manifest\'s lines and cents', async () => {
  const { files, manifest } = generatePlayground(PLAYGROUND_REFERENCE_DATE), file = (p: string) => files.find(f => f.name.includes(p))!.text;
  const c = await duckdbConnection();
  c.query('DROP VIEW IF EXISTS rebate_sales');
  for (const t of [...TABLES].reverse()) c.query('DROP TABLE IF EXISTS ' + t);
  c.query(schemaSql(SCHEMA_VERSION));
  c.query(`INSERT INTO vault_meta(id,schema_version,tier,scope,audit_tip,audit_count) VALUES(1,${SCHEMA_VERSION},'scale','unit','tip',0); INSERT INTO source_files VALUES('s','sales.csv','sales_history',1,'2026-03-01');`);
  const items = csv(file('item master')), custs = csv(file('customers')), sales = csv(file('sales history')).filter(r => Number(r[0]) <= manifest.lines), vend = csv(file('vendor costs'));
  c.query('INSERT INTO products(product_id,description,category,uom,current_cost,list_price) VALUES ' + items.map(r => `(${q(r[0])},${q(r[1])},${q(r[2])},${q(r[3])},${cents(r[4])},${cents(r[5])})`).join(','));
  c.query('INSERT INTO customers(customer_id,name,tier,branch,region) VALUES ' + custs.map(r => `(${q(r[0])},${q(r[1])},${q(r[2])},${q(r[3])},${q(r[4])})`).join(','));
  c.query('INSERT INTO vendor_costs(id,vendor,product_id,cost,effective_date,source_file) VALUES ' + vend.map((r, i) => `('v${i}',${q(r[0])},${q(r[1])},${cents(r[2])},DATE ${q(r[3])},'s')`).join(','));
  for (let i = 0; i < sales.length; i += 5000) c.query('INSERT INTO sales_lines(source_id,line_id,invoice_id,product_id,customer_id,sale_date,quantity,list_cents,discount_cents,freight_cents,rebate_cents,cost_cents,source_row,line_kind) VALUES ' +
    sales.slice(i, i + 5000).map(r => `('s',${r[0]},${q(r[1])},${q(r[2])},${q(r[3])},DATE ${q(r[4])},${r[5]},${cents(r[6])},${cents(r[7])},${cents(r[8])},${cents(r[9])},${cents(r[10])},${Number(r[0]) + 1},'sale')`).join(','));
  // The 36 lines after the 120,000 wait in Fix Later (returns and impossible dates); the import never loads them.
  const extra = csv(file('sales history')).filter(r => Number(r[0]) > manifest.lines);
  assert.equal(extra.length, 36); assert.equal(extra.filter(r => r[5].startsWith('-') && r[6].startsWith('-')).length, 30); assert.equal(extra.filter(r => r[4].endsWith('-31')).length, 6);
  const e = { conn: { query: async (s: string) => c.query(s) } } as unknown as Engine;
  const found = (await findLeaks(e)).findings as unknown as { type: string; lines: string; cents: string }[];
  for (const l of manifest.leaks) assert.equal(found.filter(f => f.type === l.type && f.lines === String(l.lines) && f.cents === l.cents).length, 1, `planted leak ${l.id} (${l.type}) was not found as the manifest states`);
});
test('Playground: customer rebate programs go to customers who never buy the cost-rise SKUs, so L4 stays as stated', () => {
  // The programs are "additional", so they add to rebate_cents in rebate_sales, which the leak finder reads. A program
  // customer buying one of the 20 risen Valves SKUs would change planted leak L4 in the browser (not in the test above).
  const { files } = generatePlayground(PLAYGROUND_REFERENCE_DATE), file = (p: string) => files.find(f => f.name.includes(p))!.text;
  const seen = new Map<string, number>(); for (const r of csv(file('vendor costs'))) seen.set(r[1], (seen.get(r[1]) ?? 0) + 1);
  const risen = new Set([...seen].filter(([, n]) => n > 1).map(([id]) => id));
  assert.equal(risen.size, 20);
  const parties = new Set(csv(playgroundRebateFile(PLAYGROUND_REFERENCE_DATE).text).map(r => r[1]));
  assert.deepEqual([...parties].sort(), ['C-0013', 'C-0045', 'C-0064']);
  assert.equal(csv(file('sales history')).filter(r => parties.has(r[3]) && risen.has(r[2])).length, 0);
});
