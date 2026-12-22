// Sharing programme PR 1.5 (22 Dec 2026): approving before the person set up their vault, or before the migrations are applied, and
// a waiting screen left open.
import test from "node:test";
import assert from "node:assert/strict";
import { ask, signal, stored, workspace } from "./helpers/approve-workspace";

test("an Owner may approve before the person has set up their vault: they get the chosen role when they do", async () => {
  const w = await workspace();
  try {
    const owner = await w.open(w.boss), rep = await w.open(w.rep); await w.start(owner); const row = (await owner.s.deviceList(signal())).waiting[0]; assert.deepEqual([row.codeReady, row.code], [false, null]);
    const done = await owner.s.deviceApprove(ask(w, row), signal()); assert.equal(done.next, "setup"); assert.equal(await w.status(w.rep.deviceId), "active"); assert.equal(await w.role(), undefined); assert.equal(stored(owner.c).confirmed, undefined, "there was no key to approve");
    await w.auto(rep); owner.s.lastBackground = 0; await owner.s.relayBackground(true); assert.equal(await w.role(), "accountant"); await w.auto(rep); assert.ok(stored(rep.c).epochs.length);
  } finally { await w.close(); }
});

test("before the migrations are applied, an Owner can still let people in, with and without the code check", async () => {
  for (const [without, requireCode] of [[["20261223120000"], false], [["20261223120000"], true], [["20261222120000", "20261223120000"], true]] as const) {
    const w = await workspace(without);
    try {
      const owner = await w.open(w.boss), rep = await w.open(w.rep); await w.start(owner, requireCode); const waiting = await rep.s.deviceWait(signal()); assert.deepEqual([waiting.device, waiting.registered, waiting.owner], ["pending", false, null], "its key is refused until it is approved");
      const list = await owner.s.deviceList(signal()); assert.equal(list.codeLater, requireCode); assert.equal(list.waiting[0].code, null);
      const done = await owner.s.deviceApprove({ ...ask(w, list.waiting[0]), code: null }, signal()); assert.equal(done.next, requireCode ? "code" : "setup"); assert.equal(await w.status(w.rep.deviceId), "active"); await w.auto(rep);
      owner.s.autoRotateAt = 0; owner.s.lastBackground = 0; await owner.s.relayBackground(true);
      if (requireCode) { // the code check still holds: only the typed code lets the computer in
        assert.equal(await w.role(), undefined); const view = await (await owner.s.relaySession(signal())).view();
        await owner.s.relay({ id: "3", action: "relayRotate", data: { confirmations: view.devices.map((d: any) => ({ deviceId: d.deviceId, fingerprint: d.fingerprint })), requireCode: true } }, signal());
      }
      assert.equal(await w.role(), "accountant", without.join() + " code " + requireCode);
    } finally { await w.close(); }
  }
});

test("a waiting screen that is left open never keeps the vault from locking, and saves nothing", async () => {
  const w = await workspace(["20261223120000"]);
  try {
    const rep = await w.open(w.rep), service = Object.getPrototypeOf(rep.s); let touched = 0; rep.s.armIdle = () => { touched++; }; rep.s.touch = service.touch; rep.s.lastActive = 1; let writes = 0; const write = rep.s.write.bind(rep.s); rep.s.write = (...a: unknown[]) => { writes++; return write(...a); };
    await rep.s.deviceWait(signal()); const first = writes; for (let i = 0; i < 3; i++) { rep.s.waitTried = 0; await rep.s.deviceWait(signal()); } assert.equal(writes, first, "asking again with the same key saves nothing"); assert.deepEqual([touched, rep.s.lastActive], [0, 1]);
    const owner = await w.open(w.boss); owner.s.touch = service.touch; owner.s.armIdle = () => { touched++; }; owner.s.lastActive = 1; await owner.s.deviceList(signal()); assert.deepEqual([touched, owner.s.lastActive], [0, 1], "nor does the Owner's card");
  } finally { await w.close(); }
});
