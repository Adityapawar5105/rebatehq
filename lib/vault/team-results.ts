// Sharing programme 6.1: when the leak and margin results of this person are out of date. How a copy is kept and sent is in team-whole.ts.
import type { Engine } from "./engine";
import { businessToday } from "./today";

export const hasSales = async (e: Engine) => (await e.conn.query("SELECT 1 FROM sales_lines WHERE line_kind='sale' LIMIT 1")).toArray().length > 0;

/**
 * Everything the results are worked out from, as one short text: when it is the same, so are they, and nothing is scanned again. A line changes
 * only with its file or with the summary table, which is rebuilt after every import, clean-up, cost and rebate change. The day is part of it,
 * because the 90 days move with it.
 */
export async function fingerprint(e: Engine, plan: string, currency: string): Promise<string> {
  const sum = (table: string, columns = "t", where = "TRUE") => `(SELECT concat(count(*),':',coalesce(sum(hash(${columns}))::VARCHAR,'')) FROM ${table} t WHERE ${where})`;
  const r = (await e.conn.query(`SELECT concat_ws('|',${[
    sum("source_files", "id,name,imported_at", "role='sales_history'"), sum("import_batches"), sum("agg_cpm"),
    sum("products", "product_id,category"), sum("customers", "customer_id,tier"), sum("vendor_costs", "product_id,cost,effective_date"), sum("price_guardrails", "tier,category,floor"), sum("sales_service_flags"),
  ].join(",")}) AS f`)).toArray()[0];
  return [plan, currency, businessToday(), String(r.f)].join("|");
}
