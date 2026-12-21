// Navigation hint shared with the sign-in link's new tab. Never used as proof of identity.
const key = "rebatehq.recoveryIntentUntil";
export function recoveryIntent(action: "begin" | "end" | "read") {
  try {
    if (action === "begin") localStorage.setItem(key, String(Date.now() + 30 * 60_000));
    if (action === "end") localStorage.removeItem(key);
    const until = Number(localStorage.getItem(key));
    return Number.isSafeInteger(until) && until > Date.now();
  } catch { return false; }
}
