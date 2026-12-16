# QA retest, Phase 3: copy and polish (16 Dec 2026)

Built by Claude Code on the owner's instruction, after the QA retest of 16 Dec 2026 (items N3, N4, N5 and N7). Wording,
where two errors are shown, and the Playground tour. No vault schema, migration, worker command, licence or blueprint
change. F12 (Spanish and French) is unchanged: both stay labelled as drafts until a fluent speaker reviews them, which is
the owner's decision.

## What QA saw and what changed

- **N3:** the Playground's import page and Home still said "Reload the page to see the sample again", though the sample
  now comes back by itself after a refused check. `own.replaces` now says "After the check, Back to the sample puts the
  sample back", and `own.home.role` points to Data Hub › Import files › Back to the sample (en, es, fr).
- **N4:** a PDF renamed .csv was refused at the top of the page, starting "report.csv: this is not…".
  - The message now names the file itself: "report.csv is not a CSV or text file: it starts like a PDF file." The
    worker gives it the code `NOT_TEXT` so the file name is not added again as a prefix (`lib/studio/studio.ts`).
  - The Playground shows it under the drop zone with focus (`own-pick-error`), and so does the full Import Studio for
    any file refused as it is added (`studio-add-error`), through the stress test's `useNearError`.
- **N5:** the column help said amounts have "no currency symbols or grouping", yet "$99.10" loads, because the import
  removes currency signs, codes and thousands separators and lists them as cleaned. `shell.columns.note` and
  `issue.useANonNegative` now say so (en, es, fr).
- **N7:**
  - The button read "leave the 1 others out". `own.loadValid` is now a plural message: "Check the 9 valid rows and
    leave out the one row that failed" (en, es, fr).
  - The tour came back over the import page after a refused check: it is hidden while the person's own file is loaded,
    and the refusal puts the sample back. Picking a file now closes the tour for the rest of the tab (`closeTour` in
    `components/local/Playground.tsx`); a reload still starts it again, as before.

## Tests

- `tests/retest-phase3-copy.test.ts` (new, 4 tests): no reload advice in `own.home.role` or `own.replaces` in any
  language; the PDF refusal's code, its opening words and the file name first in es and fr; "$99.10", "USD 1,234.50" and
  "1.234,50 €" clean to amounts and the help no longer forbids them; the singular and plural button text.
- `tests/stress-phase2-import.test.ts`: the F13 refusal now starts with the file name.
- Playground gate (`scripts/test-playground-browser.mjs`):
  - `tourStaysClosed`: after a refused check puts the sample back, the tour is not shown, and the button reads "Check
    the 9 valid rows and leave out the one row that failed".
  - `pdfRefusalInView`: the pick screen says "After the check, Back to the sample puts the sample back" and has no
    reload advice; a PDF renamed report.csv is refused under the drop zone, starting "report.csv is not a CSV or text
    file", with focus, and no check step opens.

## Local checks

- `pnpm typecheck`: passed.
- Full `pnpm test` on Node 22.23.5: 88 of 88 JavaScript and 591 of 591 TypeScript tests. The first full run failed one
  test, `tests/studio.test.ts` expecting the phrase "non-negative amount"; the English message keeps that phrase now.
- Playground static build and its gate in this machine's Chromium: 19 check groups passed, including `tourStaysClosed`
  and `pdfRefusalInView`.

## Not verified

- The Playground gate in Firefox (CI runs it).
- The full Import Studio's `studio-add-error` placement in a signed-in vault: no browser gate adds a refused file there.
- The Spanish and French wording, like the rest of those catalogs, has not been reviewed by a fluent speaker (F12).
