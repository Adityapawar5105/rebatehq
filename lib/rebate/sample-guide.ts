// Pre-pilot readiness, phase 2 (8 Dec 2026): the guided first session on the Playground's supplier example.
// Pure and free of the engine, so the screens can import it. The figures are the public walkthrough's fictional ones.
import { sample, expected, credited, gap } from "./public-sample.mjs";

/** Claim ids of the Playground's supplier case start with this (lib/studio/playground-supplier.ts keeps the same prefix; a test compares them). */
export const EXAMPLE_CLAIM_PREFIX = "playground-";

/** True when the claims on this page include the Playground's supplier case. */
export const hasExampleClaims = (rows: readonly { id?: unknown }[]) => rows.some(r => String(r.id ?? "").startsWith(EXAMPLE_CLAIM_PREFIX));

/** The Q3 claim as the guide names it: amounts in cents as text, the same shape the screens format. */
export const exampleFigures = () => ({
  reference: "HAR-2026-Q3",
  credit: sample.credits[0].reference,
  claimed: String(expected),
  received: String(credited),
  owed: String(gap),
});

export const GUIDE_STORAGE_KEY = "rebatehq.supplierGuide";
