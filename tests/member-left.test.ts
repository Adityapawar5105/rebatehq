// Sharing programme PR 5.1a (24 Dec 2026): after an Owner removes someone from the workspace, everyone else gets new keys at once, and
// nothing decided about that person earlier comes back with them. Real vault services on the real relay store.
import test from "node:test";
import assert from "node:assert/strict";
import { ask, signal, stored, workspace } from "./helpers/approve-workspace";
import { rows as q } from "./helpers/duckdb-node";
import { removeFromWorkspace } from "../lib/team-client";

type W = Awaited<ReturnType<typeof workspace>>;
const team = async (w: W) => { const owner = await w.open(w.boss), rep = await w.open(w.rep); await w.start(owner); await w.setUp(rep); await owner.s.deviceApprove(ask(w, (await owner.s.deviceList(signal())).waiting[0]), signal()); return owner; };
const gone = async (w: W, owner: Awaited<ReturnType<W["open"]>>) => (await owner.s.relaySession(signal())).server.removeMember(w.rep.userId);

test("a removal makes new keys at once, also when the last renewal was a moment ago, and forgets what was decided about the person", async () => {
  const w = await workspace();
  try {
    const owner = await team(w); assert.equal(await w.role(), "accountant"); assert.ok((await w.latest())!.device_ids.includes(w.rep.deviceId));
    await owner.s.gridChange([{ kind: "role", userId: w.rep.userId, role: "admin" }, { kind: "idle", minutes: 60 }]);
    owner.s.autoRotateAt = Date.now() + 3_600_000; await gone(w, owner);
    const list = await owner.s.memberLeft(w.rep.userId, signal()), last = (await w.latest())!;
    assert.ok(!last.device_ids.includes(w.rep.deviceId), "the newest keys are not for their computer"); assert.equal(await w.role(), undefined, "and they are not in the signed list");
    assert.equal(last.grid.idleMinutes, 60, "another change that was waiting still goes out"); assert.equal(stored(owner.c).gridChanges, undefined);
    assert.equal(list.sharing.receives[w.rep.userId], undefined); assert.ok(!list.people.some((p: any) => p.userId === w.rep.userId)); assert.equal(q(owner.c, `SELECT 1 FROM role_assignments WHERE user_id='${w.rep.userId}'`).length, 0);
  } finally { await w.close(); }
});

test("a removal whose keys cannot go out does not fail, and the next background round makes them", async () => {
  const w = await workspace();
  try {
    const owner = await team(w); await owner.s.gridChange([{ kind: "role", userId: w.rep.userId, role: "admin" }]); await gone(w, owner);
    w.stop.at = "before epoch"; const list = await owner.s.memberLeft(w.rep.userId, signal()); assert.equal(w.stop.at, "", "it did try");
    assert.equal(await w.role(), "accountant"); assert.ok(list.sharing.receives[w.rep.userId], "the page can still say that the last step is to come"); assert.equal(stored(owner.c).gridChanges, undefined, "the change about them is forgotten either way");
    assert.equal(list.sharing.keysWait, "offline", "and why, so that it does not promise seconds"); assert.ok(owner.s.autoRotateAt > Date.now(), "other renewals would wait");
    // The ordinary one-minute round: nothing is reset by hand here except the minute itself.
    owner.s.lastBackground = Date.now() - 60_000; await owner.s.relayBackground(false); assert.equal(await w.role(), undefined); assert.equal((await owner.s.roleList()).sharing.keysWait, null);
    owner.s.licence.writable = false; assert.equal((await owner.s.roleList()).sharing.keysWait, "licence");
  } finally { await w.close(); }
});

test("a person who was removed is reported as removed, also when this computer cannot do the rest", async () => {
  const real = globalThis.fetch, asked: string[] = [], list = { people: [] }, reply = (status: number, body: unknown) => { globalThis.fetch = (async (u: string, i: RequestInit) => { asked.push(i.method + " " + u); return new Response(JSON.stringify(body), { status }); }) as never; };
  const client = (refuse: boolean) => ({ call: async (a: string) => { asked.push(a); if (refuse && a === "memberLeft") throw new Error("read-only"); return list; } }) as never;
  try {
    reply(200, { data: { devicesRevoked: 2, seatKept: true } });
    assert.deepEqual(await removeFromWorkspace(client(false), "u1"), { devicesRevoked: 2, seatKept: true, list }); assert.deepEqual(asked.splice(0), ["DELETE /api/users/u1", "memberLeft"]);
    assert.deepEqual(await removeFromWorkspace(client(true), "u1"), { devicesRevoked: 2, seatKept: true, list }, "a read-only licence, or a computer that is behind"); assert.deepEqual(asked.splice(0), ["DELETE /api/users/u1", "memberLeft", "roleList"]);
    reply(409, { error: "A workspace must keep an Owner" }); await assert.rejects(removeFromWorkspace(client(false), "u1"), /must keep/); assert.deepEqual(asked, ["DELETE /api/users/u1"], "the server refused: nobody gets new keys for it");
  } finally { globalThis.fetch = real; }
});

test("someone who is still in the workspace loses nothing by it, and nobody removes themself", async () => {
  const w = await workspace();
  try {
    const owner = await team(w), before = (await w.latest())!; await owner.s.memberLeft(w.rep.userId, signal());
    assert.deepEqual((await w.latest())!.device_ids, before.device_ids, "only the server decides who is out"); assert.equal(await w.role(), "accountant");
    for (const id of [w.boss.userId, "", undefined, 7]) await assert.rejects(owner.s.memberLeft(id as string, signal()));
  } finally { await w.close(); }
});

test("without sharing the vault forgets the role itself, except the named Pricing Owner's", async () => {
  const w = await workspace();
  try {
    const owner = await w.open(w.boss); owner.c.query(`INSERT INTO role_assignments VALUES('${w.boss.userId}','Boss','owner','x','2026-01-01'),('${w.rep.userId}','Raj','sales_rep','x','2026-01-01'),('${w.manager.userId}','Mia','pricing_owner','x','2026-01-01');INSERT INTO pricing_settings VALUES(1,'${w.manager.userId}','Mia',7)`);
    const calls = w.calls.length, left = async (id: string) => (await owner.s.memberLeft(id, signal())).people.map((p: any) => p.userId);
    assert.ok(!(await left(w.rep.userId)).includes(w.rep.userId)); assert.ok((await left(w.manager.userId)).includes(w.manager.userId), "until another one is named"); await left("nobody-here"); assert.equal(w.calls.length, calls, "nothing is sent");
  } finally { await w.close(); }
});
