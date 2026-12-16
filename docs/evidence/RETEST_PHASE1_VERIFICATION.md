# QA retest, Phase 1: a unit test file can no longer stall a run (16 Dec 2026)

Built by Claude Code on the owner's instruction, after the QA retest of 16 Dec 2026 (items F18 and N9). Test and CI
changes only: no app code, vault schema, migration or blueprint change.

## What QA saw

On Node 22.23.5, `tests/quotes.test.ts` stopped at its 7th test, "decision 16: no Sales Rep payload contains cost or
margin", and that test's own 120-second limit never fired; QA cancelled the file at 200 seconds. Their count of 574
TypeScript tests is the suite's 580 less the 6 tests that follow decision 16 in that file, so the file really did stop
there.

## What was found here

- **Not reproduced.** On this machine's Node 22.23.5: the file alone 3 times (5 to 8 s each), in four time zones
  (Asia/Kolkata, America/Los_Angeles, Pacific/Kiritimati, Pacific/Pago_Pago), and the full TypeScript suite in parallel
  (580 of 580 in 170 s). It had also passed 5 times on Node 22 and 3 times on Node 24 during the stress test plan.
- **Why the limit never fired.** The unit tests run DuckDB-Wasm through its blocking Node build
  (`tests/helpers/duckdb-node.ts`), so every query is synchronous. A query that never returns holds the thread, and no
  timer on that thread can fire: a test's own `timeout` cannot stop it.
- **The runner's limit is not enough.** `--test-timeout` is measured by the runner, outside the test process. On Node
  22.23.5 it cancels and names a file that spins forever (5 s with a 5 s limit). On Node 24.22.1, the version CI pins,
  it does not: with or without process isolation, and through `tsx`, the same file ran until it was killed from outside
  (25, 60 and 100 s runs).

## The change

- **Watchdog** (`tests/helpers/watchdog.mjs`), loaded into every test process with `--import` by `pnpm test` and
  `pnpm test:unit`. Its timer ran on a worker thread, which keeps going while the main thread is blocked (moved to a
  small child process after CI #506; see the last section). A file still
  running after `TEST_FILE_LIMIT_MS` (default 180 s; the slowest file, `tests/simulator.test.ts`, takes about 35 s
  alone) is named on stderr and its process is killed, so the run fails with the file's name and the other files still
  run. Only test processes (`NODE_TEST_CONTEXT` set) are watched, never the runner.
- **Trace.** `TEST_TRACE=1` makes `tests/quotes.test.ts` print each command and each query before it runs; the last
  line before a stopped file names the step that blocked. Off by default (1,109 lines when on).
- **Node 22 in CI.** A new job, "unit tests on Node 22" (`unit-node22`, Node 22.23.5, QA's version), runs `pnpm test`;
  `verify` needs it. pnpm only warns that `package.json` asks for Node 24.
- **Comments corrected.** The two quote tests' comments no longer say the per-test limit turns a hang into a named
  failure.
- **Guard.** `tests/test-runner-limit.test.js`: every unit test command loads the watchdog; on the Node version running
  it, the watchdog stops a file that never yields (`tests/fixtures/blocking-test.fixture.mjs`) within 30 s, names it,
  and the other file's tests still pass; and it never stops the runner or a file that finishes. `tests/vault.test.ts`
  now expects the Node 22 job in `verify`.

## Local checks

- Watchdog on Node 22.23.5 and 24.22.1, through `node --test` and `tsx --test`: the spinning file stopped in 3 to 4 s
  with a 3 s limit and named; the other file's 2 tests passed.
- `tests/test-runner-limit.test.js`: 3 passed on Node 22.23.5 and on 24.22.1. With the watchdog removed from its run,
  the guard fails ("the watchdog did not fire").
- Full `pnpm test` on Node 24.22.1: 88 of 88 JavaScript and 580 of 580 TypeScript tests passed; the watchdog never fired.
- Full `pnpm test` on Node 22.23.5: 88 of 88 JavaScript tests passed and 579 of 580 TypeScript tests; the one failure
  was `tests/vault.test.ts` expecting the old `verify` job list, then corrected and passed alone (8 of 8).
- `pnpm typecheck`: passed.

## Not verified

- **The cause of the QA hang is still unknown.** The change makes any such hang fail quickly with the file's name;
  it does not explain it. On the QA machine, `TEST_TRACE=1 pnpm test` names the last command and query before the stop.

## CI

- [CI #503](https://github.com/Adityapawar5105/rebatehq/actions/runs/49830010873) on `21019c8` (PR #135): all six checks passed,
  including the new "unit tests on Node 22" job and `verify`. Node 22.23.5 and 24.22.1 each ran 88 of 88 JavaScript and
  580 of 580 TypeScript tests; the watchdog printed nothing in either.
- Merged as PR #135 (`74b506a`); `main` then passed [CI #504](https://github.com/Adityapawar5105/rebatehq/actions/runs/49834483198) and [deploy smoke test #76](https://github.com/Adityapawar5105/rebatehq/actions/runs/49834483303).

## CI #506: the watchdog's worker thread and Node 24's native crash (16 Dec 2026)

- **What failed.** [CI #506](https://github.com/Adityapawar5105/rebatehq/actions/runs/49848252879) on `main` at `22d3eb0`
  (the merge of PR #136): "unit tests, audit and build" on Node 24.22.1. No assertion failed. A test process crashed
  inside Node, `Check failed: jit_page_->allocations_.erase(addr) == 1` in
  `v8::internal::ThreadIsolation::UnregisterWasmAllocation`, while freeing WebAssembly code: in
  `tests/relay-sharing.test.ts` (585 others passed), then on the one automatic rerun in `tests/control-plane.test.ts`.
  Both files run PGlite. The Node 22 job, the browser gates and the Playground gate passed.
- **Why it is put on the watchdog.** The crash is a known one on Node 24 (the rerun for it dates from PR #16). The
  native-crash warning of the unit job, counted over the 40 runs #469 to #508: once in the 34 runs before the watchdog
  (#489, recovered by the rerun), then three times in the five attempts after it (both attempts of #506, and #508, which
  recovered). The watchdog put a second V8 isolate, its worker thread, in every test process, and the failing check is
  V8's process-wide record of compiled code pages. This is a strong correlation, not a proof: the crash did not
  reproduce on this machine (24 runs of the two files on Node 24.22.1, with and without the watchdog, all passed).
- **The change.** The watchdog's timer now runs in a small child process (`node -e`, a clean environment, its argv
  marked `rebatehq-test-watchdog`) instead of a worker thread, so the test process has one isolate again. The child
  ends when its stdin pipe closes, which happens when the test process exits for any reason, and it still kills a file
  past `TEST_FILE_LIMIT_MS` and names it.
- **Guard.** `tests/test-runner-limit.test.js` adds a fourth test: the watchdog imports no worker thread, and its watcher
  does not outlive the test file it watched.
- **Local checks.** The guard: 4 of 4 on Node 22.23.5 and on 24.22.1. Full `pnpm test`: 89 of 89 JavaScript and 591 of
  591 TypeScript tests on Node 24.22.1 and on Node 22.23.5, with no watcher process left afterwards.
- **Not verified.** That the crash rate on CI's runners falls back: that needs the next CI runs on Node 24.

