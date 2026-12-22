// Sharing programme PR 3.3: the sharing status, how long changes take, and what of it the diagnostics file may hold.
import test from "node:test";
import assert from "node:assert/strict";
import { duckdbConnection } from "./helpers/duckdb-node";
import { schemaSql, tablesFor, SCHEMA_VERSION } from "../lib/vault/schema";
import { KEPT, LONGEST_MS, Timings } from "../lib/sharing/timing";
import { supportStatus } from "../lib/ops-status";
import { VaultService } from "../lib/vault/service";
import { ACTIONS } from "../lib/roles/access";

test("times: nearest-rank median and p95, the newest are kept, and a computer that slept is not a slow update", () => {
  const t = new Timings(); assert.deepEqual(t.summary(), { count: 0, medianMs: null, p95Ms: null });
  for (const ms of [-1, NaN, Infinity, LONGEST_MS + 1]) t.add(ms); assert.equal(t.summary().count, 0);
  t.add(1200.4); assert.deepEqual(t.summary(), { count: 1, medianMs: 1200, p95Ms: 1200 });
  const many = new Timings(); for (let i = 100; i >= 1; i--) many.add(i); assert.deepEqual(many.summary(), { count: 100, medianMs: 50, p95Ms: 95 });
  for (let i = 0; i < KEPT; i++) many.add(7); assert.deepEqual(many.summary(), { count: KEPT, medianMs: 7, p95Ms: 7 });
});

test("the diagnostics file gets the mode and whole numbers, never a name, a pack or anything else", () => {
  const base = { build: "abc1234", backup: null, online: true, syncWarning: false, sharing: true, writable: true, elapsed: 1 };
  const health = { mode: "live", last: { name: "Priya", at: "2026-12-22T10:00:00Z", packs: ["book"] }, sent: { count: 3, medianMs: 5100, p95Ms: 6200 }, applied: { count: 2, medianMs: 900.6, p95Ms: 1500 } };
  const out = supportStatus({ ...base, health }); assert.equal(out.schema, 2);
  assert.deepEqual(out.updates, { mode: "live", editToSent: { count: 3, medianMs: 5100, p95Ms: 6200 }, sentToApplied: { count: 2, medianMs: 901, p95Ms: 1500 } }); assert.ok(!/Priya|book|2026-12/.test(JSON.stringify(out)));
  const none = { count: 0, medianMs: null, p95Ms: null }; assert.deepEqual(supportStatus(base).updates, { mode: "unknown", editToSent: none, sentToApplied: none });
  const planted = supportStatus({ ...base, health: { mode: "Acme Ltd", sent: { count: "12.50" as never, medianMs: "x" as never, p95Ms: -4 }, applied: { ...none, note: "P-1" } as never } }); assert.deepEqual(planted.updates, { mode: "unknown", editToSent: none, sentToApplied: none });
});

test("the status: off before joining, checking without a live connection, and a rep is not told about cost", async () => {
  const c = await duckdbConnection();
  try {
    for (const table of [...tablesFor(SCHEMA_VERSION)].reverse()) c.query(`DROP TABLE IF EXISTS ${table}`);
    c.query(schemaSql(SCHEMA_VERSION)); c.query("INSERT INTO role_assignments VALUES('rep','Raj','sales_rep','o','2025-01-01'),('sm','Sam','sales_manager','o','2025-01-01'),('o','Olive','owner','o','2025-01-01')");
    const as = (userId: string, door: string[] | null, joined = true) => {
      const s = new VaultService(() => undefined) as unknown as Record<string, unknown>;
      s.engine = { conn: { query: async (sql: string) => c.query(sql) } }; s.identity = { userId, tenantId: "t" }; s.licence = { tier: "professional", assert() {}, guard() {}, view: () => null, claims: { tier: "professional" } };
      s.relayStateRead = async () => joined ? { identity: {}, epochs: [{}] } : { identity: {}, epochs: [] }; s.bell = door && { door: { state: () => ({ joined: door }) } };
      return s as unknown as VaultService;
    };
    assert.deepEqual([(await as("rep", null, false).shareHealth()).mode, (await as("rep", null).shareHealth()).mode, (await as("rep", []).shareHealth()).mode, (await as("rep", ["book"]).shareHealth()).mode], ["off", "checking", "checking", "live"]);
    assert.equal((await as("rep", null).shareHealth()).last, null);
    const book = (pack: string, name: string, at: string, via = "relay") => c.query(`INSERT INTO shared_books(pack,version,publisher_id,publisher_name,published_at,received_at,via,rows,content_hash) VALUES('${pack}','1','p','${name}','${at}','${at}','${via}',1,'h')`);
    book("book", "Priya", "2026-12-22T10:00:00.000Z"); book("guards", "Priya", "2026-12-22T09:59:30.000Z"); book("items", "Priya", "2026-12-20T10:00:00.000Z"); book("customers", "Olive", "2026-12-22T09:59:59.000Z"); book("contracts", "File", "2026-12-23T10:00:00.000Z", "file"); book("cost", "Pat", "2026-12-22T11:00:00.000Z");
    assert.deepEqual((await as("rep", null).shareHealth()).last, { name: "Priya", at: "2026-12-22T10:00:00.000Z", packs: ["book", "guards"] });
    assert.deepEqual((await as("sm", null).shareHealth()).last, { name: "Pat", at: "2026-12-22T11:00:00.000Z", packs: ["cost"] });
    assert.deepEqual([ACTIONS.shareHealth.cap, ACTIONS.shareHealth.mode], ["collaborate", "read"]);
  } finally { c.close(); }
});
