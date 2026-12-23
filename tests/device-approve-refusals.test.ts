// Sharing programme PR 1.5 (22 Dec 2026): what Approve refuses, a key swapped after it was approved, second computers and Decline.
import test from "node:test";
import assert from "node:assert/strict";
import { generateIdentity } from "../lib/relay/crypto";
import { ask, refusedWith, signal, stored, workspace } from "./helpers/approve-workspace";

test("Approve is refused when what it would approve is not what was shown", async () => {
  const w = await workspace();
  try {
    const owner = await w.open(w.boss), rep = await w.open(w.rep); await w.start(owner, true); await w.setUp(rep); const row = (await owner.s.deviceList(signal())).waiting[0], code = (await rep.s.deviceCode()) as string, good = { ...ask(w, row), code };
    assert.deepEqual([row.codeReady, row.code], [true, null], "with the code check on, the Owner's screen never shows the code it asks for");
    await assert.rejects(owner.s.deviceApprove({ ...good, userId: w.manager.userId }, signal()), refusedWith("changed"));
    for (const wrong of [null, "", " ", "0".repeat(code.length), code.slice(0, -1), code + "0"]) await assert.rejects(owner.s.deviceApprove({ ...good, code: wrong }, signal()), refusedWith("codeFirst"), "typed: " + wrong);
    await assert.rejects(owner.s.deviceApprove({ ...good, role: null }, signal()), refusedWith("pickRole")); await assert.rejects(owner.s.deviceApprove({ ...good, role: "owner" }, signal()), refusedWith("pickRole"));
    await assert.rejects(owner.s.deviceApprove({ ...good, role: "pricing_owner" }, signal()), refusedWith("access")); await assert.rejects(owner.s.deviceApprove({ ...good, deviceId: crypto.randomUUID() }, signal()), refusedWith("gone"));
    assert.equal(await w.status(w.rep.deviceId), "pending"); assert.ok(!w.calls.includes("before device"), "nothing reached the server");
    await owner.s.deviceApprove({ ...good, code: code.toUpperCase().replace(/(.{4})/g, "$1 ") }, signal()); assert.equal(await w.role(), "accountant", "typed in groups and capitals; with the code check on, the approved key is let in without a second check");
    // Another computer of the Owner, which has not joined, holds no keys and says so instead of starting a second team.
    const second = await w.open(w.boss); assert.equal((await second.s.deviceList(signal())).state, "elsewhere"); await assert.rejects(second.s.deviceApprove(good, signal()), refusedWith("elsewhere"));
    const mia = await w.open(w.manager); await assert.rejects(mia.s.deviceList(signal()));
  } finally { await w.close(); }
});

test("a key swapped after the Owner approved it is not let in", async () => {
  const w = await workspace();
  try {
    const owner = await w.open(w.boss), rep = await w.open(w.rep); await w.start(owner); await w.setUp(rep); const row = (await owner.s.deviceList(signal())).waiting[0];
    w.stop.at = "after device"; await owner.s.deviceApprove(ask(w, row), signal()).catch(() => undefined);
    const other = (await generateIdentity(w.rep.tenantId, w.rep.userId, w.rep.deviceId)).device, raw = (v: string) => Uint8Array.from(atob(v), c => c.charCodeAt(0));
    await w.db.query("DELETE FROM public.relay_device_key WHERE id=$1", [w.rep.deviceId]); await w.db.query("INSERT INTO public.relay_device_key(id,tenant_id,user_id,agreement_public,signing_public,possession_proof,signed_at) VALUES($1::uuid,$2::uuid,$3::uuid,$4::bytea,$5::bytea,$6::bytea,$7::timestamptz)", [other.deviceId, other.tenantId, other.userId, raw(other.ecdh), raw(other.signing), raw(other.signature), other.createdAt]);
    owner.s.autoRotateAt = 0; owner.s.lastBackground = 0; await owner.s.relayBackground(true); assert.equal(await w.role(), undefined);
  } finally { await w.close(); }
});

test("a second computer keeps the person's role, and Decline removes only what it should", async () => {
  const w = await workspace();
  try {
    const owner = await w.open(w.boss), rep = await w.open(w.rep); await w.start(owner); await w.setUp(rep);
    await owner.s.deviceApprove(ask(w, (await owner.s.deviceList(signal())).waiting[0]), signal());
    const second = { ...w.rep, deviceId: crypto.randomUUID() }; await w.db.query("INSERT INTO public.licence_device(id,tenant_id,user_id,status) VALUES($1::uuid,$2::uuid,$3::uuid,'pending')", [second.deviceId, second.tenantId, second.userId]);
    let row = (await owner.s.deviceList(signal())).waiting[0]; assert.deepEqual([row.known, row.code], [true, null], "its key is not there yet");
    await w.setUp(await w.open(second)); row = (await owner.s.deviceList(signal())).waiting[0];
    await owner.s.deviceApprove({ deviceId: second.deviceId, userId: second.userId, role: null, code: row.code, codeChecked: true }, signal()); assert.equal(await w.role(), "accountant"); assert.ok((await w.latest())!.device_ids.includes(second.deviceId), "at once, not at the next five-minute renewal");
    const third = crypto.randomUUID(); await w.db.query("INSERT INTO public.licence_device(id,tenant_id,user_id,status) VALUES($1::uuid,$2::uuid,$3::uuid,'pending')", [third, w.rep.tenantId, w.rep.userId]);
    await owner.s.deviceDecline({ deviceId: third, userId: w.rep.userId }, signal()); assert.equal(await w.status(third), "revoked"); assert.ok(!w.calls.some(c => c.startsWith("removed")), "someone who works here loses only that computer");
    await assert.rejects(owner.s.deviceDecline({ deviceId: third, userId: w.rep.userId }, signal()), refusedWith("gone"));
    // A new person who is declined: the place in the workspace, the seat, the computer with its key and the role that was waiting all go.
    await w.db.query("DELETE FROM public.licence_device WHERE user_id=$1", [w.manager.userId]); await w.db.query("INSERT INTO public.licence_device(id,tenant_id,user_id,status) VALUES($1::uuid,$2::uuid,$3::uuid,'pending')", [w.manager.deviceId, w.manager.tenantId, w.manager.userId]);
    await w.setUp(await w.open(w.manager)); await owner.s.gridChange([{ kind: "role", userId: w.manager.userId, role: "accountant" }]); const seats = async (id: string) => (await w.db.query("SELECT count(*)::int AS n FROM public.licence_seat WHERE user_id=$1", [id])).rows[0].n; assert.equal(await seats(w.manager.userId), 1);
    const before = w.calls.length; await owner.s.deviceDecline({ deviceId: w.manager.deviceId, userId: w.manager.userId }, signal());
    assert.deepEqual(w.calls.slice(before), ["removed " + w.manager.userId], "one call, so it is never half done"); assert.equal(await seats(w.manager.userId), 0, "their seat is free again"); assert.equal(stored(owner.c).gridChanges, undefined);
    assert.equal((await w.db.query("SELECT status FROM public.membership WHERE user_id=$1", [w.manager.userId])).rows[0].status, "suspended"); assert.ok(w.calls.includes("removed " + w.manager.userId));
    // Someone who was in the team keeps their computers' keys on the server when they are removed: the signed history refers to them.
    await owner.s.relaySession(signal()).then((x: any) => x.server.removeMember(w.rep.userId)); assert.equal((await w.db.query("SELECT count(*)::int AS n FROM public.relay_device_key WHERE user_id=$1", [w.rep.userId])).rows[0].n, 2);
  } finally { await w.close(); }
});

test("a key that changes while the card is open is not the one approved", async () => {
  for (const requireCode of [false, true]) {
    const w = await workspace();
    try {
      const owner = await w.open(w.boss), rep = await w.open(w.rep); await w.start(owner, requireCode); await w.setUp(rep); const row = (await owner.s.deviceList(signal())).waiting[0], heard = await rep.s.deviceCode();
      await w.db.query("DELETE FROM public.relay_device_key WHERE id=$1", [w.rep.deviceId]); await w.setUp(rep);
      await assert.rejects(owner.s.deviceApprove({ ...ask(w, row), code: requireCode ? heard : row.code }, signal()), refusedWith(requireCode ? "codeFirst" : "changed")); assert.equal(await w.status(w.rep.deviceId), "pending");
    } finally { await w.close(); }
  }
});

test("PR 4.4: a colleague's other computer without a vault can be approved with the code check on, and still needs its code for the team's keys", async () => {
  const w = await workspace();
  try {
    const owner = await w.open(w.boss); await w.start(owner, true);
    // Raj's first computer works already; this second one has registered with the licence only, as a browser without a vault does.
    await w.db.query("UPDATE public.licence_device SET status='active' WHERE id=$1::uuid", [w.rep.deviceId]);
    const second = { ...w.rep, deviceId: crypto.randomUUID() }; await w.db.query("INSERT INTO public.licence_device(id,tenant_id,user_id,status) VALUES($1::uuid,$2::uuid,$3::uuid,'pending')", [second.deviceId, second.tenantId, second.userId]);
    const row = (await owner.s.deviceList(signal())).waiting.find((x: any) => x.deviceId === second.deviceId); assert.deepEqual([row.known, row.codeReady], [true, false]);
    const before = (await w.latest())!.device_ids, r = await owner.s.deviceApprove({ deviceId: second.deviceId, userId: second.userId, role: null, code: null }, signal());
    assert.equal(r.next, "code"); assert.equal(await w.status(second.deviceId), "active"); assert.deepEqual((await w.latest())!.device_ids, before, "no key of the team went to it"); assert.ok(!stored(owner.c).confirmed?.length);
    // Its vault is open now and it registers a key: that key waits until the Owner types its code.
    const there = await w.open(second); await w.setUp(there); owner.s.autoRotateAt = 0; const s = await owner.s.relaySession(signal()); assert.equal(await owner.s.renewKeys(s, await s.sync()), false); assert.equal(s.waiting, "device"); assert.ok(!(await w.latest())!.device_ids.includes(second.deviceId));
  } finally { await w.close(); }
});

test("PR 4.4: a new person is never approved without the code while the code check is on", async () => {
  const w = await workspace();
  try { const owner = await w.open(w.boss); await w.start(owner, true); const row = (await owner.s.deviceList(signal())).waiting[0]; assert.deepEqual([row.known, row.codeReady], [false, false]); await assert.rejects(owner.s.deviceApprove({ ...ask(w, row), code: null }, signal()), refusedWith("codeFirst")); assert.equal(await w.status(w.rep.deviceId), "pending"); }
  finally { await w.close(); }
});

test("PR 4.4: a lost computer that was removed first does not lock its person out while the code check is on; someone who never worked here still needs the code", async () => {
  const w = await workspace();
  try {
    const owner = await w.open(w.boss), raj = await w.open(w.rep); await w.start(owner, true); await w.setUp(raj); const code = await raj.s.deviceCode(), first = (await owner.s.deviceList(signal())).waiting[0];
    await owner.s.deviceApprove({ ...ask(w, first), code }, signal()); assert.equal(await w.role(), "accountant"); await w.db.query("UPDATE public.licence_device SET status='revoked' WHERE id=$1::uuid", [w.rep.deviceId]);
    const fresh = { ...w.rep, deviceId: crypto.randomUUID() }; await w.db.query("INSERT INTO public.licence_device(id,tenant_id,user_id,status) VALUES($1::uuid,$2::uuid,$3::uuid,'pending')", [fresh.deviceId, fresh.tenantId, fresh.userId]);
    const row = (await owner.s.deviceList(signal())).waiting.find((x: any) => x.deviceId === fresh.deviceId); assert.deepEqual([row.known, row.returning, row.codeReady], [false, true, false]);
    const input = { deviceId: fresh.deviceId, userId: fresh.userId, role: "accountant", code: null }; await assert.rejects(owner.s.deviceApprove({ ...input, role: null }, signal()), refusedWith("pickRole"));
    assert.equal((await owner.s.deviceApprove(input, signal())).next, "code"); assert.equal(await w.status(fresh.deviceId), "active"); assert.ok(!(await w.latest())!.device_ids.includes(fresh.deviceId), "no key of the team before its code");
    // With its key registered it is an ordinary computer again: the code first.
    const again = { ...w.rep, deviceId: crypto.randomUUID() }; await w.db.query("UPDATE public.licence_device SET status='revoked' WHERE id=$1::uuid", [fresh.deviceId]); await w.db.query("INSERT INTO public.licence_device(id,tenant_id,user_id,status) VALUES($1::uuid,$2::uuid,$3::uuid,'pending')", [again.deviceId, again.tenantId, again.userId]); await w.setUp(await w.open(again));
    await assert.rejects(owner.s.deviceApprove({ ...input, deviceId: again.deviceId }, signal()), refusedWith("codeFirst"));
  } finally { await w.close(); }
});
