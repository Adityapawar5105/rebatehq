// Stress test plan F1 (15 Dec 2026): the legal documents live on the marketing site (rebatehq-site, /legal/*). The owner
// writes and publishes their text there; the app only links to them, so a form that collects contact details always has
// its privacy notice beside it.
export const LEGAL_URLS = {
  terms: "https://rebatehq.app/legal/terms",
  privacy: "https://rebatehq.app/legal/privacy",
  pilotTerms: "https://rebatehq.app/legal/pilot-terms",
} as const;
