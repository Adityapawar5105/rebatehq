import { ASSERTION_SECONDS, OFFLINE_GRACE_SECONDS, LICENCE_LIMITS, type LicenceClaims, type LicenceEnvelope, type LicenceProblem } from './licence-policy';
/** A licence that failed its check, with the reason the device shows (pre-pilot plan 4). */
export class LicenceCheckError extends Error { constructor(public code: Extract<LicenceProblem, 'unsupported' | 'signature' | 'scope'>, message: string) { super(message); } }
export const licenceCheckCode = (e: unknown): LicenceProblem => e instanceof LicenceCheckError ? e.code : 'signature';
function bytes(s: string) { return Uint8Array.from(atob(s), c => c.charCodeAt(0)); }
/** The RFC 8032 test 1 public key as SPKI: a key every Ed25519-capable browser imports, to tell a bad key from no support. */
const PROBE_KEY = 'MCowBQYDK2VwAyEA11qYAYKxCrfVS/7TyWQHOg7hcvPapiMlrwIaaPcHURo=';
export async function ed25519Supported() { try { await crypto.subtle.importKey('spki', bytes(PROBE_KEY), 'Ed25519', false, ['verify']); return true; } catch { return false; } }
export async function verifyLicence(envelope: LicenceEnvelope, key: string, scope: { userId: string; workspaceId: string }, device: string): Promise<LicenceClaims> {
  if (!key || !envelope || typeof envelope.payload !== 'string' || typeof envelope.signature !== 'string' || envelope.payload.length > 4096 || envelope.signature.length > 200) throw new LicenceCheckError('signature', 'Licence could not be verified. Your vault remains available read-only.');
  // An older browser without Ed25519 in Web Crypto fails here: that is not a bad licence, and the device says so.
  let publicKey: CryptoKey;
  try { publicKey = await crypto.subtle.importKey('spki', bytes(key), 'Ed25519', false, ['verify']); }
  catch { throw await ed25519Supported() ? new LicenceCheckError('signature', 'The licence verification key is not valid.') : new LicenceCheckError('unsupported', 'This browser cannot check the licence signature.'); }
  let valid = false;
  try { valid = await crypto.subtle.verify('Ed25519', publicKey, bytes(envelope.signature), new TextEncoder().encode(envelope.payload)); }
  catch { throw new LicenceCheckError('signature', 'Invalid licence signature.'); }
  if (!valid) throw new LicenceCheckError('signature', 'Invalid licence signature.');
  const c = JSON.parse(envelope.payload) as LicenceClaims;
  if (c.v !== 1 || c.sub !== scope.userId || c.workspace !== scope.workspaceId || c.device !== device || !Object.hasOwn(LICENCE_LIMITS,c.tier) || !['active','readonly'].includes(c.state) || ![c.issued,c.expires,c.offlineUntil].every(Number.isSafeInteger) || c.expires < c.issued || c.expires > c.issued + ASSERTION_SECONDS || c.offlineUntil < c.expires || c.offlineUntil > c.issued + OFFLINE_GRACE_SECONDS || typeof c.reason !== 'string' || c.reason.length > 200) throw new LicenceCheckError('scope', 'Licence is for another user, workspace or device, or has invalid dates.');
  return c;
}
