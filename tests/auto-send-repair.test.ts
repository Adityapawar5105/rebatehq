// Sharing programme PR 1.4 (22 Dec 2026): a damaged copy is replaced without anyone asking, that never holds up a role change or
// loops, and a busy day stays inside the server's limits.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { RelayError } from "../lib/relay/protocol";
import { VaultService } from "../lib/vault/service";
import { due, stored, workspace } from "./helpers/send-workspace";

test("a damaged copy is asked for again by itself, once, and the publisher answers with that pack only", async () => {
  const w = await workspace(["owner", "pricing_owner", "sales_rep"]), real = Date.now;
  try {
    const [owner, second, rep] = w.people; await rep.sync(); await owner.session().sync(); await second.session().sync();
    await w.edit(owner, 10100); due(owner.s); await owner.tick(); await w.damage("book");
    await assert.rejects(w.people[2].s.receiveAll(rep.session(), undefined, false), (e: any) => /fresh copy/.test(e.message) || e.code === "SHARE");
    assert.equal(rep.price(), "10500", "the damaged copy changed nothing"); assert.equal(stored(rep.c).pending, null);
    await rep.session().sync(); const asked = () => rep.session().resends().filter((r: any) => r.device === rep.actor.deviceId); assert.deepEqual(asked().map(r => [r.pack, r.version]), [["book", "2"]]);
    const state = await rep.s.shareState(); assert.deepEqual(state.awaited.map((a: any) => a.pack), ["book"], "the page can say a fresh copy is on its way");
    await rep.sync(); await rep.session().sync(); assert.equal(asked().length, 1, "asked once for one version");
    // The other publisher did not send the damaged version, so it sends nothing (PR 3.5: it asks for a fresh copy itself); the sender answers once.
    const mark = w.puts.length; await second.tick(); assert.equal(w.puts.length, mark); await owner.tick(); assert.deepEqual(w.puts.slice(mark), ["book"]); assert.equal((await w.versions("book")).at(-1)!.kind, "snapshot");
    await owner.tick(); assert.equal(w.puts.length, mark + 1, "an answered request stays answered"); owner.s.resendDone.clear(); owner.s.resendAt.clear(); await owner.tick(); assert.equal(w.puts.length, mark + 1, "also after a restart");
    // If that copy is damaged too, the device waits an hour before it asks again.
    await w.damage("book"); await rep.sync(); await rep.session().sync(); assert.equal(asked().length, 1);
    const now = real(); Date.now = () => now + 3_700_000; await rep.sync(); Date.now = real; await rep.session().sync(); assert.deepEqual(asked().map(r => r.version), ["2", "3"]);
    await owner.tick(); await rep.sync(); assert.equal(rep.price(), "10100"); assert.deepEqual((await rep.s.shareState()).awaited, []);
    for (const p of w.people) assert.equal((await p.session().view()).rejected.length, 0, "a request is never shown as a rejected operation");
  } finally { Date.now = real; await w.close(); }
});

test("a network problem asks for nothing, and a request for data the person may not have is ignored", async () => {
  const w = await workspace(["owner", "sales_manager", "sales_rep"]);
  try {
    const [owner, manager, rep] = w.people; await rep.sync(); await manager.sync(); await owner.session().sync(); await w.edit(owner, 9900); due(owner.s); await owner.tick();
    const cut = rep.session(); await cut.sync(); const packReceive = cut.packReceive.bind(cut); cut.packReceive = async p => { if (p === "book") throw new RelayError("NETWORK", "offline"); return packReceive(p); };
    await assert.rejects(rep.s.receiveAll(cut, undefined, false), (e: any) => e.code === "NETWORK"); await rep.session().sync(); assert.equal(rep.session().resends().length, 0);
    // A Sales Rep's changed client asks for cost: the publisher does not send it again for them.
    const forged = rep.session(); await forged.sync(); await (forged as any).send(crypto.randomUUID(), "price_change", { kind: "resend", pack: "cost", version: "1" });
    const mark = w.puts.length; await owner.tick(); assert.equal(w.puts.length, mark);
    // Many requests for the same pack in a row get one full copy.
    const eager = manager.session(); await eager.sync(); for (const version of ["1", "2"]) await (eager as any).send(crypto.randomUUID(), "price_change", { kind: "resend", pack: "book", version });
    await owner.tick(); await owner.tick(); assert.deepEqual(w.puts.slice(mark), ["book"]);
  } finally { await w.close(); }
});

test("a fresh copy that cannot be sent never holds up a role change", async () => {
  const w = await workspace(["owner", "sales_manager", "sales_rep"]);
  try {
    const [owner, , rep] = w.people; await rep.sync(); await owner.session().sync(); await w.edit(owner, 9800); due(owner.s); await owner.tick(); await w.damage("book"); await rep.sync();
    owner.s.answerResends = async () => { throw new RelayError("LIMIT", "too large"); }; await owner.s.roleSet(rep.actor.userId, "Raj", "sales_manager");
    await owner.tick(); const epochs = Number((await w.db.query("SELECT count(*)::int AS n FROM public.relay_epoch")).rows[0].n); assert.equal(epochs, 2, "the new role was signed although the fresh copy failed");
    assert.equal((await owner.s.roleList()).sharing.waiting, null);
  } finally { await w.close(); }
});

test("a busy day of 2,000 sends stays far below the server's limits", async () => {
  const w = await workspace(["owner", "sales_manager", "sales_rep"]);
  try {
    const owner = w.people[0]; await owner.session().sync(); for (let i = 0; i < 5; i++) { await w.edit(owner, 9000 + i); due(owner.s); await owner.tick(); }
    const bytes = Number((await w.db.query("SELECT max(ciphertext_bytes)::int AS n FROM public.relay_pack_version")).rows[0].n), sql = readFileSync("supabase/migrations/20261129120000_review_r2_relay_quotas.sql", "utf8");
    const [, rows, total, minute] = sql.match(/relay_pack_version WHERE tenant_id=NEW\.tenant_id\)>=(\d+)[\s\S]*?ciphertext_bytes>(\d+)[\s\S]*?interval '1 minute'\)>=(\d+)/)!.map(Number);
    // Snapshots drop the versions before them (F10), but even with nothing dropped a month of busy days fits.
    assert.ok(2000 * 30 < rows, `${rows} versions`); assert.ok(2000 * 30 * bytes < total, `${bytes} bytes a version`); assert.ok(7 * 60_000 / VaultService.AUTO_PUBLISH_GAP_MS < minute, `${minute} a minute`);
    assert.equal((await w.db.query("SELECT count(*)::int AS n FROM public.relay_event")).rows[0].n, 0, "sending data writes no log event");
  } finally { await w.close(); }
});
