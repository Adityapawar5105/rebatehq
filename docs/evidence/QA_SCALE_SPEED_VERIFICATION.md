# Speed at the Scale tier after the 30 Nov 2026 QA retest

The synthetic QA retest of release `7a733c4` (30 November 2026) scored the release 8.3 / 10. Accuracy and workflows
passed. Its open findings were about speed at 1M and 2M invoice lines:

1. **1M-line CSV import (High):** 81.8 s in total, 70.1 s of it before the commit.
2. **First waterfall after unlock (High):** 6.3 s at 1M lines and 10.4 s at 2M; the 2M worker unlock alone took 4.0 s.
3. **Uncached leak scan (High):** 9.0 s at 1M and 17.5 s at 2M; three statements took about 8.35 s of the 2M scan.
4. **Category within branch drill-down (Medium):** 483 ms at 1M and 581 ms at 2M, against a 300 ms goal.

This change is in the vault worker and the engine only. It changes no Supabase migration and no vault schema. The one UI
edit is a single line in `components/local/VaultApp.tsx` (the page clears its progress bar when a job that reported
progress ends).

## How it was measured

- Same laptop as the QA retest: AMD Ryzen 5 5600H, about 8 GB of RAM (7,887,220,736 bytes), Windows 11.
- Same fixtures as the retest: the browser margin benchmark (`--margin-bench`, `MARGIN_BENCH_ROWS=1000000` or
  `2000000`; 100,000 SKUs, 2,000 customers, three branches, 24 months) in Edge, and the Import Studio benchmark (a
  63.8 MB synthetic CSV of 1,000,000 rows) in Chrome. The new flag `--studio-bench` runs the import benchmark alone.
- Production build (`next build --webpack`, `next start`), with nothing else running on the machine during a
  measurement. A first "before" run that overlapped other work was discarded.
- "Before" is commit `7a733c4` with only the timing instrumentation added (step timings in the import plan and the
  unlock, a statement trace of the warm-up copy, fresh and repeat leak scans). It was run once per size; the QA
  retest's own figures are the second reference. "After" was run twice.
- The benchmarks report medians of repeated queries and single timings for cold reads and full scans.

The figures are local measurements on synthetic data, not product commitments.

## 1. CSV import: validation parsed every amount six times as a 128-bit decimal

**Cause.** The import was timed by step for the first time (convert, stage, validate, report). Validation took 51.7 s of
the 63.7 s before the commit, almost all of it in one statement (`CREATE TEMP TABLE ty_sales_history`). Each amount was
parsed with `try_cast(x AS DECIMAL(20,6))`. That is a 128-bit decimal, which DuckDB-Wasm parses about 25 times slower
than a 64-bit one (630 ms against 26 ms for 200,000 values). The expression was repeated six or more times per amount
per row: in the check, in the value, in the error column and three times inside the rounding.

**Change.**
- `amountDecimalSql` (`lib/vault/currency.ts`) tries `DECIMAL(18,6)` first and falls back to `DECIMAL(20,6)` only for a
  value with 13 or more whole digits. Both widths parse and round alike, so every value is the same.
- `validate` (`lib/studio/load.ts`) parses each amount once per row in an inner query (`__m_<field>`), rounds it once
  (`__v_<field>`), and the checks and output columns read those columns. The formula is the same
  (`convertAmountParts`, shared with `convertAmountSql`).
- Progress and Cancel are unchanged.

**Proof.** `tests/studio-amounts.test.ts`:
- the new parse equals `DECIMAL(20,6)` on 39 edge cases (exponents, signs, spaces, rounding at the 13th digit,
  overflow) and 20,000 random amounts of every width;
- the conversion equals the earlier formula at five exchange rates;
- `validate` gives the same typed rows (pinned digests produced at `7a733c4`) and the same rejections, by first
  failing field, for sales lines, vendor costs and AR aging at two rates.

The convert step (JavaScript CSV reading and cleaning, about 10 s) is now the slowest before the commit, and the
pre-commit time is still above the 10 s engineering goal. It is the next candidate.

## 2. First report after unlock: the copy for the first change blocked it

**Cause.** After unlock the vault reads the decrypted snapshot, and a background copy makes it writable for the first
change. DuckDB-Wasm runs one statement at a time across both connections. The copy is one INSERT per table and one
COMMIT, each several seconds long at Scale (the COMMIT alone was 3.6 s at 1M lines). Any read that arrived behind
them waited: the QA retest's first waterfall, and in these runs even the status that `unlock` returns. Starting the
engine also cost 2 to 3 s whatever the vault's size (fetching, hash-checking and compiling the 30 MB engine), after
the decryption.

**Change.**
- **The copy is deferred.** It starts once the page has made no request for 1.5 s, 10 s after unlock at the latest, or
  at once when a change needs it (`WARM_QUIET_MS`, `WARM_LATEST_MS`, `VaultService.warmNow`). The first screen's
  reports run on an idle engine. `warmup()` still resolves when the copy has finished, so the worker's "writable",
  agents and relay hooks are unchanged.
- **The copy's INSERTs run as pending queries** (`conn.send`), which DuckDB-Wasm executes in short slices. Reads from
  the page run between the slices. The copy is still one transaction; its count of tables and rows is unchanged.
- **The engine starts while the snapshot is decrypted** (`bootMemory`, then `attachSnapshot`). A wrong passphrase
  still reads as one, and the engine started for it is closed.
- **Unlock shows its stages** in the existing progress bar: decrypting and starting the engine, loading the decrypted
  copy, checking the audit log (en, es, fr).

**Tried and dropped.** Copying large tables in row ranges (50,000 rows, then one row group of 122,880) made the copy
2.5 times slower in total and left the 3.6 s COMMIT in place. Committing each range on its own made each range 1.5 to
2 s, and a waterfall, which runs several queries, waited behind several of them (9.5 s). A COMMIT sent as a pending
query is still one step.

**Remaining.** A read that arrives during the copy's final COMMIT still waits for it (about 3.8 s at 1M lines). With
the deferred start this happens only when someone opens a report in that window, after the first screen has loaded.

## 3. Leak scan: seven full passes over every line

**Cause.** Each pass over `lf_excess` recomputes every line's discount rate, excess over the tier rate and flag (about
1.9 s at 2M lines). The discount rules took seven such passes: the tier rates, the customer pattern (two passes), the
category pattern, the customer hits, the category hits and the scattered lines. The three slowest statements in the
QA trace were three of these passes.

**Change** (`lib/margin/leaks.ts`).
- `lf_rates` (one pass, per customer and rate) gives both the tier rates and each customer's typical rate.
- `lf_cc` (one pass, per customer and category) gives the line and flag counts for the customer and category patterns,
  and which customers have scattered lines.
- One INSERT writes every discount hit, each flagged line to its customer pattern, else its category pattern, else the
  scattered lines. That is the order the rules applied before.
- Both new tables hold one row per group, never one per line, so the 512 MB guardrail is unaffected.
- Cost-to-serve (`SERVICE_LEAK_SQL`) groups orders on the invoice key's columns instead of a text key built for every
  line, and builds the key only for the orders that qualify.
- A scan the person starts shows its steps in the progress bar and can be cancelled ("Cancel check"). A cancelled
  scan leaves no result behind, so the next one runs in full.

**Proof.**
- `tests/leak-passes.test.ts` builds a fixture that fires every rule: a customer billed at a better tier's rate, a
  customer far off every tier, a category below the tier floor, a scattered line, a configured guardrail floor,
  unrecovered freight, a vendor cost rise, a line below cost, other losses and a small order lost to freight. Its
  findings, totals, every hit (digest) and every cost-to-serve allocation (digest) equal the finder's output at
  `7a733c4`. A second test cancels a scan part-way and checks the next scan.
- During development the old and new finders were also compared on six seeded datasets of 20,000 to 120,000 lines
  with 50 to 263 findings each. Findings, hits, keys and allocations were identical.
- The Chrome gate's `margin` suite still reproduces `tests/fixtures/playground-manifest.json` exactly.

## 4. Category within branch: the drill-down grouped its lines twice

**Cause.** A drill-down is a grid. `gridPage` ran the grouped query once for the page and again in `gridMeta` for the
"N of M" counts. On these fixtures the pre-aggregate has as many rows as there are lines, so each run is a full
grouped join over 1M or 2M rows.

**Change.** `gridPageGrouped` (`lib/grid/sql.ts`), used by `drill()` only, groups once (a materialised CTE). It returns
the page and both counts from one statement; an empty page still returns the counts. A filter panel's distinct list
or an open total still takes `gridPage`. It is not used for per-line grids such as Show the math, so the capped-memory
fix of 29 Nov is untouched (`tests/margin-math-memory.test.ts` still passes).

**Proof.** `tests/grid-grouped.test.ts` compares `gridPageGrouped` with `gridPage` for sorts, filters, blank filters,
offsets past the end and empty results, and finds the same rows, order and counts. Pagination, exact cents and
drill-down reconciliation are unchanged; the gate's `margin` suite checks that the category drill within a branch
adds up to the branch waterfall.

## Results

Times in milliseconds unless marked. "Before" is one clean run of `7a733c4` with the instrumentation; "QA" is the
retest report; "After" is two runs of this change (run 1 / run 2). Raw JSON files are kept outside the repository.

**1M-line CSV import (Chrome 158)**

| Step | QA | Before | After |
|---|---|---|---|
| Convert (read and clean the CSV in JavaScript) | not split | 10,101 | 9,369 / 10,145 |
| Stage (DuckDB reads the converted CSV) | not split | 1,609 | 1,618 / 1,580 |
| Validate | not split | 51,739 (one statement: 51,335) | 5,985 / 5,621 |
| Report | not split | 227 | 133 / 146 |
| **Before the commit (add, convert, stage, validate)** | **70,102** | **63,852** | **17,285 / 17,666** |
| Commit and encrypted save | 11,707 | 12,621 | 12,086 / 11,596 |
| **Total** | **81,809** | **76,473** | **29,371 / 29,262** |

**Margin benchmark (Edge 158), 1M and 2M lines**

| Measure | QA 1M | Before 1M | After 1M | QA 2M | Before 2M | After 2M |
|---|---|---|---|---|---|---|
| **First waterfall after unlock** | **6,317** | 67 (the copy lost the race) | **72 / 83** | **10,404** | 100 (the copy lost the race) | **84 / 94** |
| Slowest waterfall while the copy ran (waterfalls back to back) | not measured | 3,598 | 4,388 / 4,173 | not measured | 7,082 | 6,985 / 7,202 |
| Lock and unlock, until the unlocked status returns | 2,964 | 9,562 | 4,612 / 2,824 | 4,012 | 16,838 | 3,014 / 3,110 |
| Unlock steps: decrypt / engine (start, or wait for it) / attach | | 792 / 2,355 / in engine | 2,255 / 1,932 / 263; 1,279 / 1,094 / 304 | | 1,798 / 2,689 / in engine | 2,121 / 391 / 298; 2,137 / 375 / 376 |
| The copy for the first change: slowest INSERT / COMMIT | | | 6,006 / 3,664; 5,804 / 3,575 | | | 12,068 / 6,931; 11,845 / 7,131 |
| **Uncached leak scan, fresh** | **9,005** | **10,241** | **5,400 / 4,855** | **17,480** | **19,605** | **9,688 / 10,374** |
| Leak scan repeated on the same data | | 9,439 | 5,096 / 4,990 | | 17,818 | 9,266 / 9,313 |
| The Margin page's leak call, first (scan, ROI ledger write and encrypted save) | | 16,026 | 6,529 / 6,684 | | 22,888 | 12,470 / 12,408 |
| The Margin page's leak call, cached | | 27 | 9 / 15 | | 13 | 14 / 14 |
| **Category within branch (median of 7)** | **483** | **387** | **244 / 225** | **581** | **574** | **304 / 317** |
| Product drill-down | 247 | 257 | 209 / 217 | 238 | 239 | 239 / 249 |
| Customer drill-down | 22 | 21 | 19 / 19 | 27 | 25 | 20 / 21 |
| Branch drill-down | 24 | 16 | 15 / 13 | 27 | 25 | 15 / 17 |
| Warm waterfall | 52 | 46 | 43 / 46 | 49 | 57 | 49 / 61 |
| Branch Show the math | 688 | 417 | 484 / 437 | 1,098 | 1,133 | 921 / 885 |
| Reconciliation | 645 | 1,352 | 1,202 / 992 | 1,211 | 2,817 | 2,005 / 1,837 |
| Findings | 3 | 3 | 3 / 3 | 3 | 3 | 3 / 3 |

Slowest leak-scan statements at 2M lines: before, `lf_shift0` 3,961, `lf_service_alloc` 3,528, `lf_floor` 2,128 and
`lf_scatter` 1,893 (run 1); after, `lf_cc` 2,392, `lf_service_alloc` 2,324, the discount-hit INSERT 1,892 and
`lf_rates` 1,114 (run 2).

**Reading the table.**
- In these "before" runs the first waterfall happened to run before the copy's long statements reached the engine, so
  it was fast, while `unlock` itself waited (its status query queued behind the copy: 9.6 s and 16.8 s). In the QA
  retest the waterfall lost that race (6.3 s and 10.4 s). After the change the copy has not started when the first
  reports run, so neither waits, whatever the order.
- The slowest read during the copy is unchanged. It is the copy's final COMMIT (3.6 s at 1M, about 7 s at 2M), which
  DuckDB runs as one step. See "Remaining" in section 2.
- The page's first leak call also writes the ROI ledger and saves the encrypted vault. That save is the gap between
  the scan and the call (about 1.3 s at 1M, 2.8 s at 2M); it is not part of this change.
- Category within branch is now under the 300 ms goal at 1M and just above it at 2M (304 and 317 ms).
- The import before the commit is 17 s, still above the 10 s goal. Conversion in JavaScript (about 10 s) is now its
  slowest step.

## Checks run locally

- `node --test tests/*.test.js` and `tsx --test tests/*.test.ts`: 80 and 449 tests, all passing, including the new
  `tests/leak-passes.test.ts`, `tests/studio-amounts.test.ts` and `tests/grid-grouped.test.ts`, and the unchanged
  `tests/margin-math-memory.test.ts` (200k lines inside 128 MB), `tests/margin-v2.test.ts` and
  `tests/margin-engine.test.js` (golden cases). The migration-lock, schema and service-role checks pass.
- `tsc --noEmit` passes.
- Chrome browser gate (`scripts/test-vault-browser.mjs --browser=chrome`, production build): passed, 73 check groups,
  including `margin` (the leak finder reproduces `tests/fixtures/playground-manifest.json` exactly; the category drill
  within a branch adds up), `playground`, `warmup` (an import during the copy waits for it; a failed copy falls back),
  `integrity` (a failed first-change copy leaves the readable snapshot valid; the failure is now injected into the
  pending INSERT) and `studio`.
- No Supabase migration, no vault schema change (still v25 / 69 tables), no change to `migrations.lock`.

## CI

- [RebateHQ CI #331](https://github.com/Adityapawar5105/rebatehq/actions/runs/46472777801) on `fe651f9` (PR #70): unit
  tests, audit and build; database tests and the Chromium privacy and relay gates; the Firefox lab gate; `verify`. All
  passed.
- PR #70 merged. `main` at `3a8193d` passed [RebateHQ CI #332](https://github.com/Adityapawar5105/rebatehq/actions/runs/46475698346)
  and the [deploy smoke test #11](https://github.com/Adityapawar5105/rebatehq/actions/runs/46475697963).
