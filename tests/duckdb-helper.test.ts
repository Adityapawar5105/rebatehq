// Stress test S3 (17 Dec 2026): the Quote Desk test file hung on a fresh machine without network access. Its
// `current_date - 200` needs DuckDB's ICU extension, and the test helper let DuckDB download it, a request that never
// returned there. The vault engine has extension autoload off (lib/vault/engine.ts); the helper now matches it.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { duckdbConnection } from "./helpers/duckdb-node";

test("S3: the test database never downloads an extension, as the vault engine never does", async () => {
  const c = await duckdbConnection();
  try {
    const setting = (name: string) => String(c.query(`SELECT current_setting('${name}') AS v`).toArray()[0].v);
    assert.equal(setting("autoload_known_extensions"), "false");
    assert.equal(setting("autoinstall_known_extensions"), "false");
    const started = Date.now();
    assert.throws(() => c.query("SELECT current_date - 1 AS d"), /icu/i, "a query that needs ICU must fail with a named error, not start a download");
    assert.ok(Date.now() - started < 5_000);
  } finally { c.close(); }
  assert.match(readFileSync("lib/vault/engine.ts", "utf8"), /autoinstall_known_extensions=false; SET autoload_known_extensions=false/);
});

