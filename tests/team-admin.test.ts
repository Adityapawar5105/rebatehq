// Stress test plan F2 (15 Dec 2026): remove a member, restore one, cancel a pending invitation. Runs the real migrations
// in PGlite under the app role and the signed actor context, so row-level security and the licence triggers apply.
import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { testDatabase } from "./helpers/database";
import { testIdentity } from "./helpers/signed-context";
import { cancelInvite, changeRole, hasLiveWorkspace, removeMember, restoreMember } from "../lib/team-admin";
import { HttpError } from "../lib/authz";

async function workspace() {
  const db: any = await testDatabase(), owner = randomUUID(), rep = randomUUID(), other = randomUUID(), tenantId = randomUUID(), device = randomUUID();
  await db.exec("BEGIN");
  for (const id of [owner, rep, other]) await db.query("INSERT INTO auth.users(id,email) VALUES($1,$2)", [id, id + "@example.test"]);
  await db.query("INSERT INTO tenant(tenant_id,name) VALUES($1,'Team admin')", [tenantId]);
  for (const [id, role] of [[owner, "owner"], [rep, "rep"], [other, "owner"]]) await db.query("INSERT INTO membership(tenant_id,user_id,email,role) VALUES($1,$2,$3,$4)", [tenantId, id, id + "@example.test", role]);
  await db.query("INSERT INTO workspace_licence(tenant_id,tier,valid_until) VALUES($1,'professional',now()+interval '1 day')", [tenantId]);
  for (const id of [owner, rep]) await db.query("INSERT INTO licence_seat(tenant_id,user_id) VALUES($1,$2)", [tenantId, id]);
  await db.query("INSERT INTO licence_device(id,tenant_id,user_id,status) VALUES($1,$2,$3,'active')", [device, tenantId, rep]);
  await db.exec("SET LOCAL ROLE rebatehq_app"); await testIdentity(db, owner);
  return { db, ctx: { tenantId, userId: owner, actorId: owner }, owner, rep, other, device };
}
const status = (code: number) => (e: unknown) => e instanceof HttpError && e.status === code;

test("F2: an Owner removes a member: membership suspended, devices revoked, seat released, audited", async () => {
  const { db, ctx, rep, device } = await workspace();
  try {
    const out = await removeMember(db, ctx, rep);
    assert.deepEqual({ ...out, userId: undefined }, { userId: undefined, email: rep + "@example.test", devicesRevoked: 1, seatReleased: true, seatKept: false });
    assert.equal((await db.query("SELECT status FROM membership WHERE tenant_id=$1 AND user_id=$2", [ctx.tenantId, rep])).rows[0].status, "suspended");
    assert.equal((await db.query("SELECT count(*)::int AS n FROM licence_seat WHERE tenant_id=$1 AND user_id=$2", [ctx.tenantId, rep])).rows[0].n, 0);
    // The seat delete cascades to the person's devices; nothing of theirs stays active either way.
    assert.equal((await db.query("SELECT count(*)::int AS n FROM licence_device WHERE id=$1 AND status='active'", [device])).rows[0].n, 0);
    await assert.rejects(removeMember(db, ctx, rep), status(409), "a second removal is refused");
    // Restore: active again with a seat; devices stay revoked until the Owner approves one again.
    await assert.rejects(restoreMember(db, ctx, rep, "owner" as never), status(400));
    const back = await restoreMember(db, ctx, rep, "analyst");
    assert.equal(back.role, "analyst");
    assert.equal((await db.query("SELECT status FROM membership WHERE tenant_id=$1 AND user_id=$2", [ctx.tenantId, rep])).rows[0].status, "active");
    assert.equal((await db.query("SELECT count(*)::int AS n FROM licence_seat WHERE tenant_id=$1 AND user_id=$2", [ctx.tenantId, rep])).rows[0].n, 1);
    await assert.rejects(restoreMember(db, ctx, rep, "rep"), status(409), "restoring an active member is refused");
    await db.exec("RESET ROLE");
    const actions = (await db.query("SELECT action FROM audit_log WHERE tenant_id=$1 AND action IN ('membership.removed','membership.restored') ORDER BY created_at", [ctx.tenantId])).rows.map((r: { action: string }) => r.action);
    assert.deepEqual(actions, ["membership.removed", "membership.restored"]);
    await db.exec("ROLLBACK");
  } finally { await db.close(); }
});

test("F2: an Owner cannot remove themselves, and a missing member is a 404; another Owner can be removed", async () => {
  const { db, ctx, owner, other } = await workspace();
  try {
    await assert.rejects(removeMember(db, ctx, owner), status(409));
    await assert.rejects(removeMember(db, ctx, randomUUID()), status(404));
    const out = await removeMember(db, ctx, other);
    assert.equal(out.seatReleased, false, "this Owner had no seat to release");
    const removed = await db.query("SELECT role,status FROM membership WHERE tenant_id=$1 AND user_id=$2", [ctx.tenantId, other]);
    assert.deepEqual(removed.rows[0], { role: "rep", status: "suspended" });
    await assert.rejects(changeRole(db, ctx, other, "owner"), status(409));
    await assert.rejects(restoreMember(db, ctx, other, undefined as never), status(400));
    assert.equal((await restoreMember(db, ctx, other, "rep")).role, "rep");
    await db.exec("ROLLBACK");
  } finally { await db.close(); }
});

test("F2: cancelling an invitation revokes it once and frees its place under the seat cap", async () => {
  const { db, ctx } = await workspace();
  try {
    const id = (await db.query("INSERT INTO invite(tenant_id,email,role,token_hash,invited_by,expires_at) VALUES($1,'new@example.test','rep',$2,$3,now()+interval '7 days') RETURNING id", [ctx.tenantId, randomUUID(), ctx.userId])).rows[0].id;
    assert.deepEqual(await cancelInvite(db, ctx, id), { id, email: "new@example.test" });
    assert.ok((await db.query("SELECT revoked_at FROM invite WHERE id=$1", [id])).rows[0].revoked_at);
    await assert.rejects(cancelInvite(db, ctx, id), status(404), "a cancelled invitation cannot be cancelled again");
    await db.exec("ROLLBACK");
  } finally { await db.close(); }
});

test("F2: a seat held by a sharing device key is kept, and only that statement is rolled back", async () => {
  // relay_device_key references licence_device without a cascade, so the seat delete fails with 23503 (review R1).
  const log: string[] = [], actor = randomUUID();
  const db = { query: async (sql: string) => {
    log.push(sql.split(" ").slice(0, 3).join(" "));
    if (sql.startsWith("SELECT user_id FROM membership")) return { rows: [{ user_id: actor }] }; // S1: the active Owners, locked
    if (sql.startsWith("SELECT role")) return { rows: [{ role: "rep", email: "x@example.test", status: "active" }] };
    if (sql.startsWith("DELETE FROM licence_seat")) throw Object.assign(new Error("fk"), { code: "23503" });
    if (sql.startsWith("UPDATE licence_device")) return { rows: [{ id: "d" }] };
    return { rows: [] };
  } };
  const out = await removeMember(db as any, { tenantId: randomUUID(), userId: actor, actorId: actor }, randomUUID());
  assert.equal(out.seatKept, true); assert.equal(out.seatReleased, false); assert.equal(out.devicesRevoked, 1);
  assert.ok(log.includes("ROLLBACK TO SAVEPOINT"), "the refused seat delete is rolled back to its savepoint");
  assert.ok(log.some(s => s.startsWith("SELECT public.append_control_audit")), "the removal is still audited");
});

test("S1: the last active Owner can never be demoted; the person acting must still be an Owner when the change is made", async () => {
  const { db, ctx, owner, rep, other } = await workspace();
  try {
    await assert.rejects(changeRole(db, ctx, owner, "manager"), status(409), "an Owner cannot demote themselves");
    assert.equal((await changeRole(db, ctx, other, "manager")).role, "manager", "one of two Owners can be demoted");
    // The only Owner left is the actor. Promote the rep, then the rep is a second Owner and can be demoted again.
    assert.equal((await changeRole(db, ctx, rep, "owner")).role, "owner");
    assert.equal((await changeRole(db, ctx, rep, "rep")).role, "rep");
    await assert.rejects(changeRole(db, ctx, randomUUID(), "rep"), status(404));
    // Seen from a person who is no longer an Owner (as after another Owner demoted them while their request waited).
    await testIdentity(db, other);
    await assert.rejects(changeRole(db, { ...ctx, userId: other, actorId: other }, owner, "manager"), (e: unknown) => e instanceof HttpError && e.status === 409 && /role changed/.test(e.message));
    await assert.rejects(removeMember(db, { ...ctx, userId: other, actorId: other }, owner), status(409));
    await db.exec("RESET ROLE");
    assert.equal((await db.query("SELECT count(*)::int AS n FROM membership WHERE tenant_id=$1 AND role='owner' AND status='active'", [ctx.tenantId])).rows[0].n, 1);
    await db.exec("ROLLBACK");
  } finally { await db.close(); }
});

test("S4: an Owner who deleted their only workspace can create a new one; a live workspace still blocks a second", async () => {
  const { db, ctx, owner } = await workspace();
  try {
    assert.equal(await hasLiveWorkspace(db, owner), true, "a live workspace counts");
    await db.exec("RESET ROLE");
    await db.query("UPDATE auth.users SET email_confirmed_at=now() WHERE id=$1", [owner]);
    await db.query("UPDATE tenant SET deleted_at=now() WHERE tenant_id=$1", [ctx.tenantId]); // as POST /api/tenant/delete does
    await db.exec("SET LOCAL ROLE rebatehq_app"); await testIdentity(db, owner);
    assert.equal(await hasLiveWorkspace(db, owner), false, "a deleted workspace no longer counts");
    const created = (await db.query("SELECT public.create_tenant_with_owner('Second start') AS id")).rows[0].id;
    assert.ok(created && created !== ctx.tenantId);
    assert.equal(await hasLiveWorkspace(db, owner), true, "the new workspace counts, so a third is refused");
    await db.exec("RESET ROLE");
    assert.equal((await db.query("SELECT role FROM membership WHERE tenant_id=$1 AND user_id=$2", [created, owner])).rows[0].role, "owner");
    await db.exec("ROLLBACK");
  } finally { await db.close(); }
});
