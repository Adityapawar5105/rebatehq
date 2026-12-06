# Pre-pilot audit: screens the pilot will use (verification)

5 December 2026. Built by Claude Code after the pre-pilot QA audit of release `1b6b5d9`. It follows the settlement fixes (`SETTLEMENT_VERIFICATION.md`, PR #79) and carries over that PR's last commit, which was pushed after the merge: the Review Pack claim totals use the settlement balance (`claimTotals` in `lib/reports/pack.ts`).

No schema, migration, worker command or blueprint change.

## What the audit found and what changed

| Audit item | Before | After |
|---|---|---|
| **Supplier claims layout** (medium) | The terms form was always open at the bottom. At 1440 × 900, Save claim draft started at y = 1,693; at 320 × 740, at y = 2,556. | The claims card comes first, with **Add claim** in its header. The form opens only from Add claim or Edit draft, right under the claims, scrolled into view with its first field focused. The confirm box, Save and Cancel sit in a bar that stays at the bottom of the screen while the fields scroll (`uiStyles.stickyActions`). Review, reconciliation and the finance export follow, so they move up once the form is folded. |
| **Money entry** (medium) | Guardrails took integer cents: the $90 floor needed 9000. | Start, target and floor take decimal amounts in the workspace currency (90.00 or 90,00), and the formatted floor shows beside Save guardrails. Amounts are converted to cents only when saving, so stored data does not change. Quotes and guardrails share `MoneyInput` and `priceToCents` (`lib/money-text.ts`). |
| **Seat assignment** (medium) | A required "Workspace member user ID" text field. | The Owner picks a member by email from a list showing each person's role and seat state (has a seat, no seat, not active). People who already hold a seat cannot be picked again. The page reads members and seats on the server, so it makes no new browser request. |
| **Repeated labels** (low) | Price Check and Supplier claims repeated the page title as the first card heading. | The cards are named for their task: "Look up a price" and "Claims and balances", in English, Spanish and French. |
| **Full-capacity run** (test) | The `--full` run measured 1M and 2M lines in the main vault, then stopped when the Recovery tracker check added line 2,000,001. The capacity seed also replaced the main vault's data. | The capacity runs use a vault in a browser profile of their own, and the main vault is restored afterwards. The checks after them run on the main vault as before (`capacityIsolated`). |

## Checks

**Unit tests:** `tests/money-text.test.ts`. 90.00, 90 and 90,50 become cents. Negative amounts, three decimals, thousands separators, currency symbols and exponents are refused. Cents round-trip through the form text.

**Browser gate** (`scripts/test-vault-browser.mjs`):
- `suppliersUi`:
  - The terms form is closed until Add claim, and Save is in view when it opens.
  - At 320 × 740, Add claim opens the form with Save in view, Save stays in view after scrolling, the page does not widen, and Cancel folds the form again (`layoutAddClaim`, `saveInView320`).
- `reportsUi`: guardrails are entered as 120.00 / 100.00 / 80.00. The formatted floor shows "80.00", and an invalid amount shows the format message.
- The other guardrail steps and the relay gate now type decimal amounts.

**Invite gate** (`scripts/test-invite-browser.mjs`, real local Supabase in CI): the Owner's seat picker lists the invited colleague by email as "Rep · Has a seat", and that option cannot be picked (`seatPicker`, 7 checks).

**Local runs (5 Dec 2026):** 543 unit tests (80 JS + 463 TS), `next build --webpack`, and the Chrome vault gate against a local production build with `VAULT_LAB_ENABLED` (status passed, 73 check groups including `suppliersUi` and `reportsUi`). The invite and relay gates need local Supabase and run in CI.

## CI failures on this branch and their causes

| Run | Where it stopped | Cause | Fix |
|---|---|---|---|
| CI #352 | Invite gate: the seated colleague's option read as selectable. | The new check read the option's state once with Playwright's `isDisabled()` while the page was still settling after the Approve click. | The check waits up to 10 s for the option to be disabled, and reports its HTML if it never is. It passed in CI #354. |
| CI #353 | `shareUi`: "Cost can be ticked for a Sales Rep". | A real gap in the hand-off form: the cost lock read the row counts, a second worker call that lands after the form renders. Until then, Cost was enabled for a Sales Rep. The worker always refused cost for that role (D18), so no data was exposed. | The lock comes from the pack catalog (`PACKS[p].cost`), so it holds from the first render. |
| CI #354 | Firefox `activationUi`: the line count never reached 0 after **Remove sample data**. | A layout shift. When Margin opens, the leak scan's progress bar was inserted above the notices and moved the button down 96 px, then back up when the scan ended (measured in Firefox and Chromium). A click in that window landed where the button had been, so nothing ran. Removal itself takes about 3 s in Firefox. | The progress bar floats at the bottom of the screen (`.progress` in `shell.module.css`) and no longer moves the page. `activationUi` now records the button's position on every frame while Margin loads and fails if it moves (`bannerStillWhileLoading`). |

## Not covered

- The `--full` capacity run was not repeated here; it takes the 1M and 2M seeds. The change only moves the capacity runs into their own profile.
- Hosted seat assignment (Phase 4 of the plan) remains unverified.
