// Sharing programme PR 3.4: the team is told when nobody who sends the data has RebateHQ open, and nothing about any person is kept for it.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { duckdbConnection } from "./helpers/duckdb-node";
import { schemaSql, tablesFor, SCHEMA_VERSION } from "../lib/vault/schema";
import { SENDER_OPEN_MS, senderOpen } from "../lib/sender-open";
import { SenderSchema } from "../lib/relay/protocol";
import { VaultService } from "../lib/vault/service";

test("one yes per workspace, which runs out by itself", async () => {
  delete process.env.UPSTASH_REDIS_REST_URL; delete process.env.UPSTASH_REDIS_REST_TOKEN;
  const t = 1_000_000; assert.deepEqual(await senderOpen("a", false, t), { open: false });
  assert.deepEqual(await senderOpen("a", true, t), { open: true }); assert.deepEqual(await senderOpen("a", false, t + SENDER_OPEN_MS - 1), { open: true }); assert.deepEqual(await senderOpen("b", false, t), { open: false }, "another workspace is told nothing");
  assert.deepEqual(await senderOpen("a", false, t + SENDER_OPEN_MS), { open: false }); assert.ok(SENDER_OPEN_MS > 2 * 60_000, "two missed minutes are not an absence");
});

test("the shared store gets a hash and an expiry only, and no answer from it is 'not known', never 'closed'", async context => {
  const sent: string[] = [], real = globalThis.fetch; let down = false;
  context.after(() => { globalThis.fetch = real; delete process.env.UPSTASH_REDIS_REST_URL; delete process.env.UPSTASH_REDIS_REST_TOKEN; });
  process.env.UPSTASH_REDIS_REST_URL = "https://redis.invalid"; process.env.UPSTASH_REDIS_REST_TOKEN = "test";
  globalThis.fetch = (async (_: unknown, init: RequestInit) => { if (down) return new Response("no", { status: 500 }); const body = String(init.body); sent.push(body); return Response.json((JSON.parse(body) as string[][]).map(c => ({ result: c[0] === "exists" ? 0 : "OK" }))); }) as typeof fetch;
  const tenant = "71000000-0000-4000-8000-000000000001"; assert.deepEqual(await senderOpen(tenant, true), { open: true }); assert.deepEqual(await senderOpen(tenant, false), { open: false });
  assert.equal(sent.length, 2); assert.ok(!sent.join().includes(tenant)); assert.match(sent[0], /"md:sender:[0-9a-f]{24}"/); assert.ok(sent[0].includes(String(SENDER_OPEN_MS)));
  down = true; assert.deepEqual(await senderOpen(tenant, false), { open: null });
});

test("the answer holds a yes, a no or nothing, and the route refuses anything else beside the question", () => {
  assert.throws(() => SenderSchema.parse({ open: true, name: "Priya" })); assert.deepEqual(SenderSchema.parse({ open: null }), { open: null });
  const route = readFileSync("app/api/relay/route.ts", "utf8"); assert.match(route, /has\('open'\)&&\(mode!=='sender'\|\|u\.searchParams\.get\('open'\)!=='1'\)/); assert.match(route, /if\(mode==='sender'\)\{if\(crossSiteFetch[\s\S]{0,320}authorizeSender\(db,actor,here\)\);return json\(await senderOpen/);
});

test("the page's line: only on a computer that receives, only when closed is certain, and never about cost to a rep", async () => {
  const c = await duckdbConnection();
  try {
    for (const table of [...tablesFor(SCHEMA_VERSION)].reverse()) c.query(`DROP TABLE IF EXISTS ${table}`);
    c.query(schemaSql(SCHEMA_VERSION)); c.query("INSERT INTO role_assignments VALUES('rep','Raj','sales_rep','o','2025-01-01'),('sm','Sam','sales_manager','o','2025-01-01'),('o','Olive','owner','o','2025-01-01')");
    const book = (pack: string, name: string, at: string, via = "relay") => c.query(`INSERT INTO shared_books(pack,version,publisher_id,publisher_name,published_at,received_at,via,rows,content_hash) VALUES('${pack}','1','p','${name}','${at}','2026-12-23T00:00:00.000Z','${via}',1,'h')`);
    const as = (userId: string, answer: boolean | null | Error, receiving = true) => {
      let asked = 0; const s = new VaultService(() => undefined) as unknown as Record<string, unknown>;
      s.engine = { conn: { query: async (sql: string) => c.query(sql) } }; s.identity = { userId, tenantId: "t" }; s.licence = { tier: "professional", assert() {}, guard() {}, view: () => null, claims: { tier: "professional" } };
      s.receivingPacks = async () => receiving ? new Map([["book", "Priya"]]) : null; s.relaySession = async () => ({ server: { sender: async (here: boolean) => { asked++; assert.equal(here, false); if (answer instanceof Error) throw answer; return { open: answer }; } } });
      return { state: () => (s as unknown as VaultService).senderState(), asked: () => asked };
    };
    assert.equal(await as("rep", false).state(), null, "nothing received yet");
    book("book", "Priya", "2026-12-21T17:40:00.000Z"); book("guards", "Olive", "2026-12-20T10:00:00.000Z"); book("contracts", "File", "2026-12-23T10:00:00.000Z", "file"); book("cost", "Pat", "2026-12-22T11:00:00.000Z");
    const rep = as("rep", false); assert.deepEqual(await rep.state(), { name: "Priya", at: "2026-12-21T17:40:00.000Z" }); await rep.state(); assert.equal(rep.asked(), 1, "at most about one question a minute");
    assert.equal((await as("sm", false).state())!.name, "Pat");
    for (const answer of [true, null, new Error("offline")]) assert.equal(await as("rep", answer).state(), null);
    const sender = as("o", false, false); assert.equal(await sender.state(), null); assert.equal(sender.asked(), 0, "a computer that sends does not ask");
  } finally { c.close(); }
});
