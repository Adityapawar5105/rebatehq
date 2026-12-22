// An Owner, a Manager and a new person whose computer waits for approval: real vault services on the real relay store (PGlite), with
// the app stopped at a named step (PR 1.5). Shared by two test files, so each stays well inside the runner's time limit.
import { testDatabase } from "./database";
import { relayFixture, asRelay } from "./relay-fixtures";
import { duckdbConnection, rows as q } from "./duckdb-node";
import { removeMember } from "../../lib/team-admin";
import { forgetWaitingReady, relayDeviceState, relayDirectory, relayPage, relayPost, relayWaiting } from "../../lib/relay/store";
import { RelaySession, emptyRelay, type RelayState } from "../../lib/relay/session";
import { fingerprint, generateIdentity } from "../../lib/relay/crypto";
import { VaultService } from "../../lib/vault/service";
import { schemaSql, SCHEMA_VERSION } from "../../lib/vault/schema";
import { forgetLabels } from "../../lib/member-labels";

type Conn = Awaited<ReturnType<typeof duckdbConnection>>;
type Service = Record<string, any>;
export const signal = () => new AbortController().signal, stopped = new Error("the app was closed");
export const stored = (c: Conn): RelayState => { const r = q(c, "SELECT payload FROM relay_state"); return r.length ? JSON.parse(String(r[0].payload)) : emptyRelay(); };
let n = 0;

/** An Owner, a Manager and a new person (Raj) whose computer waits for approval, with its key registered. */
export async function workspace(without: readonly string[] = []) {
  forgetLabels(); forgetWaitingReady(); const db: any = await testDatabase(undefined, without), f = await relayFixture(db), vaults: Conn[] = [], calls: string[] = [];
  const [boss, manager, rep] = f.actors.map(a => a.actor), stop = { at: "" };
  const step = (name: string) => { calls.push(name); if (stop.at === name) { stop.at = ""; throw stopped; } };
  await db.query("UPDATE public.licence_device SET status='pending' WHERE id=$1", [rep.deviceId]);
  const open = async (actor: typeof boss) => {
    const c = await duckdbConnection(), name = `approve_${process.pid}_${n++}`; vaults.push(c); c.query(`ATTACH ':memory:' AS ${name}; USE ${name};`); c.query(schemaSql(SCHEMA_VERSION));
    c.query(`INSERT INTO vault_meta(id,schema_version,tier,scope,audit_tip,audit_count,pricing_revision) VALUES(1,${SCHEMA_VERSION},'professional','unit','tip',0,0)`);
    const s = new VaultService(() => undefined) as unknown as Service, call = <T>(work: () => Promise<T>) => asRelay(db, actor, work);
    s.engine = { conn: { query: async (sql: string) => c.query(sql) } }; s.identity = { userId: actor.userId, tenantId: actor.tenantId };
    s.licence = { tier: "professional", assert() {}, guard() {}, whileWaiting: (work: () => Promise<unknown>) => work(), view: () => null, claims: { tier: "professional" }, writable: true };
    s.writable = async () => s.engine; s.save = async () => undefined; s.touch = () => undefined; s.relayListen = () => undefined; s.relayOn = true;
    s.publishAll = async () => ({ published: [], fresh: false }); s.receiveAll = async () => undefined;
    s.relaySession = async (sig: AbortSignal) => new RelaySession(actor, stored(c), {
      directory: (hints?: boolean) => call(() => relayDirectory(db, actor, hints)), page: (a, e) => call(() => relayPage(db, actor, a, e)), waiting: () => call(() => relayWaiting(db, actor)),
      post: async v => { step("before " + v.action); await call(() => relayPost(db, actor, v)); step("after " + v.action); },
      deviceState: () => call(() => relayDeviceState(db, actor)), setName: async () => undefined,
      // The two routes the worker calls, as the server runs them: row-level security lets an Owner only.
      setDevice: async (id, status) => { step("before device"); await call(async () => { const r = await db.query("UPDATE public.licence_device SET status=$2 WHERE id=$1::uuid", [id, status]); if (!r.affectedRows) throw new Error("refused"); }); step("after device"); },
      removeMember: async id => { calls.push("removed " + id); await call(() => removeMember(db, { tenantId: actor.tenantId, userId: actor.userId, actorId: actor.userId } as never, id)); },
    }, s.relaySaver(), sig);
    s.deviceCode = async () => fingerprint(stored(c).identity!.device); // what the waiting screen shows
    return { c, s, actor };
  };
  const auto = (v: Awaited<ReturnType<typeof open>>) => v.s.relay({ id: "2", action: "relayAuto", data: {} }, signal());
  const start = async (v: Awaited<ReturnType<typeof open>>, requireCode = false) => { await auto(v); const view = await (await v.s.relaySession(signal())).view(); await v.s.relay({ id: "1", action: "relayRotate", data: { confirmations: view.devices.map((d: any) => ({ deviceId: d.deviceId, fingerprint: d.fingerprint })), requireCode } }, signal()); };
  /** The waiting computer registers its key, as it does when its vault is set up. */
  const setUp = async (v: Awaited<ReturnType<typeof open>>) => { const identity = await generateIdentity(v.actor.tenantId, v.actor.userId, v.actor.deviceId); await asRelay(db, v.actor, () => relayPost(db, v.actor, { action: "register", device: identity.device })); await v.s.relaySaver()({ ...emptyRelay(), identity }, "test"); };
  const status = async (id: string) => (await db.query("SELECT status FROM public.licence_device WHERE id=$1", [id])).rows[0].status as string;
  const latest = async () => (await db.query("SELECT device_ids,grid FROM public.relay_epoch ORDER BY epoch_number DESC LIMIT 1")).rows[0] as { device_ids: string[]; grid: any } | undefined;
  const role = async () => (await latest())?.grid.people.find((p: any) => p.userId === rep.userId)?.role;
  return { db, boss, manager, rep, open, auto, start, setUp, status, latest, role, calls, stop, async close() { for (const c of vaults) c.close(); await db.close(); forgetLabels(); forgetWaitingReady(); } };
}
type W = Awaited<ReturnType<typeof workspace>>;
export const ask = (w: W, row: any, role: string | null = "accountant") => ({ deviceId: w.rep.deviceId, userId: w.rep.userId, role, code: row?.code ?? null });
/** The message reference hidden in a refusal (lib/i18n/core.ts writes its key in invisible tag characters). */
export const refusedWith = (key: string) => (e: any) => e.code === "DEVICE" && [...String(e.message)].map(c => { const p = c.codePointAt(0)!; return p >= 0xe0000 ? String.fromCharCode(p - 0xe0000) : ""; }).join("").includes("devices." + key);
