// CI #689 (24 Dec 2026): a settings page imported two small functions from lib/relay/protocol.ts, and with them the validation library zod, which
// tries to compile code when it loads. The page's Content-Security-Policy blocks that. This follows what the pages import and finds it in a second.
import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { dirname, join, normalize } from "node:path";

/** The modules a file brings in when it runs: not its type imports, and not what it loads later with import(). */
function runtimeImports(source: string): string[] {
  const code = source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, ""), out: string[] = [];
  for (const m of code.matchAll(/(?:^|[;\n])\s*(import|export)\s+(?!type\b)([^;'"]*?\bfrom\s*)?["']([^"']+)["']/g)) {
    const names = m[2] ?? ""; // `import { type A, type B } from` brings in nothing either
    const braces = /^\s*\{([^}]*)\}\s*from\s*$/.exec(names); if (braces && braces[1].split(",").filter(x => x.trim()).every(x => /^\s*type\s/.test(x))) continue;
    out.push(m[3]);
  }
  return out;
}
const file = (path: string) => [path, path + ".ts", path + ".tsx", path + ".mjs", path + ".js", join(path, "index.ts"), join(path, "index.tsx")].find(p => existsSync(p) && statSync(p).isFile());
function wayTo(start: string, target: string): string[] | null {
  const seen = new Set<string>(), queue: string[][] = [[start]];
  while (queue.length) {
    const way = queue.shift()!, at = way[way.length - 1]; if (seen.has(at)) continue; seen.add(at);
    for (const name of runtimeImports(readFileSync(at, "utf8"))) {
      if (name === target || name.startsWith(target + "/")) return [...way, name];
      const next = name.startsWith("@/") ? file(name.slice(2)) : name.startsWith(".") ? file(normalize(join(dirname(at), name))) : undefined; if (next) queue.push([...way, next]);
    }
  }
  return null;
}

test("no page of the vault brings in the validation library", () => {
  const pages = readdirSync("components", { recursive: true }).map(String).filter(f => /\.tsx?$/.test(f)).map(f => normalize(join("components", f)));
  assert.ok(pages.length > 40); assert.deepEqual(pages.map(p => wayTo(p, "zod")).filter(Boolean).map(w => w!.join(" > ")), []);
  // The walk itself works: the server's protocol file does bring it in, and type imports do not count.
  assert.ok(wayTo(normalize("lib/relay/protocol.ts"), "zod")); assert.deepEqual(runtimeImports(`import type { A } from "a";\nimport { type B } from "b";\nimport { c, type D } from "c";\nimport "e";\nexport { f } from "f";\nconst g = import("g");`), ["c", "e", "f"]);
});
