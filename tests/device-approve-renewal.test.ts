// Sharing programme PR 1.5 (22 Dec 2026): an Approve that was interrupted, finished by the background renewal instead of the Owner.
import test from "node:test";
import assert from "node:assert/strict";
import { ask, signal, stopped, stored, workspace } from "./helpers/approve-workspace";

for (const at of ["before device", "after device", "before epoch", "after epoch"]) for (const how of ["the background renewal"] as string[])
  test(`stopped ${at}, then finished by ${how}: the person gets the chosen role and never another`, async () => {
    const w = await workspace();
    try {
      const owner = await w.open(w.boss), rep = await w.open(w.rep); await w.start(owner); await w.setUp(rep); const row = (await owner.s.deviceList(signal())).waiting[0];
      w.stop.at = at; await owner.s.deviceApprove(ask(w, row), signal()).catch((e: unknown) => assert.equal(e, stopped)); assert.equal(w.stop.at, "", "it was stopped there");
      assert.ok([undefined, "accountant"].includes(await w.role()), "never let in as something else");
      if (how === "pressing Approve again") await owner.s.deviceApprove(ask(w, row), signal());
      else { if (at === "before device") { assert.equal(await w.status(w.rep.deviceId), "pending"); assert.equal(await w.role(), undefined); return; } owner.s.autoRotateAt = 0; owner.s.lastBackground = 0; await owner.s.relayBackground(true); }
      assert.equal(await w.status(w.rep.deviceId), "active"); assert.equal(await w.role(), "accountant"); await w.auto(rep); assert.ok(stored(rep.c).epochs.length, "and their computer joins");
    } finally { await w.close(); }
  });
// 25 Dec 2026: on an overloaded computer the first send after Approve was lost, and the next try came five minutes later, while the page said it goes out at once.
test("access that could not be sent after Approve goes out by itself within seconds, and slows down only when it keeps failing", async () => {
  const w = await workspace();
  try {
    const owner = await w.open(w.boss), rep = await w.open(w.rep); await w.start(owner); await w.setUp(rep); const row = (await owner.s.deviceList(signal())).waiting[0]; await owner.s.deviceApprove(ask(w, row), signal()); await w.auto(rep); assert.ok(stored(rep.c).epochs.length);
    // Their second computer: nothing about the person changes, only the list of computers.
    const epochs = async () => (await w.db.query("SELECT count(*)::int AS n FROM public.relay_epoch")).rows[0].n, before = await epochs(), second = { ...w.rep, deviceId: crypto.randomUUID() };
    await w.db.query("INSERT INTO public.licence_device(id,tenant_id,user_id,status) VALUES($1::uuid,$2::uuid,$3::uuid,'pending')", [second.deviceId, second.tenantId, second.userId]); const other = await w.open(second); await w.setUp(other);
    let rings = 0; const waits: number[] = [], real = globalThis.setTimeout; owner.s.onRelayRing(() => { rings++; });
    const next = (await owner.s.deviceList(signal())).waiting[0]; assert.equal(next.deviceId, second.deviceId); w.stop.at = "before epoch"; globalThis.setTimeout = ((f: () => void, ms?: number) => { waits.push(ms ?? 0); return real(f, 1); }) as never;
    try { assert.equal((await owner.s.deviceApprove({ deviceId: next.deviceId, userId: next.userId, role: null, code: next.code }, signal())).next, "offline"); } finally { globalThis.setTimeout = real; } await new Promise(r => real(r, 30));
    assert.equal(await epochs(), before); assert.ok(rings >= 1 && waits.some(ms => ms >= 10_000 && ms < 11_000), "it asks to be tried again"); assert.ok(owner.s.autoRotateAt - Date.now() <= 10_000);
    owner.s.autoRotateAt = Date.now() - 1; w.stop.at = "before epoch"; await owner.s.relayBackground(true); assert.ok(owner.s.autoRotateAt - Date.now() > 20_000, "the second pause is longer"); assert.equal(await epochs(), before);
    owner.s.autoRotateAt = Date.now() - 1; await owner.s.relayBackground(true); assert.equal(await epochs(), before + 1); await w.auto(other); assert.ok(stored(other.c).epochs.length, "and the computer joins"); clearTimeout(owner.s.renewTimer);
  } finally { await w.close(); }
});
