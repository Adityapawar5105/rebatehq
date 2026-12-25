// Review R3 (28 Nov 2026; review blocker B4): the invite → accept → device approval path, end to end against the real
// local stack. An Owner invites a colleague through the app's own form; the app sends the invitation through its normal
// Resend call, which CI points (RESEND_API_URL) at the small receiver below; the colleague opens the link, signs in by
// a real magic link from the local mail server, joins as a Sales Rep with a seat, and their device waits until the Owner
// approves it; then their vault opens with an active licence. Rate limits run through a real Redis behind an
// Upstash-compatible endpoint, as in production (CI starts it). No auth bypass and no admin key in the browser.
import assert from 'node:assert/strict';
import http from 'node:http';
import { randomUUID } from 'node:crypto';
import { writeFile, mkdir } from 'node:fs/promises';
import { chromium } from '@playwright/test';
import pg from 'pg';
import { signInLocal, localUrl, localDatabaseUrl, emailLink, emailCode, openEmailLink } from './vault-test-auth.mjs';

import { pathToFileURL } from 'node:url';
import { keepRecoveryCode } from './recovery-step.mjs';
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await inviteGate();

export async function inviteGate(probe) {
const channel = process.argv.find(v => v.startsWith('--browser='))?.split('=')[1] ?? 'chromium';
const base = process.env.VAULT_TEST_URL ?? 'http://localhost:3000';
localUrl(base, 'Invite gate app');
for (const name of ['UPSTASH_REDIS_REST_URL', 'UPSTASH_REDIS_REST_TOKEN', 'RESEND_API_KEY', 'RESEND_API_URL', 'EMAIL_FROM', 'VAULT_MAIL_URL', 'NEXT_PUBLIC_SUPABASE_URL'])
  assert.ok(process.env[name], `The invite gate needs ${name} (the app server must run with the same values)`);
const receiver = localUrl(process.env.RESEND_API_URL, 'Invitation email receiver');
const db = new pg.Client({ connectionString: localDatabaseUrl(process.env.SEED_DATABASE_URL, 'Invite gate database').href });
const passphrase = 'invite-gate-passphrase-' + randomUUID(), invitee = `invite-gate-${randomUUID()}@example.test`;
const checks = {}, outbox = [], hits = [];

// The Resend stand-in: accepts only the app's bearer key and the Resend request shape, and records the message.
const server = http.createServer((req, res) => {
  let body = '';
  req.on('data', c => { body += c; if (body.length > 65536) req.destroy(); });
  req.on('end', () => {
    // CI #300: record every request (method, path, whether the key matched, which fields came) for the diagnostics.
    const hit = { method: req.method, url: req.url, keyMatches: req.headers.authorization === 'Bearer ' + process.env.RESEND_API_KEY, contentType: req.headers['content-type'] };
    hits.push(hit);
    if (req.method !== 'POST' || req.url !== '/emails' || !hit.keyMatches) { hit.answer = 401; res.writeHead(401).end(); return; }
    try { const m = JSON.parse(body); hit.fields = Object.keys(m); assert.ok(m.from && Array.isArray(m.to) && m.subject && m.text && m.html); outbox.push(m); hit.answer = 200; res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ id: randomUUID() })); }
    catch { hit.answer = 422; res.writeHead(422).end(); }
  });
});
await new Promise(r => server.listen(Number(receiver.port), receiver.hostname, r));

async function until(test, message, ms = 60000) { const end = Date.now() + ms; for (;;) { const v = await test(); if (v) return v; if (Date.now() > end) throw new Error(message); await new Promise(r => setTimeout(r, 500)); } }
async function createVault(page, owner) {
  await page.getByLabel('Vault passphrase').fill(passphrase); await page.getByLabel('Type the passphrase again').fill(passphrase);
  // PR 1.5: an invited person gives their own name; only a workspace's first vault names a Pricing Owner.
  await page.getByLabel(/^(Pricing Owner \(name\)|Your name)$/).fill(owner); await keepRecoveryCode(page); await page.getByRole('button', { name: 'Create encrypted vault', exact: true }).click();
  await page.getByRole('button', { name: 'Lock vault', exact: true }).waitFor({ timeout: 120000 });
}
const tone = page => page.getByTestId('licence-status').getAttribute('data-tone');

const browser = await chromium.launch({ headless: true });
try {
  await mkdir('test-results', { recursive: true });
  await db.connect();
  const options = { viewport: { width: 1365, height: 900 }, serviceWorkers: 'block' };

  // 1. The Owner: a workspace with a Scale licence and their own (first, so auto-approved) device and vault.
  const ownerContext = await browser.newContext(options), ownerPage = probe ? await probe.page(ownerContext, "A") : await ownerContext.newPage(); ownerPage.setDefaultTimeout(45000);
  const owner = await signInLocal(ownerContext, ownerPage, base);
  await createVault(ownerPage, 'Invite gate owner');
  await until(async () => (await tone(ownerPage)) === 'ok', 'The Owner\'s licence did not turn active');
  if (probe) await probe.seed(ownerPage);
  // PR 5.1a: in the two-account test the Owner does everything on one page load: invites and approves without leaving the vault.
  const onPage = async hash => { await ownerPage.evaluate(h => { location.hash = h; }, hash); }, inviteHere = async (email, role) => { await onPage('settings-team'); await ownerPage.getByTestId('people-invite').click(); await ownerPage.getByTestId('people-invite-email').fill(email); await ownerPage.getByTestId('people-invite-role').selectOption(role); await ownerPage.getByTestId('people-invite-send').click(); };
  checks.ownerReady = { tenant: true, deviceActive: true };

  // PR 3.5: one more person joins the same way, in a browser of their own: invited by the Owner, with a vault, let in by one Approve.
  const joinAs = async (role, name, actor) => {
    const email = `invite-gate-${randomUUID()}@example.test`;
    await inviteHere(email, role);
    const sent = await until(() => outbox.find(m => m.to.includes(email)), 'The app sent no second invitation email', 20000), url = (sent.text.match(/https?:\/\/\S+\/invite\/[A-Za-z0-9_-]{43}/) || [])[0];
    const context = await browser.newContext(options), page = await probe.page(context, actor); page.setDefaultTimeout(45000);
    await page.goto(url); await page.getByLabel('Work email').fill(email); await page.getByRole('button', { name: 'Email me a sign-in link', exact: true }).click(); await page.getByRole('heading', { name: 'Check your inbox', exact: true }).waitFor();
    await openEmailLink(page, await emailLink(new URL(process.env.VAULT_MAIL_URL), email, new URL(process.env.NEXT_PUBLIC_SUPABASE_URL)), base); await page.waitForURL(u => u.pathname === '/home', { timeout: 60000 });
    await page.getByRole('button', { name: /Create encrypted vault|Unlock vault/ }).waitFor(); await createVault(page, name); await page.getByTestId('waiting-status').filter({ hasText: 'to approve this computer' }).waitFor();
    await onPage('home');
    const row = ownerPage.getByTestId('needs-you-row').filter({ hasText: name }); await row.waitFor({ timeout: 60000 }); await row.getByTestId('needs-you-approve').click();
    await page.getByTestId('waiting').waitFor({ state: 'detached', timeout: 90000 });
    return page;
  };

  // 2. The invitation, through the app's own form and its normal Resend call.
  if (!probe) { await ownerPage.goto(new URL('/account/users', base).href);
  await ownerPage.locator('#invite-email').fill(invitee); await ownerPage.locator('#invite-role').selectOption('sales_rep'); // 11 Dec 2026: the form lists the RebateHQ roles; Sales Rep is sent as workspace access 'rep'
  assert.match(await ownerPage.getByTestId('invite-role-help').innerText(), /Workspace access: Rep/, 'The invite form does not say which workspace access the role needs'); }
  const [answer] = await Promise.all([
    ownerPage.waitForResponse(r => new URL(r.url()).pathname === '/api/invites' && r.request().method() === 'POST'),
    probe ? inviteHere(invitee, 'sales_rep') : ownerPage.getByRole('button', { name: 'Invite user', exact: true }).click(),
  ]);
  if (!answer.ok()) { const body = await answer.json().catch(() => ({})); throw new Error(`The invite request answered ${answer.status()}: ${body.error ?? '(no message)'}; receiver saw ${JSON.stringify(hits)}`); }
  probe?.mark("t_invite_sent");
  const mail = await until(() => outbox.find(m => m.to.includes(invitee)), 'The app sent no invitation email; receiver saw ' + JSON.stringify(hits), 20000);
  probe?.mark("t_link_received");
  assert.equal(mail.from, process.env.EMAIL_FROM);
  const inviteUrl = (mail.text.match(/https?:\/\/\S+\/invite\/[A-Za-z0-9_-]{43}/) || [])[0];
  assert.ok(inviteUrl && new URL(inviteUrl).origin === new URL(base).origin, 'The invitation has no link to this app');
  assert.ok(mail.html.includes(inviteUrl), 'The HTML and text invitations differ');
  const pending = await db.query("SELECT role FROM public.invite WHERE tenant_id=$1::uuid AND email=$2 AND accepted_at IS NULL AND revoked_at IS NULL", [owner.tenantId, invitee]);
  assert.equal(pending.rows[0]?.role, 'rep', 'The invitation row is missing or has the wrong role');
  checks.invitationSent = { viaResendCall: true, linkToApp: true, rowRole: 'rep' };

  // 3. The colleague opens the link, asks for a sign-in link on the invitation page, and follows the real magic link.
  const inviteeContext = await browser.newContext(options), inviteePage = probe ? await probe.page(inviteeContext, "B") : await inviteeContext.newPage(); inviteePage.setDefaultTimeout(45000);
  await inviteePage.goto(inviteUrl);
  await inviteePage.getByLabel('Work email').fill(invitee);
  await inviteePage.getByRole('button', { name: 'Email me a sign-in link', exact: true }).click();
  await inviteePage.getByRole('heading', { name: 'Check your inbox', exact: true }).waitFor(); // UI audit I04: the sent state
  const link = await emailLink(new URL(process.env.VAULT_MAIL_URL), invitee, new URL(process.env.NEXT_PUBLIC_SUPABASE_URL));
  await openEmailLink(inviteePage, link, base); await inviteePage.waitForURL(u => u.pathname === '/home', { timeout: 60000 });
  probe?.mark("t_b_signed_in");
  const joined = await db.query("SELECT m.role,m.status,(SELECT count(*)::int FROM public.licence_seat s WHERE s.tenant_id=m.tenant_id AND s.user_id=m.user_id) AS seats,(SELECT accepted_at IS NOT NULL FROM public.invite i WHERE i.tenant_id=m.tenant_id AND i.email=m.email) AS accepted FROM public.membership m WHERE m.tenant_id=$1::uuid AND m.email=$2", [owner.tenantId, invitee]);
  assert.deepEqual(joined.rows[0], { role: 'rep', status: 'active', seats: 1, accepted: true }, 'Accepting did not make an active Sales Rep with a seat');
  checks.invitationAccepted = { realMagicLink: true, role: 'rep', seat: true };

  // 4. The colleague's device waits for the Owner: not the workspace's first device, so it starts pending.
  await inviteePage.getByRole('button', { name: /Create encrypted vault|Unlock vault/ }).waitFor();
  const device = await until(async () => (await db.query("SELECT d.id,d.status FROM public.licence_device d JOIN public.membership m ON m.tenant_id=d.tenant_id AND m.user_id=d.user_id WHERE d.tenant_id=$1::uuid AND m.email=$2", [owner.tenantId, invitee])).rows[0], 'The colleague\'s device did not register');
  assert.equal(device.status, 'pending', 'A second device was approved without the Owner');
  checks.devicePending = { status: 'pending' };

  // 5. PR 1.5: the colleague sets up their vault while they wait, and the Owners get one email that somebody waits.
  await createVault(inviteePage, 'Invite gate colleague'); probe?.mark("t_b_vault_ready");
  await inviteePage.getByTestId('waiting-status').filter({ hasText: 'to approve this computer' }).waitFor();
  await until(async () => (await db.query('SELECT 1 FROM public.relay_device_key WHERE id=$1::uuid', [device.id])).rowCount === 1, 'The waiting device did not register its key');
  const notice = await until(() => outbox.find(m => /is waiting to join RebateHQ$/.test(m.subject)), 'No email said that somebody waits', 20000);
  assert.ok(notice.html.includes('/home') && !notice.to.includes(invitee)); assert.equal(outbox.filter(m => m.subject === notice.subject).length, new Set(outbox.filter(m => m.subject === notice.subject).map(m => m.to[0])).size, 'An Owner got the notice twice');
  checks.setUpWhileWaiting = { vault: true, keyRegistered: true, ownerTold: true };
  // The Licence page sends the Owner to Home, where one Approve lets the person in with the role on their invitation.
  if (!probe) { await ownerPage.goto(new URL('/account/licence', base).href); await ownerPage.getByTestId('approve-on-home').waitFor(); }
  if (probe) await onPage('home'); else { await ownerPage.goto(new URL('/home', base).href); await ownerPage.getByLabel('Vault passphrase').fill(passphrase); await ownerPage.getByRole('button', { name: 'Unlock vault', exact: true }).click(); await ownerPage.getByRole('button', { name: 'Lock vault', exact: true }).waitFor({ timeout: 120000 }); }
  const card = ownerPage.getByTestId('needs-you-row'); await card.filter({ hasText: 'Invite gate colleague' }).waitFor({ timeout: 60000 });
  assert.equal(await card.getByTestId('needs-you-role').inputValue(), 'sales_rep', 'The card does not show the role on the invitation');
  probe?.mark("t_approve_clicked");
  await card.getByTestId('needs-you-approve').click();
  await until(async () => (await db.query('SELECT status FROM public.licence_device WHERE id=$1::uuid', [device.id])).rows[0]?.status === 'active', 'Approving did not activate the device').catch(async error => {
    // CI #711 (25 Dec 2026) stopped here and kept nothing of what the Owner's page said.
    const said = await ownerPage.locator('[role="alert"],[data-testid="needs-you-status"],[data-testid="needs-you-approve"]').allInnerTexts().catch(() => ['(the page did not answer)']);
    await ownerPage.screenshot({ path: 'test-results/invite-approve-failure.png', fullPage: true }).catch(() => {});
    throw new Error(`${error.message}; the Owner's page said ${JSON.stringify(said.filter(x => x.trim()).map(x => x.replaceAll(invitee, 'the colleague').slice(0, 300)))}`);
  });
  probe?.mark("t_device_approved");
  checks.deviceApproved = { byOwner: true };
  await ownerPage.getByTestId('needs-you-status').filter({ hasText: 'is approved' }).waitFor({ timeout: 60000 });
  if (!probe) await ownerPage.goto(new URL('/account/licence', base).href); else return await probe.run({ ownerPage, inviteePage, db, owner, device, passphrase, joinAs, base, mails: email => outbox.filter(m => m.to.includes(email)).map(m => (m.text.match(/\/invite\/([A-Za-z0-9_-]{43})/) || [])[1]) });
  // Pre-pilot audit (5 Dec 2026): the seat picker lists members by email with their role and seat state, not a user ID.
  const seatOption = ownerPage.getByTestId('seat-member').locator('option', { hasText: invitee });
  assert.equal(await seatOption.count(), 1, 'The seat picker does not list the colleague by email');
  assert.equal(await seatOption.getAttribute('data-seat'), 'yes', 'The seat picker does not show the colleague\'s seat');
  // CI #352: a one-off isDisabled() read said false here. Wait for the state instead of reading it once (the page is
  // still settling after the Approve click), and show the option's HTML if it never comes.
  const seatDisabled = await ownerPage.waitForFunction(email => [...document.querySelectorAll('[data-testid="seat-member"] option')].find(o => o.textContent.includes(email))?.disabled === true, invitee, { timeout: 10000 }).then(() => true, () => false);
  assert.ok(seatDisabled, 'A member who holds a seat can be given another: ' + await seatOption.evaluate(o => o.outerHTML));
  assert.match(await seatOption.textContent() ?? '', /Rep · Has a seat/, 'The seat picker does not show the role and seat state');
  checks.seatPicker = { byEmail: true, roleAndSeat: true };

  // 6. The colleague's screen lets them in by itself, with an active licence.
  await inviteePage.getByTestId('waiting').waitFor({ state: 'detached', timeout: 90000 });
  await until(async () => (await tone(inviteePage)) === 'ok', 'The colleague\'s licence did not turn active after approval');
  checks.inviteeLicensed = { tone: 'ok' };

  // 7. Stress test plan F2 (15 Dec 2026): the Owner removes the colleague in Account › Users and invitations, after a
  //    confirm step. Their membership is suspended, no device of theirs stays active, and their own session can no longer
  //    reach the workspace: the next API call answers 401 (every app context requires an active membership).
  assert.equal((await inviteePage.request.get(new URL('/api/licence/devices', base).href)).status(), 200, 'The colleague could not reach the workspace before removal');
  await ownerPage.goto(new URL('/account/users', base).href);
  const memberRow = ownerPage.locator(`[data-testid="users-row"][data-email="${invitee}"]`);
  // Use the same approved device and authenticated browser before and after removal.
  const sharingStatus = async mode => {
    const url = new URL('/api/relay',base);
    url.searchParams.set('mode',mode);
    url.searchParams.set('device',device.id);
    const response=await inviteePage.request.get(url.href);
    try { return response.status(); } finally { await response.dispose(); }
  };
  for(const mode of ['directory','sync']) assert.equal(await sharingStatus(mode),200,'Active colleague cannot read '+mode);
  const startRemoval=memberRow.getByTestId('users-remove');
  await until(()=>startRemoval.isEnabled(),'Removal did not become interactive');
  await startRemoval.focus();
  assert.ok(await startRemoval.evaluate(el=>el===document.activeElement),'Could not focus removal');
  await ownerPage.keyboard.press('Enter');
  const keep=memberRow.getByTestId('users-keep');
  await until(()=>keep.evaluate(el=>el===document.activeElement),'Confirmation did not focus the safe action');
  assert.match(await keep.getAttribute('aria-describedby'),/^removal-note-/);
  await keep.press('Escape');
  await until(()=>startRemoval.evaluate(el=>el===document.activeElement),'Cancelled removal lost keyboard focus');
  await startRemoval.click();
  const [removal] = await Promise.all([
    ownerPage.waitForResponse(r => new URL(r.url()).pathname.startsWith('/api/users/') && r.request().method() === 'DELETE'),
    memberRow.getByTestId('users-remove-confirm').click(),
  ]);
  assert.ok(removal.ok(), `Removing the colleague answered ${removal.status()}`);
  await until(async () => (await memberRow.getAttribute('data-status')) === 'suspended', 'The removed colleague still shows as active');
  const removed = await db.query("SELECT m.status,(SELECT count(*)::int FROM public.licence_seat s WHERE s.tenant_id=m.tenant_id AND s.user_id=m.user_id) AS seats,(SELECT count(*)::int FROM public.licence_device d WHERE d.tenant_id=m.tenant_id AND d.user_id=m.user_id AND d.status='active') AS devices FROM public.membership m WHERE m.tenant_id=$1::uuid AND m.email=$2", [owner.tenantId, invitee]);
  assert.equal(removed.rows[0]?.status, 'suspended', 'Removing did not suspend the membership');
  assert.equal(removed.rows[0]?.devices, 0, 'A removed member kept an active device');
  assert.equal((await inviteePage.request.get(new URL('/api/licence/devices', base).href)).status(), 401, 'A removed member still reaches the workspace');
  const audited = await db.query("SELECT count(*)::int AS n FROM public.audit_log WHERE tenant_id=$1::uuid AND action='membership.removed'", [owner.tenantId]);
  assert.equal(audited.rows[0].n, 1, 'The removal was not audited');
  for(const mode of ['directory','sync']) assert.equal(await sharingStatus(mode),401,'Removed colleague retained '+mode+' access');
  checks.sharingRevocation = { directoryDenied:true,syncDenied:true,keyboardCancel:true };
  // PR 2.1: Restore access sends an invitation; the person stays removed until they accept it.
  await memberRow.locator('select').selectOption('rep'); await memberRow.getByTestId('users-restore').click(); await ownerPage.getByTestId('users-message').filter({ hasText: 'once they accept it' }).waitFor();
  const again = await db.query("SELECT m.status,(SELECT count(*)::int FROM public.invite i WHERE i.tenant_id=m.tenant_id AND i.email=m.email AND i.accepted_at IS NULL AND i.revoked_at IS NULL) AS open FROM public.membership m WHERE m.tenant_id=$1::uuid AND m.email=$2", [owner.tenantId, invitee]);
  assert.deepEqual(again.rows[0], { status: 'suspended', open: 1 }, 'Restore access did not send one invitation, or gave access back without being asked');
  checks.memberRemoved = { suspended: true, invitedAgain: true, activeDevices: 0, seatReleased: removed.rows[0].seats === 0, apiAfter: 401, audited: true };

  // 8. Stress test plan F2: the Owner cancels a pending invitation; its row goes and the invitation is revoked.
  const second = `invite-gate-cancel-${randomUUID()}@example.test`;
  await ownerPage.locator('#invite-email').fill(second); await ownerPage.locator('#invite-role').selectOption('sales_rep');
  const [sent] = await Promise.all([
    ownerPage.waitForResponse(r => new URL(r.url()).pathname === '/api/invites' && r.request().method() === 'POST'),
    ownerPage.getByRole('button', { name: 'Invite user', exact: true }).click(),
  ]);
  assert.ok(sent.ok(), `The second invitation answered ${sent.status()}`);
  await ownerPage.reload();
  const inviteRow = ownerPage.locator(`[data-testid="invite-row"][data-email="${second}"]`);
  const [cancelled] = await Promise.all([
    ownerPage.waitForResponse(r => new URL(r.url()).pathname.startsWith('/api/invites/') && r.request().method() === 'DELETE'),
    inviteRow.getByTestId('invite-cancel').click(),
  ]);
  assert.ok(cancelled.ok(), `Cancelling the invitation answered ${cancelled.status()}`);
  await inviteRow.waitFor({ state: 'detached' });
  const revoked = await db.query('SELECT revoked_at IS NOT NULL AS revoked FROM public.invite WHERE tenant_id=$1::uuid AND email=$2', [owner.tenantId, second]);
  assert.equal(revoked.rows[0]?.revoked, true, 'Cancelling did not revoke the invitation');
  checks.invitationCancelled = { rowGone: true, revoked: true };

  // 9. PR 2.1: a person who already belongs to another workspace is invited. They type their address in capitals, as people do: it is
  // the same account. They read why the invitation was not accepted, the invitation stays open, and they go on to their own workspace.
  const elsewhere = `invite-gate-elsewhere-${randomUUID()}@example.test`;
  await ownerPage.locator('#invite-email').fill(elsewhere); await ownerPage.locator('#invite-role').selectOption('sales_rep'); await ownerPage.getByRole('button', { name: 'Invite user', exact: true }).click();
  const thirdMail = await until(() => outbox.find(m => m.to.includes(elsewhere)), 'The app sent no third invitation', 20000), thirdUrl = (thirdMail.text.match(/https?:\/\/\S+\/invite\/[A-Za-z0-9_-]{43}/) || [])[0];
  const thirdContext = await browser.newContext(options), thirdPage = await thirdContext.newPage(); thirdPage.setDefaultTimeout(45000);
  await thirdPage.goto(thirdUrl); await thirdPage.getByLabel('Work email').fill(elsewhere.toUpperCase()); await thirdPage.getByRole('button', { name: 'Email me a sign-in link', exact: true }).click();
  await thirdPage.getByRole('heading', { name: 'Check your inbox', exact: true }).waitFor();
  const thirdCode = await emailCode(new URL(process.env.VAULT_MAIL_URL), elsewhere, new URL(process.env.NEXT_PUBLIC_SUPABASE_URL));
  const accounts = await db.query('SELECT id,email FROM auth.users WHERE lower(email)=$1', [elsewhere]); assert.deepEqual(accounts.rows.map(r => r.email), [elsewhere], 'An address in capitals did not give one lower-case account');
  const theirs = randomUUID(); await db.query("INSERT INTO public.tenant(tenant_id,name) VALUES($1::uuid,'Their own workspace')", [theirs]); await db.query("INSERT INTO public.membership(tenant_id,user_id,email,role) VALUES($1::uuid,$2::uuid,$3,'owner')", [theirs, accounts.rows[0].id, elsewhere]);
  // PR 2.2: they read the email on another device and type its code here: first a wrong one, then the right one.
  await thirdPage.getByTestId('login-enter-code').click(); const codeForm = thirdPage.getByTestId('login-code'), codeBox = thirdPage.getByLabel('6-digit code from the email');
  await codeBox.fill(thirdCode === '000000' ? '000001' : '000000'); await codeForm.getByRole('button', { name: 'Sign in', exact: true }).click(); await codeForm.getByRole('alert').filter({ hasText: 'That code did not work' }).waitFor();
  assert.equal((await thirdPage.request.get(new URL('/api/licence/devices', base).href)).status(), 401, 'A wrong code signed someone in');
  await codeBox.fill(thirdCode.slice(0, 3) + ' ' + thirdCode.slice(3)); await codeForm.getByRole('button', { name: 'Sign in', exact: true }).click(); await thirdPage.waitForURL(u => u.pathname === '/invite/other-workspace', { timeout: 60000 });
  const told = await thirdPage.getByTestId('invite-other-workspace').innerText(); assert.match(told, /already belongs to another RebateHQ workspace/); assert.ok(told.includes(elsewhere), 'The page does not show the exact address');
  assert.equal((await db.query('SELECT accepted_at FROM public.invite WHERE tenant_id=$1::uuid AND email=$2', [owner.tenantId, elsewhere])).rows[0].accepted_at, null, 'The invitation was used up');
  await thirdPage.getByRole('link', { name: 'Open my workspace', exact: true }).click(); await thirdPage.waitForURL(u => u.pathname === '/home');
  // PR 2.2: they sign out of every device; no session of theirs is left.
  const sessions = async () => (await db.query('SELECT count(*)::int AS n FROM auth.sessions WHERE user_id=$1::uuid', [accounts.rows[0].id])).rows[0].n; assert.ok(await sessions() >= 1, 'The code made no session');
  // They have no vault here yet, so the screen shows no workspace menu: the same choice is under the card.
  await thirdPage.getByRole('button', { name: 'Create encrypted vault', exact: true }).waitFor(); await thirdPage.getByTestId('sign-out-all').click(); await thirdPage.getByTestId('sign-out-all-yes').click(); await thirdPage.waitForURL(u => u.pathname === '/login'); assert.equal(await sessions(), 0, 'Signing out of all devices left a session');
  // Asked directly, without the app's own lower-casing, Supabase still knows the same account.
  await fetch(new URL('/auth/v1/otp', process.env.NEXT_PUBLIC_SUPABASE_URL), { method: 'POST', headers: { apikey: process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY, 'content-type': 'application/json' }, body: JSON.stringify({ email: elsewhere.toUpperCase(), create_user: true }) }).then(r => assert.ok(r.ok || r.status === 429, 'Supabase answered ' + r.status));
  assert.equal((await db.query('SELECT count(*)::int AS n FROM auth.users WHERE lower(email)=$1', [elsewhere])).rows[0].n, 1, 'Supabase made a second account for the same address');
  checks.signInCode = { wrongRefused: true, rightSignsIn: true, everywhereEndsSessions: true };
  checks.otherWorkspace = { oneAccountAnyCase: true, toldWhy: true, exactAddress: true, invitationOpen: true }; await thirdContext.close();

  const count = Object.keys(checks).length;
  assert.equal(count, 13, 'The number of invite gate checks changed: a step was skipped, or one was added and this count was not updated');
  await writeFile(`test-results/invite-gate-${channel}.json`, JSON.stringify({ date: new Date().toISOString(), browser: browser.version(), checks }, null, 2));
  console.log(`Invite gate: ${count} checks passed (${channel}, real authenticated local Supabase).`);
} finally {
  await browser.close().catch(() => {}); await db.end().catch(() => {}); server.close();
}
}
