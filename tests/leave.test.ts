// Sharing programme PR 4.7: a vault with something still waiting for the team does not go from a computer by itself.
import "./helpers/locks";
import test from "node:test";
import assert from "node:assert/strict";
import { recordFile } from "../lib/vault-sync/record";
import { folder } from "./helpers/folder";
import { stored, workspace } from "./helpers/send-workspace";

const roles = ["owner", "pricing_owner", "sales_rep"] as [any, any, any], signal = () => new AbortController().signal;

test("a role change or a price that has not gone out keeps the vault; once it is out the vault may go; a rep who sends nothing is free", async () => {
  const w = await workspace(roles);
  try {
    const gone = new Set<unknown>(); for (const p of w.people) { const head = { current: "s1", sequence: "1" }; p.s.storage = { directory: folder(), scope: crypto.randomUUID(), activeHead: head, readHead: async () => head, clear: async () => { gone.add(p); } }; p.s.copyHolds = async () => "safe"; p.s.dispose = async () => undefined; p.s.lease = async () => undefined; p.s.withoutUpload = (f: any) => f(); p.s.cloud = () => ({ end: async () => undefined, complete: async () => null, saved: async () => undefined, progress: null }); }
    const [boss, po, rep] = w.people, state = async (p: any) => (await p.s.leaveCheck(signal())).state; for (const p of w.people) await p.sync(); assert.equal(await state(rep), "safe");
    w.net.down = true; await boss.s.gridChange([{ kind: "role", userId: rep.actor.userId, role: "admin" }]); assert.equal(await state(boss), "team"); assert.deepEqual(await boss.s.leaveRemove(false, signal()), { removed: false, state: "team" }); assert.equal(gone.size, 0); assert.equal(stored(boss.c).gridChanges?.length, 1);
    await w.edit(po, 9999); assert.deepEqual(await po.s.leaveRemove(false, signal()), { removed: false, state: "team" }, "nobody else sends this price"); assert.equal(gone.size, 0);
    w.net.down = false; assert.deepEqual(await po.s.leaveRemove(false, signal()), { removed: true, state: "safe" }, "it went out first"); await rep.sync(); assert.equal(rep.price(), "9999");
    // Without an active licence nothing can be sent, so nobody may say that nothing waits.
    po.s.licence.writable = false; assert.equal(await state(po), "team"); const sent = w.puts.length + w.bodies.length; assert.deepEqual(await po.s.leaveRemove(false, signal()), { removed: false, state: "team" }, "a lapsed licence lets nothing go by itself"); assert.equal(w.puts.length + w.bodies.length, sent, "and sends nothing"); po.s.licence.writable = true; assert.equal(await state(po), "safe");
    // Stop, pressed before the upload has begun, keeps it from beginning.
    let uploads = 0; const stopped = new AbortController(), cloud = po.s.cloud; stopped.abort(); po.s.cloud = () => ({ ...cloud(), complete: async () => { uploads++; return null; } }); const store = po.s.storage.directory; await recordFile(store, po.s.storage.scope).update(r => ({ ...r, on: true, sent: null }));
    assert.equal((await po.s.leaveRemove(false, stopped.signal)).removed, false); assert.equal(uploads, 0, "it began after Stop"); await po.s.leaveRemove(false, signal()); assert.equal(uploads, 1); po.s.cloud = cloud; gone.delete(po); gone.add(po);
    // Online, a role change goes out in the same go: the newest signed list has it, and then the vault may leave.
    assert.deepEqual(await boss.s.leaveRemove(false, signal()), { removed: true, state: "safe" }); assert.equal(stored(boss.c).gridChanges?.length ?? 0, 0); await rep.sync(); assert.equal(stored(rep.c).epochs.at(-1)!.epoch.v === "2" && (stored(rep.c).epochs.at(-1)!.epoch as any).grid.people.find((x: any) => x.userId === rep.actor.userId).role, "admin"); assert.equal(gone.size, 2);
    w.net.down = true; await boss.s.gridChange([{ kind: "role", userId: rep.actor.userId, role: "sales_rep" }]); assert.deepEqual(await boss.s.leaveRemove(true, signal()), { removed: true, state: "team" }, "said on purpose");
  } finally { await w.close(); }
});
