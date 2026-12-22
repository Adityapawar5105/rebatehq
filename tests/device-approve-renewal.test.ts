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
