import { randomBytes, randomUUID } from 'node:crypto';
import { testDatabase } from './database';
import { asRelay, relayFixture } from './relay-fixtures';
import { signIns } from './vault-device';
import { vaultSyncGet, vaultSyncPost, type SyncDeps } from '../../lib/vault-sync/api';
import { BUCKET, PIECE_BYTES } from '../../lib/vault-sync/limits';
import { HeadSchema } from '../../lib/vault-sync/protocol';
import { EMPTY_RECORD, type CloudRecord, type RecordStore } from '../../lib/vault-sync/record';
import { SyncError, upload, type Snapshot, type SyncTransport, type UploadDeps } from '../../lib/vault-sync/upload';

export type Actor = { tenantId: string; userId: string; deviceId: string };
type Call = keyof SyncTransport;
/** One person's computers against the real handler, the real SQL and the Storage rules. `on` sees every call before it is made and may break it. */
export async function cloud() {
  const db: any = await testDatabase(), { actors } = await relayFixture(db), [owner, manager, rep] = actors.map(a => a.actor) as Actor[], signs = signIns(db), bytes = new Map<string, Uint8Array<ArrayBuffer>>();
  await signs.on(owner);
  const addComputer = async (who: Actor = owner) => { const a = { ...who, deviceId: randomUUID() }; await db.query("INSERT INTO public.licence_device(id,tenant_id,user_id,status) VALUES($1::uuid,$2::uuid,$3::uuid,'pending')", [a.deviceId, a.tenantId, a.userId]); await db.query("UPDATE public.licence_device SET status='active' WHERE id=$1::uuid", [a.deviceId]); await signs.on(a); return a; };
  const storage = async (a: Actor, sql: string, args: unknown[]) => { await db.exec('BEGIN'); try { await db.query("SELECT set_config('request.jwt.claim.sub',$1::text,true),set_config('request.jwt.claims',$2::text,true)", [a.userId, JSON.stringify({ sub: a.userId, role: 'authenticated', session_id: signs.id(a) })]); await db.exec('SET LOCAL ROLE authenticated'); const r = await db.query(sql, args); await db.exec('COMMIT'); return r.rows; } catch (e) { await db.exec('ROLLBACK'); throw e; } };
  let turn: Promise<unknown> = Promise.resolve(); // one connection, as PGlite has
  const alone = <T>(work: () => Promise<T>): Promise<T> => { const p = turn.then(work, work); turn = p.catch(() => undefined); return p; };

  /** A computer: its record, and a transport that can fail before the server hears of a call or after it has answered. */
  function computer(a: Actor) {
    const calls: string[] = []; let record: CloudRecord = structuredClone(EMPTY_RECORD);
    const faults = { before: (_: Call, __: number): unknown => undefined, after: (_: Call, __: number): unknown => undefined }, seen: Partial<Record<Call, number>> = {};
    const deps: SyncDeps = { enabled: () => true, context: async () => ({ tenantId: a.tenantId, userId: a.userId, impersonated: false, sessionId: signs.id(a) }), database: async (_, work) => asRelay(db, a, () => work(db)), limit: async () => true, token: async () => null };
    const answer = async (r: Response) => { const body = await r.json(); if (!r.ok) throw new SyncError(body.code ?? 'NETWORK'); return body; };
    const get = (action: string, q: Record<string, string> = {}) => vaultSyncGet(new Request(`https://a.test/api/vault-sync/${action}?${new URLSearchParams({ device: a.deviceId, ...q })}`), action, deps).then(answer);
    const post = (action: string, body: object) => vaultSyncPost(new Request('https://a.test/api/vault-sync/' + action, { method: 'POST', body: JSON.stringify({ deviceId: a.deviceId, ...body }) }), action, deps).then(answer);
    const rule = (e: any): never => { throw e?.code === '42501' ? new SyncError('ACCESS') : e; };
    const raw: SyncTransport = {
      head: async () => HeadSchema.parse(await get('head')), share: async version => new Uint8Array(Buffer.from((await get('share', { version })).share, 'base64')),
      begin: async (expected, chunks, size) => (await post('begin', { expected, chunks, bytes: size })).version, advance: async (version, expected, manifestHash) => (await post('advance', { version, expected, manifestHash })).sequence, tidy: async () => (await post('tidy', {})).left, drop: async all => (await post('drop', { all })).dropped,
      async put(path, b) { await storage(a, "SELECT 1 AS ok", []); if (bytes.has(path) && (await storage(a, "SELECT rebatehq_storage.vault_sync_allowed($1,'write') AS ok", [path]))[0].ok) throw new SyncError('EXISTS'); await storage(a, 'INSERT INTO storage.objects(bucket_id,name,metadata) VALUES($1,$2,$3::jsonb)', [BUCKET, path, JSON.stringify({ size: b.length })]).catch(rule); bytes.set(path, b); },
      async get(path) { if (!(await storage(a, 'SELECT name FROM storage.objects WHERE bucket_id=$1 AND name=$2', [BUCKET, path])).length) throw new SyncError('MISSING'); return bytes.get(path)!; },
      async remove(paths) { for (const r of await storage(a, 'DELETE FROM storage.objects WHERE bucket_id=$1 AND name=ANY($2::text[]) RETURNING name', [BUCKET, paths])) bytes.delete(r.name); },
    };
    const transport = Object.fromEntries((Object.keys(raw) as Call[]).map(name => [name, (...args: never[]) => alone(async () => {
      const n = seen[name] = (seen[name] ?? 0) + 1; calls.push(name); await faults.before(name, n); const r = await (raw[name] as (...x: never[]) => Promise<unknown>)(...args); await faults.after(name, n); return r;
    })])) as unknown as SyncTransport;
    const store: RecordStore = { read: async () => structuredClone(record), update: async change => structuredClone(record = change(structuredClone(record))) };
    return { a, calls, faults, seen, transport, store, record: () => record, forget: () => { record = structuredClone(EMPTY_RECORD); }, count: (name: Call) => calls.filter(c => c === name).length,
      send: (s: Snapshot, over: Partial<UploadDeps> = {}) => upload(s, { transport, record: store, scope: 'scope', tenantId: a.tenantId, userId: a.userId, signal: new AbortController().signal, wait: async () => undefined, ...over }) };
  }
  return { db, signs, owner, manager, rep, addComputer, computer, bytes, storage, close: () => db.close() };
}
let saved = 0;
/** A saved vault: random bytes, as the encrypted file is. Two whole pieces and a bit unless said otherwise. */
export function snapshot(size = 2 * PIECE_BYTES + 100): Snapshot & { bytes: Uint8Array } { const b = new Uint8Array(size); for (let i = 0; i < size; i += 65536) b.set(randomBytes(Math.min(65536, size - i)), i); const generation = String(++saved); return { name: `snapshot-${randomUUID()}.enc`, generation, file: new Blob([b]), bytes: b }; }
export const dropped = () => { throw new SyncError('NETWORK'); };
