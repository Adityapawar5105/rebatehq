// Sharing programme 6.4: what a closed month is. The check code covers every figure, a copy that does not add up or has another field is refused, and
// lists of closed months only grow, the same way on every computer. Nothing here needs a vault.
import test from "node:test";
import assert from "node:assert/strict";
import { MAX_MONTHS, checkMonth, checkMonths, isOver, joinMonths, monthCode, sameFigures, sealMonth, type ClosedMonth, type MonthContent } from "../lib/sharing/months";
import { openResults, sealResults, sealWhole } from "../lib/sharing/publish";
import { all, keptPacks, owes, taken, type StoredMonth } from "../lib/vault/team-months";
import { SHARED_FORMAT, PostSchema, knowsFormat } from "../lib/relay/protocol";
import { smallResults } from "./helpers/shared-results";
import { smallMonth } from "./helpers/closed-months";

const refused = { code: "SHARE" }, key = Buffer.alloc(32, 7).toString("base64"), id = "44444444-4444-4444-8444-444444444444", stored = async (m: Partial<MonthContent>, state: StoredMonth["state"]): Promise<StoredMonth> => ({ ...await sealMonth(smallMonth(m)), state, sender: "x", via: null }), on = (...m: ClosedMonth[]) => m.map(month => ({ month, via: null })), DAY = "2026-12-25";

test("6.4: the check code is the same for the same content in any order, and another one as soon as any figure changes", async () => {
  const a = await sealMonth(smallMonth()), turned = Object.fromEntries(Object.entries(smallMonth()).reverse()); assert.equal(await monthCode(turned), a.code); assert.match(a.code, /^[0-9a-f]{64}$/);
  assert.deepEqual(await checkMonth(JSON.parse(JSON.stringify(a))), a);
  // Written down on purpose: a month closed today must have this code for ever. A new field, step or rule needs a new version ("v") beside this one; changing this line would refuse every month already closed.
  assert.equal(a.code, "4894cb4f21754bae6483d6a2a3cc6870b952dc4bb91fd27360ae8db5c15a3769");
  for (const change of [{ at: "2026-12-02T00:00:00.000Z" }, { sample: true }, { acknowledged: true }, { openIssues: "3" }, { currency: "EUR" }, { month: "2026-10" }, { pack: "b".repeat(64) }] as Partial<MonthContent>[]) {
    assert.notEqual(await monthCode({ ...smallMonth(), ...change }), a.code); await assert.rejects(checkMonth({ ...a, ...change }), refused, JSON.stringify(change));
  }
});
test("6.4: sums that do not add up, unknown fields and impossible revisions are refused, with a fitting code too", async () => {
  const m = smallMonth(), bad: unknown[] = [{ ...m, leaks: { ...m.leaks, totalCents: "501" } }, { ...m, leaks: { ...m.leaks, dedupedCents: "499" } }, { ...m, leaks: { ...m.leaks, types: [...m.leaks.types, ...m.leaks.types] } }, { ...m, leaks: { ...m.leaks, findings: "0" } }, { ...m, margin: { ...m.margin, margin: "301" } },
    { ...m, invoice: "INV-1" }, { ...m, leaks: { ...m.leaks, file: "sales.csv" } }, { ...m, revision: "2" }, { ...m, replaces: "a".repeat(64) }, { ...m, revision: "0" }, { ...m, month: "2026-13" }, { ...m, pack: "x" }, { ...m, leaks: { ...m.leaks, top: [{ ...m.leaks.top[0], type: "below_floor" }] } }];
  for (const x of bad) { await assert.rejects(async () => sealMonth(x as MonthContent), refused); await assert.rejects(checkMonth({ ...x as object, code: "a".repeat(64) }), refused); }
  const a = await sealMonth(m); await assert.rejects(checkMonths(on(a, a)), refused); await assert.rejects(checkMonths(Array(MAX_MONTHS + 1).fill(on(a)[0])), refused); await assert.rejects(checkMonths([a]), refused); await assert.rejects(checkMonths([{ month: a, via: "Bea" }]), refused); await assert.rejects(checkMonths({}), refused);
  assert.equal(sameFigures(m, { ...m, revision: "2", replaces: a.code, at: "2026-12-09T00:00:00.000Z", pack: "c".repeat(64), by: { ...m.by, name: "Other" } }), true); assert.equal(sameFigures(m, { ...m, openIssues: "1" }), false);
});
test("6.4: closed months travel with the live results; a copy as 6.1 sent it is still read; a damaged one is not", async () => {
  const live = smallResults(500), a = await sealMonth(smallMonth()), b = await sealMonth(smallMonth({ month: "2026-10" })), sealed = await sealResults(live, on(a, b), key, id), got = await openResults(sealed.manifest, sealed.chunks, key, id);
  assert.deepEqual(got.closed.map(m => m.month.code), [a.code, b.code]); assert.deepEqual(got.data, live);
  const old = await sealWhole("results", live, key, id), read = await openResults(old.manifest, old.chunks, key, id); assert.deepEqual([read.closed, read.data], [[], live]);
  await assert.rejects(sealResults(live, on({ ...a, sample: true }), key, id), refused); await assert.rejects(openResults({ ...sealed.manifest, rows: "1" }, sealed.chunks, key, id), { code: "CONTENT" });
});
test("6.4: a tab from before this version is told to reload, not refused as unreadable", () => {
  assert.equal(SHARED_FORMAT, "3"); assert.equal(knowsFormat({ action: "pack", format: "2" } as never, null), false); assert.equal(knowsFormat(null, new URLSearchParams("mode=packs&pack=results&format=2")), false);
  const shape = (format: string) => PostSchema.safeParse({ action: "pack", pack: {}, format }).error?.issues.map(i => i.path.join(".")) ?? []; assert.ok(!shape("2").includes("format")); assert.ok(shape("a long text").includes("format"));
});
test("6.4: every computer makes the same list, so sending ends; nothing that was closed is dropped", async () => {
  const nov = await stored({}, "team"), oct = await stored({ month: "2026-10" }, "team"), nov2 = await stored({ revision: "2", replaces: nov.code, openIssues: "1" }, "waiting"), other = await stored({ openIssues: "7" }, "team");
  assert.deepEqual(joinMonths([oct, nov], [nov2, oct]).map(m => m.code), [nov2.code, nov.code, oct.code]); assert.deepEqual(joinMonths([nov], [other]).map(m => m.code), joinMonths([other], [nov]).map(m => m.code));
  assert.equal(owes([nov, oct]), false); assert.equal(owes([nov, nov2]), true); assert.deepEqual(all([nov, nov2]).map(m => m.month.code), [nov2.code, nov.code]); assert.ok(!["state", "sender", "via"].some(k => k in all([nov])[0].month));
  // Missing in a newer list: kept, and owed again.
  const sql = taken([nov, oct], on(nov), "s", "t", DAY); assert.ok(sql.includes(`state='again' WHERE code='${oct.code}'`)); assert.equal(owes([nov, { ...oct, state: "again" }]), true); assert.equal(all([nov, { ...oct, state: "again" }]).length, 2);
  // A colleague closed the month first: the one that waited here is not sent. A correction of what they closed is.
  assert.ok(taken([{ ...nov, state: "waiting" }], on(other), "s", "t", DAY).includes(`state='lost' WHERE code='${nov.code}'`)); assert.ok(!taken([nov2], on(nov), "s", "t", DAY).includes("lost")); assert.equal(owes([{ ...nov, state: "lost" }, other]), false); assert.equal(all([{ ...nov, state: "lost" }, other]).length, 1);
  const many: StoredMonth[] = []; for (let i = 0; i < 30; i++) many.push(await stored({ month: `20${20 + Math.floor(i / 12)}-${String(i % 12 + 1).padStart(2, "0")}`, pack: i.toString(16).padStart(64, "0") }, "team"));
  // The review packs of the newest revisions stay for two years, and only when they really are the pack of that month by the person who closed it.
  const doc = (m: MonthContent, change = {}) => ({ id: m.pack, kind: "review_pack", by: m.by, from: m.month + "-01", to: new Date(Date.UTC(Number(m.month.slice(0, 4)), Number(m.month.slice(5)), 0)).toISOString().slice(0, 10), ...change }) as never;
  const kept = keptPacks(joinMonths(many), many.map(m => doc(m))); assert.equal(kept.size, 24); assert.ok(kept.has(many[29].pack) && !kept.has(many[5].pack));
  const second = { ...nov2, pack: "d".repeat(64) }; assert.deepEqual([...keptPacks([second, nov], [doc(second), doc(nov)])], [second.pack]);
  for (const other of [{ kind: "leak_report" }, { by: { userId: "22222222-2222-4222-8222-222222222222", name: "x" } }, { from: "2026-10-01" }, { to: "2026-11-29" }]) assert.equal(keptPacks([nov], [doc(nov, other)]).size, 0, "a month that names another document keeps nothing");
});

test("6.4: a list cannot push closed months out: months ahead are not taken in, a full vault takes no more, and two full lists do not go back and forth", async () => {
  assert.deepEqual([isOver("2026-11", DAY), isOver("2026-12", DAY), isOver("2027-01", DAY), isOver("2026-12", "2026-12-31")], [true, false, false, true]); // a day of grace for another time zone
  const nov = await stored({}, "team"), ahead = await stored({ month: "2099-01" }, "team"); assert.equal(taken([nov], on(nov, ahead), "s", "t", DAY).includes(ahead.code), false);
  const full = Array.from({ length: MAX_MONTHS }, (_, i): StoredMonth => ({ ...nov, code: i.toString(16).padStart(64, "0") })), sql = taken(full, on(nov), "s", "t", DAY); assert.ok(!sql.includes("INSERT") && !sql.includes("DELETE")); assert.equal(owes(full.map(m => ({ ...m, state: "again" }))), false);
});
test("6.4: a month in somebody's name that they did not sign is passed on with the word of whom it came from, and becomes theirs once they sign it", async () => {
  const me = smallMonth().by.userId, forged = { ...await stored({}, "team"), sender: "bea" }, real = { ...forged, sender: me }; assert.equal(all([forged])[0].via, "bea"); assert.equal(all([real])[0].via, null); assert.equal(all([{ ...real, via: "bea" }])[0].via, me);
  assert.ok(taken([forged], on(forged), me, "t", DAY).includes(`sender='${me}',via=NULL`)); assert.ok(!taken([forged], [{ month: on(forged)[0].month, via: "bea" }], me, "t", DAY).includes("sender=")); assert.ok(!taken([real], on(real), "bea", "t", DAY).includes("sender="));
});
