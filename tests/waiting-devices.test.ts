// Sharing programme PR 1.5 (migration 20261223120000_waiting_devices.sql): a device waiting for approval registers its public key and
// reads its own state; an Owner sees who waits. Runs the real SQL and row-level security in PGlite, as the app's restricted role.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { testDatabase } from "./helpers/database";
import { relayFixture, asRelay } from "./helpers/relay-fixtures";
import { generateIdentity, verifyDevice } from "../lib/relay/crypto";
import { DeviceStateSchema, WaitingSchema, type Grid } from "../lib/relay/protocol";
import { forgetWaitingReady, relayDeviceState, relayDirectory, relayPost, relayWaiting, type RelayActor } from "../lib/relay/store";
import { forgetLabels } from "../lib/member-labels";
import { RelaySession, emptyRelay, type RelayState } from "../lib/relay/session";
import { ALL_PACKS } from "../lib/sharing/catalog";
import { ROLE_IDS } from "../lib/vault/schema";

const refused = (e: any) => e.code === "ACCESS" || e.code === "42501";
async function setup() {
  forgetLabels(); forgetWaitingReady(); const db: any = await testDatabase(), f = await relayFixture(db), [owner, manager, rep] = f.actors;
  await db.query("UPDATE public.membership SET display_name='Adi Owner' WHERE user_id=$1", [owner.actor.userId]);
  await db.query("UPDATE public.membership SET display_name='Maria',rebatehq_role_hint='sales_rep' WHERE user_id=$1", [rep.actor.userId]);
  await db.query("UPDATE public.licence_device SET status='pending' WHERE id=$1", [rep.actor.deviceId]);
  const as = <T>(a: RelayActor, work: () => Promise<T>) => asRelay(db, a, work), register = (a: typeof owner) => as(a.actor, () => relayPost(db, a.actor, { action: "register", device: a.identity.device }));
  return { db, owner, manager, rep, as, register, tenantId: f.tenantId, state: (a: typeof owner) => as(a.actor, () => relayDeviceState(db, a.actor)) };
}

test("a waiting device registers its key and reads its own state, and gets nothing else", async () => {
  const w = await setup();
  try {
    assert.deepEqual(DeviceStateSchema.parse(await w.state(w.rep)), { device: "pending", registered: false, included: false, owner: "Adi Owner" });
    await w.register(w.rep); await w.register(w.rep); assert.equal((await w.state(w.rep)).registered, true, "registering again is harmless");
    await assert.rejects(w.as(w.rep.actor, () => relayDirectory(w.db, w.rep.actor)), refused, "no directory while waiting");
    await assert.rejects(w.as(w.rep.actor, () => relayWaiting(w.db, w.rep.actor)), refused);
    await w.register(w.owner); const listed = await w.as(w.owner.actor, () => relayDirectory(w.db, w.owner.actor));
    assert.deepEqual(listed.devices.map(d => d.deviceId), [w.owner.actor.deviceId], "a waiting device is not one keys are wrapped for");
    // Another key for the same device, a key in someone else's name, a revoked or unknown device, and a person without a seat are all refused.
    const other = await generateIdentity(w.tenantId, w.rep.actor.userId, w.rep.actor.deviceId); await assert.rejects(w.as(w.rep.actor, () => relayPost(w.db, w.rep.actor, { action: "register", device: other.device })), (e: any) => e.code === "DEVICE");
    await assert.rejects(w.as(w.rep.actor, () => relayPost(w.db, w.rep.actor, { action: "register", device: w.manager.identity.device })), refused);
    const ghost = { ...w.rep.actor, deviceId: crypto.randomUUID() }, key = await generateIdentity(w.tenantId, ghost.userId, ghost.deviceId); await assert.rejects(w.as(ghost, () => relayPost(w.db, ghost, { action: "register", device: key.device })), refused);
    assert.equal((await w.as(ghost, () => relayDeviceState(w.db, ghost))).device, "none");
    await w.db.query("UPDATE public.licence_device SET status='revoked' WHERE id=$1", [w.rep.actor.deviceId]); assert.equal((await w.state(w.rep)).device, "revoked");
    await w.db.query("UPDATE public.licence_device SET status='pending' WHERE id=$1", [w.manager.actor.deviceId]); await w.db.query("DELETE FROM public.licence_device WHERE user_id=$1", [w.manager.actor.userId]); await w.db.query("DELETE FROM public.licence_seat WHERE user_id=$1", [w.manager.actor.userId]);
    await assert.rejects(w.state(w.manager), refused);
  } finally { await w.db.close(); }
});

test("only an Owner on an approved device sees who waits, with the key that device registered", async () => {
  const w = await setup();
  try {
    let list: any[] = WaitingSchema.parse(await w.as(w.owner.actor, () => relayWaiting(w.db, w.owner.actor))).waiting;
    assert.deepEqual(list.map(x => [x.deviceId, x.userId, x.name, x.access, x.hint, x.known, x.key]), [[w.rep.actor.deviceId, w.rep.actor.userId, "Maria", "rep", "sales_rep", false, null]], "listed before its key is there");
    await w.register(w.rep); list = (await w.as(w.owner.actor, () => relayWaiting(w.db, w.owner.actor))).waiting; assert.deepEqual(await verifyDevice(list[0].key), w.rep.identity.device);
    await assert.rejects(w.as(w.manager.actor, () => relayWaiting(w.db, w.manager.actor)), refused, "a Pricing Owner cannot add people");
    const outsider = await relayFixture(w.db), o = { ...outsider.actors[0].actor, tenantId: w.tenantId }; await assert.rejects(w.as(o, () => relayWaiting(w.db, o)), refused);
    // A second device of someone who already has one is marked as theirs; a suspended person is not offered at all.
    await w.db.query("INSERT INTO public.licence_device(id,tenant_id,user_id,status) VALUES($1::uuid,$2::uuid,$3::uuid,'pending')", [crypto.randomUUID(), w.tenantId, w.manager.actor.userId]);
    list = (await w.as(w.owner.actor, () => relayWaiting(w.db, w.owner.actor))).waiting; assert.equal(list.find(x => x.userId === w.manager.actor.userId)?.known, true);
    await w.db.query("UPDATE public.membership SET status='suspended' WHERE user_id=$1", [w.rep.actor.userId]); assert.ok(!(await w.as(w.owner.actor, () => relayWaiting(w.db, w.owner.actor))).waiting.some(x => x.userId === w.rep.actor.userId));
    await w.db.query("UPDATE public.licence_device SET status='pending' WHERE id=$1", [w.owner.actor.deviceId]).catch(() => undefined);
  } finally { await w.db.close(); }
});

test("once approved, the key registered while waiting is the one keys are wrapped for", async () => {
  const w = await setup(), saved = new Map<string, RelayState>();
  try {
    const client = (a: typeof w.owner) => new RelaySession(a.actor, structuredClone(saved.get(a.actor.deviceId) ?? { ...emptyRelay(), identity: a.identity }), { directory: () => w.as(a.actor, () => relayDirectory(w.db, a.actor)), page: async () => { throw new Error("unused"); }, async post(v) { await w.as(a.actor, () => relayPost(w.db, a.actor, v)); } }, async v => { saved.set(a.actor.deviceId, structuredClone(v)); }, new AbortController().signal);
    await w.register(w.owner); await w.register(w.rep); assert.equal((await w.state(w.rep)).included, false);
    await w.as(w.owner.actor, () => w.db.query("UPDATE public.licence_device SET status='active' WHERE id=$1", [w.rep.actor.deviceId]));
    const devices = (await w.as(w.owner.actor, () => relayDirectory(w.db, w.owner.actor))).devices; assert.deepEqual(devices.find(d => d.deviceId === w.rep.actor.deviceId)?.ecdh, w.rep.identity.device.ecdh);
    const view = await client(w.owner).view(), grid = (users: string[]): Grid => ({ v: "1", namedOwner: null, autoJoin: true, people: users.map(u => ({ userId: u, role: u === w.owner.actor.userId ? "owner" : "sales_rep", extras: [] })), ticks: ROLE_IDS.map(r => [r, ["owner", "pricing_owner"].includes(r) ? [...ALL_PACKS] : ["book"]]) as Grid["ticks"] });
    await client(w.owner).rotate(view.devices.map(d => ({ deviceId: d.deviceId, fingerprint: d.fingerprint })), grid).catch((e: Error) => { if (e.message !== "unused") throw e; });
    assert.equal((await w.state(w.rep)).included, true, "the waiting screen can see that its keys are there");
  } finally { await w.db.close(); }
});

test("the registration quotas and the server's receive time hold for a waiting device (security review, 22 Dec 2026)", async () => {
  const w = await setup();
  try {
    let refusedCount = 0, code = "";
    for (let i = 0; i < 12; i++) {
      const deviceId = crypto.randomUUID(), actor = { ...w.rep.actor, deviceId }; await w.db.query("INSERT INTO public.licence_device(id,tenant_id,user_id,status) VALUES($1::uuid,$2::uuid,$3::uuid,'pending')", [deviceId, w.tenantId, actor.userId]);
      const key = await generateIdentity(w.tenantId, actor.userId, deviceId);
      await w.as(actor, () => relayPost(w.db, actor, { action: "register", device: key.device })).catch((e: any) => { refusedCount++; code = e.code; });
    }
    assert.equal(refusedCount, 2, "ten a minute, as for an approved device"); assert.equal(code, "23514");
    const other = await generateIdentity(w.tenantId, w.rep.actor.userId, w.rep.actor.deviceId), d = other.device, raw = (v: string) => Uint8Array.from(atob(v), c => c.charCodeAt(0));
    await w.db.query("DELETE FROM public.relay_device_key"); await w.as(w.rep.actor, () => w.db.query("INSERT INTO public.relay_device_key(id,tenant_id,user_id,agreement_public,signing_public,possession_proof,signed_at,received_at) VALUES($1::uuid,$2::uuid,$3::uuid,$4::bytea,$5::bytea,$6::bytea,$7::timestamptz,'2000-01-01')", [d.deviceId, d.tenantId, d.userId, raw(d.ecdh), raw(d.signing), raw(d.signature), d.createdAt]));
    assert.equal((await w.db.query("SELECT count(*)::int AS n FROM public.relay_device_key WHERE received_at>now()-interval '1 hour'")).rows[0].n, 1, "a client cannot backdate its registration");
  } finally { await w.db.close(); }
});

test("an Owner is told once a day that a person waits, never about their own computer, and only by the waiting computer", async () => {
  const w = await setup();
  try {
    const { waitingNotice, waitingEmail, sendWaitingEmail } = await import("../lib/waiting-email"), notice = (a: RelayActor, device: string) => w.as(a, () => waitingNotice(w.db, w.tenantId, device));
    await w.db.query("DELETE FROM public.licence_device WHERE id=$1", [w.rep.actor.deviceId]); const add = async (user: string, ago = "0 minutes") => { const id = crypto.randomUUID(); await w.db.query("INSERT INTO public.licence_device(id,tenant_id,user_id,status) VALUES($1::uuid,$2::uuid,$3::uuid,'pending')", [id, w.tenantId, user]); await w.db.query("UPDATE public.licence_device SET created_at=now()-$2::interval WHERE id=$1::uuid", [id, ago]); return id; };
    const first = await add(w.rep.actor.userId), told = await notice(w.rep.actor, first); assert.deepEqual(told?.to, [w.owner.actor.userId + "@example.invalid"]); assert.equal(told?.person, "Maria");
    assert.equal(await notice(w.manager.actor, first), null, "nobody else can ask"); const second = await add(w.rep.actor.userId); assert.equal(await notice(w.rep.actor, second), null, "one a day for each person");
    await w.db.query("DELETE FROM public.licence_device WHERE user_id=$1", [w.rep.actor.userId]); assert.equal(await notice(w.rep.actor, await add(w.rep.actor.userId, "10 minutes")), null, "only when it has just started to wait");
    await w.db.query("DELETE FROM public.licence_device WHERE user_id=$1", [w.owner.actor.userId]); assert.equal(await notice(w.owner.actor, await add(w.owner.actor.userId)), null, "an Owner is not told about their own computer");
    const mail = waitingEmail({ to: ["o@example.invalid"], person: "Eve\r\nBcc: x <b>", workspace: "A & <i>B</i>" }, "https://app.example.invalid"); assert.ok(!/[\r\n]/.test(mail.subject)); assert.ok(!mail.html.includes("<b>") && !mail.html.includes("<i>")); assert.ok(mail.html.includes("https://app.example.invalid/home"));
    const env = { RESEND_API_KEY: "test", EMAIL_FROM: "a@example.invalid", APP_BASE_URL: "https://app.example.invalid" }, sent: string[] = [];
    assert.equal(await sendWaitingEmail(told!, env, (async (_u: unknown, i: RequestInit) => { sent.push(String(i.body)); return new Response("{}"); }) as typeof fetch), true); assert.equal(sent.length, 1); const body = JSON.parse(sent[0]); assert.deepEqual(Object.keys(body).sort(), ["from", "html", "subject", "text", "to"]); assert.equal(body.from, env.EMAIL_FROM); assert.ok(readFileSync("app/api/invites/route.ts", "utf8").includes("process.env.EMAIL_FROM"), "the same sender setting as invitations");
    assert.equal(await sendWaitingEmail(told!, env, (async () => { throw new Error("down"); }) as typeof fetch), false, "a failed email is never an error for the person waiting"); assert.equal(await sendWaitingEmail(told!, {}), false);
  } finally { await w.db.close(); }
});
