// Sharing programme PR 2.1 (22 Dec 2026): one live workspace per account, held by the database and not only by the routes.
import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID, createHash } from "node:crypto";
import { testDatabase } from "./helpers/database";
import { testIdentity } from "./helpers/signed-context";
import { removeMember, restoreMember } from "../lib/team-admin";
import { inAnotherWorkspace, inviteRefused } from "../lib/auth-forward";
import { errorResponse, HttpError } from "../lib/authz";
import { msg } from "../lib/i18n/core";

const refused = (e: unknown) => (e as { code?: string }).code === "RB001";
/** Each step runs in its own savepoint, as each request has its own transaction. */
async function step(db: any, who: string, work: () => Promise<unknown>) {
  await db.exec("SAVEPOINT step"); await db.exec("SET LOCAL ROLE rebatehq_app"); await testIdentity(db, who);
  try { const out = await work(); await db.exec("RESET ROLE"); return out; } catch (e) { await db.exec("ROLLBACK TO SAVEPOINT step"); await db.exec("RESET ROLE"); throw e; }
}
async function people(count: number) {
  const db: any = await testDatabase(), ids = Array.from({ length: count }, () => randomUUID()); await db.exec("BEGIN");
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

test("access is not given back to a person who has joined another workspace since, and the Owner reads why", async () => {
  const w = await people(2), [a, b] = w.ids;
  try {
    const first = await w.create(a); await w.licence(first); await w.accept(b, await w.invite(first, a, b)); const ctx = { tenantId: first, userId: a, actorId: a } as never;
    await step(w.db, a, () => removeMember(w.db, ctx, b)); await w.create(b);
    await assert.rejects(step(w.db, a, () => restoreMember(w.db, ctx, b, "rep")), (e: any) => e instanceof HttpError && e.status === 409 && e.message === msg("api.users.inAnotherWorkspace", { email: b + "@example.test" })); assert.equal(await w.live(b), 1);
  } finally { await w.db.close(); }
});

test("the refusal has words everywhere it can be met", async () => {
  const answer = errorResponse(Object.assign(new Error("one live workspace per account"), { code: "RB001" })); assert.equal(answer.status, 409); assert.equal((await answer.json()).error, msg("api.request.oneWorkspace"));
  assert.ok(inAnotherWorkspace({ code: "RB001" }) && !inAnotherWorkspace({ code: "42501" }) && !inAnotherWorkspace(null)); assert.equal(inviteRefused({ code: "RB001" }), false, "it is not an unusable invitation");
});
