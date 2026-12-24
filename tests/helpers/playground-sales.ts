// The Playground's generated files in a vault's tables, loaded straight into DuckDB (no import path), for tests of what is worked out from sales.
import { duckdbConnection } from './duckdb-node';
import { schemaSql, TABLES, SCHEMA_VERSION } from '../../lib/vault/schema';
import type { Engine } from '../../lib/vault/engine';
import { PLAYGROUND_REFERENCE_DATE, generatePlayground } from '../../lib/studio/playground';
const cents = (v: string) => { const neg = v.startsWith('-'), [w, f = ''] = v.replace('-', '').split('.'); const n = BigInt(w) * BigInt(100) + BigInt((f + '00').slice(0, 2)); return neg ? -n : n; };
export const csv = (text: string) => text.trim().split(/\r?\n/).slice(1).map(l => l.split(','));
const q = (s: string) => `'${s.replaceAll("'", "''")}'`;
export async function playgroundSales() {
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
  const e = { conn: { query: async (s: string) => c.query(s) } } as unknown as Engine;
  return { c, e, manifest, file };
}
