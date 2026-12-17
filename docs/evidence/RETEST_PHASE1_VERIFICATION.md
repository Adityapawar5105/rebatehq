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
  `pnpm test:unit`. Its timer runs on a worker thread, which keeps going while the main thread is blocked. A file still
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

- **Found on 17 Dec 2026 (stress test S3):** the test helper let DuckDB download its ICU extension for `current_date`, a request that never returns without network access. See STRESS_DEC17_PHASE0A_VERIFICATION.md. Written on 16 Dec: **The cause of the QA hang is still unknown.** The change makes any such hang fail quickly with the file's name;
  it does not explain it. On the QA machine, `TEST_TRACE=1 pnpm test` names the last command and query before the stop.

## CI

- [CI #503](https://github.com/Adityapawar5105/rebatehq/actions/runs/49830010873) on `21019c8` (PR #135): all six checks passed,
  including the new "unit tests on Node 22" job and `verify`. Node 22.23.5 and 24.22.1 each ran 88 of 88 JavaScript and
  580 of 580 TypeScript tests; the watchdog printed nothing in either.
- Merged as PR #135 (`74b506a`); `main` then passed [CI #504](https://github.com/Adityapawar5105/rebatehq/actions/runs/49834483198) and [deploy smoke test #76](https://github.com/Adityapawar5105/rebatehq/actions/runs/49834483303).

## CI #506: Node 24's native exit crash in the run and in its rerun (16 Dec 2026)

- **What failed.** [CI #506](https://github.com/Adityapawar5105/rebatehq/actions/runs/49848252879) on `main` at `22d3eb0`
  (the merge of PR #136): "unit tests, audit and build" on Node 24.22.1. No test failed. A test process aborted inside
  Node, `Check failed: jit_page_->allocations_.erase(addr) == 1` in `ThreadIsolation::UnregisterWasmAllocation`, while
  freeing WebAssembly code after its tests had passed: in `tests/relay-sharing.test.ts` (586 of 587 passed), then on
  the step's one full rerun in `tests/control-plane.test.ts`. Both run PGlite. Every other job passed.
- **The crash is not new.** The step has rerun the suite once on this signature since CI #194 (22 Nov 2026; pinning
  Node did not stop it). Over runs #469 to #508 its warning appeared in #489, #506 (twice) and #508; the rerun
  recovered all but #506.
- **A first guess was wrong.** The crashes since #503 came after the Phase 1 watchdog put a worker thread (a second V8
  isolate) in every test process, so the watchdog's timer was moved to a child process (PR #138, first commit). The
  same crash then hit that PR's own run, in `tests/sharing-delta.test.ts`, with no worker thread. That change was undone;
  the watchdog is as Phase 1 built it.
- **Not reproduced here.** 24 runs of the two files on Node 24.22.1 and two full suites passed on this machine. Its CPU
  (an Intel Xeon) has no memory protection keys (`pku`), which V8 uses for the bookkeeping that fails. The first CI run
  with the CPU line, PR #138 on `54b1ba8`, ran on an AMD EPYC 7763 and an EPYC 9V45, also without `pku`, and did not
  crash; so `pku` alone does not explain the crash. Which machines crash is still not known.
- **The change.** `scripts/ci-unit-tests.mjs` is now both unit steps (Node 24 and Node 22). It runs `pnpm test` and
  prints the CPU model and whether it has `pku`. When the only failures are whole files that crashed with the native
  signature and no test failed (`classify`), it reruns only those files, at most twice; a crashed file still has to
  pass every test in it, and a crashed JavaScript file also runs the TypeScript suite, which `pnpm test` had not
  reached. Any test failure fails the step at once, and each crash is a warning.
- **Tests.** `tests/ci-unit-tests.test.js`, from real CI output: a crash is rerun, a failed test never is (even with a
  crash in the same run), and a failed file without the signature is not.
- **Local checks.** The script with a temporary test file that passes and then aborts with the signature on its first
  run only: on Node 22.23.5 (TAP) and on 24.22.1 (spec) it named that file, reran only it, and passed. Full suite:
  92 of 92 JavaScript and 591 of 591 TypeScript tests, beside the temporary file.
- **Not verified.** The cause inside V8, and whether it depends on the CI machine's CPU: the `pku` line in the next
  crashes will show it. The rerun keeps CI green through the crash; it does not remove it.
