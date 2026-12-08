# Guided first session on the supplier example (pre-pilot readiness, phase 2)

8 December 2026. Built by Claude Code on the owner's instruction after the pre-pilot readiness plan.

## What changed

- After the Playground loads, **Home** shows a card, "Next: see the unpaid supplier credit", with a link to Supplier claims. It appears only while sample data is loaded and only where this role and plan can open Supplier claims (`cost`, and Professional or Scale), decided in `VaultApp` from the same sub-page rules as the sidebar.
- **Supplier claims** shows a three-step guide while the Playground's claims are in the unfiltered list: find claim HAR-2026-Q3 ($1,300 claimed, $950 received as credit memo CM-3098, $350 still owed); record a credit or use "Settle the rest" with a reason; import your own period ("Remove sample data" clears the example).
- "Hide this guide" is remembered on this device only (`localStorage` key `rebatehq.supplierGuide`). It is not a vault or server write.
- The figures come from the public walkthrough's own numbers (`lib/rebate/public-sample.mjs`), so what a visitor read before signing in is what the guide says.
- Why a card on Home and not a deep link: the `#` part of `/home#rebates-claims` does not survive the emailed sign-in link, so a visitor always lands on Home first.
- No Playground data, schema, worker command, licence or server change. `tests/fixtures/playground-manifest.json` is untouched.
- Strings in en, es and fr (fr-CA inherits fr).

## Checks run on 8 December 2026 (local only)

| Check | Result |
|---|---|
| `tests/sample-guide.test.ts` (prefix matches the Playground's, example detection, the guide's figures equal $1,300 / $950 / $350 and the Q3 reference, wiring rules: Home card only for sample data, guide on the claims tab only, filtering the grid does not hide it) | 4 pass |
| `tests/i18n.test.ts`, `tests/theme.test.ts`, `tests/playground-supplier.test.ts`, `tests/brand-name.test.js` | 21 pass in all |
| `tsc --noEmit` | clean for this change (stale `.next` types from another branch's build were removed first) |
| Lab production build and `scripts/test-vault-browser.mjs --browser=chrome --activation-only` (new flag that runs only the first-run scenario) | passes, including the new `guideUi` check and the existing activation and licence-outage checks |

`guideUi` in the browser: after "Try the Playground" Home shows the card; its link opens Supplier claims; the guide names HAR-2026-Q3 and "350.00 is still owed"; the Q3 row is in the claims grid; Hide removes the guide; after a reload and unlock it stays hidden; Home still shows the card.

## Not verified

- CI: passed all five checks in [CI run 48071026386](https://github.com/Adityapawar5105/rebatehq/actions/runs/48071026386) on `75a7083` (8 December 2026), and merged as PR #87. That run included the full vault gate in Chromium and Firefox; it has not been run locally, only the activation scenario.
- Nobody has watched a new accountant use the guide. That is part of the pilot's finance checks (readiness plan, Phase 5.3).
- The guide appears only on Professional and Scale workspaces with cost access. A Starter workspace sees neither the card nor the guide, by design.
- The guide shows once per device; a person who hides it and later loads the Playground on the same device will not see it again.
- Wording in Spanish and French has not had a native-language review.
