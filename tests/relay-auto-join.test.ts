// Simple sharing, part 2b (15 Dec 2026; blueprint section 22, item 48): devices join and get keys without typing codes,
// unless the Owner requires a device code check. The setting is part of the signed grid, so the server cannot remove it and
// a Pricing Owner's rotation cannot drop it; it never protects a joiner (SECURITY_REVIEW.md R29).
import test from "node:test";
import assert from "node:assert/strict";
import { testDatabase } from "./helpers/database";
import { relayFixture, asRelay } from "./helpers/relay-fixtures";
import { relayPost, relayPage, relayDirectory } from "../lib/relay/store";
import { RelaySession, emptyRelay, type RelayState } from "../lib/relay/session";
import { gridBody } from "../lib/relay/crypto";
import { GridSchema, type Grid } from "../lib/relay/protocol";
import { RECOMMENDED } from "../lib/sharing/catalog";
import { ROLE_IDS } from "../lib/vault/schema";
import type { RoleId } from "../lib/roles/access";
import { VaultService } from "../lib/vault/service";
import { readFileSync } from "node:fs";
import { schemaSql, SCHEMA_VERSION } from "../lib/vault/schema";
import { duckdbConnection, rows as q } from "./helpers/duckdb-node";

const ticks = () => ROLE_IDS.map(r => [r, [...RECOMMENDED[r]]]) as Grid["ticks"];
/** The first grid from a role table; later ones keep the previous grid and add people new to the roster as Sales Reps. */
const gridOf = (people: Record<string, RoleId>, requireCode = false, legacy = false) => (users: string[], previous: Grid | null): Grid => previous
  ? { ...previous, people: users.map(u => previous.people.find(p => p.userId === u) ?? { userId: u, role: "sales_rep" as const, extras: [] }) }
  : { v: "1", namedOwner: null, people: users.map(u => ({ userId: u, role: people[u] ?? "sales_rep", extras: [] })), ticks: ticks(), ...(legacy ? {} : requireCode ? { requireCode: true as const } : { autoJoin: true as const }) };
type Actor = { actor: { tenantId: string; userId: string; deviceId: string } };

async function team(db: any) {
  const fixture = await relayFixture(db), [owner, manager, rep] = fixture.actors as Actor[], saved = new Map<string, RelayState>();
  const client = (p: Actor) => new RelaySession(p.actor, structuredClone(saved.get(p.actor.deviceId) ?? emptyRelay()), {
    directory: () => asRelay(db, p.actor, () => relayDirectory(db, p.actor)),
    page: (after, epoch) => asRelay(db, p.actor, () => relayPage(db, p.actor, after, epoch)),
    async post(value) { await asRelay(db, p.actor, () => relayPost(db, p.actor, value)); },
  }, async v => { saved.set(p.actor.deviceId, structuredClone(v)); }, new AbortController().signal);
  /** A second approved device for the same person (a new laptop). */
  const newDevice = async (p: Actor): Promise<Actor> => {
    const actor = { ...p.actor, deviceId: crypto.randomUUID() };
    await db.query("INSERT INTO public.licence_device(id,tenant_id,user_id,status) VALUES($1::uuid,$2::uuid,$3::uuid,'active')", [actor.deviceId, actor.tenantId, actor.userId]);
    // A device past the first starts pending (5B); the Owner approves it, which is the one step simple sharing keeps.
    await db.query("UPDATE public.licence_device SET status='active' WHERE id=$1::uuid", [actor.deviceId]);
    return { actor };
  };
  const start = async (requireCode = false) => {
    const roles = { [owner.actor.userId]: "owner", [manager.actor.userId]: "sales_manager" } as Record<string, RoleId>;
    const v = await client(owner).view();
    return client(owner).rotate(v.devices.map(d => ({ deviceId: d.deviceId, fingerprint: d.fingerprint })), gridOf(roles, requireCode));
  };
  return { owner, manager, rep, client, saved, newDevice, start, roles: { [owner.actor.userId]: "owner", [manager.actor.userId]: "sales_manager" } as Record<string, RoleId> };
}

test("simple sharing 2b: with no code check, a device joins by itself and a device approved later gets keys from the Owner's device", async () => {
  const db = await testDatabase();
  try {
    const { owner, manager, rep, client, newDevice, start, roles } = await team(db);
    for (const p of [owner, manager, rep]) await client(p).register();
    assert.equal(await client(rep).autoJoin(), false, "nothing to join before the Owner starts sharing");
    await start();
    assert.equal(await client(rep).autoJoin(), true, "the rep joins with no code typed");
    assert.equal(await client(manager).autoJoin(), true);
    assert.equal((await client(rep).view()).joined, true);
    assert.equal(await client(rep).autoJoin(), false, "a joined device does nothing");
    // A new laptop for the rep, approved by the Owner: it registers, the Owner's device renews keys, and it joins.
    const laptop = await newDevice(rep);
    await client(laptop).register();
    assert.equal(await client(laptop).autoJoin(), false, "no keys for it yet");
    assert.equal((await client(owner).view()).rotationRequired, true);
    assert.equal(await client(manager).autoRotate(gridOf(roles)), false, "only a grid Owner's device renews keys by itself");
    assert.equal(await client(owner).autoRotate(gridOf(roles)), true);
    assert.equal(await client(owner).autoRotate(gridOf(roles)), false, "nothing changed: no second renewal");
    assert.equal(await client(laptop).autoJoin(), true);
    const view = await client(laptop).view();
    assert.equal(view.joined, true); assert.ok(view.packs.includes("book") && !view.packs.includes("cost"), "a rep's new device holds no cost pack");
    // The other devices follow the new keys on their next sync.
    await client(rep).sync(); await client(manager).sync();
    assert.equal((await client(rep).view()).head.epoch, (await client(owner).view()).head.epoch);
  } finally { await db.close(); }
});

test("simple sharing 2b: with the Owner's code check on, nothing joins or gets keys by itself; removals still renew keys", async () => {
  const db = await testDatabase();
  try {
    const { owner, manager, rep, client, saved, newDevice, start, roles } = await team(db);
    for (const p of [owner, manager, rep]) await client(p).register();
    const root = await start(true);
    assert.equal(root.requireCode, true);
    assert.equal(await client(rep).autoJoin(), false, "the setting asks for the Owner's code");
    assert.equal((await client(rep).view()).requireCode, true);
    await client(rep).join(root.fingerprint); await client(manager).join(root.fingerprint);
    const laptop = await newDevice(rep);
    await client(laptop).register();
    assert.equal(await client(owner).autoRotate(gridOf(roles)), false, "a new device waits for its code to be typed");
    // The Owner types the new device's code: the manual rotation includes it, and the setting carries forward.
    const v = await client(owner).view();
    const after = await client(owner).rotate(v.devices.map(d => ({ deviceId: d.deviceId, fingerprint: d.fingerprint })), gridOf(roles));
    assert.equal(after.requireCode, true, "the setting survives a rotation");
    await client(laptop).join(root.fingerprint);
    // A removed device (revoked by the Owner) renews keys by itself: everyone left already holds keys.
    await db.query("UPDATE public.licence_device SET status='revoked' WHERE id=$1::uuid", [laptop.actor.deviceId]);
    assert.equal((await client(owner).view()).rotationRequired, true, "the server stops listing a revoked device");
    assert.equal(await client(owner).autoRotate(gridOf(roles)), true, "a removal renews keys with the check on");
    const members = (saved.get(owner.actor.deviceId)!.epochs.at(-1)!.epoch.members).map(m => m.deviceId);
    assert.ok(!members.includes(laptop.actor.deviceId) && members.length === 3, "the new keys leave the revoked laptop out");
  } finally { await db.close(); }
});

test("simple sharing 2b: a Pricing Owner's rotation cannot drop the Owner's code check, and a grid without it signs as before", async () => {
  const db = await testDatabase();
  try {
    const { owner, manager, rep, client, start } = await team(db);
    for (const p of [owner, manager, rep]) await client(p).register();
    // The manager is a Pricing Owner under the grid, so their device may publish new keys, but not change the grid.
    const v = await client(owner).view();
    const roles = { [owner.actor.userId]: "owner", [manager.actor.userId]: "pricing_owner" } as Record<string, RoleId>;
    const root = await client(owner).rotate(v.devices.map(d => ({ deviceId: d.deviceId, fingerprint: d.fingerprint })), gridOf(roles, true));
    await client(manager).join(root.fingerprint); await client(rep).join(root.fingerprint);
    const view = await client(manager).view();
    await assert.rejects(client(manager).rotate(view.devices.map(d => ({ deviceId: d.deviceId, fingerprint: d.fingerprint })), (users, previous) => { const { requireCode: _drop, ...rest } = previous!; void _drop; return { ...rest, people: users.map(u => previous!.people.find(p => p.userId === u)!) }; }), "a grid change signed by a Pricing Owner is refused, starting with their own device");
    // newEpoch runs the same verifier every device runs on sync (verifyGridEpoch), so the change never reached the server.
    assert.equal((await db.query("SELECT count(*)::int AS n FROM public.relay_epoch")).rows[0].n, 1, "nothing was published");
    await client(rep).sync(); assert.equal((await client(rep).view()).requireCode, true);
    void start;
  } finally { await db.close(); }
  // A grid with the setting off has exactly the signed body it had before the setting existed.
  const plain: Grid = { v: "1", namedOwner: null, people: [{ userId: crypto.randomUUID(), role: "owner", extras: [] }], ticks: ticks() };
  assert.deepEqual(gridBody(plain), ["rehq.relay.grid.v1", "1", null, plain.people.map(p => [p.userId, p.role, p.extras]), plain.ticks]);
  assert.deepEqual(gridBody({ ...plain, requireCode: true }).at(-1), "requireCode");
  assert.deepEqual(gridBody({ ...plain, autoJoin: true }).at(-1), "autoJoin", "stress test plan F3: the explicit choice is signed");
  assert.equal(GridSchema.safeParse({ ...plain, requireCode: true, autoJoin: true }).success, false, "a grid cannot say both");
});

test("stress test plan F3: a workspace whose grid has no explicit choice keeps the code check; nothing joins or is keyed by itself", async () => {
  const db = await testDatabase();
  try {
    const { owner, manager, rep, client, newDevice, roles } = await team(db);
    for (const p of [owner, manager, rep]) await client(p).register();
    // A grid signed before the choice was explicit (every workspace that started sharing before 15 Dec 2026).
    const v = await client(owner).view();
    const root = await client(owner).rotate(v.devices.map(d => ({ deviceId: d.deviceId, fingerprint: d.fingerprint })), gridOf(roles, false, true));
    assert.equal(root.requireCode, true, "the Owner sees the code check as on");
    assert.equal(await client(rep).autoJoin(), false, "a device does not trust the server-listed Owner key by itself");
    await client(rep).join(root.fingerprint); await client(manager).join(root.fingerprint);
    const laptop = await newDevice(rep); await client(laptop).register();
    assert.equal(await client(owner).autoRotate(gridOf(roles, false, true)), false, "a new device is not keyed without its code");
    assert.equal(await client(laptop).autoJoin(), false);
  } finally { await db.close(); }
});

test("simple sharing 2b: an automatic renewal drops this device's own key publication that never reached the server", async () => {
  const db = await testDatabase();
  try {
    const { owner, manager, rep, client, saved, newDevice, start, roles } = await team(db);
    for (const p of [owner, manager, rep]) await client(p).register();
    await start();
    const laptop = await newDevice(manager); await client(laptop).register();
    // A publication signed here whose post failed: without the fix, every later rotation would say "sync or discard".
    const state = saved.get(owner.actor.deviceId)!;
    saved.set(owner.actor.deviceId, { ...state, pendingEpoch: structuredClone(state.epochs.at(-1)! as unknown as RelayState["pendingEpoch"]) } as RelayState);
    saved.get(owner.actor.deviceId)!.pendingEpoch!.epoch = { ...saved.get(owner.actor.deviceId)!.pendingEpoch!.epoch, id: crypto.randomUUID() };
    assert.equal(await client(owner).autoRotate(gridOf(roles)), true);
    assert.equal(saved.get(owner.actor.deviceId)!.pendingEpoch, null);
  } finally { await db.close(); }
});

test("simple sharing 2b: the automatic grid keeps the signed grid, adds new people as Sales Reps and leaves the Owner's draft alone", () => {
  const s = new VaultService(() => undefined) as unknown as { identity: { userId: string }; autoGridFor(): (users: string[], previous: Grid | null) => Grid };
  const owner = crypto.randomUUID(), pricing = crypto.randomUUID(), newcomer = crypto.randomUUID(), gone = crypto.randomUUID();
  s.identity = { userId: owner };
  const previous: Grid = { v: "1", namedOwner: gone, people: [{ userId: owner, role: "owner", extras: [] }, { userId: pricing, role: "pricing_owner", extras: [] }, { userId: gone, role: "sales_rep", extras: [] }], ticks: ticks(), requireCode: true };
  const next = s.autoGridFor()([owner, pricing, newcomer], previous);
  assert.deepEqual(next.people.map(p => [p.userId, p.role]), [[owner, "owner"], [pricing, "pricing_owner"], [newcomer, "sales_rep"]]);
  assert.equal(next.namedOwner, null, "a named Pricing Owner who left is dropped");
  assert.equal(next.requireCode, true, "the Owner's code check carries forward");
  // Stress test plan F3: a grid with no explicit choice is renewed with the code check written out; automatic joining carries
  // forward only when an Owner chose it.
  const { requireCode: _r, ...legacy } = previous; void _r;
  assert.deepEqual([s.autoGridFor()([owner, pricing], legacy).requireCode, s.autoGridFor()([owner, pricing], legacy).autoJoin], [true, undefined]);
  assert.deepEqual([s.autoGridFor()([owner, pricing], { ...legacy, autoJoin: true }).autoJoin, s.autoGridFor()([owner, pricing], { ...legacy, autoJoin: true }).requireCode], [true, undefined]);
  s.identity = { userId: pricing };
  assert.throws(() => s.autoGridFor()([owner, pricing], previous), "only a grid Owner builds the automatic grid");
});

test("simple sharing 2b: a failed set-up call keeps automation on, so the tick retries and an Owner's device still renews keys", async () => {
  const s = new VaultService(() => undefined) as unknown as Record<string, unknown> & { relay(r: unknown, signal: AbortSignal): Promise<unknown> };
  s.relaySession = async () => { throw new Error("network down"); };
  await assert.rejects(s.relay({ id: "auto", action: "relayAuto", data: {} }, new AbortController().signal));
  assert.equal(s.relayOn, true);
});

test("simple sharing 2b: after an automatic renewal the Owner's pending role edit survives, in Team and roles and in the draft", async () => {
  const tag = Date.now().toString(36), c = await duckdbConnection();
  c.query(`ATTACH ':memory:' AS rebase_${tag}; USE rebase_${tag};`); c.query(schemaSql(SCHEMA_VERSION));
  c.query(`INSERT INTO vault_meta(id,schema_version,tier,scope,audit_tip,audit_count,pricing_revision) VALUES(1,${SCHEMA_VERSION},'professional','unit','tip',0,0)`);
  try {
    const owner = crypto.randomUUID(), rep = crypto.randomUUID(), newcomer = crypto.randomUUID();
    const g0: Grid = { v: "1", namedOwner: null, people: [{ userId: owner, role: "owner", extras: [] }, { userId: rep, role: "sales_rep", extras: [] }], ticks: ticks() };
    const g1: Grid = { ...g0, people: [...g0.people, { userId: newcomer, role: "sales_rep" as const, extras: [] }].sort((a, b) => a.userId < b.userId ? -1 : 1) };
    const draft: Grid = { ...g0, people: g0.people.map(p => p.userId === rep ? { ...p, role: "sales_manager" as const } : p) };
    // The vault after the renewal: the new grid is signed, the draft was edited from the old one, and Team and roles holds the edit.
    const state = { ...emptyRelay(), epochs: [{ epoch: { v: "2", grid: g1 }, key: "k", packs: {} }], identity: {}, gridDraft: draft, gridDraftBase: JSON.stringify(gridBody(g0)) };
    c.query(`INSERT INTO relay_state VALUES(1,'${JSON.stringify(state).replace(/'/g, "''")}')`);
    c.query(`INSERT INTO role_assignments VALUES('${owner}','Olive','owner','${owner}','2025-01-01'),('${rep}','Raj','sales_manager','${owner}','2025-01-01')`);
    const s = new VaultService(() => undefined) as unknown as Record<string, unknown> & { rebaseDraft(): Promise<void>; mirrorGrid(session: unknown, view: unknown): Promise<void> };
    s.engine = { conn: { query: async (sql: string) => c.query(sql) } }; s.identity = { userId: owner, tenantId: "t" };
    s.licence = { tier: "professional", assert() {}, guard() {}, view: () => null, claims: { tier: "professional" }, writable: true };
    s.writable = async () => s.engine; s.save = async () => undefined; s.touch = () => undefined;
    await s.rebaseDraft();
    await s.mirrorGrid({ grid: () => g1 }, { devices: [] });
    assert.equal(q(c, `SELECT role FROM role_assignments WHERE user_id='${rep}'`)[0].role, "sales_manager", "Team and roles keeps the pending edit");
    const after = JSON.parse(String(q(c, "SELECT payload FROM relay_state")[0].payload)) as { gridDraft: Grid; gridDraftBase: string };
    assert.equal(after.gridDraft.people.find(p => p.userId === rep)!.role, "sales_manager", "the draft keeps the edit");
    assert.ok(after.gridDraft.people.some(p => p.userId === newcomer), "and gains the newcomer");
    assert.equal(after.gridDraftBase, JSON.stringify(gridBody(g1)), "and is now based on the new grid");
    // The background tick moves the draft before it mirrors the grid.
    const src = readFileSync("lib/vault/service.ts", "utf8");
    assert.ok(src.indexOf("if (draftFresh) await this.rebaseDraft();") < src.indexOf("await this.mirrorGrid(session, await session.view());"));
  } finally { c.close(); }
});
