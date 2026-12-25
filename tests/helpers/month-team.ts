// Real vaults of three people that close months (sharing programme 6.4), for the two test files.
import { rows as q } from "./duckdb-node";
import { due, workspace } from "./send-workspace";
import type { P, W } from "./document-team";
import { REBUILD_SQL } from "../../lib/margin/aggregate";

export const DAYS = ["2026-10-31", "2026-11-01", "2026-11-15", "2026-11-30", "2026-12-01"];
/** One line below cost on each of these days: the last day of October and the first of December must not count for November. */
let lot = 0;
export function sales(p: P, days = DAYS, extra = 0) {
  const f = `m${lot++}`; p.c.query(`INSERT INTO source_files VALUES('${f}','sales.csv','sales_history',1,'2026-12-01T00:00:00Z');INSERT INTO import_batches(id,source_id,rows_loaded,rows_rejected,imported_at) VALUES('${f}','${f}',${days.length},0,'2026-12-01T00:00:00Z');
INSERT INTO products(product_id,category) SELECT 'P1','Valves' WHERE NOT EXISTS(SELECT 1 FROM products WHERE product_id='P1');INSERT INTO customers(customer_id,tier) SELECT 'C1','T01' WHERE NOT EXISTS(SELECT 1 FROM customers WHERE customer_id='C1');
${days.map((d, i) => `INSERT INTO sales_lines(source_id,line_id,invoice_id,product_id,customer_id,sale_date,quantity,list_cents,discount_cents,freight_cents,rebate_cents,cost_cents,source_row,line_kind) VALUES('${f}',${lot * 1000 + i},'INV-SECRET-${lot}-${i}','P1','C1',DATE '${d}',1,20000,1000,100,0,${19500 + extra + i},${i + 1},'sale');`).join("")}`);
  p.c.query(REBUILD_SQL); p.s.dataVersion++;
}
export const check = (p: P, month = "2026-11") => p.s.reportCheck("monthly", month, new AbortController().signal, () => undefined);
export const close = async (p: P, month = "2026-11") => { const c = await check(p, month); return { c, list: await p.s.monthClose({ id: c.id, acknowledge: true, locale: "en" }) }; };
export const rounds = async (w: W, n = 2) => { for (let i = 0; i < n; i++) for (const p of w.people) { due(p.s); await p.tick(); } };
export const held = (p: P) => q(p.c, "SELECT code,month,revision,state FROM closed_months ORDER BY month,revision,code").map(r => [String(r.month), Number(r.revision), String(r.state)]);
export const codes = (p: P) => q(p.c, "SELECT code FROM closed_months WHERE state<>'lost' ORDER BY code").map(r => String(r.code));
export const start = async (a: "accountant" | "pricing_owner" = "accountant") => { const w = await workspace(["owner", a, "sales_rep"]); sales(w.people[0]); await rounds(w); return w; };
