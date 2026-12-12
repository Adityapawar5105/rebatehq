// Builds the open Playground (blueprint section 22, item 44) as static files in out-playground/, for try.rebatehq.app on
// Cloudflare Pages:
//   1. the vault worker and engine files, with the engine gzipped (the host refuses files over 25 MiB);
//   2. the page, a static export of only the .try.tsx route files (PLAYGROUND_BUILD=1 in next.config.ts);
//   3. the folder: app-only public files left out, the engine files added, and _headers with a security policy that lets
//      the page talk only to its own origin. Inline scripts are allowed by their SHA-256 hashes, not by 'unsafe-inline'.
// PLAYGROUND_EXTRA_ORIGINS adds local and CI origins where demo mode may start (e.g. http://try.localhost:3200).
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { cp, mkdir, readFile, readdir, rm, stat, writeFile } from "node:fs/promises";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "..");
const out = path.join(root, "out-playground"), exported = path.join(root, ".next-playground"), engine = path.join(root, ".playground-spike");
const MAX_FILE = 25 * 1024 * 1024;

function run(args, env) {
  for (let attempt = 1; attempt <= 3; attempt++) {
    const result = spawnSync(process.execPath, args, { cwd: root, env: { ...process.env, ...env }, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
    process.stdout.write(result.stdout ?? ""); process.stderr.write(result.stderr ?? "");
    if (result.status === 0) return;
    // A stale local Next.js may stop once to show an upgrade notice ("SecurityFatalError") and asks for a retry.
    if (attempt < 3 && /SecurityFatalError|Retry the same command/.test((result.stdout ?? "") + (result.stderr ?? ""))) { console.log("Retrying once after the Next.js notice."); continue; }
    throw new Error(`${args.join(" ")} failed with exit code ${result.status}`);
  }
}

// --assemble-only reuses an existing .next-playground export and .playground-spike (a local run that built them by hand).
const assembleOnly = process.argv.includes("--assemble-only");
if (!assembleOnly) {
await rm(engine, { recursive: true, force: true });
run(["scripts/build-spike.mjs"], { SPIKE_OUTPUT: engine, ENGINE_GZIP: "1" });
// The build folder is not wiped first: Next.js clears it itself and keeps its cache/ (which also holds the receipt that lets
// a retry continue past the stale-version notice).
// The page asks for /spike/vault-worker.js?build=<hash of this worker>, so a cache that still holds the previous worker
// under the fixed name cannot pair the new page with the old worker (seen on try.rebatehq.app, 12 Dec 2026).
const workerBuild = createHash("sha256").update(await readFile(path.join(engine, "vault-worker.js"))).digest("hex").slice(0, 16);
run(["node_modules/next/dist/bin/next", "build", ...(process.env.PLAYGROUND_WEBPACK === "1" ? ["--webpack"] : [])], { PLAYGROUND_BUILD: "1", NEXT_TELEMETRY_DISABLED: "1", NEXT_PUBLIC_PLAYGROUND_WORKER_BUILD: workerBuild });
}

await rm(out, { recursive: true, force: true });
// The app's offline worker, its engine folder and its security.txt (which names the app's address) stay out.
const SKIP = new Set(["sw.js", "spike", ".well-known", "cache", "server", "types", "diagnostics", "trace", "build"]);
await mkdir(out, { recursive: true });
for (const entry of await readdir(exported)) {
  if (SKIP.has(entry) || entry.endsWith(".json") && entry !== "manifest.json") continue;
  await cp(path.join(exported, entry), path.join(out, entry), { recursive: true });
}
await cp(engine, path.join(out, "spike"), { recursive: true });
if (!(await stat(path.join(out, "index.html")).catch(() => null))) throw new Error("The export has no index.html.");
if (!(await stat(path.join(out, "404.html")).catch(() => null))) throw new Error("The export has no 404.html (without it the static host serves index.html for every missing file).");

// Every file must fit the host's limit, and no app-only file may slip in.
const files = [];
async function walk(dir) { for (const e of await readdir(dir, { withFileTypes: true })) { const p = path.join(dir, e.name); if (e.isDirectory()) await walk(p); else files.push(p); } }
await walk(out);
for (const f of files) {
  const size = (await stat(f)).size, rel = path.relative(out, f).replaceAll("\\", "/");
  if (size > MAX_FILE) throw new Error(`${rel} is ${size} bytes, over the static host's 25 MiB file limit.`);
  if (/(^|\/)(sw\.js|security\.txt)$|\.map$/.test(rel)) throw new Error(`${rel} must not be in the Playground.`);
}

// Inline scripts in the exported pages, allowed by hash.
const hashes = new Set();
for (const f of files.filter(f => f.endsWith(".html"))) {
  const html = await readFile(f, "utf8");
  for (const m of html.matchAll(/<script(?![^>]*\ssrc=)[^>]*>([\s\S]*?)<\/script>/g)) if (m[1]) hashes.add(`'sha256-${createHash("sha256").update(m[1], "utf8").digest("base64")}'`);
}
export const PLAYGROUND_CSP = [
  "default-src 'self'",
  `script-src 'self' 'wasm-unsafe-eval' ${[...hashes].sort().join(" ")}`.trim(),
  "worker-src 'self' blob:",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self' data:",
  "connect-src 'self' blob:",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'none'",
  "frame-ancestors 'none'",
  "upgrade-insecure-requests",
].join("; ");
// Cache-Control: no-transform stops Cloudflare changing the pages in transit. The rebatehq.app zone has Web Analytics on
// for the website, and without it Cloudflare injects its beacon here too (seen on try.rebatehq.app, 11 Dec 2026; the CSP
// blocked it). No analytics run on the Playground (P6).
// /spike/ holds the vault worker under a fixed name (/spike/vault-worker.js). It was cached for an hour, so after a deploy
// the new page could run for up to an hour against the old worker and the old sample (seen on the preview, 11 Dec 2026).
// no-cache makes the browser ask each time; an unchanged file costs one 304, never a download.
const headers = `# Generated by scripts/build-playground.mjs. Cloudflare Pages reads this file; scripts/serve-playground.mjs serves it locally.
/*
  Content-Security-Policy: ${PLAYGROUND_CSP}
  X-Content-Type-Options: nosniff
  Referrer-Policy: no-referrer
  X-Frame-Options: DENY
  Permissions-Policy: camera=(), microphone=(), geolocation=(), interest-cohort=()
  Cross-Origin-Opener-Policy: same-origin
  Cross-Origin-Embedder-Policy: require-corp
  Strict-Transport-Security: max-age=63072000; includeSubDomains
  Cache-Control: no-transform
/spike/*
  Cross-Origin-Resource-Policy: same-origin
  Cache-Control: no-cache
/_next/static/*
  Cache-Control: public, max-age=31536000, immutable
`;
await writeFile(path.join(out, "_headers"), headers);
await writeFile(path.join(out, "robots.txt"), "User-agent: *\nAllow: /\n");
const total = (await Promise.all(files.map(f => stat(f)))).reduce((n, s) => n + s.size, 0);
console.log(`Playground built in out-playground/: ${files.length} files, ${(total / 1048576).toFixed(1)} MiB, ${hashes.size} inline script hashes.`);
