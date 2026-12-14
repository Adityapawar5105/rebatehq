// Team chat and record threads were retired on 14 Dec 2026 (blueprint section 22). Workspaces that used them keep those
// events in their relay log: each is a signed event whose content is `{kind:'thread', ...}`. They must still sync with no
// rejection and no conflict, approvals around them must still fold, and a vault saved by the older app (with its thread
// checkpoint, opened thread bodies and inbox position) must still load and compact.
import test from "node:test";
import assert from "node:assert/strict";
import { testDatabase } from "./helpers/database";
import { relayFixture, asRelay } from "./helpers/relay-fixtures";
import { relayPost, relayPage, relayDirectory } from "../lib/relay/store";
import { RelaySession, emptyRelay, RELAY_TAIL, relayObjects, type RelayState } from "../lib/relay/session";
import { encryptEvent } from "../lib/relay/crypto";
import type { Grid, Post } from "../lib/relay/protocol";
import { RECOMMENDED } from "../lib/sharing/catalog";
import { ROLE_IDS } from "../lib/vault/schema";
import type { RoleId } from "../lib/roles/access";

const ticks = () => ROLE_IDS.map(r => [r, [...RECOMMENDED[r]]]) as Grid["ticks"];
const gridOf = (people: Record<string, RoleId>) => (users: string[], previous: Grid | null): Grid =>
  previous ?? { v: "1", namedOwner: null, people: users.map(u => ({ userId: u, role: people[u] ?? "sales_rep", extras: [] })), ticks: ticks() };
const b64 = (n: number) => btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(n))));

async function team(db: any) {
  const fixture = await relayFixture(db), [a, b, c] = fixture.actors, saved = new Map<string, RelayState>();
  const client = (p: typeof a) => new RelaySession(p.actor, structuredClone(saved.get(p.actor.deviceId) ?? emptyRelay()), {
    directory: () => asRelay(db, p.actor, () => relayDirectory(db, p.actor)),
    page: (after, epoch) => asRelay(db, p.actor, () => relayPage(db, p.actor, after, epoch)),
    async post(value: Post) { await asRelay(db, p.actor, () => relayPost(db, p.actor, value)); },
  }, async v => { saved.set(p.actor.deviceId, structuredClone(v)); }, new AbortController().signal);
  for (const p of [a, b, c]) await client(p).register();
  const people = { [a.actor.userId]: "owner", [b.actor.userId]: "sales_manager", [c.actor.userId]: "sales_rep" } as Record<string, RoleId>;
  const v = await client(a).view(), root = await client(a).rotate(v.devices.map(d => ({ deviceId: d.deviceId, fingerprint: d.fingerprint })), gridOf(people));
  await client(b).join(root.fingerprint); await client(c).join(root.fingerprint);
  return { owner: a, manager: b, rep: c, client, saved, db };
}

/** What the retired app sent for a team message or a thread reply: a signed event with an opaque sealed body. */
async function legacyThreadEvent(t: Awaited<ReturnType<typeof team>>, who: typeof t.rep, pack: "team" | "items") {
  await t.client(who).sync();
  const s = t.saved.get(who.actor.deviceId)!, last = s.epochs.at(-1)!;
  const event = await encryptEvent(s.identity!, last.epoch, last.key, s.head, crypto.randomUUID(), "price_change",
    { kind: "thread", pack, iv: b64(12), body: b64(48) }, [], []);
  await asRelay(t.db, who.actor, () => relayPost(t.db, who.actor, { action: "event", event }));
  return event.id;
}

test("retired team chat: thread events already in the log sync with no rejection or conflict, and approvals still fold", async () => {
  const db = await testDatabase();
  try {
    const t = await team(db), { owner, manager, rep, client, saved } = t;
    const shared = await client(rep).share({ objectKind: "quote", title: "Q-CHAT", reference: "R-1", amountMinor: "100", currency: "USD", preset: "standard" });
    const object = shared.objects[0].id;
    const ids = [await legacyThreadEvent(t, rep, "team"), await legacyThreadEvent(t, owner, "items")];
    await client(rep).request(object, [owner.actor.userId]);
    await legacyThreadEvent(t, rep, "team");
    const decided = await client(owner).decide(object, "approve");
    assert.equal(decided.objects.find(o => o.id === object)!.approval?.status, "approved");
    for (const device of [owner, manager, rep]) {
      const view = await client(device).sync();
      const s = saved.get(device.actor.deviceId)!;
      assert.equal(view.sync.status, "synced", "a log with old chat events is not a conflict");
      assert.deepEqual(view.rejected, [], "old chat events are not rejected operations");
      assert.deepEqual(relayObjects(s).rejected, []);
      assert.ok(ids.every(id => s.entries.some(e => e.event.id === id && e.content?.kind === "thread")), "they are kept as known content");
      assert.equal(relayObjects(s).objects.find(o => o.id === object)!.approval?.status, "approved");
    }
  } finally { await db.close(); }
});

test("retired team chat: a vault saved by the older app (thread checkpoint, opened bodies, inbox position) loads and compacts", async () => {
  const db = await testDatabase(), before = { ...RELAY_TAIL };
  try {
    const t = await team(db), { owner, rep, client, saved } = t;
    const shared = await client(rep).share({ objectKind: "quote", title: "Q-OLD", reference: "R-2", amountMinor: "100", currency: "USD", preset: "standard" });
    await legacyThreadEvent(t, rep, "team");
    await client(owner).sync();
    // What the retired app left in a saved vault: an inbox position, an opened body on a thread entry, and a thread
    // checkpoint. None of it is read now.
    const old = saved.get(owner.actor.deviceId)! as any;
    old.inboxSeen = old.head.sequence;
    for (const e of old.entries) if (e.content?.kind === "thread") e.sealed = { state: "ok", body: { kind: "reply", text: "old" } };
    old.base = { sequence: "0", hash: "0".repeat(64), objects: [], rejected: [], threads: [{ id: "x" }], hidden: [], threadRejected: [], profiles: { u: null } };
    saved.set(owner.actor.deviceId, old);
    RELAY_TAIL.keep = 2; RELAY_TAIL.max = 4;
    for (let i = 0; i < 6; i++) await client(i % 2 ? owner : rep).comment(shared.objects[0].id, `after ${i}`, []);
    const view = await client(owner).sync();
    const s = saved.get(owner.actor.deviceId)! as any;
    assert.equal(view.sync.status, "synced");
    assert.ok(s.base && s.entries.length <= RELAY_TAIL.max, "the log compacted");
    assert.deepEqual(Object.keys(s.base).sort(), ["hash", "objects", "rejected", "sequence"], "the new checkpoint drops the retired thread fields");
    assert.equal(relayObjects(s).objects[0].comments.length, 6);
  } finally { Object.assign(RELAY_TAIL, before); await db.close(); }
});
