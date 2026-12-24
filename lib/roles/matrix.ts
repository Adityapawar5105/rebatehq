// Sharing programme PR 1.3 (22 Dec 2026): what each role receives, opens and may do, in one place. Nothing here decides
// anything: every cell is worked out from the rules the app enforces (the default ticks and the cost lock in
// lib/sharing/catalog.ts, and the capabilities and command rules in lib/roles/access.ts). tests/role-matrix.test.ts holds the
// expected table written out by hand, so a change to a rule cannot pass unnoticed, and a page about roles can be drawn from here.
import { ALL_PACKS, COST_PACKS, RECOMMENDED, VAULT_ROLES, costRole, publisherRole, type AnyPack, type RoleId } from "../sharing/catalog";
import { PACK_IDS } from "../sharing/packs";
import { WHOLE_IDS } from "../sharing/results";
import type { Action } from "../vault/protocol";
import { ACTION_CAP, capsFor, sectionsFor } from "./access";

/** The packs this release can send. The others are part of the design and are listed as not shared yet. */
export const BUILT_PACKS: readonly AnyPack[] = [...PACK_IDS, ...WHOLE_IDS];
export const packLocked = (role: RoleId, pack: AnyPack) => !costRole(role) && COST_PACKS.includes(pack);
/**
 * yes: received by default. off: not by default, the Owner can turn it on. locked: never, whatever the Owner ticks (the cost
 * lock). later: would be received by default, but this release does not send it yet.
 */
export type PackCell = "yes" | "off" | "locked" | "later";
export const packCell = (role: RoleId, pack: AnyPack): PackCell =>
  packLocked(role, pack) ? "locked" : !(publisherRole(role, false) || RECOMMENDED[role].includes(pack)) ? "off" : BUILT_PACKS.includes(pack) ? "yes" : "later";

/** The things people ask about a role, each named by the command that does it, so the answer is the worker's own. */
export const ROLE_ACTIONS = {
  seeCost: "marginWaterfall", checkPrice: "priceCheck", changePrices: "ruleSave", approvePrices: "ruleApprove", approveQuotes: "quoteDecide",
  importFiles: "studioCommit", exportFinance: "rebateFinancePackage", manageClaims: "supplierClaimSave", changeRoles: "roleSet", openAudit: "verify", backUp: "backupExport", sendToTeam: "sharePublish",
} as const satisfies Record<string, Action>;
export type RoleAction = keyof typeof ROLE_ACTIONS;
export const mayDo = (role: RoleId, action: RoleAction) => { const cap = ACTION_CAP[ROLE_ACTIONS[action]]; return cap === null || capsFor(role, false).includes(cap); };

export type RoleRow = { role: RoleId; packs: Record<AnyPack, PackCell>; sections: string[]; actions: Record<RoleAction, boolean> };
/** A role on its own: the person named Pricing Owner also approves price changes (capsFor with `namedOwner`). */
export const ROLE_MATRIX: readonly RoleRow[] = VAULT_ROLES.map(role => ({
  role, packs: Object.fromEntries(ALL_PACKS.map(p => [p, packCell(role, p)])) as RoleRow["packs"], sections: sectionsFor(capsFor(role, false)),
  actions: Object.fromEntries((Object.keys(ROLE_ACTIONS) as RoleAction[]).map(a => [a, mayDo(role, a)])) as RoleRow["actions"],
}));
