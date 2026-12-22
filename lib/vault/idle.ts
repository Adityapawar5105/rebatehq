// PR 1.1 (22 Dec 2026): how long an unlocked vault may sit unused before it locks itself. The workspace Owner chooses one of four
// times; the default is 30 minutes and nothing above an hour is accepted. The choice is kept inside the encrypted vault and, once
// team sharing has a signed grid, travels in that grid (signed by the Owner), so the server can neither set nor lengthen it.
export const IDLE_CHOICES = [5, 10, 30, 60] as const;
export type IdleMinutes = (typeof IDLE_CHOICES)[number];
export const DEFAULT_IDLE_MINUTES: IdleMinutes = 30;
export const isIdleMinutes = (value: unknown): value is IdleMinutes => typeof value === "number" && (IDLE_CHOICES as readonly number[]).includes(value);
/** A stored or received value; anything that is not one of the four choices reads as the default, never as "no lock". */
export const readIdle = (value: unknown): IdleMinutes => { const n = typeof value === "string" ? Number(value) : value; return isIdleMinutes(n) ? n : DEFAULT_IDLE_MINUTES; };
/** What a signed grid says about the idle lock: nothing for the default, so a grid without the choice is unchanged. */
export const idleField = (minutes: IdleMinutes): { idleMinutes?: IdleMinutes } => minutes === DEFAULT_IDLE_MINUTES ? {} : { idleMinutes: minutes };
