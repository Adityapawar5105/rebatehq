// Sharing programme PR 4.5: one person, two computers, one vault. The computer that takes over the other's copy keeps its own team key, and what the
// team sent meanwhile is neither lost nor undone.
import test from "node:test";
import assert from "node:assert/strict";
import { due, stored, workspace } from "./helpers/send-workspace";

const roles = ["owner", "pricing_owner", "sales_rep"] as [any, any, any];
const opens = (p: { s: any }) => p.s.relay({ id: "x", action: "relayAuto", data: {} }, new AbortController().signal);
const edit = async (w: any, p: any, price: number) => { await w.edit(p, price); due(p.s); await p.tick(); };

test("switching back and forth keeps one team key per computer; an older copy gets the team's newest price and can still send", async () => {
  const w = await workspace(roles);
  try {
    const [first, po, rep] = w.people; await po.sync(); await rep.sync(); const second = await w.restore(0, await w.backup(first)); await opens(second); for (let i = 0; i < 2; i++) await second.tick();
    const keyOf = (p: any) => stored(p.c).identity!.device.ecdh, mine = keyOf(second), epochs = async () => Number((await w.db.query("SELECT max(epoch_number) AS n FROM relay_epoch")).rows[0].n), before = await epochs(), devices = async () => Number((await w.db.query("SELECT count(*) AS n FROM relay_device_key")).rows[0].n), known = await devices();
    // The first computer saved its vault; the team changed a price after that, and the second one has received it.
    await first.tick(); const older = await w.backup(first); await po.tick(); await edit(w, po, 9100); await second.tick(); assert.equal(second.price(), "9100");
    await w.takeOver(second, older); assert.notEqual(second.price(), "9100", "the copy is older"); await second.tick(); assert.equal(second.price(), "9100", "the team's price came again");
    assert.equal(keyOf(second), mine); assert.deepEqual(stored(second.c).retired, []); await edit(w, second, 9200); await rep.sync(); assert.equal(rep.price(), "9200", "and it can send");
    // The other way round, twice more.
    await w.takeOver(first, await w.backup(second)); await first.tick(); await edit(w, first, 9300); await w.takeOver(second, await w.backup(first)); await second.tick(); await rep.sync(); for (const p of [first, second, rep]) assert.equal(p.price(), "9300");
    assert.deepEqual([await epochs(), await devices(), keyOf(second)], [before, known, mine], "no new keys for the team, no new computer");
  } finally { await w.close(); }
});

test("a role change this computer confirmed goes out after the switch, not one the other computer had waiting", async () => {
  const w = await workspace(roles);
  try {
    const [first, , rep] = w.people, second = await w.restore(0, await w.backup(first)); await opens(second); for (let i = 0; i < 2; i++) await second.tick(); await first.tick();
    w.net.down = true; const change = (p: any, role: string) => p.s.gridChange([{ kind: "role", userId: rep.actor.userId, role }]); await change(first, "accountant").catch(() => undefined); await change(second, "sales_manager").catch(() => undefined); const theirs = await w.backup(first); w.net.down = false;
    assert.equal((stored(second.c).gridChanges![0] as any).role, "sales_manager"); await w.takeOver(second, theirs); assert.equal((stored(second.c).gridChanges![0] as any).role, "sales_manager"); second.s.autoRotateAt = 0; for (let i = 0; i < 2; i++) await second.tick();
    const grid = (await w.db.query("SELECT grid FROM relay_epoch ORDER BY epoch_number DESC LIMIT 1")).rows[0].grid; assert.equal(grid.people.find((x: any) => x.userId === rep.actor.userId).role, "sales_manager");
  } finally { await w.close(); }
});

test("a copy from before sharing began does not take this computer out of the team", async () => {
  const w = await workspace(roles);
  try {
    const [first, , rep] = w.people, second = await w.restore(0, await w.backup(first)); await opens(second); for (let i = 0; i < 2; i++) await second.tick(); const old = await w.backup(first); old.query("DELETE FROM relay_state;DELETE FROM shared_books;DELETE FROM shared_published;DELETE FROM shared_pack_rows;DELETE FROM shared_edits");
    await w.takeOver(second, old); assert.ok(stored(second.c).epochs.length); for (let i = 0; i < 2; i++) await second.tick(); await edit(w, second, 9400); await rep.sync(); assert.equal(rep.price(), "9400");
  } finally { await w.close(); }
});
