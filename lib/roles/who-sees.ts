// Sharing programme PR 5.2 (24 Dec 2026): "Who sees what" in plain words, for the Team and sharing page and its PDF. Nothing here decides
// anything: every cell is worked out from the rules the app enforces (lib/roles/matrix.ts, the cost lock in lib/sharing/catalog.ts and the
// command rights in lib/roles/access.ts) and from the ticks that are in force in this workspace.
import { RECOMMENDED, VAULT_ROLES, costRole, packsFor, publisherRole, type AnyPack, type RoleId } from "../sharing/catalog";
import type { Grid } from "../relay/protocol";
import { ACTION_CAP, capsFor } from "./access";
import { BUILT_PACKS, packLocked } from "./matrix";

/**
 * yes: sees it and can change it (or make it). read: receives it and cannot change it; `without` names what of the row is left out.
 * off: does not receive it, an Owner can turn it on. never: not with this role, whatever an Owner sets. later: this release does not send it yet.
 */
export type SeesCell = { state: "yes" | "read" | "off" | "never" | "later"; without: AnyPack[] };
/** The rows people ask about. Shared data is named by its data sets, the rest by the command that makes it. */
export const SEES_ROWS = [
  { id: "prices", packs: ["items", "book", "contracts", "guards"] }, { id: "customers", packs: ["customers"] }, { id: "cost", packs: ["cost", "cost_floors"] },
  { id: "supplier", packs: ["supplier"] }, { id: "results", packs: ["results"] }, { id: "documents", packs: ["documents"] }, { id: "quotes", action: "quoteCreate" }, { id: "reports", action: "reportExport" },
] as const satisfies readonly ({ id: string; packs: readonly AnyPack[] } | { id: string; action: keyof typeof ACTION_CAP })[];
export type SeesRow = typeof SEES_ROWS[number]["id"];
type Ticks = Partial<Record<RoleId, readonly AnyPack[]>>;

function cell(role: RoleId, row: typeof SEES_ROWS[number], ticks: Ticks): SeesCell {
  const only = (state: SeesCell["state"]): SeesCell => ({ state, without: [] });
  if ("action" in row) { const cap = ACTION_CAP[row.action]; return only(cap === null || capsFor(role, false).includes(cap) ? "yes" : "never"); }
  const packs = (row.packs as readonly AnyPack[]).filter(p => !packLocked(role, p)); if (!packs.length) return only("never");
  // What is not built reaches nobody, whatever is ticked for it.
  const built = packs.filter(p => BUILT_PACKS.includes(p)); if (!built.length) return only("later");
  // Only an Owner and a Pricing Owner change shared data: everyone else's computer refuses it, also where their role may edit a vault of their own.
  if (publisherRole(role, false)) return only("yes");
  const gets = packsFor(role, false, ticks), without = (row.packs as readonly AnyPack[]).filter(p => BUILT_PACKS.includes(p) && !gets.includes(p));
  return built.some(p => gets.includes(p)) ? { state: "read", without } : only("off");
}

export type WhoSees = {
  /** The workspace's own settings, as signed; false: the standard settings, because this computer holds no signed list (the team may share all the same). */ own: boolean;
  rows: { id: SeesRow; packs: readonly AnyPack[]; cells: Record<RoleId, SeesCell> }[];
  /** People for whom the table does not tell all: data of their own on top of the role, or the named Pricing Owner. */
  people: { userId: string; role: RoleId; named: boolean; more: AnyPack[] }[];
};
/** The labels a page sends for the people of the PDF. They are only words beside a person the signed list names: anything else is left out. */
export function labelsFor(signed: Grid | null, stored: ReadonlyMap<string, string>, sent: unknown): Map<string, string> {
  const given = sent && typeof sent === "object" && !Array.isArray(sent) ? sent as Record<string, unknown> : {};
  return new Map((signed?.people ?? []).map(({ userId }) => {
    const v = Object.hasOwn(given, userId) ? given[userId] : null, clean = typeof v === "string" ? v.replace(/[\u0000-\u001f\u007f]+/g, " ").trim() : "";
    return [userId, clean && clean.length <= 400 ? clean : stored.get(userId) ?? userId];
  }));
}
/** `signed`: the list in force, never one with changes that are still on their way. */
export function whoSees(signed: Grid | null): WhoSees {
  const ticks: Ticks = signed ? Object.fromEntries(signed.ticks) : RECOMMENDED;
  return {
    own: !!signed,
    rows: SEES_ROWS.map(row => ({ id: row.id, packs: "packs" in row ? row.packs : [], cells: Object.fromEntries(VAULT_ROLES.map(r => [r, cell(r, row, ticks)])) as Record<RoleId, SeesCell> })),
    people: (signed?.people ?? []).flatMap(p => {
      if (publisherRole(p.role, false)) return [];
      const named = signed!.namedOwner === p.userId && costRole(p.role), role = packsFor(p.role, false, ticks), more = packsFor(p.role, false, ticks, p.extras).filter(x => BUILT_PACKS.includes(x) && !role.includes(x));
      return named || more.length ? [{ userId: p.userId, role: p.role, named, more: named ? [] : more }] : [];
    }),
  };
}
