# Show the math on large workspaces (30 Nov 2026)

The synthetic end-to-end QA report of 29 November 2026 (release `a832502`) scored Scale and resilience 5.5 / 10.
At one million and two million invoice lines the summary, drill-downs and customer profitability worked, but
branch-level **Show the math** failed at DuckDB's 512 MB limit:
`Out of Memory Error: could not allocate block of size 256.0 KiB (488.0 MiB/488.2 MiB used)`.

## Cause

`math()` in `lib/margin/views.ts` built its source-row page from a query with five per-row subqueries: four
lookups of the import batch (currency, workspace currency, exchange rate, header exchange) and one lookup of the
imported rebate in `sales_lines`. DuckDB decorrelates these by holding every matching line, at full width, before
it sorts and keeps 25. The grid's count and totals then read the same query again.

## Change

- The page is chosen from the grid's own columns only (file, row, invoice, date, product, customer, money
  columns, contribution), with no per-row subqueries. Sorting, filtering, counting and totals stream over the lines.
- `pageDetails` then reads, for the 25 rows on the page only: one currency row per source file (earliest import
  first, where the old `LIMIT 1` had no order), line kind, quantity, the rebate after programmes, the rebate as
  imported, and the line margin. Without rebate programmes the imported rebate is the line's own, so the second
  read of `sales_lines` is skipped.
- The 512 MB limit is unchanged. No schema, migration or worker protocol change.

Other evidence grids were checked for the same pattern: leak evidence (`leakRows`) and rebate programme evidence
use plain joins limited to one finding or programme, and the drill-down labels are looked up per group, not per line.

## Evidence (local, Windows laptop with about 8 GB of RAM)

| Check | Before | After |
|---|---|---|
| Node reproduction, 1M lines in memory (396 MB of data, about 90 MB headroom), branch West, `margin` | Out of memory on the page query, same message as the QA report | Passes; page, count and totals about 70 ms each, no memory growth |
| `tests/margin-math-memory.test.ts`, 200k lines under 128 MB | Fails (the old query needs more than 160 MB) | Passes (the new one fits in 96 MB) |
| Browser margin benchmark, Chrome, 2M lines (`--margin-bench`) | Out of memory (QA report) | Passes; Show the math median 866 ms; rows agree with the West branch waterfall margin |
| Browser margin benchmark, Chrome, 1M lines (`MARGIN_BENCH_ROWS=1000000`) | Out of memory (QA report) | Passes; Show the math median 460 ms |

The benchmark now also asserts that branch Show the math returns 25 rows whose sum and engine check agree with the
branch waterfall margin, and it accepts 1M lines as well as 200k and 2M.
`tests/rebate-local.test.ts` now checks that a page row shows the rebate after programmes and the imported rebate.

Full unit suites: 80/80 JS, 436 of 437 TS; the one failure, `chunk6r-retirement`, passed 2/2 on its own (it ran
alongside a production build). `tsc --noEmit` passes.

## Not covered here

- At 2M lines the category drill-down inside a branch took a median 532 ms, above the 300 ms target the benchmark
  reports. That view was not changed here.
- These are local timings, not CI figures. The browser benchmark is not part of CI.
