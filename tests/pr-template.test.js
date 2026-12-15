// Stress test plan F20 (15 Dec 2026): pull requests 126 and 127 had no description. The template gives every pull request
// the headings a reviewer needs, and the README says a description is required.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

test("F20: the pull request template asks what changed, how it was checked, what is not verified and what migrations change", () => {
  const template = readFileSync(".github/pull_request_template.md", "utf8");
  const headings = [...template.matchAll(/^## (.+)$/gm)].map(m => m[1]);
  assert.deepEqual(headings, ["What changed and why", "How it was checked", "Not verified", "Migrations, schema and blueprint"]);
  assert.match(readFileSync("README.md", "utf8"), /Every pull request has a description/);
});

test("F20: the README names where the app runs today, not the retired Netlify control plane", () => {
  const readme = readFileSync("README.md", "utf8");
  assert.match(readme, /A Next\.js app on Vercel/);
  assert.ok(!/app on Netlify/.test(readme));
  assert.match(readme, /https:\/\/app\.rebatehq\.app/);
  assert.match(readme, /https:\/\/staging\.rebatehq\.app/);
});
