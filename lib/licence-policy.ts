// Metadata only. The tier caps follow blueprint section 2 (Scale 2M lines since 14 Nov 2026, at the user's request).
export const LICENCE_LIMITS = {
  starter: { users: 1, locations: 1, products: 20_000, lines: 200_000 },
  professional: { users: 5, locations: null, products: 100_000, lines: 1_000_000 },
  scale: { users: 15, locations: null, products: 200_000, lines: 2_000_000 },
} as const;
export type LicenceTier = keyof typeof LICENCE_LIMITS;
/** Per batch, before filtering and validation. Stored capacity is a separate entitlement. */
export function importLimit(tier: LicenceTier) { return Math.min(1_000_000, LICENCE_LIMITS[tier].lines); }
export const ASSERTION_SECONDS = 3600;
export const OFFLINE_GRACE_SECONDS = 86400;
export const REFRESH_MS = 300_000;
export type LicenceClaims = { v: 1; sub: string; workspace: string; device: string; tier: LicenceTier; state: 'active' | 'readonly'; issued: number; expires: number; offlineUntil: number; reason: string };
export type LicenceEnvelope = { payload: string; signature: string };
export const lowerTier = (a: LicenceTier, b: LicenceTier): LicenceTier => ['starter','professional','scale'].indexOf(a) <= ['starter','professional','scale'].indexOf(b) ? a : b;
/**
 * Pre-pilot plan 4 (6 Dec 2026). A device clock may run behind the server by up to 5 minutes before a saved licence counts
 * as "issued in the future" (it was 60 seconds). A freshly received licence does not depend on this: the vault measures the
 * device clock against the signed issue time and corrects for it (`VaultLicence`), within MAX_CLOCK_SKEW_MS.
 */
export const CLOCK_TOLERANCE_MS = 5 * 60_000;
export const MAX_CLOCK_SKEW_MS = 86_400_000;
/**
 * Why a vault is read-only, so the device can say it (the bare "Reconnect to verify your licence" covered six failures).
 * noReply: no answer from the licence server and no saved licence; refused: the server refused this device (4xx);
 * unsupported: this browser cannot check Ed25519 signatures; signature: bad or missing signature or key; scope: issued for
 * another user, workspace or device, or impossible dates; clock: the device clock is far from the server's;
 * expired: the saved licence ran out (offline, or not renewed); readonly: the server's own reason applies.
 */
export const LICENCE_PROBLEMS = ['noReply','refused','unsupported','signature','scope','clock','expired','readonly'] as const;
export type LicenceProblem = typeof LICENCE_PROBLEMS[number];
/** The time check alone: '' when the clock is inside the licence window. */
export function licenceTimeProblem(c: LicenceClaims, now = Date.now(), offline = false): '' | 'clock' | 'expired' {
  if (now < c.issued * 1000 - CLOCK_TOLERANCE_MS) return 'clock';
  return now < (offline ? c.offlineUntil : c.expires) * 1000 ? '' : 'expired';
}
export function licenceWritable(c: LicenceClaims | null, now = Date.now(), offline = false) {
  return !!c && c.state === 'active' && licenceTimeProblem(c, now, offline) === '';
}

export function fitsLicenceCapacity(tier:LicenceTier, products:bigint, lines:bigint){const cap=LICENCE_LIMITS[tier];return products>=BigInt(0)&&lines>=BigInt(0)&&products<=BigInt(cap.products)&&lines<=BigInt(cap.lines);}
