// Sharing programme PR 3.5: a vault put back from a backup, a send that broke off, and a bad connection never undo what the team has.
import test from "node:test";
import assert from "node:assert/strict";
import { count, prices, send, sentCount, setPrice, settle, start, value } from "./helpers/two-publishers";
import { RelayError } from "../lib/relay/protocol";

test("a send that broke off before its data was stored does not lock its own sender out", async () => {
  const w = await start();
  try {
    const [owner, po, rep] = w.people, open = po.s.relaySession;
    po.s.relaySession = async (signal: AbortSignal) => { const s = await open(signal); s.transport.chunks.put = async () => { throw new RelayError("NETWORK", "gone"); }; return s; };
    await setPrice(po, "P1", 9900); await send(po); po.s.relaySession = open; assert.equal(rep.price(), "10500");
    po.s.republishAt = 1; await po.tick(); await settle(w); for (const p of [owner, po, rep]) assert.equal(p.price(), "9900");
  } finally { await w.close(); }
});

test("a restored backup with an edit in it brings no old value back and sends nothing", async () => {
  const w = await start();
  try {
    const [owner, po, rep] = w.people, TABLES = ["price_matrix", "shared_pack_rows", "shared_edits", "shared_published", "shared_books", "relay_state"];
    await setPrice(owner, "P1", 9900); assert.equal(count(owner, "shared_edits"), 1); for (const t of TABLES) owner.c.query(`CREATE TEMP TABLE bk_${t} AS SELECT * FROM ${t}`);
    await send(owner); await settle(w); await setPrice(po, "P1", 9700); await setPrice(po, "P4", 8800); await send(po); await settle(w); const n = await sentCount(w);
    for (const t of TABLES) owner.c.query(`DELETE FROM ${t}; INSERT INTO ${t} SELECT * FROM bk_${t}`); assert.equal(value(owner, "P1"), "9900");
    await send(owner); await settle(w); for (const p of [owner, po, rep]) assert.deepEqual([value(p, "P1"), value(p, "P4"), prices(p)], ["9700", "8800", 5]); assert.equal(await sentCount(w), n, "nothing new to send"); assert.equal(count(owner, "shared_edits", "kind<>'kept'"), 0);
  } finally { await w.close(); }
});

test("only this computer's own signed sends may be gone over", async () => {
  const w = await start();
  try {
    const [owner, po] = w.people; await setPrice(owner, "P1", 9900); await send(owner); await setPrice(po, "P2", 9100); await po.tick(); await send(po);
    const s = owner.session(); await s.sync(); assert.equal(await s.packOwnOnly("book"), null, "someone else's version");
    const t = (s as any).transport, real = t.packPage, swap = (change: (v: any) => any) => { t.packPage = async (p: any, a: string) => { const x = await real(p, a); return { ...x, versions: x.versions.map(change) }; }; };
    swap(v => ({ ...v, senderDevice: owner.actor.deviceId })); assert.equal(await s.packOwnOnly("book"), null, "a version said to be ours without our signature");
  } finally { await w.close(); }
});

test("a role change goes out although the data cannot be received", async () => {
  const w = await start();
  try {
    const [owner, po, rep] = w.people; await setPrice(po, "P1", 9900); await send(po); await w.damage("book");
    await owner.s.gridChange([{ kind: "role", userId: rep.actor.userId, role: "accountant" }]); await owner.tick();
    assert.equal(Number((await w.db.query("SELECT count(*)::int AS n FROM public.relay_epoch")).rows[0].n), 2); assert.equal((await w.versions("book")).at(-1)!.d, po.actor.deviceId, "the damaged pack waits");
    await po.tick(); owner.s.republishAt = 1; await owner.tick(); await settle(w); assert.equal(value(owner, "P1"), "9900");
  } finally { await w.close(); }
});

test("a sender that looks for news with nothing new makes one read for all its lists", async () => {
  const w = await start();
  try {
    const [owner] = w.people, open = owner.s.relaySession; for (let i = 0; i < 2; i++) await owner.tick(); let heads = 0, pages = 0;
    owner.s.relaySession = async (signal: AbortSignal) => { const s = await open(signal), t = s.transport, h = t.packHeads, p = t.packPage; t.packHeads = () => { heads++; return h(); }; t.packPage = (...a: [string, string]) => { pages++; return p(...a); }; return s; };
    await owner.tick(); assert.deepEqual([heads, pages], [1, 0]);
  } finally { await w.close(); }
});

test("a restored backup that meets a bad connection does not send its old copy over its own newer sends", async () => {
  const TABLES = ["price_matrix", "shared_pack_rows", "shared_edits", "shared_published", "shared_books", "relay_state"];
  for (const code of ["NETWORK", "LIMIT", "ACCESS"]) {
    const w = await start();
    try {
      const [owner, po, rep] = w.people, open = owner.s.relaySession, back = () => { for (const t of TABLES) owner.c.query(`DELETE FROM ${t}; INSERT INTO ${t} SELECT * FROM bk_${t}`); };
      for (const t of TABLES) owner.c.query(`CREATE TEMP TABLE bk_${t} AS SELECT * FROM ${t}`);
      await setPrice(owner, "P1", 9900); await send(owner); await setPrice(owner, "P2", 8800); await send(owner); await settle(w); const n = await sentCount(w);
      back(); assert.equal(value(owner, "P1"), "10500");
      owner.s.relaySession = async (signal: AbortSignal) => { const s = await open(signal); s.transport.chunks.get = async () => { throw new RelayError(code, "for a moment"); }; return s; };
      await setPrice(owner, "P5", 7000); await send(owner); assert.equal(await sentCount(w), n, code + ": nothing goes over a send that arrived"); assert.equal(value(rep, "P1"), "9900");
      // The waiting edit goes out with the retry a minute later.
      owner.s.relaySession = open; assert.ok(owner.s.republishAt > Date.now()); owner.s.republishAt = 1; await owner.tick(); await settle(w);
      for (const p of [owner, po, rep]) assert.deepEqual(["P1", "P2", "P5"].map(id => value(p, id)), ["9900", "8800", "7000"], code);
    } finally { await w.close(); }
  }
});

test("a restored backup takes in its own finished sends and goes over only the one that broke off", async () => {
  const TABLES = ["price_matrix", "shared_pack_rows", "shared_edits", "shared_published", "shared_books", "relay_state"], w = await start();
  try {
    const [owner, po, rep] = w.people; for (const t of TABLES) owner.c.query(`CREATE TEMP TABLE bk_${t} AS SELECT * FROM ${t}`);
    await setPrice(owner, "P1", 9900); await send(owner); await settle(w); const kept = new Set(w.objects.keys()); await setPrice(owner, "P2", 8800); await send(owner); for (const k of [...w.objects.keys()]) if (!kept.has(k)) w.objects.delete(k);
    for (const t of TABLES) owner.c.query(`DELETE FROM ${t}; INSERT INTO ${t} SELECT * FROM bk_${t}`);
    await setPrice(owner, "P5", 7000); await send(owner); owner.s.republishAt = 1; await owner.tick(); await settle(w);
    for (const p of [owner, po, rep]) assert.deepEqual(["P1", "P5"].map(id => value(p, id)), ["9900", "7000"]);
  } finally { await w.close(); }
});
