// Stress test fix plan F2 (15 Dec 2026): an Owner removes a member, restores one, or cancels a pending invitation.
// Removing suspends the membership (the row stays, so the audit log and any signed sharing grid keep their names), which
// ends the person's sign-in to the workspace, their relay directory entry and their API access at once: every check reads
// membership.status = 'active'. Their approved devices are revoked and their seat is released when the database allows
// it. A seat whose device registered a team-sharing key cannot be deleted (relay_device_key references the device), so it
// stays held; the person is already out of the relay directory either way, and an Owner's device renews the sharing keys
// without them the next time it is open (RelaySession.autoRotate renews keys for removals even with the code check on).
// No migration: membership.status, licence_device.status and invite.revoked_at already exist.
import type { PoolClient } from "pg";
import { appendAudit } from "./audit";
import { HttpError } from "./authz";
import { msg } from "./i18n/core";

export type AdminContext = { tenantId: string; userId: string; actorId: string };
type Db = Pick<PoolClient, "query">;
const code = (e: unknown) => typeof e === "object" && e && "code" in e ? String((e as { code: unknown }).code) : "";

/** Runs one statement inside a savepoint; a refusal rolls back only that statement. Returns null when it was refused. */
async function attempt<T>(db: Db, name: string, work: () => Promise<T>, refused: (e: unknown) => boolean): Promise<T | null> {
  await db.query(`SAVEPOINT ${name}`);
  try { const out = await work(); await db.query(`RELEASE SAVEPOINT ${name}`); return out; }
  catch (e) { await db.query(`ROLLBACK TO SAVEPOINT ${name}`); if (refused(e)) return null; throw e; }
}

export async function removeMember(db: Db, ctx: AdminContext, userId: string) {
  if (userId === ctx.userId) throw new HttpError(409, msg("api.users.cannotRemoveSelf"));
  const target = (await db.query<{ role: string; email: string; status: string }>("SELECT role,email,status FROM membership WHERE tenant_id=$1 AND user_id=$2 FOR UPDATE", [ctx.tenantId, userId])).rows[0];
  if (!target) throw new HttpError(404, msg("api.users.workspaceMemberNotFound"));
  if (target.status !== "active") throw new HttpError(409, msg("api.users.alreadyRemoved", { email: target.email }));
  if (target.role === "owner") {
    const owners = await db.query<{ n: number }>("SELECT count(*)::int AS n FROM membership WHERE tenant_id=$1 AND role='owner' AND status='active'", [ctx.tenantId]);
    if (Number(owners.rows[0]?.n) <= 1) throw new HttpError(409, msg("api.users.aWorkspaceMustKeep"));
  }
  await db.query("UPDATE membership SET status='suspended' WHERE tenant_id=$1 AND user_id=$2", [ctx.tenantId, userId]);
  // Revoking a device needs an active licence (enforce_licence_limits). The suspension alone already shuts the person out,
  // so an expired licence must not block a removal: the devices then stay as they are and drop out with the membership.
  const devices = await attempt(db, "remove_devices", async () => (await db.query("UPDATE licence_device SET status='revoked' WHERE tenant_id=$1 AND user_id=$2 AND status<>'revoked' RETURNING id", [ctx.tenantId, userId])).rows.length, e => code(e) === "23514");
  const seat = await attempt(db, "remove_seat", async () => (await db.query("DELETE FROM licence_seat WHERE tenant_id=$1 AND user_id=$2 RETURNING id", [ctx.tenantId, userId])).rows.length > 0, e => code(e) === "23503");
  const result = { userId, email: target.email, devicesRevoked: devices ?? 0, seatReleased: seat === true, seatKept: seat === null };
  await appendAudit(db as PoolClient, { tenantId: ctx.tenantId, actorId: ctx.actorId, action: "membership.removed", entityType: "membership", entityId: userId,
    before: { role: target.role, status: "active" }, after: { status: "suspended", email: target.email, devices_revoked: result.devicesRevoked, seat_released: result.seatReleased } });
  return result;
}

/** Gives a removed member their access back with the same role. Their devices stay revoked: the Owner approves them again
 *  in Licence, so nothing removed comes back without a decision. A seat is taken again if theirs was released. */
export async function restoreMember(db: Db, ctx: AdminContext, userId: string) {
  const target = (await db.query<{ role: string; email: string; status: string }>("SELECT role,email,status FROM membership WHERE tenant_id=$1 AND user_id=$2 FOR UPDATE", [ctx.tenantId, userId])).rows[0];
  if (!target) throw new HttpError(404, msg("api.users.workspaceMemberNotFound"));
  if (target.status === "active") throw new HttpError(409, msg("api.users.alreadyActive", { email: target.email }));
  await db.query("UPDATE membership SET status='active' WHERE tenant_id=$1 AND user_id=$2", [ctx.tenantId, userId]);
  const hasSeat = (await db.query("SELECT 1 FROM licence_seat WHERE tenant_id=$1 AND user_id=$2", [ctx.tenantId, userId])).rows.length > 0;
  if (!hasSeat) {
    try { await db.query("INSERT INTO licence_seat(tenant_id,user_id) VALUES($1,$2)", [ctx.tenantId, userId]); }
    catch (e) { if (code(e) === "23514") throw new HttpError(409, msg("api.users.noSeatToRestore")); throw e; }
  }
  await appendAudit(db as PoolClient, { tenantId: ctx.tenantId, actorId: ctx.actorId, action: "membership.restored", entityType: "membership", entityId: userId,
    before: { status: target.status }, after: { status: "active", role: target.role, email: target.email, seat_taken: !hasSeat } });
  return { userId, email: target.email, role: target.role };
}

/** Cancels a pending invitation: its link stops working at once (accept_tenant_invite requires revoked_at IS NULL) and
 *  it no longer holds a seat (invite_licence_limit counts only open invitations). */
export async function cancelInvite(db: Db, ctx: AdminContext, inviteId: string) {
  const row = (await db.query<{ email: string; role: string }>("UPDATE invite SET revoked_at=now() WHERE tenant_id=$1 AND id=$2 AND accepted_at IS NULL AND revoked_at IS NULL RETURNING email,role", [ctx.tenantId, inviteId])).rows[0];
  if (!row) throw new HttpError(404, msg("api.invite.notPending"));
  await appendAudit(db as PoolClient, { tenantId: ctx.tenantId, actorId: ctx.actorId, action: "invite.revoked", entityType: "invite", entityId: inviteId, after: { email: row.email, role: row.role } });
  return { id: inviteId, email: row.email };
}
