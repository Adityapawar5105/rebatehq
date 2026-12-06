// Pre-pilot plan 3.1: the Playground's supplier case continues the public walkthrough's numbers, in real DuckDB.
import test from "node:test";
import assert from "node:assert/strict";
import { duckdbConnection, rows } from "./helpers/duckdb-node";
import { schemaSql, TABLES, SCHEMA_VERSION } from "../lib/vault/schema";
import type { Engine } from "../lib/vault/engine";
import * as finance from "../lib/rebate/finance";
import * as supplier from "../lib/rebate/supplier";
import { expected, credited, gap, spend } from "../lib/rebate/public-sample.mjs";
import { PLAYGROUND_CLAIMS, PLAYGROUND_CREDIT, REMOVE_PLAYGROUND_CLAIMS_SQL, loadPlaygroundClaims, playgroundPurchasesFile } from "../lib/studio/playground-supplier";
import { PLAYGROUND_PREFIX } from "../lib/studio/playground";

async function fixture() {
  const c = await duckdbConnection(); c.query("DROP VIEW IF EXISTS rebate_sales"); for (const t of [...TABLES].reverse()) c.query("DROP TABLE IF EXISTS " + t);
  c.query(schemaSql(SCHEMA_VERSION)); c.query(`INSERT INTO vault_meta(id,schema_version,tier,scope,audit_tip,currency) VALUES(1,${SCHEMA_VERSION},'professional','test','tip','USD')`);
  return { c, e: { conn: { query: async (s: string) => c.query(s) } } as unknown as Engine };
}
const TODAY = "2026-12-06";

test("the Playground supplier case shows the walkthrough's $1,300 claim, $950 credit and $350 still owed", async () => {
  const { c, e } = await fixture();
  try {
    // The purchases file, as the import would load it: one row per walkthrough receipt, then the Q2 receipts.
    const file = playgroundPurchasesFile(), [head, ...lines] = file.text.trim().split("\n");
    assert.ok(file.name.startsWith(PLAYGROUND_PREFIX), "Remove sample data finds the file by its prefix");
    assert.equal(head, "line_id,receipt_ref,supplier,product_id,receipt_date,quantity,purchase_amount,entry_kind,uom");
    c.query(`INSERT INTO source_files VALUES('pg','${file.name}','sales_history',0,'2026-12-06')`); c.query("INSERT INTO source_kinds VALUES('pg','purchases')");
    for (const [i, line] of lines.entries()) {
      const [id, ref, who, sku, date, qty, amount, kind, uom] = line.split(",");
      c.query(`INSERT INTO purchases VALUES('pg',${id},'${ref}','${who}','${sku}',DATE '${date}',${qty},${Math.round(Number(amount) * 100)},'${kind}','${uom}',${i + 2})`);
    }
    const q3Rows = lines.slice(0, 3).reduce((s, l) => s + Math.round(Number(l.split(",")[6]) * 100), 0);
    assert.equal(q3Rows, spend, "the Q3 receipts are the walkthrough's receipts");

    await loadPlaygroundClaims(e, "owner", TODAY);
    const [q3, q2] = PLAYGROUND_CLAIMS;
    assert.deepEqual([(await supplier.get(e, q3.id)).status, (await supplier.get(e, q2.id)).status], ["submitted", "submitted"]);
    const b3 = await finance.balance(e, q3.id, TODAY), b2 = await finance.balance(e, q2.id, TODAY);
    assert.deepEqual([b3.claimed, b3.paid, b3.adjusted, b3.outstanding], [String(expected), String(credited), "0", String(gap)], "the Q3 claim matches the walkthrough");
    assert.equal(b3.payments[0].reference, PLAYGROUND_CREDIT.reference);
    assert.deepEqual([b2.claimed, b2.paid, b2.outstanding], ["110000", "0", "110000"], "the Q2 claim has received nothing");
    assert.ok((b2.daysPastDue ?? 0) > 0, "the unpaid Q2 claim is past due");
    assert.deepEqual(await finance.exceptions(e), [], "the case has no settlement exceptions");
    assert.equal(rows(c, "SELECT count(*)::VARCHAR n FROM audit_log WHERE action='playground.supplier_case'")[0].n, "1", "the case is audited once");

    // Remove sample data: the claims and their payments go; nothing else is touched.
    c.query(REMOVE_PLAYGROUND_CLAIMS_SQL);
    assert.deepEqual(rows(c, "SELECT (SELECT count(*) FROM supplier_claims)::INTEGER c, (SELECT count(*) FROM claim_payments)::INTEGER p")[0], { c: "0", p: "0" });
  } finally { c.close(); }
});
