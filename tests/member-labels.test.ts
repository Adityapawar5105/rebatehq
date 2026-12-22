// Sharing programme PR 1.2 (22 Dec 2026): the role chosen on an invitation travels with it (migration 20261222120000). Runs the
// real migrations in PGlite under the app role, and again on a database that does not have the new columns yet.
import test from "node:test";
import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { testDatabase } from "./helpers/database";
import { testIdentity } from "./helpers/signed-context";
import { relayFixture, asRelay } from "./helpers/relay-fixtures";
import { relayDirectory } from "../lib/relay/store";
import { changeRole, removeMember, restoreMember } from "../lib/team-admin";
import { forgetLabels, inviteLabelColumn, labelsReady, memberLabelColumns, roleHints } from "../lib/member-labels";
import { InviteSchema } from "../lib/validators";
import { HttpError } from "../lib/authz";

const pending = async (db: any) => { await db.exec("ALTER TABLE public.invite DROP COLUMN rebatehq_role; ALTER TABLE public.membership DROP COLUMN rebatehq_role_hint, DROP COLUMN display_name"); forgetLabels(); };
const hintOf = async (db: any, userId: string) => (await db.query("SELECT rebatehq_role_hint AS h FROM public.membership WHERE user_id=$1::uuid", [userId])).rows[0].h;

test("the invitation API takes a role only with the workspace access it needs", () => {
  assert.ok(InviteSchema.safeParse({ email: "a@example.test", role: "analyst", rebatehqRole: "accountant" }).success);
  assert.ok(InviteSchema.safeParse({ email: "a@example.test", role: "rep" }).success, "an older page still works");
  for (const bad of [{ role: "rep", rebatehqRole: "accountant" }, { role: "manager", rebatehqRole: "owner" }, { role: "rep", rebatehqRole: "boss" }]) assert.equal(InviteSchema.safeParse({ email: "a@example.test", ...bad }).success, false, JSON.stringify(bad));
});

test("accepting an invitation gives the member its role label, for a new member and for one who had a row before", async () => {
  forgetLabels(); const db: any = await testDatabase();
  try {
    const { tenantId, actors } = await relayFixture(db), owner = actors[0].actor, person = randomUUID(), email = "maria@example.test";
    await db.query("INSERT INTO auth.users(id,email,email_confirmed_at) VALUES($1::uuid,$2,now())", [person, email]);
    const accept = async (label: string | null, access: string) => {
      const token = randomUUID() + randomUUID();
      await asRelay(db, owner, () => db.query("INSERT INTO invite(tenant_id,email,role,token_hash,invited_by,expires_at,rebatehq_role) VALUES($1,$2,$3,$4,$5,now()+interval '7 days',$6)", [tenantId, email, access, createHash("sha256").update(token).digest("hex"), owner.userId, label]));
      await asRelay(db, { ...owner, userId: person }, () => db.query("SELECT public.accept_tenant_invite($1)", [token]));
    };
    await accept("accountant", "analyst"); assert.equal(await hintOf(db, person), "accountant");
    // The same person again (their row exists): the newer invitation's label replaces the older one, and none clears it.
    for (const [label, access] of [["admin", "manager"], [null, "rep"]] as const) {
      await db.query("DELETE FROM public.licence_seat WHERE tenant_id=$1::uuid AND user_id=$2::uuid", [tenantId, person]); await accept(label, access); assert.equal(await hintOf(db, person), label);
    }
  } finally { await db.close(); forgetLabels(); }
});

test("every role change sets or clears the label, so an earlier role can never come back through it", async () => {
  forgetLabels(); const db: any = await testDatabase();
  try {
    const { tenantId, actors } = await relayFixture(db), owner = actors[0].actor, manager = actors[1].actor.userId, ctx = { tenantId, userId: owner.userId, actorId: owner.userId }, as = <T>(work: () => Promise<T>) => asRelay(db, owner, work);
    await as(() => changeRole(db, ctx, manager, "manager", "sales_manager")); assert.equal(await hintOf(db, manager), "sales_manager");
    // Same workspace access, another role without cost: the label must follow, or a replaced device would bring cost back.
    await as(() => changeRole(db, ctx, manager, "manager", "admin")); assert.equal(await hintOf(db, manager), "admin");
    await assert.rejects(as(() => changeRole(db, ctx, manager, "rep", "accountant")), (e: unknown) => e instanceof HttpError && e.status === 400);
    assert.equal(await hintOf(db, manager), "admin", "a refused change changes nothing");
    await as(() => changeRole(db, ctx, manager, "analyst")); assert.equal(await hintOf(db, manager), null, "a change of access alone clears it");
    await as(() => changeRole(db, ctx, manager, "analyst", "accountant")); await as(() => removeMember(db, ctx, manager)); assert.equal(await hintOf(db, manager), null, "removal clears it");
    await db.query("UPDATE public.membership SET rebatehq_role_hint='accountant' WHERE user_id=$1::uuid", [manager]); await as(() => restoreMember(db, ctx, manager, "rep")); assert.equal(await hintOf(db, manager), null, "a restored member starts without one");
  } finally { await db.close(); forgetLabels(); }
});

test("only an Owner's device that asks gets the labels", async () => {
  forgetLabels(); const db: any = await testDatabase();
  try {
    const { actors } = await relayFixture(db), [owner, manager, rep] = actors.map(a => a.actor);
    const { deviceBody: _unused, ...cryptoLib } = await import("../lib/relay/crypto"); void _unused;
    for (const a of actors) { const d = a.identity.device, b = cryptoLib.unbase64; await db.query("INSERT INTO public.relay_device_key(id,tenant_id,user_id,agreement_public,signing_public,possession_proof,signed_at) VALUES($1::uuid,$2::uuid,$3::uuid,$4::bytea,$5::bytea,$6::bytea,$7::timestamptz)", [d.deviceId, d.tenantId, d.userId, b(d.ecdh), b(d.signing), b(d.signature), d.createdAt]); }
    await db.query("UPDATE public.membership SET rebatehq_role_hint='accountant' WHERE user_id=$1::uuid", [rep.userId]);
    const hints = async (actor: typeof owner, ask: boolean) => (await asRelay(db, actor, () => relayDirectory(db, actor, ask))).devices.filter(d => "hint" in d).map(d => [d.userId, d.hint]);
    assert.deepEqual(await hints(owner, true), [[rep.userId, "accountant"]]);
    assert.deepEqual(await hints(owner, false), []); assert.deepEqual(await hints(manager, true), []); assert.deepEqual(await hints(rep, true), [], "not even their own: the grid decides");
  } finally { await db.close(); forgetLabels(); }
});

test("until the migration is applied, the same code runs without labels", async () => {
  const db: any = await testDatabase();
  try {
    const { tenantId, actors } = await relayFixture(db), owner = actors[0].actor, rep = actors[2].actor.userId; await pending(db);
    await asRelay(db, owner, async () => {
      assert.equal(await labelsReady(db), false); assert.deepEqual(await roleHints(db, tenantId), {});
      await changeRole(db, { tenantId, userId: owner.userId, actorId: owner.userId }, rep, "analyst", "accountant");
      assert.equal((await db.query(`SELECT role,${memberLabelColumns(false)} FROM membership WHERE user_id=$1::uuid`, [rep])).rows[0].rebatehq_role_hint, null);
      await db.query(`SELECT id,${inviteLabelColumn(false)} FROM invite`);
      assert.deepEqual((await relayDirectory(db, owner, true)).devices.filter(d => d.hint), []);
    });
  } finally { await db.close(); forgetLabels(); }
});
