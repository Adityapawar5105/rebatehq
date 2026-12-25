// Team sharing (SHARING_DESIGN.md section 3; blueprint section 22, item 38): every data pack, whether it carries cost,
// and the default sharing grid. One list for the vault worker, the relay protocol and the server, so the cost lock
// (decision D18) is decided in one place. It imports nothing, so the server route never reaches vault code; the role list
// and the roles with cost are copies that tests/relay-sharing.test.ts proves equal to ROLE_IDS and capsFor.

/** All packs in the design. S1 builds the first seven; the rest arrive with later releases. Order is canonical. */
export const ALL_PACKS = ["items", "customers", "book", "contracts", "guards", "cost", "cost_floors", "supplier", "rules", "competitors", "documents", "results"] as const;
export type AnyPack = typeof ALL_PACKS[number];
/** Data sets that travel as one whole copy (6.1): the same keys, signed versions, pieces and checksum as the others, and never a small change. */
export const WHOLE_IDS = ["results", "supplier"] as const satisfies readonly AnyPack[];
export type WholeId = typeof WHOLE_IDS[number];
/** 6.3: the documents of the team are sent whole too, but several people add to them, so they have rules of their own (lib/vault/team-documents.ts). */
export const DOCS = "documents" as const satisfies AnyPack;
export type SnapshotId = WholeId | typeof DOCS;
export const isSnapshot = (pack: string): pack is SnapshotId => pack === DOCS || isWhole(pack);
export const isWhole = (pack: string): pack is WholeId => (WHOLE_IDS as readonly string[]).includes(pack);
/** Packs that contain cost or something cost can be worked out from. */
export const COST_PACKS: readonly AnyPack[] = ["cost", "cost_floors", "supplier", "rules", "competitors", "results"];
export const isPack = (v: unknown): v is AnyPack => typeof v === "string" && (ALL_PACKS as readonly string[]).includes(v);
export const VAULT_ROLES = ["owner", "pricing_owner", "pricing_manager", "sales_manager", "sales_rep", "accountant", "admin"] as const;
export type RoleId = typeof VAULT_ROLES[number];
/** Roles with the cost capability. A role can hold a cost pack only with it (Sales Rep and Admin / IT never). */
export const COST_ROLES: readonly RoleId[] = ["owner", "pricing_owner", "pricing_manager", "sales_manager", "accountant"];
export const costRole = (role: RoleId) => COST_ROLES.includes(role);
/** Publishers: the Owner, the Pricing Owner and the named Pricing Owner. They receive every pack and may sign keys. */
// Stress test S9 (17 Dec 2026): naming a Sales Rep or Admin/IT Pricing Owner makes them no publisher and gives them no cost pack (decision 16).
export const publisherRole = (role: RoleId, named: boolean) => (named && costRole(role)) || role === "owner" || role === "pricing_owner";
/** The "Recommended" starting ticks (SHARING_DESIGN.md section 3.2). Locked cells are never listed. */
export const RECOMMENDED: Record<RoleId, readonly AnyPack[]> = {
  owner: ALL_PACKS,
  pricing_owner: ALL_PACKS,
  pricing_manager: ALL_PACKS,
  sales_manager: ["items", "customers", "book", "contracts", "guards", "cost", "cost_floors", "documents", "results"],
  sales_rep: ["items", "customers", "book", "contracts", "guards", "documents"],
  accountant: ["items", "customers", "book", "contracts", "cost", "supplier", "results"],
  admin: ["items", "book"],
};
/** Packs one person receives: their role's ticks plus their own extras, never a cost pack without cost; publishers get all. */
export function packsFor(role: RoleId, named: boolean, ticks: Partial<Record<RoleId, readonly AnyPack[]>>, extras: readonly AnyPack[] = []): AnyPack[] {
  if (publisherRole(role, named)) return [...ALL_PACKS];
  const wanted = new Set<AnyPack>([...(ticks[role] ?? []), ...extras]);
  return ALL_PACKS.filter(p => wanted.has(p) && (costRole(role) || !COST_PACKS.includes(p)));
}
