// Sharing programme PR 4.4 and 4.5: browsers of one person on the production screens and worker, with the production handler, SQL and Storage rules in
// PGlite. The lab page has no sign-in, so the licence is answered here. Every request and stored piece is scanned for readable text.
import assert from 'node:assert/strict';
import { createPrivateKey, randomUUID, sign } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import { build } from 'esbuild';
import { chromium, firefox } from '@playwright/test';
import { localUrl } from './vault-test-auth.mjs';
import { assertSealed, finder, scanDatabase, watch } from './readable-scan.mjs';

export const channel = process.argv.find(v => v.startsWith('--browser='))?.split('=')[1] ?? 'chrome', shots = process.argv.includes('--screenshots'), base = process.env.VAULT_TEST_URL ?? 'http://127.0.0.1:3100', storageUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || 'http://127.0.0.1:54321';
localUrl(base, 'Cloud copy app'); export const secret = 'cloud-copy-passphrase-' + randomUUID(), next = 'cloud-copy-next-' + randomUUID(), markers = [secret, next, 'Synthetic Cloud Owner'], failures = [], watched = [], steps = {}; const look = finder(markers);
await mkdir('test-results', { recursive: true }); const compiled = await build({ entryPoints: ['scripts/cloud-copy-db.ts'], bundle: true, platform: 'node', format: 'esm', packages: 'external', write: false }), out = `test-results/cloud-copy-db-${process.pid}.mjs`;
await writeFile(out, compiled.outputFiles[0].contents); export const db = await (await import('../' + out)).cloudCopyDatabase(storageUrl); const key = createPrivateKey({ key: Buffer.from(process.env.LICENCE_SIGNING_KEY, 'base64'), format: 'der', type: 'pkcs8' });
export const browser = channel === 'firefox' ? await firefox.launch({ headless: true }) : await chromium.launch({ ...(channel === 'chromium' ? {} : { channel }), headless: true }), net = { after: Infinity, slow: 0, slowPut: 0 };

export async function open(actor) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, serviceWorkers: 'block' }), page = await context.newPage(), asked = [], line = { off: false }; page.setDefaultTimeout(45000); page.on('pageerror', e => failures.push('page error ' + e.message.slice(0, 120)));
  watched.push(watch(context, look));
  await context.addInitScript(a => { const k = 'rebatehq-device-v1:' + a.tenantId + ':' + a.userId; if (!sessionStorage.getItem('seeded')) { sessionStorage.setItem('seeded', '1'); localStorage.setItem(k, a.deviceId); } localStorage.setItem('rebatehq.lab.cloudCopies', '1'); }, actor);
  await context.route('**/lab/vault', async r => { const response = await r.fetch(); await r.fulfill({ response, body: (await response.text()).replaceAll('synthetic-lab-user', actor.userId).replaceAll('synthetic-lab-workspace', actor.tenantId) }); });
  await context.route('**/api/licence?device=*', async r => {
    // A browser that asks under another id has registered as a new computer, under the sign-in it has.
    const id = new URL(r.request().url()).searchParams.get('device'); if (id !== actor.deviceId) { actor.deviceId = id; await db.query("INSERT INTO public.licence_device(id,tenant_id,user_id,status) VALUES($1::uuid,$2::uuid,$3::uuid,'pending')", [id, actor.tenantId, actor.userId]); await db.signIn(actor); }
    const status = (await db.query('SELECT status FROM public.licence_device WHERE id=$1::uuid', [actor.deviceId])).rows[0]?.status, issued = Math.floor(Date.now() / 1000), ok = status === 'active';
    const payload = JSON.stringify({ v: 1, sub: actor.userId, workspace: actor.tenantId, device: actor.deviceId, tier: 'professional', state: ok ? 'active' : 'readonly', issued, expires: issued + 3600, offlineUntil: issued + 86400, reason: ok ? '' : 'devicePending' });
    await r.fulfill({ json: { payload, signature: sign(null, Buffer.from(payload), key).toString('base64') } }); });
  await context.route('**/api/vault-sync/**', async r => { const q = r.request(), a = new URL(q.url()).pathname.split('/').pop(); if (line.off) return r.abort('connectionfailed'); asked.push(a); const x = await db.handle(actor, q.method(), q.url(), q.postData()); await r.fulfill({ status: x.status, body: x.body, headers: { 'content-type': 'application/json' } }); });
  await context.route('**/storage/v1/object/**', async r => { const q = r.request(), path = new URL(q.url()).pathname.replace(/^\/storage\/v1\/object\/(authenticated\/)?vault-sync\/?/, ''); if (q.method() === 'GET') { asked.push('piece'); if (net.slow) await new Promise(x => setTimeout(x, net.slow)); if (Number(path.split('/').pop()) >= net.after) return r.abort('connectionfailed'); }
    if (q.method() === 'POST' && net.slowPut) await new Promise(x => setTimeout(x, net.slowPut));
    const x = await db.storage(actor, q.method(), path, q.postDataBuffer()); await r.fulfill({ status: x.status, body: x.body, headers: { 'access-control-allow-origin': '*', 'content-type': 'application/octet-stream' } }); });
  await page.goto(base + '/lab/vault'); return { page, context, asked, line };
}
export const until = async (what, ok, ms = 60000) => { const t = Date.now(); while (!await ok()) { if (Date.now() - t > ms) throw new Error(what); await new Promise(r => setTimeout(r, 200)); } };
export const shot = async (p, name) => { if (shots) await p.screenshot({ path: `test-results/cloud-copy-${channel}-${name}.png`, fullPage: true }); }, count = p => p.getByTestId('line-count').innerText(), seen = p => p.getByTestId('cloud-copy'), locked = p => p.getByRole('button', { name: 'Lock vault', exact: true });
/** Settings › Cloud copy, as the person sees it. */
export const cloudPage = async p => { await p.evaluate(() => { location.hash = 'settings-cloud'; }); await p.getByTestId('cloud-settings').waitFor(); }, cloudState = (p, state) => p.locator(`[data-testid="cloud-settings"][data-state="${state}"]`);
/** Turns the cloud copy on for this computer and waits until the vault is there. */
export async function keepCopy(p) {
  await cloudPage(p); await cloudState(p, 'off').waitFor(); await p.getByTestId('cloudset-on').click(); await cloudState(p, 'saved').waitFor({ timeout: 120000 }); await p.locator('[data-testid="cloudset-copy"][data-here="true"]').waitFor(); await p.evaluate(() => { location.hash = 'home'; });
}
export async function unlock(p) { await p.getByLabel('Vault passphrase').fill(secret); await p.getByRole('button', { name: 'Unlock vault', exact: true }).click(); await locked(p).waitFor(); }
/** Everything the server was sent, answered and kept, searched for the planted values (PR 4.8). Returns what was looked into. */
export async function finish() {
  const seen = { requests: 0, answers: 0, sentBytes: 0, uploads: 0, pieces: 0 }; for (const w of watched) { const s = await w.settle(); for (const k of ['requests', 'answers', 'sentBytes']) seen[k] += s[k]; seen.uploads += s.uploads.size; }
  for (const x of db.bytes.values()) { look.none(x, 'a stored piece'); assertSealed(x, 'a stored piece'); seen.pieces++; }
  assert.ok(seen.pieces > 0 && seen.uploads >= seen.pieces, 'nothing was stored to look into'); assert.deepEqual(failures, []); return { ...seen, database: await scanDatabase(db, look, db.owner.userId) };
}
