// PR 5.1a (24 Dec 2026): sending an invitation, for the form on the account page and for the People page of the vault, so both send
// the same request: the workspace access the role needs, and the role itself as a label (lib/invite-roles.ts).
import { msg } from "./i18n";
import { ACCESS_FOR, rememberInviteRole, type InviteRole } from "./invite-roles";

export async function sendInvite(tenantId: string, email: string, role: InviteRole): Promise<{ developmentOnly: boolean; inviteUrl: string }> {
  const r = await fetch("/api/invites", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email, role: ACCESS_FOR[role], rebatehqRole: role }) });
  const x = await r.json().catch(() => ({})) as { error?: string; roleStored?: boolean; developmentOnly?: boolean; inviteUrl?: string };
  if (!r.ok) throw new Error(x.error || msg("invite.invitationCouldNotBe2"));
  // Only while the server cannot store the label yet.
  if (!x.roleStored) rememberInviteRole(window.localStorage, tenantId, email, role);
  return { developmentOnly: !!x.developmentOnly, inviteUrl: x.inviteUrl ?? "" };
}
