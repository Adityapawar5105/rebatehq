// Team simulation (24 Dec 2026, at the owner's request): a team with sharing and cloud copies both on, in the real app with real sign-in, Postgres, Storage and
// invitations on the disposable local stack. Three people on six computers: the Owner (two), a Sales Rep (two, and a third when they come back as an Accountant) and a Pricing Owner. It covers what no other
// gate does together: a colleague's second computer, a price changed on the Owner's other computer and the first one coming back, signing out with the vault
// and coming back, two people changing one list at the same moment, a removed person who is invited back, and the Owner taking the permission away. Then everything the server was sent, answered and keeps is searched.
// It does not replace the tests on two real laptops (docs/TESTS_AFTER_PHASE_8.md): one machine, no real inbox, no sleep, no bad network.
import assert from 'node:assert/strict';
import { readFile, writeFile } from 'node:fs/promises';
import pg from 'pg';
import { inviteGate } from './test-invite-browser.mjs';
import { markedData, markedValues, plant, planted } from './marked-data.mjs';
import { assertSealed, finder, scanDatabase, seeUploads, watch } from './readable-scan.mjs';
import { emailLink, localDatabaseUrl, localUrl, openEmailLink, signInAgain } from './vault-test-auth.mjs';
import { keepRecoveryCode } from './recovery-step.mjs';
import { COST_SQL } from './cost-packs.mjs';

const root = 'tests/fixtures/sharing-sample/', files = ['price-book', 'item-master', 'customer-list', 'vendor-cost'], text = Object.fromEntries(await Promise.all(files.map(async n => [n, await readFile(root + n + '.csv', 'utf8')])));
const marked = markedData(), secrets = [], markers = [...markedValues(marked), ...new Set(Object.values(text).join(' ').match(/SHAREMARK-[A-Z0-9-]+/g))], look = finder(markers);
const contexts = [], failures = [], steps = {}; let step = 'the team is made', at = Date.now();
const next = name => { steps[step] = Date.now() - at; at = Date.now(); step = name; console.log('Step:', name); };
const pause = ms => new Promise(r => setTimeout(r, ms)), until = async (what, ok, ms = 90000) => { const end = Date.now() + ms; for (;;) { const v = await ok(); if (v) return v; if (Date.now() > end) throw new Error(what); await pause(300); } };
async function computer(context) {
  contexts.push(watch(context, look)); await seeUploads(context); const page = await context.newPage(); page.setDefaultTimeout(45000); page.on('pageerror', e => failures.push(e.message.slice(0, 160))); return page;
}
const go = (p, hash) => p.evaluate(h => { location.hash = h; }, hash), button = (p, name) => p.getByRole('button', { name, exact: true }), locked = p => button(p, 'Lock vault'), lines = p => p.getByTestId('line-count').innerText();
/** `first`: the files for a vault that has none of them yet. */
async function importPrice(p, price, first = null, other = second) {
  await go(p, 'home'); await p.getByTestId('after-import').waitFor({ state: 'detached' }); await go(p, 'data-hub-import');
  const csv = n => ({ name: n + '.csv', mimeType: 'text/csv', buffer: Buffer.from(n === 'price-book' ? text[n].replace('111.11', price).replace('42.42', other) : text[n]) });
  await (first ? p.getByTestId('studio-files') : p.getByLabel('Replace price-book.csv', { exact: true })).setInputFiles((first ?? ['price-book']).map(csv));
  await button(p, 'Review import').click(); await button(p, 'Confirm and import locally').click();
  // What the page says is the reason; without it a run on GitHub can only be guessed at (run #92).
  await p.getByTestId('after-import').waitFor().catch(async e => { throw new Error('the import did not finish; the page says: ' + (await p.getByRole('alert').allInnerTexts()).join(' | ').slice(0, 400), { cause: e }); });
}
const result = (p, price) => p.getByTestId('price-check-result').filter({ hasText: price });
const check = async (p, item = 'SHR-ITEM-001') => { await go(p, 'quotes-check'); await p.getByTestId('check-sku').fill(item); await button(p, 'Check price').click(); await p.getByTestId('price-check-result').waitFor(); };
/** The price is on every one of these open screens. Nobody presses anything. */
const everywhere = (price, ...pages) => Promise.all(pages.map((p, i) => result(p, price).waitFor({ timeout: 60000 }).catch(() => { throw new Error(`screen ${i + 1} does not show ${price}`); })));
const cloud = async p => { await go(p, 'settings-cloud'); await p.getByTestId('cloud-settings').waitFor(); }, cloudState = (p, state) => p.locator(`[data-testid="cloud-settings"][data-state="${state}"]`);
const turnOn = async p => { await cloud(p); await until('the switch for the cloud copy stays off', () => p.getByTestId('cloudset-on').isEnabled(), 120000); await p.getByTestId('cloudset-on').click(); await cloudState(p, 'saved').waitFor({ timeout: 150000 }); };
/** Everything this person changed here is in the copy. */
const sent = async p => { await cloud(p); await until('the last change did not reach the cloud copy', async () => { if (await cloudState(p, 'saved').count()) return true; const now = p.getByTestId('cloudset-now'); if (await now.count() && await now.isEnabled()) await now.click().catch(() => undefined); await pause(1000); return false; }, 150000); };

/** What the second price of the list is by now: every later file has to carry it, or it would be a change back. */
let second = '42.42';
async function run({ ownerPage: a, inviteePage: b, db, owner, device, passphrase, joinAs, base, mails }) {
  secrets.push(passphrase); markers.push(passphrase); const one = async (sql, args) => (await db.query(sql, args)).rows[0], tenant = owner.tenantId;
  const person = async id => one('SELECT m.user_id AS "userId", m.email FROM public.licence_device d JOIN public.membership m ON m.tenant_id=d.tenant_id AND m.user_id=d.user_id WHERE d.id=$1::uuid', [id]);
  const copies = async userId => Number((await one('SELECT coalesce(max(sequence),0)::int AS n FROM public.vault_sync_version WHERE tenant_id=$1::uuid AND user_id=$2::uuid', [tenant, userId])).n);
  const deviceOf = (p, userId) => p.evaluate(k => localStorage.getItem(k), `rebatehq-device-v1:${tenant}:${userId}`), inTeam = async id => (await one('SELECT $2::uuid=ANY(device_ids) AS here FROM public.relay_epoch WHERE tenant_id=$1::uuid ORDER BY epoch_number DESC LIMIT 1', [tenant, id]))?.here;
  const noCost = async id => assert.equal((await db.query(`SELECT 1 FROM public.relay_pack_wrap WHERE recipient_device=$1::uuid AND pack IN ${COST_SQL}`, [id])).rowCount, 0, 'a Sales Rep\'s computer holds a key to cost');
  /** Another computer of someone: signs in, waits, the Owner presses Approve on Home, the vault comes from the cloud copy. Nobody loads a page again. */
  const another = async (who, home) => {
    const context = await a.context().browser().newContext({ viewport: { width: 1365, height: 900 }, serviceWorkers: 'block' }), p = await computer(context);
    await signInAgain(context, p, base, who.email); await p.getByTestId('cloud-waiting').waitFor(); const id = await until('the new computer has no name', () => deviceOf(p, who.userId));
    assert.equal(await p.getByTestId('cloud-copy').count(), 0, 'the copy is offered before the approval'); await go(a, 'home'); const row = a.locator(`[data-testid="needs-you-row"][data-device="${id}"]`); await row.waitFor({ timeout: 90000 }); await row.getByTestId('needs-you-approve').click();
    await until('the approval did not go through', async () => (await one('SELECT status FROM public.licence_device WHERE id=$1::uuid', [id]))?.status === 'active');
    if (home) await sent(home); await open(p); return { p, id, context };
  };
  const open = async p => { await p.getByTestId('cloud-copy').waitFor({ timeout: 120000 }); await p.getByTestId('cloud-download').click(); await p.getByTestId('cloud-passphrase').fill(passphrase, { timeout: 120000 }); await p.getByTestId('cloud-open').click(); await locked(p).waitFor({ timeout: 120000 }); };

  await b.getByTestId('waiting').waitFor({ state: 'detached', timeout: 90000 }); const rep = await person(device.id), me = await person(await deviceOf(a, owner.userId));
  await check(b); await everywhere('120.00', b); const c = await joinAs('pricing_owner', 'Invite gate pricing owner', 'C'); await check(c); await everywhere('120.00', c); const third = (await one("SELECT user_id AS id FROM public.membership WHERE tenant_id=$1::uuid AND user_id NOT IN ($2::uuid,$3::uuid)", [tenant, owner.userId, rep.userId])).id;

  next('the Owner allows cloud copies, and each person switches theirs on');
  await cloud(b); assert.ok(await b.getByTestId('cloudset-on').isDisabled(), 'a colleague may switch it on without the Owner\'s yes'); await cloud(a); await a.getByTestId('cloud-allow').click(); await a.locator('[data-testid="cloud-team"][data-allowed="true"]').waitFor({ timeout: 90000 });
  for (const p of [a, b, c]) await turnOn(p); for (const id of [owner.userId, rep.userId, third]) assert.ok(await copies(id) > 0, 'a person has no copy');

  next('a second computer of the Sales Rep'); const r2 = await another(rep, b);
  await check(r2.p); await everywhere('120.00', r2.p); await until('the rep\'s second computer is not in the team', () => inTeam(r2.id), 120000); await noCost(r2.id); await noCost(device.id);
  await check(b); await importPrice(a, '125.00'); await everywhere('125.00', b, r2.p);

  next('a second computer of the Owner'); const total = await lines(a), o2 = await another(me, a);
  assert.equal(await lines(o2.p), total, 'other counts than on the first computer'); await planted(o2.p, marked); await until('the Owner\'s second computer is not in the team', () => inTeam(o2.id), 200000);

  next('a price from the Owner\'s second computer'); await check(c); const had = await copies(owner.userId); await importPrice(o2.p, '130.00'); await everywhere('130.00', b, r2.p, c);
  await locked(o2.p).click(); await button(o2.p, 'Unlock vault').waitFor(); await until('the second computer did not save its copy', async () => await copies(owner.userId) > had, 120000);

  next('the first computer comes back'); await go(a, 'home'); await a.evaluate(() => { document.dispatchEvent(new Event('visibilitychange')); }); const news = a.getByTestId('newer-copy'); await a.locator('[data-testid="newer-copy"][data-state="newer"]').waitFor();
  await go(a, 'settings-passphrase'); const idle = a.getByTestId('idle-current'), before = await idle.getAttribute('data-minutes'); await a.getByTestId('idle-minutes').selectOption(before === '10' ? '60' : '10'); await a.getByTestId('idle-save').click();
  await a.getByRole('alert').filter({ hasText: 'Another computer saved a newer copy of your vault' }).first().waitFor(); assert.equal(await idle.getAttribute('data-minutes'), before, 'a computer that is behind took a change');
  await a.getByTestId('newer-download').click(); await a.getByTestId('newer-take').waitFor({ timeout: 120000 }); assert.equal(await a.getByTestId('newer-unsent').count(), 0, 'the first computer says that changes were never sent'); await a.getByTestId('newer-take').click(); await news.waitFor({ state: 'detached', timeout: 120000 });
  await check(a); await everywhere('130.00', a); assert.equal(await lines(a), total);
  // An old price must not come back, neither at once nor with the minute's check of every computer.
  for (const end = Date.now() + 75000; Date.now() < end; await pause(2000)) for (const p of [a, b, r2.p, c]) assert.ok((await p.getByTestId('price-check-result').innerText()).includes('130.00'), 'an old price came back');
  await importPrice(a, '135.00'); await everywhere('135.00', b, r2.p, c);

  next('two people change the same list at the same moment'); await importPrice(c, '135.00', ['price-book']); await check(b); await everywhere('135.00', b);
  // Each changes one price of the list and leaves the other's as it was.
  await Promise.all([importPrice(a, '136.00'), importPrice(c, '135.00', null, '43.43')]);
  await pause(25000); for (const p of [a, b, r2.p, c]) { await check(p); await everywhere('136.00', p); await check(p, 'SHR-ITEM-002'); await everywhere('43.43', p); } for (const p of [b, r2.p, c]) await check(p); second = '43.43';

  next('signing out with the vault, and coming back'); /* An empty folder stays; its name is a hash. */ const kept = p => p.evaluate(async () => { const names = []; try { for await (const d of (await (await navigator.storage.getDirectory()).getDirectoryHandle('rebatehq-vaults')).values()) for await (const x of d.values()) names.push(x.name); } catch (e) { if (e.name !== 'NotFoundError') throw e; } return names; });
  assert.ok((await kept(r2.p)).length); if (!await r2.p.getByTestId('sign-out').count()) await r2.p.getByTestId('account-menu').click(); await r2.p.getByTestId('sign-out').click(); const leave = r2.p.getByTestId('leave'); await leave.waitFor(); const said = await until('sign-out does not say how the copy stands', async () => { const s = await leave.getAttribute('data-state'); return s !== 'asking' && s; });
  assert.ok(['safe', 'unsent', 'team'].includes(said), 'sign-out says ' + said); await r2.p.getByTestId('leave-remove').check(); await r2.p.getByTestId('leave-go').click(); await r2.p.waitForURL(u => u.pathname === '/login', { timeout: 120000 }); assert.deepEqual(await kept(r2.p), [], 'the vault is still on the computer');
  await importPrice(a, '138.00'); await everywhere('138.00', b); await signInAgain(r2.context, r2.p, base, rep.email); assert.equal(await deviceOf(r2.p, rep.userId), r2.id, 'it came back as another computer'); await open(r2.p);
  await check(r2.p); await everywhere('138.00', r2.p); await importPrice(a, '140.00'); await everywhere('140.00', b, r2.p, c); await noCost(r2.id);

  next('the Sales Rep is removed'); const ask = async (p, id, path) => (await p.request.get(`${base}/api/vault-sync/${path}${path.includes('?') ? '&' : '?'}device=${id}`)), url = localUrl(process.env.NEXT_PUBLIC_SUPABASE_URL, 'Supabase');
  const token = await (await ask(b, device.id, 'token')).json(), piece = (await one("SELECT o.name FROM storage.objects o JOIN public.vault_sync_head h ON split_part(o.name,'/',3)=h.version_id::text WHERE o.bucket_id='vault-sync' AND h.tenant_id=$1::uuid AND h.user_id=$2::uuid LIMIT 1", [tenant, rep.userId])).name;
  const read = async () => { const r = await fetch(new URL('/storage/v1/object/authenticated/vault-sync/' + piece, url), { headers: { apikey: token.apikey, authorization: 'Bearer ' + token.token }, signal: AbortSignal.timeout(20000) }); await r.arrayBuffer(); return r.ok; }; assert.ok(await read(), 'the rep cannot read their own copy');
  await go(a, 'settings-team'); const line = a.locator('tr[data-person]', { hasText: 'Invite gate colleague' }); await line.getByTestId('people-remove').click(); await a.getByTestId('people-remove-yes').click(); await line.filter({ hasText: 'Removed' }).waitFor();
  for (const [p, id] of [[b, device.id], [r2.p, r2.id]]) for (const path of ['head', 'token']) { const status = (await ask(p, id, path)).status(); assert.ok(status >= 400 && status < 500, `a removed person was answered ${status} by ${path}`); }
  assert.ok(!await read(), 'a token from before the removal still opens the copy'); await until('the newest keys are still for the removed person', async () => !await inTeam(device.id) && !await inTeam(r2.id));
  await check(c); await importPrice(a, '145.00'); await everywhere('145.00', c);

  next('invited back as an Accountant'); await go(a, 'settings-team'); await line.getByTestId('people-invite-again').click(); await a.getByTestId('people-invite-role').selectOption('accountant'); const asked = mails(rep.email).length; await a.getByTestId('people-invite-send').click(); const link = await until('no second invitation', () => mails(rep.email)[asked], 30000);
  const d = await computer(await a.context().browser().newContext({ viewport: { width: 1365, height: 900 }, serviceWorkers: 'block' })), mail = new URL(process.env.VAULT_MAIL_URL), earlier = await emailLink(mail, rep.email, url); await d.goto(base + '/invite/' + link); await d.getByLabel('Work email').fill(rep.email); await button(d, 'Email me a sign-in link').click(); await d.getByRole('heading', { name: 'Check your inbox', exact: true }).waitFor();
  await openEmailLink(d, await emailLink(mail, rep.email, url, earlier), base); await d.waitForURL(u => u.pathname === '/home', { timeout: 60000 }); await d.getByLabel('Vault passphrase').fill(passphrase); await d.getByLabel('Type the passphrase again').fill(passphrase); await d.getByLabel(/^(Pricing Owner \(name\)|Your name)$/).fill('Invite gate colleague back'); await keepRecoveryCode(d); await button(d, 'Create encrypted vault').click(); await locked(d).waitFor({ timeout: 120000 });
  const back = await deviceOf(d, rep.userId); await go(a, 'home'); const again = a.locator(`[data-testid="needs-you-row"][data-device="${back}"]`); await again.waitFor({ timeout: 90000 }); assert.equal(await again.getByTestId('needs-you-role').inputValue(), 'accountant'); await again.getByTestId('needs-you-approve').click(); await d.getByTestId('waiting').waitFor({ state: 'detached', timeout: 90000 });
  // An Accountant has no Quotes and so no Price Check (tests/role-matrix.test.ts). They see what changed, with both values, on the page that is open.
  await go(d, 'pricing-rules'); assert.equal(await d.getByRole('link', { name: 'Quotes', exact: true }).count(), 0); await importPrice(a, '147.00'); await everywhere('147.00', c); await d.getByTestId('live-update').getByTestId('what-changed').locator('li').filter({ hasText: '145.00' }).filter({ hasText: '147.00' }).first().waitFor({ state: 'attached', timeout: 60000 });
  assert.ok((await db.query("SELECT 1 FROM public.relay_pack_wrap WHERE recipient_device=$1::uuid AND pack='cost'", [back])).rowCount, 'an Accountant has no key to cost'); await d.getByRole('link', { name: 'Vendors & inventory', exact: true }).first().waitFor();

  next('the Owner takes the permission away'); await cloud(a); await a.getByTestId('cloud-allow').click(); await a.locator('[data-testid="cloud-team"][data-allowed="false"]').waitFor({ timeout: 90000 }); await cloud(c); await cloudState(c, 'blocked').waitFor({ timeout: 150000 });
  const saved = [await copies(owner.userId), await copies(third)]; await check(a); await importPrice(c, '150.00'); await everywhere('150.00', a); for (const p of [a, c]) { await locked(p).click(); await button(p, 'Unlock vault').waitFor(); } await pause(20000); assert.deepEqual([await copies(owner.userId), await copies(third)], saved, 'a copy was saved without the Owner\'s yes');

  next('searching what the server was sent and keeps'); const seen = { requests: 0, answers: 0, uploads: 0 };
  for (const w of contexts) { const s = await w.settle(); seen.requests += s.requests; seen.answers += s.answers; for (const [name, bytes] of s.uploads) { look.none(bytes, 'an upload'); assertSealed(bytes, 'an upload to ' + name.split('/')[0]); seen.uploads++; } } assert.ok(seen.uploads > 10, 'too little was sent to look into');
  const all = new URL(localDatabaseUrl(process.env.SEED_DATABASE_URL, 'SEED_DATABASE_URL').href); all.username = 'supabase_admin'; const admin = new pg.Client({ connectionString: all.href }); await admin.connect(); let database; try { database = await scanDatabase(admin, look, me.email); } finally { await admin.end(); }
  next('done'); assert.deepEqual(failures, [], 'errors on a page');
  const evidence = { people: 3, computers: 6, lines: total, signOutSaid: said, milliseconds: steps, searched: { ...seen, database } }; await writeFile('test-results/team-simulation.json', JSON.stringify(evidence, null, 2) + '\n'); console.log('team-simulation ' + JSON.stringify(evidence));
}
try {
  await inviteGate({ mark() {}, page: computer, run, async seed(a) { await plant(a, marked); await importPrice(a, '120.00', files); } });
} catch (e) {
  let why = String(e?.stack ?? e); for (const s of secrets) why = why.replaceAll(s, '[passphrase]'); // a browser error may quote what was typed
  console.error(`Team simulation stopped at: ${step}\n${why.slice(0, 1800)}`); process.exitCode = 1;
}
