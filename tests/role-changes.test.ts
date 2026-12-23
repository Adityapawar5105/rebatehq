// Sharing programme PR 1.2 (22 Dec 2026): a role change is one confirm. The vault keeps it, signs it by itself with the newest
// grid, says so while it waits, and a person whose role was lowered loses the cost data they had received.
import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { duckdbConnection, rows as q } from "./helpers/duckdb-node";
import { testDatabase } from "./helpers/database";
import { relayFixture, asRelay } from "./helpers/relay-fixtures";
import { relayDirectory, relayPage, relayPost } from "../lib/relay/store";
import { RelaySession, emptyRelay, type RelayState } from "../lib/relay/session";
import { VaultService } from "../lib/vault/service";
import { schemaSql, SCHEMA_VERSION } from "../lib/vault/schema";
import { PACKS, readPack } from "../lib/sharing/packs";
import { toRows } from "../lib/sharing/delta";
import type { Grid } from "../lib/relay/protocol";
import type { RoleId } from "../lib/roles/access";
import { forgetLabels } from "../lib/member-labels";

type Conn = Awaited<ReturnType<typeof duckdbConnection>>;
let n = 0;
async function vault(): Promise<Conn> {
  const c = await duckdbConnection(), name = `roles12_${process.pid}_${n++}`;
  c.query(`ATTACH ':memory:' AS ${name}; USE ${name};`); c.query(schemaSql(SCHEMA_VERSION));
  c.query(`INSERT INTO vault_meta(id,schema_version,tier,scope,audit_tip,audit_count,pricing_revision) VALUES(1,${SCHEMA_VERSION},'professional','unit','tip',0,0)`);
  return c;
}
type Service = Record<string, any>;
function service(c: Conn, userId: string, tenantId = "t"): Service {
  const s = new VaultService(() => undefined) as unknown as Service;
  s.engine = { conn: { query: async (sql: string) => c.query(sql) } }; s.identity = { userId, tenantId };
  s.licence = { tier: "professional", assert() {}, guard() {}, view: () => null, claims: { tier: "professional" }, writable: true };
  s.writable = async () => s.engine; s.save = async () => undefined; s.touch = () => undefined; s.relayListen = () => undefined; s.relayOn = true;
  return s;
}
const stored = (c: Conn): RelayState => { const r = q(c, "SELECT payload FROM relay_state"); return r.length ? JSON.parse(String(r[0].payload)) : emptyRelay(); };

/** Two or more real vault services on the real relay store: device keys, signed epochs, wrapped pack keys. */
async function workspace(autoJoin = true) {
  forgetLabels(); const db: any = await testDatabase(), fixture = await relayFixture(db), vaults: Conn[] = [];
  const [boss, manager, rep] = fixture.actors.map(a => a.actor);
  const net = { down: false };
  const open = async (actor: typeof boss) => {
    const c = await vault(), s = service(c, actor.userId, actor.tenantId); vaults.push(c);
    s.relaySession = async (signal: AbortSignal) => {
      const state = stored(c), call = <T>(work: () => Promise<T>) => { if (net.down) throw new Error("offline"); return asRelay(db, actor, work); };
      // The same saving rule as the app (VaultService.relaySession), through the service's own writer.
      return new RelaySession(actor, state, { directory: (hints?: boolean) => call(() => relayDirectory(db, actor, hints)), page: (a, e) => call(() => relayPage(db, actor, a, e)), post: async v => { await call(() => relayPost(db, actor, v)); } },
        s.relaySaver(), signal);
    };
    s.publishAll = async () => ({ published: [], fresh: false }); s.receiveAll = async () => undefined; // the packs themselves: tests/sharing-*.test.ts
    return { c, s, actor };
  };
  const start = async (v: Awaited<ReturnType<typeof open>>) => {
    const session = await v.s.relaySession(new AbortController().signal), view = await session.view();
    await v.s.relay({ id: "1", action: "relayRotate", data: { confirmations: view.devices.map((d: any) => ({ deviceId: d.deviceId, fingerprint: d.fingerprint })), requireCode: !autoJoin } }, new AbortController().signal);
  };
  const auto = (v: Awaited<ReturnType<typeof open>>) => v.s.relay({ id: "2", action: "relayAuto", data: {} }, new AbortController().signal);
  const role = (c: Conn, u: string) => q(c, `SELECT role FROM role_assignments WHERE user_id='${u}'`)[0]?.role;
  const epochs = async () => Number((await db.query("SELECT count(*)::int AS n FROM public.relay_epoch")).rows[0].n);
  return { db, boss, manager, rep, net, open, start, auto, role, epochs, async close() { for (const c of vaults) c.close(); await db.close(); forgetLabels(); } };
}

test("an Owner's role change reaches the other person's vault with no other action, and several quick ones go out as one signed grid", async () => {
  const w = await workspace();
  try {
    const owner = await w.open(w.boss), rep = await w.open(w.rep); await w.auto(owner); await w.auto(rep); await w.start(owner); await w.auto(rep);
    assert.equal(w.role(rep.c, w.rep.userId), "sales_rep"); let rings = 0; owner.s.onGridChange(() => { rings++; });
    await owner.s.roleSet(w.rep.userId, "Raj", "sales_manager"); await owner.s.roleSet(w.rep.userId, "Raj", "accountant");
    const list = await owner.s.roleSet(w.manager.userId, "Mia", "admin");
    assert.equal(rings, 3, "each confirm asks for a sync soon"); assert.deepEqual([list.sharing.waiting?.count, list.sharing.waiting?.reason], [1, "sending"], "Mia has no computer in the team yet, so only Raj's change is on its way");
    const before = await w.epochs(); assert.equal(await owner.s.relayBackground(true), true); assert.equal(await w.epochs(), before + 1, "one signed grid for the quick changes");
    assert.equal((await owner.s.roleList()).sharing.waiting, null);
    await rep.s.relayBackground(true); assert.equal(w.role(rep.c, w.rep.userId), "accountant"); assert.ok(stored(rep.c).epochs.at(-1)!.packs?.cost, "an Accountant's device holds the cost key");
    await owner.s.roleSet(w.rep.userId, "Raj", "sales_rep"); await owner.s.relayBackground(true); await rep.s.relayBackground(true);
    assert.equal(w.role(rep.c, w.rep.userId), "sales_rep"); assert.equal(stored(rep.c).epochs.at(-1)!.packs?.cost, undefined, "and a Sales Rep's does not");
    const quiet = await w.epochs(); await owner.s.relayBackground(true); assert.equal(await w.epochs(), quiet, "nothing changed: no new keys");
  } finally { await w.close(); }
});

test("a change that cannot go out is kept and said, and goes out by itself later", async () => {
  const w = await workspace();
  try {
    const owner = await w.open(w.boss), rep = await w.open(w.rep); await w.auto(owner); await w.auto(rep); await w.start(owner); await w.auto(rep);
    await owner.s.roleSet(w.rep.userId, "Raj", "accountant"); await owner.s.relayBackground(true); await rep.s.relayBackground(true);
    w.net.down = true; await owner.s.roleSet(w.rep.userId, "Raj", "sales_rep"); await owner.s.relayBackground(true);
    let now = (await owner.s.roleList()).sharing.waiting; assert.deepEqual([now.count, now.people], [1, [w.rep.userId]]); assert.equal(w.role(owner.c, w.rep.userId), "sales_rep");
    assert.equal(now.reason, "offline"); w.net.down = false; await owner.s.relayBackground(true); assert.equal((await owner.s.roleList()).sharing.waiting, null);
    await rep.s.relayBackground(true); assert.equal(w.role(rep.c, w.rep.userId), "sales_rep");
    // A publishing role waits until the server lists the workspace access it needs.
    await owner.s.roleSet(w.rep.userId, "Raj", "pricing_owner"); await owner.s.relayBackground(true); now = (await owner.s.roleList()).sharing.waiting; assert.equal(now.reason, "access");
    await w.db.query("UPDATE public.membership SET role='manager' WHERE user_id=$1::uuid", [w.rep.userId]); await owner.s.relayBackground(true);
    assert.equal((await owner.s.roleList()).sharing.waiting, null); await rep.s.relayBackground(true); assert.equal(w.role(rep.c, w.rep.userId), "pricing_owner");
  } finally { await w.close(); }
});

test("with the code check on, a computer nobody has checked holds a change back, and the Owner is told why", async () => {
  const w = await workspace(false);
  try {
    const owner = await w.open(w.boss), manager = await w.open(w.manager), rep = await w.open(w.rep); await w.auto(owner); await w.auto(manager); await w.start(owner);
    await owner.s.roleSet(w.manager.userId, "Mia", "accountant"); await owner.s.relayBackground(true); assert.equal((await owner.s.roleList()).sharing.waiting, null, "nothing new: it goes out");
    await w.auto(rep); await owner.s.roleSet(w.manager.userId, "Mia", "sales_rep"); await owner.s.relayBackground(true);
    assert.equal((await owner.s.roleList()).sharing.waiting?.reason, "device");
    // The Owner types the new computer's code: that publication carries the waiting change too.
    await w.start(owner); assert.equal((await owner.s.roleList()).sharing.waiting, null); assert.equal(stored(owner.c).epochs.at(-1)!.epoch.v, "2");
    assert.equal((stored(owner.c).epochs.at(-1)!.epoch as { grid: Grid }).grid.people.find(p => p.userId === w.manager.userId)?.role, "sales_rep");
  } finally { await w.close(); }
});

test("an invited role with cost waits for the Owner's confirmation on every path; one without cost applies by itself", async () => {
  const w = await workspace();
  try {
    const owner = await w.open(w.boss), manager = await w.open(w.manager), rep = await w.open(w.rep);
    await w.db.query("UPDATE public.membership SET rebatehq_role_hint='sales_manager' WHERE user_id=$1::uuid", [w.manager.userId]);
    await w.auto(owner); await w.auto(manager); await w.start(owner); await w.auto(manager);
    // Keys published by hand: the Owner saw the computer's code, not the role, so the server's label still gives no cost.
    assert.equal(w.role(manager.c, w.manager.userId), "sales_rep"); assert.equal(stored(manager.c).epochs.at(-1)!.packs?.cost, undefined); assert.deepEqual((await owner.s.roleList()).sharing.defaulted, [w.manager.userId]);
    await owner.s.roleSet(w.manager.userId, "Mia", "sales_manager"); await owner.s.relayBackground(true); await manager.s.relayBackground(true);
    assert.equal(w.role(manager.c, w.manager.userId), "sales_manager"); assert.ok(stored(manager.c).epochs.at(-1)!.packs?.cost);
    await w.db.query("UPDATE public.membership SET role='analyst',rebatehq_role_hint='accountant' WHERE user_id=$1::uuid", [w.rep.userId]);
    await w.auto(rep); owner.s.autoRotateAt = 0; assert.equal(await owner.s.relayBackground(true), true); await w.auto(rep);
    assert.equal(w.role(rep.c, w.rep.userId), "sales_rep", "the server's label alone gives no cost"); assert.equal(stored(rep.c).epochs.at(-1)!.packs?.cost, undefined);
    assert.deepEqual((await owner.s.roleList()).sharing.defaulted, [w.rep.userId]);
    await owner.s.roleSet(w.rep.userId, "Raj", "accountant"); assert.deepEqual((await owner.s.roleList()).sharing.defaulted, []);
    await owner.s.relayBackground(true); await rep.s.relayBackground(true); assert.equal(w.role(rep.c, w.rep.userId), "accountant");
  } finally { await w.close(); }
});

test("saving a sharing session never brings back a change that was already sent, nor drops one confirmed meanwhile", async () => {
  const w = await workspace();
  try {
    const owner = await w.open(w.boss), rep = await w.open(w.rep); await w.auto(owner); await w.auto(rep); await w.start(owner);
    await owner.s.roleSet(w.rep.userId, "Raj", "accountant");
    const session = await owner.s.relaySession(new AbortController().signal); // opened while the change waits, and saves again after it was sent
    const build = await owner.s.gridBuilder(), view = await session.view();
    await session.rotate(view.devices.map((d: any) => ({ deviceId: d.deviceId, fingerprint: d.fingerprint })), build.build); await owner.s.gridChangesDone(build.done().changes);
    await session.packForget(); assert.equal(stored(owner.c).gridChanges, undefined, "the sent change stays gone");
    await owner.s.roleSet(w.rep.userId, "Raj", "admin"); await session.packForget(); assert.equal(stored(owner.c).gridChanges?.length, 1, "the new one stays");
  } finally { await w.close(); }
});

test("a draft from an earlier version is offered for review and never sent by itself", async () => {
  const w = await workspace();
  try {
    const owner = await w.open(w.boss), rep = await w.open(w.rep); await w.auto(owner); await w.auto(rep); await w.start(owner);
    const state = stored(owner.c), signed = (state.epochs.at(-1)!.epoch as { grid: Grid }).grid, { gridBody } = await import("../lib/relay/crypto");
    const draft: Grid = { ...signed, people: signed.people.map(p => p.userId === w.rep.userId ? { ...p, role: "accountant" as RoleId } : p) };
    owner.c.query(`UPDATE relay_state SET payload='${JSON.stringify({ ...state, gridDraft: draft, gridDraftBase: JSON.stringify(gridBody(signed)) }).replace(/'/g, "''")}'`);
    const before = await w.epochs(); await owner.s.relayBackground(true); assert.equal(await w.epochs(), before);
    assert.equal((await owner.s.roleList()).sharing.oldDraft, true); const shown = await owner.s.shareGrid(); assert.equal(shown.waiting, null); assert.equal(shown.grid.people.find((p: any) => p.userId === w.rep.userId).role, "sales_rep");
    const saved = await owner.s.shareGridSave(shown.oldDraft); assert.equal(saved.oldDraft, null); assert.equal(saved.waiting.count, 1);
    await owner.s.relayBackground(true); assert.equal((await owner.s.shareGrid()).signed.people.find((p: any) => p.userId === w.rep.userId).role, "accountant");
    await assert.rejects(owner.s.shareGridSave({ ...(await owner.s.shareGrid()).signed, people: signed.people.map(p => p.userId === w.boss.userId ? { ...p, role: "sales_rep" } : p) }), /cannot be saved/);
  } finally { await w.close(); }
});

test("naming a Pricing Owner on a shared workspace is part of the signed grid, so it is not undone by the next sync", async () => {
  const w = await workspace();
  try {
    const owner = await w.open(w.boss), manager = await w.open(w.manager); await w.auto(owner); await w.auto(manager); await w.start(owner);
    await owner.s.pricingOwner("Olive", w.boss.userId); await owner.s.relayBackground(true);
    assert.equal(q(owner.c, "SELECT owner_id FROM pricing_settings")[0].owner_id, w.boss.userId);
    assert.equal((stored(owner.c).epochs.at(-1)!.epoch as { grid: Grid }).grid.namedOwner, w.boss.userId);
  } finally { await w.close(); }
});

const text = (c: Conn, sql: string) => q(c, sql).map(r => Object.values(r).map(v => v === null ? "-" : String(v)).join("|"));
/** A receiving seat with a cost copy from the team beside its own data. */
async function receiver(known = true) {
  const c = await vault(), me = randomUUID(), s = service(c, me);
  c.query("INSERT INTO products(product_id,description,current_cost,source_id) VALUES('P-1','team item',700,'shared:items'),('P-2','own item',250,'own')");
  c.query("INSERT INTO vendor_costs(id,vendor,product_id,cost,effective_date,source_file,source_id) VALUES('v1','Acme','P-1',700,DATE '2026-01-01','shared','shared:cost'),('v2','Own','P-2',250,DATE '2026-01-01','own.csv','own')");
  c.query("INSERT INTO cost_basis_settings VALUES('ALL','replacement')");
  c.query("INSERT INTO price_guardrails(id,scope,start,target,floor,tier,category,floor_from_cost) VALUES('shared-1','unit_price',1200,1000,800,'T1','Valves',true),('own-1','unit_price',1200,1000,900,'T2','Valves',false)");
  c.query(`INSERT INTO role_assignments VALUES('${me}','Raj','sales_rep','relay','2026-01-01')`);
  for (const p of ["cost", "cost_floors"]) c.query(`INSERT INTO shared_books VALUES('${p}','3','pub','Priya','2026-01-01','2026-01-01','relay',1,'h',NULL)`);
  if (known) {
    c.query("INSERT INTO shared_pack_rows VALUES('cost',0,'[\"P-1\",\"0\"]','[\"P-1\",\"700\"]'),('cost_floors',0,'[\"T1\",\"Valves\",\"0\"]','[\"T1\",\"Valves\",\"800\"]')");
    const e = s.engine, rows = toRows("cost", await readPack(e, "cost")); assert.ok(rows[0].has('["P-1","0"]'), "the key format the removal reads"); assert.equal(PACKS.cost.parts[0].key[0], "product_id");
  }
  const forgot: string[] = [], session = { isPublisher: () => false, heldPacks: () => ["items", "book"], packHeadsNow: async () => null, packReset: (p: string) => { forgot.push(p); }, packForget: async () => undefined, packReceive: async () => null };
  return { c, s, session, forgot };
}

test("a lowered role deletes the cost the team had sent, and keeps the vault's own", async () => {
  const { c, s, session, forgot } = await receiver();
  try {
    await s.receiveAll(session, { devices: [] }, true);
    assert.deepEqual(text(c, "SELECT product_id,current_cost FROM products ORDER BY 1"), ["P-1|-", "P-2|250"]);
    assert.deepEqual(text(c, "SELECT id FROM vendor_costs"), ["v2"]); assert.deepEqual(text(c, "SELECT * FROM cost_basis_settings"), []);
    assert.deepEqual(text(c, "SELECT floor,floor_from_cost FROM price_guardrails ORDER BY tier"), ["1000|false", "900|false"], "the real floor is not left behind without its flag");
    assert.deepEqual(text(c, "SELECT count(*) FROM shared_pack_rows"), ["0"]); assert.deepEqual(text(c, "SELECT count(*) FROM shared_books"), ["0"]);
    assert.deepEqual(forgot, ["cost", "cost_floors"], "a later role with cost starts from a full copy");
    assert.equal(text(c, "SELECT action FROM audit_log").filter(a => a === "share.cost_removed").length, 2);
    const audits = text(c, "SELECT count(*) FROM audit_log"); await s.receiveAll(session, { devices: [] }, true); assert.deepEqual(text(c, "SELECT count(*) FROM audit_log"), audits, "once");
  } finally { c.close(); }
});

test("a seat lowered before this version, whose list of received costs is gone, has every item cost cleared", async () => {
  const { c, s, session } = await receiver(false);
  try { await s.receiveAll(session, { devices: [] }, true); assert.deepEqual(text(c, "SELECT product_id,current_cost FROM products ORDER BY 1"), ["P-1|-", "P-2|-"]); assert.deepEqual(text(c, "SELECT id FROM vendor_costs"), ["v2"]); }
  finally { c.close(); }
});

test("a publisher whose role is lowered keeps the cost they imported themselves; the role hides it", async () => {
  const { c, s, session } = await receiver();
  try {
    c.query("DELETE FROM shared_books"); await s.receiveAll(session, { devices: [] }, true);
    assert.deepEqual(text(c, "SELECT product_id,current_cost FROM products ORDER BY 1"), ["P-1|700", "P-2|250"]); assert.deepEqual(text(c, "SELECT count(*) FROM shared_pack_rows"), ["0"]);
    assert.equal((await s.access()).caps.includes("cost"), false);
  } finally { c.close(); }
});

test("the worker sends quick changes together, two seconds after the last and at most five after the first", () => {
  const worker = readFileSync("lib/vault/worker.ts", "utf8");
  assert.match(worker, /service\.onGridChange\(/); assert.match(worker, /changeBy = now \+ 5000/); assert.match(worker, /Math\.min\(2000, changeBy - now\)/);
});

test("PR 1.5: a role confirmed before the person is in the signed grid goes out with their first grid, and is not dropped", async () => {
  const w = await workspace();
  try {
    const owner = await w.open(w.boss), rep = await w.open(w.rep); await w.auto(owner); await w.start(owner);
    await owner.s.gridChange([{ kind: "role", userId: w.rep.userId, role: "accountant" }]); // Raj has no device in the team yet
    await owner.s.relayBackground(true); assert.equal(stored(owner.c).gridChanges?.length, 1, "it waits for the person");
    await w.auto(rep); assert.equal(await owner.s.relayBackground(true), true);
    const grid = stored(owner.c).epochs.at(-1)!.epoch as any; assert.equal(grid.grid.people.find((p: any) => p.userId === w.rep.userId).role, "accountant"); assert.equal(stored(owner.c).gridChanges?.length ?? 0, 0);
  } finally { await w.close(); }
});
