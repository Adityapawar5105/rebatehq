// Sharing programme PR 1.4 (22 Dec 2026): edits go to the team by themselves within seconds, what was not sent before the app was
// closed goes out later, and no screen has or mentions a publish button. Damaged copies and limits: auto-send-repair.test.ts.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import type { Grid } from "../lib/relay/protocol";
import { due, workspace } from "./helpers/send-workspace";

test("an edit is due five seconds after the last one, 15 seconds after the last send, and steady editing cannot hold it back", async () => {
  const w = await workspace(["owner", "sales_manager", "sales_rep"]), real = Date.now;
  try {
    const { s } = w.people[0], asked: number[] = []; s.onPublishDue((at: number) => { asked.push(at); }); let now = real(); Date.now = () => now;
    const start = now; await s.sharedChanged(); assert.equal(s.autoPublishDue(), start + 5_000); assert.deepEqual(asked, [start + 5_000], "the worker is told when, instead of waiting for its minute tick");
    for (let i = 0; i < 6; i++) { now += 4_000; await s.sharedChanged(); } assert.equal(s.autoPublishDue(), start + 15_000, "an edit every four seconds still goes out after 15");
    s.unsentSince = 0; s.lastAutoPublish = now; await s.sharedChanged(); assert.equal(s.autoPublishDue(), now + 15_000);
    s.unsentSince = 0; s.publishTook = 10_000; await s.sharedChanged(); assert.equal(s.autoPublishDue(), now + 40_000, "a very large vault sends less often, so it stays usable");
    s.publishDueAt = now + 4_000; s.flushSoon(); assert.equal(s.autoPublishDue(), now, "a hidden page sends at once"); assert.equal(asked.at(-1), now);
    s.publishDueAt = 0; const n = asked.length; s.flushSoon(); assert.equal(asked.length, n, "nothing waiting, nothing asked");
    const rep = w.people[2].s; await rep.sharedChanged(); assert.equal(rep.autoPublishDue(), 0, "a receiving seat never sends");
  } finally { Date.now = real; await w.close(); }
});

test("a price edit reaches the other vault with no button, and one send writes the vault to disk once", async () => {
  const w = await workspace(["owner", "sales_manager", "sales_rep"]);
  try {
    const [owner, , rep] = w.people; await rep.sync(); assert.equal(rep.price(), "10500");
    await owner.session().sync(); await w.edit(owner, 10400); due(owner.s); const before = owner.s.saves(), sent = w.puts.length;
    assert.equal(await owner.tick(), true); assert.deepEqual(w.puts.slice(sent), ["book"], "only the changed pack"); assert.ok(owner.s.saves() - before <= 2, `one save for the sync at most and one for the send, not one for each step (${owner.s.saves() - before})`);
    assert.equal((await w.versions("book")).at(-1)!.kind, "delta"); await rep.sync(); assert.equal(rep.price(), "10400"); assert.equal(owner.s.autoPublishDue(), 0);
  } finally { await w.close(); }
});

test("locking sends a waiting edit first; without a network it still locks, and the next unlock finds the edit", async () => {
  const w = await workspace(["owner", "sales_manager", "sales_rep"]);
  try {
    const [owner, , rep] = w.people, engine = owner.s.engine; owner.s.status = async () => ({}) as never; owner.s.closeMemory = undefined;
    const order: string[] = [], dispose = owner.s.dispose; owner.s.dispose = async () => { order.push("dispose"); }; const send = owner.s.publishAll.bind(owner.s); owner.s.publishAll = async (...a: any[]) => { const r = await send(...a as [any, any]); order.push("sent"); return r; };
    await w.edit(owner, 10300); await owner.s.autoLock(() => { order.push("screen locked"); });
    assert.deepEqual(order, ["screen locked", "sent", "dispose"], "the screen locks first, and the engine closes only after the send"); await rep.sync(); assert.equal(rep.price(), "10300");
    // No network: locking neither fails nor waits, and nothing is lost.
    order.length = 0; owner.s.publishDueAt = 0; await w.edit(owner, 10200); w.net.down = true; await owner.s.lock(); assert.deepEqual(order, ["dispose"]);
    owner.s.publishDueAt = 0; owner.s.republishAt = 0; owner.s.unsentSince = 0; owner.s.engine = engine; owner.s.dispose = dispose; w.net.down = false; // the next unlock
    assert.equal(await owner.s.findUnsent(), true); assert.ok(owner.s.autoPublishDue() > 0); due(owner.s); await owner.tick(); await rep.sync(); assert.equal(rep.price(), "10200");
    owner.s.publishDueAt = 0; assert.equal(await owner.s.findUnsent(), false, "nothing left to send"); assert.equal(owner.s.autoPublishDue(), 0);
  } finally { await w.close(); }
});

test("opening a second publisher's empty vault sends nothing over the team's data", async () => {
  const w = await workspace(["owner", "pricing_owner", "sales_rep"]);
  try {
    const [owner, second, rep] = w.people; await second.session().sync(); const before = (await w.versions("book")).length;
    assert.equal(await second.s.findUnsent(), false); await second.tick(); assert.equal((await w.versions("book")).length, before); await rep.sync(); assert.equal(rep.price(), "10500");
    // The device that signed the newest keys and closed before sending the data finishes that at the next unlock.
    const again = owner.session(), v = await again.view(); await again.rotate(v.devices.map((d: any) => ({ deviceId: d.deviceId, fingerprint: d.fingerprint })), (_u: string[], prev: Grid | null) => prev!);
    assert.equal(await second.s.findUnsent(), false, "not the other publisher's job"); assert.equal(await owner.s.findUnsent(), true); due(owner.s); await owner.tick(); assert.equal((await w.versions("book")).at(-1)!.kind, "snapshot");
  } finally { await w.close(); }
});

test("no screen has a publish or key button, and no message tells anyone to press one", () => {
  const ui = readdirSync("components", { recursive: true }).map(String).filter(f => /\.tsx?$/.test(f)).map(f => readFileSync("components/" + f, "utf8")).join("\n");
  assert.doesNotMatch(ui, /["'`]sharePublish["'`]|share-publish|rotateWorkspaceKey|publishKeys/);
  // relayRotate stays for two cases until PR 1.5: starting sharing, and letting in a new device while the code check is on.
  assert.equal(ui.match(/rotate\("relay\./g)?.length, 2); assert.match(ui, /const newCode=!!view&&!auto&&view\.devices\.some/); assert.match(ui, /newCode&&\['owner','manager'\]\.includes\(view\.role\)&&<Button[^\n]*relay-let-in/);
  const told = /publish now|publish new keys|new keys|rotate|publicar ahora|claves nuevas|rotar|rote |publier maintenant|nouvelles clés|renouvel\S* (de |la |les )?(nouveau la )?clé/i;
  for (const l of ["en", "es", "fr", "fr-CA"]) for (const line of readFileSync(`lib/i18n/locales/${l}.ts`, "utf8").split(/\r?\n/)) {
    const m = line.match(/^\s*"([^"]+)"\s*:\s*(.+)$/); if (m) assert.doesNotMatch(m[2], told, `${l} ${m[1]}`);
    for (const gone of ["share.grid.publish", "share.grid.publishNote", "relay.rotateWorkspaceKey", "relay.note9"]) assert.notEqual(m?.[1], gone);
  }
});
