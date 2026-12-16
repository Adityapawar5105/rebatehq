// QA retest N9 (16 Dec 2026): a test file that blocks the thread (DuckDB's blocking build in a query that never returns)
// stops the whole unit test run. No timer on that thread can fire, so neither a test's own `timeout` nor, on Node 24,
// the runner's --test-timeout ends it. This module is loaded into every test process (`--import` in package.json); its
// timer runs on a worker thread, which keeps going while the main thread is blocked. A file still running after
// TEST_FILE_LIMIT_MS (default 180 s; the slowest file takes about 35 s) is named on stderr and its process is killed,
// so the run fails with the file's name instead of hanging. Only test processes are watched, never the runner itself.
import { Worker } from "node:worker_threads";

const limit = Number(process.env.TEST_FILE_LIMIT_MS ?? 180_000);
if (process.env.NODE_TEST_CONTEXT && Number.isFinite(limit) && limit > 0) {
  const file = process.argv.at(-1) ?? "a test file";
  const worker = new Worker(`
    const { workerData } = require("node:worker_threads");
    setTimeout(() => {
      require("node:fs").writeSync(2, "[watchdog] " + workerData.file + " was still running after " + workerData.limit / 1000 + " s and was stopped. A test that blocks the thread cannot be stopped by its own timeout; rerun with TEST_TRACE=1 where a test supports it to see the last step.\\n");
      process.kill(workerData.pid, "SIGKILL");
    }, workerData.limit);
  `, { eval: true, workerData: { file, limit, pid: process.pid } });
  worker.unref();
}
