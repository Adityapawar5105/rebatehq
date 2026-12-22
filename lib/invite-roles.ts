// Invitations with the RebateHQ roles (10 Dec 2026 team test: the invite form offered three workspace roles, while the
// product has seven RebateHQ roles). An invitation carries the workspace access level its role needs and, since PR 1.2 (22 Dec
// 2026), the role itself as a label the Owner's device uses when the person joins. The browser remembers the role only when
// the server answers that it could not store the label (its migration is not applied yet); that bridge goes once it is.
// Owner is not offered here: it is a promotion after joining (it needs Owner workspace access, set in Account › Users).
// The server's invitation API reads this file, so the role type comes from the catalogue, which imports nothing (no vault code).
import type { RoleId } from "./sharing/catalog";
import type { WorkspaceRole } from "./team";

export const INVITE_ROLES = ["pricing_owner", "pricing_manager", "sales_manager", "sales_rep", "accountant", "admin"] as const satisfies readonly RoleId[];
export type InviteRole = (typeof INVITE_ROLES)[number];

/** The workspace access each RebateHQ role needs. A publishing role needs Owner or Manager (lib/team.ts roleConflict). */
export const ACCESS_FOR: Readonly<Record<InviteRole, Exclude<WorkspaceRole, "owner">>> = {
  pricing_owner: "manager", pricing_manager: "analyst", sales_manager: "manager", sales_rep: "rep", accountant: "analyst", admin: "manager",
};

/** The workspace access a RebateHQ role goes with, Owner included (PR 1.2: one confirm changes both). */
export const accessFor = (role: RoleId): WorkspaceRole => role === "owner" ? "owner" : ACCESS_FOR[role];

export const isInviteRole = (value: unknown): value is InviteRole => typeof value === "string" && (INVITE_ROLES as readonly string[]).includes(value);

type Store = Pick<Storage, "getItem" | "setItem">;
const key = (tenantId: string) => `rebatehq.inviteRoles.${tenantId}`;

/** The remembered suggestions for one workspace, by lower-case email. Anything unreadable or unknown is ignored. */
export function readInviteRoles(store: Store, tenantId: string): Record<string, InviteRole> {
  try {
    const raw = JSON.parse(store.getItem(key(tenantId)) ?? "{}") as Record<string, unknown>, out: Record<string, InviteRole> = {};
    for (const [email, role] of Object.entries(raw)) if (isInviteRole(role)) out[email.toLowerCase()] = role;
    return out;
  } catch { return {}; }
}

export function rememberInviteRole(store: Store, tenantId: string, email: string, role: InviteRole) {
  try { store.setItem(key(tenantId), JSON.stringify({ ...readInviteRoles(store, tenantId), [email.trim().toLowerCase()]: role })); } catch { /* a suggestion only */ }
}

/** Signing out forgets every remembered suggestion on this browser, since they hold colleagues' email addresses. */
export function forgetInviteRoles(store: Pick<Storage, "length" | "key" | "removeItem">) {
  try {
    const keys: string[] = [];
    for (let i = 0; i < store.length; i++) { const k = store.key(i); if (k?.startsWith("rebatehq.inviteRoles.")) keys.push(k); }
    for (const k of keys) store.removeItem(k);
  } catch { /* storage blocked: nothing was kept */ }
}
