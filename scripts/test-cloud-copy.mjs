// Sharing programme PR 4.4 (24 Dec 2026): a second browser of the same person opens the vault of the first from their cloud copy, on the production
// screens and worker, with the production handler, SQL and Storage rules in PGlite. The lab page has no sign-in, so the licence is answered here.
// It fetches after a dropped connection, refuses a wrong passphrase, and a third browser opens it with the recovery code. Nothing readable is sent.
import assert from 'node:assert/strict';
import { createHash, createPrivateKey, randomUUID, sign } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import { build } from 'esbuild';
import { chromium, firefox } from '@playwright/test';
import { localUrl } from './vault-test-auth.mjs';
import { assertNoRelayPlaintext } from './relay-privacy-scan.mjs';
import { keepRecoveryCode } from './recovery-step.mjs';

const channel = process.argv.find(v => v.startsWith('--browser='))?.split('=')[1] ?? 'chrome', shots = process.argv.includes('--screenshots'), base = process.env.VAULT_TEST_URL ?? 'http://127.0.0.1:3100', storageUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || 'http://127.0.0.1:54321';
localUrl(base, 'Cloud copy app'); const secret = 'cloud-copy-passphrase-' + randomUUID(), next = 'cloud-copy-next-' + randomUUID(), markers = [secret, next, 'Synthetic Cloud Owner'], failures = [], scans = [], steps = {};
await mkdir('test-results', { recursive: true }); const compiled = await build({ entryPoints: ['scripts/cloud-copy-db.ts'], bundle: true, platform: 'node', format: 'esm', packages: 'external', write: false }), out = `test-results/cloud-copy-db-${process.pid}.mjs`;
await writeFile(out, compiled.outputFiles[0].contents); const db = await (await import('../' + out)).cloudCopyDatabase(storageUrl), key = createPrivateKey({ key: Buffer.from(process.env.LICENCE_SIGNING_KEY, 'base64'), format: 'der', type: 'pkcs8' });
const browser = channel === 'firefox' ? await firefox.launch({ headless: true }) : await chromium.launch({ ...(channel === 'chromium' ? {} : { channel }), headless: true }), net = { after: Infinity, slow: 0 };

async function open(actor) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, serviceWorkers: 'block' }), page = await context.newPage(), asked = []; page.setDefaultTimeout(45000); page.on('pageerror', e => failures.push('page error ' + e.message.slice(0, 120)));
  context.on('request', r => { scans.push(r.allHeaders().then(h => assertNoRelayPlaintext([r.url(), h, r.postDataBuffer() ?? ''], markers, 'request')).catch(e => failures.push(String(e.message).slice(0, 200)))); });
  await context.addInitScript(a => { const k = 'rebatehq-device-v1:' + a.tenantId + ':' + a.userId; if (!sessionStorage.getItem('seeded')) { sessionStorage.setItem('seeded', '1'); localStorage.setItem(k, a.deviceId); } localStorage.setItem('rebatehq.lab.cloudCopies', '1'); }, actor);
  await context.route('**/lab/vault', async r => { const response = await r.fetch(); await r.fulfill({ response, body: (await response.text()).replaceAll('synthetic-lab-user', actor.userId).replaceAll('synthetic-lab-workspace', actor.tenantId) }); });
  await context.route('**/api/licence?device=*', async r => {
    // A browser that asks under another id has registered as a new computer, under the sign-in it has.
    const id = new URL(r.request().url()).searchParams.get('device'); if (id !== actor.deviceId) { actor.deviceId = id; await db.query("INSERT INTO public.licence_device(id,tenant_id,user_id,status) VALUES($1::uuid,$2::uuid,$3::uuid,'pending')", [id, actor.tenantId, actor.userId]); await db.signIn(actor); }
    const status = (await db.query('SELECT status FROM public.licence_device WHERE id=$1::uuid', [actor.deviceId])).rows[0]?.status, issued = Math.floor(Date.now() / 1000), ok = status === 'active';
    const payload = JSON.stringify({ v: 1, sub: actor.userId, workspace: actor.tenantId, device: actor.deviceId, tier: 'professional', state: ok ? 'active' : 'readonly', issued, expires: issued + 3600, offlineUntil: issued + 86400, reason: ok ? '' : 'devicePending' });
    await r.fulfill({ json: { payload, signature: sign(null, Buffer.from(payload), key).toString('base64') } }); });
  await context.route('**/api/vault-sync/**', async r => { const q = r.request(), a = new URL(q.url()).pathname.split('/').pop(); asked.push(a); const x = await db.handle(actor, q.method(), q.url(), q.postData()); await r.fulfill({ status: x.status, body: x.body, headers: { 'content-type': 'application/json' } }); });
  await context.route('**/storage/v1/object/**', async r => { const q = r.request(), path = new URL(q.url()).pathname.replace(/^\/storage\/v1\/object\/(authenticated\/)?vault-sync\/?/, ''); if (q.method() === 'GET') { asked.push('piece'); if (net.slow) await new Promise(x => setTimeout(x, net.slow)); if (Number(path.split('/').pop()) >= net.after) return r.abort('connectionfailed'); }
    const x = await db.storage(actor, q.method(), path, q.postDataBuffer()); await r.fulfill({ status: x.status, body: x.body, headers: { 'access-control-allow-origin': '*', 'content-type': 'application/octet-stream' } }); });
  await page.goto(base + '/lab/vault'); return { page, context, asked };
}
const until = async (what, ok, ms = 60000) => { const t = Date.now(); while (!await ok()) { if (Date.now() - t > ms) throw new Error(what); await new Promise(r => setTimeout(r, 200)); } };
const shot = async (p, name) => { if (shots) await p.screenshot({ path: `test-results/cloud-copy-${channel}-${name}.png`, fullPage: true }); }, count = p => p.getByTestId('line-count').innerText(), seen = p => p.getByTestId('cloud-copy'), locked = p => p.getByRole('button', { name: 'Lock vault', exact: true });
let current = 'first computer', at = Date.now(); const step = name => { steps[current] = Date.now() - at; at = Date.now(); current = name; };
try {
  await db.signIn(db.owner); const a = await open(db.owner);
  await a.page.getByLabel('Vault passphrase').fill(secret); await a.page.getByLabel('Type the passphrase again').fill(secret); await a.page.getByLabel('Pricing Owner (name)').fill('Synthetic Cloud Owner');
  const code = (await a.page.getByTestId('recovery-secret').innerText()).trim(); markers.push(code, code.replace(/[^A-F0-9]/gi, '')); await keepRecoveryCode(a.page); await a.page.getByRole('button', { name: 'Create encrypted vault', exact: true }).click(); await locked(a.page).waitFor();
  await a.page.getByTestId('home-start').getByRole('button', { name: 'Try the Playground', exact: true }).click(); await a.page.getByTestId('home-start').waitFor({ state: 'detached', timeout: 240000 }); const lines = await count(a.page); assert.match(lines, /[1-9]/);
  // Nothing was asked for: there was no copy to find and none is kept. The switch comes with PR 4.6, so the test sets it where the worker keeps it.
  assert.deepEqual([...new Set(a.asked)], ['head'], 'only whether there is a copy');
  const folder = createHash('sha256').update(JSON.stringify([db.owner.userId, db.owner.tenantId])).digest('hex');
  await a.page.evaluate(async f => { const d = await (await (await navigator.storage.getDirectory()).getDirectoryHandle('rebatehq-vaults')).getDirectoryHandle(f), head = JSON.parse(await (await (await d.getFileHandle('head.json')).getFile()).text()), w = await (await d.getFileHandle('cloud.json', { create: true })).createWritable(); await w.write(JSON.stringify({ v: 1, on: true, agreed: null, sent: null, edit: head.sequence, pending: null, fetching: null })); await w.close(); }, folder);
  await locked(a.page).click(); await a.page.getByLabel('Vault passphrase').fill(secret); await a.page.getByRole('button', { name: 'Unlock vault', exact: true }).click(); await locked(a.page).waitFor(); await until('the first copy was not saved', () => a.asked.includes('advance'), 120000); await a.context.close();

  step('waiting for approval'); const second = await db.another(); await db.signIn(second); const b = await open(second); await b.page.getByTestId('cloud-waiting').waitFor(); await shot(b.page, 'waiting');
  assert.ok(!b.asked.length, 'a computer that waits asks for nothing'); await b.page.getByRole('button', { name: 'Create encrypted vault', exact: true }).waitFor(); await db.query("UPDATE public.licence_device SET status='active' WHERE id=$1::uuid", [second.deviceId]);

  step('download'); await seen(b.page).waitFor({ timeout: 60000 }); assert.match(await b.page.getByTestId('cloud-found').innerText(), /^Download your vault · \d[\d,]* MB · saved .+ on another computer\.$/); assert.equal(await b.page.getByRole('button', { name: 'Create encrypted vault', exact: true }).count(), 0, 'an empty vault is one step away'); await shot(b.page, 'found');
  const total = Number((await db.query('SELECT max(chunks) AS n FROM public.vault_sync_version')).rows[0].n); assert.ok(total > 2, 'one piece shows nothing'); const heads = () => b.asked.filter(x => x === 'head').length; assert.equal(heads(), 1, 'the offer asked more than once');
  // Typing a passphrase for an empty vault, or stopping the download, asks nothing.
  await b.page.getByTestId('cloud-instead').click(); await b.page.getByLabel('Vault passphrase').pressSequentially('typed-by-hand-1'); assert.equal(heads(), 1, 'every keystroke asks the server');
  net.slow = 150; await b.page.getByTestId('cloud-download').click(); await b.page.getByRole('button', { name: 'Stop the download', exact: true }).click(); await b.page.locator('[data-testid="cloud-copy"][data-state="stopped"]').waitFor(); net.slow = 0; assert.ok(b.asked.filter(x => x === 'piece').length < total, 'it was not stopped'); assert.ok(heads() <= 4, heads() + ' looks');
  net.after = total - 1; await b.page.getByTestId('cloud-download').click(); await b.page.getByTestId('cloud-problem').filter({ hasText: 'connection was lost' }).waitFor({ timeout: 90000 }); await shot(b.page, 'dropped');
  // The app is closed and opened again: it goes on where it was.
  net.after = Infinity; const before = b.asked.filter(x => x === 'piece').length; await b.page.reload(); await seen(b.page).waitFor(); await b.page.getByTestId('cloud-download').click(); await b.page.getByTestId('cloud-passphrase').waitFor({ timeout: 90000 }); const got = b.asked.filter(x => x === 'piece').length; assert.ok(got - before <= 4 && got - before >= 1, `fetched ${got - before} of ${total} again`);

  step('opening'); await b.page.getByTestId('cloud-passphrase').fill('not-' + secret); await b.page.getByTestId('cloud-open').click(); await b.page.getByRole('alert').filter({ hasText: 'Wrong passphrase' }).waitFor(); await shot(b.page, 'wrong'); await b.page.getByTestId('cloud-passphrase').fill(secret); await b.page.getByTestId('cloud-open').click();
  await locked(b.page).waitFor({ timeout: 90000 }); assert.equal(await count(b.page), lines, 'other counts than on the first computer'); assert.equal(b.asked.filter(x => x === 'piece').length, got, 'the wrong passphrase fetched it again'); assert.ok(!b.asked.includes('advance'), 'opening it sent a copy'); await shot(b.page, 'open');
  // The vault is this computer's now: it opens after a reload, and the offer is gone.
  await b.page.reload(); await b.page.getByRole('button', { name: 'Unlock vault', exact: true }).waitFor(); assert.equal(await seen(b.page).count(), 0); await b.context.close();

  step('forgotten passphrase'); const third = await db.another(); await db.query("UPDATE public.licence_device SET status='active' WHERE id=$1::uuid", [third.deviceId]); await db.signIn(third); const c = await open(third); await seen(c.page).waitFor(); await c.page.getByTestId('cloud-download').click(); await c.page.getByTestId('cloud-switch').click({ timeout: 90000 });
  await c.page.getByTestId('cloud-code').fill(code); await c.page.getByTestId('cloud-next').fill(next); await c.page.getByTestId('cloud-again').fill(next); await shot(c.page, 'code'); await c.page.getByTestId('cloud-open').click(); await locked(c.page).waitFor({ timeout: 90000 }); assert.equal(await count(c.page), lines);
  await until('the vault under the new passphrase did not go up', () => c.asked.includes('advance'), 90000); await c.context.close();

  step('wrong computer'); const fourth = await db.another(); await db.query("UPDATE public.licence_device SET status='active' WHERE id=$1::uuid", [fourth.deviceId]); const d = await open(fourth); await d.page.getByTestId('cloud-signin').waitFor(); await shot(d.page, 'signin'); assert.ok(!d.asked.includes('share') && !d.asked.includes('piece'), 'a sign-in that proved nothing got something'); const was = fourth.deviceId;
  await d.page.getByTestId('cloud-new-device').click(); await until('it did not ask as a new computer', () => d.page.evaluate(o => localStorage.getItem('rebatehq-device-v1:' + o.t + ':' + o.u) !== o.was, { t: fourth.tenantId, u: fourth.userId, was }).catch(() => false), 15000);
  await d.page.getByTestId('cloud-waiting').waitFor(); await db.query("UPDATE public.licence_device SET status='active' WHERE id=$1::uuid", [fourth.deviceId]); await seen(d.page).waitFor({ timeout: 60000 }); await d.context.close();
  step('done'); await Promise.all(scans); for (const x of db.bytes.values()) assertNoRelayPlaintext([x], markers, 'stored piece'); assert.deepEqual(failures, []);
  console.log(JSON.stringify({ browser: channel, pieces: total, lines, requestsScanned: scans.length, steps, checks: ['waits for approval', 'offered by itself', 'resumes after a reload', 'wrong passphrase fetches nothing', 'same counts', 'opening sends nothing', 'recovery code', 'untied sign-in refused', 'approved again as a new computer', 'asks once', 'stops and goes on'] }));
} catch (e) { console.error(`FAILED at "${current}": ${e?.message ?? e}`); if (failures.length) console.error(failures.join('\n')); process.exitCode = 1; }
finally { await browser.close(); await db.close(); }
