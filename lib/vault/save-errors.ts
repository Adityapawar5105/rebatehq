// QA report of 10 Dec 2026, RHQ-03: "The change is in memory but could not be saved. Free disk space and retry Save"
// appeared with 204 GiB free, and the cause was thrown away. The browser names why a write failed in the error's
// `name`; only that name is read here, never the message, which an engine or file error may build from user data.
export type SaveFailure = "quota" | "busy" | "blocked" | "other";

/** Why a write to the browser's vault storage failed, from the error name alone. */
export function classifySaveError(error: unknown): SaveFailure {
  const name = typeof error === "object" && error !== null ? String((error as { name?: unknown }).name ?? "") : "";
  if (name === "QuotaExceededError") return "quota";
  // Another window holds the file, or the profile is busy. Often gone a moment later.
  if (name === "NoModificationAllowedError" || name === "InvalidStateError" || name === "NotReadableError" || name === "AbortError") return "busy";
  if (name === "NotAllowedError" || name === "SecurityError") return "blocked";
  return "other";
}

const sleep = (ms: number) => new Promise<void>(resolve => setTimeout(resolve, ms));
/**
 * Runs one save attempt, and again after a short wait when the failure may be passing. A full store or a refusal is
 * not retried: another attempt would only encrypt the whole vault a second time to fail the same way. The attempt
 * must leave the previous snapshot untouched when it fails (VaultStorage.publish removes its own partial file).
 */
export async function publishWithRetry<T>(attempt: () => Promise<T>, wait: (ms: number) => Promise<void> = sleep, delays: readonly number[] = [300, 1200]): Promise<T> {
  for (let n = 0; ; n++) {
    try { return await attempt(); }
    catch (error) {
      const kind = classifySaveError(error);
      if (n >= delays.length || kind === "quota" || kind === "blocked") throw error;
      await wait(delays[n]);
    }
  }
}
