/** The email check guards the app flow. Only the local secret opens the envelope. */
export function recoveryUntil(claims: {sub?: string; amr?: unknown; exp?: number} | undefined, userId: string, now = Date.now()) {
  if (!claims || claims.sub !== userId || !Array.isArray(claims.amr) || !Number.isSafeInteger(claims.exp)) return 0;
  let until = 0;
  for (const item of claims.amr) {
    if (!item || !["otp", "magiclink"].includes(item.method) || !Number.isSafeInteger(item.timestamp)) continue;
    const start = item.timestamp * 1000;
    if (start <= now) until = Math.max(until, Math.min(start + 600_000, claims.exp! * 1000));
  }
  return until > now ? until : 0;
}
