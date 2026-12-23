// Sharing programme PR 4.4: a computer without a vault fetches the newest cloud copy, against the real handler, the real SQL and the Storage rules.
import test from "node:test";
import assert from "node:assert/strict";
import { cloud, dropped, snapshot } from "./helpers/vault-cloud";
import { PIECE_BYTES, piecePath } from "../lib/vault-sync/limits";
import { download, vaultBytes, type DownloadDeps, type Part } from "../lib/vault-sync/download";

type Cloud = Awaited<ReturnType<typeof cloud>>; type Computer = ReturnType<Cloud["computer"]>;
/** The part file: what is written stays, also when the app is closed. `room` is the free space in slices. */
function disk(room = Infinity) {
  const slices = new Map<number, Uint8Array<ArrayBuffer>>(), log: string[] = [];
  const part: Part = { async read(n) { return slices.get(n) ?? null; }, async write(n, s) { if (slices.size >= room) throw new DOMException("no room", "QuotaExceededError"); log.push("w" + n); slices.set(n, new Uint8Array(s)); }, async clear() { log.push("clear"); slices.clear(); } };
  return { part, slices, log, all: () => Buffer.concat([...slices].sort((a, b) => a[0] - b[0]).map(x => x[1])) };
}
const fetchTo = (c: Computer, d: ReturnType<typeof disk>, over: Partial<DownloadDeps> = {}) => download({ transport: c.transport, record: c.store, part: d.part, scope: "scope", tenantId: c.a.tenantId, userId: c.a.userId, signal: new AbortController().signal, wait: async () => undefined, ...over });
/** The person's first computer has sent `s`; the second one is approved and signed in. */
async function two(size?: number) { const w = await cloud(), first = w.computer(w.owner), s = snapshot(size); assert.equal((await first.send(s)).state, "sent"); const a = await w.addComputer(); await w.signs.on(a); return { w, first, s, second: w.computer(a) }; }

test("the second computer gets exactly the saved file, with progress, and nothing on it says the copy is its own yet", async () => {
  const { w, s, second } = await two();
  try {
    const d = disk(), seen: string[] = [], r = await fetchTo(second, d, { progress: (n, of) => seen.push(`${n}/${of}`) });
    assert.equal(r.state, "ready"); assert.equal(r.state === "ready" && r.bytes, s.bytes.length); assert.ok(d.all().equals(Buffer.from(s.bytes))); assert.deepEqual(seen, ["1/3", "2/3", "3/3"]);
    assert.deepEqual([second.record().agreed, second.record().sent, second.record().on], [null, null, false], "that is written after the vault was opened and saved");
    // Opening it needs a passphrase; a wrong one means another try, which fetches nothing again.
    const gets = second.count("get"); assert.equal((await fetchTo(second, d)).state, "ready"); assert.equal(second.count("get"), gets); assert.ok(!JSON.stringify(second.record()).includes(Buffer.from(await second.transport.share((await second.transport.head()).copies[0].version)).toString("base64")));
  } finally { await w.close(); }
});

test("a dropped connection and a reload go on where it was; what is on disk is checked again", async () => {
  const { w, s, second } = await two(9 * PIECE_BYTES + 5);
  try {
    const d = disk(); let n = 0; second.faults.before = name => name === "get" && ++n > 6 ? dropped() : undefined;
    assert.deepEqual(await fetchTo(second, d), { state: "later" }); assert.equal(second.record().fetching!.done, 4); second.faults.before = () => undefined;
    const before = second.count("get"); assert.equal((await fetchTo(second, d)).state, "ready"); assert.equal(second.count("get") - before, 6, "pieces 5 to 10"); assert.ok(d.all().equals(Buffer.from(s.bytes)));
    // The same after a stop, with a slice that changed on disk, and with one that is missing: fetched anew, never used.
    for (const harm of [() => { d.slices.get(2)![9] ^= 1; }, () => { d.slices.delete(1); }, () => { d.slices.set(0, new Uint8Array(12)); }]) { harm(); assert.equal((await fetchTo(second, d)).state, "ready"); assert.ok(d.all().equals(Buffer.from(s.bytes))); }
    const stop = new AbortController(), e = disk(); second.forget(); assert.deepEqual(await fetchTo(second, e, { signal: stop.signal, progress: p => { if (p === 5) stop.abort(); } }), { state: "stopped" }); assert.equal((await fetchTo(second, e)).state, "ready"); assert.equal(e.log.filter(x => x === "w0").length, 1);
  } finally { await w.close(); }
});

test("a changed, swapped or missing piece is never opened, and is said to be damaged", async () => {
  const { w, second } = await two();
  try {
    const v = (await second.transport.head()).copies[0].version, at = (n: number) => piecePath(w.owner.tenantId, w.owner.userId, v, n), keep = new Map(w.bytes);
    const change = new Uint8Array(keep.get(at(1))!); change[500] ^= 1;
    for (const harm of [() => w.bytes.set(at(1), change), () => { w.bytes.set(at(0), keep.get(at(1))!); w.bytes.set(at(1), keep.get(at(0))!); }, () => w.bytes.set(at(2), keep.get(at(2))!.slice(0, 40))]) {
      harm(); const d = disk(); second.forget(); assert.deepEqual(await fetchTo(second, d), { state: "damaged", version: at(1).split("/")[2] }); assert.equal(d.slices.size, 0); assert.equal(second.record().fetching, null); for (const [k, b] of keep) w.bytes.set(k, b);
    }
    await w.db.query("DELETE FROM storage.objects WHERE name=$1", [at(1)]); assert.deepEqual(await fetchTo(second, disk()), { state: "damaged", version: at(1).split("/")[2] });
    // The server names other numbers than the saved copy has: refused before a byte is written.
    assert.equal(vaultBytes({ chunks: 3, bytes: 3 * 28 }), null); assert.equal(vaultBytes({ chunks: 1, bytes: 28 }), null); assert.equal(vaultBytes({ chunks: 1, bytes: 29 }), 1); assert.equal(vaultBytes({ chunks: 1, bytes: PIECE_BYTES + 29 }), null);
    const head = await second.transport.head(), lied = { ...second.transport, head: async () => ({ ...head, copies: head.copies.map(c => ({ ...c, manifestHash: "0".repeat(64) })) }) }; w.bytes.clear(); for (const [k, b] of keep) w.bytes.set(k, b);
    await w.db.query("INSERT INTO storage.objects(bucket_id,name,metadata) VALUES('vault-sync',$1,'{\"size\":500}'::jsonb)", [at(1)]).catch(() => undefined); second.forget(); assert.deepEqual(await fetchTo(second, disk(), { transport: lied }), { state: "damaged", version: at(1).split("/")[2] });
  } finally { await w.close(); }
});

test("another computer saves while the download runs: the newest copy is opened, but never waited for without end", async () => {
  const { w, first, second } = await two();
  try {
    const next = snapshot(); let once = true; const d = disk();
    assert.equal((await fetchTo(second, d, { transport: { ...second.transport, get: async p => { const b = await second.transport.get(p); if (once) { once = false; await first.send(next); } return b; } } })).state, "ready"); assert.ok(d.all().equals(Buffer.from(next.bytes)));
    let saves = 0, last = next; const e = disk(); second.forget();
    const r = await fetchTo(second, e, { transport: { ...second.transport, get: async p => { const b = await second.transport.get(p); if (p.endsWith("/0")) { saves++; last = snapshot(); await first.send(last); } return b; } } });
    assert.equal(r.state, "ready"); assert.equal(saves, 3, "after two newer ones it takes what it has"); assert.ok(e.all().length === next.bytes.length && !e.all().equals(Buffer.from(last.bytes)));
  } finally { await w.close(); }
});

test("nothing to fetch, no room, no access, no sign-in: each says so and leaves nothing behind", async () => {
  const { w, second } = await two();
  try {
    const d = disk(1); assert.deepEqual(await fetchTo(second, d), { state: "full" }); assert.deepEqual([d.slices.size, second.record().fetching], [0, null]);
    const waiting = { ...w.owner, deviceId: crypto.randomUUID() }; await w.db.query("INSERT INTO public.licence_device(id,tenant_id,user_id,status) VALUES($1::uuid,$2::uuid,$3::uuid,'pending')", [waiting.deviceId, waiting.tenantId, waiting.userId]); const c = w.computer(waiting), e = disk(); assert.notEqual((await fetchTo(c, e)).state, "ready"); assert.equal(e.slices.size, 0); assert.equal(c.count("share") + c.count("get"), 0, "a computer that waits for approval gets nothing");
    // Approved, but this sign-in never proved which computer it is (PR 4.2).
    const untied = { ...w.owner, deviceId: crypto.randomUUID() }; await w.db.query("INSERT INTO public.licence_device(id,tenant_id,user_id,status) VALUES($1::uuid,$2::uuid,$3::uuid,'pending')", [untied.deviceId, untied.tenantId, untied.userId]); await w.db.query("UPDATE public.licence_device SET status='active' WHERE id=$1::uuid", [untied.deviceId]);
    const u = w.computer(untied), g = disk(); assert.deepEqual(await fetchTo(u, g), { state: "signin" }); assert.deepEqual([g.slices.size, u.count("share") + u.count("get")], [0, 0]);
    await w.db.query("UPDATE public.licence_device SET status='revoked' WHERE id=$1::uuid", [second.a.deviceId]); second.forget(); const f = disk(); assert.notEqual((await fetchTo(second, f)).state, "ready"); assert.equal(f.slices.size, 0);
    const stranger = w.manager; await w.signs.on(stranger); assert.deepEqual((await fetchTo(w.computer(stranger), disk())).state === "ready", false);
  } finally { await w.close(); }
});
