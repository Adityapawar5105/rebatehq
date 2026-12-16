// QA retest N9 (16 Dec 2026): the decision 16 test stopped a QA run on Node 22 and its own 120-second limit never
// fired. DuckDB runs in the unit tests through its blocking build, and no timer on a blocked thread can fire: not a
// test's own `timeout` and, on Node 24, not the runner's --test-timeout either (measured on 24.22.1). Every unit test
// command loads tests/helpers/watchdog.mjs, whose timer runs on a worker thread and stops a file that runs too long.
// This proves, on the Node version running it, that the watchdog stops a file that never yields and names it.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { spawnSync } from "node:child_process";

const WATCHDOG = "--import ./tests/helpers/watchdog.mjs";

test("N9: every unit test command loads the watchdog", () => {
  const scripts = JSON.parse(readFileSync("package.json", "utf8")).scripts;
  const runners = [...scripts.test.matchAll(/(?:node|tsx) --test[^&]*/g)].map(m => m[0]);
  assert.equal(runners.length, 2, scripts.test);
  for (const run of [...runners, scripts["test:unit"]]) assert.ok(run.includes(WATCHDOG), run);
});

test("N9: the watchdog stops a test file that never yields the thread, names it, and the other files still run", () => {
  const env = { ...process.env, TEST_FILE_LIMIT_MS: "3000" };
  delete env.NODE_TEST_CONTEXT; // a separate test run, not a child of this one
  const started = Date.now();
  const run = spawnSync(process.execPath, ["--test", ...WATCHDOG.split(" "), "tests/fixtures/blocking-test.fixture.mjs", "tests/pr-template.test.js"],
    { env, encoding: "utf8", timeout: 60_000, killSignal: "SIGKILL" });
  const out = run.stdout + run.stderr;
  assert.notEqual(run.status, null, "the run itself had to be killed: the watchdog did not fire");
  assert.notEqual(run.status, 0, "a stopped file must fail the run");
  assert.ok(Date.now() - started < 30_000, "the watchdog fired late");
  assert.match(out, /\[watchdog\] \S*blocking-test\.fixture\.mjs was still running after 3 s/);
  assert.match(out, /pass 2/, "the other file's tests must still run and pass");
});

test("N9: the watchdog never stops the runner itself or a file that finishes in time", () => {
  const env = { ...process.env, TEST_FILE_LIMIT_MS: "3000" };
  delete env.NODE_TEST_CONTEXT;
  const run = spawnSync(process.execPath, ["--test", ...WATCHDOG.split(" "), "tests/pr-template.test.js"], { env, encoding: "utf8", timeout: 60_000, killSignal: "SIGKILL" });
  assert.equal(run.status, 0, run.stdout + run.stderr);
  assert.doesNotMatch(run.stdout + run.stderr, /\[watchdog\]/);
});
