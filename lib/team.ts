// Team and roles (25 Nov 2026): the workspace's members and open invitations, read by the server page and passed to the
// vault as props, so Settings › Team and roles can show one list of people at once. PR 5.1a: that page asks for the same two
// lists again (GET /api/users and /api/invites), because people are now invited and removed without leaving the vault.
// Control-plane identity data only (sign-in email, workspace role, status, dates): no business data.
import { isInviteRole, type InviteRole } from "./invite-roles";
export type WorkspaceRole = "owner" | "manager" | "analyst" | "rep";
export type TeamMember = { userId: string; email: string; role: WorkspaceRole; status: string; joinedAt: string;
  /** PR 1.2: the RebateHQ role this person was invited or last given (a label, membership.rebatehq_role_hint), and their name. */
  hint: InviteRole | null; displayName: string | null };
export type TeamInvite = { id: string; email: string; role: WorkspaceRole; expiresAt: string; sentAt: string; hint: InviteRole | null };
export type TeamDirectory = { members: TeamMember[]; invites: TeamInvite[]; canInvite: boolean;
  /** PR 5.1b: how many approved computers each person has, by user id; null where the server does not tell (only an Owner sees everyone's). */
  devices?: Readonly<Record<string, number>> | null };

const WORKSPACE_ROLES: readonly string[] = ["owner", "manager", "analyst", "rep"];
const role = (v: unknown): WorkspaceRole => (WORKSPACE_ROLES.includes(String(v)) ? String(v) : "rep") as WorkspaceRole;
const hint = (v: unknown) => isInviteRole(v) ? v : null;
const iso = (v: unknown) => (v instanceof Date ? v.toISOString() : String(v ?? ""));

export function teamDirectory(members: Record<string, unknown>[], invites: Record<string, unknown>[], canInvite: boolean): TeamDirectory {
  return {
    members: members.map(m => ({ userId: String(m.user_id), email: String(m.email ?? ""), role: role(m.role), status: String(m.status ?? ""), joinedAt: iso(m.created_at), hint: hint(m.rebatehq_role_hint), displayName: typeof m.display_name === "string" ? m.display_name : null })),
    invites: invites.map(i => ({ id: String(i.id ?? ""), email: String(i.email ?? ""), role: role(i.role), expiresAt: iso(i.expires_at), sentAt: iso(i.created_at), hint: hint(i.rebatehq_role) })),
    canInvite,
  };
}

/** The name a person is shown by: what an Owner typed, else what they entered themself, else the start of their email. A vault that knew only the
 *  email when they joined stored that as the name (mirrorGrid); it never hides the name they gave (PR 3.5). */
export function shownName(stored: string | undefined, m: Pick<TeamMember, "email" | "displayName">) {
  const typed = stored && stored.toLowerCase() !== m.email.toLowerCase() ? stored : "";
  return typed || m.displayName || m.email.split("@")[0] || m.email;
}

/**
 * The workspace role a RebateHQ role needs, matching the signed-grid verifier (team sharing S2): the grid's Owner must be
 * a workspace owner, and a publisher (Owner, Pricing Owner, or the named Pricing Owner) a workspace owner or manager.
 * Returns the message key of the problem, or null when the pair is allowed.
 */
export function roleConflict(vaultRole: string, named: boolean, workspace: WorkspaceRole | null): "people.needsOwner" | "people.needsManager" | null {
  if (!workspace) return null;
  if (vaultRole === "owner" && workspace !== "owner") return "people.needsOwner";
  if ((vaultRole === "pricing_owner" || named) && workspace !== "owner" && workspace !== "manager") return "people.needsManager";
  return null;
}
