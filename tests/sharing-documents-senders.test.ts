// Sharing programme 6.3: who sends the list of shared documents. Somebody new, somebody who starts again on another computer, somebody who stops: nobody's
// documents are lost, what was taken back does not return, and the person whose signature was checked is named.
import test from "node:test";
import assert from "node:assert/strict";
import { rows as q } from "./helpers/duckdb-node";
import { workspace, due } from "./helpers/send-workspace";
import { held, kinds, list, newComputer, role, share, versions, type P } from "./helpers/document-team";
import { smallDoc } from "./helpers/shared-documents";
import { insert } from "../lib/vault/team-documents";

for (const late of [false, true])
test(`6.3: somebody who has just become a sender holds a list without the reports: ${late ? "even when nobody answers for a day and a new list begins" : "it is never sent on"}, no report is lost`, async () => {
  const w = await workspace(["owner", "sales_rep", "sales_manager"]); try {
    const [owner, second, manager] = w.people, report = await share(owner, "leak_report", "r"); await share(owner, "quote", "q"); for (let i = 0; i < 2; i++) for (const p of w.people) await p.tick(); assert.deepEqual(await kinds(second), ["quote"]);
    await w.db.query("UPDATE public.membership SET role='manager' WHERE tenant_id=$1::uuid AND user_id=$2::uuid", [w.tenantId, second.actor.userId]);
    await role(w, second, "pricing_owner", false); await share(second, "quote", "mine"); const before = (await versions(w)).length; for (let i = 0; i < 2; i++) await second.tick();
    assert.ok(second.session().isPublisher()); assert.equal((await versions(w)).length, before, "the list with a part missing is not sent"); assert.equal(held(second).filter(([, s]) => s === "waiting").length, 1);
    if (late) { second.s.startOverMs = -1; await second.tick(); assert.equal((await w.versions("documents")).at(-1)!.d, second.actor.deviceId); assert.ok(held(second).every(([, s]) => s === "team")); }
    for (let i = 0; i < 3; i++) for (const p of [owner, second, manager]) await p.tick(); for (const p of [owner, second, manager]) { assert.deepEqual(await kinds(p), ["leak_report", "quote", "quote"]); assert.ok(held(p).some(([id, s]) => id === report && s === "team")); }
  } finally { await w.close(); }
});
test("6.3: a document that names somebody else as its maker says who really sent it", async () => {
  const w = await workspace(["owner", "pricing_owner", "sales_rep"]); try {
    const [owner, second, rep] = w.people, d = await smallDoc("quote", "forged", { userId: owner.actor.userId, name: "x" }); second.c.query(insert(d, "waiting")); await second.s.sharedChanged(false); due(second.s); for (let i = 0; i < 2; i++) for (const p of [second, owner, rep]) await p.tick();
    const named = (p: P) => String(q(rep.c, `SELECT display_name AS n FROM role_assignments WHERE user_id='${p.actor.userId}'`)[0].n), row = (await list(rep)).rows[0]; assert.deepEqual([row.by, row.passedBy], [named(owner), named(second)]);
    const own = await share(owner, "quote", "own"); for (let i = 0; i < 2; i++) for (const p of w.people) await p.tick(); assert.equal((await list(rep)).rows.find((r: { id: string }) => r.id === own).passedBy, null);
    // Sent on by a third person after that: the sender is named, who signed, and beside them whom they had it from.
    await role(w, rep, "sales_manager"); rep.c.query("DELETE FROM shared_documents"); rep.c.query("DELETE FROM shared_copies"); await owner.tick(); await rep.tick(); assert.equal((await w.versions("documents")).at(-1)!.d, owner.actor.deviceId); const seen = (await list(rep)).rows.find((r: { id: string }) => r.id === d.id); assert.deepEqual([seen.by, seen.passedBy, seen.hadFrom], [named(owner), null, named(second)], "the Owner signed it now, and says whom they had it from");
  } finally { await w.close(); }
});
test("6.3: whoever signs is named, whatever the document says about whom it came from", async () => {
  const w = await workspace(["owner", "pricing_owner", "sales_rep"]); try {
    const [owner, second, rep] = w.people, named = (p: P) => String(q(rep.c, `SELECT display_name AS n FROM role_assignments WHERE user_id='${p.actor.userId}'`)[0].n);
    // A Pricing Owner makes a document that claims to be the Owner's, passed on by the Sales Rep.
    second.c.query(insert({ ...await smallDoc("quote", "forged", { userId: owner.actor.userId, name: "x" }), via: rep.actor.userId }, "waiting")); await second.s.sharedChanged(false); due(second.s); for (let i = 0; i < 2; i++) for (const p of [second, owner, rep]) await p.tick();
    const row = (await list(rep)).rows[0]; assert.deepEqual([row.by, row.passedBy, row.hadFrom], [named(owner), named(second), null], "the app does not even send what the document claims");
    // The Owner knows who signed it, and passes on that.
    await role(w, rep, "sales_manager"); rep.c.query("DELETE FROM shared_documents"); rep.c.query("DELETE FROM shared_copies"); await owner.tick(); await rep.tick(); const next = (await list(rep)).rows[0]; assert.deepEqual([next.by, next.passedBy, next.hadFrom], [named(owner), null, named(second)]);
  } finally { await w.close(); }
});
test("6.3: an Owner on a new, empty computer shares while a colleague who sends is away: nothing of the colleague is lost, however long it takes", async () => {
  const w = await workspace(["owner", "pricing_owner", "sales_rep"]); try {
    const [owner, second, rep] = w.people; for (const p of w.people) await p.tick(); const one = await share(second, "quote", "one"), two = await share(second, "leak_report", "two"); await second.tick(); await owner.tick(); await rep.tick(); assert.equal((await list(owner)).rows.length, 2);
    const back = await newComputer(w) as unknown as P, three = await share(back, "quote", "three"), before = (await versions(w)).at(-1)!; for (let i = 0; i < 3; i++) await back.tick(); assert.equal((await versions(w)).at(-1), before, "it waits for the colleague"); assert.deepEqual(held(back).map(x => x[1]), ["waiting"]);
    // A day without an answer: a new list begins. The colleague returns and adds theirs to it.
    back.s.startOverMs = -1; await back.tick(); assert.equal((await versions(w)).at(-1), before + 1); assert.deepEqual(held(back), [[three, "team"]]);
    for (let i = 0; i < 3; i++) for (const p of [second, back, rep]) await p.tick(); for (const p of [second, back]) assert.deepEqual(held(p).map(x => x[0]).sort(), [one, two, three].sort()); assert.deepEqual(held(rep).map(x => x[0]).sort(), [one, three].sort()); assert.ok([...held(second), ...held(back)].every(x => x[1] === "team"));
  } finally { await w.close(); }
});
test("6.3: a person who no longer sends keeps nothing that waits for ever", async () => {
  const w = await workspace(["owner", "pricing_owner", "sales_rep"]); try {
    const [owner, second] = w.people, a = await share(owner, "quote", "a"); for (let i = 0; i < 2; i++) for (const p of w.people) await p.tick(); w.net.down = true; const b = await share(second, "quote", "b"); w.net.down = false;
    await role(w, second, "sales_manager"); await second.tick(); await second.tick(); assert.deepEqual(held(second), [[a, "team"]]); assert.ok(b);
  } finally { await w.close(); }
});
test("6.3: a colleague who comes back after a new list began does not bring back what was taken back while they were away, only what they made", async () => {
  const w = await workspace(["owner", "pricing_owner", "sales_rep"]); try {
    const [owner, second, rep] = w.people; for (const p of w.people) await p.tick(); const mine = await share(second, "quote", "mine"); await second.tick(); await owner.tick(); const gone = await share(owner, "quote", "gone"); await owner.tick(); await second.tick(); assert.equal(held(second).length, 2);
    await owner.s.docTakeBack(gone); due(owner.s); await owner.tick(); const back = await newComputer(w) as unknown as P, three = await share(back, "quote", "three"); await back.tick(); back.s.startOverMs = -1; await back.tick(); assert.deepEqual(held(back), [[three, "team"]]);
    for (let i = 0; i < 3; i++) for (const p of [second, back, rep]) await p.tick(); for (const p of [second, back, rep]) assert.deepEqual(held(p).map(x => x[0]).sort(), [mine, three].sort());
  } finally { await w.close(); }
});
test("6.3: a document the new list had and that was taken back again does not return with a colleague who missed all of it", async () => {
  const w = await workspace(["owner", "pricing_owner", "sales_rep"]); try {
    const [owner, second, rep] = w.people; for (const p of w.people) await p.tick(); const doc = await share(second, "quote", "doc"), other = await share(second, "quote", "other"); await second.tick(); await owner.tick(); assert.equal(held(second).length, 2);
    // The Owner starts again; the new list gets the same quote, and it is taken back there. The colleague still holds the very list that was replaced.
    const back = await newComputer(w) as unknown as P; await share(back, "quote", "doc"); await back.tick(); back.s.startOverMs = -1; await back.tick(); assert.deepEqual(held(back).map(x => x[0]), [doc]); back.s.rebateTier = () => undefined; await back.s.docTakeBack(doc); due(back.s); await back.tick(); assert.deepEqual(held(back), []);
    for (let i = 0; i < 3; i++) for (const p of [second, back, rep]) await p.tick(); for (const p of [second, back, rep]) assert.deepEqual(held(p), [[other, "team"]]);
    // Shared anew on purpose, it is there again and is no longer remembered as gone.
    await share(second, "quote", "doc"); for (let i = 0; i < 2; i++) for (const p of [second, back, rep]) await p.tick(); assert.equal(held(rep).length, 2);
  } finally { await w.close(); }
});
test("6.3: what a colleague had taken back and not sent yet is remembered by the new list as well", async () => {
  const w = await workspace(["owner", "pricing_owner", "sales_rep"]); try {
    const [owner, second] = w.people; for (const p of w.people) await p.tick(); const doc = await share(second, "quote", "doc"); await second.tick(); await owner.tick(); second.s.rebateTier = () => undefined; await second.s.docTakeBack(doc); assert.deepEqual(held(second), [[doc, "leaving"]]);
    const back = await newComputer(w) as unknown as P, three = await share(back, "quote", "three"); await back.tick(); back.s.startOverMs = -1; await back.tick(); const at = (await versions(w)).at(-1)!;
    for (let i = 0; i < 2; i++) for (const p of [second, back]) await p.tick(); assert.ok((await versions(w)).at(-1)! > at, "the take-back is sent, though the document was not in the new list"); for (const p of [second, back]) assert.deepEqual(held(p), [[three, "team"]]);
    assert.ok(String(q(back.c, "SELECT payload AS p FROM shared_copies WHERE pack='documents'")[0].p).includes(doc));
  } finally { await w.close(); }
});
