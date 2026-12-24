// PR 5.1a (24 Dec 2026): what an Owner does with people, for the People page of the vault and the invitation form on the account page, so
// both send the same requests.
import { msg } from "./i18n";
import { ACCESS_FOR, rememberInviteRole, type InviteRole } from "./invite-roles";
import { teamDirectory, type TeamDirectory } from "./team";
import type { VaultClient } from "./vault/client";
import type { RoleList } from "./vault/protocol";

const reply = async (r: Response) => await r.json().catch(() => ({})) as { error?: string; data?: Record<string, unknown>; roleStored?: boolean; developmentOnly?: boolean; inviteUrl?: string };

/** The workspace's people and open invitations, as the server has them now, and for an Owner how many computers each has: requests that carry nothing. */
export async function loadTeam(canInvite: boolean): Promise<TeamDirectory> {
  const get = async (path: "/api/users" | "/api/invites" | "/api/licence/devices") => { const r = await fetch(path, { cache: "no-store" }); if (!r.ok) throw new Error(path); return (await r.json() as { data: Record<string, unknown>[] }).data; };
  const [members, invites, computers] = await Promise.all([get("/api/users"), get("/api/invites"), canInvite ? get("/api/licence/devices").catch(() => null) : null]);
  const devices: Record<string, number> | null = computers && {}; for (const d of computers ?? []) if (d.status === "active") devices![String(d.user_id)] = (devices![String(d.user_id)] ?? 0) + 1;
  return { ...teamDirectory(members, invites, canInvite), devices };
}

/** An email with a link: the workspace access the role needs, and the role itself as a label (lib/invite-roles.ts). */
export async function sendInvite(tenantId: string, email: string, role: InviteRole): Promise<{ developmentOnly: boolean; inviteUrl: string }> {
  const r = await fetch("/api/invites", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email, role: ACCESS_FOR[role], rebatehqRole: role }) }), x = await reply(r);
  if (!r.ok) throw new Error(x.error || msg("invite.invitationCouldNotBe2"));
  // Only while the server cannot store the label yet.
  if (!x.roleStored) rememberInviteRole(window.localStorage, tenantId, email, role);
  return { developmentOnly: !!x.developmentOnly, inviteUrl: x.inviteUrl ?? "" };
}

export async function cancelInvite(id: string): Promise<void> {
  const r = await fetch(`/api/invites/${id}`, { method: "DELETE" }), x = await reply(r); if (!r.ok) throw new Error(x.error || msg("people.cancelFailed"));
}

/**
 * The server shuts the person out first; then this computer makes new keys for everyone else. The second part can be refused where the first
 * is not (a read-only licence): the person is out all the same, so that is what is reported, and the People page says what is left to do.
 */
export async function removeFromWorkspace(client: Pick<VaultClient, "call">, userId: string): Promise<{ devicesRevoked: number; seatKept: boolean; list: RoleList }> {
  const r = await fetch(`/api/users/${userId}`, { method: "DELETE" }), x = await reply(r); if (!r.ok) throw new Error(x.error || msg("users.removeFailed"));
  const list = await client.call("memberLeft", { userId }).catch(() => client.call("roleList", {}));
  return { devicesRevoked: Number(x.data?.devicesRevoked ?? 0), seatKept: x.data?.seatKept === true, list };
}
