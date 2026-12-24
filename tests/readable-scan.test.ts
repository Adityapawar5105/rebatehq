// Sharing programme PR 4.8: the search for readable text finds a planted value wherever it could hide, says where, and never says what.
import test from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { EventEmitter } from "node:events";
import { gzipSync } from "node:zlib";
import { assertSealed, finder, scanDatabase, scanLogs, watch } from "../scripts/readable-scan.mjs";
import { testDatabase } from "./helpers/database";

const VALUES = ["Zwölf Ventile & Söhne 4711", "MARKED-SKU-9f3e77", "98765.4321"], look = finder(VALUES);

test("a planted value is found in every simple way to write it down, at any position, and the message does not repeat it", () => {
  const around = (b: Buffer | string, n: number) => Buffer.concat([randomBytes(n), Buffer.from(b as never), randomBytes(50)]);
  for (const [i, v] of VALUES.entries()) {
    for (const [how, data] of Object.entries({ text: Buffer.from(v), "utf-16": Buffer.from(v, "utf16le"), hex: Buffer.from(Buffer.from(v).toString("hex")), HEX: Buffer.from(Buffer.from(v).toString("hex").toUpperCase()), address: Buffer.from("/x?name=" + encodeURIComponent(v)), form: Buffer.from(new URLSearchParams({ q: v }).toString()), json: Buffer.from(JSON.stringify({ a: v })) }))
      for (const n of [0, 1, 7]) assert.equal(look.find(around(data, n))?.value, i, `${how} of value ${i} at ${n}`);
    for (let n = 0; n < 9; n++) for (const enc of ["base64", "base64url"] as const) assert.equal(look.find(around(v, n).toString(enc))?.value, i, `${enc} of value ${i} after ${n} bytes`);
  }
  assert.throws(() => look.none("x MARKED-SKU-9f3e77", "a place"), (e: Error) => /a place: planted value 1 \(text\)/.test(e.message) && !e.message.includes("9f3e77"));
  assert.equal(look.find(randomBytes(2_000_000)), null); assert.throws(() => finder(["12.50"]), /by chance/); assert.throws(() => finder([])); const growing = [VALUES[0]], later = finder(growing); assert.equal(later.find(VALUES[1]), null); growing.push(VALUES[1]); assert.equal(later.find(VALUES[1])?.value, 1);
});

test("what is stored has to look encrypted: no known file, no text, no packed text", () => {
  assertSealed(randomBytes(60_000), "a piece"); assertSealed(randomBytes(100), "a short one");
  const duck = randomBytes(60_000); duck.write("DUCK", 8); const parquet = randomBytes(60_000); parquet.write("PAR1");
  for (const [why, data] of [["gzip", gzipSync(randomBytes(60_000))], ["DuckDB", duck], ["Parquet", parquet], ["look encrypted", Buffer.from("price list ".repeat(6000))]] as const) assert.throws(() => assertSealed(data, "a piece"), new RegExp(why));
});

test("the whole database is read, in every schema and type, and the search has to find what is certainly there", async () => {
  const db: any = await testDatabase(); try {
    await db.exec("CREATE SCHEMA hidden; CREATE TABLE hidden.\"Odd \"\"name\" (a jsonb, b bytea, c text[]); INSERT INTO hidden.\"Odd \"\"name\" VALUES ('{\"who\":\"somebody-certain\"}', NULL, NULL)");
    const r = await scanDatabase(db, look, "somebody-certain"); assert.ok(r.tables > 20 && r.rows > 0); await assert.rejects(scanDatabase(db, look, "nobody-of-that-name"), /did not find/);
    for (const [column, value] of [["a", JSON.stringify({ deep: [{ name: VALUES[0] }] })], ["b", Buffer.from(VALUES[1])], ["c", [VALUES[2]]]] as const) {
      await db.query(`INSERT INTO hidden."Odd ""name"(${column}) VALUES($1)`, [value]); await assert.rejects(scanDatabase(db, look, "somebody-certain"), /the database \(hidden\.Odd "name\): planted value/); await db.exec(`DELETE FROM hidden."Odd ""name" WHERE ${column} IS NOT NULL AND (a IS NULL OR a->>'who' IS NULL)`);
    }
  } finally { await db.close(); }
});

test("logs and the browser's traffic: found, and a log or an upload that could not be looked into fails", async () => {
  scanLogs({ app: "GET /home known-person", storage: "" }, look, { app: "known-person" }); assert.throws(() => scanLogs({ app: "x " + VALUES[1] }, look, {}), /the log app/); assert.throws(() => scanLogs({ app: "GET /home" }, look, { app: "known-person" }), /missing/); assert.throws(() => scanLogs({}, look, { app: "known-person" }), /missing/);
  const url = "http://127.0.0.1:54321/storage/v1/object/vault-sync/t/u/v/0", request = (o: { url?: string; body?: Buffer | null; headers?: object } = {}) => ({ url: () => o.url ?? url, method: () => "POST", postDataBuffer: () => o.body === undefined ? randomBytes(99) : o.body, allHeaders: async () => o.headers ?? {} });
  const early = new EventEmitter(), run = async (fill: (c: EventEmitter) => void) => { const c = Object.assign(new EventEmitter(), { pages: () => [early] }), w = watch(c, look); fill(c); return w.settle(); }, text = (type: string, body: string) => ({ url: () => "http://127.0.0.1:3000/api/x", status: () => 200, headers: () => ({ "content-type": type }), body: async () => Buffer.from(body) });
  const fine = await run(c => { c.emit("request", request()); c.emit("response", text("application/json", "{}")); c.emit("console", { text: () => "ready" }); }); assert.deepEqual([fine.requests, fine.answers, fine.sentBytes, fine.uploads.size], [1, 1, 99, 1]);
  for (const [what, fill] of Object.entries<(c: EventEmitter) => void>({ body: c => c.emit("request", request({ body: Buffer.from(VALUES[0]!) })), address: c => c.emit("request", request({ url: url + "?q=" + encodeURIComponent(VALUES[0]!) })), headers: c => c.emit("request", request({ headers: { "x-name": VALUES[1] } })), answer: c => c.emit("response", text("text/html", VALUES[1]!)), console: c => c.emit("console", { text: () => VALUES[2] }),
    "live message": c => { const page = new EventEmitter(), socket = new EventEmitter(); c.emit("page", page); page.emit("websocket", socket); socket.emit("framesent", { payload: VALUES[1] }); }, "a page that was open before": () => { const socket = new EventEmitter(); early.emit("websocket", socket); socket.emit("framereceived", { payload: Buffer.from(VALUES[2]!) }); }, "no body": c => c.emit("request", request({ body: null })) })) await assert.rejects(run(fill), (e: Error) => !VALUES.some(v => e.message.includes(v)), what);
});
