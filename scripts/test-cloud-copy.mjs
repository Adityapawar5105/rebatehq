// Sharing programme PR 4.4 (24 Dec 2026): a second browser of the same person opens the vault of the first from their cloud copy, on the production
// screens and worker, with the production handler, SQL and Storage rules in PGlite. The lab page has no sign-in, so the licence is answered here.
// It fetches after a dropped connection, refuses a wrong passphrase, and a third browser opens it with the recovery code. Nothing readable is sent.
import assert from 'node:assert/strict';
import { base, browser, channel, cloudPage, cloudState, db, failures, finish, keepCopy, locked, markers, net, next, open, scans, secret, seen, count, shot, steps, until } from './cloud-copy-browser.mjs';
import { keepRecoveryCode } from './recovery-step.mjs';

let current = 'first computer', at = Date.now(); const step = name => { steps[current] = Date.now() - at; at = Date.now(); current = name; };
try {
  await db.signIn(db.owner); const a = await open(db.owner);
  await a.page.getByLabel('Vault passphrase').fill(secret); await a.page.getByLabel('Type the passphrase again').fill(secret); await a.page.getByLabel('Pricing Owner (name)').fill('Synthetic Cloud Owner');
  const code = (await a.page.getByTestId('recovery-secret').innerText()).trim(); markers.push(code, code.replace(/[^A-F0-9]/gi, '')); await keepRecoveryCode(a.page); await a.page.getByRole('button', { name: 'Create encrypted vault', exact: true }).click(); await locked(a.page).waitFor();
  await a.page.getByTestId('home-start').getByRole('button', { name: 'Try the Playground', exact: true }).click(); await a.page.getByTestId('home-start').waitFor({ state: 'detached', timeout: 240000 }); const lines = await count(a.page); assert.match(lines, /[1-9]/);
  // Nothing was asked for: there was no copy to find and none is kept.
  assert.deepEqual([...new Set(a.asked)], ['head'], 'only whether there is a copy');
  await cloudPage(a.page); await a.page.getByTestId('cloudset-copy').filter({ hasText: 'You have no cloud copy.' }).waitFor(); assert.equal(await a.page.getByTestId('cloud-team').count(), 0, 'nobody else is there to allow it'); await shot(a.page, 'settings-off'); await keepCopy(a.page); assert.ok(a.asked.includes('advance')); await a.context.close();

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
  // It is the other computer's copy, and the page must not talk the person into deleting it.
  await cloudPage(b.page); await b.page.locator('[data-testid="cloudset-copy"][data-here="false"]').filter({ hasText: 'saved by another computer' }).waitFor(); await b.page.getByTestId('cloudset-off').click(); await b.page.getByTestId('cloudset-apart').filter({ hasText: 'Another computer saved this copy' }).waitFor();
  // The vault is this computer's now: it opens after a reload, and the offer is gone.
  await b.page.reload(); await b.page.getByRole('button', { name: 'Unlock vault', exact: true }).waitFor(); assert.equal(await seen(b.page).count(), 0); await b.context.close();

  step('forgotten passphrase'); const third = await db.another(); await db.query("UPDATE public.licence_device SET status='active' WHERE id=$1::uuid", [third.deviceId]); await db.signIn(third); const c = await open(third); await seen(c.page).waitFor(); await c.page.getByTestId('cloud-download').click(); await c.page.getByTestId('cloud-switch').click({ timeout: 90000 });
  await c.page.getByTestId('cloud-code').fill(code); await c.page.getByTestId('cloud-next').fill(next); await c.page.getByTestId('cloud-again').fill(next); await shot(c.page, 'code'); await c.page.getByTestId('cloud-open').click(); await locked(c.page).waitFor({ timeout: 90000 }); assert.equal(await count(c.page), lines);
  await until('the vault under the new passphrase did not go up', () => c.asked.includes('advance'), 90000);

  // PR 4.6: the copies that open with the forgotten passphrase go once the vault under the new one is there.
  step('settings page'); const kept = async () => Number((await db.query("SELECT count(*) AS n FROM public.vault_sync_version WHERE state='saved'")).rows[0].n), left = () => db.bytes.size;
  await until('a copy that opens with the earlier passphrase is left', async () => await kept() === 1, 60000); await cloudPage(c.page); await cloudState(c.page, 'saved').waitFor({ timeout: 60000 }); await c.page.locator('[data-testid="cloudset-copy"][data-here="true"]').waitFor(); await shot(c.page, 'settings-on');
  const sent = c.asked.filter(x => x === 'advance').length; await c.page.getByTestId('cloudset-now').click(); await c.page.getByText('Everything is saved: there is nothing new to send.').waitFor(); assert.equal(c.asked.filter(x => x === 'advance').length, sent, 'it sent a vault that was there');
  await c.page.getByTestId('cloudset-off').click(); await cloudState(c.page, 'off').waitFor(); await c.page.getByTestId('cloudset-apart').filter({ hasText: 'does not update the copy any more' }).waitFor(); assert.equal(await kept(), 1, 'turning off deleted the copy');
  const box = c.page.getByTestId('cloudset-delete'), go = c.page.getByTestId('cloudset-delete-go'); await box.locator('summary').click(); assert.ok(await go.isDisabled(), 'one click deletes it'); await c.page.getByTestId('cloudset-delete-word').fill('delete'); await shot(c.page, 'settings-delete'); await go.click();
  await c.page.getByTestId('cloudset-copy').filter({ hasText: 'You have no cloud copy.' }).waitFor({ timeout: 60000 }); assert.equal(await kept(), 0); await until('pieces of the deleted copy are left', async () => left() === 0, 30000); assert.equal(await count(c.page), lines, 'the vault here is untouched');
  await keepCopy(c.page); assert.equal(await kept(), 1, 'a new copy, because it was asked for');

  // PR 4.7: signing out takes the vault along, and it opens again from the cloud copy after a new approval.
  step('sign out with the vault'); const p = c.page, files = () => p.evaluate(async () => { const out = [], root = await navigator.storage.getDirectory(); for await (const d of (await root.getDirectoryHandle('rebatehq-vaults')).values()) for await (const f of d.values()) out.push(f.name); return out; }), mine = () => p.evaluate(u => Object.keys(localStorage).filter(k => k.includes(u) && !k.startsWith('rebatehq.lab.')), third.userId);
  let signedOut = 0; await c.context.route('**/api/auth/logout', async r => { signedOut++; assert.equal(r.request().method(), 'POST'); await r.fulfill({ status: 303, headers: { location: '/lab/elsewhere' } }); }); await p.evaluate(() => localStorage.setItem('rebatehq.lab.signOut', '1')); await p.reload(); await p.getByLabel('Vault passphrase').fill(next); await p.getByRole('button', { name: 'Unlock vault', exact: true }).click(); await locked(p).waitFor();
  const ask = async () => { if (await p.getByTestId('sign-out').count() === 0) await p.getByTestId('account-menu').click(); await p.getByTestId('sign-out').click(); await p.getByTestId('leave').waitFor(); }, tick = p.getByTestId('leave-remove'), says = p.getByTestId('leave-says'), leaveGo = p.getByTestId('leave-go');
  // The box ticks itself only when nothing can be lost; not without the server, and then it needs the workspace name.
  c.line.off = true; await ask(); await p.locator('[data-testid="leave"][data-state="unknown"]').waitFor(); assert.ok(!await tick.isChecked(), 'ticked although nobody could check'); await tick.check(); assert.ok(await leaveGo.isDisabled(), 'one click loses the vault'); await shot(p, 'leave-unknown'); await p.getByTestId('leave-cancel').click(); c.line.off = false;
  await ask(); await p.locator('[data-testid="leave"][data-state="safe"]').waitFor(); await until('the box did not tick itself', () => tick.isChecked(), 5000); await says.filter({ hasText: 'has everything' }).waitFor(); await shot(p, 'leave-safe'); assert.ok((await files()).length > 0 && (await mine()).length > 0); assert.equal(signedOut, 0);
  await leaveGo.click(); await p.waitForURL('**/lab/elsewhere', { timeout: 60000 }); assert.equal(signedOut, 1); assert.deepEqual(await files(), [], 'left on the disk'); assert.deepEqual(await mine(), [], 'left in the browser');
  // The same person comes back to this computer: it is a new one, waits, and gets the vault from the copy.
  const gone = third.deviceId; await p.goto(base + '/lab/vault'); await p.getByTestId('cloud-waiting').waitFor(); assert.notEqual(third.deviceId, gone); await db.signIn(third); await db.query("UPDATE public.licence_device SET status='active' WHERE id=$1::uuid", [third.deviceId]);
  await seen(p).waitFor({ timeout: 60000 }); await p.getByTestId('cloud-download').click(); await p.getByTestId('cloud-passphrase').fill(next, { timeout: 90000 }); await p.getByTestId('cloud-open').click(); await locked(p).waitFor({ timeout: 90000 }); assert.equal(await count(p), lines, 'other counts than before'); await c.context.close();

  step('wrong computer'); const fourth = await db.another(); await db.query("UPDATE public.licence_device SET status='active' WHERE id=$1::uuid", [fourth.deviceId]); const d = await open(fourth); await d.page.getByTestId('cloud-signin').waitFor(); await shot(d.page, 'signin'); assert.ok(!d.asked.includes('share') && !d.asked.includes('piece'), 'a sign-in that proved nothing got something'); const was = fourth.deviceId;
  await d.page.getByTestId('cloud-new-device').click(); await until('it did not ask as a new computer', () => d.page.evaluate(o => localStorage.getItem('rebatehq-device-v1:' + o.t + ':' + o.u) !== o.was, { t: fourth.tenantId, u: fourth.userId, was }).catch(() => false), 15000);
  await d.page.getByTestId('cloud-waiting').waitFor(); await db.query("UPDATE public.licence_device SET status='active' WHERE id=$1::uuid", [fourth.deviceId]); await seen(d.page).waitFor({ timeout: 60000 }); await d.context.close();
  step('done'); await finish();
  console.log(JSON.stringify({ browser: channel, pieces: total, lines, requestsScanned: scans.length, steps, checks: ['waits for approval', 'offered by itself', 'resumes after a reload', 'wrong passphrase fetches nothing', 'same counts', 'opening sends nothing', 'recovery code', 'untied sign-in refused', 'approved again as a new computer', 'asks once', 'stops and goes on', 'earlier passphrase gone', 'on, off, delete and on again', 'sign out with the vault'] }));
} catch (e) { console.error(`FAILED at "${current}": ${e?.message ?? e}`); if (failures.length) console.error(failures.join('\n')); process.exitCode = 1; }
finally { await browser.close(); await db.close(); }
