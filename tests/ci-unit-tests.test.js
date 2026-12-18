// CI #506 (16 Dec 2026): Node 24's native WebAssembly exit crash hit the unit test run and its one full rerun. The CI
// step (scripts/ci-unit-tests.mjs) now reruns only the files that crashed. These cases, taken from real CI output, prove
// it reruns a crash and never a test that failed.
import test from "node:test";
import assert from "node:assert/strict";
import { classify } from "../scripts/ci-unit-tests.mjs";

const CRASH = `✔ S4b repeated keys: rows that share a pack key keep separate identities (14.191755ms)


#
# Fatal error in , line 0
# Check failed: jit_page_->allocations_.erase(addr) == 1.
#
 3: 0xd959e4 v8::internal::ThreadIsolation::JitPageReference::UnregisterAllocation(unsigned long) [/opt/node]
✖ tests/sharing-delta.test.ts (25975.038462ms)
✔ S3 read-only seats: every write command is classified once (3.385709ms)
ℹ tests 589
ℹ pass 588
ℹ fail 1

✖ failing tests:

test at tests/sharing-delta.test.ts:1:1
✖ tests/sharing-delta.test.ts (25975.038462ms)
  'test failed'
 ELIFECYCLE  Test failed. See above for more details.`;

test("CI #506: a file that crashed natively after its tests passed is rerun on its own", () => {
  assert.deepEqual(classify(CRASH), { crashOnly: true, files: ["tests/sharing-delta.test.ts"], other: [] });
});

test("CI #506: two crashed files, one JavaScript and one TypeScript, in the spec and TAP reporters", () => {
  const out = CRASH + "\n✖ tests/control-plane.test.js (23761.6ms)\nnot ok 7 - tests/relay-sharing.test.ts\n";
  assert.deepEqual(classify(out).files, ["tests/control-plane.test.js", "tests/relay-sharing.test.ts", "tests/sharing-delta.test.ts"]);
  assert.equal(classify(out).crashOnly, true);
  assert.equal(classify("# Fatal error\ncorrupted size vs. prev_size\nnot ok 3 - tests/pglite.test.ts # 'test failed'\n").crashOnly, true);
});

test("CI #506: a failed test is never rerun, even when a crash happened in the same run", () => {
  const failed = CRASH + "\n✖ decision 16: no Sales Rep payload contains cost or margin (12.1ms)\n  AssertionError [ERR_ASSERTION]: cost found\n";
  assert.equal(classify(failed).crashOnly, false);
  const tap = "Check failed: jit_page_->allocations_.erase(addr) == 1.\n    not ok 2 - totals add up\nnot ok 5 - tests/margin.test.ts\n";
  assert.deepEqual(classify(tap), { crashOnly: false, files: ["tests/margin.test.ts"], other: ["totals add up"] });
});

test("CI #506: a failed file without the crash signature is not rerun", () => {
  assert.equal(classify("✖ tests/quotes.test.ts (1200ms)\n  'test failed'\n").crashOnly, false);
  assert.equal(classify("ERR_PNPM_RECURSIVE_RUN_FIRST_FAIL check:migrations-lock\n").crashOnly, false);
});

test("CI #530: a file exit after passing assertions still fails without a known native signature", () => {
  const output = [
    "ok 1 - migration executes",
    "ok 2 - migration backfills",
    "ok 3 - tenant-table minimum",
    "not ok 4 - tests/chunk2a-schema.test.js",
    "  signal: 'SIGSEGV'",
    "  error: 'test failed'",
  ].join("\n");
  assert.deepEqual(classify(output), { crashOnly: false, files: ["tests/chunk2a-schema.test.js"], other: [] });
});
