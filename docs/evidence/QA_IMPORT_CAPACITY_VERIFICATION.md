# Import at the plan limits (QA report of 10 December 2026, RHQ-02 and RHQ-05)

The independent QA report of 10 December 2026 (build `ce8ac055`, which was `main` at the time) found that a
single sales file at the advertised capacity of a plan was accepted in review and then failed:

- **RHQ-02:** Professional, 1,000,000 lines. Review passed, **Confirm and import locally** failed with "The local
  operation failed", and the vault stayed at 0 lines. 999,999 lines failed the same way.
- **RHQ-05:** Scale, 2,000,000 lines. Review itself failed with the same message and the vault stayed at 0.
  1,999,999 lines failed the same way.

QA's diagnostic build traced both to DuckDB's 512 MB budget: `Out of Memory Error ... (488.2 MiB/488.2 MiB used)`,
in `INSERT INTO products ... SELECT DISTINCT product_id` for the first and in `CREATE TEMP TABLE ty_sales_history`
for the second.

## Reproduced before the change

Unpatched `main` at `ce8ac05`, `next build --webpack`, a local lab server, QA's own fixtures (1,000,000 lines =
72,713,501 bytes; 2,000,000 lines = 147,093,501 bytes), headless Chrome, a new vault each time:

| Tier | Lines | Result on unpatched `main` |
|---|---:|---|
| Professional | 1,000,000 | Review passed ("1,000,000 rows ready to load"); commit failed; vault 0 lines |
| Scale | 2,000,000 | Review failed with "The local operation failed"; vault 0 lines |

## Cause

For a sales file that carries all its own fields, the importer copied every raw value into a stage table, typed it
into a second table, and then selected and sorted every typed row in one statement (product and customer checks,
then one `INSERT INTO sales_lines ... ORDER BY customer_id, sale_date, line_id`). At about a million lines the
stage, the typed table and the sort together passed 512 MB.

## Change

The first three items are QA's local patch (106 lines in `lib/studio/load.ts` and `lib/studio/studio.ts`, and one
test), reviewed hunk by hunk here and taken as written. The rest is new.

- A sales file with no field taken from an order-header file is typed straight from its converted CSV
  (`openStageFile`, `validate(..., sources)`); the stage table is not built. The raw cells are copied only for
  rejected rows (`retainRejectedSales`), because Fix Later and the rejected-rows record need them. Files that take
  fields from a header file keep the staged path, since the header join updates the staged rows.
- Product and customer IDs are deduplicated per file before the check against the vault.
- Valid lines are inserted in slices of 50,000 source rows inside the same transaction (`salesInsertRanges`).
  Rejected-row rows are written only for roles that have rejected rows.
- `tests/import-memory.test.ts` (new): 300,000 sales lines under a 176 MB DuckDB limit, the same ratio as 1,000,000
  under 512 MB. The new path commits them, with only the rejected rows kept raw and the file's own source row
  numbers. The old staged path fails at the same limit, so the test is a real guard. The limit sits between the two
  (the new path needs about 160 MB, the old one more than 192 MB).
- `scripts/test-capacity-boundary.mjs` (new): the QA boundary check through the real Import Studio, adapted from
  QA's script with no secrets. One new profile per case, a new vault at the tier, review, import, then the browser is
  closed and reopened with the same profile and the vault unlocked; a file within the cap must commit and the counts
  must match after the reopen, a file over it must be refused and leave the vault empty. Local or manual: the
  2,000,000-line files are 147 MB.
- A commit that runs out of memory now says so (`vault.worker.outOfMemory`, in English, Spanish and French) and
  names what to do (a date range in Preview and fix, or one file at a time), instead of the generic "The local
  operation failed". Only the fact is passed on, never the engine's text, which can quote cell values.

The 512 MB limit, the plan caps, source tracking and client-side encryption are unchanged. No schema, migration or
Supabase change.

## Results after the change

Same fixtures and method, `main` plus this change, `scripts/test-capacity-boundary.mjs`:

| Tier | Lines | Expected | Result | After reopening |
|---|---:|---|---|---|
| Professional | 999,999 | commit | PASS | 999,999 |
| Professional | 1,000,000 | commit | PASS | 1,000,000 |
| Professional | 1,000,001 | refuse in review | PASS | 0 |
| Scale | 1,999,999 | commit | PASS | 1,999,999 |
| Scale | 2,000,000 | commit | PASS | 2,000,000 |
| Scale | 2,000,001 | refuse in review | PASS | 0 |

## Checks run locally

- `tsc --noEmit` clean; migration freeze, schema and service-role checks pass.
- 80 JavaScript and 490 TypeScript tests pass (487 before; one from QA's patch and two in `tests/import-memory.test.ts`).

## Not verified

- CI: all five checks passed in [CI run 48499626525](https://github.com/Adityapawar5105/rebatehq/actions/runs/48499626525) (10 December 2026) and the change merged as PR #89. That run included the
  Chromium and Firefox vault gates, which were not run locally.
- Only Chrome was used. Starter, and the SKU (item master) boundaries, were not re-run here: that code path is
  unchanged. QA's own matrix reports 24 of 24 on its copy of the patch.
- One file shape: unique line IDs, 100 products, 200 customers, five lines to an invoice. Not run: an
  order-header file joined to lines at the cap (that path still stages every row), a file with many rejected rows at
  the cap, several files that together reach the cap, wide text columns, real customer files.
- The new out-of-memory message was checked by type check and the catalog tests only; it was not provoked in a
  browser.
- No timings were compared with the 30 November figures (`QA_SCALE_SPEED_VERIFICATION.md`), and reports were not
  re-timed after the sliced insert. Lines inside a slice are still sorted by customer, date and line, but the
  vault's physical order is no longer one global sort.
- Whether this is a regression or an old limit is not established; no CI gate imports a file at the cap through the
  screen.
