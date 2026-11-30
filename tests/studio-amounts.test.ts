// QA retest (30 Nov 2026): a 1M-line CSV spent 51 to 66 s in one validation statement, because DuckDB-Wasm parses
// text into a 128-bit DECIMAL(20,6) about 25 times slower than into a 64-bit one and each amount was parsed six or
// more times per row. Amounts now try DECIMAL(18,6) first and are parsed once per row. These tests prove the values
// and the rejections are unchanged.
import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { duckdbConnection, rows } from "./helpers/duckdb-node";
import { schemaSql, TABLES, SCHEMA_VERSION } from "../lib/vault/schema";
import { amountDecimalSql, convertAmountSql, rateParts } from "../lib/vault/currency";
import { rhaSql } from "../lib/margin/sql";
import { createStage, resetStage, validate, type StagedFile } from "../lib/studio/load";
import { ROLE_FIELDS, type Role } from "../lib/studio/formats";
import type { Engine } from "../lib/vault/engine";

const EDGES = ["", " 1", "1 ", "1e2", "1E-3", "+1", "-1.005", "-0", "0.0000005", "0.0000004", "1.0000005", "1.00000049", "999999999999.9999995", "999999999999.999999", "999999999999.9999994",
  "1000000000000", "9999999999999.99", "99999999999999.5", "99999999999999.999999", "99999999999999999999", "1,5", "NaN", "inf", "0x10", "1_000", ".5", "5.", "00012.30", "  -12.345678901  ",
  "12345678901234567890.123", "abc", "1.2.3", "1\t", "-999999999999.9999995", "123456789012.1234565", "123456789012.1234575", "0", "12.50", "-12.50"];
/** The formula before the change, as the reference. */
const before = (x: string, rate: string) => { const p = rateParts(rate); return `TRY_CAST(${rhaSql(`CAST(try_cast(${x} AS DECIMAL(20,6))*1000000 AS HUGEINT)*${p.numerator}`, `CAST(${p.denominator * BigInt(10000)} AS HUGEINT)`)} AS BIGINT)`; };

test("QA 30 Nov: the 64-bit-first amount parse equals DECIMAL(20,6), and conversion equals the earlier formula", async () => {
  const c = await duckdbConnection();
  c.query("CREATE OR REPLACE TEMP TABLE amt(a VARCHAR)"); c.query(`INSERT INTO amt VALUES ${EDGES.map(v => `('${v.replaceAll("'", "''")}')`).join(",")}, (NULL)`);
  // Random amounts of every width, so both the 64-bit and the 128-bit parse run.
  c.query("INSERT INTO amt SELECT (CASE WHEN i%3=0 THEN '-' ELSE '' END) || (hash(i) % (10 ** (1 + i % 15))::UBIGINT)::VARCHAR || CASE WHEN i % 4 = 0 THEN '' ELSE '.' || lpad((hash(i*7) % 100000000)::VARCHAR, (1 + i % 9)::INTEGER, '0') END FROM range(20000) t(i)");
  const differ = rows(c, `SELECT count(*) FILTER (WHERE try_cast(a AS DECIMAL(20,6)) IS DISTINCT FROM ${amountDecimalSql("a")})::VARCHAR AS d, count(try_cast(a AS DECIMAL(18,6)))::VARCHAR AS small, count(try_cast(a AS DECIMAL(20,6)))::VARCHAR AS wide FROM amt`)[0];
  assert.equal(differ.d, "0"); assert.ok(Number(differ.small) > 1000 && Number(differ.wide) > Number(differ.small), "both parses exercised");
  assert.equal(rows(c, `SELECT typeof(${amountDecimalSql("a")}) AS t FROM amt LIMIT 1`)[0].t, "DECIMAL(20,6)");
  for (const rate of ["1", "1.3456", "0.000001", "250", "999999.999999999999"]) {
    const d = rows(c, `SELECT count(*) FILTER (WHERE ${before("a", rate)} IS DISTINCT FROM ${convertAmountSql("a", rate)})::VARCHAR AS d FROM amt`)[0].d;
    assert.equal(d, "0", `rate ${rate}`);
  }
});

// Mixed valid and invalid values per field type, in two files (one with generated line IDs).
const AMOUNTS = ["12.50", "0", "0.00", "-1.00", "", "1.234", "1.2345678", "999999999999.99", "9999999999999.99", "99999999999999.99", "1e3", "1,50", " 5", "abc", "007.10", "1000000000000.123456", "0.000001", "123456789012.123456"];
async function validated(role: Role, rate: string) {
  const c = await duckdbConnection();
  c.query("DROP VIEW IF EXISTS rebate_sales"); for (const t of [...TABLES].reverse()) c.query(`DROP TABLE IF EXISTS ${t}`);
  c.query(schemaSql(SCHEMA_VERSION));
  c.query(`INSERT INTO source_files VALUES('old','o.csv','sales_history',0,'x'); INSERT INTO products(product_id) VALUES('P1'); INSERT INTO customers(customer_id) VALUES('C1');
INSERT INTO sales_lines(source_id,line_id,product_id,customer_id,sale_date,quantity,list_cents,discount_cents,freight_cents,rebate_cents,cost_cents,source_row) VALUES('old',7,'P1','C1','2025-01-01',1,1,0,0,0,0,2)`);
  const e = { conn: { query: async (s: string) => c.query(s) }, db: {} } as unknown as Engine;
  await resetStage(e); await createStage(e, role);
  const pick = (j: number, arr: string[]) => `(CASE (i * ${j + 3} + i // 7) % ${arr.length} ${arr.map((v, k) => `WHEN ${k} THEN ${v === "" ? "NULL" : `'${v}'`}`).join(" ")} END)`;
  const cols = ROLE_FIELDS[role].map((f, j) => f.type === "amount" ? pick(j, AMOUNTS) : ["quantity", "quantity0", "rate"].includes(f.type) ? pick(j, ["1", "2.5", "-1", "0", "1.23456", "100", "100.5", "x", ""])
    : f.type === "date" ? pick(j, ["2025-01-02", "1899-12-31", "2025-02-30", "x", "", "2101-01-01"]) : f.type === "line_id" ? "CASE WHEN i % 50 = 0 THEN 'x' WHEN i % 61 = 0 THEN '7' ELSE (1 + i % 2500)::VARCHAR END"
    : pick(j, ["A", "B", "P1", "", "C1", "receipt", "return", "credit_memo", "tiered", "x".repeat(70)]));
  c.query(`INSERT INTO st_${role} SELECT i % 2, i + 1, ${cols.join(",")} FROM range(3000) t(i)`);
  const files = [0, 1].map(ord => ({ ord, role, name: "x", bytes: 0, fingerprint: "", alignment: [], settings: { fxRate: rate }, keyed: true, headers: [], colOffset: 0, generatedIds: ord === 1 && role === "sales_history" })) as unknown as StagedFile[];
  await validate(e, role, files, null);
  const all = c.query(`SELECT * FROM ty_${role} ORDER BY file_ord, src_row`).toArray().map(r => Object.values({ ...r }).map(v => v === null ? null : String(v)));
  const errors = Object.fromEntries(rows(c, `SELECT err, count(*)::VARCHAR AS n FROM ty_${role} WHERE err IS NOT NULL GROUP BY ALL ORDER BY ALL`).map(r => [r.err, r.n]));
  return { digest: createHash("sha256").update(JSON.stringify(all)).digest("hex").slice(0, 16), errors };
}

test("QA 30 Nov: validation gives the same typed rows and rejections as before on messy values", async () => {
  const got: Record<string, string> = {};
  for (const role of ["sales_history", "vendor_cost", "ar_aging"] as const) for (const rate of ["1", "1.3456"]) got[`${role} ${rate}`] = (await validated(role, rate)).digest;
  assert.deepEqual(got, EXPECTED_DIGESTS);
  // The rejections by first failing field, as before.
  assert.deepEqual((await validated("sales_history", "1")).errors, { "customer_id:invalid": "215", "customer_id:required": "171", "discount_amount:invalid": "15", "invoice_id:invalid": "300", "line_id:invalid": "60",
    "list_amount:invalid": "73", "product_id:invalid": "255", "product_id:required": "214", "quantity:invalid": "210", "quantity:required": "97", "sale_date:invalid": "951", "sale_date:required": "416" });
});

// Produced by validate() at 7a733c4 (before the change) on the same rows.
const EXPECTED_DIGESTS: Record<string, string> = { "sales_history 1": "4bd122263cde0c44", "sales_history 1.3456": "599fe393bdc1dbc1", "vendor_cost 1": "698ae7665d967c8e", "vendor_cost 1.3456": "8b56bf0cfe770d17",
  "ar_aging 1": "509813c73766d356", "ar_aging 1.3456": "0b0b726162c2636f" };
