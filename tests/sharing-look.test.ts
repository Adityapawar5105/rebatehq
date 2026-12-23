// Sharing programme PR 3.4 (23 Dec 2026): a sync asks the server little, and a device that looks before the data is there looks again soon.
import test from "node:test";
import assert from "node:assert/strict";
import { RelayError } from "../lib/relay/protocol";
import { due, stored, workspace } from "./helpers/send-workspace";

test("looking for news makes one read for all lists; only a list with news is read, and a refused look asks for nothing more", async () => {
  const w = await workspace(["owner", "sales_manager", "sales_rep"]);
  try {
    const seat = w.people[1], owner = w.people[0]; await seat.sync(); let heads = 0, pages: string[] = [], lists = 0, refuse = false;
    const look = async () => { heads = 0; pages = []; lists = 0; const x = seat.session(), t = (x as any).transport, h = t.packHeads, p = t.packPage, d = t.directory;
      t.directory = (hints?: boolean) => { lists++; return d(hints); };
      t.packHeads = () => { heads++; if (refuse) throw new RelayError("NETWORK", "too many"); return h(); }; t.packPage = (pack: string, after: string) => { pages.push(pack); return p(pack, after); };
      await x.sync(); await seat.s.receiveAll(x, undefined, true); return [heads, pages]; };
    assert.deepEqual(await look(), [1, []]); assert.equal(lists, 1, "the member list is read once");
    await w.edit(owner, 9900); due(owner.s); await owner.tick();
    refuse = true; assert.deepEqual(await look(), [1, []]); assert.equal(seat.price(), "10500"); refuse = false;
    assert.deepEqual(await look(), [1, ["book"]]); assert.equal(seat.price(), "9900");
    // New keys arrive in the same sync: the list is read again, so that it belongs to them.
    await owner.s.gridChange([{ kind: "role", userId: w.people[2].actor.userId, role: "accountant" }]); await owner.tick(); const before = stored(seat.c).epochs.length;
    const late = seat.session(), t = (late as any).transport, d = t.directory; let first = true, reads = 0; const old = await d();
    t.directory = async (hints?: boolean) => { reads++; if (first) { first = false; return { ...old, latest: stored(seat.c).epochs.at(-1)!.epoch }; } return d(hints); };
    const view = await late.sync(); assert.equal(stored(seat.c).epochs.length, before + 1); assert.equal(reads, 2); assert.equal(view.devices.length, 3);
  } finally { await w.close(); }
});

test("a device that looks before the data is uploaded looks again by itself, soon, and stops once it has it", async () => {
  const w = await workspace(["owner", "sales_manager", "sales_rep"]);
  try {
    const [owner, seat] = w.people; await seat.sync(); const kept = new Map(w.objects); await w.edit(owner, 9900); due(owner.s); await owner.tick();
    const late = [...w.objects].filter(([k]) => !kept.has(k)); for (const [k] of late) w.objects.delete(k); // announced, not stored yet
    let rings = 0; seat.s.onRelayRing(() => { rings++; }); await seat.sync(); assert.equal(seat.price(), "10500"); assert.ok(late.length > 0);
    await seat.sync(); assert.equal(seat.s.lookTries, 2, "each empty look waits longer"); assert.equal(rings, 0);
    seat.s.lookTries = 0; await seat.sync(); await new Promise(r => setTimeout(r, 2_300)); assert.equal(rings, 1, "one timer, however often it looked");
    for (const [k, b] of late) w.objects.set(k, b); await seat.sync(); assert.equal(seat.price(), "9900"); assert.deepEqual([seat.s.lookTimer, seat.s.lookTries], [null, 0]);
    await new Promise(r => setTimeout(r, 2_300)); assert.equal(rings, 1);
  } finally { await w.close(); }
});

test("a request that fails once costs seconds, not the ten minutes until the next slow check", async () => {
  const w = await workspace(["owner", "sales_manager", "sales_rep"]);
  try {
    const [owner, seat] = w.people, open = seat.s.relaySession; await seat.sync(); await w.edit(owner, 9900); due(owner.s); await owner.tick();
    for (const [part, code] of [["packHeads", "NETWORK"], ["packPage", "LIMIT"], ["directory", "NETWORK"]] as const) {
      let ring = () => undefined as void, failed = false; const rang = new Promise<void>(r => { ring = r; }); seat.s.lookAgain(false); seat.s.onRelayRing(() => ring());
      seat.s.relaySession = async (signal: AbortSignal) => { const x = await open(signal), t = (x as any).transport; if (!failed) t[part] = async () => { failed = true; throw new RelayError(code, "once"); }; return x; };
      assert.equal(await seat.s.relayBackground(true), false, part); assert.ok(failed, part); assert.equal(seat.price(), part === "packHeads" ? "10500" : seat.price());
      await rang; seat.s.relaySession = open; assert.equal(await seat.s.relayBackground(true), true, part); assert.equal(seat.s.lookTimer, null, part);
      const next = Number(seat.price()) - 100; await w.edit(owner, next); due(owner.s); await owner.tick(); assert.notEqual(seat.price(), String(next));
    }
    await seat.s.relayBackground(true); assert.equal(seat.price(), "9600");
    // Locked in between: nothing rings any more.
    let rings = 0; seat.s.onRelayRing(() => { rings++; }); seat.s.lookAgain(true); seat.s.lookAgain(false); await new Promise(r => setTimeout(r, 2_300)); assert.equal(rings, 0);
  } finally { await w.close(); }
});
