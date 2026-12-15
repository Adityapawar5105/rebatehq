# Stress test plan, Phase 1: verification

15 Dec 2026. Built by Claude Code after Phase 0 merged (PR #128, `main` green in CI #490). The owner asked for each phase to be merged once its CI passes. Blueprint section 22, item 50.

## What Phase 1 covers

| Item | Change | Where |
| --- | --- | --- |
| F4 | The open Playground checks a refused file's valid rows on request, says how many rows were read, checked and left out, and offers the left-out rows as a download | `components/local/OwnFile.tsx` |
| F8 | A currency refusal names the row, the value found and the column; an empty cell and an unsupported code (JPY, US$) have their own messages; the mapping screens say which column the currency is read from | `lib/studio/studio.ts`, `components/local/OwnFile.tsx`, `components/local/ImportStudio.tsx` |
| F9 | `xlsx` 0.20.3 installs from `vendor/npm/xlsx-0.20.3.tgz` | `package.json`, `pnpm-lock.yaml`, `vendor/npm/` |
| F11 | The owner's rehearsal sheet for the four checks that need real devices or a person | `docs/PILOT_REHEARSALS.md` |
| F12 | Spanish, French and Canadian French are labelled as drafts in the language picker, with a note while one is in use | `lib/i18n/core.ts`, `components/Preferences.tsx` |
| F19 | The relay set-up card exposes its decision on a hidden marker; the vault gate waits on it instead of a fixed sleep | `components/local/RelayPanel.tsx`, `scripts/test-vault-browser.mjs` |

## Decisions and limits

- **F4 in Import Studio.** The signed-in app already loaded the valid rows after the acknowledgement tick and kept the rest in Fix Later with counts; the all-or-nothing refusal in the stress test was the open Playground's own-file check, which has no Fix Later. That is what changed.
- **F8 keeps the whole-file refusal.** PR 120 made a mixed-currency file stop rather than convert any row at the wrong rate; that stays. A currency refusal does not offer "check the valid rows", because a currency mix usually means the whole file needs splitting. Mapping a currency column by hand is not added: the converter already finds currency columns by heading in many spellings, and an unrecognised currency-like heading is refused with its column named (`own.currencyHeader`). Zero- and three-decimal currencies stay in Phase 3.
- **F9.** The tarball was downloaded from cdn.sheetjs.com and its sha512 matched the lockfile's recorded integrity exactly, so it is the same package CI installed before. Only the five lockfile lines that named the URL changed; a local `pnpm install` would also have rewritten unrelated `libc` fields, so the lockfile was edited by hand and checked with `pnpm install --frozen-lockfile`.
- **F11 is not done.** The four rehearsals need a real inbox, a second laptop, a 16 GB laptop and a screen reader user. The sheet says how to run each and what to record.
- **F12 on the marketing site.** rebatehq-site already shows a translation note on every page in an unreviewed language, so the site is unchanged.

## Local checks (this machine)

With the vendored library installed, the five spreadsheet tests that failed locally in Phase 0 (because an older npm copy had to be substituted) pass: `tests/pilot-joins.test.ts`, `tests/pricing-tools.test.ts` and `tests/studio.test.ts`, 36 of 36.

- `pnpm typecheck`: passed.
- `tests/stress-phase1.test.ts`: 5 passed.
- Playground static build and its gate in Chromium: 16 check groups passed, including `validRowsChecked` (9 of 10 rows checked, one left out, its row in the download) and `currencyNamed` (CAD, empty and JPY cases, and the currency column shown).
- Full `pnpm test`: 83 of 83 JavaScript and 569 of 569 TypeScript tests passed, the first fully green local run (no library substitution).
- `pnpm build`: passed.

## CI

- PR #129 on `683cdff`: all five checks passed in [CI #491](https://github.com/Adityapawar5105/rebatehq/actions/runs/49614513650), including `verify`. The Playground gate ran `validRowsChecked` and `currencyNamed` (16 check groups) in Chromium and in Firefox; the Cloudflare Pages preview installed the vendored spreadsheet library.
- Merged at the owner's instruction to merge each green phase (`7003046`). `main` then passed [CI #492](https://github.com/Adityapawar5105/rebatehq/actions/runs/49618857772) and [deploy smoke test #70](https://github.com/Adityapawar5105/rebatehq/actions/runs/49618857895).
