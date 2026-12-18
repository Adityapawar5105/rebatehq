// Pilot plan item 4 (12 Dec 2026): why a signed-in person's vault is read-only, said so they know exactly what to do next.
// The licence server signs one of these English sentences into the licence (its `reason`); the device shows the
// matching sentence in its own language. Older wording is kept so a licence saved before this change still matches.
export const LICENCE_REASONS = {
  noLicence: "Ask your workspace owner to request a pilot licence.",
  noSeat: "Your Owner has not given you a licence seat yet. Ask them to add a seat for you under Settings › Licence, seats and devices, then choose Check again.",
  devicePending: "This device is waiting for your Owner's approval. Ask them to approve it under Settings › Licence, seats and devices, then choose Check again.",
  deviceRevoked: "Your Owner removed this device from the workspace. Ask them to approve it again under Settings › Licence, seats and devices, or use a device that is still approved.",
  renew: "Renew your workspace licence.",
  tooManyPending: "You already have 5 devices waiting for your Owner's approval. Ask them to approve or remove them under Settings › Licence, seats and devices, then choose Check again.",
} as const;
/** Stress test S24 (17 Dec 2026): new devices one person may have waiting for approval at once. */
export const MAX_PENDING_DEVICES = 5;
export type LicenceReason = keyof typeof LICENCE_REASONS;
const OLDER: Record<string, LicenceReason> = {
  "Ask your workspace owner for a licence seat.": "noSeat",
  "This device needs owner approval or has been revoked.": "devicePending",
};
/** The reason code for a server sentence, or null for one this device does not know. */
export function licenceReasonCode(text: string | null | undefined): LicenceReason | null {
  if (!text) return null;
  // Stress test S10 (17 Dec 2026): a licence whose reason is the code itself is read as that code, not shown raw.
  if (Object.prototype.hasOwnProperty.call(LICENCE_REASONS, text)) return text as LicenceReason;
  for (const [code, sentence] of Object.entries(LICENCE_REASONS)) if (sentence === text) return code as LicenceReason;
  return OLDER[text] ?? null;
}
