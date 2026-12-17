// Stress test of 17 Dec 2026, Phase 1e: S16 (an overdue supplier claim was not flagged in the claims grid).
// S17 (the leak result's line count) is in tests/leak-passes.test.ts; the screens are in the Playground gate
// (overdueFlagged) and the vault gate's reports step.
import test from "node:test";
import assert from "node:assert/strict";
import { duckdbConnection } from "./helpers/duckdb-node";
import { schemaSql, TABLES, SCHEMA_VERSION } from "../lib/vault/schema";
import type { Engine } from "../lib/vault/engine";
import * as supplier from "../lib/rebate/supplier";
import { PLAYGROUND_CLAIMS, loadPlaygroundClaims, playgroundPurchasesFile } from "../lib/studio/playground-supplier";

async function fixture() {
  const c = await duckdbConnection(); c.query("DROP VIEW IF EXISTS rebate_sales"); for (const t of [...TABLES].reverse()) c.query("DROP TABLE IF EXISTS " + t);
  c.query(schemaSql(SCHEMA_VERSION)); c.query(`INSERT INTO vault_meta(id,schema_version,tier,scope,audit_tip,currency) VALUES(1,${SCHEMA_VERSION},'professional','test','tip','USD')`);
  // The Playground's purchases file, as tests/playground-supplier.test.ts loads it.
  const [, ...lines] = playgroundPurchasesFile().text.trim().split("\n");
  c.query(`INSERT INTO source_files VALUES('pg','purchases.csv','sales_history',0,'2026-12-06')`); c.query("INSERT INTO source_kinds VALUES('pg','purchases')");
  for (const [i, line] of lines.entries()) {
    const [id, ref, who, sku, date, qty, amount, kind, uom] = line.split(",");
    c.query(`INSERT INTO purchases VALUES('pg',${id},'${ref}','${who}','${sku}',DATE '${date}',${qty},${Math.round(Number(amount) * 100)},'${kind}','${uom}',${i + 2})`);
  }
  return { c, e: { conn: { query: async (s: string) => c.query(s) } } as unknown as Engine };
}
const daysOf = (page: Awaited<ReturnType<typeof supplier.claims>>) => Object.fromEntries(page.rows.map(r => [String(r.reference), r.days_past_due === null ? null : String(r.days_past_due)]));

test("S16: a claim with money owed after its due date shows its days past due in the claims grid", async () => {
  const { c, e } = await fixture();
  try {
    await loadPlaygroundClaims(e, "owner", "2026-12-06");
    const [q3, q2] = PLAYGROUND_CLAIMS;
    assert.deepEqual([q3.due, q2.due], ["2026-10-31", "2026-07-31"]);
    // Q3 ($350 still owed) and Q2 ($1,100, nothing received) on 17 Dec 2026.
    assert.deepEqual(daysOf(await supplier.claims(e, 0, undefined, "2026-12-17")), { "HAR-2026-Q3": "47", "HAR-2026-Q2": "139" });
    // On its due date a claim is not yet past due; the next day it is.
    assert.deepEqual(daysOf(await supplier.claims(e, 0, undefined, "2026-07-31")), { "HAR-2026-Q3": null, "HAR-2026-Q2": null });
    assert.deepEqual(daysOf(await supplier.claims(e, 0, undefined, "2026-08-01")), { "HAR-2026-Q3": null, "HAR-2026-Q2": "1" });
    // The column sorts by number, most overdue first.
    const sorted = await supplier.claims(e, 0, { sort: { col: "days_past_due", dir: "desc" } }, "2026-12-17");
    assert.deepEqual(sorted.rows.map(r => r.reference), ["HAR-2026-Q2", "HAR-2026-Q3"]);
  } finally { c.close?.(); }
});

test("S16: a claim with nothing owed, or not yet submitted, is never past due", async () => {
  const { c, e } = await fixture();
  try {
    await loadPlaygroundClaims(e, "owner", "2026-12-06");
    // A draft is not owed yet; a claim settled in full owes nothing.
    c.query(`UPDATE supplier_claims SET status='draft' WHERE reference='HAR-2026-Q2'`);
    c.query(`UPDATE supplier_claims SET status='cancelled' WHERE reference='HAR-2026-Q3'`);
    assert.deepEqual(daysOf(await supplier.claims(e, 0, undefined, "2026-12-17")), { "HAR-2026-Q3": null, "HAR-2026-Q2": null });
    await assert.rejects(supplier.claims(e, 0, undefined, "17/12/2026"));
  } finally { c.close?.(); }
});
