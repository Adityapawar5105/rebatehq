# Stress test of 17 Dec 2026, Phase 1c: verification

Built by Claude Code on the owner's instruction ("Start"), after Phase 1b. Items S12 and S13 of the full stress test of
17 Dec 2026. No vault schema, migration, licence or blueprint change.

## Before this phase: Phase 1b on main

- PR #144 passed all eight checks in CI #520. The owner merged it as `d508b75`.
- Vercel's production deployment of `d508b75` existed before the working branch was moved to the merge commit.
- On `main`, CI #521 and deploy smoke test #85 passed. Production's `/api/health` reports `d508b759b539`, and staging
  answers 200.

## S12: a workbook's hidden first sheet was opened by default

- **Cause:** Import Studio opened `sheetNames(...)[0]`, the first sheet in workbook order, whether Excel shows it or not.
- **Fix:**
  - `sheetList` (`lib/studio/sheets.ts`) reads only the workbook part (SheetJS `sheets: []`). It returns the names and the
    sheets Excel hides, both hidden and very hidden.
  - The Studio opens the first visible sheet (`hiddenSheets` on each file).
  - A notice names the hidden sheets and the sheet that was opened (`sheet.hiddenSkipped`). Opening a hidden sheet on
    purpose is still allowed and says so (`sheet.hiddenChosen`).
  - The sheet picker labels hidden sheets "(hidden)" (`studio.sheetHidden`).
  - en/es/fr.
- **Cost:** on a 38 MB, 200,000-row workbook, the new read took 135 ms against 221 ms for the old `bookSheets` read
  (Node, mean of three).
- **Tests:** `tests/stress-dec17-phase1c.test.ts`:
  - hidden and very hidden sheets are found;
  - an `.xlsx` and an `.xls` whose first sheet is hidden open the second, with the notice;
  - choosing the hidden sheet works and says so;
  - a workbook with no hidden sheet behaves as before.

## S13: "5%" was refused in a percent column, and 0.05 was read as 0.05%

- **Causes:**
  - a cell Excel shows as "5%" stores 0.05, and both workbook readers passed on the stored 0.05;
  - a typed "5%" failed the number check, because only currency signs were removed;
  - a "Discount %" column was always suggested as a percent, even when its values were 0-1 shares.
- **Fix:**
  - **Excel percent cells** are read as Excel shows them: `isPercentFormat` (an unquoted, unescaped "%", or built-in
    formats 9 and 10) and `percentText` (exact decimal shift, so 0.05 gives "5%" and 0.125 gives "12.5%"). This is in both
    `sheetGrid` and the streamed reader for large sheets (`percentStyles` in `lib/studio/xlsxstream.ts`).
  - **A "%" sign** is read by `cleanPercent` (`lib/studio/clean.ts`) where a percent belongs:
    - the rebate agreement's `rate_percent` ("2.5%" gives 2.5);
    - a discount mapped as a percent of list ("5%" gives 5%);
    - a discount mapped as a fraction of list: "5%" is still five percent, and 0.05 stays 5%.
    The cleaning summary says the signs were read (`cleaned.readPercentSigns`). Amount and quantity columns still refuse a
    "%" sign.
  - **Suggestion:** a discount column suggested as a percent whose sample values are all 0 to 1, with at least one share
    (0.05), is suggested as a fraction of list instead. This is the rule a plain "discount" column already had. Whole
    numbers (5, 10) stay percents, and a heading that says amount is never changed.
- **Tests:** `tests/stress-dec17-phase1c.test.ts`:
  - the helpers on several values and format codes;
  - the discount amount for "5%", "5" and "0.05", mapped as a percent and as a fraction;
  - "2.5%" in a rebate rate column;
  - a percent-formatted Excel column read as "5%" and "12.5%";
  - the fraction suggestion;
  - the streamed reader.
- **The Playground is unchanged:** its sample uses a `discount_amount` column, which the suggestion rule never touches,
  so its planted leaks and the manifest are unaffected.

## Checks run here

- `pnpm typecheck`: passes.
- `pnpm test`: 92 JavaScript and 617 TypeScript tests pass.
- Not run here: the browser gates and the database steps; CI runs them.

## Not verified

- A real customer workbook with hidden sheets or percent formats; the tests use SheetJS-written workbooks.
- A percent-formatted cell in an amount column is now refused (it showed "5%"), where it was read as 0.05 before. No
  sample has such a column.
- S15 to S19 and Phase 2: later parts.
