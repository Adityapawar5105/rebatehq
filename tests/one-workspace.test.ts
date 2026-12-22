// Sharing programme PR 2.1 (22 Dec 2026): one live workspace per account, held by the database and not only by the routes.
import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID, createHash } from "node:crypto";
import { testDatabase } from "./helpers/database";
import { testIdentity } from "./helpers/signed-context";
import { mayInviteAgain, removeMember } from "../lib/team-admin";
import { inAnotherWorkspace, inviteRefused } from "../lib/auth-forward";
import { errorResponse } from "../lib/authz";
import { msg } from "../lib/i18n/core";

const refused = (e: unknown) => (e as { code?: string }).code === "RB001";
/** Each step runs in its own savepoint, as each request has its own transaction. */
async function step(db: any, who: string, work: () => Promise<unknown>) {
  await db.exec("SAVEPOINT step"); await db.exec("SET LOCAL ROLE rebatehq_app"); await testIdentity(db, who);
  try { const out = await work(); await db.exec("RESET ROLE"); return out; } catch (e) { await db.exec("ROLLBACK TO SAVEPOINT step"); await db.exec("RESET ROLE"); throw e; }
}
async function people(count: number, without: readonly string[] = []) {
  const db: any = await testDatabase(undefined, without), ids = Array.from({ length: count }, () => randomUUID()); await db.exec("BEGIN");
  for (const id of ids) await db.query("INSERT INTO auth.users(id,email,email_confirmed_at) VALUES($1,$2,now())", [id, id + "@example.test"]);
  /** What an operator does before inviting: a licence with free seats. */
  const licence = (tenant: string) => db.query("INSERT INTO public.workspace_licence(tenant_id,tier,valid_until) VALUES($1,'professional',now()+interval '1 day')", [tenant]);
  const live = async (id: string) => (await db.query("SELECT count(*)::int AS n FROM public.membership m JOIN public.tenant t USING(tenant_id) WHERE m.user_id=$1 AND m.status='active' AND t.deleted_at IS NULL", [id])).rows[0].n;
  const create = (id: string) => step(db, id, async () => (await db.query("SELECT public.create_tenant_with_owner('Workspace') AS id")).rows[0].id) as Promise<string>;
  const invite = async (tenant: string, by: string, id: string) => { const token = randomUUID(); await db.query("INSERT INTO public.invite(tenant_id,email,role,token_hash,invited_by,expires_at) VALUES($1,$2,'rep',$3,$4,now()+interval '1 day')", [tenant, id + "@example.test", createHash("sha256").update(token).digest("hex"), by]); return token; };
  const accept = (id: string, token: string) => step(db, id, () => db.query("SELECT public.accept_tenant_invite($1)", [token]));
  return { db, ids, licence, live, create, invite, accept };
}

test("an account cannot create a second live workspace", async () => {
  const w = await people(1), [a] = w.ids;
  try { await w.create(a); await assert.rejects(w.create(a), refused); assert.equal(await w.live(a), 1); } finally { await w.db.close(); }
});

test("an account in one workspace cannot accept an invitation to another", async () => {
  const w = await people(2), [a, b] = w.ids;
  try { const first = await w.create(a); await w.licence(first); const second = await w.create(b), token = await w.invite(first, a, b); await assert.rejects(w.accept(b, token), refused); assert.equal(await w.live(b), 1);
    // The invitation was not used up: once they have left the other workspace, the same link works.
    await w.db.query("UPDATE public.membership SET status='suspended' WHERE tenant_id=$1", [second]); await w.accept(b, token); assert.equal(await w.live(b), 1);
 } finally { await w.db.close(); }
});

test("a deleted workspace does not count, and bringing it back is refused while its people are elsewhere", async () => {
  const w = await people(1), [a] = w.ids;
  try {
    const first = await w.create(a); await w.db.query("UPDATE public.tenant SET deleted_at=now() WHERE tenant_id=$1", [first]); const second = await w.create(a); assert.equal(await w.live(a), 1);
    await w.db.exec("SAVEPOINT back"); await assert.rejects(w.db.query("UPDATE public.tenant SET deleted_at=NULL WHERE tenant_id=$1", [first]), refused); await w.db.exec("ROLLBACK TO SAVEPOINT back");
    await w.db.query("UPDATE public.tenant SET deleted_at=now() WHERE tenant_id=$1", [second]); await w.db.query("UPDATE public.tenant SET deleted_at=NULL WHERE tenant_id=$1", [first]); assert.equal(await w.live(a), 1);
  } finally { await w.db.close(); }
});

test("a removed person comes back only by accepting an invitation, also when they still hold a seat; the Owner learns nothing about other workspaces", async () => {
  const w = await people(2), [a, b] = w.ids, device = randomUUID(), state = async () => (await w.db.query("SELECT status,role,rebatehq_role_hint AS hint,(SELECT count(*)::int FROM public.licence_seat s WHERE s.tenant_id=m.tenant_id AND s.user_id=m.user_id) AS seats FROM public.membership m WHERE m.tenant_id=$1 AND m.user_id=$2", [first, b])).rows[0];
  const first = await w.create(a), ctx = { tenantId: first, userId: a, actorId: a } as never, email = b + "@example.test";
  try {
    await w.licence(first); await w.accept(b, await w.invite(first, a, b));
    // As a removal leaves them when a computer of theirs shared data (the seat stays) and the licence had expired (the computer stays approved).
    await w.db.query("INSERT INTO public.licence_device(id,tenant_id,user_id) VALUES($1,$2,$3)", [device, first, b]); await w.db.query("UPDATE public.licence_device SET status='active' WHERE id=$1", [device]); await w.db.query("UPDATE public.membership SET status='suspended' WHERE user_id=$1", [b]);
    assert.equal(await step(w.db, a, () => mayInviteAgain(w.db, ctx, email)), true); assert.equal((await w.db.query("SELECT status FROM public.licence_device WHERE id=$1", [device])).rows[0].status, "revoked", "no computer comes back without a new Approve");
    const token = await w.invite(first, a, b); assert.equal((await state()).status, "suspended", "an invitation alone gives nothing back");
    // They have started elsewhere meanwhile: they are told, the first Owner is not, and nothing keeps them out of the new workspace.
    const second = await w.create(b); await assert.rejects(w.accept(b, token), refused); assert.equal((await state()).status, "suspended"); assert.equal(await step(w.db, a, () => mayInviteAgain(w.db, ctx, email)), true, "the Owner's answer is the same either way");
    await w.db.query("UPDATE public.tenant SET deleted_at=now() WHERE tenant_id=$1", [second]); await w.accept(b, token); assert.deepEqual(await state(), { status: "active", role: "rep", hint: null, seats: 1 });
  } finally { await w.db.close(); }
});

test("a removed person whose email address has changed comes back with no computer approved", async () => {
  const w = await people(2), [a, b] = w.ids, device = randomUUID();
  try {
    const first = await w.create(a); await w.licence(first); await w.accept(b, await w.invite(first, a, b)); await w.db.query("INSERT INTO public.licence_device(id,tenant_id,user_id) VALUES($1,$2,$3)", [device, first, b]); await w.db.query("UPDATE public.licence_device SET status='active' WHERE id=$1", [device]);
    await w.db.query("UPDATE public.membership SET status='suspended',email='old-address@example.test' WHERE user_id=$1", [b]); await w.accept(b, await w.invite(first, a, b));
    assert.deepEqual((await w.db.query("SELECT status,email FROM public.membership WHERE user_id=$1", [b])).rows[0], { status: "active", email: b + "@example.test" }); assert.equal((await w.db.query("SELECT status FROM public.licence_device WHERE id=$1", [device])).rows[0].status, "revoked");
  } finally { await w.db.close(); }
});

test("a member cannot use an invitation, so the last Owner's role never changes that way; an invitation from before a removal is no way back", async () => {
  const w = await people(2), [a, b] = w.ids, invalid = (e: unknown) => (e as { code?: string }).code === "42501", row = async (id: string) => (await w.db.query("SELECT role,status FROM public.membership WHERE user_id=$1", [id])).rows[0];
  try {
    const first = await w.create(a), ctx = { tenantId: first, userId: a, actorId: a } as never; await w.licence(first); await assert.rejects(w.accept(a, await w.invite(first, a, a)), invalid); assert.deepEqual(await row(a), { role: "owner", status: "active" });
    await w.accept(b, await w.invite(first, a, b)); const early = await w.invite(first, a, b); await w.db.query("UPDATE public.invite SET created_at=now()-interval '1 hour' WHERE token_hash=$1", [createHash("sha256").update(early).digest("hex")]);
    await step(w.db, a, () => removeMember(w.db, ctx, b)); await assert.rejects(w.accept(b, early), invalid); assert.deepEqual(await row(b), { role: "rep", status: "suspended" });
    await w.accept(b, await w.invite(first, a, b)); assert.deepEqual(await row(b), { role: "rep", status: "active" }, "an invitation sent after the removal works");
  } finally { await w.db.close(); }
});

test("before the migration, a person who still holds a seat is not invited into an error", async () => {
  const w = await people(2, ["20261224120000"]), [a, b] = w.ids, email = b + "@example.test";
  try {
    const first = await w.create(a), ctx = { tenantId: first, userId: a, actorId: a } as never; await w.licence(first); await w.accept(b, await w.invite(first, a, b));
    await w.db.query("UPDATE public.membership SET status='suspended' WHERE user_id=$1", [b]); assert.equal(await step(w.db, a, () => mayInviteAgain(w.db, ctx, email)), false, "they still hold a seat");
    await w.db.query("UPDATE public.membership SET status='active' WHERE user_id=$1", [b]); await step(w.db, a, () => removeMember(w.db, ctx, b)); assert.equal(await step(w.db, a, () => mayInviteAgain(w.db, ctx, email)), true, "without one it works as after the migration");
  } finally { await w.db.close(); }
});

test("the refusal has words everywhere it can be met", async () => {
  const answer = errorResponse(Object.assign(new Error("one live workspace per account"), { code: "RB001" })); assert.equal(answer.status, 409); assert.equal((await answer.json()).error, msg("api.request.oneWorkspace"));
  assert.ok(inAnotherWorkspace({ code: "RB001" }) && !inAnotherWorkspace({ code: "42501" }) && !inAnotherWorkspace(null)); assert.equal(inviteRefused({ code: "RB001" }), false, "it is not an unusable invitation");
});
