// Sharing programme PR 4.5 (24 Dec 2026): two computers of one person take turns with one vault. On the screens: opening pages changes nothing; the
// computer that is behind says so, refuses a change, fetches the newer copy while its vault stays open, and takes it; changes that were never sent are
// saved as a file first. Harness: scripts/cloud-copy-browser.mjs.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { browser, channel, count, db, failures, finish, keepCopy, locked, net, open, scans, secret, shot, steps, unlock, until } from './cloud-copy-browser.mjs';
import { keepRecoveryCode } from './recovery-step.mjs';

let current = 'first computer', at = Date.now(); const step = name => { steps[current] = Date.now() - at; at = Date.now(); current = name; };
const go = (p, hash) => p.evaluate(h => { location.hash = h; }, hash), banner = p => p.getByTestId('newer-copy');
/** Someone comes back to the window: what the page does then, without waiting for its five minutes. */
const look = p => p.evaluate(() => { document.dispatchEvent(new Event('visibilitychange')); });
const minutes = async p => { await go(p, 'settings-passphrase'); return Number(await p.getByTestId('idle-current').getAttribute('data-minutes')); };
const press = async (p, m) => { await go(p, 'settings-passphrase'); await p.getByTestId('idle-minutes').selectOption(String(m)); await p.getByTestId('idle-save').click(); };
const change = async (p, m) => { await press(p, m); await p.locator(`[data-testid="idle-current"][data-minutes="${m}"]`).waitFor(); };
const refused = async (p, m) => { const was = await minutes(p); await press(p, m); await p.getByRole('alert').filter({ hasText: 'Another computer saved a newer copy of your vault' }).first().waitFor(); assert.equal(await minutes(p), was, 'the change was taken'); };
const newest = async () => Number((await db.query('SELECT coalesce(max(sequence),0)::int AS n FROM public.vault_sync_version WHERE sequence IS NOT NULL')).rows[0].n);
/** The vault goes up when it is locked. */
const send = async p => { const n = await newest(); await locked(p).click(); await until('the change was not saved to the cloud copy', async () => await newest() > n, 90000); };
const edits = p => p.evaluate(async () => { const d = await (await navigator.storage.getDirectory()).getDirectoryHandle('rebatehq-vaults'); for await (const h of d.values()) return JSON.parse(await (await (await h.getFileHandle('cloud.json')).getFile()).text()).edit; });
try {
  await db.signIn(db.owner); const a = await open(db.owner);
  await a.page.getByLabel('Vault passphrase').fill(secret); await a.page.getByLabel('Type the passphrase again').fill(secret); await a.page.getByLabel('Pricing Owner (name)').fill('Synthetic Cloud Owner'); await keepRecoveryCode(a.page); await a.page.getByRole('button', { name: 'Create encrypted vault', exact: true }).click(); await locked(a.page).waitFor();
  await a.page.getByTestId('home-start').getByRole('button', { name: 'Try the Playground', exact: true }).click(); await a.page.getByTestId('home-start').waitFor({ state: 'detached', timeout: 240000 }); const lines = await count(a.page);
  await keepCopy(a.page); await until('the first copy was not saved', async () => await newest() === 1, 120000);

  step('every page'); // A page that writes by itself would make two idle computers overtake each other for ever.
  const pages = [...new Set([...(await readFile('components/local/subtabs.ts', 'utf8')).matchAll(/hash: *"([a-z0-9-]+)"/g)].map(m => m[1]))]; assert.ok(pages.length > 40, pages.length + ' pages'); const before = await edits(a.page);
  for (const hash of ['home', ...pages]) { await go(a.page, hash); await a.page.waitForTimeout(350); await a.page.locator('main [aria-busy="true"]').first().waitFor({ state: 'detached', timeout: 30000 }).catch(() => undefined); assert.equal(await edits(a.page), before, `opening #${hash} changed the vault`); }

  step('second computer'); const second = await db.another(); await db.query("UPDATE public.licence_device SET status='active' WHERE id=$1::uuid", [second.deviceId]); await db.signIn(second); const b = await open(second); await b.page.getByTestId('cloud-download').click(); await b.page.getByTestId('cloud-passphrase').fill(secret, { timeout: 90000 }); await b.page.getByTestId('cloud-open').click(); await locked(b.page).waitFor({ timeout: 90000 });
  assert.equal(await banner(b.page).count(), 0, 'it just took the newest copy'); await change(b.page, 60); await send(b.page);

  step('the first one is behind'); assert.equal(await banner(a.page).count(), 0); await look(a.page); await a.page.locator('[data-testid="newer-copy"][data-state="newer"]').waitFor(); await go(a.page, 'home'); const top = await banner(a.page).boundingBox(); assert.ok(top.y < 420, 'the message is ' + top.y + ' px down the page'); await shot(a.page, 'turn-behind'); await refused(a.page, 10); assert.equal(await count(a.page), lines, 'it does not show everything');
  net.slow = 250; await a.page.getByTestId('newer-download').click(); await a.page.getByTestId('newer-progress').waitFor(); await go(a.page, 'margin-overview'); await shot(a.page, 'turn-progress'); await a.page.getByTestId('newer-stop').click(); await a.page.locator('[data-testid="newer-copy"][data-state="stopped"]').waitFor(); net.slow = 0;
  await a.page.getByTestId('newer-download').click(); await a.page.getByTestId('newer-take').waitFor({ timeout: 90000 }); assert.equal(await a.page.getByTestId('newer-passphrase').count() + await a.page.getByTestId('newer-unsent').count(), 0, 'it asks for more than it needs'); await a.page.getByTestId('newer-take').click(); await banner(a.page).waitFor({ state: 'detached', timeout: 90000 });
  assert.equal(await minutes(a.page), 60, 'not the other computer\'s vault'); assert.equal(await count(a.page), lines); const had = await newest(); await change(a.page, 10); await send(a.page); assert.equal(await newest(), had + 1);

  step('both changed'); await b.page.reload(); /* a cold start says it by itself, once the licence is in */ await b.page.locator('[data-testid="newer-copy"][data-state="locked"]').waitFor(); await shot(b.page, 'turn-locked');
  // The first computer's vault is locked. Offline it is opened and changed again, and then the second one is the newest: nothing of that is lost without a word.
  await unlock(b.page); await b.page.getByTestId('newer-download').click(); await b.page.getByTestId('newer-take').click({ timeout: 90000 }); await banner(b.page).waitFor({ state: 'detached', timeout: 90000 }); assert.equal(await minutes(b.page), 10);
  a.line.off = true; await unlock(a.page); await change(a.page, 5); await change(b.page, 30); await send(b.page); a.line.off = false; await look(a.page); await a.page.getByTestId('newer-download').click(); await a.page.getByTestId('newer-unsent').waitFor({ timeout: 90000 }); assert.ok(await a.page.getByTestId('newer-take').isDisabled(), 'the change can be thrown away'); await go(a.page, 'home'); await shot(a.page, 'turn-unsent');
  const [file] = await Promise.all([a.page.waitForEvent('download'), a.page.getByTestId('newer-file').click()]); assert.equal(file.suggestedFilename(), 'rebatehq-vault.enc'); assert.ok(await a.page.getByTestId('newer-take').isDisabled(), 'preparing the file is not saving it'); await a.page.getByTestId('newer-kept').check(); await a.page.getByTestId('newer-take').click(); await banner(a.page).waitFor({ state: 'detached', timeout: 90000 }); assert.equal(await minutes(a.page), 30);

  step('switched off'); await change(a.page, 60); await send(a.page); await unlock(b.page); await look(b.page); await b.page.locator('[data-testid="newer-copy"][data-state="newer"]').waitFor(); await refused(b.page, 5);
  // The way back: the server no longer has cloud copies, and the page is not told that it ever had. The computer that was behind works again.
  db.on.value = false; await b.context.addInitScript(() => localStorage.removeItem('rebatehq.lab.cloudCopies')); await b.page.reload(); await unlock(b.page); await banner(b.page).waitFor({ state: 'detached', timeout: 20000 }); await change(b.page, 5); const quiet = b.asked.length; await look(b.page); await b.page.waitForTimeout(1500); assert.ok(b.asked.length - quiet <= 1, 'it keeps asking');
  await a.context.close(); await b.context.close(); step('done'); await finish();
  console.log(JSON.stringify({ browser: channel, lines, pagesOpened: pages.length + 1, requestsScanned: scans.length, steps, checks: ['no page changes the vault', 'behind is said on every page and on the locked screen', 'a change is refused', 'stop and go on', 'the newer copy without a passphrase', 'the other way round', 'unsent changes need a saved file', 'a cold start says it', 'switched off lets go'] }));
} catch (e) { console.error(`FAILED at "${current}": ${e?.message ?? e}`); if (failures.length) console.error(failures.join('\n')); process.exitCode = 1; }
finally { await browser.close(); await db.close(); }
