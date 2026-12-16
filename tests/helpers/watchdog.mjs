// QA retest N9 (16 Dec 2026): a test file that blocks the thread (DuckDB's blocking build in a query that never returns)
// stops the whole unit test run. No timer on that thread can fire, so neither a test's own `timeout` nor, on Node 24,
// the runner's --test-timeout ends it. This module is loaded into every test process (`--import` in package.json). A file
// still running after TEST_FILE_LIMIT_MS (default 180 s; the slowest file takes about 35 s) is named on stderr and its
// process is killed, so the run fails with the file's name instead of hanging. Only test processes are watched, never the
// runner itself.
//
// CI #506 (16 Dec 2026): the first version ran its timer on a worker thread, a second V8 isolate in every test process.
// After it landed, Node 24.22.1 hit its native "jit_page_->allocations_.erase(addr) == 1" crash (freeing WebAssembly
// code, which PGlite and DuckDB use) in three of five CI attempts, against once in the 34 runs before. The timer now runs
// in a small separate process instead, so the test process has one isolate again. That process is the test process's
// child: it ends when the test process ends, because the pipe on its stdin closes, and it never outlives the run.
import { spawn } from "node:child_process";

const limit = Number(process.env.TEST_FILE_LIMIT_MS ?? 180_000);
if (process.env.NODE_TEST_CONTEXT && Number.isFinite(limit) && limit > 0) {
  const file = process.argv.at(-1) ?? "a test file";
  const watcher = `
    const [pid, limit, file] = process.argv.slice(1);
    process.stdin.on("end", () => process.exit(0)).on("error", () => process.exit(0)).resume();
    setTimeout(() => {
      require("node:fs").writeSync(2, "[watchdog] " + file + " was still running after " + Number(limit) / 1000 + " s and was stopped. A test that blocks the thread cannot be stopped by its own timeout; rerun with TEST_TRACE=1 where a test supports it to see the last step.\\n");
      try { process.kill(Number(pid), "SIGKILL"); } catch {}
      process.exit(0);
    }, Number(limit));
  `;
  // A clean environment and no inherited flags: the watcher must not load tsx or this module again.
  const child = spawn(process.execPath, ["-e", watcher, String(process.pid), String(limit), file, "rebatehq-test-watchdog"],
    { stdio: ["pipe", "ignore", "inherit"], env: { PATH: process.env.PATH ?? "" } });
  child.on("error", () => undefined);
  child.unref();
  child.stdin.on("error", () => undefined);
  child.stdin.unref?.();
}
