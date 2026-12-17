# Stress test of 17 Dec 2026, Phase 1e: verification

Built by Claude Code on the owner's instruction ("Start Phase 1e"), after Phase 1d. Items S16 and S17 of the full stress
test of 17 Dec 2026. No vault schema, migration, licence or blueprint change.

## Before this phase: Phase 1d on main

- PR #146 passed all eight checks. The owner merged it as `7c85951`.
- Vercel's production deployments of `7c85951` (in both projects) existed before the working branch was moved to the
  merge commit.
- On `main`, CI #525 and deploy smoke test #87 passed. Production's `/api/health` reports `7c85951f2c24`.

## S16: an overdue supplier claim was not flagged in the claims grid

- **Cause:**
  - Days past due were already worked out for the balance review and for both finance exports
    (`lib/rebate/finance.ts`, `lib/rebate/controller.ts`).
  - The claims grid's query (`claims` in `lib/rebate/supplier.ts`) did not have them, so HAR-2026-Q2 looked like any
    other submitted claim. It is $1,100, due 31 Jul 2026, with nothing received.
- **Fix:**
  - **The query:** it returns `days_past_due` (a new integer grid column), counted from the business date with the
    same rule as the exports. A claim counts when money is still owed (submitted, approved or paid with a balance) and
    the due date has passed. It is empty for drafts, cancelled claims, claims settled in full, and on the due date
    itself.
  - **The grid:**
    - an **Overdue** badge beside the status (`supplier.overdue`);
    - a **Days past due** column (`supplier.daysPastDue`) that sorts and filters like the others, with text such as
      "139 days past due" (`payment.pastDue`);
    - en/es/fr.
- **Tests:**
  - `tests/stress-dec17-phase1e.test.ts`, on the Playground's two claims:
    - Q3 is 47 days past due and Q2 139 on 17 Dec 2026;
    - neither is past due on Q2's due date, and Q2 is 1 day past due the day after;
    - sorting puts the most overdue first;
    - drafts and cancelled claims are never past due;
    - a malformed date is refused.
  - Playground gate `overdueFlagged`: HAR-2026-Q2 has the badge, and "139 days past due" matches the browser's local
    date.

## S17: "Exception lines 0" beside $68,516.67 of leakage

- **Found:** the tile is on Reports › Review packs (the Monthly Pricing Review Pack), not on Margin.
- **Cause:** both numbers were right but measured different things, and the screen did not say so.
  - The leakage is the leak finder's deduplicated total over all its rules (discounts, tiers, rebates, freight, cost
    rises and more).
  - "Exception lines" counted only sale lines priced below a guardrail floor or a contract price. The Playground's
    November has none: the leak rules that fire are about tiers, discounts and costs, not floors.
- **Fix:**
  - **The leak finder** returns `affectedLines`, the distinct lines with any leak. It uses the same query that already
    worked out the overlap, so there is no extra pass. A Leak Report on chosen findings uses the count for those
    findings (`scopeTotals`).
  - **The Review pack:**
    - the leakage gets its own **Lines with leakage** tile;
    - "Exception lines" is now **Lines below floor or contract price** (`cadence.exceptionCount`);
    - one sentence under the tiles says the two come from different checks (`cadence.leakVsExceptions`);
    - en/es/fr.
  - **The PDF** prints that sentence under its summary when the two counts differ. Its table total carries the new
    name.
- **After, in the Playground (November 2026):** $68,516.67 of leakage on 1,454 lines, and 0 lines below floor or
  contract price, with the note.
- **Tests:**
  - `tests/leak-passes.test.ts`: `affectedLines` equals the distinct lines in `lf_hits`, and lines hit by two rules
    are counted once. The pinned findings and totals are unchanged.
  - Playground gate `leakLinesShown`.
  - Vault gate review pack step: a line count beside the CA$20.00 leakage, the renamed tile and the note.

## Checks run here

- `pnpm typecheck`: passes.
- `pnpm test`: 92 JavaScript and 624 TypeScript tests pass.
- The Playground gate in Chromium, on a local build: 25 check groups pass, including `overdueFlagged` and
  `leakLinesShown`.
- Not run here: Firefox, the vault gate (with its new S17 step), the relay gate and the database steps. CI runs them.

## Not verified

- The overdue count uses the device's date, as the exports do. A claim due today in another time zone may show as
  overdue a day earlier or later.
- S18 and Phase 2: later parts.
