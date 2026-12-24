// Stress test S14 (17 Dec 2026): malformed input to any worker command is refused in plain words, never with a TypeError
// or an engine error. Every command in ACTION_CAP gets eight malformed shapes (every field missing, null, a number, text,
// an array, an object, a negative number, a huge number) as an Owner on Scale, on an empty vault and on one with data.
// A refusal must be one of our own errors (VaultError, StudioError, RelayError), whose message is fixed text.
import "./helpers/locks";
import test from "node:test";
import assert from "node:assert/strict";
import { duckdbConnection } from "./helpers/duckdb-node";
import { schemaSql, tablesFor, SCHEMA_VERSION } from "../lib/vault/schema";
import { VaultService } from "../lib/vault/service";
import { VaultLicence } from "../lib/vault/licence";
import { dispatch } from "../lib/vault/dispatch";
import { demoStorage, demoClaims } from "../lib/vault/demo";
import { ACTION_CAP } from "../lib/roles/access";
import { VaultError, type Action, type Request } from "../lib/vault/protocol";
import { StudioError } from "../lib/studio/formats";
import { RelayError } from "../lib/relay/protocol";
import { msg } from "../lib/i18n/core";

/** Commands that reach browser-only APIs (IndexedDB, navigator.storage) before they read their input; Node has neither. */
const BROWSER_ONLY = new Set<Action>(["backupStatus", "folderGet", "folderPickup", "folderSet", "storage"]);
const SHAPES: [string, unknown][] = [["missing", undefined], ["null", null], ["number", 42], ["text", "x"], ["array", []], ["object", {}], ["negative", -1], ["huge", "999999999999999999999999"]];

async function service(withData: boolean) {
  const c = await duckdbConnection();
  for (const t of [...tablesFor(SCHEMA_VERSION)].reverse()) c.query(`DROP TABLE IF EXISTS ${t}`);
  c.query(schemaSql(SCHEMA_VERSION));
  c.query(`INSERT INTO vault_meta(id,schema_version,tier,scope,audit_tip,audit_count,pricing_revision) VALUES(1,${SCHEMA_VERSION},'scale','unit','tip',0,0);
INSERT INTO pricing_settings VALUES(1,'owner1','Olivia',7);
INSERT INTO role_assignments VALUES('owner1','Olivia','owner','owner1','2025-01-01');`);
  if (withData) c.query(`INSERT INTO products(product_id,description,category,uom,current_cost,list_price,barcode) VALUES('P1','Ball valve','Valves','EA',4321,12000,'0012345678905'),('P2','Gate valve','Valves','EA',NULL,9000,NULL);
INSERT INTO customers(customer_id,name,tier,branch,region) VALUES('C1','Acme','T01','North','East'),('C2','Beta','T02','South','West');
INSERT INTO price_guardrails(id,scope,start,target,floor,tier,category) VALUES('g1','unit_price',11000,10000,8000,'T01','Valves');
INSERT INTO price_matrix(id,product_id,category,customer_id,tier,qty_break,price,valid_from,valid_to) VALUES('m1','P1','Valves',NULL,'T01',0,10500,'2025-01-01',NULL);`);
  const s = new VaultService(() => undefined) as unknown as Record<string, unknown>;
  s.engine = { conn: { query: async (sql: string) => c.query(sql), cancelSent: async () => undefined }, warm: "writable" };
  s.identity = { userId: "owner1", tenantId: "t" };
  // An in-memory storage and a Scale entitlement stand in for OPFS and a signed licence (not the Playground: demo stays off).
  s.storage = demoStorage(); (s.storage as unknown as { markReady: () => void }).markReady();
  const licence = new VaultLicence(""); licence.demo(demoClaims()); s.licence = licence;
  s.writable = async () => s.engine; s.save = async () => undefined; s.touch = () => undefined;
  return { service: s as unknown as VaultService, close: () => c.close?.() };
}

async function fuzz(withData: boolean) {
  const { service: s, close } = await service(withData), found: string[] = [];
  try {
    for (const action of Object.keys(ACTION_CAP) as Action[]) {
      if (BROWSER_ONLY.has(action)) continue;
      for (const [label, bad] of SHAPES) {
        // Every field the command reads gets the same malformed value.
        const data = label === "missing" ? {} : new Proxy({}, { get: (_t, k) => k === "then" || typeof k === "symbol" ? undefined : bad, has: () => true });
        const error = await dispatch(s, { id: "1", action, data } as unknown as Request, { signal: () => new AbortController().signal, progress: () => undefined }).then(() => null, (e: unknown) => e);
        if (error === null) continue;
        if (error instanceof VaultError || error instanceof StudioError || error instanceof RelayError) { assert.ok(error.message.trim().length > 10, `${action} ${label}: a refusal says why`); continue; }
        found.push(`${action} (${label}): ${(error as Error)?.constructor?.name}: ${String((error as Error)?.message).slice(0, 100)}`);
      }
    }
  } finally { close(); }
  return found;
}

test("S14: no worker command answers malformed input with a TypeError or an engine error, on an empty vault", async () => {
  assert.deepEqual(await fuzz(false), []);
});

test("S14: the same on a vault with products, customers, a guardrail and a price", async () => {
  assert.deepEqual(await fuzz(true), []);
});

test("S14: the shapes that used to crash are refused with the plain input message", async () => {
  const { service: s, close } = await service(true);
  try {
    const call = (action: string, data: unknown) => dispatch(s, { id: "1", action, data } as unknown as Request, { signal: () => new AbortController().signal, progress: () => undefined });
    const plain = (e: unknown) => e instanceof VaultError && e.code === "INPUT" && e.message === msg("vault.badInput");
    // Text where an id was expected (was "text.replaceAll is not a function").
    for (const action of ["priceRollback", "quoteGuidance", "quoteCrossSell", "quoteOutcome", "sourceRemovePreview", "priceLandedCheck"]) await assert.rejects(call(action, new Proxy({}, { get: (_t, k) => typeof k === "string" && k !== "then" ? 42 : undefined })), plain, action);
    // An input that is not an object (was "Cannot read properties of null").
    for (const action of ["competitorAdd", "marginBridge", "pricePlan"]) await assert.rejects(call(action, { input: null }), plain, action);
    // A grid offset that is not a number pages from the start instead of reaching SQL as NaN.
    const page = await call("productList", { offset: {}, grid: undefined }) as { rows: unknown[] };
    assert.ok(Array.isArray(page.rows));
  } finally { close(); }
});
