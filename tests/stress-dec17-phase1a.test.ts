// Stress test of 17 Dec 2026, Phase 1a: S8 and S23 (bad input), S9 (no Sales Rep as Pricing Owner). What the person sent is answered with a 4xx and a plain message,
// never a 500: bad input is 400, a duplicate, a row in use or a simultaneous change is 409.
import test from 'node:test';
import assert from 'node:assert/strict';
import ts from 'typescript';
import { readFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { testDatabase } from './helpers/database';
import { testIdentity } from './helpers/signed-context';
import { HttpError, errorResponse } from '../lib/authz';
import { readJsonLimited } from '../lib/request';
import { msg } from '../lib/i18n/core';
import { duckdbConnection } from './helpers/duckdb-node';
import { schemaSql, TABLES, SCHEMA_VERSION } from '../lib/vault/schema';
import { VaultService } from '../lib/vault/service';
import { capsFor, ROLES } from '../lib/roles/access';

const pgError = (code: string, message = 'database refusal', extra: object = {}) => Object.assign(new Error(message), { code, ...extra });
const errorOf = async (res: Response) => (await res.json()).error as string;
const transpile = (path: string) => ts.transpileModule(readFileSync(path, 'utf8'), { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 } }).outputText
  .replace(/^import [\s\S]*?;\r?\n/gm, '').replace(/^export const runtime.*\r?\n/m, '').replace(/export async function/g, 'async function');

test('S8: errorResponse answers bad input with 400 and conflicts with 409, and keeps 500 for the unexpected', async () => {
  const cases: [unknown, number, Parameters<typeof msg>[0] | ''][] = [
    [new z.ZodError([]), 400, 'api.request.invalid'],
    [pgError('22P02', 'invalid input syntax for type uuid'), 400, 'api.request.invalid'],
    [pgError('22001', 'value too long'), 400, 'api.request.invalid'],
    [pgError('23502', 'null value'), 400, 'api.request.invalid'],
    [pgError('23514', 'some other check'), 400, 'api.request.invalid'],
    [pgError('23505', 'duplicate key'), 409, 'api.request.duplicate'],
    [pgError('23503', 'foreign key'), 409, 'api.request.inUse'],
    [pgError('40P01', 'deadlock detected'), 409, 'api.request.conflict'],
    [pgError('40001', 'could not serialize'), 409, 'api.request.conflict'],
    [new HttpError(413, 'too big'), 413, ''],
  ];
  for (const [error, status, key] of cases) {
    const res = errorResponse(error);
    assert.equal(res.status, status, String((error as Error).message));
    if (key) assert.equal(await errorOf(res), msg(key));
  }
  // The licence limit and sign-in limit mappings are unchanged.
  assert.equal(errorResponse(pgError('23514', 'Seat limit reached; upgrade the workspace licence')).status, 409);
  const quiet = console.error; console.error = () => undefined;
  try { assert.equal(errorResponse(new Error('boom')).status, 500); } finally { console.error = quiet; }
});

test('S8: the licence seat, location and device routes answer 400, 404 and 409 against the real schema', async () => {
  const db = await testDatabase(), owner = randomUUID(), member = randomUUID(), outsider = randomUUID(), t = randomUUID(), device = randomUUID();
  try {
    await db.exec('BEGIN');
    for (const id of [owner, member, outsider]) await db.query('INSERT INTO auth.users(id,email) VALUES($1,$2)', [id, id + '@example.test']);
    await db.query("INSERT INTO tenant(tenant_id,name) VALUES($1,'S8 workspace')", [t]);
    for (const id of [owner, member]) await db.query('INSERT INTO membership(tenant_id,user_id,email,role) VALUES($1,$2,$3,$4)', [t, id, id + '@example.test', id === owner ? 'owner' : 'rep']);
    await db.query("INSERT INTO workspace_licence(tenant_id,tier,valid_until) VALUES($1,'scale',now()+interval '1 day')", [t]);
    await db.query('INSERT INTO licence_seat(tenant_id,user_id) VALUES($1,$2)', [t, owner]);
    await db.exec('SET LOCAL ROLE rebatehq_app'); await testIdentity(db, owner);
    await db.query('INSERT INTO licence_device(id,tenant_id,user_id) VALUES($1,$2,$3)', [device, t, owner]);
    const invoke = new Function('getAppContext', 'withDatabase', 'databaseContext', 'HttpError', 'errorResponse', 'readJsonLimited', 'z', 'msg', transpile('lib/licence-admin-api.ts') + '\nreturn licenceAdmin;')(
      async () => ({ userId: owner, tenantId: t, role: 'owner' }),
      // Each call runs in a savepoint, as each real request runs in its own transaction.
      async (_ctx: unknown, work: (d: typeof db) => Promise<unknown>) => { await db.exec('SAVEPOINT call'); try { const out = await work(db); await db.exec('RELEASE SAVEPOINT call'); return out; } catch (e) { await db.exec('ROLLBACK TO SAVEPOINT call'); throw e; } },
      () => ({}), HttpError, errorResponse, readJsonLimited, z, msg);
    const call = (kind: string, body: string) => invoke(new Request('https://app.example/api/licence/' + kind, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body }), kind) as Promise<Response>;
    const quiet = console.error; console.error = () => undefined;
    try {
      // Bad input: not JSON, the wrong shape, an ID that is not a UUID, an unknown ERP profile.
      for (const [kind, body] of [['seats', '{not json'], ['seats', '{"userId":"abc"}'], ['devices', '{"id":"x","status":"active"}'], ['locations', '{"name":"A","erpProfile":"sap"}'], ['seats', '[]']]) {
        const res = await call(kind, body); assert.equal(res.status, 400, `${kind} ${body}`);
      }
      // A seat twice is a duplicate; a seat for someone outside the workspace names that.
      assert.equal((await call('seats', JSON.stringify({ userId: member }))).status, 200);
      const twice = await call('seats', JSON.stringify({ userId: member }));
      assert.equal(twice.status, 409); assert.equal(await errorOf(twice), msg('api.request.duplicate'));
      const stranger = await call('seats', JSON.stringify({ userId: outsider }));
      assert.equal(stranger.status, 409); assert.equal(await errorOf(stranger), msg('api.licenceAdmin.notAMember'));
      // A location name twice is a duplicate.
      assert.equal((await call('locations', JSON.stringify({ name: 'Main', erpProfile: 'p21' }))).status, 200);
      const sameName = await call('locations', JSON.stringify({ name: 'Main', erpProfile: 'bc' }));
      assert.equal(sameName.status, 409); assert.equal(await errorOf(sameName), msg('api.request.duplicate'));
      // An unknown device is 404; a removed device cannot come back.
      const unknown = await call('devices', JSON.stringify({ id: randomUUID(), status: 'revoked' }));
      assert.equal(unknown.status, 404); assert.equal(await errorOf(unknown), msg('api.licenceAdmin.noSuchDevice'));
      assert.equal((await call('devices', JSON.stringify({ id: device, status: 'revoked' }))).status, 200);
      const back = await call('devices', JSON.stringify({ id: device, status: 'active' }));
      assert.equal(back.status, 409); assert.equal(await errorOf(back), msg('api.licenceAdmin.revokedStays'));
    } finally { console.error = quiet; }
    await db.exec('ROLLBACK');
  } finally { await db.close(); }
});

test('S23: sign-in and create-workspace answer a malformed or oversized body with 400 or 413, not 500', async () => {
  const json = (body: unknown, init?: ResponseInit) => Response.json(body, init);
  const NextResponse = { json };
  const ok = async () => ({ ok: true });
  const unused = () => { throw new Error('not reached'); };
  const login = new Function('readJsonLimited', 'NextResponse', 'createSupabaseServerClient', 'LoginSchema', 'rateLimit', 'clientIp', 'withDatabase', 'logSecurityEvent', 'HttpError', 'errorResponse', 'msg', transpile('app/api/auth/login/route.ts') + '\nreturn POST;')(
    readJsonLimited, NextResponse, unused, z.object({ email: z.string() }), ok, () => '', unused, () => undefined, HttpError, errorResponse, msg);
  const tenants = new Function('NextResponse', 'cookies', 'createSupabaseServerClient', 'readJsonLimited', 'withDatabase', 'CreateTenantSchema', 'rateLimit', 'hasLiveWorkspace', 'HttpError', 'errorResponse', 'msg', transpile('app/api/tenants/route.ts') + '\nreturn POST;')(
    NextResponse, unused, unused, readJsonLimited, unused, z.object({ name: z.string() }), ok, unused, HttpError, errorResponse, msg);
  const quiet = console.error; console.error = () => undefined;
  try {
    for (const [name, route] of [['login', login], ['tenants', tenants]] as const) {
      const malformed = await route(new Request('https://app.example/api/x', { method: 'POST', body: '{"email":' }));
      assert.equal(malformed.status, 400, name); assert.equal(await errorOf(malformed), msg('api.request.theRequestBodyIs'));
      const oversized = await route(new Request('https://app.example/api/x', { method: 'POST', body: 'x'.repeat(70 * 1024) }));
      assert.equal(oversized.status, 413, name);
    }
  } finally { console.error = quiet; }
});

// S9: a Sales Rep is never named Pricing Owner, and a Sales Rep already named gains nothing (decision 16).

async function vault() {
  const c = await duckdbConnection();
  c.query('DROP VIEW IF EXISTS rebate_sales'); for (const t of [...TABLES].reverse()) c.query(`DROP TABLE IF EXISTS ${t}`);
  c.query(schemaSql(SCHEMA_VERSION));
  c.query(`INSERT INTO vault_meta(id,schema_version,tier,scope,audit_tip,audit_count,pricing_revision) VALUES(1,${SCHEMA_VERSION},'professional','unit','tip',0,0)`);
  return c;
}
function service(c: Awaited<ReturnType<typeof duckdbConnection>>, userId: string) {
  const s = new VaultService(() => undefined) as unknown as Record<string, unknown>;
  s.engine = { conn: { query: async (sql: string) => c.query(sql) } }; s.identity = { userId, tenantId: 't' };
  s.licence = { tier: 'professional', assert() {}, guard() {}, view: () => null, claims: { tier: 'professional' }, writable: true };
  s.writable = async () => s.engine; s.save = async () => undefined; s.touch = () => undefined;
  return s as unknown as VaultService;
}

test('S9: a Sales Rep cannot be named Pricing Owner, and one already named never receives cost', async () => {
  for (const r of ROLES) if (r.id !== 'sales_rep' && r.id !== 'admin') assert.ok(capsFor(r.id, true).includes('cost'), `${r.id} named owner keeps the Pricing Owner rights`);
  assert.deepEqual(capsFor('sales_rep', true), capsFor('sales_rep', false), 'a named Sales Rep gains nothing');
  assert.ok(!capsFor('sales_rep', true).includes('cost'));
  const c = await vault();
  try {
    const at = '2026-12-17T00:00:00Z';
    c.query(`INSERT INTO role_assignments VALUES('owner-1','Olivia','owner','owner-1','${at}'),('rep-1','Ravi','sales_rep','owner-1','${at}'),('it-1','IT','admin','owner-1','${at}'),('pm-1','Priya','pricing_manager','owner-1','${at}')`);
    const owner = service(c, 'owner-1');
    await owner.pricingOwner('Olivia', 'owner-1', 7);
    // The named Pricing Owner (here the Owner) cannot hand the role to a Sales Rep, nor to someone with no role.
    for (const [name, id] of [['IT','it-1'], ['Ravi', 'rep-1'], ['Nobody', 'nobody-1']]) {
      await assert.rejects(owner.pricingOwner(name, id, 7), (e: Error) => e.message === msg('vault.pricingOwnerIsRep', { name }));
    }
    assert.equal(c.query('SELECT owner_id FROM pricing_settings WHERE id=1').toArray()[0].owner_id, 'owner-1');
    c.query(`UPDATE pricing_settings SET owner_id='it-1', owner_name='IT' WHERE id=1`);
    assert.deepEqual(capsFor('admin',true),capsFor('admin',false));
    assert.ok(!(await service(c,'it-1').access()).caps.includes('cost'));
    await owner.pricingOwner('Olivia','owner-1',7);
    // A vault from before the check, where a Sales Rep is named: the rep has no cost, and the Owner can name someone else.
    c.query(`UPDATE pricing_settings SET owner_id='rep-1', owner_name='Ravi' WHERE id=1`);
    const rep = service(c, 'rep-1');
    assert.ok(!(await rep.access()).caps.includes('cost'), 'the named Sales Rep still has no cost');
    await owner.pricingOwner('Priya', 'pm-1', 7);
    assert.equal(c.query('SELECT owner_id FROM pricing_settings WHERE id=1').toArray()[0].owner_id, 'pm-1');
    // With a proper Pricing Owner named, the Owner cannot take the role over without them.
    await assert.rejects(owner.pricingOwner('Olivia', 'owner-1', 7));
  } finally { c.close?.(); }
});
