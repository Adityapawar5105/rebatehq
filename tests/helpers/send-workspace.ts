// Real vault services of three people on the real relay store (PGlite), for the automatic-sending tests (PR 1.4). The chunk store
// is a map, so a test can damage a stored chunk. Shared by two test files, so each stays well inside the runner's time limit.
import { testDatabase } from "./database";
import { relayFixture, asRelay } from "./relay-fixtures";
import { duckdbConnection, rows as q } from "./duckdb-node";
import { relayPost, relayPage, relayPackPage, relayPackHeads, relayDirectory } from "../../lib/relay/store";
import { RelaySession, emptyRelay, type RelayState } from "../../lib/relay/session";
import { RelayError, type Grid } from "../../lib/relay/protocol";
import { RECOMMENDED, type RoleId } from "../../lib/sharing/catalog";
import { ROLE_IDS, SCHEMA_VERSION, schemaSql, TABLES } from "../../lib/vault/schema";
import { VaultService } from "../../lib/vault/service";

import { randomUUID } from "node:crypto";
type Conn = Awaited<ReturnType<typeof duckdbConnection>>;
export type Service = Record<string, any>; // private members are the point here
let serial = 0;
async function vault(): Promise<Conn> {
  const c = await duckdbConnection(), name = `send_${process.pid}_${++serial}`; c.query(`ATTACH ':memory:' AS ${name}; USE ${name};`); c.query(schemaSql(SCHEMA_VERSION));
  c.query(`INSERT INTO vault_meta(id,schema_version,tier,scope,audit_tip,audit_count,pricing_revision) VALUES(1,${SCHEMA_VERSION},'professional','unit','tip',0,0)`); return c;
}
function service(c: Conn, userId: string, tenantId: string, device: string) {
  const s = new VaultService(() => undefined) as unknown as Service; let saves = 0;
  s.engine = { conn: { query: async (sql: string) => c.query(sql) }, warm: "writable" }; s.identity = { userId, tenantId };
  s.licence = { tier: "professional", assert() {}, guard() {}, view: () => null, claims: { tier: "professional", device }, writable: true };
  s.save = async () => { if (s.dirty) { saves++; s.dirty = false; } return undefined as never; }; s.saves = () => saves;
  s.touch = () => ({ ok: true }) as never; s.relayListen = () => undefined; return s;
}
export const stored = (c: Conn): RelayState => { const r = q(c, "SELECT payload FROM relay_state"); return r.length ? JSON.parse(String(r[0].payload)) : emptyRelay(); };
export async function workspace(roles: [RoleId, RoleId, RoleId]) {
  const db: any = await testDatabase(), { tenantId, actors } = await relayFixture(db), objects = new Map<string, Uint8Array>(), puts: string[] = [], bodies: unknown[] = [], vaults: Conn[] = [], net = { down: false };
  // A second Owner has an Owner's workspace access, as the server requires.
  for (const [i, r] of roles.entries()) if (r === "owner") await db.query("UPDATE public.membership SET role='owner' WHERE tenant_id=$1::uuid AND user_id=$2::uuid", [tenantId, actors[i].actor.userId]);
  const signed = (users: string[], prev: Grid | null): Grid => prev ?? { v: "1", namedOwner: null, autoJoin: true, people: users.map(u => ({ userId: u, role: roles[actors.findIndex(a => a.actor.userId === u)], extras: [] })), ticks: ROLE_IDS.map(r => [r, [...RECOMMENDED[r]]]) as Grid["ticks"] };
  const open = async (i: number, actor = actors[i].actor, from?: Conn) => {
    const c = await vault(), s = service(c, actor.userId, actor.tenantId, actor.deviceId); vaults.push(c);
    if (from) for (const t of TABLES) { c.query(`DELETE FROM ${t}`); const r = q(from, `SELECT current_database() AS d`)[0].d; c.query(`INSERT INTO ${t} SELECT * FROM ${r}.main.${t}`); }
    else c.query(`INSERT INTO role_assignments VALUES('${actor.userId}','Person ${i}','${roles[i]}','x','2026-01-01')`);
    const session = (signal = new AbortController().signal) => {
      const call = <T>(work: () => Promise<T>) => { signal.throwIfAborted(); if (net.down) throw new RelayError("NETWORK", "offline"); return asRelay(db, actor, work); }, signer = (v: any) => v.action === "epoch" ? { ...actor, deviceId: v.epoch.signerDevice } : actor;
      return new RelaySession(actor, stored(c), { directory: h => call(() => relayDirectory(db, actor, h)), page: (a, e) => call(() => relayPage(db, actor, a, e)), packHeads: () => call(() => relayPackHeads(db, actor)), packPage: (p, a) => call(() => relayPackPage(db, actor, p, a, true)), post: async v => { bodies.push(v); const by = signer(v); signal.throwIfAborted(); if (net.down) throw new RelayError("NETWORK", "offline"); await asRelay(db, by, () => relayPost(db, by, v)); },
        chunks: { async put(path, bytes) { await call(async () => { objects.set(path, new Uint8Array(bytes)); puts.push(path.split("/")[1]); }); }, async get(path) { return call(async () => { const b = objects.get(path); if (!b) throw new RelayError("MISSING", "missing"); return b; }); } } }, s.relaySaver(), signal);
    };
    s.relaySession = async (signal: AbortSignal) => session(signal);
    const sync = async () => { const x = session(); await x.sync(); await s.receiveAll(x, undefined, true); };
    return { c, s, actor, session, sync, price: () => q(c, "SELECT price::VARCHAR AS p FROM price_matrix WHERE id='m1' OR product_id='P1'")[0]?.p, tick: () => { s.lastBackground = 0; return s.relayBackground(); } };
  };
  const people = [await open(0), await open(1), await open(2)];
  for (const p of people) await p.session().register();
  people[0].c.query(`INSERT INTO products(product_id,description,category,uom,current_cost,list_price,notes,barcode) VALUES('P1','Ball valve','Valves','EA',4321,12000,NULL,NULL),('P2','Gate valve','Valves','EA',4000,9000,NULL,NULL),('P3','Tee','Fittings','EA',100,400,NULL,NULL),('P4','Cap','Fittings','EA',100,300,NULL,NULL),('P5','Union','Fittings','EA',200,700,NULL,NULL);
INSERT INTO price_matrix(id,product_id,category,customer_id,tier,qty_break,price,valid_from,valid_to) VALUES ${["P1", "P2", "P3", "P4", "P5"].map((p, i) => `('m${i + 1}','${p}','Valves',NULL,'T01',0,10500,'2025-01-01',NULL)`).join(",")};`);
  const first = people[0].session(), view = await first.view(), root = await first.rotate(view.devices.map(d => ({ deviceId: d.deviceId, fingerprint: d.fingerprint })), signed);
  await people[0].s.publishAll(first, true); for (const p of people.slice(1)) { await p.session().join(root.fingerprint); }
  const versions = async (pack: string) => (await db.query("SELECT version::int AS v,kind,sender_device::text AS d FROM public.relay_pack_version WHERE pack=$1 ORDER BY version", [pack])).rows as { v: number; kind: string; d: string }[];
  /** Someone edits the price, as a governed write does. */
  const edit = async (p: typeof people[number], price: number) => { p.c.query(`UPDATE price_matrix SET price=${price} WHERE id='m1'`); await p.s.sharedChanged(); };
  /** A copy of this person's vault as it is now, for `restore`. */
  const backup = async (p: typeof people[number]) => { const c = await vault(); vaults.push(c); const d = q(p.c, "SELECT current_database() AS d")[0].d; for (const t of TABLES) { c.query(`DELETE FROM ${t}`); c.query(`INSERT INTO ${t} SELECT * FROM ${d}.main.${t}`); } return c; };
  /** That copy opened on another, approved computer of person `i`, up to where the restore hands over to sharing (moveSharing in backupRestore). */
  const restore = async (i: number, from: Conn) => { const actor = { ...actors[i].actor, deviceId: randomUUID() }; await db.query("INSERT INTO licence_device(id,tenant_id,user_id,status) VALUES($1,$2,$3,'pending')", [actor.deviceId, tenantId, actor.userId]); await db.query("UPDATE licence_device SET status='active' WHERE id=$1", [actor.deviceId]);
    const p = await open(i, actor, from); await p.s.moveSharing(); return p; };
  /** Person `p`'s computer takes over the vault that another computer of theirs saved, up to where the replacement hands over to sharing. */
  const takeOver = async (p: typeof people[number], from: Conn) => { const mine = stored(p.c), d = q(from, "SELECT current_database() AS d")[0].d; for (const t of TABLES) { p.c.query(`DELETE FROM ${t}`); p.c.query(`INSERT INTO ${t} SELECT * FROM ${d}.main.${t}`); } p.s.missing.clear(); p.s.accessCache = null; await p.s.moveSharing(mine); };
  /** Damages the chunk of a pack's newest version on the server. */
  const damage = async (pack: string) => { const id = (await db.query("SELECT id::text FROM public.relay_pack_version WHERE pack=$1 ORDER BY version DESC LIMIT 1", [pack])).rows[0].id; for (const [k, b] of objects) if (k.includes(id)) { const x = new Uint8Array(b); x[40] ^= 1; objects.set(k, x); } };
  return { db, tenantId, people, versions, edit, backup, restore, takeOver, damage, objects, puts, bodies, net, async close() { for (const c of vaults) c.close(); await db.close(); } };
}
/** The waiting send is due now. */
export const due = (s: Service) => { s.publishDueAt = Math.min(s.publishDueAt, Date.now()); };
