// QA report (10 Dec 2026, RHQ-02 and RHQ-05): a Professional vault failed to commit a 1,000,000-line sales file and a
// Scale vault failed to review a 2,000,000-line one, both inside DuckDB's 512 MB budget. The importer copied every raw
// value into a stage table, typed it into a second table, and then selected and sorted every typed row in a single
// statement. Sales files that carry all their own fields are now typed straight from the converted CSV (the raw cells
// stay only for rejected rows), product and customer IDs are deduplicated before the check against the vault, and the
// lines are inserted in slices of 50,000 rows inside the same transaction.
// The 512 MB limit cannot be reached with a test-sized file, so this runs 300,000 lines under a proportionally smaller
// limit (176 MB: the sliced import needs about 160 MB at this size, the staged one more than 192 MB). The old path must fail at that limit, or the test says nothing. Each test file runs in its own process.
import test from "node:test";
import assert from "node:assert/strict";
import type { Settings } from "../lib/studio/formats";
import { ROLE_FIELDS } from "../lib/studio/formats";
import { checkStageSize, salesWorkload, commitSql, createStage, retainRejectedSales, salesInsertRanges, validate, type StagedFile } from "../lib/studio/load";
import { schemaSql, tablesFor, SCHEMA_VERSION } from "../lib/vault/schema";
import type { Engine } from "../lib/vault/engine";
import { duckdbConnection, rows as q } from "./helpers/duckdb-node";

const LINES = 300_000, LIMIT = "176MB", REJECT_EVERY = 5000;
const base: Settings = { sheet: null, headerRow: 0, headerDepth: 1, delimiter: ",", encoding: "utf-8", decimal: "dot", dateFormat: "YYYY-MM-DD" };
const file: StagedFile = { ord: 0, role: "sales_history", name: "sales.csv", bytes: 1, fingerprint: "", alignment: [], settings: base, keyed: false, headers: [], colOffset: 0 };
// The shape of the QA fixture: unique line IDs, 100 products, 200 customers, five lines to an invoice, every column text.
const scan = `SELECT 0 AS file_ord, (i+2)::BIGINT AS src_row, (i+1)::VARCHAR AS line_id, 'INV-' || ((i // 5)+1) AS invoice_id,
 'HX-' || ((i % 100)+1) AS product_id, 'DIST-' || ((i % 200)+1) AS customer_id, '2026-07-' || lpad(((i % 28)+1)::VARCHAR, 2, '0') AS sale_date,
 CASE WHEN i % ${REJECT_EVERY} = 0 THEN 'broken' ELSE ((i % 5)+1)::VARCHAR END AS quantity, ((100 + i % 160) || '.00') AS list_amount,
 ((i % 9) || '.25') AS discount_amount, '2.00' AS freight_amount, '1.25' AS rebate_amount, ((48 + i % 45) || '.00') AS cost_amount, NULL::VARCHAR AS line_type
 FROM range(${LINES}) t(i)`;

async function fresh() {
  const c = await duckdbConnection();
  c.query("DROP VIEW IF EXISTS rebate_sales"); for (const t of [...tablesFor(SCHEMA_VERSION)].reverse()) c.query(`DROP TABLE IF EXISTS ${t}`);
  for (const t of ["st_sales_history", "ty_sales_history", "studio_files", "studio_messages"]) c.query(`DROP TABLE IF EXISTS temp.${t}`);
  c.query(schemaSql(SCHEMA_VERSION));
  c.query(`INSERT INTO vault_meta(id,schema_version,tier,scope,audit_tip,audit_count) VALUES(1,${SCHEMA_VERSION},'professional','unit','tip',0);
INSERT INTO source_files VALUES ('s0','sales.csv','sales_history',1,'2026-07-01');
CREATE TEMP TABLE studio_files AS SELECT * FROM (VALUES (0,'s0')) AS s(file_ord,source_id);
CREATE TEMP TABLE studio_messages AS SELECT * FROM (VALUES (0,'quantity:invalid','quantity','invalid')) AS m(file_ord,code,column_name,message);`);
  return { c, engine: { conn: { query: async (s: string) => c.query(s) } } as unknown as Engine };
}
const columns = ROLE_FIELDS.sales_history.map(f => f.name);

test("RHQ-02/05: a sales file is typed from its converted CSV, committed in slices, and fits a small memory limit", async () => {
  assert.deepEqual(columns.slice(0, 3), ["line_id", "invoice_id", "product_id"], "the scan above follows the sales field order");
  const { c, engine } = await fresh();
  try {
    c.query(`SET memory_limit='${LIMIT}'`);
    const sources = new Map([[0, scan]]);
    await validate(engine, "sales_history", [file], null, sources);
    await retainRejectedSales(engine, sources);
    const rejected = Math.ceil(LINES / REJECT_EVERY);
    assert.equal(q(c, "SELECT count(*)::VARCHAR AS n FROM st_sales_history")[0].n, String(rejected), "only rejected rows keep their raw cells");
    const ranges = await salesInsertRanges(engine);
    assert.equal(ranges.length, Math.ceil(LINES / 50_000) + 1, "slices of 50,000 source rows; the header row offsets the first");
    c.query(`BEGIN; ${commitSql(new Set(["sales_history"]), ranges, new Set(["sales_history"]))}\nCOMMIT;`);
    assert.deepEqual(q(c, "SELECT (SELECT count(*) FROM sales_lines)::VARCHAR AS lines, (SELECT count(*) FROM products)::VARCHAR AS products, (SELECT count(*) FROM customers)::VARCHAR AS customers, (SELECT count(*) FROM rejected_rows)::VARCHAR AS rejected")[0],
      { lines: String(LINES - rejected), products: "100", customers: "200", rejected: String(rejected) });
    assert.equal(q(c, "SELECT count(DISTINCT line_id)::VARCHAR AS n FROM sales_lines")[0].n, String(LINES - rejected));
    assert.equal(q(c, "SELECT min(source_row)::VARCHAR AS lo, max(source_row)::VARCHAR AS hi FROM sales_lines").map(r => r.lo + "-" + r.hi)[0], "3-" + String(LINES + 1), "source rows stay the file's own row numbers");
  } finally { c.query("SET memory_limit='512MB'"); c.close(); }
});

test("RHQ-02/05: the old staged path does not fit the same limit, so the test above is a real guard", async () => {
  const { c, engine } = await fresh();
  try {
    c.query(`SET memory_limit='${LIMIT}'`);
    let failed = "";
    try {
      await createStage(engine, "sales_history");
      c.query(`INSERT INTO st_sales_history SELECT * FROM (${scan})`);
      await validate(engine, "sales_history", [file], null);
      c.query(`BEGIN; ${commitSql(new Set(["sales_history"]))}\nCOMMIT;`);
    } catch (error) { failed = String((error as Error).message ?? error); try { c.query("ROLLBACK"); } catch { /* no transaction was open */ } }
    assert.match(failed, /out of memory/i, "the unsliced import must still run out of memory at this limit");
  } finally { c.query("SET memory_limit='512MB'"); c.close(); }
});

test("import review separates the licence cap from joined, wide and rejection-heavy working sets", () => {
  assert.doesNotThrow(() => checkStageSize(2_000_000, 238_000_000, false, 0));
  assert.doesNotThrow(() => checkStageSize(200_000, 36_000_000, true, 40_000, 100));
  for (const [n, bytes, headers, rejected] of [[2_000_000, 410_000_000, 0, 0],
    [1_250_000, 121_000_000, 250_000, 0], [1_000_000, 100_000_000, 0, 500_000]]) {
    assert.throws(() => checkStageSize(n, bytes, !!headers, headers, rejected), { code: "MEMORY" });
  }
});

test("import workload includes existing products, sales, long IDs and rejects", async () => {
  const { c, engine } = await fresh();
  try {
    c.query("CREATE TEMP TABLE ty_sales_history AS SELECT '0000123456789012345' product_id, 'C1' customer_id, 'I1' invoice_id, NULL::VARCHAR err FROM range(1000)");
    const assess = (n: number) => salesWorkload(engine, BigInt(200000), BigInt(2000000), BigInt(n));
    assert.deepEqual(await assess(0), { customers: 1, compact: false, fits: true });
    assert.deepEqual(await assess(100000), { customers: 1, compact: true, fits: true });
    assert.equal((await assess(500000)).fits, false);
  } finally { c.close(); }
});

test("Large rejects preserve original source numbers, Unicode and quoted records", async () => {
  const { CsvWriter, rejectedCsv } = await import("../lib/studio/rows");
  const all = new CsvWriter("internal"), expected = new CsvWriter("internal");
  for (const writer of [all, expected]) {
    writer.header(["invoice", "notes"]);
    if (writer === all) writer.row(["001", "valid"], 2);
    writer.row(["001", 'Crédit "A"\nsecond line'], 5);
    writer.row(["001", "雪, 2"], 8);
  }
  const input = all.blob();
  assert.equal(await (await rejectedCsv(input, new Set([8,5]))).text(), await expected.blob().text());
  await assert.rejects(rejectedCsv(input, new Set([7])));
});
