# Statement header spellings (pre-pilot readiness plan, Phase 3)

Built by Claude Code on 8 December 2026. Worker and one screen; no schema, migration, licence or new command.

## What changed

- `lib/rebate/reconciliation.ts` reads the six statement columns by heading instead of by position. A fixed list of common spellings is accepted for each column (for example Vendor, Credit memo #, Date, Credit amount, Curr, Claim ref), compared with case, spaces and punctuation ignored. The columns may come in any order, and each must appear exactly once.
- Every other rule is unchanged: one supplier, one sheet, no formulas or merged or hidden cells, 200 rows, 256 KB, text references, workspace currency, exact claim reference or an amount-and-date suggestion, no fuzzy supplier matching. Row-level problems still mark that row invalid; a row with a missing cell is flagged, never padded.
- A refusal now says why: the number of columns found, the column number and heading that is not recognised (control characters removed, 40 characters at most), two columns that read as the same field, more than 200 rows, no credit rows, or more than one supplier (both names). A formula or number in a heading, a hidden or merged cell and a bad encoding still give the general file message.
- The review result carries `columns` (the heading in the file and the field it was read as). Reconcile supplier credits shows "How RebateHQ read your columns" above the grid, before any credit can be recorded.
- Messages exist in English, Spanish and French with matching placeholders.

## Checks run locally

- `tsc --noEmit` clean.
- `tests/supplier-statement.test.ts`: 4 tests pass (two existing, two new: aliases in CSV and XLSX in a different order, with the date found by heading; refusals by name, and a review on a database fixture with renamed headings). Three existing assertions changed from the general message to the specific one (more than one supplier, more than 200 rows, no rows).
- `tests/i18n.test.ts` passes (keys used, placeholders match).

## Not verified

- CI has not run on this change; record its number here when it passes. The vault gate in Chromium and Firefox, with the new `credit-columns` assertion, has not been run locally.
- Spanish and French wording has had no native review.
- No real supplier statement has been read with this. The alias list is a first guess from common usage and should grow from the pilot customer's actual file; a free-form column mapper stays on the after-pilot list.
