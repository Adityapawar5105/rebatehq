#!/usr/bin/env node
// CI's unit test step (both Node versions). It runs `pnpm test` as before. Since CI #194 (22 Nov 2026), V8 on Node 24
// sometimes aborts while a test process that used WebAssembly (PGlite, DuckDB) exits, after every test in it has passed:
// "Check failed: jit_page_->allocations_.erase(addr) == 1" in ThreadIsolation::UnregisterWasmAllocation. CI #240 saw the
// same family as a glibc heap abort ("corrupted size vs. prev_size"). Pinning Node did not stop it. Its cause is not
// known: it did not reproduce on a development machine (an Intel Xeon), and the first CI run with the CPU line below
// (PR #138) ran on AMD EPYC machines; neither CPU had memory protection keys (pku), so pku alone does not explain it.
//
// Until 16 Dec 2026 the step reran the whole suite once; CI #506 crashed in both runs (another file the second time) and
// failed. Now, when the only failures are whole files that crashed with that signature and no test failed, only those
// files run again, at most twice. A crashed file still has to pass every test in it. If a JavaScript file crashed, the
// TypeScript suite (which `pnpm test` runs after it) never started, so it runs too. Any test failure fails the step at
// once, and every crash stays visible as a warning. The CPU model and whether it has pku are printed, so the machines
// that crash can be compared with those that do not.
import { spawn } from "node:child_process";
import { readFileSync, readdirSync } from "node:fs";
import { pathToFileURL } from "node:url";

const SIGNATURE = /jit_page_->allocations_\.erase|corrupted size vs\. prev_size/;
const FILE = /^tests\/[^\s/]+\.test\.(?:js|ts)$/;
const WATCHDOG = ["--import", "./tests/helpers/watchdog.mjs"];
// CI #530 reported only a file failure after all three PGlite tests passed. Keep the
// JS suite on baseline Wasm compilation to avoid background optimization at teardown.
// TAP exposes exit codes and signals. An unexplained exit must still fail CI.
const JS_FLAGS = ["--liftoff-only", "--test-reporter=tap"];
const RETRIES = 2;

/**
 * Reads a test run's output. `crashOnly` is true when the run shows the native crash signature, no assertion failed, and
 * every failing entry is a whole test file (spec reporter "✖ tests/…" or TAP "not ok N - tests/…"); `files` lists them.
 */
export function classify(output) {
  const files = new Set(), other = [];
  for (const line of output.split(/\r?\n/)) {
    const m = /^\s*(?:✖|not ok \d+ -)\s+(.*?)(?:\s+\([\d.]+m?s\))?\s*(?:#.*)?$/.exec(line);
    if (!m || /^failing tests:?$/.test(m[1])) continue;
    if (FILE.test(m[1])) files.add(m[1]); else other.push(m[1]);
  }
  const crashOnly = SIGNATURE.test(output) && !/AssertionError/.test(output) && other.length === 0 && files.size > 0;
  return { crashOnly, files: [...files].sort(), other };
}

function run(command, args) {
  return new Promise(resolve => {
    let output = "";
    const child = spawn(command, args, { stdio: ["ignore", "pipe", "pipe"] });
    for (const stream of [child.stdout, child.stderr]) stream.on("data", chunk => {
      output += chunk; (stream === child.stdout ? process.stdout : process.stderr).write(chunk);
    });
    child.on("close", code => resolve({ code: code ?? 1, output }));
  });
}

const runFiles = files => {
  const js = files.filter(f => f.endsWith(".js")), ts = files.filter(f => f.endsWith(".ts"));
  return [
    ...(js.length ? [["node", ["--test", ...JS_FLAGS, ...WATCHDOG, ...js]]] : []),
    ...(ts.length ? [["node", ["--test", "--liftoff-only", "--import", "tsx", ...WATCHDOG, ...ts]]] : []),
  ];
};

function cpu() {
  try {
    const info = readFileSync("/proc/cpuinfo", "utf8");
    const model = /^model name\s*:\s*(.*)$/m.exec(info)?.[1] ?? "unknown";
    console.log(`CPU: ${model}; memory protection keys (pku): ${/\bpku\b/.test(info) ? "yes" : "no"}`);
  } catch { console.log("CPU: not readable on this system"); }
}

async function main() {
  cpu();
  let result = await run("pnpm", ["test"]);
  if (result.code === 0) return 0;
  let seen = classify(result.output);
  if (!seen.crashOnly) return result.code;
  // A JavaScript file failed, so `pnpm test` stopped before the TypeScript suite: run that suite in full as well.
  const tsSuite = seen.files.some(f => f.endsWith(".js"))
    ? readdirSync("tests").filter(f => f.endsWith(".test.ts")).sort().map(f => `tests/${f}`) : [];
  let pending = [...new Set([...seen.files, ...tsSuite])];
  for (let attempt = 1; attempt <= RETRIES; attempt++) {
    console.log(`::warning::A test process crashed natively (V8 or the C heap) with no assertion failure: ${seen.files.join(", ")}. Running ${attempt === 1 && tsSuite.length ? "those files and the TypeScript suite" : "those files"} again (attempt ${attempt} of ${RETRIES}).`);
    let failed = false, output = "";
    for (const [command, args] of runFiles(pending)) {
      const step = await run(command, args);
      output += step.output;
      if (step.code !== 0) failed = true;
    }
    if (!failed) return 0;
    seen = classify(output);
    if (!seen.crashOnly) return 1;
    pending = seen.files;
  }
  console.log(`::error::These test files crashed natively in every run: ${pending.join(", ")}.`);
  return 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) process.exit(await main());
