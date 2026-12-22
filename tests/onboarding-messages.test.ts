// Pilot plan item 4 (12 Dec 2026): pending approval, missing keys and expired invitations tell the person exactly what to do next.
import test from 'node:test';
import assert from 'node:assert/strict';
import { generateKeyPairSync, sign } from 'node:crypto';
import { LICENCE_REASONS, licenceReasonCode } from '../lib/licence-reasons';
import { VaultLicence } from '../lib/vault/licence';
import { plainText, translate } from '../lib/i18n/core';
import type { LicenceClaims } from '../lib/licence-policy';

test('every server reason has its own code, and older wording still maps', () => {
  for (const [code, sentence] of Object.entries(LICENCE_REASONS)) assert.equal(licenceReasonCode(sentence), code);
  assert.equal(licenceReasonCode('Ask your workspace owner for a licence seat.'), 'noSeat');
  assert.equal(licenceReasonCode('This device needs owner approval or has been revoked.'), 'devicePending');
  assert.equal(licenceReasonCode(''), null); assert.equal(licenceReasonCode('anything else'), null);
});

test('a pending device and a removed device get different, actionable messages in every language', async () => {
  const pair = generateKeyPairSync('ed25519'), key = pair.publicKey.export({ format: 'der', type: 'spki' }).toString('base64');
  const now = Math.floor(Date.now() / 1000);
  const view = async (reason: string) => {
    const c: LicenceClaims = { v: 1, sub: 'u', workspace: 'w', device: 'd', tier: 'scale', state: 'readonly', issued: now, expires: now + 3600, offlineUntil: now + 86400, reason };
    const payload = JSON.stringify(c), l = new VaultLicence(key);
    await l.set({ payload, signature: sign(null, Buffer.from(payload), pair.privateKey).toString('base64') }, { userId: 'u', tenantId: 'w' }, 'd', false);
    return plainText(l.view().reason);
  };
  const pending = await view(LICENCE_REASONS.devicePending), removed = await view(LICENCE_REASONS.deviceRevoked);
  assert.match(pending, /waiting for your Owner's approval.*Licence, seats and devices.*Check again/);
  assert.match(removed, /removed this device/);
  assert.notEqual(pending, removed);
  for (const locale of ['en', 'es', 'fr', 'fr-CA'] as const) for (const k of ['noLicence', 'noSeat', 'devicePending', 'deviceRevoked', 'renew'] as const) {
    const s = translate(locale, `licence.reason.${k}`);
    assert.ok(s && !s.startsWith('licence.reason'), `${locale} ${k}`);
  }
});

test('key and invitation messages name the exact next step', () => {
  for (const locale of ['en', 'es', 'fr'] as const) {
    // PR 1.4 (22 Dec 2026): nobody publishes keys. The message says what it waits for, and where the device code is for a workspace that checks codes.
    assert.match(translate(locale, 'relay.crypto.thisDeviceCannotOpen'), /\S › \S/, `${locale}: missing keys names where the code is shown`);
    assert.match(translate(locale, 'page.login.errorInvite'), /7/, `${locale}: invite error says how long invitations last`);
    assert.match(translate(locale, 'page.login.errorInviteAs', { email: 'a@example.com' }), /a@example\.com/);
  }
  assert.match(translate('en', 'relay.err.thisDeviceWasNot'), /^Waiting for an Owner to open RebateHQ.*Settings › Sharing/);
});
