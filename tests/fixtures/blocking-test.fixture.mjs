// QA retest N9 (16 Dec 2026): a test that never yields the thread, like a blocking DuckDB query that never returns.
// Run only by tests/test-runner-limit.test.js; the name keeps it out of the tests/*.test.js glob.
import test from "node:test";
test("blocks the thread", { timeout: 1000 }, () => { for (;;) {} });
