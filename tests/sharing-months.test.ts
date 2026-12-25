// Sharing programme 6.4: what a closed month is. The check code covers every figure, a copy that does not add up or has another field is refused, and
// lists of closed months only grow, the same way on every computer. Nothing here needs a vault.
import test from "node:test";
import assert from "node:assert/strict";
import { MAX_MONTHS, checkMonth, checkMonths, joinMonths, monthCode, sameFigures, sealMonth, type MonthContent } from "../lib/sharing/months";
import { openResults, sealResults, sealWhole } from "../lib/sharing/publish";
import { keptPacks, owed, taken, type StoredMonth } from "../lib/vault/team-months";
import { SHARED_FORMAT, PostSchema, knowsFormat } from "../lib/relay/protocol";
import { smallResults } from "./helpers/shared-results";
import { smallMonth } from "./helpers/closed-months";

const refused = { code: "SHARE" }, key = Buffer.alloc(32, 7).toString("base64"), id = "44444444-4444-4444-8444-444444444444", stored = async (m: Partial<MonthContent>, state: StoredMonth["state"]): Promise<StoredMonth> => ({ ...await sealMonth(smallMonth(m)), state, sender: "x" });

test("6.4: the check code is the same for the same content in any order, and another one as soon as any figure changes", async () => {
  const a = await sealMonth(smallMonth()), turned = Object.fromEntries(Object.entries(smallMonth()).reverse()); assert.equal(await monthCode(turned), a.code); assert.match(a.code, /^[0-9a-f]{64}$/);
  assert.deepEqual(await checkMonth(JSON.parse(JSON.stringify(a))), a);
  for (const change of [{ at: "2026-12-02T00:00:00.000Z" }, { sample: true }, { acknowledged: true }, { openIssues: "3" }, { currency: "EUR" }, { month: "2026-10" }, { pack: "b".repeat(64) }] as Partial<MonthContent>[]) {
    assert.notEqual(await monthCode({ ...smallMonth(), ...change }), a.code); await assert.rejects(checkMonth({ ...a, ...change }), refused, JSON.stringify(change));
  }
});
test("6.4: sums that do not add up, unknown fields and impossible revisions are refused, with a fitting code too", async () => {
  const m = smallMonth(), bad: unknown[] = [{ ...m, leaks: { ...m.leaks, totalCents: "501" } }, { ...m, leaks: { ...m.leaks, dedupedCents: "499" } }, { ...m, leaks: { ...m.leaks, types: [...m.leaks.types, ...m.leaks.types] } }, { ...m, leaks: { ...m.leaks, findings: "0" } }, { ...m, margin: { ...m.margin, margin: "301" } },
    { ...m, invoice: "INV-1" }, { ...m, leaks: { ...m.leaks, file: "sales.csv" } }, { ...m, revision: "2" }, { ...m, replaces: "a".repeat(64) }, { ...m, revision: "0" }, { ...m, month: "2026-13" }, { ...m, pack: "x" }, { ...m, leaks: { ...m.leaks, top: [{ ...m.leaks.top[0], type: "below_floor" }] } }];
  for (const x of bad) { await assert.rejects(async () => sealMonth(x as MonthContent), refused); await assert.rejects(checkMonth({ ...x as object, code: "a".repeat(64) }), refused); }
  const a = await sealMonth(m); await assert.rejects(checkMonths([a, a]), refused); await assert.rejects(checkMonths(Array(MAX_MONTHS + 1).fill(a)), refused); await assert.rejects(checkMonths({}), refused);
  assert.equal(sameFigures(m, { ...m, revision: "2", replaces: a.code, at: "2026-12-09T00:00:00.000Z", pack: "c".repeat(64), by: { ...m.by, name: "Other" } }), true); assert.equal(sameFigures(m, { ...m, openIssues: "1" }), false);
});
test("6.4: closed months travel with the live results; a copy as 6.1 sent it is still read; a damaged one is not", async () => {
  const live = smallResults(500), a = await sealMonth(smallMonth()), b = await sealMonth(smallMonth({ month: "2026-10" })), sealed = await sealResults(live, [a, b], key, id), got = await openResults(sealed.manifest, sealed.chunks, key, id);
  assert.deepEqual(got.closed.map(m => m.code), [a.code, b.code]); assert.deepEqual(got.data, live);
  const old = await sealWhole("results", live, key, id), read = await openResults(old.manifest, old.chunks, key, id); assert.deepEqual([read.closed, read.data], [[], live]);
  await assert.rejects(sealResults(live, [{ ...a, sample: true }], key, id), refused); await assert.rejects(openResults({ ...sealed.manifest, rows: "1" }, sealed.chunks, key, id), { code: "CONTENT" });
});
test("6.4: a tab from before this version is told to reload, not refused as unreadable", () => {
  assert.equal(SHARED_FORMAT, "3"); assert.equal(knowsFormat({ action: "pack", format: "2" } as never, null), false); assert.equal(knowsFormat(null, new URLSearchParams("mode=packs&pack=results&format=2")), false);
  const shape = (format: string) => PostSchema.safeParse({ action: "pack", pack: {}, format }).error?.issues.map(i => i.path.join(".")) ?? []; assert.ok(!shape("2").includes("format")); assert.ok(shape("a long text").includes("format"));
});
test("6.4: every computer makes the same list, so sending ends; nothing that was closed is dropped", async () => {
  const nov = await stored({}, "team"), oct = await stored({ month: "2026-10" }, "team"), nov2 = await stored({ revision: "2", replaces: nov.code, openIssues: "1" }, "waiting"), other = await stored({ openIssues: "7" }, "team");
  assert.deepEqual(joinMonths([oct, nov], [nov2, oct]).map(m => m.code), [nov2.code, nov.code, oct.code]); assert.deepEqual(joinMonths([nov], [other]).map(m => m.code), joinMonths([other], [nov]).map(m => m.code));
  assert.equal(owed([nov, oct]), null); assert.deepEqual(owed([nov, nov2])!.map(m => m.code), [nov2.code, nov.code]); assert.ok(!("state" in owed([nov, nov2])![0]));
  // Missing in a newer list: kept, and owed again.
  const sql = taken([nov, oct], [nov], "s", "t"); assert.ok(sql.includes(`state='again' WHERE code='${oct.code}'`)); assert.equal(owed([nov, { ...oct, state: "again" }])!.length, 2);
  // A colleague closed the month first: the one that waited here is not sent. A correction of what they closed is.
  assert.ok(taken([{ ...nov, state: "waiting" }], [other], "s", "t").includes(`state='lost' WHERE code='${nov.code}'`)); assert.ok(!taken([nov2], [nov], "s", "t").includes("lost")); assert.equal(owed([{ ...nov, state: "lost" }, other]), null);
  // The review packs of the newest revisions stay for two years.
  const many: StoredMonth[] = []; for (let i = 0; i < 30; i++) many.push(await stored({ month: `20${20 + Math.floor(i / 12)}-${String(i % 12 + 1).padStart(2, "0")}`, pack: i.toString(16).padStart(64, "0") }, "team"));
  const kept = keptPacks(joinMonths(many)); assert.equal(kept.size, 24); assert.ok(kept.has(many[29].pack) && !kept.has(many[5].pack)); assert.deepEqual([...keptPacks([{ ...nov2, pack: "d".repeat(64) }, nov])], ["d".repeat(64)]);
});
