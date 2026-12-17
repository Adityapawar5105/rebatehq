// Pre-pilot plan 4 (6 Dec 2026): the vault says why it is read-only, checks a fresh licence on the server's clock,
// and keeps a good licence instead of dropping it for an older reply or a missed one.
import test from 'node:test';
import assert from 'node:assert/strict';
import { generateKeyPairSync, sign } from 'node:crypto';
import { CLOCK_TOLERANCE_MS, licenceTimeProblem, licenceWritable, type LicenceClaims } from '../lib/licence-policy';
import { LicenceCheckError, ed25519Supported, verifyLicence } from '../lib/licence-verify';
import { VaultLicence } from '../lib/vault/licence';
import { plainText } from '../lib/i18n/core';

const pair = generateKeyPairSync('ed25519'), key = pair.publicKey.export({ format: 'der', type: 'spki' }).toString('base64');
const scope = { userId: 'u', tenantId: 'w' };
const H = 3600, now = () => Math.floor(Date.now() / 1000);
const claims = (issued: number, over: Partial<LicenceClaims> = {}): LicenceClaims => ({ v: 1, sub: 'u', workspace: 'w', device: 'd', tier: 'scale', state: 'active', issued, expires: issued + H, offlineUntil: issued + 24 * H, reason: '', ...over });
const envelope = (c: LicenceClaims) => { const payload = JSON.stringify(c); return { payload, signature: sign(null, Buffer.from(payload), pair.privateKey).toString('base64') }; };
const text = (l: VaultLicence) => plainText(l.view().reason);

test('a saved licence tolerates a device clock up to 5 minutes behind (it was 60 seconds)', () => {
  const c = claims(now());
  assert.equal(licenceWritable(c, c.issued * 1000 - CLOCK_TOLERANCE_MS + 1000), true, '4m59s behind is accepted');
  assert.equal(licenceTimeProblem(c, c.issued * 1000 - CLOCK_TOLERANCE_MS - 1000), 'clock', 'more than 5 minutes behind is a clock problem');
  assert.equal(licenceTimeProblem(c, (c.expires) * 1000), 'expired');
  assert.equal(licenceTimeProblem(c, (c.expires) * 1000, true), '', 'the offline allowance runs to offlineUntil');
});

test('a fresh licence is checked on the server clock, so a device hours behind or ahead stays writable', async () => {
  // Device 3 hours behind the server: the signed issue time is 3 hours in the device's future.
  // The server's clock is the reply's Date header (stress test S5), which a real reply sends with the licence it signs.
  const behind = new VaultLicence(key); await behind.set(envelope(claims(now() + 3 * H)), scope, 'd', false, '', (now() + 3 * H) * 1000);
  assert.equal(behind.writable, true); assert.equal(behind.view().problem, '');
  // Device 2 hours ahead: by its own clock the one-hour assertion already ran out.
  const ahead = new VaultLicence(key); await ahead.set(envelope(claims(now() - 2 * H)), scope, 'd', false, '', (now() - 2 * H) * 1000);
  assert.equal(ahead.writable, true, 'a device two hours ahead is corrected');
  // The same 3-hours-ahead licence read from the saved copy after a reload has no measurement: it is a clock problem.
  const saved = new VaultLicence(key); await saved.set(envelope(claims(now() + 3 * H)), scope, 'd', true);
  assert.equal(saved.writable, false); assert.equal(saved.view().problem, 'clock');
  assert.match(text(saved), /date and time/);
  // More than a day off is not corrected: the device is told to fix its clock.
  const far = new VaultLicence(key); await far.set(envelope(claims(now() + 30 * H)), scope, 'd', false, '', (now() + 30 * H) * 1000);
  assert.equal(far.writable, false); assert.equal(far.view().problem, 'clock');
});

test('S5: an expired licence is read-only online; its own issue time never moves the clock back', async () => {
  // QA's case: issued two hours ago, ran out an hour ago, handed to the vault as a fresh online reply.
  const old = envelope(claims(now() - 2 * H));
  const withServer = new VaultLicence(key); await withServer.set(old, scope, 'd', false, '', Date.now());
  assert.equal(withServer.writable, false); assert.equal(withServer.view().problem, 'expired');
  const noHeader = new VaultLicence(key); await noHeader.set(old, scope, 'd', false);
  assert.equal(noHeader.writable, false, 'with no server time the device clock is used'); assert.equal(noHeader.view().problem, 'expired');
  // Up to the last second of its hour the same kind of licence is writable, and not after.
  const edge = new VaultLicence(key); await edge.set(envelope(claims(now() - H + 5)), scope, 'd', false, '', Date.now());
  assert.equal(edge.writable, true);
  const gone = new VaultLicence(key); await gone.set(envelope(claims(now() - H - 1)), scope, 'd', false, '', Date.now());
  assert.equal(gone.writable, false);
});

test('each read-only cause has its own code and message', async () => {
  const none = new VaultLicence(key); await none.set(null, scope, 'd', true, 'noReply');
  assert.equal(none.view().problem, 'noReply'); assert.match(text(none), /could not reach the licence server/); assert.match(text(none), /read-only/);
  const refused = new VaultLicence(key); await refused.set(null, scope, 'd', false, 'refused');
  assert.equal(refused.view().problem, 'refused'); assert.match(text(refused), /refused this device/);
  const bad = new VaultLicence(key); await assert.rejects(bad.set({ ...envelope(claims(now())), signature: Buffer.alloc(64).toString('base64') }, scope, 'd', false));
  assert.equal(bad.view().problem, 'signature'); assert.equal(bad.writable, false, 'a bad signature still clears authority');
  const other = new VaultLicence(key); await assert.rejects(other.set(envelope(claims(now(), { device: 'another' })), scope, 'd', false));
  assert.equal(other.view().problem, 'scope'); assert.match(text(other), /another user, workspace or device/);
  const expired = new VaultLicence(key); await expired.set(envelope(claims(now() - 25 * H)), scope, 'd', true);
  assert.equal(expired.view().problem, 'expired'); assert.match(text(expired), /run out/);
  const revoked = new VaultLicence(key); await revoked.set(envelope(claims(now(), { state: 'readonly', reason: 'Ask your workspace owner for a licence seat.' })), scope, 'd', false);
  assert.equal(revoked.view().problem, 'readonly'); assert.match(text(revoked), /has not given you a licence seat yet.*Check again/, "an older server sentence still maps to the clear seat message");
  const unknown = new VaultLicence(key); await unknown.set(envelope(claims(now(), { state: 'readonly', reason: 'Some newer server sentence.' })), scope, 'd', false);
  assert.equal(text(unknown), 'Some newer server sentence.', "a sentence this device does not know is shown as the server wrote it");
  // Stress test S10: a reason that is a code is read as that code, and an unknown identifier is never shown raw.
  for (const [code, pattern] of [['deviceRevoked', /removed this device/], ['noSeat', /has not given you a licence seat yet/], ['renew', /licence has ended/], ['devicePending', /waiting for your Owner's approval/], ['noLicence', /no licence yet/]] as const) {
    const coded = new VaultLicence(key); await coded.set(envelope(claims(now(), { state: 'readonly', reason: code })), scope, 'd', false);
    assert.match(text(coded), pattern, code); assert.notEqual(text(coded), code); if (code !== "renew") assert.doesNotMatch(text(coded), new RegExp(code));
  }
  const identifier = new VaultLicence(key); await identifier.set(envelope(claims(now(), { state: 'readonly', reason: 'seatMissing' })), scope, 'd', false);
  assert.doesNotMatch(text(identifier), /seatMissing/); assert.ok(text(identifier).length > 20);
  const ok = new VaultLicence(key); await ok.set(envelope(claims(now())), scope, 'd', false);
  assert.deepEqual([ok.view().problem, ok.view().reason], ['', '']);
});

test('a good licence is kept against an older reply from another tab; nothing saved means nothing to keep', async () => {
  const l = new VaultLicence(key), t = now();
  await l.set(envelope(claims(t)), scope, 'd', false);
  await l.set(envelope(claims(t - 120)), scope, 'd', false);
  assert.equal(l.claims?.issued, t, 'the older licence is ignored'); assert.equal(l.writable, true);
  // The saved copy is only removed by a refusal or a failed check (here or in another tab), so no reply and nothing saved clears it.
  await l.set(null, scope, 'd', true, 'noReply');
  assert.equal(l.writable, false); assert.equal(l.view().problem, 'noReply');
  await l.set(envelope(claims(t + 60)), scope, 'd', false); assert.equal(l.writable, true);
  await l.set(null, scope, 'd', false, 'refused');
  assert.equal(l.writable, false, 'a refusal still clears it'); assert.equal(l.view().problem, 'refused');
});

test('an invalid key is a signature problem; only a browser without Ed25519 is told it is unsupported', async () => {
  assert.equal(await ed25519Supported(), true);
  await assert.rejects(verifyLicence(envelope(claims(now())), Buffer.from('not a key').toString('base64'), { userId: 'u', workspaceId: 'w' }, 'd'),
    (e: unknown) => e instanceof LicenceCheckError && e.code === 'signature');
  await assert.rejects(verifyLicence(envelope(claims(now())), '', { userId: 'u', workspaceId: 'w' }, 'd'), (e: unknown) => e instanceof LicenceCheckError && e.code === 'signature');
});
