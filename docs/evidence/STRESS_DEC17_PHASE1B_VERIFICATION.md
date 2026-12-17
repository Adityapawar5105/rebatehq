# Stress test of 17 Dec 2026, Phase 1b: verification

Built by Claude Code on the owner's instruction "Start Phase 1b". Items S14 and S11 of the full stress test of
17 Dec 2026. No vault schema, migration, licence or blueprint change.

## Before this phase: Phase 1a on main

- PR #143 passed all eight checks in CI #518. The owner merged it as `f505918`.
- Vercel's `main` deployment of `f505918` existed before the working branch was pushed at the merge commit.
- On `main`, CI #519 and deploy smoke test #84 passed. Production's `/api/health` reports `f505918a63e4`, and staging answers 200.

## S14: malformed input gave TypeErrors

- **How it was found:** the report lists no commands, so a fuzzer was written: `tests/worker-fuzz.test.ts`.
  - Every command in `ACTION_CAP` goes through the real `dispatch`, as an Owner on Scale.
  - Each gets eight malformed shapes: every field missing, null, a number, text, an array, an object, a negative number
    and a 24-digit number.
  - It runs on an empty vault and on one with products, customers, a guardrail and a price.
  - A refusal must be our own error (`VaultError`, `StudioError`, `RelayError`), whose text is fixed and plain.
- **What it found before the fix (17 commands):**
  - `sqlText` called with something other than text ("text.replaceAll is not a function"): `priceRollback`,
    `priceLandedCheck`, `priceLandedState`, `quoteGuidance`, `quoteCrossSell`, `quoteOutcome`, `sourceRemovePreview`;
  - a grid offset or page size that is not a number reached SQL as `NaN` (a binder error): `agentRows`, `customerList`,
    `deadRows`, `productList`, `serviceOrders`, `supplierClaims`;
  - an `input` that is null: `competitorAdd`, `marginBridge`, `pricePlan`;
  - `benchShared` with a malformed payload threw a bare Error.
  The count differs from the report's 22. Its list was not given; the commands below need a browser and could not be
  fuzzed in Node, and the report may have counted some of them.
- **Fixes:**
  - `sqlText` (`lib/money/exact.ts`) refuses a value that is not text with `VaultError("INPUT", vault.badInput)`.
  - Grid paging (`lib/grid/sql.ts`, `whole`): a limit or offset that is not a number falls back to the default and the
    first page.
  - `competitorAdd`, `marginBridge` and `pricePlan` check that `input` is an object (`inputObject` in
    `lib/vault/service.ts`), after their own plan and role checks, so those still answer first.
  - `benchShared` turns the shared payload check's Error into the plain refusal (`lib/bench/local.ts`); the server's use
    of `checkPayload` is unchanged.
  - New message `vault.badInput`, en/es/fr: "This request was not in the form RebateHQ expects, so it was not carried
    out. Reload the page and try again."
- **On screen before the fix:** the worker already sent only "The local operation failed" for anything that was not our
  own error, so no TypeError text reached the page. A malformed request now gets a message that says what to do.
- **Not fuzzed in Node:** `backupStatus`, `folderGet`, `folderPickup`, `folderSet` and `storage` need IndexedDB or
  `navigator.storage` before they read their input. The test lists them with that reason.
- **The test guards itself:** with the old `sqlText` restored, all three tests fail.

## S11: a 12-digit quantity gave a raw database overflow

- **Reproduced:** a quote line with quantity 999,999,999,999 was accepted (13 whole digits were allowed), and the quote
  total then failed with "Overflow in multiplication of DECIMAL(18) (9999999999990000 * 10000)". The cause:
  - quantities are `DECIMAL(18,4)`;
  - reports scale them with `quantity*10000` inside that type, which overflows from 10 billion.
  Price Check was not affected.
- **One limit, typed or imported: 999,999,999.9999** (9 whole digits, `MAX_QUANTITY_DIGITS` in `lib/studio/load.ts`):
  - quote lines and Price Check (`QTY` in `lib/quotes/quotes.ts`). The message `quote.quantityInvalid` now names the limit;
  - imports (`quantity` and `quantity0` fields). A larger quantity is a row issue (`quantity:invalid`) that goes to Fix
    Later. `issue.useAQuantityAbove` and `issue.useANonNegative2` name the limit. Before, 14 whole digits passed.
- **A quote line's total** (quantity × price, in exact integers) must stay under one trillion (`MAX_LINE_CENTS`), so 200
  lines always fit the database's exact totals. Above it: `quote.lineTooLarge`, "Line {line}: quantity times price comes to
  a trillion or more…".
- **Older vaults:** 23 report expressions in 11 files widen the quantity to `DECIMAL(38,4)` before scaling it (margin
  bridge, leak finder, deal guidance, quote totals, win/loss, vendor review, alternatives, pricing operations, rules,
  what-if, cost basis), as does the import's cost-from-item-list step. A quantity stored before this change, above the
  new limit, still totals.
- **Tests:** `tests/stress-dec17-phase1b.test.ts`:
  - four quantities over the limit refused on Price Check and on a quote, for a Pricing Owner and a Sales Rep;
  - 999,999,999.9999 × $120.00 accepted, with an exact total;
  - the line-total limit at 100 × $10 billion (refused) and 99 × $10 billion (accepted);
  - a 13-digit stored quantity that totals. This test fails with the old SQL, with the same overflow the report saw;
  - the import rule on six quantities.

## Checks run here

- `pnpm typecheck`: passes.
- `pnpm test`: 92 JavaScript and 608 TypeScript tests pass. On the way, two older tests refused Starter before the new
  input check; that check was moved after the plan check.
- Not run here: the browser gates (the Playground gate uses Price Check and quotes) and the database steps; CI runs them.

## Not verified

- The five commands that need browser storage were not fuzzed.
- Partly valid input (a real id with one malformed field inside) was fuzzed only as far as the eight whole shapes reach.
- S12, S13 and S15 to S19, and Phase 2: later parts.
