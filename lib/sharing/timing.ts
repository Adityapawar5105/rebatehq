// Sharing programme PR 3.3: how long shared changes take, kept in the worker's memory as plain numbers. No names, items or prices, nothing
// is written to the vault and nothing is sent anywhere; an Owner can save the summary in the diagnostics file.

/** The newest times that are kept. */
export const KEPT = 200;
/** Longer than this is a computer that was asleep or offline, not a slow update. */
export const LONGEST_MS = 600_000;
export type Times = { count: number; medianMs: number | null; p95Ms: number | null };

export class Timings {
  private values: number[] = [];
  add(ms: number) { if (Number.isFinite(ms) && ms >= 0 && ms <= LONGEST_MS) { this.values.push(Math.round(ms)); if (this.values.length > KEPT) this.values.shift(); } }
  /** Nearest rank: the p95 is a time that really happened, and never lower than 95% of them. */
  summary(): Times {
    const v = [...this.values].sort((a, b) => a - b), at = (p: number) => v.length ? v[Math.ceil(v.length * p) - 1] : null;
    return { count: v.length, medianMs: at(0.5), p95Ms: at(0.95) };
  }
}
