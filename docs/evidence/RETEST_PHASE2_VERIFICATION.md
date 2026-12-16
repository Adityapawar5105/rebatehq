# QA retest, Phase 2: import fixes (16 Dec 2026)

Built by Claude Code on the owner's instruction, after the QA retest of 16 Dec 2026 (items F8, N8, N2 and N6). Import
Studio and the open Playground's own-file check. No vault schema, migration, command or licence change. Blueprint
section 22, item 52.

## What QA saw

- **F8 (P2, partly fixed):** a file whose currency column holds another currency on some rows was refused whole, with
  the row named, and no way to check the valid rows (QA case 11).
- **N8 (P2):** dates in 1900 and 2099 and a $1 trillion line were accepted with no warning, so one bad row can swamp a
  period's totals (QA case 14). QA asked for a warning, not a block, with a count of the rows affected.
- **N2 (P3):** "Invoice Number × quantity", "Line × quantity" and "% of list" were still offered on ID columns: the
  stress test F14 fix looked only at whether a column held numbers.
- **N6 (P3):** a header of "Ln" was not taken as the line number (QA case 10).

## The change

- **F8, rows in another currency are left out, not the whole file.** In `Studio.plan` (`lib/studio/studio.ts`), a row
  whose currency column is blank, an unsupported code or another currency is now rejected with its own reason
  (`issue.row.currencyBlank`, `issue.row.currencyUnsupported`, `issue.row.currencyOther`) through the new
  `Normalizer.rejectRow` (`lib/studio/rows.ts`), and goes to Fix Later like any rejected row. The other rows load.
  - Only a file with **no** row in its chosen currency is still refused whole, with the stress test's message naming
    the first row, value and column: its currency setting is then likely wrong.
  - In the open Playground the existing "Check the N valid rows and leave the M others out" button now appears for
    these rows too, and the result says how many were left out.
  - A folder pickup with such rows still waits for review (`cleanForAuto` needs no rejected rows).
- **N8, range warnings.** `unlikelyValues` counts, per sales file, the valid rows dated before 1 January twenty years
  back or more than a year ahead of the business date, and the rows with any amount of 100 million or more on one line
  (`UNLIKELY_LINE_CENTS`; list, discount, freight, rebate or cost). The review shows `import.datesOutOfRange` and
  `import.amountsOutOfRange` with the count and, for dates, the range. The rows still load.
  - The Playground's own-file results now show the review's warnings (`own-warnings`), which it did not before.
  - A batch with a warning is never imported by a folder pickup without a person (`cleanForAuto`).
- **N2, money columns only.** `identifierHeader` (`lib/studio/mapper.ts`) knows the headings the mapper already reads
  as an ID, date, quantity, unit, tier, category, reference or line number. `FileView.moneyColumns` (renamed from
  `numericColumns`) is a number column whose heading is none of those, and the mapping editor offers "× quantity",
  "% of list" and "share of list" only there. "Cost Center" and other unknown number columns stay offered.
- **N6, short line headings.** The line-number aliases add Ln, Ln no, Ln num, Ln nbr, Line nbr, Seq no, Seq num,
  Sequence no and Line seq ("Ln #" normalises to "ln no").
- **Messages:** five new keys in en, es and fr (`tests/i18n.test.ts`).

## Tests

- `tests/retest-phase2-import.test.ts` (new, 7 tests):
  - F8: with a mock engine that captures the staged CSV, only the three EUR rows of a mixed file are staged, and the
    three others are rejected with their reasons and rows; the issue texts; a file with no EUR row is refused whole,
    naming Row 2.
  - N8: a real DuckDB stage and validation: 3 dates and 2 amounts counted for business date 16 Dec 2026 (range
    2006-01-01 to 2027-12-17), including a cost of exactly 100,000,000.00. A negative cost (rejected) and an unreadable
    date (rejected) are not counted.
  - N2: `moneyColumns` and `identifierHeader` cases, and the Studio state of a staged file.
  - N6: Ln, Ln #, LN NO, Line Nbr and Seq No map to a generated line ID from that column.
- `tests/stress-phase1.test.ts`: the F8 whole-file refusal now uses a file with no row in the chosen currency, so it
  names Row 2.
- `tests/stress-phase2-import.test.ts`: Qty is no longer a money column.
- Playground gate (`scripts/test-playground-browser.mjs`, Chromium and Firefox in CI):
  - `currencyNamed`: four mixed files (another currency, blank, JPY, unsupported) each leave one row out with its
    reason, and offer to check the 9 valid rows; checking them shows "Checked 9 of the 10 rows read"; an all-CAD file
    checked as EUR is refused whole, with no valid-rows button.
  - `rangeWarnings` (new): a file with a 1900 date, a 2099 date and a $1,000,000,000,000.00 line loads, and the results
    warn "2 rows are dated before … or after …" and "one row has an amount of 100 million or more".

## Local checks

- `pnpm typecheck`: passed.
- Full `pnpm test` on Node 22.23.5: 88 of 88 JavaScript and 587 of 587 TypeScript tests; the watchdog never fired.
- Playground static build (`PLAYGROUND_EXTRA_ORIGINS=http://try.localhost:3200`) and its gate in this machine's
  Chromium: 17 check groups passed, including `currencyNamed` (`validRowsChecked: 9`, `wholeFileRefused: true`) and
  `rangeWarnings` (2 dates, 1 amount, loaded).

## Not verified

- The Playground gate in Firefox (CI runs it).
- The full Import Studio review screen with these warnings in a signed-in vault: the browser gates cover the
  Playground's own-file path, and the unit tests the worker.
- The 20-year and 100-million thresholds are a judgement, not a measured rule; a distributor that sells single lines of
  100 million or more will see the warning on every import.
