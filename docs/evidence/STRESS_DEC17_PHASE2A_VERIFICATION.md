# Stress test of 17 Dec 2026, Phase 2a: verification

Built by Claude Code on the owner's instruction (18 Dec 2026: check the new changes on `main`, compare them with what
is left, and carry on with what is left). Items S20 and S21 of the full stress test of 17 Dec 2026. No vault schema,
migration, worker command, licence or blueprint change.

## Before this phase

- **Phase 1f on main:** the owner merged PR #148 as `9b8799c`. Its deploy smoke test #89 passed, but `main`'s CI #530
  failed in "unit tests, audit and build": a JavaScript test process ended at teardown without a test failure.
- **Seven PRs since, merged by the owner:** #149 (CI #530: WebAssembly test teardown), then #150 to #155 from a separate QA
  pass:
  - #150: conflicting currency codes;
  - #151: partial imports in the Leak Report, and 10,000 issues in the corrections file;
  - #152: quote sharing labels and the Won guard;
  - #153: import and start-up speed;
  - #154: report notes, gross estimates and claims;
  - #155: reconnect and recovery in the rehearsal.
- **Checks on `main`:** every CI run and deploy smoke test from #532 on passed. The last were CI #545 and smoke test #96
  on `e36e67a`.
- **Overlap with this plan:** none of those PRs covers S20, S21, S24, S25 or S27 to S32. This phase starts from
  `e36e67a`.

## S20: dates that read two ways, a heading used twice, and a file wider than 256 columns

- **Found:**
  - **Ambiguous dates:** Import Studio already warned about dates such as 03/04/2026 (`import.datesSuchAs03`). The
    Playground's own-file check showed none of the file's notices, so there the warning never appeared.
  - **Mixed order:** a file whose dates include both 13/04 (only day-first) and 04/16 (only month-first) got no notice.
    The rows in the other order were then rejected one by one as dates that do not exist.
  - **Duplicate headings:** a heading used twice was renamed "Extended Price (2)" and the first column was matched,
    with no word.
  - **Wide files:** a 2,000-column CSV kept its first 256 headings with no notice. Each data row was rejected as "a cell
    is longer than 4,000 characters or the row has more than 256 columns".
- **Fix:**
  - **Dates:** `detectDateFormat` returns `mixed: true` when the sample has dates that fit only one order and others
    that fit only the other. Import Studio then says so (`import.datesMixed`). The ambiguous and one-way cases are
    unchanged.
  - **Duplicate headings:** `duplicateHeadings` in `lib/studio/studio.ts` lists the columns that share a heading, and
    the file view names them and the one matched automatically (`import.duplicateHeading`): "The heading "Extended
    Price" is used by columns G, H. Column G is matched automatically: check that it is the one you want."
  - **Too many columns:**
    - `CsvTokenizer` counts every field in a row, including those past 256 (`widest`).
    - `widestRow` reads the sample. A delimited text file wider than 256 columns says how wide it is
      (`import.tooManyColumns`: "This file has 2,000 columns, and RebateHQ reads up to 256…").
    - Such a row is rejected with its own reason (`issue.row.tooManyColumns`); `RowSink` passes the new `wide` flag.
    - Spreadsheets already had their notice (`sheet.onlyTheFirstColumns`).
  - **The Playground's check step** shows the file's notices before "Check my file" (`own-notices`).
  - en/es/fr.

## S21: right-to-left and zero-width characters kept in IDs

- **Found:** `cleanId` trimmed and collapsed spaces but kept characters that show nothing. So "C1" and "C\u200B1" (a
  zero-width space), or "P\u202E1" (a right-to-left override), became different customers and products that look the
  same on screen.
- **Fix:**
  - `HIDDEN_CHARS` in `lib/studio/clean.ts` covers:
    - zero-width spaces and joiners (U+200B to U+200D, U+2060 to U+2064);
    - the text-direction marks, embeddings, overrides and isolates (U+200E, U+200F, U+202A to U+202E, U+2066 to U+2069,
      U+061C);
    - the byte-order mark (U+FEFF), the soft hyphen (U+00AD) and U+180E.
  - `cleanId` removes them from every ID and line number before its other cleaning, and the cleaning summary says so
    (`cleaned.removedHiddenCharacters`). Visible letters, accents included, are kept.

## Tests

- **`tests/stress-dec17-phase2a.test.ts`** (6 tests):
  - each hidden character is removed and reported, and a clean or accented ID is left alone;
  - two sales rows whose customer and product differ only by a hidden character are staged as `C1` and `P1`, with no
    hidden character reaching the vault;
  - mixed dates are flagged with "/", "-" and "." separators, and ambiguous, one-way and ISO dates are unchanged;
  - the file view's notices for ambiguous and mixed dates;
  - a heading used three times, and the file view naming columns G and H with G matched;
  - a 2,000-column file: the notice, its row rejected for its width (not for a long cell), and no notice for a narrow
    file.
- **Playground gate `importNotices`:** a file with dates such as 03/04/2026 and "Extended Price" twice shows both
  notices before the check.

## Checks run here

- `pnpm typecheck`: passes.
- `pnpm test`: 93 JavaScript and 634 TypeScript tests pass.
- The Playground gate in Chromium, on a local build: 27 check groups pass, including `importNotices`.
- Not run here: Firefox, the vault gate, the relay gate and the database steps. CI runs them.

## Not verified

- Mixed date orders are found in the first 200 data rows, as the format itself is. A file whose other-order dates all
  come later still loses those rows as dates that do not exist, with a row-by-row reason and no file notice.
- The column count is read from the text sample (the first 256 KiB). A wider row further down is still rejected with
  its own reason.
- S24, S25 and S27 to S32 follow in later parts.
