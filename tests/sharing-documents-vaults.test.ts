// Sharing programme 6.3: shared documents through real vault services on the real relay store. Several people add to one list; a role without cost
// neither gets nor keeps a document that shows it; what is taken back stays away.
import test from "node:test";
import assert from "node:assert/strict";
import { rows as q } from "./helpers/duckdb-node";
import { stored, workspace, due } from "./helpers/send-workspace";
import { smallDoc } from "./helpers/shared-documents";
import { insert } from "../lib/vault/team-documents";
import { DOC_LIMITS } from "../lib/sharing/documents";
import { REBUILD_SQL } from "../lib/margin/aggregate";
import type { Grid } from "../lib/relay/protocol";

type W = Awaited<ReturnType<typeof workspace>>; type P = W["people"][number];
/** As docShare leaves it: made here, and waiting to be sent. */
const share = async (p: P, kind: string, text: string) => { const d = await smallDoc(kind, text, { userId: p.actor.userId, name: "x" }); p.c.query(insert(d, "waiting")); await p.s.sharedChanged(false); due(p.s); return d.id; };
const list = async (p: P) => { p.s.rebateTier = () => undefined; return p.s.docList(); };
const kinds = async (p: P) => (await list(p)).rows.map((r: { kind: string }) => r.kind).sort();
const versions = async (w: W) => (await w.versions("documents")).map(v => v.v);
const held = (p: P) => q(p.c, "SELECT id,state FROM shared_documents ORDER BY id").map(r => [String(r.id), String(r.state)]);
/** The Owner gives a person another role, as a role change does. */
async function role(w: W, who: P, to: Grid["people"][number]["role"], send = true) {
  const owner = w.people[0], x = owner.session(), v = await x.view(); await x.rotate(v.devices.map((d: { deviceId: string; fingerprint: string }) => ({ deviceId: d.deviceId, fingerprint: d.fingerprint })), (_: string[], g: Grid | null) => ({ ...g!, people: g!.people.map(p => p.userId === who.actor.userId ? { ...p, role: to } : p) }));
  if (send) { await owner.s.publishAll(x, true); await owner.tick(); }
}
/** The Owner changes what a role receives. */
async function ticks(w: W, of: string, without: string) {
  const owner = w.people[0], x = owner.session(), v = await x.view(); await x.rotate(v.devices.map((d: { deviceId: string; fingerprint: string }) => ({ deviceId: d.deviceId, fingerprint: d.fingerprint })), (_: string[], g: Grid | null) => ({ ...g!, ticks: g!.ticks.map(([r, p]) => [r, r === of ? p.filter(k => k !== without) : p]) as Grid["ticks"] }));
  await owner.s.publishAll(x, true); await owner.tick();
}

test("6.3: the Sales Manager gets the report and the quote, the Sales Rep only the quote and no trace of the other; nothing is sent again for nothing", async () => {
  const w = await workspace(["owner", "sales_manager", "sales_rep"]); try {
    const [owner, manager, rep] = w.people, report = await share(owner, "leak_report", "SECRET-REPORT"), quote = await share(owner, "quote", "for C1");
    for (let i = 0; i < 2; i++) for (const p of w.people) await p.tick(); assert.deepEqual(await versions(w), [1]);
    assert.deepEqual([await kinds(owner), await kinds(manager), await kinds(rep)], [["leak_report", "quote"], ["leak_report", "quote"], ["quote"]]);
    const seen = await list(rep); assert.deepEqual([seen.grid.total, seen.used, seen.receives, seen.rows[0].canTakeBack], ["1", null, true, false]);
    for (const t of ["shared_documents", "shared_copies", "shared_changes", "relay_state", "audit_log"]) assert.ok(!JSON.stringify(q(rep.c, `SELECT * FROM ${t}`), (_, v) => typeof v === "bigint" ? String(v) : v).includes(report), t);
    await assert.rejects(rep.s.docOpen(report), { code: "INPUT" }); const f = await rep.s.docOpen(quote); assert.ok((await f.blob.text()).includes("for C1")); assert.ok((await (await manager.s.docOpen(report)).blob.text()).includes("SECRET-REPORT"));
    await assert.rejects(rep.s.docShare({ kind: "leak_report" }), { code: "INPUT" }); await assert.rejects(manager.s.docTakeBack(quote), { code: "INPUT" });
    assert.ok(!JSON.stringify(w.bodies).includes(report) && ![...w.objects.values()].some(b => Buffer.from(b).toString("latin1").includes("SECRET-REPORT")));
  } finally { await w.close(); }
});
test("6.3: a Sales Manager who becomes a Sales Rep keeps the quote and loses the report", async () => {
  const w = await workspace(["owner", "sales_manager", "sales_rep"]); try {
    const [owner, manager] = w.people, report = await share(owner, "leak_report", "r"); await share(owner, "quote", "q"); await owner.tick(); await manager.tick(); assert.deepEqual(await kinds(manager), ["leak_report", "quote"]);
    await role(w, manager, "sales_rep"); await manager.tick(); assert.deepEqual(await kinds(manager), ["quote"]); assert.ok(!held(manager).some(([id]) => id === report)); await owner.tick(); await manager.tick(); assert.deepEqual(await kinds(manager), ["quote"]);
  } finally { await w.close(); }
});
test("6.3: the report is gone and stays gone after a role change, also while the Owner's computer has not sent anything again", async () => {
  const w = await workspace(["owner", "sales_manager", "sales_rep"]); try {
    const [owner, manager] = w.people; await share(owner, "leak_report", "r"); await share(owner, "quote", "q"); await owner.tick(); await manager.tick(); assert.deepEqual(await kinds(manager), ["leak_report", "quote"]); const before = (await versions(w)).length;
    await role(w, manager, "sales_rep", false); for (let i = 0; i < 4; i++) { await manager.tick(); assert.deepEqual(await kinds(manager), ["quote"], "tick " + i); } assert.equal((await versions(w)).length, before, "nothing was sent in between"); assert.ok(!manager.session().opensDocs(manager.session().epochId()!));
  } finally { await w.close(); }
});
test("6.3: a Sales Manager who no longer gets results keeps cost and the quote, and loses the report, which shows results", async () => {
  const w = await workspace(["owner", "sales_manager", "sales_rep"]); try {
    const [owner, manager] = w.people; await share(owner, "review_pack", "r"); await share(owner, "quote", "q"); await owner.tick(); await manager.tick(); assert.deepEqual(await kinds(manager), ["quote", "review_pack"]);
    await ticks(w, "sales_manager", "results"); await manager.tick(); assert.ok(manager.session().heldPacks().includes("cost")); assert.deepEqual(await kinds(manager), ["quote"]); owner.s.rebateTier = () => undefined; assert.deepEqual([(await owner.s.docAudience("review_pack")).people.length, (await owner.s.docAudience("quote")).people.length], [0, 2]);
  } finally { await w.close(); }
});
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
/** The Owner loses their computer and starts with an empty vault on a new one, which is let in and makes the newest keys. */
async function newComputer(w: W) {
  const [owner, second] = w.people, empty = await w.backup(owner); for (const t of ["relay_state", "shared_books", "shared_pack_rows", "shared_published", "shared_copies", "shared_documents"]) empty.query(`DELETE FROM ${t}`);
  const back = await w.restore(0, empty); await back.session().register(); const turn = async (p: { session: P["session"] }) => { const x = p.session(), v = await x.view(); await x.rotate(v.devices.map((d: { deviceId: string; fingerprint: string }) => ({ deviceId: d.deviceId, fingerprint: d.fingerprint })), (_: string[], g: Grid | null) => g!); return v; };
  await turn(second); const pin = stored(second.c).epochs[0].epoch, mine = back.session(); await mine.join((await mine.view()).devices.find((d: { deviceId: string }) => d.deviceId === pin.signerDevice)!.fingerprint); await turn(back); return back;
}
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
test("6.3: two people share at the same moment: both documents stay, for everyone", async () => {
  const w = await workspace(["owner", "pricing_owner", "sales_rep"]); try {
    const [owner, second, rep] = w.people; await owner.tick(); await second.tick(); await share(owner, "quote", "one"); await share(second, "quote", "two");
    await Promise.all([owner.tick(), second.tick()]); for (let i = 0; i < 3; i++) for (const p of w.people) await p.tick();
    for (const p of [owner, second, rep]) { assert.equal((await list(p)).rows.length, 2); assert.ok(held(p).every(([, s]) => s === "team")); }
  } finally { await w.close(); }
});
test("6.3: a document taken back is gone everywhere, and stays away after another person shares and after access is renewed", async () => {
  const w = await workspace(["owner", "pricing_owner", "sales_rep"]); try {
    const [owner, second, rep] = w.people, gone = await share(second, "quote", "one"); await share(owner, "quote", "two"); for (let i = 0; i < 2; i++) for (const p of w.people) await p.tick(); assert.equal((await list(rep)).rows.length, 2);
    // The Owner may take back a colleague's document; a Pricing Owner only their own.
    const other = (await list(second)).rows.find((r: { mine: boolean }) => !r.mine); assert.equal(other.canTakeBack, false); await assert.rejects(second.s.docTakeBack(other.id), { code: "INPUT" });
    await owner.s.docTakeBack(gone); due(owner.s); for (const p of w.people) await p.tick(); for (const p of w.people) assert.ok(!held(p).some(([id]) => id === gone));
    await share(second, "quote", "three"); for (let i = 0; i < 2; i++) for (const p of [second, owner, rep]) await p.tick(); await role(w, rep, "sales_manager"); for (let i = 0; i < 2; i++) for (const p of w.people) await p.tick();
    for (const p of w.people) { assert.ok(!held(p).some(([id]) => id === gone)); assert.equal((await list(p)).rows.length, 2); }
  } finally { await w.close(); }
});
test("6.3: over the limit together, the newest waits here and says so, and goes out when there is room", async () => {
  const w = await workspace(["owner", "sales_manager", "sales_rep"]), limit = DOC_LIMITS as { count: number }, before = limit.count; try {
    limit.count = 2; const [owner, manager] = w.people, a = await share(owner, "quote", "one"); await share(owner, "quote", "two"); await owner.tick(); await share(owner, "quote", "three"); await owner.tick(); await manager.tick();
    assert.equal((await list(manager)).rows.length, 2); const mine = await list(owner); assert.deepEqual([mine.full, mine.rows.filter((r: { state: string }) => r.state === "waiting").length], [true, 1]);
    await owner.s.docTakeBack(a); due(owner.s); await owner.tick(); await manager.tick(); assert.equal((await list(manager)).rows.length, 2); assert.equal((await list(owner)).full, false); assert.ok(held(owner).every(([, s]) => s === "team"));
  } finally { limit.count = before; await w.close(); }
});
test("6.3: a damaged copy is refused and asked for again", async () => {
  const w = await workspace(["owner", "sales_manager", "sales_rep"]); try {
    const [owner, manager] = w.people; await share(owner, "leak_report", "r"); await owner.tick(); await w.damage("documents"); await manager.tick(); assert.equal((await list(manager)).rows.length, 0);
    await owner.tick(); await manager.tick(); assert.equal((await list(manager)).rows.length, 1);
  } finally { await w.close(); }
});
test("6.3: a shared quote is the customer's own: no cost, floor or margin in the text, whoever shares it", async () => {
  const w = await workspace(["owner", "sales_manager", "sales_rep"]); try {
    const [owner, , rep] = w.people; owner.s.quoteTier = rep.s.quoteTier = owner.s.rebateTier = () => undefined; owner.c.query("INSERT INTO customers(customer_id,name,tier) VALUES('C1','Harbor Supply','T01');INSERT INTO price_guardrails(id,scope,start,target,floor) VALUES('T01|Valves','T01|Valves',9911,9822,9733)");
    const v = await owner.s.quoteCreate("C1"); await owner.s.quoteLines(v.id, [{ productId: "P1", quantity: "2" }]); await owner.s.quoteSubmit(v.id, null);
    const row = (await owner.s.docShare({ kind: "quote", id: v.id, locale: "en" })).rows[0]; assert.ok(row.about.includes("Harbor Supply")); due(owner.s); await owner.tick(); await rep.tick();
    const text = Buffer.from(await (await rep.s.docOpen(row.id)).blob.arrayBuffer()).toString("latin1"); assert.ok(text.includes("Harbor Supply") && text.includes("105.00") && text.includes("210.00")); for (const x of ["43.21", "97.33", "98.22", "99.11", "argin", "loor"]) assert.ok(!text.includes(x), x);
  } finally { await w.close(); }
});
test("6.3: the shared Leak Report is made without invoices, their lines or file names, and the person who shares sees who gets it", async () => {
  const w = await workspace(["owner", "sales_manager", "sales_rep"]); try {
    const [owner, manager, rep] = w.people; owner.s.rebateTier = () => undefined;
    owner.c.query(`INSERT INTO source_files VALUES('sf','SECRET-FILE.csv','sales_history',1,'2026-12-01T00:00:00Z');INSERT INTO import_batches(id,source_id,rows_loaded,rows_rejected,imported_at) VALUES('b','sf',6,0,'2026-12-01T00:00:00Z');INSERT INTO customers(customer_id,tier) VALUES('C1','T01');
INSERT INTO sales_lines(source_id,line_id,invoice_id,product_id,customer_id,sale_date,quantity,list_cents,discount_cents,freight_cents,rebate_cents,cost_cents,source_row,line_kind) SELECT 'sf',i,'INV-SECRET-'||i,'P1','C1',DATE '2026-11-01'+CAST(i AS INTEGER),1,20000,1000,100,0,19000,i,'sale' FROM range(1,7) t(i);`); owner.c.query(REBUILD_SQL); owner.s.dataVersion++;
    const own = Buffer.from((await owner.s.leakPdf("en", undefined, false)).bytes).toString("latin1"); assert.ok(own.includes("INV-S") && own.includes("SECRET-FILE"), "their own report has them");
    const [a, b] = [await owner.s.docAudience("leak_report"), await owner.s.docAudience("quote")]; assert.deepEqual([a.on, a.cost, a.people.length, b.cost, b.people.length], [true, true, 1, false, 2]);
    const id = (await owner.s.docShare({ kind: "leak_report", locale: "en" })).rows[0].id; due(owner.s); await owner.tick(); await manager.tick(); await rep.tick();
    const got = Buffer.from(await (await manager.s.docOpen(id)).blob.arrayBuffer()).toString("latin1"); for (const x of ["INV-", "SECRET-FILE", "sales.csv"]) assert.ok(!got.includes(x), x); assert.ok(got.includes("version for the team") && !got.includes("uploaded")); assert.equal((await list(rep)).rows.length, 0);
    await assert.rejects(owner.s.docShare({ kind: "other" }), { code: "INPUT" }); await assert.rejects(owner.s.docShare({ kind: "report", id: "x" }), { code: "REPORT" });
  } finally { await w.close(); }
});
