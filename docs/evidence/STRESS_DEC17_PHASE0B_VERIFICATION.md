# Stress test of 17 Dec 2026, Phase 0b: verification

Built by Claude Code on the owner's instruction to start the next phase once the deploy smoke test passed. Items S2, S6
and S7 of the full stress test of 17 Dec 2026. Blueprint section 22, item 53. No vault schema, migration or licence change.

## Before this phase: Phase 0a on main, and the smoke test

- PR #140 (Phase 0a) passed all eight checks in CI run 49994918114 on `996eeb0`. In that run, the new database step
  "Owner changes under concurrency (stress test S1)" passed all 8 checks (4 ordered, 100 free-running rounds). The owner
  merged it as `d8cd15b`, and CI #515 on `main` passed.
- **Deploy smoke test #81 failed with `not-deployed`.** Production still served `de60e6e` after 20 minutes. Every other
  check against the live site passed. Vercel had no `main` deployment of `d8cd15b` in either project. Its only build of
  that commit was under the working branch's name, because the branch was pushed at the merge commit about 15 s after
  the merge, and the production project cancels branch builds. After the merge before it (`de60e6e`) the same push
  produced both builds, so this is a race, not a rule. From now on the working branch is not pushed at a merge commit
  until Vercel's `main` deployment of it exists.
- With the owner's permission, `main` at `d8cd15b` was deployed to `rebatehq-production` (`dpl_EmSKoNTMnXP4yXBp8f5M3XANYhVg`).
  Production served `d8cd15b` after 6 checks, and smoke test #82 (run 50002455211) passed every check and closed issue #141.
  Staging (`rebatehq`) is still on `de60e6e` until the next merge to `main`.

## S2: a quote below cost submitted with no warning or approval

- **Cause:** a line's status came only from its guardrail, so with no guardrail it was "unset" and submit checked the floor
  only. QA's case: $1 on a $255-cost line (−25,403%).
- **Fix:** `needsApproval` in `lib/quotes/quotes.ts`, applied as each line is priced (`lineValues`):
  - a person who can see cost: a line below the item's cost is red, guardrail or not;
  - a person who cannot see cost (a Sales Rep): never judged on cost. Otherwise trying prices until a line turned red would
    reveal cost (decision 16). For them a line with no guardrail is red below the book price, or when there is no book
    price. With a guardrail, the floor decides as before (a floor based on cost was already replaced by the target).
- A red line still needs an exception reason and approval on submit, as a below-floor line always did. A red line that is
  not below its floor reads "Red: needs approval" and "Needs approval" (`quotes.zone.approval`, `quotes.answer.approval`),
  with the warning `quote.warnNeedsApproval`. `quote.reasonRequired` and `quotes.reasonNowNeeded` no longer say "floor"
  only. en/es/fr.
- **Not covered:** a Sales Rep's line above the book price but below cost, or above a floor set below cost, is not flagged.
  Both are the Pricing Owner's own settings, and flagging them would reveal cost to the rep.
- **Tests:** `tests/quotes.test.ts`. The lifecycle test's Pricing Owner quote at $0.01 on a $1.00-cost item with no
  guardrail is now red and pending with a reason; it was submitted unchecked before. The new S2 test covers each rule. A
  rep's line on an item with no guardrail turns red only by the book price, and the rep's view carries no cost.

## S6: errors appeared at the top of the page, out of view

- `useNearError` (stress test plan F5) now also covers:
  - Pricing guardrails (`guard-error`): a floor above the target, or an amount that is not a price;
  - Price Check (`price-check-error`); a new check clears the earlier result first;
  - quote line changes (`quote-line-error`: Update prices, Add line, Remove, Use suggestion, cross-sell Add), Submit
    (`quote-submit-error`) and withdraw, send, check decision, approve and reject (`quote-action-error`). "Enter prices like
    12.50" and "With your new price a line needs approval" are shown there too, not in the status line at the top.
- Supplier claims (`RebateFinance.tsx`): a refused payment (a duplicate reference, an overpayment) is shown inside the
  payment form under Record payment, and a refused write-off under its button, each with focus (`claim-payment-error`).
  Void and reopen errors stay at the top of the section, beside those buttons.

## S7: "Check my file" ticked "I checked this mapping"

- `OwnFile.tsx` set `confirmed: true` itself before checking. It now refuses with `own.confirmFirst` ("Tick “I checked
  this mapping” above first…", en/es/fr) beside the Check button until the person ticks the box.

## Playground gate (`scripts/test-playground-browser.mjs`)

- `mappingLeftToYou`: the box starts unticked, Check my file without it shows the error and loads nothing, and the box
  stays unticked. Every later check ticks it first, as a person would.
- `errorsInView`: a duplicate payment and an overpayment in the payment form, an unknown item in Price Check (with no
  earlier result left under it), a price with three decimals beside Update prices, and a floor above the target beside
  Save guardrails. Each is checked for focus on the error itself, not the page.
- Local run in Chromium on a fresh static build: 21 check groups passed.

## Local checks

- `pnpm typecheck`; `pnpm test`: 92 of 92 JavaScript and 597 of 597 TypeScript tests.
- The Playground gate in Chromium (above). Playwright here expected headless shell build 1248; the installed 1243 was
  linked in its place for the local run only.

## Not verified

- The Firefox Playground gate and the authenticated Chromium and Firefox vault gates, until this pull request's CI.
- A Sales Rep's quote screen in a signed-in vault with a below-book line and no guardrail (the unit test covers the worker).
- The Spanish and French wording, like the rest of those catalogs, has not been reviewed by a fluent speaker (F12).
