// Sharing programme PR 4.6: in a workspace that shares, a computer sends a cloud copy only with the Owner's yes in the team list it verified itself.
import "./helpers/locks";
import test from "node:test";
import assert from "node:assert/strict";
import { folder } from "./helpers/folder";
import { stored, workspace } from "./helpers/send-workspace";

const roles = ["owner", "pricing_owner", "sales_rep"] as [any, any, any];

test("the yes reaches everyone, stays through a role change, and stops every computer when it is taken back; what only the server says counts for nothing", async () => {
  const w = await workspace(roles);
  try {
    const [boss, po, rep] = w.people, may = (p: any): Promise<boolean> => p.s.ownersYes(), owners = async (edits: any[]) => { await boss.s.gridChange(edits); boss.s.autoRotateAt = 0; for (let i = 0; i < 2; i++) await boss.tick(); for (const p of [po, rep]) { await p.sync(); } };
    for (const p of w.people) assert.equal(await may(p), false, "sharing alone is no yes");
    // Somebody writes the field into the list on the server.
    await w.db.query(`UPDATE public.relay_epoch SET grid=grid||'{"vaultCopies":true}'::jsonb`); await rep.sync().catch(() => undefined); for (const p of w.people) assert.equal(await may(p), false, "a yes that no Owner signed"); await w.db.query("UPDATE public.relay_epoch SET grid=grid-'vaultCopies'");
    await owners([{ kind: "copies", allowed: true }]); for (const p of w.people) assert.equal(await may(p), true, p.actor.userId); assert.equal(stored(rep.c).epochs.at(-1)!.epoch.v, "2");
    await owners([{ kind: "role", userId: rep.actor.userId, role: "admin" }]); for (const p of w.people) assert.equal(await may(p), true, "a role change took it back");
    await owners([{ kind: "copies", allowed: false }]); for (const p of w.people) assert.equal(await may(p), false, "still sending");
  } finally { await w.close(); }
});

test("without a team list only an Owner's own vault may send; anyone else waits until their computer has the list", async () => {
  const w = await workspace(roles);
  try {
    const [boss, , rep] = w.people; for (const p of [boss, rep]) p.c.query("DELETE FROM relay_state"); const id = rep.actor.userId;
    for (const p of [boss, rep]) p.c.query("DELETE FROM role_assignments"); assert.equal(await boss.s.ownersYes(), true, "a vault of one's own, before anybody has a role");
    const give = (p: any, user: string, role: string) => p.c.query(`DELETE FROM role_assignments; INSERT INTO role_assignments VALUES('${user}','x','${role}','${user}','2026-12-24')`);
    for (const [role, yes] of [["owner", true], ["pricing_owner", false], ["sales_rep", false]] as const) { give(rep, id, role); assert.equal(await rep.s.ownersYes(), yes, role); } give(rep, boss.actor.userId, "owner"); assert.equal(await rep.s.ownersYes(), false, "somebody else is the Owner");
  } finally { await w.close(); }
});

test("PR 4.6: the page's answer: only an Owner allows copies for the team, everybody sees why theirs has stopped, and off always works", async () => {
  const w = await workspace(roles);
  try {
    for (const p of w.people) { p.s.storage = { directory: folder(), scope: crypto.randomUUID() }; p.s.cloudAudit = async () => undefined; }
    const [boss, po, rep] = w.people, code = (work: Promise<unknown>) => work.then(() => "done", (e: any) => e.code);
    for (const p of [po, rep]) assert.equal(await code(p.s.cloudAllow(true)), "FORBIDDEN", "only the Owner"); let s = await boss.s.cloudState(); assert.deepEqual([s.team, s.owner, s.allowed, s.asked, s.state, s.on], [true, true, false, null, "off", false]);
    assert.equal((await rep.s.cloudState()).owner, false); assert.equal(await code(rep.s.cloudSet(true, new AbortController().signal)), "CLOUD", "without the Owner's yes"); assert.equal(await code(rep.s.cloudSet(false, new AbortController().signal)), "done");
    s = await boss.s.cloudAllow(true); assert.deepEqual([s.allowed, s.asked], [false, true], "said, not in force yet"); await boss.s.cloudAllow(true); assert.equal(stored(boss.c).gridChanges?.length, 1, "said once"); boss.s.autoRotateAt = 0; for (let i = 0; i < 2; i++) await boss.tick(); await rep.sync();
    for (const p of [boss, rep]) { const x = await p.s.cloudState(); assert.deepEqual([x.allowed, x.asked], [true, null]); }
    s = await boss.s.cloudAllow(false); assert.deepEqual([s.allowed, s.asked], [true, false]); s = await boss.s.cloudAllow(true); assert.equal(s.asked, null, "changed their mind before it went out");
  } finally { await w.close(); }
});
