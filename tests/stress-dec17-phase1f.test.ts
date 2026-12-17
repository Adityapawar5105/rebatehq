// Stress test of 17 Dec 2026, Phase 1f: S18 (the Playground was fixed to its Owner, so a buyer could not see what a
// Sales Rep sees). The Playground's sample bar now has "View as", which calls the worker's existing rolePreview: a
// preview only ever removes capabilities (tests/roles.test.ts) and ends on lock. The browser half (pick Sales Rep, no
// Margin or cost on screen, the banner, back to the full view) is the Playground gate's rolePreview check.
import { test } from "node:test";
import assert from "node:assert/strict";
import { DEMO_BLOCKED } from "../lib/vault/demo";
import { VaultService } from "../lib/vault/service";
import { dispatch } from "../lib/vault/dispatch";
import { ACTION_CAP, capsFor, sectionsFor } from "../lib/roles/access";
import type { Request } from "../lib/vault/protocol";

test("S18: rolePreview works in the Playground and needs only the view capability", async () => {
  assert.equal(DEMO_BLOCKED.has("rolePreview"), false, "the Playground refuses the role preview");
  assert.equal(ACTION_CAP.rolePreview, "view");
  // A demo worker lets the command through to the service (no DEMO refusal); with no vault open it asks for one.
  const s = new VaultService(() => undefined); s.demo = true;
  await assert.rejects(dispatch(s, { id: "1", action: "rolePreview", data: { role: "sales_rep" } } as unknown as Request, { signal: () => new AbortController().signal, progress: () => undefined }),
    (e: { code?: string }) => e.code !== "DEMO");
});

test("S18: the Sales Rep view has no cost and no cost sections (decision 16)", () => {
  const rep = capsFor("sales_rep", false);
  assert.ok(!rep.includes("cost") && !rep.includes("data") && !rep.includes("pricing"));
  const sections = sectionsFor(rep);
  for (const hidden of ["Margin", "Vendors", "Data Hub"]) assert.ok(!sections.includes(hidden), `${hidden} is shown to a Sales Rep`);
  assert.ok(sections.includes("Quotes"));
});

