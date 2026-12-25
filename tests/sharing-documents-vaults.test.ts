// Sharing programme 6.3: shared documents through real vault services on the real relay store. Several people add to one list; a role without cost
// neither gets nor keeps a document that shows it; what is taken back stays away. Who becomes, starts again or stops as a sender: sharing-documents-senders.test.ts.
import test from "node:test";
import assert from "node:assert/strict";
import { rows as q } from "./helpers/duckdb-node";
import { workspace, due } from "./helpers/send-workspace";
import { held, kinds, list, role, share, ticks, versions } from "./helpers/document-team";
import { DOC_LIMITS } from "../lib/sharing/documents";
import { REBUILD_SQL } from "../lib/margin/aggregate";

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
