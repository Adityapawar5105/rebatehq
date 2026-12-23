// The recovery kit (found while building sharing programme PR 4.4, 24 Dec 2026): an Owner's vault that opens on a new computer, from a backup or
// later from a cloud copy, brings the old computer's sharing key. That key lets the new computer in, once, and is then deleted.
import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { testDatabase } from "./helpers/database";
import { relayFixture, asRelay } from "./helpers/relay-fixtures";
import { relayPost, relayPage, relayDirectory } from "../lib/relay/store";
import { RelaySession, emptyRelay, movedRelay, type RelayState } from "../lib/relay/session";
import type { Directory, Grid, Post } from "../lib/relay/protocol";
import { fingerprint, generateIdentity } from "../lib/relay/crypto";
import { RECOMMENDED } from "../lib/sharing/catalog";
import { ROLE_IDS } from "../lib/vault/schema";

type Actor = { tenantId: string; userId: string; deviceId: string };
async function team(autoJoin: boolean) {
  const db: any = await testDatabase(), { actors } = await relayFixture(db), [owner, rep] = actors.map(a => a.actor) as Actor[], saved = new Map<string, RelayState>();
  const see: { directory?: (d: Directory) => Directory; page?: (p: any) => any } = {};
  const on = (a: Actor) => new RelaySession(a, structuredClone(saved.get(a.deviceId) ?? emptyRelay()), { directory: async () => { const d = await asRelay(db, a, () => relayDirectory(db, a)) as Directory; return see.directory ? see.directory(d) : d; }, page: async (x, e) => { const p = await asRelay(db, a, () => relayPage(db, a, x, e)); return see.page ? see.page(p) : p; }, async post(v: Post) { const by = { ...a, deviceId: v.action === "epoch" ? v.epoch.signerDevice : a.deviceId }; await asRelay(db, by, () => relayPost(db, by, v)); } }, async v => { saved.set(a.deviceId, structuredClone(v)); }, new AbortController().signal);
  const grid = (users: string[], prev: Grid | null): Grid => prev ?? { v: "1", namedOwner: null, people: users.map(u => ({ userId: u, role: u === owner.userId ? "owner" : "sales_rep", extras: [] })), ticks: ROLE_IDS.map(r => [r, [...RECOMMENDED[r]]]) as Grid["ticks"], ...(autoJoin ? { autoJoin: true } : {}) } as Grid;
  const status = (a: Actor, s: string) => db.query("UPDATE licence_device SET status=$2 WHERE id=$1", [a.deviceId, s]);
  // As the route does (app/api/relay/route.ts): the computer that signed is the one that asks, and it has to be this person's and approved.
  /** Another computer of this person, approved, with this computer's vault as it was (`from`). */
  const move = async (from: RelayState, who: Actor) => { const a = { ...who, deviceId: randomUUID() }; await db.query("INSERT INTO licence_device(id,tenant_id,user_id,status) VALUES($1,$2,$3,'pending')", [a.deviceId, a.tenantId, a.userId]); await status(a, "active"); saved.set(a.deviceId, movedRelay(structuredClone(from), a.deviceId) ?? structuredClone(from)); return a; };
  const renew = async () => { const v = await on(owner).view(); return on(owner).rotate(v.devices.map(d => ({ deviceId: d.deviceId, fingerprint: d.fingerprint })), grid); };
  await on(owner).register(); await on(rep).register(); const root = await renew(); await on(rep).join(root.fingerprint);
  return { db, owner, rep, saved, see, on, grid, move, renew, status, epoch: async () => Number((await db.query("SELECT max(epoch_number) AS n FROM relay_epoch")).rows[0].n) };
}

for (const autoJoin of [true, false]) test(`an Owner's vault on a new computer lets that computer in by itself, and the team goes on (${autoJoin ? "joining is automatic" : "with the code check"})`, async () => {
  const w = await team(autoJoin);
  try {
    // The backup is older than the newest keys, which were made for the old computer only.
    const backup = structuredClone(w.saved.get(w.owner.deviceId)!), old = backup.identity!; await w.renew(); await w.on(w.rep).sync();
    const fresh = await w.move(backup, w.owner); await w.on(fresh).register(); assert.equal(w.saved.get(fresh.deviceId)!.retired.length, 1);
    const synced = await w.on(fresh).sync(); assert.equal(synced.head.epoch, "2"); assert.ok(synced.packs.includes("cost"), "it reads the packs of the keys in between");
    assert.equal(await w.on(fresh).autoRotate(w.grid), true); assert.equal(await w.epoch(), 3);
    const state = w.saved.get(fresh.deviceId)!; assert.deepEqual(state.retired, [], "the old computer's private key is gone"); for (const key of [old.ecdhPrivate.d!, old.signingPrivate.d!]) assert.ok(key.length > 20 && !JSON.stringify(state).includes(key));
    for (const a of [w.rep, w.owner, fresh]) assert.equal((await w.on(a).sync()).head.epoch, "3"); assert.ok((await w.on(fresh).view()).devices.every(d => d.known));
    // From here on it signs for itself, also when the old computer is removed.
    await w.status(w.owner, "revoked"); assert.equal(await w.on(fresh).autoRotate(w.grid), true); assert.equal((await w.on(w.rep).sync()).head.epoch, "4"); assert.deepEqual((await w.on(w.rep).view()).devices.map(d => d.deviceId).sort(), [w.rep.deviceId, fresh.deviceId].sort());
  } finally { await w.db.close(); }
});

test("only an Owner's old key lets a computer in; the newest keys never carry a key the server put in its place", async () => {
  const w = await team(true);
  try {
    const mine = await w.move(w.saved.get(w.rep.deviceId)!, w.rep); await w.on(mine).register(); assert.equal(await w.on(mine).autoRotate(w.grid), false); assert.equal(await w.epoch(), 1, "a Sales Rep cannot");
    assert.equal(await w.on(w.owner).autoRotate(w.grid), true); await w.on(mine).sync(); assert.deepEqual(w.saved.get(mine.deviceId)!.retired, [], "let in by the Owner, it forgets the old key as well");
    const fresh = await w.move(w.saved.get(w.owner.deviceId)!, w.owner); await w.on(fresh).register(); const other = (await generateIdentity(fresh.tenantId, fresh.userId, fresh.deviceId)).device;
    w.see.directory = d => ({ ...d, devices: d.devices.map(v => v.deviceId === fresh.deviceId ? { ...v, ...other } : v) }); assert.equal(await w.on(fresh).autoRotate(w.grid), false, "nothing is signed"); assert.equal(await w.epoch(), 2); w.see.directory = undefined; assert.equal(await w.on(fresh).autoRotate(w.grid), true);
  } finally { await w.db.close(); }
});

test("with the code check on, the old key lets in only its own new computer", async () => {
  const w = await team(false);
  try {
    const fresh = await w.move(w.saved.get(w.owner.deviceId)!, w.owner), stranger = await w.move(emptyRelay(), w.rep); await w.on(fresh).register(); await w.on(stranger).register();
    const s = w.on(fresh); assert.equal(await s.autoRotate(w.grid), false); assert.equal(s.waiting, "device"); assert.equal(await w.epoch(), 1);
    const listed = (await w.on(fresh).view()).devices.find(d => d.deviceId === stranger.deviceId)!; assert.equal(await w.on(fresh).autoRotate(w.grid, false, [{ deviceId: stranger.deviceId, fingerprint: listed.fingerprint }]), true); assert.equal((await w.on(w.rep).sync()).head.epoch, "2");
  } finally { await w.db.close(); }
});

test("the old computer was removed first: nothing is signed, and the team's keys stay as they are", async () => {
  const w = await team(true);
  try {
    const fresh = await w.move(w.saved.get(w.owner.deviceId)!, w.owner); await w.on(fresh).register(); await w.status(w.owner, "revoked"); const s = w.on(fresh);
    assert.equal(await s.autoRotate(w.grid), false); assert.equal(s.waiting, "lost"); assert.equal(await w.epoch(), 1); assert.equal((await w.on(w.rep).sync()).head.epoch, "1");
  } finally { await w.db.close(); }
});

test("the lost computer was removed and the keys renewed before the new one was approved: the new one still gets in", async () => {
  const w = await team(true);
  try {
    const old = structuredClone(w.saved.get(w.rep.deviceId)!); await w.status(w.rep, "revoked"); assert.equal(await w.on(w.owner).autoRotate(w.grid), true); await w.renew();
    const fresh = await w.move(old, w.rep); await w.on(fresh).register();
    // Not in the newest keys yet: it waits, and what it has stays as it was.
    const before = JSON.stringify(w.saved.get(fresh.deviceId)!.epochs); await assert.rejects(w.on(fresh).sync(), (e: { code?: string }) => e.code === "KEY"); assert.equal(JSON.stringify(w.saved.get(fresh.deviceId)!.epochs), before);
    assert.equal(await w.on(w.owner).autoRotate(w.grid), true); assert.equal(await w.epoch(), 4);
    const v = await w.on(fresh).sync(); assert.equal(v.head.epoch, "4"); assert.ok(v.packs.includes("book") && !v.packs.includes("cost"));
    const s = w.saved.get(fresh.deviceId)!; assert.deepEqual([s.epochs.length, s.retired.length, s.packHeads], [1, 0, undefined]); await w.renew(); assert.equal((await w.on(fresh).sync()).head.epoch, "5");
  } finally { await w.db.close(); }
});

test("keys in between that nobody trusted signed do not let a computer start again from them", async () => {
  const w = await team(true);
  try {
    const old = structuredClone(w.saved.get(w.rep.deviceId)!); await w.status(w.rep, "revoked"); await w.on(w.owner).autoRotate(w.grid); const fresh = await w.move(old, w.rep); await w.on(fresh).register(); await w.on(w.owner).autoRotate(w.grid);
    w.see.page = p => ({ ...p, epochs: p.epochs.map((e: any, i: number) => i === p.epochs.length - 1 ? { ...e, createdAt: "2030-01-01T00:00:00.000Z" } : e) }); await assert.rejects(w.on(fresh).sync()); assert.equal(w.saved.get(fresh.deviceId)!.epochs.at(-1)!.epoch.number, "1");
    w.see.page = p => ({ ...p, epochs: p.epochs.slice(-1) }); await assert.rejects(w.on(fresh).sync()); assert.equal(w.saved.get(fresh.deviceId)!.epochs.at(-1)!.epoch.number, "1");
    w.see.page = undefined; assert.equal((await w.on(fresh).sync()).head.epoch, "3");
  } finally { await w.db.close(); }
});

test("what the old computer had waiting stays with it: nothing is sent twice, and an old role change cannot undo a newer one", async () => {
  const identity = await generateIdentity(randomUUID(), randomUUID(), randomUUID()), mine = identity.device.deviceId;
  const state = { ...emptyRelay(), identity, pending: { id: "x" }, pendingEpoch: { epoch: { id: "y" } }, gridChanges: [{ kind: "idle", minutes: 5 }], gridDraft: {}, gridDraftBase: "b", confirmed: [{ deviceId: "d", fingerprint: "f" }], gridDefaulted: ["u"] } as unknown as RelayState;
  assert.equal(movedRelay(state, mine), null, "the same computer: a backup restored where it was made keeps everything"); assert.equal(movedRelay(emptyRelay(), mine), null);
  const moved = movedRelay(state, randomUUID())!; assert.deepEqual([moved.pending, moved.pendingEpoch], [null, null]); for (const k of ["gridChanges", "gridDraft", "gridDraftBase", "confirmed"]) assert.ok(!(k in moved), k); assert.deepEqual(moved.gridDefaulted, ["u"]); assert.equal(await fingerprint(moved.identity!.device), await fingerprint(identity.device)); assert.ok(state.pending, "the original is not touched");
  const s = readFileSync("lib/vault/service.ts", "utf8"); for (const name of ["async backupRestore(", "async backupReplaceNow("]) { const body = s.slice(s.indexOf(name)); assert.ok(body.search(/await this\.moveSharing\((mine)?\)/) > 0 && body.search(/await this\.moveSharing\((mine)?\)/) < body.indexOf("await this.save()", body.indexOf("verifyAudit")), name + " cleans it before the first save"); }
});
