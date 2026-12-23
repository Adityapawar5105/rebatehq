// Sharing programme PR 3.5, found by the test with a third person: a price list imported by someone who holds the team's prices. Every price
// that came from the team was refused as "already imported from another file", so a colleague could not send an updated list. These tests run
// the import's own checks and statements (lib/studio/load.ts) in vaults that share through the real relay store.
import test from "node:test";
import assert from "node:assert/strict";
import { ROLE_FIELDS, type Role } from "../lib/studio/formats";
import { commitSql, createStage, removeChildrenSql, resetStage, validate, type StagedFile } from "../lib/studio/load";
import type { Engine } from "../lib/vault/engine";
import { rows as q } from "./helpers/duckdb-node";
import { count, history, send, setPrice, settle, start, value, type Person } from "./helpers/two-publishers";

const Q = (v: string) => `'${v.replaceAll("'", "''")}'`;
const settings = { sourceCurrency: "USD", fxRate: "1", dateFormat: "iso", decimal: ".", thousands: "" } as unknown as StagedFile["settings"];
let serial = 0;
/** What Import Studio does with one file: check it, and store the good rows. Returns why rows were refused. */
async function importRows(p: Pick<Person, "c">, role: Exclude<Role, "rebate_agreement" | "order_header">, list: Record<string, string>[], replaces: string | null = null) {
  const e = { conn: { query: async (sql: string) => p.c.query(sql) } } as unknown as Engine, id = `file-${++serial}`, fields = ROLE_FIELDS[role];
  await resetStage(e); await createStage(e, role);
  p.c.query(`INSERT INTO st_${role} VALUES ${list.map((r, i) => `(0,${i + 2},${fields.map(f => r[f.name] === undefined ? "NULL" : Q(r[f.name])).join(",")})`).join(",")}`);
  await validate(e, role, [{ ord: 0, role, name: id, bytes: 1, fingerprint: "unit", alignment: [], settings, keyed: false, headers: [], colOffset: 0 }], replaces);
  const refused = q(p.c, `SELECT err FROM ty_${role} WHERE err IS NOT NULL ORDER BY src_row`).map(r => String(r.err));
  p.c.query("BEGIN"); if (replaces) p.c.query(removeChildrenSql(replaces));
  p.c.query(`INSERT INTO source_files VALUES(${Q(id)},${Q(id)},${Q(role)},1,'2026-01-01'); CREATE TEMP TABLE studio_files AS SELECT 0 AS file_ord,${Q(id)} AS source_id,${Q(id)} AS name; CREATE TEMP TABLE studio_messages(file_ord INTEGER,code VARCHAR,column_name VARCHAR,message VARCHAR);
${commitSql(new Set([role]), [], new Set())}`);
  p.c.query("COMMIT"); await resetStage(e); return { id, refused };
}
const book = (...prices: [string, string][]) => prices.map(([product_id, price]) => ({ product_id, category: "Valves", tier: "T01", price, valid_from: "2025-01-01" }));
const all = (p: Person) => ["P1", "P2", "P3", "P4", "P5"].map(id => value(p, id)).join(" ");

test("a Pricing Owner who just joined imports the team's own list with one new price: only that price is an edit, and everybody gets it", async () => {
  const w = await start();
  try {
    const [owner, po, rep] = w.people;
    // The Owner changes a price that the imported list has at its old value: the list says nothing new about it, so the Owner's change stands.
    await setPrice(owner, "P2", 8800); await send(owner);
    const { refused } = await importRows(po, "price_list", book(["P1", "99.00"], ["P2", "105.00"], ["P3", "105.00"], ["P4", "105.00"], ["P5", "105.00"]));
    assert.deepEqual(refused, []); await po.s.sharedChanged(); await send(po); await settle(w);
    for (const p of w.people) { assert.equal(all(p), "9900 8800 10500 10500 10500"); assert.equal(count(p, "price_matrix"), 5, "no price stands twice"); }
    assert.deepEqual(history(rep).map(h => [h.before, h.after]).sort(), [["10500", "8800"], ["10500", "9900"]].sort());
    // The same file name again next week, and a new item: no Replace is needed for prices that are the team's.
    assert.deepEqual((await importRows(po, "price_list", book(["P1", "98.00"], ["P9", "7.00"]))).refused, []); await po.s.sharedChanged(); await send(po); await settle(w);
    for (const p of w.people) { assert.equal(value(p, "P1"), "9800"); assert.equal(value(p, "P9"), "700"); }
  } finally { await w.close(); }
});

test("removing the imported file takes back only what it added: the team's prices stay", async () => {
  const w = await start();
  try {
    const [, po, rep] = w.people, { id } = await importRows(po, "price_list", book(["P1", "99.00"], ["P9", "7.00"])); await po.s.sharedChanged(); await send(po); await settle(w); assert.equal(count(rep, "price_matrix"), 6);
    po.c.query(removeChildrenSql(id)); po.c.query("DROP TABLE studio_affected"); await po.s.sharedChanged(); await send(po); await settle(w);
    for (const p of w.people) { assert.equal(count(p, "price_matrix"), 5); assert.equal(value(p, "P1"), "9900"); }
  } finally { await w.close(); }
});

test("the Owner replaces their own price file after a colleague changed one of its prices: every row loads, once", async () => {
  const w = await start();
  try {
    const [owner, po] = w.people; owner.c.query("INSERT INTO source_files VALUES('book-1','book.csv','price_list',1,'2026-01-01'); UPDATE price_matrix SET source_id='book-1',source_row=2");
    await setPrice(po, "P1", 9900); await send(po); await settle(w); assert.equal(value(owner, "P1"), "9900");
    const { refused } = await importRows(owner, "price_list", book(["P1", "97.00"], ["P2", "96.00"], ["P3", "105.00"], ["P4", "105.00"], ["P5", "105.00"]), "book-1");
    assert.deepEqual(refused, []); await owner.s.sharedChanged(); await send(owner); await settle(w);
    for (const p of w.people) { assert.equal(all(p), "9700 9600 10500 10500 10500"); assert.equal(count(p, "price_matrix"), 5); }
  } finally { await w.close(); }
});

test("an item list, a customer list or a price list without a column leaves the team's values in it", async () => {
  const w = await start();
  try {
    const [owner, po, rep] = w.people; owner.c.query("INSERT INTO customers(customer_id,name,tier,branch,region,payment_terms) VALUES('C1','Acme','T01','B1','East','Net 30'); UPDATE price_matrix SET valid_to='2027-01-01' WHERE product_id='P1'; UPDATE products SET barcode='0123' WHERE product_id='P1'"); await owner.s.sharedChanged(); await send(owner); await settle(w);
    assert.deepEqual((await importRows(po, "item_master", [{ product_id: "P1", list_price: "130.00" }])).refused, []);
    assert.deepEqual((await importRows(po, "customer_list", [{ customer_id: "C1", name: "Acme Ltd" }])).refused, []);
    assert.deepEqual((await importRows(po, "price_list", book(["P1", "99.00"]))).refused, []);
    await po.s.sharedChanged(); await send(po); await settle(w);
    for (const p of [owner, po]) assert.deepEqual(q(p.c, "SELECT description AS d,category AS g,current_cost::VARCHAR AS c,list_price::VARCHAR AS l,barcode AS b FROM products WHERE product_id='P1'"), [{ d: "Ball valve", g: "Valves", c: "4321", l: "13000", b: "0123" }]);
    assert.equal(q(rep.c, "SELECT list_price::VARCHAR AS l FROM products WHERE product_id='P1'")[0].l, "13000");
    for (const p of w.people) { assert.deepEqual(q(p.c, "SELECT name AS n,tier AS t,payment_terms AS y FROM customers WHERE customer_id='C1'"), [{ n: "Acme Ltd", t: "T01", y: "Net 30" }]); assert.equal(q(p.c, "SELECT valid_to::VARCHAR AS v FROM price_matrix WHERE product_id='P1'")[0].v, "2027-01-01"); }
  } finally { await w.close(); }
});

test("a vendor cost for the same vendor, item and date replaces the team's, once, and never reaches a rep", async () => {
  const w = await start();
  try {
    const [owner, po, rep] = w.people; owner.c.query("INSERT INTO vendor_costs(id,vendor,product_id,cost,effective_date,source_file) VALUES('v1','Harbor','P1',4000,'2026-01-01','x')"); await owner.s.sharedChanged(); await send(owner); await settle(w);
    assert.deepEqual((await importRows(po, "vendor_cost", [{ vendor: "Harbor", product_id: "P1", cost: "41.00", effective_date: "2026-01-01" }])).refused, []); await po.s.sharedChanged(); await send(po); await settle(w);
    for (const p of [owner, po]) assert.deepEqual(q(p.c, "SELECT id,cost::VARCHAR AS c FROM vendor_costs"), [{ id: "v1", c: "4100" }]);
    assert.equal(count(rep, "vendor_costs"), 0);
  } finally { await w.close(); }
});

test("prices that did not come from the team are still refused as already imported, also in a vault without sharing", async () => {
  const w = await start();
  try {
    const [owner, po] = w.people, first = await importRows(po, "price_list", book(["P9", "7.00"])); assert.deepEqual(first.refused, []);
    assert.deepEqual((await importRows(po, "price_list", book(["P9", "8.00"]))).refused, ["exists"], "their own earlier file"); assert.equal(value(po, "P9"), "700");
    assert.deepEqual((await importRows(owner, "price_list", book(["P1", "8.00"]))).refused, ["exists"], "a row with no file"); assert.equal(value(owner, "P1"), "10500");
    // A copy received as a file, with no sharing set up: nothing runs after the import that could tidy up.
    owner.c.query("DELETE FROM relay_state; UPDATE price_matrix SET source_id='shared:book' WHERE product_id='P1'");
    assert.deepEqual((await importRows(owner, "price_list", book(["P1", "8.00"]))).refused, []); assert.equal(value(owner, "P1"), "800"); assert.equal(count(owner, "price_matrix", "product_id='P1'"), 1);
  } finally { await w.close(); }
});
