// Sharing programme PR 1.2 (22 Dec 2026): the RebateHQ role chosen on an invitation is stored beside the invitation and then
// beside the membership (migration 20261222120000_member_labels.sql). It is a label: it grants nothing on the server, and the
// Owner-signed sharing grid stays the authority on who receives which data.
// The app deploys before an operator applies a migration, so every read and write of a label asks first whether the columns
// exist. Only "yes" is remembered: the answer turns to yes once, when the migration is applied, and never back.
import type { PoolClient } from "pg";
import { ACCESS_FOR, isInviteRole, type InviteRole } from "./invite-roles";

type Db = Pick<PoolClient, "query">;
let ready = false;
export async function labelsReady(db: Db): Promise<boolean> {
  if (ready) return true;
  const found = await db.query<{ n: string }>(`SELECT count(*)::text AS n FROM pg_catalog.pg_attribute WHERE NOT attisdropped
    AND ((attrelid='public.invite'::regclass AND attname='rebatehq_role') OR (attrelid='public.membership'::regclass AND attname IN ('rebatehq_role_hint','display_name')))`);
  return ready = found.rows[0]?.n === "3";
}
/** For tests, which open databases with and without the columns in one process. */
export const forgetLabels = () => { ready = false; };

/** The SELECT columns that read the labels, or typed NULLs while the migration is pending. */
export const memberLabelColumns = (on: boolean) => on ? "rebatehq_role_hint,display_name" : "NULL::text AS rebatehq_role_hint,NULL::text AS display_name";
export const inviteLabelColumn = (on: boolean) => on ? "rebatehq_role" : "NULL::text AS rebatehq_role";

/** Whether a role label may sit beside a workspace access level: exactly the access that role needs. */
export const labelFits = (label: InviteRole, access: string) => ACCESS_FOR[label] === access;

/** Sets or clears a member's role label. Clearing matters as much as setting: a label left from an earlier role would give it
 *  back to a person who drops off the sharing grid (their only device replaced) and joins it again. */
export async function setRoleHint(db: Db, tenantId: string, userId: string, label: InviteRole | null) {
  if (!await labelsReady(db)) return false;
  await db.query("UPDATE membership SET rebatehq_role_hint=$3 WHERE tenant_id=$1 AND user_id=$2", [tenantId, userId, label]);
  return true;
}

/** The labels an Owner's device uses when it adds people to the grid, by user ID. Row-level security shows an Owner every row
 *  of their workspace and anyone else only their own; the caller asks for an Owner only. */
export async function roleHints(db: Db, tenantId: string): Promise<Record<string, InviteRole>> {
  if (!await labelsReady(db)) return {};
  const rows = (await db.query<{ user_id: string; rebatehq_role_hint: string | null }>("SELECT user_id,rebatehq_role_hint FROM membership WHERE tenant_id=$1 AND status='active' AND rebatehq_role_hint IS NOT NULL", [tenantId])).rows;
  return Object.fromEntries(rows.filter(r => isInviteRole(r.rebatehq_role_hint)).map(r => [r.user_id, r.rebatehq_role_hint as InviteRole]));
}
