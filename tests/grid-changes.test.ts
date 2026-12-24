// Sharing programme PR 1.2 (22 Dec 2026): the pure rules behind a one-confirm role change (lib/relay/grid-changes.ts).
import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { addChanges, applyChanges, diffGrid, earlierRole, nextGrid, ontoNewest, readyChanges, type Roster } from "../lib/relay/grid-changes";
import { checkGrid, gridBody, personPacks } from "../lib/relay/crypto";
import { GridSchema, type Grid } from "../lib/relay/protocol";
import { ACCESS_FOR, INVITE_ROLES, type InviteRole } from "../lib/invite-roles";
import { ALL_PACKS, COST_PACKS, RECOMMENDED, VAULT_ROLES, costRole, type RoleId } from "../lib/sharing/catalog";

const [owner, ana, ben, cat] = Array.from({ length: 4 }, () => randomUUID()).sort();
const ticks = () => VAULT_ROLES.map(r => [r, [...RECOMMENDED[r]]]) as Grid["ticks"];
const grid = (people: [string, RoleId][], extra: Partial<Grid> = {}): Grid => ({ v: "1", namedOwner: null, people: people.map(([userId, role]) => ({ userId, role, extras: [] })), ticks: ticks(), autoJoin: true, ...extra });
const roster = (people: [string, "owner" | "manager" | "analyst" | "rep", (InviteRole | null)?][]): Roster => new Map(people.map(([u, access, hint = null]) => [u, { access, hint }]));
const role = (g: Grid, u: string) => g.people.find(p => p.userId === u)?.role;
const sound = (g: Grid) => { assert.ok(GridSchema.safeParse(g).success, "a valid grid"); checkGrid(g, g.people); };
const never = () => null;

test("a change another Owner made in between is kept, and so is this one", () => {
  const before = grid([[owner, "owner"], [ana, "accountant"], [ben, "sales_rep"]]), list = addChanges([], [{ kind: "role", userId: ana, role: "sales_rep" }]);
  // Meanwhile another Owner made Ben a Sales Manager. The waiting downgrade of Ana still goes out, and Ben keeps his new role.
  const newest = applyChanges(before, addChanges([], [{ kind: "role", userId: ben, role: "sales_manager" }])), out = applyChanges(newest, list);
  assert.deepEqual([role(out, ana), role(out, ben)], ["sales_rep", "sales_manager"]); sound(out);
  assert.equal(personPacks(out, ana).some(p => COST_PACKS.includes(p)), false);
});

test("a later change of the same thing replaces the earlier one; different things stay side by side", () => {
  let list = addChanges([], [{ kind: "role", userId: ana, role: "accountant" }]);
  list = addChanges(list, [{ kind: "role", userId: ana, role: "sales_rep" }, { kind: "role", userId: ben, role: "admin" }, { kind: "idle", minutes: 5 }, { kind: "idle", minutes: 10 }]);
  assert.deepEqual(list.map(c => c.kind === "role" ? c.role : c.kind === "idle" ? c.minutes : ""), ["sales_rep", "admin", 10]);
  assert.equal(new Set(list.map(c => c.id)).size, 3);
});

test("the cost lock follows every change: a lowered role loses its cost extras and the Pricing Owner name", () => {
  const g = grid([[owner, "owner"], [ana, "accountant"]], { namedOwner: ana });
  g.people[1].extras = ["cost_floors", "documents"]; sound(g);
  const out = applyChanges(g, addChanges([], [{ kind: "role", userId: ana, role: "sales_rep" }, { kind: "ticks", role: "admin", packs: ["items", "cost"] }]));
  assert.deepEqual(out.people[1], { userId: ana, role: "sales_rep", extras: ["documents"] }); assert.equal(out.namedOwner, null);
  assert.deepEqual(out.ticks.find(([r]) => r === "admin")![1], ["items"]); sound(out);
});

test("what the Owner saved becomes single edits, and applying them gives what they saved", () => {
  const before = grid([[owner, "owner"], [ana, "sales_rep"], [ben, "accountant"]]);
  const after: Grid = { ...before, people: before.people.map(p => p.userId === ben ? { ...p, role: "pricing_manager", extras: [] } : p.userId === ana ? { ...p, extras: ["competitors" as never].slice(1) } : p),
    ticks: before.ticks.map(([r, p]) => [r, r === "sales_rep" ? p.filter(x => x !== "contracts") : p]) as Grid["ticks"], idleMinutes: 10 };
  delete after.autoJoin; after.requireCode = true;
  const edits = diffGrid(before, after); assert.deepEqual(edits.map(e => e.kind).sort(), ["code", "idle", "role", "ticks"]);
  assert.deepEqual(gridBody(applyChanges(before, addChanges([], edits))), gridBody(after)); assert.deepEqual(diffGrid(before, before), []);
});

test("a publishing role waits for the workspace access; a person with no device waits silently; the rest goes out", () => {
  const list = addChanges([], [{ kind: "role", userId: ana, role: "pricing_owner" }, { kind: "role", userId: ben, role: "sales_rep" }, { kind: "role", userId: cat, role: "admin" }, { kind: "ticks", role: "admin", packs: ["items"] }]);
  const low = readyChanges(list, roster([[owner, "owner"], [ana, "rep"], [ben, "analyst"]]));
  assert.deepEqual([low.ready.length, low.access.map(c => "userId" in c && c.userId), low.absent.map(c => "userId" in c && c.userId)], [2, [ana], [cat]]);
  assert.equal(readyChanges(list, roster([[owner, "owner"], [ana, "manager"], [ben, "analyst"]])).ready.length, 3);
});

test("a new person gets the role on their invitation only if it has no cost; a role with cost waits for the Owner's own change", () => {
  const previous = grid([[owner, "owner"]]);
  for (const hint of INVITE_ROLES) {
    const people = roster([[owner, "owner"], [ana, ACCESS_FOR[hint], hint]]);
    const seen = nextGrid(previous, [owner, ana], people, addChanges([], [{ kind: "role", userId: ana, role: hint }]), never); assert.equal(role(seen.grid, ana), hint, `${hint} confirmed by the Owner`); assert.deepEqual(seen.defaulted, []); sound(seen.grid);
    const alone = nextGrid(previous, [owner, ana], people, [], never);
    assert.equal(role(alone.grid, ana), costRole(hint) ? "sales_rep" : hint, `${hint} from the label alone`); assert.deepEqual(alone.defaulted, costRole(hint) ? [ana] : []); sound(alone.grid);
    assert.equal(costRole(role(alone.grid, ana)!), false, "a label from the server never gives cost by itself");
  }
  const none = nextGrid(previous, [owner, ana], roster([[owner, "owner"], [ana, "rep"]]), [], never);
  assert.equal(role(none.grid, ana), "sales_rep"); assert.deepEqual(none.defaulted, [ana], "the Owner is told no role was chosen");
  const lie = nextGrid(previous, [owner, ana], roster([[owner, "owner"], [ana, "rep", "pricing_owner"]]), [], never);
  assert.equal(role(lie.grid, ana), "sales_rep", "a publishing role needs the access as well");
});

test("a role label left from earlier never brings cost back to someone who was lowered, lost their device and came back", () => {
  // Ana was an Accountant; an Owner made her a Sales Rep, but the label on the server was not changed (the page closed first).
  const epochs = [grid([[owner, "owner"], [ana, "accountant"]]), grid([[owner, "owner"], [ana, "sales_rep"]]), grid([[owner, "owner"]])].map(g => ({ epoch: { v: "2", grid: g } })) as never[];
  assert.equal(earlierRole(epochs)(ana), "sales_rep"); assert.equal(earlierRole(epochs)(ben), null);
  const back = nextGrid(grid([[owner, "owner"]]), [owner, ana], roster([[owner, "owner"], [ana, "analyst", "accountant"]]), [], earlierRole(epochs));
  assert.equal(role(back.grid, ana), "sales_rep"); assert.deepEqual(back.defaulted, [ana]);
  const admin = nextGrid(grid([[owner, "owner"]]), [owner, ana], roster([[owner, "owner"], [ana, "manager", "admin"]]), [], earlierRole(epochs));
  assert.equal(role(admin.grid, ana), "sales_rep", "nor any other role than the one last signed"); assert.deepEqual(admin.defaulted, [ana]);
});

test("workspace access lowered on the server does not block key renewals: the person becomes a Sales Rep", () => {
  const previous = grid([[owner, "owner"], [ana, "pricing_owner"], [ben, "accountant"], [cat, "owner"]].sort() as [string, RoleId][], { namedOwner: ben });
  const out = nextGrid(previous, [owner, ana, ben, cat], roster([[owner, "owner"], [ana, "rep"], [ben, "analyst"], [cat, "manager"]]), [], earlierRole([]));
  assert.deepEqual([role(out.grid, ana), role(out.grid, ben), role(out.grid, cat), out.grid.namedOwner], ["sales_rep", "accountant", "sales_rep", null]);
  assert.deepEqual([...out.defaulted].sort(), [ana, cat].sort()); sound(out.grid);
});

test("people who left are dropped, the Owner's choices carry forward, and a confirmed role wins over the label", () => {
  const { autoJoin: _a, ...bare } = grid([[owner, "owner"], [ana, "sales_rep"]], { namedOwner: ana, idleMinutes: 10 }); void _a;
  const next = nextGrid(bare, [owner, ben], roster([[owner, "owner"], [ben, "analyst", "admin"]]), addChanges([], [{ kind: "role", userId: ben, role: "accountant" }]), never);
  assert.deepEqual(next.grid.people.map(p => [p.userId, p.role]), [[owner, "owner"], [ben, "accountant"]]); assert.deepEqual(next.defaulted, []);
  assert.deepEqual([next.grid.namedOwner, next.grid.requireCode, next.grid.autoJoin, next.grid.idleMinutes], [null, true, undefined, 10], "a grid with no explicit choice is signed with the code check");
});

test("PR 4.6: the Owner's yes to cloud copies is signed, survives every other change and every key renewal, and goes only when an Owner takes it back", () => {
  const before = grid([[owner, "owner"], [ana, "accountant"]]), yes = applyChanges(before, addChanges([], [{ kind: "copies", allowed: true }])); sound(yes);
  assert.equal(yes.vaultCopies, true); assert.notDeepEqual(gridBody(yes), gridBody(before), "the signature covers it"); assert.ok(!("vaultCopies" in before), "a list without it is as before");
  const later = applyChanges(yes, addChanges([], [{ kind: "role", userId: ana, role: "sales_rep" }, { kind: "idle", minutes: 5 }, { kind: "code", required: true }])); assert.equal(later.vaultCopies, true);
  const renewed = nextGrid(later, [owner, ana, ben], roster([[owner, "owner"], [ana, "rep"], [ben, "rep"]]), [], never).grid; assert.equal(renewed.vaultCopies, true, "someone new came in"); sound(renewed);
  assert.deepEqual(diffGrid(before, yes).map(c => c.kind), ["copies"]); assert.deepEqual(diffGrid(yes, before), [{ kind: "copies", allowed: false }]);
  const back = applyChanges(renewed, addChanges([], [{ kind: "copies", allowed: true }, { kind: "copies", allowed: false }])); assert.ok(!("vaultCopies" in back)); assert.equal(GridSchema.safeParse({ ...before, vaultCopies: false }).success, false, "never written as a no");
});

test("PR 5.1b: saving the sharing table changes only its own choices, on the newest grid", () => {
  const shown: Grid = { v: "1", namedOwner: "boss", people: [{ userId: "boss", role: "owner", extras: [] }, { userId: "raj", role: "sales_rep", extras: [] }, { userId: "mia", role: "sales_manager", extras: [] }],
    ticks: VAULT_ROLES.map(r => [r, [...RECOMMENDED[r]]]) as Grid["ticks"], requireCode: true };
  const tick = (g: Grid, role: string, packs: string[]) => ({ ...g, ticks: g.ticks.map(([r, p]) => [r, r === role ? packs : p]) }) as Grid, of = (g: Grid, role: string) => [...g.ticks.find(([r]) => r === role)![1]].sort();
  // Since the table was read: Raj became a Sales Manager, the code check went off and the idle lock changed, all elsewhere on the page.
  const { requireCode: _off, ...rest } = shown; void _off;
  const newest: Grid = { ...rest, autoJoin: true, idleMinutes: 10, people: shown.people.map(p => p.userId === "raj" ? { ...p, role: "sales_manager" } : p) };
  const edited = { ...tick(shown, "sales_rep", ["items", "book"]), people: shown.people.map(p => p.userId === "mia" ? { ...p, extras: ["guards"] } : p) } as Grid;
  const saved = ontoNewest(shown, edited, newest);
  assert.equal(saved.people.find(p => p.userId === "raj")!.role, "sales_manager", "the role is not taken back"); assert.equal(saved.autoJoin, true); assert.equal(saved.requireCode, undefined); assert.equal(saved.idleMinutes, 10);
  assert.deepEqual(of(saved, "sales_rep"), ["book", "items"]); assert.deepEqual(saved.people.find(p => p.userId === "mia")!.extras, ["guards"]);
  // A draft of an earlier version holds a role change: nothing of it is dropped, and what was changed elsewhere still stands.
  const old = { ...edited, people: edited.people.map(p => p.userId === "mia" ? { ...p, role: "accountant", extras: [] } : p) } as Grid, whole = ontoNewest(shown, old, newest, true);
  assert.deepEqual(["mia", "raj"].map(u => whole.people.find(p => p.userId === u)!.role), ["accountant", "sales_manager"]); assert.deepEqual(of(whole, "sales_rep"), ["book", "items"]); assert.equal(whole.autoJoin, true);
  // A downgrade that is still on its way is not in the list the draft was made from. Laying the draft over it leaves it standing.
  const signed = { ...shown, people: shown.people.map(p => p.userId === "raj" ? { ...p, role: "accountant" } : p) } as Grid, waiting = applyChanges(signed, addChanges([], [{ kind: "role", userId: "raj", role: "sales_rep" }]));
  const draft = tick(signed, "accountant", ["items"]), laid = ontoNewest(signed, draft, waiting, true); assert.equal(laid.people.find(p => p.userId === "raj")!.role, "sales_rep"); assert.deepEqual(of(laid, "accountant"), ["items"]);
  assert.equal(ontoNewest(waiting, laid, waiting, true).people.find(p => p.userId === "raj")!.role, "sales_rep", "nor does saving it");
  // Another Owner changed another role's ticks in between: both choices stand. Nothing edited: nothing changes.
  const other = tick(newest, "accountant", ["items"]); assert.deepEqual(of(ontoNewest(shown, edited, other), "accountant"), ["items"]);
  assert.deepEqual(ontoNewest(shown, shown, newest), applyChanges(newest, [])); assert.ok(!of(ontoNewest(shown, tick(shown, "sales_rep", [...ALL_PACKS]), newest), "sales_rep").includes("cost"), "the cost lock holds");
});
