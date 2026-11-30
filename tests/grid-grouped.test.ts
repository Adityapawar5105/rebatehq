// QA retest (30 Nov 2026): a drill-down groups the pre-aggregate once for its page and its counts (gridPageGrouped)
// instead of twice (gridPage). Both must return the same rows, order and counts for every grid query.
import test from "node:test";
import assert from "node:assert/strict";
import { duckdbConnection } from "./helpers/duckdb-node";
import { gridPage, gridPageGrouped, gridQuery } from "../lib/grid/sql";
import type { GridSpec } from "../lib/grid/core";
import type { Engine } from "../lib/vault/engine";

const SPEC: GridSpec = { key: "text", lines: "int", pocket: "money", rate_value: "percent" };
test("QA 30 Nov: a grouped grid page and its counts come from one statement and equal the two-statement page", async () => {
  const c = await duckdbConnection();
  c.query("DROP TABLE IF EXISTS gg_lines"); c.query("CREATE TABLE gg_lines AS SELECT 'K' || (i % 37) AS k, i % 5 AS b, (i * 7919) % 1000 - 300 AS v FROM range(5000) t(i)");
  const e = { conn: { query: async (s: string) => c.query(s) } } as unknown as Engine;
  const base = (b: number) => `SELECT k AS key, count(*)::VARCHAR AS lines, sum(v)::VARCHAR AS pocket, sum(v) AS pocket_n, (sum(v) % 10000)::VARCHAR AS rate_value FROM gg_lines WHERE b <> ${b} GROUP BY k`;
  const queries: unknown[] = [undefined, { sort: { col: "pocket", dir: "asc" } }, { sort: { col: "key", dir: "desc" } }, { filters: [{ col: "key", values: ["K1", "K2", "K30"] }] },
    { filters: [{ col: "key", values: ["none"] }] }, { filters: [{ col: "lines", values: ["108", "109"] }], sort: { col: "lines", dir: "desc" } }, { filters: [{ col: "key", values: [null] }] }];
  for (const b of [0, 3]) for (const raw of queries) for (const [limit, offset] of [[10, 0], [10, 30], [100, 0], [5, 200]]) {
    const q = gridQuery(SPEC, raw), page = { fallback: "g.pocket_n DESC, g.key", limit, offset };
    const one = await gridPageGrouped(e, base(b), SPEC, q, page), two = await gridPage(e, base(b), SPEC, q, page);
    assert.deepEqual(JSON.parse(JSON.stringify(one, (_, v) => typeof v === "bigint" ? String(v) : v)), JSON.parse(JSON.stringify(two, (_, v) => typeof v === "bigint" ? String(v) : v)), JSON.stringify({ b, raw, limit, offset }));
  }
  // A distinct list or totals still take the general path, with the same page.
  const q = gridQuery(SPEC, { distinct: { col: "key" }, totals: ["pocket"] }), page = { fallback: "g.pocket_n DESC, g.key", limit: 10, offset: 0 };
  const one = await gridPageGrouped(e, base(1), SPEC, q, page);
  assert.ok(one.grid.distinct && one.grid.totals?.pocket);
  c.query("DROP TABLE gg_lines");
});
