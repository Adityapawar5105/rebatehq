// Sharing programme PR 3.5: the last edit wins, whoever's arrives first. The merge is pure, so every order of arrival can be tried.
import test from "node:test";
import assert from "node:assert/strict";
import { changes, close, credible, open, withEdits, type Copy, type Edit } from "../lib/sharing/merge";
import { entries, line, restored, told, type Line, nameOf } from "../lib/sharing/history";
import { applyDelta, checkDelta, diffPack, rowKey, toData, toRows, type Row } from "../lib/sharing/delta";
import { scanPack, type PackId } from "../lib/sharing/packs";

const uid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const guard = (start: number, target: number, floor: number): Row => ["T01", "Valves", String(start), String(target), String(floor)];
const price = (id: string, product: string, cents: number, to: string | null = null): Row => [id, product, "Valves", "T01", "0.0000", String(cents), "2025-01-01", to];
const copyOf = (pack: PackId, ...rows: Row[]): Copy => open(pack, toRows(pack, [{ part: 0, columns: [], rows }]));
let n = 0; const NOW = 10_000;
const edit = (pack: PackId, at: number, before: Row | null, after: Row | null, o: Partial<Edit> = {}): Edit => ({ pack, id: uid(++n), part: 0, key: rowKey(pack, 0, (after ?? before)!), at, seen: 0, user: uid(900 + n), name: "P" + n, kind: !before ? "add" : !after ? "delete" : "edit", before: before ? [before] : [], after: after ? [after] : [], bulk: false, ...o });
const orders = <T>(a: T[]): T[][] => a.length < 2 ? [a] : a.flatMap((x, i) => orders([...a.slice(0, i), ...a.slice(i + 1)]).map(r => [x, ...r]));
/** Each edit is sent on its own, in the given order, and stored and read again in between, as on real computers. */
const send = (pack: PackId, base: Copy, edits: Edit[]) => edits.reduce((c, e) => open(pack, close(pack, withEdits(pack, c, [e]), NOW)), base);
const state = (pack: PackId, c: Copy) => JSON.stringify(close(pack, c, NOW).map(m => [...m].sort(([a], [b]) => a < b ? -1 : 1)));
const shown = (c: Copy) => [...c.groups[0].values()].flatMap(g => g.rows);
const same = (pack: PackId, base: Copy, edits: Edit[]) => { const all = orders(edits).map(o => send(pack, base, o)); assert.equal(new Set(all.map(c => state(pack, c))).size, 1, "every order gives the same copy"); assert.equal(state(pack, send(pack, base, edits)), state(pack, withEdits(pack, base, edits)), "together or one by one"); return shown(all[0]); };

test("the later edit of one price stands, whichever arrives first; equal times are settled by the edit's ID", () => {
  const was = price("m1", "P1", 10500), base = copyOf("book", was);
  assert.equal(same("book", base, [edit("book", 1000, was, price("m1", "P1", 9900)), edit("book", 2000, was, price("m1", "P1", 9700))])[0][5], "9700");
  assert.equal(same("book", base, [edit("book", 1000, was, price("m1", "P1", 9900)), edit("book", 1000, was, price("m1", "P1", 9700))])[0][5], "9700");
  assert.equal(same("book", base, [edit("book", 500, was, price("m1", "P1", 9900), { seen: 3000 }), edit("book", 2000, was, price("m1", "P1", 9700))])[0][5], "9900", "an edit is later than the value its author was looking at, whatever their clock says");
});
test("two fields of one guardrail both change; a floor above the target gives way to the later edit's whole row", () => {
  const was = guard(12000, 11000, 10000), base = copyOf("guards", was);
  assert.deepEqual(same("guards", base, [edit("guards", 1000, was, guard(12000, 11500, 10000)), edit("guards", 2000, was, guard(12000, 11000, 10400))]), [guard(12000, 11500, 10400)]);
  assert.deepEqual(same("guards", base, [edit("guards", 1000, was, guard(12000, 10200, 10000)), edit("guards", 2000, was, guard(12000, 11000, 10800))]), [guard(12000, 11000, 10800)]);
  // Three people, two fields, all six orders: the pair that breaks the rule is mended by a third edit.
  assert.deepEqual(same("guards", base, [edit("guards", 1000, was, guard(12000, 11000, 10900)), edit("guards", 2000, was, guard(12000, 10600, 10000)), edit("guards", 3000, was, guard(12000, 11800, 10000))]), [guard(12000, 11800, 10900)]);
});
test("deleting counts as an edit: a later change keeps the row, an earlier one does not", () => {
  const was = price("m1", "P1", 10500), base = copyOf("book", was);
  assert.deepEqual(same("book", base, [edit("book", 1000, was, price("m1", "P1", 9900)), edit("book", 2000, was, null)]), []);
  assert.equal(same("book", base, [edit("book", 3000, was, price("m1", "P1", 9900)), edit("book", 2000, was, null), edit("book", 1000, was, price("m1", "P1", 10500, "2027-01-01"))])[0][7], null);
});
test("any edits, in any order, give every computer the same copy", () => {
  let seed = 7; const rnd = (k: number) => (seed = (seed * 1103515245 + 12345) % 2147483648) % k;
  for (let round = 0; round < 250; round++) {
    const pack = round % 2 ? "guards" as const : "book" as const, was = pack === "guards" ? guard(12000, 11000, 10000) : price("m1", "P1", 10500), base = round % 5 ? copyOf(pack, was) : copyOf(pack), edits: Edit[] = [];
    for (let i = 0; i < 4; i++) {
      const at = 1000 + rnd(6) * 1000, kind = rnd(6), target = 9000 + rnd(4) * 1000, next = pack === "guards" ? [guard(13000, target, target - rnd(3) * 500), guard(12000, 11000, 9000 + rnd(3) * 1000), guard(11000 + rnd(3) * 1000, 11000, 10000)][rnd(3)] : [price("m1", "P1", 9000 + rnd(9)), price("m1", "P1", 10500, "2027-0" + (1 + rnd(3)) + "-01")][rnd(2)];
      edits.push(edit(pack, at, round % 5 ? was : null, kind === 0 && round % 5 ? null : next));
    }
    same(pack, base, edits);
  }
});
test("what is sent and stored passes the same checks as any pack, as a full copy and as a small one", async () => {
  const was = guard(12000, 11000, 10000), base = copyOf("guards", was), old = toRows("guards", [{ part: 0, columns: [], rows: [was] }]);
  const next = close("guards", withEdits("guards", base, [edit("guards", 1000, was, guard(12000, 10200, 10000)), edit("guards", 2000, was, guard(12000, 11000, 10800)), edit("guards", 3000, was, null)]));
  scanPack("guards", toData("guards", next)); assert.equal(next.length, 3);
  const { size, total, ...d } = await diffPack("guards", old, next, "4"); assert.ok(size && total); checkDelta("guards", d);
  assert.deepEqual(await applyDelta("guards", old, d), next, "from a copy sent by the version before");
});
test("the history can hold only values of the pack's own columns: a planted cost is refused", () => {
  const was = guard(12000, 11000, 10000), data = () => toData("guards", close("guards", withEdits("guards", copyOf("guards", was), [edit("guards", 1000, was, guard(12000, 11000, 9000))])));
  scanPack("guards", data()); const refuse = (change: (d: ReturnType<typeof data>) => void) => { const d = data(); change(d); assert.throws(() => scanPack("guards", d), /damaged|could not/i); };
  refuse(d => { d[2].rows[0][9] = JSON.stringify([[...guard(1, 1, 1), "4321"]]); }); refuse(d => { d[2].rows[0][8] = JSON.stringify([["T01", "Valves", "cost 43.21", "1", "1"]]); });
  refuse(d => { d[2].rows[0][8] = JSON.stringify({ cost: "4321" }); }); refuse(d => { d[1].rows[0][5] = JSON.stringify({ cost: "4321" }); }); refuse(d => { d[1].rows[0][5] = JSON.stringify({ r: { cost: "4321" } }); }); refuse(d => { d[2].rows[0][1] = "7"; });
});
test("a large change is one line with a count, rows that met another edit get their own, and the history has a limit", () => {
  const rows = Array.from({ length: 300 }, (_, i) => price("m" + i, "P" + i, 10000)), base = copyOf("book", ...rows), id = uid(5555);
  const theirs = withEdits("book", base, [edit("book", 5000, rows[7], price("m7", "P7", 7777))]);
  const after = withEdits("book", theirs, rows.map(r => edit("book", 4000, r, price(r[0]!, r[1]!, 9000), { id, bulk: true })));
  const lines = [...after.history.values()].map(r => [r[7], r[10]]); assert.deepEqual(lines, [["edit", null], ["edit", null], ["bulk", "300"]]);
  assert.equal(shown(after).filter(r => r[5] === "9000").length, 299); assert.equal(shown(after).find(r => r[1] === "P7")![5], "7777", "typed after the import, so it stands");
  let c = base; for (let i = 0; i < 1100; i++) c = withEdits("book", c, [edit("book", 6000 + i, rows[1], price("m1", "P1", 8000 + i))]);
  const kept = open("book", close("book", c)); assert.equal(kept.history.size, 1000); assert.equal(shown(kept).find(r => r[1] === "P1")![5], "9099");
});
const lines = (c: Copy): Line[] => [...c.history.values()].map(line);
test("a copy that leaves out a known history line is unusable, unless the history is full and only its oldest line went", async () => {
  const { HISTORY_LIMIT } = await import("../lib/sharing/merge"), l = (n: number) => [String(n).padStart(4, "0"), "0", "k", String(n), "0", uid(1), "Olive", "edit", "[]", "[]", "0"], id = (n: number) => [String(n).padStart(4, "0"), "0", "k", "0"];
  const known = (from: number, to: number) => { const m = new Map<string, string>(); for (let n = from; n <= to; n++) m.set(JSON.stringify(l(n).slice(0, 3)), JSON.stringify(l(n))); return m; };
  assert.equal(credible(known(1, 3), [], [l(1), l(3)], 9e9, null), false, "a full copy without a known line"); assert.equal(credible(known(1, 3), [], [l(1), l(2), l(3)], 9e9, null), true);
  assert.equal(credible(known(1, 3), [], [l(4)], 9e9, uid(1), [id(2)]), false, "a small copy that removes one"); assert.equal(credible(known(1, 3), [], [l(4)], 9e9, uid(1), []), true);
  const full = [HISTORY_LIMIT + 1].map(l); assert.equal(credible(known(1, HISTORY_LIMIT), [], full, 9e9, uid(1), [id(1)]), true, "the oldest goes when the history is full"); assert.equal(credible(known(1, HISTORY_LIMIT), [], full, 9e9, uid(1), [id(500)]), false, "never one from the middle");
  // A walk that starts again from an older full copy: the newest line comes with the small copy after it, or it was taken out.
  const key = (n: number) => JSON.stringify(l(n).slice(0, 3)), coming = (n: number, t = l(n)) => new Map([[key(n), JSON.stringify(t)]]), older = (c?: Map<string, string>) => credible(known(1, 3), [], [l(1), l(2)], 9e9, null, null, c);
  assert.equal(older(coming(3)), true); assert.equal(older(), false); assert.equal(older(coming(2)), false, "another line does not stand in for it"); assert.equal(older(coming(3, l(3).with(9, "other") as never)), false, "nor an altered one");
});
test("the person whose value was replaced is told, by whom and to what; an ordinary later change is no news", () => {
  const was = price("m1", "P1", 10500), base = copyOf("book", was), me = uid(1), names = new Map([[me, "Olive"]]), mine = edit("book", 1000, was, price("m1", "P1", 9900), { user: me }), theirs = edit("book", 2000, was, price("m1", "P1", 9700), { name: "Priya" });
  const both = lines(withEdits("book", base, [mine, theirs])); assert.deepEqual(told("book", both, me, names).map(r => [r.name, r.what, r.field, r.before, r.after]), [["Priya", "P1 · T01", "price", "9900", "9700"]]);
  assert.deepEqual(told("book", lines(withEdits("book", base, [mine, edit("book", 3000, price("m1", "P1", 9900), price("m1", "P1", 9600), { seen: 1000 })])), me, names), []); assert.deepEqual(told("book", both, theirs.user, names), []);
});
test("the history has one line for each value: old, new, who, and which one did not stay; each can be put back", () => {
  const was = guard(12000, 11000, 10000), me = uid(1), a = edit("guards", 1000, was, guard(12500, 11500, 10000), { user: me }), b = edit("guards", 2000, was, guard(12000, 11200, 10000), { name: "Priya" }), all = lines(withEdits("guards", copyOf("guards", was), [a, b]));
  const shownLines = entries("guards", all, [], new Map([[me, "Olive"]])); assert.deepEqual(shownLines.map(e => [e.who, e.field, e.before, e.after, e.state, e.restore]), [["Priya", "target", "11000", "11200", "done", "before"], ["Olive", "start", "12000", "12500", "done", "before"], ["Olive", "target", "11000", "11500", "replaced", "after"]]);
  assert.deepEqual(entries("guards", all, [], new Map([[me, "Olive"], [b.user, "priya@company.test"]])).map(e => e.who), ["Priya (priya@company.test)", "Olive", "Olive"], "a name someone gave themself never stands without their email");
  const as = (name: string, list: [string, string][], full: boolean) => nameOf({ ...all[0], user: uid(7), name }, new Map(list), full), olive: [string, string] = [me, "Olive"];
  assert.equal(as(" olive ", [olive, [uid(7), "x@company.test"]], false), "x@company.test", "a colleague's name is not shown for someone else"); assert.equal(as("OLIVE", [olive, [uid(7), "x@company.test"]], true), "x@company.test");
  assert.equal(as("Olive", [olive], false), `Olive (${uid(7).slice(0, 8)})`, "nor for a person who left"); assert.equal(as("Xavier", [olive], false), "Xavier");
  const now = guard(12500, 11200, 10000); assert.deepEqual(restored("guards", all.find(l => l.id === b.id)!, "before", "target", [now]), guard(12500, 11000, 10000), "only that value goes back"); assert.deepEqual(restored("guards", all.find(l => l.id === b.id)!, "before", "target", []), was, "a deleted row comes back whole");
});
test("an edit from the future, an altered line or a line in someone else's name makes a copy unusable", () => {
  const was = price("m1", "P1", 10500), base = copyOf("book", was), e = edit("book", 5000, was, price("m1", "P1", 9900)), rows = close("book", withEdits("book", base, [e]), NOW), parts = toData("book", rows);
  const check = (until: number, signer: string | null, known = new Map<string, string>(), lines = parts[2].rows) => credible(known, parts[1].rows, lines, until, signer);
  assert.equal(check(5000, e.user), true); assert.equal(check(4999, e.user), false, "later than the server received it"); assert.equal(check(5000, uid(1)), false, "signed by someone else"); assert.equal(check(5000, null), true, "a full copy also carries older lines");
  const known = new Map<string, string>(); assert.equal(check(5000, e.user, known), true); assert.equal(check(0, uid(1), known), false, "the edit time still counts");
  const altered = [[...parts[2].rows[0].slice(0, 6), "Someone else", ...parts[2].rows[0].slice(7)]]; assert.equal(check(5000, null, known, altered), false, "a known line stays word for word");
});
test("an ID made by another vault is not a difference", () => { assert.deepEqual(changes("book", copyOf("book", price("m1", "P1", 1)), copyOf("book", price("zz", "P1", 1))), []); });
test("the history names every value a shared pack can change, in words", async () => {
  const src = (await import("node:fs")).readFileSync("components/local/ChangeHistory.tsx", "utf8"), { PACKS, PACK_IDS, editable } = await import("../lib/sharing/packs");
  for (const p of PACK_IDS) PACKS[p].parts.forEach((_, i) => { for (const c of editable(p, i)) assert.ok(src.includes(`${c.name}: "history.field.${c.name}"`), `${p}.${c.name} has no name`); });
});
