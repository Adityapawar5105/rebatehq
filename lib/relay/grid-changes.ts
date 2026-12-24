// Sharing programme PR 1.2 (22 Dec 2026): role changes and sharing choices apply with one confirm. An Owner's confirmed change
// is kept as a short list of single edits, not as a copy of the whole grid, and each try applies them to the newest signed grid.
// So a grid another Owner signed in between is neither undone nor in the way, and a confirmed downgrade is never lost with it.
// Pure functions: the worker (lib/vault/service.ts) stores the list and signs; checkGrid and verifyEpoch check the result again.
import { ALL_PACKS, COST_PACKS, VAULT_ROLES, costRole, publisherRole, type AnyPack, type RoleId } from "../sharing/catalog";
import { idleField, isIdleMinutes, readIdle, type IdleMinutes } from "../vault/idle";
import { roleConflict } from "../team";
import type { InviteRole } from "../invite-roles";
import { autoJoinOn, codeCheckField, copiesField, copiesOn } from "./grid-fields";
import type { Epoch, Grid, RelayRole } from "./protocol";

export type GridChange = { id: string; at: string } & (
  | { kind: "role"; userId: string; role: RoleId }
  | { kind: "named"; userId: string }
  | { kind: "ticks"; role: RoleId; packs: AnyPack[] }
  | { kind: "extras"; userId: string; packs: AnyPack[] }
  | { kind: "code"; required: boolean }
  | { kind: "idle"; minutes: IdleMinutes }
  | { kind: "copies"; allowed: boolean });
type Edit = GridChange extends infer C ? C extends GridChange ? Omit<C, "id" | "at"> : never : never;
/** What the server lists for one person: workspace access, and the role label from the invitation or the last role change. */
export type RosterPerson = { access: RelayRole; hint: InviteRole | null };
export type Roster = ReadonlyMap<string, RosterPerson>;

const target = (c: Edit) => c.kind + ":" + ("userId" in c && c.kind !== "named" ? c.userId : c.kind === "ticks" ? c.role : "");
const packsOf = (role: RoleId, packs: readonly AnyPack[]) => ALL_PACKS.filter(p => packs.includes(p) && (costRole(role) || !COST_PACKS.includes(p)));

/** Adds confirmed edits. A later edit of the same thing replaces the earlier one. */
export function addChanges(list: readonly GridChange[], edits: readonly Edit[], at = new Date().toISOString()): GridChange[] {
  let out = [...list];
  for (const e of edits) out = [...out.filter(c => target(c) !== target(e)), { ...e, id: crypto.randomUUID(), at } as GridChange];
  return out;
}

/** The grid with the edits applied. An edit about someone who is not in the grid changes nothing (it waits for them). */
export function applyChanges(grid: Grid, list: readonly GridChange[]): Grid {
  let people = grid.people, ticks = grid.ticks, namedOwner = grid.namedOwner, code = !autoJoinOn(grid), idle = readIdle(grid.idleMinutes), copies = copiesOn(grid);
  for (const c of list) {
    if (c.kind === "role") people = people.map(p => p.userId === c.userId ? { ...p, role: c.role } : p);
    else if (c.kind === "extras") people = people.map(p => p.userId === c.userId ? { ...p, extras: [...c.packs] } : p);
    else if (c.kind === "ticks") ticks = ticks.map(([r, packs]) => [r, r === c.role ? [...c.packs] : packs]) as Grid["ticks"];
    else if (c.kind === "named") { if (people.some(p => p.userId === c.userId)) namedOwner = c.userId; }
    else if (c.kind === "code") code = c.required;
    else if (c.kind === "copies") copies = c.allowed;
    else idle = c.minutes;
  }
  return tidy({ v: "1", namedOwner, people, ticks, ...codeCheckField(code), ...idleField(idle), ...copiesField(copies) });
}
/** The cost lock (decision D18) after a role changed: extras, ticks and the named Pricing Owner follow the role. */
function tidy(g: Grid): Grid {
  const people = g.people.map(p => ({ ...p, extras: packsOf(p.role, p.extras) }));
  const named = people.find(p => p.userId === g.namedOwner);
  return { ...g, people, namedOwner: named && costRole(named.role) ? named.userId : null,
    ticks: g.ticks.map(([r, packs]) => [r, publisherRole(r, false) ? [...ALL_PACKS] : packsOf(r, packs)]) as Grid["ticks"] };
}

/** The single edits that turn the grid the Owner looked at into the one they saved. */
export function diffGrid(before: Grid, after: Grid): Edit[] {
  const out: Edit[] = [], same = (a: readonly string[], b: readonly string[]) => [...a].sort().join() === [...b].sort().join();
  for (const p of after.people) {
    const was = before.people.find(x => x.userId === p.userId); if (!was) continue;
    if (was.role !== p.role) out.push({ kind: "role", userId: p.userId, role: p.role });
    if (!same(was.extras, p.extras)) out.push({ kind: "extras", userId: p.userId, packs: [...p.extras] });
  }
  for (const role of VAULT_ROLES) {
    const packs = (g: Grid) => g.ticks.find(([r]) => r === role)?.[1] ?? [];
    if (!same(packs(before), packs(after))) out.push({ kind: "ticks", role, packs: [...packs(after)] });
  }
  if (after.namedOwner && after.namedOwner !== before.namedOwner) out.push({ kind: "named", userId: after.namedOwner });
  if (autoJoinOn(before) !== autoJoinOn(after)) out.push({ kind: "code", required: !autoJoinOn(after) });
  const idle = readIdle(after.idleMinutes); if (idle !== readIdle(before.idleMinutes) && isIdleMinutes(idle)) out.push({ kind: "idle", minutes: idle });
  if (copiesOn(before) !== copiesOn(after)) out.push({ kind: "copies", allowed: copiesOn(after) });
  return out;
}

/**
 * PR 5.1b: what a person changed on the sharing table (`shown` as they saw it, `edited` as they left it), put onto the newest grid. Only the
 * table's own choices count: a role, the code check or the idle lock changed elsewhere since then is not undone by saving the table.
 * `whole`: the table shows a draft of an earlier version, which can hold roles and safety choices as well, and none of them may get lost.
 * (Cloud copies came later than the last version that wrote drafts, so a draft without that choice says nothing about it.)
 */
export const ontoNewest = (shown: Grid, edited: Grid, newest: Grid, whole = false): Grid =>
  applyChanges(newest, diffGrid(shown, edited).filter(e => whole ? e.kind !== "copies" : e.kind === "ticks" || e.kind === "extras").map((e, i) => ({ ...e, id: String(i), at: "" }) as GridChange));

/**
 * Which edits can be signed now. A role that publishes needs the server to list Owner or Manager access first (the grid
 * verifier refuses it otherwise), so it waits; an edit about a person with no device in the team yet waits silently.
 */
export function readyChanges(list: readonly GridChange[], roster: ReadonlyMap<string, Pick<RosterPerson, "access">>) {
  const ready: GridChange[] = [], access: GridChange[] = [], absent: GridChange[] = [];
  for (const c of list) {
    const person = "userId" in c ? roster.get(c.userId) : null;
    if (person === undefined) absent.push(c);
    else if (person && ((c.kind === "role" && roleConflict(c.role, false, person.access)) || (c.kind === "named" && roleConflict("sales_rep", true, person.access)))) access.push(c);
    else ready.push(c);
  }
  return { ready, access, absent };
}

/** The role a person last had in any signed grid this device holds, or null. */
export const earlierRole = (epochs: readonly { epoch: Epoch }[]) => (userId: string): RoleId | null => {
  for (const { epoch } of [...epochs].reverse()) { const p = epoch.v === "2" ? epoch.grid.people.find(x => x.userId === userId) : undefined; if (p) return p.role; }
  return null;
};

/**
 * The grid an Owner's device signs next: the last signed grid for the people on the roster, plus the confirmed edits.
 * - Someone new to the roster gets the role chosen on their invitation, if their access allows it. The label comes from the
 *   server, which must never be able to hand out cost: a role with cost is never taken from it, not even when an Owner publishes
 *   keys by hand, because that step shows the computer's code and not the role. The person joins as a Sales Rep and the Owner
 *   is asked to confirm the role, which is then an edit of the Owner's own (a `role` change).
 *   A person who was in an earlier grid with another role is not given the label's role back either: nothing here can tell
 *   which of the two is newer.
 * - Someone whose workspace access no longer allows their role (an Owner lowered it on the server) becomes a Sales Rep, or takes
 *   the role label if it fits, because a grid that keeps the old role is refused by every device and would block all renewals.
 * `defaulted` lists the people who became Sales Reps because no role could be used; the Owner is told, and asked.
 */
export function nextGrid(previous: Grid, users: readonly string[], roster: Roster, changes: readonly GridChange[], earlier: (userId: string) => RoleId | null): { grid: Grid; defaulted: string[] } {
  const defaulted = new Set<string>();
  const fallback = (userId: string, before: RoleId | null): RoleId => {
    const person = roster.get(userId), hint = person?.hint ?? null;
    if (hint && !costRole(hint) && !roleConflict(hint, false, person!.access) && (before === null || before === hint)) return hint;
    defaulted.add(userId); return "sales_rep";
  };
  const people = users.map(userId => previous.people.find(p => p.userId === userId) ?? { userId, role: fallback(userId, earlier(userId)), extras: [] as AnyPack[] });
  const edited = applyChanges({ ...previous, people }, changes);
  for (const c of changes) if (c.kind === "role") defaulted.delete(c.userId);
  const allowed = edited.people.map(p => roleConflict(p.role, false, roster.get(p.userId)?.access ?? "rep") ? { ...p, role: fallback(p.userId, null) } : p);
  const namedAccess = edited.namedOwner ? roster.get(edited.namedOwner)?.access ?? "rep" : null;
  return { grid: tidy({ ...edited, people: allowed, namedOwner: namedAccess && roleConflict("sales_rep", true, namedAccess) ? null : edited.namedOwner }), defaulted: [...defaulted] };
}
