// Sharing programme PR 4.3: one saved vault is sent as the person's newest cloud copy, against the real handler, the real SQL and the Storage rules.
import test from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { cloud, dropped, snapshot } from "./helpers/vault-cloud";
import { PIECE_BYTES, piecePath } from "../lib/vault-sync/limits";
import { copyKey, manifestHash, openPiece, sliceHash, wrapPiece } from "../lib/vault-sync/pieces";
import { EMPTY_RECORD, unsent } from "../lib/vault-sync/record";
import { cleanUp, purgeOlder, type Snapshot } from "../lib/vault-sync/upload";

/** Opens the newest copy as another computer of the person will (PR 4.4), and says whether it is this saved vault. */
async function same(c: ReturnType<Awaited<ReturnType<typeof cloud>>["computer"]>, s: Snapshot & { bytes: Uint8Array }) {
  const head = await c.transport.head(), copy = head.copies[0], key = await copyKey(await c.transport.share(copy.version), copy.version, "scope"), slices: Uint8Array[] = [];
  for (let n = 0; n < copy.chunks; n++) { const p = await openPiece(key, { version: copy.version, count: copy.chunks }, n, await c.transport.get(piecePath(c.a.tenantId, c.a.userId, copy.version, n))); assert.ok(p, "piece " + n); slices.push(p); }
  assert.equal(copy.manifestHash, await manifestHash(s.bytes.length, await Promise.all(slices.map(x => sliceHash(x as Uint8Array<ArrayBuffer>))))); return Buffer.concat(slices).equals(Buffer.from(s.bytes));
}

test("a piece opens only with the server's half, in its own place, unchanged", async () => {
  const share = new Uint8Array(randomBytes(32)), c = { version: crypto.randomUUID(), count: 3 }, key = await copyKey(share, c.version, "me"), slice = new Uint8Array(randomBytes(500)), piece = await wrapPiece(key, c, 1, slice);
  assert.equal(piece.length, 528); assert.ok(Buffer.from((await openPiece(key, c, 1, piece))!).equals(Buffer.from(slice))); assert.ok(!Buffer.from(await wrapPiece(key, c, 1, slice)).equals(Buffer.from(piece)), "never the same bytes twice");
  const other = async (k: CryptoKey, x = c, n = 1, p = piece) => openPiece(k, x, n, p); const changed = new Uint8Array(piece); changed[40] ^= 1;
  for (const p of [other(key, c, 0), other(key, c, 2), other(key, { ...c, count: 4 }), other(key, c, 1, changed), other(key, c, 1, piece.slice(0, 20)), other(await copyKey(new Uint8Array(randomBytes(32)), c.version, "me")), other(await copyKey(share, crypto.randomUUID(), "me")), other(await copyKey(share, c.version, "you"))]) assert.equal(await p, null);
  assert.equal(key.extractable, false); assert.notEqual(await manifestHash(10, ["a", "b"]), await manifestHash(10, ["b", "a"]));
});

test("saved vaults go up one after the other and open again; nothing readable is stored, and replaced copies make room", async () => {
  const w = await cloud(), c = w.computer(w.owner);
  try {
    const progress: number[] = [], first = snapshot(); assert.deepEqual(await c.send(first, { progress: n => progress.push(n) }), { state: "sent", sequence: 1 }); assert.deepEqual(progress, [1, 2, 3]); assert.ok(await same(c, first));
    for (const b of w.bytes.values()) for (let n = 0; n < 3; n++) assert.equal(Buffer.from(b).indexOf(Buffer.from(first.bytes.slice(n * PIECE_BYTES, n * PIECE_BYTES + 32))), -1, "not even the encrypted vault itself");
    assert.deepEqual(await c.send(first), { state: "current", sequence: 1 }); assert.equal(c.count("begin"), 1);
    let last = first; for (let i = 2; i <= 5; i++) { last = snapshot(); assert.deepEqual(await c.send(last), { state: "sent", sequence: i }); } assert.ok(await same(c, last));
    const head = await c.transport.head(); assert.deepEqual(head.copies.map(x => x.sequence), [5, 4, 3]); assert.deepEqual(head.replaced, []); assert.equal(w.bytes.size, 9, "the pieces of replaced copies are gone");
    assert.deepEqual([c.record().agreed!.sequence, c.record().sent!.snapshot, c.record().pending], [5, last.name, null]); assert.ok(!JSON.stringify(c.record()).includes(Buffer.from(await c.transport.share(head.copies[0].version)).toString("base64")));
  } finally { await w.close(); }
});

test("a connection that drops, an answer that gets lost and a restart cost seconds, never the copy", async () => {
  const w = await cloud(), c = w.computer(w.owner);
  try {
    // One lost request and one lost answer: asked again.
    c.faults.before = (name, n) => name === "put" && n === 2 ? dropped() : undefined; c.faults.after = (name, n) => name === "put" && n === 1 ? dropped() : undefined;
    const a = snapshot(); assert.equal((await c.send(a)).state, "sent"); assert.equal(c.count("begin"), 1); assert.equal(c.count("get"), 1, "the piece that was already there was compared"); assert.ok(await same(c, a));
    // The connection goes for good after five pieces; the app is closed. Next time it goes on where it was.
    const b = snapshot(7 * PIECE_BYTES + 9); let puts = 0; c.faults.after = () => undefined; c.faults.before = name => name === "put" && ++puts > 5 ? dropped() : undefined;
    assert.deepEqual(await c.send(b), { state: "later" }); assert.equal(c.record().pending!.done, 4); const begun = c.count("begin"), sentBefore = w.bytes.size; assert.equal(sentBefore, 3 + 5);
    c.faults.before = () => undefined; assert.equal((await c.send(b)).state, "sent"); assert.equal(c.count("begin"), begun, "the same upload"); assert.ok(await same(c, b));
    // The answer to the last step is lost for good, then a restart: the copy is recognised as ours.
    const d = snapshot(); c.faults.after = name => name === "advance" ? dropped() : undefined; assert.deepEqual(await c.send(d), { state: "later" }); assert.ok(c.record().pending); c.faults.after = () => undefined;
    assert.deepEqual(await c.send(d), { state: "current", sequence: 3 }); assert.equal(c.record().pending, null); assert.equal((await c.send(snapshot())).state, "sent");
  } finally { await w.close(); }
});

test("a piece that is there but is not ours is never taken for ours", async () => {
  const w = await cloud(), c = w.computer(w.owner);
  try {
    const s = snapshot(); let planted = "";
    c.faults.before = async (name, n) => { if (name !== "put" || n !== 2) return; const p = c.record().pending!; planted = p.version; const path = piecePath(w.owner.tenantId, w.owner.userId, p.version, 1); w.bytes.set(path, new Uint8Array(randomBytes(500))); await w.db.query("INSERT INTO storage.objects(bucket_id,name,metadata) VALUES('vault-sync',$1,'{\"size\":500}'::jsonb)", [path]); };
    assert.equal((await c.send(s)).state, "sent"); assert.notEqual(c.record().agreed!.version, planted, "another upload took its place"); assert.equal(c.count("begin"), 2); assert.ok(await same(c, s));
  } finally { await w.close(); }
});

test("another computer saved first: this one stops, sends nothing over it, and says whose copy is newer", async () => {
  const w = await cloud(), desk = w.computer(w.owner), laptop = w.computer(await w.addComputer());
  try {
    await desk.send(snapshot());
    // A computer that knows nothing (new, or its record is gone) never sends over a copy that is there.
    const r = await laptop.send(snapshot()); assert.equal(r.state, "behind"); assert.equal(r.state === "behind" && r.newest.deviceId, desk.a.deviceId); assert.equal(laptop.count("begin"), 0);
    const head = await desk.transport.head(); await laptop.store.update(x => ({ ...x, agreed: { version: head.copies[0].version, sequence: 1 } }));
    // Both start from copy 1. The laptop finishes while the desk computer is still sending.
    const mine = snapshot(), theirs = snapshot(); let done = false; const put = desk.transport.put;
    desk.transport.put = async (...x) => { await put(...x); if (!done) { done = true; assert.equal((await laptop.send(theirs)).state, "sent"); } }; const lost = await desk.send(mine); assert.equal(lost.state, "behind"); assert.ok(await same(laptop, theirs)); assert.equal((await laptop.transport.head()).sequence, 2); desk.forget(); assert.equal((await desk.send(mine)).state, "behind");
  } finally { await w.close(); }
});

test("a removed computer drops open uploads: this one asks, and begins again; without permission it stops", async () => {
  const w = await cloud(), c = w.computer(w.owner), other = await w.addComputer();
  try {
    await c.send(snapshot()); let once = false; c.faults.after = async (name) => { if (name === "put" && !once) { once = true; await w.db.query("UPDATE public.licence_device SET status='revoked' WHERE id=$1::uuid", [other.deviceId]); } };
    const s = snapshot(), begun = c.count("begin"); assert.equal((await c.send(s)).state, "sent"); assert.equal(c.count("begin"), begun + 2); assert.ok(await same(c, s));
    await w.db.query("UPDATE public.workspace_licence SET valid_until=now()-interval '1 minute'"); assert.deepEqual(await c.send(snapshot()), { state: "off" }); await w.db.query("UPDATE public.workspace_licence SET valid_until=now()+interval '9 days'");
    await w.db.query("DELETE FROM public.vault_sync_session WHERE session_id=$1::uuid", [w.signs.id(w.owner)]); assert.deepEqual(await c.send(snapshot()), { state: "signin" });
  } finally { await w.close(); }
});

test("told to stop, it never becomes the newest copy; a deleted cloud copy stays deleted; a file that is gone and a full store say so", async () => {
  const w = await cloud(), c = w.computer(w.owner);
  try {
    await c.send(snapshot()); const stop = new AbortController(); let puts = 0; c.faults.after = name => { if (name === "put" && ++puts === 3) stop.abort(); };
    assert.deepEqual(await c.send(snapshot(), { signal: stop.signal }), { state: "stopped" }); assert.equal(c.count("advance"), 1); assert.equal((await c.transport.head()).sequence, 1); c.faults.after = () => undefined;
    const gone = snapshot(); assert.deepEqual(await c.send({ ...gone, file: Object.assign(new Blob([gone.bytes as Uint8Array<ArrayBuffer>]), { slice: () => ({ arrayBuffer: () => Promise.reject(new DOMException("gone", "NotFoundError")) }) }) as unknown as Blob }), { state: "gone" });
    // No room: replaced copies whose pieces were never deleted are cleaned up first, once.
    const row = `INSERT INTO public.vault_sync_version(tenant_id,user_id,device_id,generation,state,chunks,bytes) SELECT '${w.owner.tenantId}','${w.owner.userId}','${w.owner.deviceId}',1,'dropped',1,100 FROM generate_series(1,200)`; await w.db.query(row); assert.equal((await c.send(snapshot())).state, "sent");
    await w.db.query(row); c.transport.tidy = async () => 200; assert.deepEqual(await c.send(snapshot()), { state: "full" });
    await w.db.query("UPDATE public.vault_sync_head SET version_id=NULL"); await w.db.query("UPDATE public.vault_sync_version SET state='dropped'"); assert.deepEqual(await c.send(snapshot()), { state: "deleted" });
  } finally { await w.close(); }
});

test("what counts as something to send", () => {
  const sent = { snapshot: "s", generation: "9" }; assert.equal(unsent(EMPTY_RECORD), false, "team data that arrived is no edit"); assert.equal(unsent({ ...EMPTY_RECORD, edit: "3" }), true); assert.equal(unsent({ ...EMPTY_RECORD, edit: "9", sent }), false); assert.equal(unsent({ ...EMPTY_RECORD, edit: "10", sent }), true, "numbers, not text");
});

test("PR 4.6: deleted, a copy cannot be opened by anyone and its pieces go, also after a lost connection; a new one starts only where it is asked for", async () => {
  const w = await cloud(); try {
    const c = w.computer(w.owner); assert.equal((await c.send(snapshot())).state, "sent"); const version = c.record().agreed!.version; assert.equal((await c.transport.share(version)).length, 32); assert.ok(w.bytes.size > 0);
    await c.transport.drop(true); await assert.rejects(c.transport.share(version), "the server still gives its half of the key"); assert.ok(w.bytes.size > 0, "the connection broke before the pieces went");
    c.store.update(r => ({ ...r, agreed: null, sent: null })); assert.equal((await c.send(snapshot())).state, "deleted", "it came back by itself");
    await cleanUp(c.transport, await c.transport.head(), w.owner.tenantId, w.owner.userId); assert.equal(w.bytes.size, 0); assert.deepEqual((await c.transport.head()).replaced, []);
    const seen = (await c.transport.head()).sequence; await c.store.update(r => ({ ...r, restart: seen - 1 })); assert.equal((await c.send(snapshot())).state, "deleted", "asked for before the last delete");
    await c.store.update(r => ({ ...r, restart: seen })); assert.deepEqual(await c.send(snapshot()), { state: "sent", sequence: seen + 1 }); assert.equal(c.record().restart, null, "once");
  } finally { await w.close(); }
});

test("PR 4.6: once a vault with a new passphrase is the newest copy, the earlier ones go for good; not before, not over another computer's copy, and again after a lost connection", async () => {
  const w = await cloud(); try {
    const c = w.computer(w.owner), versions = async () => (await c.transport.head()).copies.map(x => x.version), purge = () => purgeOlder(c.transport, c.store, w.owner.tenantId, w.owner.userId), note = (s: { generation: string }) => c.store.update(r => ({ ...r, edit: s.generation, purge: s.generation }));
    for (let i = 0; i < 2; i++) await c.send(snapshot()); const old = await versions(); assert.equal(old.length, 2); const next = snapshot(); await note(next); assert.equal(await purge(), false); assert.deepEqual(await versions(), old, "dropped before the new one was there");
    c.faults.before = name => name === "drop" ? dropped() : undefined; assert.equal((await c.send(next)).state, "sent", "the copy counts, whatever happens after it"); assert.equal((await versions()).length, 3); assert.equal(c.record().purge, next.generation, "forgotten");
    c.faults.before = () => undefined; assert.equal(await purge(), true); assert.deepEqual(await versions(), [c.record().agreed!.version]); assert.equal(c.record().purge, null); for (const v of old) await assert.rejects(c.transport.share(v), "the server still gives its half of the key"); assert.equal((await c.transport.share(c.record().agreed!.version)).length, 32);
    assert.ok([...w.bytes.keys()].every(k => k.includes(c.record().agreed!.version)), "pieces are left"); assert.equal(await purge(), false, "once");
    // In one go, as it normally runs.
    await c.send(snapshot()); const last = snapshot(); await note(last); await c.send(last); assert.equal((await versions()).length, 1); assert.equal(c.record().purge, null);
    // Another computer has saved since: which of the copies are older is not this one's to say.
    const other = w.computer(await w.addComputer(w.owner)); await other.store.update(r => ({ ...r, agreed: c.record().agreed })); await other.send(snapshot()); await c.store.update(r => ({ ...r, purge: "1" })); assert.equal(await purge(), false); assert.equal((await versions()).length, 2);
  } finally { await w.close(); }
});
