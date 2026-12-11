// Serves out-playground/ like the static host does: the headers from its _headers file, 404.html for anything missing,
// no directory listing and no fallback to index.html. For local runs and the Playground browser gate only.
// Usage: node scripts/serve-playground.mjs [port]   (default 3200). Over plain http it leaves out
// upgrade-insecure-requests and HSTS, which only make sense on https.
import { createServer } from "node:http";
import { readFile, stat } from "node:fs/promises";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "..", "out-playground"), port = Number(process.argv[2] || 3200);
const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".txt": "text/plain; charset=utf-8", ".json": "application/json", ".svg": "image/svg+xml", ".png": "image/png", ".ico": "image/x-icon", ".woff2": "font/woff2", ".wasm": "application/wasm", ".gz": "application/gzip", ".csv": "text/csv", ".xlsx": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" };

/** Parses _headers: a path pattern line, then indented "Name: value" lines. A pattern ending in /* matches its prefix. */
async function rules() {
  const text = await readFile(path.join(root, "_headers"), "utf8"), list = [];
  for (const line of text.split(/\r?\n/)) {
    if (!line.trim() || line.trimStart().startsWith("#")) continue;
    if (!/^\s/.test(line)) { list.push({ pattern: line.trim(), headers: [] }); continue; }
    const at = line.indexOf(":"); list.at(-1)?.headers.push([line.slice(0, at).trim(), line.slice(at + 1).trim()]);
  }
  return list;
}
const matches = (pattern, url) => pattern.endsWith("/*") ? url.startsWith(pattern.slice(0, -1)) : url === pattern;

const headerRules = await rules();
createServer(async (req, res) => {
  const url = new URL(req.url ?? "/", "http://local").pathname;
  let file = path.join(root, decodeURIComponent(url));
  if (!file.startsWith(root)) { res.writeHead(400).end(); return; }
  let status = 200;
  const info = await stat(file).catch(() => null);
  if (info?.isDirectory()) file = path.join(file, "index.html");
  else if (!info) { const html = await stat(file + ".html").catch(() => null); if (html) file += ".html"; else { file = path.join(root, "404.html"); status = 404; } }
  const body = await readFile(file).catch(() => null);
  if (!body) { res.writeHead(404).end(); return; }
  const headers = { "Content-Type": TYPES[path.extname(file)] ?? "application/octet-stream", "Cache-Control": "no-store" };
  for (const rule of headerRules) if (matches(rule.pattern, url)) for (const [name, value] of rule.headers) {
    if (name === "Strict-Transport-Security") continue;
    headers[name] = name === "Content-Security-Policy" ? value.replace(/;\s*upgrade-insecure-requests/, "") : value;
  }
  res.writeHead(status, headers).end(req.method === "HEAD" ? undefined : body);
}).listen(port, "127.0.0.1", () => console.log(`Playground on http://try.localhost:${port}/ (also http://127.0.0.1:${port}/)`));
