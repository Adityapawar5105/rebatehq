// List prices (blueprint section 22, item 37), billed annually, in whole US dollars a month. The open Playground shows
// them (item 44). The licence carries no price; this is display only. tests/plans.test.ts checks them against item 37,
// and the marketing site checks its own pricing.json the same way.
import type { Tier } from "./vault/protocol";

export const LIST_PRICE_MONTHLY_USD: Readonly<Record<Tier, number>> = { starter: 499, professional: 999, scale: 1999 };
