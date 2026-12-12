// Pre-pilot readiness, phase 2 (8 Dec 2026): the guided first session on the Playground's supplier example.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { EXAMPLE_CLAIM_PREFIX, exampleFigures, hasExampleClaims } from "../lib/rebate/sample-guide";
import { PLAYGROUND_CLAIM_PREFIX, PLAYGROUND_CLAIMS } from "../lib/studio/playground-supplier";

test("the guide recognises the Playground's claims by the same prefix the Playground writes", () => {
  assert.equal(EXAMPLE_CLAIM_PREFIX, PLAYGROUND_CLAIM_PREFIX);
  for (const claim of PLAYGROUND_CLAIMS) assert.ok(hasExampleClaims([{ id: claim.id }]), claim.id);
});

test("only a list that holds a Playground claim counts as the example", () => {
  assert.equal(hasExampleClaims([]), false);
  assert.equal(hasExampleClaims([{ id: "c-1" }, { id: "c-2" }]), false);
  assert.equal(hasExampleClaims([{ id: "c-1" }, { id: "playground-harborline-2026-q3" }]), true);
  assert.equal(hasExampleClaims([{}, { id: null }]), false);
});

test("the guide names the same figures as the public walkthrough and the Playground's Q3 claim", () => {
  const f = exampleFigures();
  assert.deepEqual([f.claimed, f.received, f.owed], ["130000", "95000", "35000"]);
  assert.equal(BigInt(f.claimed) - BigInt(f.received), BigInt(f.owed));
  assert.equal(f.credit, "CM-3098");
  assert.equal(f.reference, PLAYGROUND_CLAIMS[0].reference);
});

test("Home points at the example only where Supplier claims opens, and the guide sits on the claims tab only", () => {
  const home = readFileSync("components/local/HomeView.tsx", "utf8");
  assert.match(home, /supplierExample && \(sample === "only" \|\| sample === "mixed"\) && <SupplierExampleCard\/>/);
  const app = readFileSync("components/local/VaultApp.tsx", "utf8");
  assert.match(app, /supplierExample=\{visible\.includes\("Rebates & Contracts"\) && sectionPages\("Rebates & Contracts", navCtx\)\.some\(p => p\.hash === "rebates-claims"\)\}/);
  const claims = readFileSync("components/local/SupplierClaimsView.tsx", "utf8");
  assert.match(claims, /tab==='claims'&&example&&<SupplierGuide demo=\{demo\}\/>/);
  // Only an unfiltered list decides whether the example is there, so filtering the grid does not hide the guide.
  assert.match(claims, /if\(!q\.filters\?\.length\)setExample\(hasExampleClaims\(v\.rows\)\)/);
});
