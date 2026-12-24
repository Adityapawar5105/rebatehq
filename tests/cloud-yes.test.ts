// Sharing programme PR 4.6: in a workspace that shares, a computer sends a cloud copy only with the Owner's yes in the team list it verified itself.
import "./helpers/locks";
import test from "node:test";
import assert from "node:assert/strict";
import { stored, workspace } from "./helpers/send-workspace";

const roles = ["owner", "pricing_owner", "sales_rep"] as [any, any, any];

test("the yes reaches everyone, stays through a role change, and stops every computer when it is taken back; what only the server says counts for nothing", async () => {
  const w = await workspace(roles);
  try {
    const [boss, po, rep] = w.people, may = async (p: any) => { await p.s.noteCopies(); return p.s.copiesYes as boolean; }, owners = async (edits: any[]) => { await boss.s.gridChange(edits); boss.s.autoRotateAt = 0; for (let i = 0; i < 2; i++) await boss.tick(); for (const p of [po, rep]) { await p.sync(); } };
    for (const p of w.people) assert.equal(await may(p), false, "sharing alone is no yes");
    // Somebody writes the field into the list on the server.
    await w.db.query(`UPDATE public.relay_epoch SET grid=grid||'{"vaultCopies":true}'::jsonb`); await rep.sync().catch(() => undefined); for (const p of w.people) assert.equal(await may(p), false, "a yes that no Owner signed"); await w.db.query("UPDATE public.relay_epoch SET grid=grid-'vaultCopies'");
    await owners([{ kind: "copies", allowed: true }]); for (const p of w.people) assert.equal(await may(p), true, p.actor.userId); assert.equal(stored(rep.c).epochs.at(-1)!.epoch.v, "2");
    await owners([{ kind: "role", userId: rep.actor.userId, role: "admin" }]); for (const p of w.people) assert.equal(await may(p), true, "a role change took it back");
    await owners([{ kind: "copies", allowed: false }]); for (const p of w.people) assert.equal(await may(p), false, "still sending");
  } finally { await w.close(); }
});
