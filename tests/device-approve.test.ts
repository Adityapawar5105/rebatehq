// Sharing programme PR 1.5 (22 Dec 2026): the Owner's one Approve, with the app stopped at every step in turn. Whatever happens, the
// person ends up with the role the Owner chose, or with nothing yet. Refusals and Decline: device-approve-refusals.test.ts.
import test from "node:test";
import assert from "node:assert/strict";
import { rows as q } from "./helpers/duckdb-node";
import { ask, signal, stopped, stored, workspace } from "./helpers/approve-workspace";

test("one Approve starts sharing if needed and lets the person in with the role on the card", async () => {
  const w = await workspace();
  try {
    const owner = await w.open(w.boss), rep = await w.open(w.rep); await w.setUp(rep);
    const list = await owner.s.deviceList(signal()); assert.equal(list.state, "start"); assert.equal(list.waiting.length, 1); assert.ok(list.waiting[0].code);
    const done = await owner.s.deviceApprove(ask(w, list.waiting[0]), signal()); assert.equal(done.next, "sent"); assert.deepEqual(done.waiting, []); assert.equal(done.state, "ready");
    assert.equal(await w.role(), "accountant"); assert.ok((await w.latest())!.device_ids.includes(w.rep.deviceId)); assert.equal((await w.latest())!.grid.autoJoin, true);
    await w.auto(rep); assert.ok(stored(rep.c).epochs.at(-1)!.packs?.cost, "an Accountant's computer holds the cost key"); assert.equal(q(rep.c, `SELECT role FROM role_assignments WHERE user_id='${w.rep.userId}'`)[0]?.role, "accountant");
    assert.equal(stored(owner.c).confirmed, undefined); assert.equal(stored(owner.c).gridChanges, undefined);
  } finally { await w.close(); }
});

for (const at of ["before device", "after device", "before epoch", "after epoch"]) for (const how of ["pressing Approve again"] as string[])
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

test("stopped while sharing was being started: pressing Approve again finishes it", async () => {
  for (const at of ["before epoch", "after epoch", "before device"]) {
    const w = await workspace();
    try {
      const owner = await w.open(w.boss), rep = await w.open(w.rep); await w.setUp(rep); const row = (await owner.s.deviceList(signal())).waiting[0];
      w.stop.at = at; await assert.rejects(owner.s.deviceApprove(ask(w, row), signal()), (e: unknown) => e === stopped); assert.equal(await w.status(w.rep.deviceId), "pending");
      await owner.s.deviceApprove(ask(w, row), signal()); assert.equal(await w.role(), "accountant", at);
    } finally { await w.close(); }
  }
});
