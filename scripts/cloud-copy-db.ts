// Local browser test only: the production vault-copy handler, SQL, row-level security and Storage rules on PGlite, answered to a real page.
import { randomUUID } from 'node:crypto';
import { testDatabase } from '../tests/helpers/database';
import { asRelay, relayFixture } from '../tests/helpers/relay-fixtures';
import { signIns } from '../tests/helpers/vault-device';
import { vaultSyncGet, vaultSyncPost, type SyncDeps } from '../lib/vault-sync/api';
import { BUCKET } from '../lib/vault-sync/limits';
type Actor = { tenantId: string; userId: string; deviceId: string };

export async function cloudCopyDatabase(storageUrl: string) {
  const db: any = await testDatabase(), owner = (await relayFixture(db)).actors[0].actor as Actor, signs = signIns(db), bytes = new Map<string, Buffer>(); let tail: Promise<unknown> = Promise.resolve();
  const serial = <T>(work: () => Promise<T>): Promise<T> => { const p = tail.then(work, work); tail = p.catch(() => undefined); return p; };
  const asPerson = async (a: Actor, sql: string, args: unknown[]) => { await db.exec('BEGIN'); try { await db.query("SELECT set_config('request.jwt.claim.sub',$1::text,true),set_config('request.jwt.claims',$2::text,true)", [a.userId, JSON.stringify({ sub: a.userId, role: 'authenticated', session_id: signs.id(a) })]); await db.exec('SET LOCAL ROLE authenticated'); const r = await db.query(sql, args); await db.exec('COMMIT'); return r.rows; } catch (e) { await db.exec('ROLLBACK'); throw e; } };
  /** VAULT_SYNC_ENABLED, as the handler sees it. */
  const on = { value: true };
  const deps = (a: Actor): SyncDeps => ({ enabled: () => on.value, context: async () => ({ tenantId: a.tenantId, userId: a.userId, impersonated: false, sessionId: signs.id(a) }), database: async (_, work) => asRelay(db, a, () => work(db)), limit: async () => true, token: async () => ({ url: storageUrl, apikey: 'local-harness', token: 'local-' + a.userId, expiresAt: new Date(Date.now() + 3600_000).toISOString() }) });
  return { owner, bytes, on, close: () => db.close(), query: (sql: string, args?: unknown[]) => serial<any>(() => db.query(sql, args)), signIn: (a: Actor) => serial(() => signs.on(a)),
    /** Another browser of the same person: registered with the licence, not approved yet. */
    another: () => serial(async () => { const a = { ...owner, deviceId: randomUUID() }; await db.query("INSERT INTO public.licence_device(id,tenant_id,user_id,status) VALUES($1::uuid,$2::uuid,$3::uuid,'pending')", [a.deviceId, a.tenantId, a.userId]); return a; }),
    handle: (a: Actor, method: string, url: string, body: string | null) => serial(async () => { const action = new URL(url).pathname.split('/').pop()!, r = method === 'GET' ? await vaultSyncGet(new Request(url), action, deps(a)) : await vaultSyncPost(new Request(url, { method, body }), action, deps(a)); return { status: r.status, body: await r.text() }; }),
    storage: (a: Actor, method: string, path: string, body: Buffer | null) => serial(async () => {
      const no = (status: number, text: string) => ({ status: 400, body: Buffer.from(JSON.stringify({ statusCode: String(status), error: text })) });
      if (method === 'POST') { if (bytes.has(path)) return no(409, 'Duplicate'); try { await asPerson(a, 'INSERT INTO storage.objects(bucket_id,name,metadata) VALUES($1,$2,$3::jsonb)', [BUCKET, path, JSON.stringify({ size: body!.length })]); } catch { return no(403, 'refused'); } bytes.set(path, Buffer.from(body!)); return { status: 200, body: Buffer.from('{}') }; }
      if (method === 'DELETE') { for (const r of await asPerson(a, 'DELETE FROM storage.objects WHERE bucket_id=$1 AND name=ANY($2::text[]) RETURNING name', [BUCKET, JSON.parse(String(body)).prefixes])) bytes.delete(r.name); return { status: 200, body: Buffer.from('[]') }; }
      const seen = await asPerson(a, 'SELECT name FROM storage.objects WHERE bucket_id=$1 AND name=$2', [BUCKET, path]); return seen.length ? { status: 200, body: bytes.get(path)! } : no(404, 'not_found');
    }) };
}
