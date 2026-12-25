// Sharing programme 6.3: a shared document that shows cost is locked twice. Here: what decides it, what travels, and what a computer without the cost key can do.
import test from "node:test";
import assert from "node:assert/strict";
import { DOC_LIMITS, checkDocs, lockDocs, showsCost, unlockDocs } from "../lib/sharing/documents";
import { b64, sha256, unb64 } from "../lib/sharing/bytes";
import { smallDoc } from "./helpers/shared-documents";
import { team } from "./helpers/whole-copy-team";

const key = () => b64(crypto.getRandomValues(new Uint8Array(32))), V = "11111111-1111-4111-8111-1111111111bb", LINE = { id: "22222222-2222-4222-8222-2222222222cc", after: "0", gone: [] as string[] };
test("6.3: what shows cost is decided by the kind, and a kind nobody listed shows cost", () => {
  assert.deepEqual(["leak_report", "review_pack", "weekly_digest", "quote", "new_kind", "constructor", "__proto__", ""].map(showsCost), [true, true, true, false, true, true, true, true]);
});
test("6.3: without every key the reports draw on (cost, results, contract prices) the closed field cannot be opened and says nothing; with it everything is there", async () => {
  const cost = [key(), key(), key()], docs = [await smallDoc("leak_report", "SECRET-COST"), await smallDoc("quote", "for the customer")], wire = await lockDocs(docs, cost, V, LINE), sent = JSON.stringify(wire);
  let own = 0; while (docs[0].data[own] === docs[1].data[own]) own++; // both PDFs begin alike
  assert.deepEqual(wire.open.map(d => d.kind), ["quote"]); for (const x of ["leak_report", docs[0].id, docs[0].data.slice(own, own + 24)]) assert.ok(!sent.includes(x) && JSON.stringify(docs).includes(x), x);
  assert.deepEqual((await unlockDocs(wire, null, V)).docs.map(d => d.kind), ["quote"]); assert.deepEqual((await unlockDocs(wire, cost, V)).docs.map(d => d.kind).sort(), ["leak_report", "quote"]);
  for (const [k, v] of [[[key(), cost[1], cost[2]], V], [[cost[0], key(), cost[2]], V], [[cost[0], cost[1], key()], V], [cost.slice(0, 2), V], [cost, V.replace("bb", "cc")]] as const) await assert.rejects(unlockDocs(wire, k, v), { code: "SHARE" });
  const none = await lockDocs([docs[1]], cost, V, LINE); assert.equal(none.locked.length, wire.locked.length, "none and one look the same"); assert.notEqual((await lockDocs(docs, cost, V, LINE)).locked, wire.locked);
});
test("6.3: what was taken back is remembered in the closed part, and a computer without the keys does not learn of it", async () => {
  const keys = [key(), key(), key()], line = { ...LINE, gone: ["a".repeat(64)] }, wire = await lockDocs([], keys, V, line); assert.ok(!JSON.stringify(wire).includes("aaaa")); assert.deepEqual([(await unlockDocs(wire, keys, V)).line.gone, (await unlockDocs(wire, null, V)).line.gone], [line.gone, []]);
  await assert.rejects(lockDocs([], keys, V, { ...LINE, gone: ["x"] }));
});
test("6.3: a cost document in the open part, and an open one under the cost lock, are refused", async () => {
  const cost = [key(), key(), key()], quote = await smallDoc("quote", "q"), report = await smallDoc("leak_report", "r"), wire = await lockDocs([quote], cost, V, LINE);
  for (const k of [null, cost]) await assert.rejects(unlockDocs({ ...wire, open: [report] }, k, V), { code: "SHARE" });
  await assert.rejects(unlockDocs({ ...wire, extra: 1 }, null, V), { code: "SHARE" }); await assert.rejects(unlockDocs({ ...wire, open: [{ ...quote, kind: "leak_report" }] }, null, V), { code: "SHARE" });
});
test("6.3: a document that is no PDF, has another code or size, stands twice, or goes over a limit is refused", async () => {
  const d = await smallDoc("quote", "ok"); assert.equal((await checkDocs([d])).length, 1); const other = b64(new TextEncoder().encode("<html>")), flip = unb64(d.data); flip[60] ^= 1;
  for (const bad of [[d, d], [{ ...d, bytes: d.bytes + 1 }], [{ ...d, id: "0".repeat(64) }], [{ ...d, data: other, bytes: 6 }], [{ ...d, data: b64(flip) }], [{ ...d, file: "../x.pdf" }], [{ ...d, file: "x.exe" }], [{ ...d, about: "a\nb" }], [{ ...d, from: "2026-12-01", to: "2026-11-01" }], [{ ...d, bytes: DOC_LIMITS.bytes + 1 }], [{ ...d, cost: false }]])
    await assert.rejects(checkDocs(bad), { code: "SHARE" });
});
test("6.3: a real Sales Rep session gets the quote and holds no key for the rest; the server and the traffic never show either", async () => {
  const w = await team(); try {
    const docs = [await smallDoc("leak_report", "SECRET-COST"), await smallDoc("quote", "SECRET-QUOTE")]; await w.client(w.owner).docsPublish(docs, LINE);
    const rep = w.client(w.rep); await rep.sync(); assert.ok(rep.heldPacks().includes("documents") && !rep.heldPacks().includes("cost")); const got = await rep.docsReceive(); assert.deepEqual(got!.data.map(d => d.kind), ["quote"]);
    const accountant = w.client(w.accountant); await accountant.sync(); assert.ok(!accountant.heldPacks().includes("documents")); await assert.rejects(accountant.docsPublish(docs, LINE), { code: "ACCESS" }); await assert.rejects(rep.docsPublish([docs[1]], LINE), { code: "ACCESS" });
    const kept = JSON.stringify([...w.saved.values()]) + [...w.objects.values()].map(b => Buffer.from(b).toString("latin1")).join(""); for (const x of ["SECRET-COST", "SECRET-QUOTE", docs[0].id, docs[0].data.slice(40, 90)]) assert.ok(!kept.includes(x), x);
  } finally { await w.db.close(); }
});
test("6.3: a full set, five reports of 2 MB, is sent and opened again", async () => {
  const w = await team(); try {
    const docs = []; for (let i = 0; i < 5; i++) { const v = new Uint8Array(DOC_LIMITS.bytes); for (let at = 0; at < v.length; at += 65536) crypto.getRandomValues(v.subarray(at, Math.min(v.length, at + 65536))); v.set(new TextEncoder().encode("%PDF-")); docs.push({ ...await smallDoc("leak_report", "x"), id: await sha256(v), bytes: v.length, data: b64(v) }); }
    const keys = [key(), key(), key()]; assert.deepEqual((await unlockDocs(await lockDocs(docs, keys, V, LINE), keys, V)).docs.map(d => d.id).sort(), docs.map(d => d.id).sort());
    await w.client(w.owner).docsPublish(docs, LINE); const rep = w.client(w.rep); await rep.sync(); const got = await rep.docsReceive(); assert.deepEqual([got!.data, got!.whole], [[], false]); await assert.rejects(checkDocs([...docs, await smallDoc("quote", "one more")]), { code: "SHARE" });
  } finally { await w.db.close(); }
});
