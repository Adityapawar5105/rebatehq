// Sharing programme PR 1.5 (22 Dec 2026): the invite flow in a real browser, from an invited person's empty vault to the team's prices.
// The production screens and worker run against the production store, SQL and row-level security in PGlite; the lab page has no sign-in, so
// the licence, the two account routes and Storage are answered here. The same flow with real sign-in and email: scripts/test-two-account-sharing.mjs.
import assert from 'node:assert/strict';
import { createPrivateKey, sign, randomUUID } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import { build } from 'esbuild';
import { chromium, firefox } from '@playwright/test';
import { localUrl } from './vault-test-auth.mjs';
import { assertNoRelayPlaintext } from './relay-privacy-scan.mjs';
import { keepRecoveryCode } from './recovery-step.mjs';
import { COST_SQL } from './cost-packs.mjs';

const channel = process.argv.find(v => v.startsWith('--browser='))?.split('=')[1] ?? 'chrome', codeCheck = process.argv.includes('--code-check'), shots = process.argv.includes('--screenshots');
const base = process.env.VAULT_TEST_URL ?? 'http://127.0.0.1:3100', secret = 'invite-flow-passphrase-' + randomUUID(), storageUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || 'http://127.0.0.1:54321';
localUrl(base, 'Invite flow app');
const markers = [secret], checks = {}, failures = [], inspections = [], sent = [];
await mkdir('test-results', { recursive: true });
const compiled = await build({ entryPoints: ['scripts/relay-browser-db.ts'], bundle: true, platform: 'node', format: 'esm', packages: 'external', write: false }), out = `test-results/invite-flow-db-${process.pid}.mjs`;
await writeFile(out, compiled.outputFiles[0].contents); const db = await (await import('../' + out)).localRelayDatabase(storageUrl);
const browser = channel === 'firefox' ? await firefox.launch({ headless: true }) : await chromium.launch({ ...(channel === 'chromium' ? {} : { channel }), headless: true });
const key = createPrivateKey({ key: Buffer.from(process.env.LICENCE_SIGNING_KEY, 'base64'), format: 'der', type: 'pkcs8' });
const [owner, manager, maria] = db.actors, button = (p, name) => p.getByRole('button', { name, exact: true });
let offline = false, noEmail = false; let actions = 0; const press = async (l, ...a) => { actions++; await l.click(...a); };

async function open(actor, invited) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, serviceWorkers: 'block' }), page = await context.newPage(); page.setDefaultTimeout(45000);
  page.on('pageerror', e => failures.push('page error ' + e.message.slice(0, 120)));
  context.on('request', r => { inspections.push(r.allHeaders().then(h => assertNoRelayPlaintext([r.url(), h, r.postDataBuffer() ?? ''], markers, 'request')).catch(e => failures.push(String(e.message).slice(0, 200)))); const u = new URL(r.url()); if (u.pathname.startsWith('/api/') && r.method() !== 'GET') sent.push({ who: invited ? 'person' : 'owner', method: r.method(), path: u.pathname, body: r.postData() ?? '' }); });
  await context.addInitScript(([a, inv]) => { if (!sessionStorage.getItem('seeded')) { sessionStorage.setItem('seeded', '1'); localStorage.setItem('rebatehq-device-v1:' + a.tenantId + ':' + a.userId, a.deviceId); } localStorage.setItem('rebatehq.lab.relayAuto', '1'); if (inv) localStorage.setItem('rebatehq.lab.invited', '1'); else localStorage.setItem('rebatehq.lab.team', '1'); }, [actor, invited]);
  await context.route('**/lab/vault', async r => { const response = await r.fetch(); await r.fulfill({ response, body: (await response.text()).replaceAll('synthetic-lab-user', actor.userId).replaceAll('synthetic-lab-workspace', actor.tenantId) }); });
  await context.route('**/api/licence?device=*', async r => {
    // PR 4.7a: a browser that asks under another id registers as a new computer, as the licence route does.
    const id = new URL(r.request().url()).searchParams.get('device'); if (id !== actor.deviceId) { actor.deviceId = id; await db.query("INSERT INTO public.licence_device(id,tenant_id,user_id,status) VALUES($1::uuid,$2::uuid,$3::uuid,'pending')", [id, actor.tenantId, actor.userId]); }
    const status = (await db.query('SELECT status FROM public.licence_device WHERE id=$1::uuid', [actor.deviceId])).rows[0]?.status, issued = Math.floor(Date.now() / 1000), ok = status === 'active';
    const payload = JSON.stringify({ v: 1, sub: actor.userId, workspace: actor.tenantId, device: actor.deviceId, tier: 'professional', state: ok ? 'active' : 'readonly', issued, expires: issued + 3600, offlineUntil: issued + 86400, reason: ok ? '' : status === 'pending' ? 'devicePending' : 'deviceRevoked' });
    await r.fulfill({ json: { payload, signature: sign(null, Buffer.from(payload), key).toString('base64') } });
  });
  await context.route('**/api/licence/devices', async r => { if (r.request().method() === 'GET') return r.fulfill({ json: { data: await db.devices(actor) } }); const b = r.request().postDataJSON(), n = await db.setDevice(actor, b.id, b.status).catch(() => 0); await r.fulfill({ status: n ? 200 : 403, json: n ? { data: { ok: true } } : { error: 'refused' } }); });
  await context.route('**/api/profile', async r => { await db.setName(actor, r.request().postDataJSON().name); await r.fulfill({ json: { ok: true, stored: true } }); });
  const last = r => new URL(r.request().url()).pathname.split('/').pop(), answer = async (r, work) => { try { await r.fulfill({ json: { ok: true, data: await work() } }); } catch (e) { await r.fulfill({ status: e.status ?? 500, json: { error: String(e.message) } }); } };
  await context.route('**/api/users/*', r => r.request().method() === 'PATCH' ? answer(r, () => db.changeRole(actor, last(r), r.request().postDataJSON())) : (assert.equal(r.request().method(), 'DELETE'), answer(r, () => db.removeMember(actor, last(r)))));
  await context.route('**/api/users', r => offline ? r.abort() : answer(r, () => db.people(actor)));
  await context.route('**/api/invites/*', r => (assert.equal(r.request().method(), 'DELETE'), answer(r, () => db.cancelInvite(actor, last(r)))));
  await context.route('**/api/invites', async r => { if (r.request().method() === 'GET') return offline ? r.abort() : answer(r, () => db.invites(actor)); if (noEmail) return r.fulfill({ status: 502, json: { error: 'The email could not be sent.' } });
    await r.fulfill(await db.invite(actor, r.request().postDataJSON()) ? { json: { ok: true, email: r.request().postDataJSON().email, roleStored: true } } : { status: 409, json: { error: 'An active invitation already exists.' } }); });
  await context.route('**/storage/v1/object/**', async r => { const path = new URL(r.request().url()).pathname.replace(/^\/storage\/v1\/object\/(authenticated\/)?relay-packs\//, ''), res = await db.storage(actor, r.request().method(), path, r.request().method() === 'POST' ? r.request().postDataBuffer() : null); await r.fulfill({ status: res.status, body: res.body ? Buffer.from(res.body) : '', headers: { 'access-control-allow-origin': '*', 'content-type': 'application/octet-stream' } }); });
  await context.route('**/api/relay**', async r => { if (!await db.member(actor.userId)) return r.fulfill({ status: 401, json: { error: 'refused' } }); try { await r.fulfill({ json: await db.handle(actor, r.request().method(), r.request().url(), r.request().method() === 'POST' ? r.request().postDataJSON() : null) }); } catch (e) { await r.fulfill({ status: e.code === 'ACCESS' ? 403 : 400, json: { code: e.code ?? 'NETWORK', error: 'refused' } }); } });
  await page.goto(base + '/lab/vault'); return page;
}
const go = (p, hash) => p.evaluate(h => { location.hash = h; }, hash), shot = async (p, name) => { if (shots) await p.screenshot({ path: `test-results/invite-flow-${channel}-${name}.png` }); };
const until = async (what, ok, ms = 60000) => { const t = Date.now(); while (!await ok()) { if (Date.now() - t > ms) throw new Error(what); await new Promise(r => setTimeout(r, 200)); } };
let a, b, c, current = 'owner'; const began = Date.now(), stages = {};
// How long each step took, so a slow or stuck one names itself.
Object.defineProperty(globalThis, 'stage', { get: () => current, set: v => { stages[current] = Date.now() - began; current = v; } });
try {
  await db.query("UPDATE public.licence_device SET status='pending' WHERE id=$1::uuid", [maria.deviceId]);
  await db.query("UPDATE public.membership SET display_name='Adi Owner' WHERE user_id=$1::uuid", [owner.userId]);
  await db.query("UPDATE public.membership SET rebatehq_role_hint='sales_rep' WHERE user_id=$1::uuid", [maria.userId]);
  a = await open(owner, false);
  await a.getByLabel('Vault passphrase').fill(secret); await a.getByLabel('Type the passphrase again').fill(secret); await a.getByLabel('Pricing Owner (name)').fill('Adi Owner'); await keepRecoveryCode(a); await button(a, 'Create encrypted vault').click(); await button(a, 'Lock vault').waitFor();
  await a.getByTestId('home-start').getByRole('button', { name: 'Try the Playground', exact: true }).click(); await a.getByTestId('home-start').waitFor({ state: 'detached', timeout: 240000 });
  if (codeCheck) {
    await go(a, 'settings-sharing'); await a.getByTestId('relay-require-code').check(); await button(a, 'Start workspace sharing').click(); await a.getByTestId('relay-packs').waitFor({ timeout: 120000 }); await go(a, 'home');
  }

  // The invited person: a name and a password of their own. No Pricing Owner, no capacity, nothing about sharing.
  stage = 'setup'; b = await open(maria, true); await button(b, 'Create encrypted vault').waitFor();
  assert.equal(await b.getByLabel('Pricing Owner (name)').count(), 0); assert.equal(await b.getByLabel('Vault capacity (licensed tier or lower)').count(), 0); await shot(b, '1-setup');
  await b.getByLabel('Your name').fill('Maria Rep'); await b.getByLabel('Vault passphrase').fill(secret); await b.getByLabel('Type the passphrase again').fill(secret); await keepRecoveryCode(b); actions = 4; await press(button(b, 'Create encrypted vault'));
  stage = 'waiting'; await b.getByTestId('waiting-status').filter({ hasText: 'Waiting for Adi Owner to approve this computer' }).waitFor(); const personActions = actions; assert.equal(await b.getByText('Read-only', { exact: false }).count(), 0); assert.equal(await b.getByRole('link', { name: 'Data Hub', exact: true }).count(), 0); await shot(b, '2-waiting');
  await until('The key was not registered', async () => (await db.query('SELECT 1 FROM public.relay_device_key WHERE id=$1::uuid', [maria.deviceId])).rows.length === 1);
  checks.waiting = { ownerNamed: true, personActions };

  // The Owner: one card on Home with the name the person typed, the role from the invitation, and one Approve.
  stage = 'card'; const card = a.getByTestId('needs-you-row'); await card.filter({ hasText: 'Maria Rep' }).waitFor({ timeout: 45000 }); await card.filter({ hasText: 'New to the team' }).waitFor();
  assert.equal(await card.getByTestId('needs-you-role').inputValue(), 'sales_rep'); actions = 0;
  if (codeCheck) {
    assert.ok(await card.getByTestId('needs-you-approve').isDisabled(), 'Approve is offered without a code'); await b.getByText('Did Adi Owner ask for a code?', { exact: true }).click(); const code = await b.getByTestId('waiting-code').innerText();
    assert.ok(!(await a.locator('main').innerText()).includes(code), 'The Owner\'s screen shows the code it asks for');
    await card.getByTestId('needs-you-code').fill('0'.repeat(code.length)); await card.getByTestId('needs-you-approve').click(); await card.getByTestId('needs-you-error').filter({ hasText: 'does not match' }).waitFor(); await card.getByTestId('needs-you-code').fill(code); actions = 1; checks.codeCheck = { hidden: true, wrongRefused: true };
  } else await card.getByTestId('needs-you-starts').waitFor();
  await shot(a, '3-needs-you'); stage = 'approve'; const t0 = Date.now(); await press(card.getByTestId('needs-you-approve'));
  await a.getByTestId('needs-you-status').filter({ hasText: 'Maria Rep is approved' }).waitFor(); const approvedMs = Date.now() - t0;
  stage = 'data';
  if (codeCheck) { // The check runs both ways: a wrong code is refused, the Owner's own code lets the data in.
    const own = await a.getByTestId('needs-you-own-code').innerText(), typed = b.getByTestId('waiting-owner-code'); await typed.fill('0'.repeat(own.length)); await b.getByTestId('waiting-join').click(); await b.getByRole('alert').filter({ hasText: 'does not match' }).waitFor(); assert.ok(await b.getByTestId('waiting').isVisible());
    await typed.fill(own); await b.getByTestId('waiting-join').click(); checks.codeCheck.bothWays = true;
  }
  await b.getByTestId('waiting').waitFor({ state: 'detached' }); const arrivedMs = Date.now() - t0; await shot(b, '4-data');
  await go(b, 'quotes-check'); await b.getByTestId('check-sku').fill('P-00001'); await b.getByTestId('check-sku').press('Enter'); await button(b, 'Check price').click(); await b.getByTestId('price-check-result').filter({ hasText: '$' }).waitFor();
  assert.equal(await b.getByRole('link', { name: 'Margin', exact: true }).count(), 0, 'decision 16: a Sales Rep sees Margin');
  const cost = (await db.query(`SELECT count(*)::int AS n FROM public.relay_pack_wrap WHERE recipient_device=$1::uuid AND pack IN ${COST_SQL}`, [maria.deviceId])).rows[0].n; assert.equal(cost, 0);
  checks.approved = { ownerActions: actions, approvedMs, arrivedMs, roleFromInvitation: true, costWraps: cost }; if (!codeCheck) assert.ok(arrivedMs <= 10000, 'The data took ' + arrivedMs + ' ms');
  assert.deepEqual(sent.filter(s => !s.path.startsWith('/api/relay')).map(s => [s.who, s.method, s.path, s.body]), [['person', 'POST', '/api/profile', '{"name":"Maria Rep"}'], ['owner', 'POST', '/api/licence/devices', `{"id":"${maria.deviceId}","status":"active"}`]], 'Something else was sent');

  // A second computer of the same person, declined: only that computer goes.
  stage = 'decline'; const second = randomUUID(); await db.query("INSERT INTO public.licence_device(id,tenant_id,user_id,status) VALUES($1::uuid,$2::uuid,$3::uuid,'pending')", [second, maria.tenantId, maria.userId]);
  const row = a.locator(`[data-testid="needs-you-row"][data-device="${second}"]`); await row.filter({ hasText: 'New computer' }).waitFor({ timeout: 45000 }); assert.equal(await row.getByTestId('needs-you-role').count(), 0); await row.getByTestId('needs-you-decline').click(); await row.getByTestId('needs-you-decline-confirm').filter({ hasText: 'stays in the workspace' }).waitFor(); await shot(a, '5-decline'); await row.getByTestId('needs-you-decline-yes').click(); await row.waitFor({ state: 'detached' });
  assert.equal((await db.query('SELECT status FROM public.licence_device WHERE id=$1::uuid', [second])).rows[0].status, 'revoked'); assert.ok(!sent.some(s => s.method === 'DELETE')); checks.declined = { onlyThatComputer: true };
  // A new person, declined: the card says what happens to them, their seat is free, and their own screen stops saying it waits.
  stage = 'declined person'; await db.query("UPDATE public.licence_device SET status='pending' WHERE id=$1::uuid", [manager.deviceId]); const d = await open(manager, true);
  await d.getByLabel('Your name').fill('Nico New'); await d.getByLabel('Vault passphrase').fill(secret); await d.getByLabel('Type the passphrase again').fill(secret); await keepRecoveryCode(d); await button(d, 'Create encrypted vault').click(); await d.getByTestId('waiting-status').filter({ hasText: 'Waiting for Adi Owner' }).waitFor();
  const nico = a.locator(`[data-testid="needs-you-row"][data-device="${manager.deviceId}"]`); await nico.filter({ hasText: 'Nico New' }).waitFor({ timeout: 45000 }); await nico.getByTestId('needs-you-decline').click(); await nico.getByTestId('needs-you-decline-confirm').filter({ hasText: 'their seat is free again' }).waitFor(); await nico.getByTestId('needs-you-decline-yes').click(); await nico.waitFor({ state: 'detached' });
  await d.getByTestId('waiting').filter({ hasText: 'no longer has access to the workspace' }).waitFor(); await shot(d, '6-declined'); assert.equal((await db.query('SELECT 1 FROM public.licence_seat WHERE user_id=$1::uuid', [manager.userId])).rows.length, 0, 'The declined person keeps a seat'); checks.declinedPerson = { seatFree: true, toldSo: true }; await d.context().close();
  // They are let back in and approved: someone whose computer is approved but has no keys yet can go in and use their own vault.
  await db.query("UPDATE public.membership SET status='active' WHERE user_id=$1::uuid", [manager.userId]); await db.query('INSERT INTO public.licence_seat(tenant_id,user_id) VALUES($1::uuid,$2::uuid)', [manager.tenantId, manager.userId]); await db.query("INSERT INTO public.licence_device(id,tenant_id,user_id,status) VALUES($1::uuid,$2::uuid,$3::uuid,'pending')", [manager.deviceId, manager.tenantId, manager.userId]); await db.query("UPDATE public.licence_device SET status='active' WHERE id=$1::uuid", [manager.deviceId]);
  stage = 'skip'; c = await open(manager, true); await c.getByLabel('Your name').fill('Mia Manager'); await c.getByLabel('Vault passphrase').fill(secret); await c.getByLabel('Type the passphrase again').fill(secret); await keepRecoveryCode(c); await button(c, 'Create encrypted vault').click();
  await c.getByTestId('waiting-skip').click(); await c.getByTestId('waiting').waitFor({ state: 'detached' }); await c.getByRole('link', { name: 'Data Hub', exact: true }).waitFor(); checks.skip = true;
  // PR 4.7a: a forgotten passphrase on a computer the team knows. The person deletes the vault, makes a new one, and gets back in with one approval.
  if (!codeCheck) {
    stage = 'start again'; await d.context().close(); await c.context().close(); c = null; // two vaults less in memory
    const known = maria.deviceId; await button(b, 'Lock vault').click(); await b.getByTestId('start-again-open').locator('..').locator('summary').click(); await b.getByTestId('start-again-open').click();
    const name = /^Type (.+) to confirm/.exec((await b.getByTestId('start-again').locator('label').first().innerText()).trim())[1]; await b.getByTestId('start-again-confirm').fill(name); await b.getByTestId('start-again-button').click();
    await b.getByLabel('Your name').fill('Maria Rep'); await b.getByLabel('Vault passphrase').fill(secret); await b.getByLabel('Type the passphrase again').fill(secret); await keepRecoveryCode(b); await button(b, 'Create encrypted vault').click();
    await b.getByTestId('key-lost').waitFor(); assert.equal(maria.deviceId, known); await shot(b, '7-key-lost'); await b.getByTestId('key-lost-ask').click(); stage = 'approved again'; await b.getByLabel('Vault passphrase').fill(secret); await button(b, 'Unlock vault').click(); await b.getByTestId('waiting-status').filter({ hasText: 'Waiting for' }).waitFor(); assert.notEqual(maria.deviceId, known);
    const again = a.locator(`[data-testid="needs-you-row"][data-device="${maria.deviceId}"]`); await again.waitFor({ timeout: 45000 }); await again.getByTestId('needs-you-approve').click(); await b.getByTestId('waiting').waitFor({ state: 'detached', timeout: 90000 }); assert.equal(await b.getByTestId('key-lost').count(), 0);
    await go(b, 'quotes-check'); await b.getByTestId('check-sku').fill('P-00001'); await b.getByTestId('check-sku').press('Enter'); await button(b, 'Check price').click(); await b.getByTestId('price-check-result').filter({ hasText: '$' }).waitFor(); assert.equal((await db.query(`SELECT count(*)::int AS n FROM public.relay_pack_wrap WHERE recipient_device=$1::uuid AND pack IN ${COST_SQL}`, [maria.deviceId])).rows[0].n, 0); checks.startAgain = true;
  }
  // PR 5.1a: the Owner invites, changes a role and removes a person on one page of the vault, which is never loaded again on the way.
  stage = 'people'; await a.evaluate(() => { window.__samePage = 1; }); await go(a, 'settings-team'); const people = a.getByTestId('people'), line = text => people.locator('tr[data-person]', { hasText: text }), one = async (sql, args) => (await db.query(sql, args)).rows[0], sentBefore = sent.length;
  await line('Maria Rep').filter({ hasText: 'Active' }).getByTestId('people-edit').waitFor(); assert.equal(await line('Adi Owner').getByRole('button').count(), 0, 'nobody changes or removes themself');
  const inviteAs = async (email, role) => { await a.getByTestId('people-invite').click(); await a.getByTestId('people-invite-email').fill(email); await a.getByTestId('people-invite-role').selectOption(role); await a.getByTestId('people-invite-send').click(); };
  await inviteAs('sam.new@example.invalid', 'accountant'); await line('sam.new@example.invalid').filter({ hasText: 'Accountant' }).filter({ hasText: 'Invited' }).waitFor(); await a.getByTestId('people-toast').filter({ hasText: 'Invitation sent to sam.new@example.invalid' }).waitFor(); await shot(a, '8-invited');
  const pendingSql = 'SELECT id,role,rebatehq_role FROM public.invite WHERE email=$1 AND revoked_at IS NULL', first = await one(pendingSql, ['sam.new@example.invalid']); assert.deepEqual([first.role, first.rebatehq_role], ['analyst', 'accountant']);
  await inviteAs('sam.new@example.invalid', 'admin'); await a.getByTestId('people-error').filter({ hasText: 'already' }).waitFor(); assert.equal((await one(pendingSql, ['sam.new@example.invalid'])).id, first.id);
  await line('sam.new@example.invalid').getByTestId('people-send-again').click(); await until('Nothing was sent again', async () => { const v = await one(pendingSql, ['sam.new@example.invalid']); return v && v.id !== first.id && v.rebatehq_role === 'accountant'; }); await a.getByTestId('people-error').waitFor({ state: 'detached' });
  noEmail = true; await line('sam.new@example.invalid').getByTestId('people-send-again').click(); await a.getByTestId('people-error').filter({ hasText: 'The email could not be sent.' }).filter({ hasText: 'no longer works. Invite them again.' }).waitFor(); await line('sam.new@example.invalid').waitFor({ state: 'detached' }); noEmail = false;
  await inviteAs('sam.new@example.invalid', 'sales_rep'); await line('sam.new@example.invalid').getByTestId('people-cancel-invite').click(); await line('sam.new@example.invalid').waitFor({ state: 'detached' }); assert.equal(await one(pendingSql, ['sam.new@example.invalid']), undefined);
  // One confirm: the server's access and the signed list follow, and the cost data goes to their computer only now.
  stage = 'role on the page'; const wraps = "SELECT count(*)::int AS n FROM public.relay_pack_wrap WHERE recipient_device=$1::uuid AND pack IN ('cost','cost_floors') AND epoch_id=(SELECT id FROM public.relay_epoch ORDER BY epoch_number DESC LIMIT 1)";
  await line('Maria Rep').getByTestId('people-edit').click(); await a.getByTestId('people-dialog-role').selectOption('sales_manager'); await a.getByTestId('people-dialog-access').filter({ hasText: 'to Manager' }).waitFor(); await a.getByTestId('people-dialog-save').click(); await a.getByTestId('people-toast').filter({ hasText: 'Sales Manager' }).waitFor();
  // With the code check on, the computer let in above without its code holds everything back, and the page has to say so.
  if (codeCheck) await a.getByTestId('people').getByText('waiting for its code', { exact: false }).first().waitFor(); else await until('The role did not go out', async () => (await one(wraps, [maria.deviceId])).n === 2); assert.deepEqual(await one('SELECT role,rebatehq_role_hint AS hint FROM public.membership WHERE user_id=$1::uuid', [maria.userId]), { role: 'manager', hint: 'sales_manager' }); await line('Maria Rep').filter({ hasText: 'Sales Manager' }).waitFor(); await shot(a, '9-role');
  // The list may show it a moment before the worker is done, so the message that comes last is waited for.
  const removedNote = email => a.getByTestId('people-toast').filter({ hasText: 'Removed ' + email }).waitFor();
  // PR 5.1b: the sharing table stands on the same page. A tick that was not saved yet, then a role given above it, then Save: both stand.
  if (!codeCheck) {
    stage = 'one page'; const gridOf = async () => (await one('SELECT grid FROM public.relay_epoch ORDER BY epoch_number DESC LIMIT 1')).grid, ticksOf = (g, r) => g.ticks.find(([x]) => x === r)[1];
    const counted = (await one("SELECT count(*)::int AS n FROM public.licence_device d JOIN public.membership m ON m.user_id=d.user_id AND m.tenant_id=d.tenant_id WHERE d.status='active' AND m.status='active'")).n; assert.match(await a.getByTestId('team-summary').innerText(), new RegExp(`3 people[^]*${counted} computers`)); assert.equal(await a.getByTestId('share-grid').count(), 0, 'The table is read before anyone opens it');
    await go(a, 'settings-grid'); await a.getByTestId('share-grid').waitFor(); await until('The address does not name the page', () => a.evaluate(() => location.hash === '#settings-team')); await a.getByTestId('share-grid-sales_rep-contracts').uncheck(); await shot(a, '12-one-page');
    // Closing the table keeps the tick; an Owner finds the buttons of the list without scrolling sideways; the names in the table come with their address.
    await a.getByTestId('team-grid').locator('summary').first().click(); await a.getByTestId('share-grid-save').waitFor({ state: 'hidden' }); await a.getByTestId('team-grid').locator('summary').first().click(); assert.equal(await a.getByTestId('share-grid-sales_rep-contracts').isChecked(), false, 'Closing the table lost a tick');
    await line('Maria Rep').getByTestId('people-remove').scrollIntoViewIfNeeded(); await a.getByTestId('roles-people').evaluate(e => { for (const x of [e, ...e.querySelectorAll('*')]) x.scrollLeft = 0; });
    assert.ok(await line('Maria Rep').getByTestId('people-remove').evaluate(b => { const r = b.getBoundingClientRect(); return r.right <= innerWidth && b.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)); }), 'Remove is hidden beside the list');
    assert.ok((await a.getByTestId('share-grid-preview').locator('option').allTextContents()).includes(`Maria Rep (${maria.email})`)); if (shots) await a.screenshot({ path: `test-results/invite-flow-${channel}-13-whole-page.png`, fullPage: true });
    await line('Maria Rep').getByTestId('people-edit').click(); await a.getByTestId('people-dialog-role').selectOption('accountant'); await a.getByTestId('people-dialog-save').click(); await until('The accountant role did not go out', async () => (await gridOf()).people.find(x => x.userId === maria.userId)?.role === 'accountant');
    assert.equal(await a.getByTestId('share-grid-sales_rep-contracts').isChecked(), false, 'The tick that was not saved yet is gone'); await a.getByTestId('share-grid-save').click(); await until('The table did not go out', async () => !ticksOf(await gridOf(), 'sales_rep').includes('contracts'));
    assert.equal((await gridOf()).people.find(x => x.userId === maria.userId).role, 'accountant', 'Saving the table took the role back');
    // PR 5.2: the plain table above follows by itself, and the PDF is built from the same settings.
    await a.getByTestId('who-sees-prices-sales_rep').filter({ hasText: 'Customer contract prices' }).waitFor({ timeout: 20000 }); assert.equal(await a.getByTestId('who-sees-cost-sales_rep').getAttribute('data-state'), 'never'); assert.equal(await a.getByTestId('who-sees-table').getAttribute('data-own'), 'yes');
    assert.ok(await a.getByTestId('who-sees-table').evaluate(e => { const box = e.parentElement.getBoundingClientRect(); return [...e.querySelectorAll('thead th')].every(h => h.getBoundingClientRect().right <= box.right + 1 && h.scrollWidth <= h.clientWidth + 1); }), 'A role is out of view in the plain table');
    const [file] = await Promise.all([a.waitForEvent('download'), a.getByTestId('who-sees-pdf').click()]); assert.match(file.suggestedFilename(), /^rebatehq-who-sees-what-.*[.]pdf$/);
    if (shots) { await file.saveAs('test-results/who-sees-what.pdf'); await a.getByTestId('who-sees').screenshot({ path: 'test-results/invite-flow-' + channel + '-14-who-sees.png' }); }
    await a.getByTestId('code-check-change').click(); await until('The code check did not go out', async () => (await gridOf()).requireCode === true); await a.getByTestId('code-check-now').and(a.locator('[data-on="yes"]')).waitFor(); const after = await gridOf(); assert.ok(!ticksOf(after, 'sales_rep').includes('contracts') && after.people.find(x => x.userId === maria.userId).role === 'accountant');
    await a.getByTestId('relay-panel').waitFor(); assert.equal(await a.getByTestId('relay-own-fingerprint').isVisible(), false, 'Codes stand on the open page'); checks.onePage = true;
  }
  // Removing asks first; then the server shuts them out and everyone else has new keys at once.
  stage = 'remove'; await line('Maria Rep').getByTestId('people-remove').click(); await a.getByTestId('people-remove-dialog').getByRole('button', { name: 'Cancel', exact: true }).click(); assert.equal((await one('SELECT status FROM public.membership WHERE user_id=$1::uuid', [maria.userId])).status, 'active');
  await line('Maria Rep').getByTestId('people-remove').click(); await a.getByTestId('people-remove-dialog').filter({ hasText: 'Remove Maria Rep from the workspace?' }).waitFor(); await shot(a, '10-remove'); const t1 = Date.now(); await a.getByTestId('people-remove-yes').click(); await line('Maria Rep').filter({ hasText: 'Removed' }).waitFor(); await removedNote(maria.email); const removedMs = Date.now() - t1;
  if (codeCheck) { await a.getByTestId('people-finishing').filter({ hasText: 'Maria Rep' }).filter({ hasText: 'waiting for its code' }).waitFor(); await line(manager.email).getByTestId('people-remove').click(); await a.getByTestId('people-remove-yes').click(); await line(manager.email).filter({ hasText: 'Removed' }).waitFor(); await removedNote(manager.email); }
  assert.equal((await one('SELECT status FROM public.membership WHERE user_id=$1::uuid', [maria.userId])).status, 'suspended'); assert.ok(!(await one('SELECT device_ids FROM public.relay_epoch ORDER BY epoch_number DESC LIMIT 1')).device_ids.includes(maria.deviceId), 'the newest keys are still for the computer of the person who was removed'); assert.equal(await a.getByTestId('people-finishing').count(), 0);
  await line('Maria Rep').getByTestId('people-invite-again').click(); assert.equal(await a.getByTestId('people-invite-email').inputValue(), maria.email); await a.getByTestId('people-invite-dialog').getByRole('button', { name: 'Cancel', exact: true }).click(); await shot(a, '11-removed');
  // Without the server the page says so, and nobody who was removed comes back with the next visit.
  offline = true; await go(a, 'home'); await a.getByTestId('people').waitFor({ state: 'detached' }); await go(a, 'settings-team'); await a.getByTestId('people-unchecked').waitFor(); await line('Maria Rep').filter({ hasText: 'Removed' }).waitFor(); offline = false;
  assert.equal(await a.evaluate(() => window.__samePage), 1, 'the page was loaded again'); assert.deepEqual([...new Set(sent.slice(sentBefore).filter(s => s.who === 'owner' && !s.path.startsWith('/api/relay')).map(s => s.method + ' ' + s.path.replace(/[0-9a-f-]{36}$/, ':id')))].sort(), ['DELETE /api/invites/:id', 'DELETE /api/users/:id', 'PATCH /api/users/:id', 'POST /api/invites'], 'Something else was sent');
  checks.people = { oneLoad: true, removedMs, invited: true, sentAgain: true, cancelled: true, accessFollowsRole: true };
  await Promise.all(inspections); assert.deepEqual(failures, []); console.log('INVITE FLOW PASS', channel, codeCheck ? 'code check' : 'automatic', JSON.stringify(checks), JSON.stringify(stages));
} catch (e) {
  console.error('INVITE FLOW FAIL at', stage, JSON.stringify(stages), String(e.message).split('\n').slice(0, 4).join(' | ').slice(0, 700)); for (const [n, p] of [['owner', a], ['person', b], ['third', c]]) if (p) { await p.screenshot({ path: `test-results/invite-flow-${channel}-fail-${n}.png` }).catch(() => {}); console.error(n + ':', (await p.locator('main').first().innerText().catch(() => '')).replace(/\s+/g, ' ').slice(0, 500)); }
  process.exitCode = 1;
} finally { await browser.close(); await db.close(); }
