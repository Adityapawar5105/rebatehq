// The recovery kit on real vault services (PR 4.4a): the vault of a lost computer opens on a new one, and everything after that happens by itself.
import test from "node:test";
import assert from "node:assert/strict";
import { due, stored, workspace } from "./helpers/send-workspace";

const roles = ["owner", "pricing_owner", "sales_rep"] as [any, any, any];
/** What the page asks for once when a vault opens (components/local/VaultApp.tsx). */
const opens = (p: { s: any }) => p.s.relay({ id: "x", action: "relayAuto", data: {} }, new AbortController().signal);
const edit = async (w: any, p: any, price: number) => { await w.edit(p, price); due(p.s); await p.tick(); };

test("a restored Owner's vault lets its new computer in by itself, also when the first tries fail, and undoes no newer price", async () => {
  const w = await workspace(roles);
  try {
    const [old, , rep] = w.people; await rep.sync();
    // The backup holds an edit that was not sent yet. The old computer then sends it, and changes the price again.
    await w.edit(old, 9000); await old.s.noteEdits(); const backup = await w.backup(old); due(old.s); await old.tick(); await edit(w, old, 9500); await rep.sync(); assert.equal(rep.price(), "9500");
    const fresh = await w.restore(0, backup); assert.equal(fresh.price(), "9000", "the backup is older");
    w.net.down = true; await assert.rejects(opens(fresh)); await fresh.tick(); w.net.down = false;
    for (let i = 0; i < 3; i++) await fresh.tick();
    const s = stored(fresh.c); assert.deepEqual([s.identity!.device.deviceId, s.retired.length, s.epochs.at(-1)!.epoch.signerDevice], [fresh.actor.deviceId, 0, old.actor.deviceId], "let in, once, by the old computer's key");
    await rep.sync(); await old.tick(); for (const p of [fresh, rep, old]) assert.equal(p.price(), "9500", "the newer price stays");
    // It now works like any computer of the Owner: its own edit reaches the others, also after the old one is removed.
    await edit(w, fresh, 9900); await rep.sync(); assert.equal(rep.price(), "9900");
    await w.db.query("UPDATE public.licence_device SET status='revoked' WHERE id=$1::uuid", [old.actor.deviceId]); fresh.s.autoRotateAt = 0; await fresh.tick(); await edit(w, fresh, 9950); await rep.sync(); assert.equal(rep.price(), "9950");
  } finally { await w.close(); }
});

test("a key that was saved but never reached the server is sent again by the background check", async () => {
  const w = await workspace(roles);
  try {
    const [old] = w.people, fresh = await w.restore(0, await w.backup(old)), real = fresh.s.relaySession; let refuse = true;
    fresh.s.relaySession = async (x: AbortSignal) => { const s = await real(x), post = s.server.post; s.server.post = async (v: any) => { if (refuse && v.action === "register") throw new Error("lost"); return post(v); }; return s; };
    await assert.rejects(opens(fresh)); assert.equal(stored(fresh.c).identity!.device.deviceId, fresh.actor.deviceId, "the new key is in the vault"); refuse = false;
    for (let i = 0; i < 2; i++) await fresh.tick(); assert.equal(stored(fresh.c).retired.length, 0); assert.ok(stored(fresh.c).epochs.at(-1)!.epoch.members.some(m => m.deviceId === fresh.actor.deviceId));
  } finally { await w.close(); }
});

test("the lost computer was removed first: the new one of a person who sends prices gets in through the Owner, with today's prices", async () => {
  const w = await workspace(roles);
  try {
    const [owner, po, rep] = w.people; await po.sync(); await po.tick(); const backup = await w.backup(po);
    await w.db.query("UPDATE public.licence_device SET status='revoked' WHERE id=$1::uuid", [po.actor.deviceId]); owner.s.relayOn = true; owner.s.autoRotateAt = 0; await owner.tick(); await edit(w, owner, 9400);
    const fresh = await w.restore(1, backup); await opens(fresh).catch(() => undefined); await fresh.tick(); assert.equal(fresh.price(), "10500", "not let in yet");
    // The Owner picks the role again in Approve, because this person had no computer left in the team.
    owner.s.autoRotateAt = 0; await owner.s.gridChange([{ kind: "role", userId: po.actor.userId, role: "pricing_owner" }]); await owner.tick(); for (let i = 0; i < 2; i++) await fresh.tick(); assert.equal(fresh.price(), "9400");
    await edit(w, fresh, 9300); await rep.sync(); await owner.tick(); assert.deepEqual([rep.price(), owner.price()], ["9300", "9300"]);
  } finally { await w.close(); }
});

test("a sole Owner whose lost computer was removed too early is told so when a role change cannot go out", async () => {
  const w = await workspace(["owner", "sales_rep", "sales_rep"]);
  try {
    const [old, rep] = w.people, fresh = await w.restore(0, await w.backup(old)); await w.db.query("UPDATE public.licence_device SET status='revoked' WHERE id=$1::uuid", [old.actor.deviceId]); await opens(fresh);
    await fresh.s.gridChange([{ kind: "role", userId: rep.actor.userId, role: "sales_manager" }]); await fresh.tick(); assert.equal((await fresh.s.shareGrid()).waiting?.reason, "lost");
  } finally { await w.close(); }
});
