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
import type { InviteRole } from "./invite-roles";
import { labelFits, setRoleHint } from "./member-labels";

export type AdminContext = { tenantId: string; userId: string; actorId: string };
type Db = Pick<PoolClient, "query">;
const code = (e: unknown) => typeof e === "object" && e && "code" in e ? String((e as { code: unknown }).code) : "";

/** Runs one statement inside a savepoint; a refusal rolls back only that statement. Returns null when it was refused. */
async function attempt<T>(db: Db, name: string, work: () => Promise<T>, refused: (e: unknown) => boolean): Promise<T | null> {
  await db.query(`SAVEPOINT ${name}`);
  try { const out = await work(); await db.query(`RELEASE SAVEPOINT ${name}`); return out; }
  catch (e) { await db.query(`ROLLBACK TO SAVEPOINT ${name}`); if (refused(e)) return null; throw e; }
}

/** Stress test S1 (17 Dec 2026): locks every active Owner of the workspace, always in the same order, and returns how many
 *  there are. Each change that can take an Owner away calls this first, before it locks the person it changes. Locking
 *  only that person let two Owners demote each other at the same moment: each saw two Owners and the workspace was left
 *  with none. Now the second change waits for the first to commit and then counts the Owners that remain (a row the
 *  first one demoted or removed no longer matches when the lock is granted). One order for every caller: no deadlock.
 *  The person acting must still be an active Owner once the lock is granted. */
export async function lockOwners(db: Db, ctx: AdminContext): Promise<number> {
  const locked = (await db.query<{ user_id: string }>("SELECT user_id FROM membership WHERE tenant_id=$1 AND role='owner' AND status='active' ORDER BY user_id FOR UPDATE", [ctx.tenantId])).rows;
  // The route checked the person's permission before this wait. If another Owner demoted or removed them meanwhile, they
  // may no longer change the team: refuse plainly (row-level security would otherwise hide the rows, a misleading 404).
  if (!locked.some(r => r.user_id === ctx.userId)) throw new HttpError(409, msg("api.users.noLongerOwner"));
  return locked.length;
}

/** Changes a member's workspace role. The last active Owner can never be demoted, even by two requests at once.
 *  PR 1.2: `label` is the RebateHQ role the change is for, kept beside the membership (lib/member-labels.ts). A change that
 *  names none clears the label, so a role given earlier can never come back through it. */
export async function changeRole(db: Db, ctx: AdminContext, userId: string, role: "owner" | "manager" | "analyst" | "rep", label: InviteRole | null = null) {
  if (label && !labelFits(label, role)) throw new HttpError(400, msg("api.users.chooseAValidWorkspace"));
  if (userId === ctx.userId) throw new HttpError(409, msg("api.users.askAnotherOwnerTo"));
  const owners = await lockOwners(db, ctx);
  const target = (await db.query<{ role: string; email: string; status: string }>("SELECT role,email,status FROM membership WHERE tenant_id=$1 AND user_id=$2 FOR UPDATE", [ctx.tenantId, userId])).rows[0];
  if (!target) throw new HttpError(404, msg("api.users.workspaceMemberNotFound"));
  if (target.status !== "active") throw new HttpError(409, msg("api.users.alreadyRemoved", { email: target.email }));
  if (target.role === "owner" && role !== "owner" && owners <= 1) throw new HttpError(409, msg("api.users.aWorkspaceMustKeep"));
  await db.query("UPDATE membership SET role=$3 WHERE tenant_id=$1 AND user_id=$2", [ctx.tenantId, userId, role]);
  await setRoleHint(db, ctx.tenantId, userId, label);
  await appendAudit(db as PoolClient, { tenantId: ctx.tenantId, actorId: ctx.actorId, action: "membership.role_changed", entityType: "membership", entityId: userId,
    before: { role: target.role }, after: { role, email: target.email, ...(label ? { rebatehq_role: label } : {}) } });
  return { userId, email: target.email, role };
}

export async function removeMember(db: Db, ctx: AdminContext, userId: string) {
  if (userId === ctx.userId) throw new HttpError(409, msg("api.users.cannotRemoveSelf"));
  const owners = await lockOwners(db, ctx);
  const target = (await db.query<{ role: string; email: string; status: string }>("SELECT role,email,status FROM membership WHERE tenant_id=$1 AND user_id=$2 FOR UPDATE", [ctx.tenantId, userId])).rows[0];
  if (!target) throw new HttpError(404, msg("api.users.workspaceMemberNotFound"));
  if (target.status !== "active") throw new HttpError(409, msg("api.users.alreadyRemoved", { email: target.email }));
  if (target.role === "owner" && owners <= 1) throw new HttpError(409, msg("api.users.aWorkspaceMustKeep"));
  await db.query("UPDATE membership SET role='rep',status='suspended' WHERE tenant_id=$1 AND user_id=$2", [ctx.tenantId, userId]);
  await setRoleHint(db, ctx.tenantId, userId, null); // PR 1.2: someone who comes back starts from the role chosen then
  // Revoking a device needs an active licence (enforce_licence_limits). The suspension alone already shuts the person out,
  // so an expired licence must not block a removal: the devices then stay as they are and drop out with the membership.
  const devices = await attempt(db, "remove_devices", async () => (await db.query("UPDATE licence_device SET status='revoked' WHERE tenant_id=$1 AND user_id=$2 AND status<>'revoked' RETURNING id", [ctx.tenantId, userId])).rows.length, e => code(e) === "23514");
  // PR 1.5: a computer that only waited for approval left a key that nothing signed refers to; without it the seat can go too.
  if ((await db.query<{ ok: boolean }>("SELECT to_regprocedure('public.forget_unused_device_keys(uuid,uuid)') IS NOT NULL AS ok")).rows[0]?.ok) await db.query("SELECT public.forget_unused_device_keys($1::uuid,$2::uuid)", [ctx.tenantId, userId]);
  const seat = await attempt(db, "remove_seat", async () => (await db.query("DELETE FROM licence_seat WHERE tenant_id=$1 AND user_id=$2 RETURNING id", [ctx.tenantId, userId])).rows.length > 0, e => code(e) === "23503");
  const result = { userId, email: target.email, devicesRevoked: devices ?? 0, seatReleased: seat === true, seatKept: seat === null };
  await appendAudit(db as PoolClient, { tenantId: ctx.tenantId, actorId: ctx.actorId, action: "membership.removed", entityType: "membership", entityId: userId,
    before: { role: target.role, status: "active" }, after: { status: "suspended", email: target.email, devices_revoked: result.devicesRevoked, seat_released: result.seatReleased } });
  return result;
}

/** Gives a removed member their access back with an explicitly selected role. Their devices stay revoked: the Owner approves them again
 *  in Licence, so nothing removed comes back without a decision. A seat is taken again if theirs was released. */
export async function restoreMember(db: Db, ctx: AdminContext, userId: string, role: "manager" | "analyst" | "rep") {
  if (!["manager", "analyst", "rep"].includes(role)) throw new HttpError(400, msg("api.users.chooseAValidWorkspace"));
  await lockOwners(db, ctx);
  const target = (await db.query<{ role: string; email: string; status: string }>("SELECT role,email,status FROM membership WHERE tenant_id=$1 AND user_id=$2 FOR UPDATE", [ctx.tenantId, userId])).rows[0];
  if (!target) throw new HttpError(404, msg("api.users.workspaceMemberNotFound"));
  if (target.status === "active") throw new HttpError(409, msg("api.users.alreadyActive", { email: target.email }));
  // Expiry may have prevented revocation on removal. Restore only after
  // any leftover devices are revoked, never with their prior approval.
  await db.query("UPDATE licence_device SET status='revoked' WHERE tenant_id=$1 AND user_id=$2 AND status<>'revoked'", [ctx.tenantId, userId]);
  try { await db.query("UPDATE membership SET status='active',role=$3 WHERE tenant_id=$1 AND user_id=$2", [ctx.tenantId, userId, role]); }
  catch (e) { if (code(e) === "RB001") throw new HttpError(409, msg("api.users.inAnotherWorkspace", { email: target.email })); throw e; } // PR 2.1
  await setRoleHint(db, ctx.tenantId, userId, null);
  const hasSeat = (await db.query("SELECT 1 FROM licence_seat WHERE tenant_id=$1 AND user_id=$2", [ctx.tenantId, userId])).rows.length > 0;
  if (!hasSeat) {
    try { await db.query("INSERT INTO licence_seat(tenant_id,user_id) VALUES($1,$2)", [ctx.tenantId, userId]); }
    catch (e) { if (code(e) === "23514") throw new HttpError(409, msg("api.users.noSeatToRestore")); throw e; }
  }
  await appendAudit(db as PoolClient, { tenantId: ctx.tenantId, actorId: ctx.actorId, action: "membership.restored", entityType: "membership", entityId: userId,
    before: { status: target.status }, after: { status: "active", role, email: target.email, seat_taken: !hasSeat } });
  return { userId, email: target.email, role };
}

/** Cancels a pending invitation: its link stops working at once (accept_tenant_invite requires revoked_at IS NULL) and
 *  it no longer holds a seat (invite_licence_limit counts only open invitations). */
export async function cancelInvite(db: Db, ctx: AdminContext, inviteId: string) {
  const row = (await db.query<{ email: string; role: string }>("UPDATE invite SET revoked_at=now() WHERE tenant_id=$1 AND id=$2 AND accepted_at IS NULL AND revoked_at IS NULL RETURNING email,role", [ctx.tenantId, inviteId])).rows[0];
  if (!row) throw new HttpError(404, msg("api.invite.notPending"));
  await appendAudit(db as PoolClient, { tenantId: ctx.tenantId, actorId: ctx.actorId, action: "invite.revoked", entityType: "invite", entityId: inviteId, after: { email: row.email, role: row.role } });
  return { id: inviteId, email: row.email };
}

/** Stress test S4 (17 Dec 2026): whether the person already belongs to a workspace, for "Create workspace". A workspace
 *  its Owner deleted (tenant.deleted_at set; purged after 30 days) no longer counts, as it does not count anywhere else
 *  (lib/context.ts), so an Owner who deleted their only workspace can start again. */
export async function hasLiveWorkspace(db: Db, userId: string): Promise<boolean> {
  return (await db.query("SELECT 1 FROM membership m JOIN tenant t ON t.tenant_id=m.tenant_id WHERE m.user_id=$1 AND m.status='active' AND t.deleted_at IS NULL LIMIT 1", [userId])).rows.length > 0;
}
