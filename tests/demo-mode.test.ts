// Open Playground demo mode (blueprint section 22, item 44): the worker-side rules. The browser gate (tryUi) runs the
// whole Playground; these tests pin the parts that must hold whatever the screen does.
import test from "node:test";
import assert from "node:assert/strict";
import { DEMO_BLOCKED, DEMO_SCOPE, demoClaims, demoOriginAllowed, demoStorage } from "../lib/vault/demo";
import { VaultService } from "../lib/vault/service";
import { VaultLicence } from "../lib/vault/licence";
import { dispatch } from "../lib/vault/dispatch";
import { ACTIONS } from "../lib/roles/access";
import { Pdf, setPdfWatermark } from "../lib/margin/pdf";
import { licenceWritable } from "../lib/licence-policy";
import type { Action, Request } from "../lib/vault/protocol";

const ALLOWED = ["https://try.rebatehq.app", "https://rebatehq-try.pages.dev", "https://*.rebatehq-try.pages.dev", "http://try.localhost:3200"];

test("demo mode starts only on an allow-listed origin, never on the app's own", () => {
  for (const ok of ["https://try.rebatehq.app", "https://rebatehq-try.pages.dev", "https://3f2a9c1e.rebatehq-try.pages.dev", "https://claude-open-playground.rebatehq-try.pages.dev", "http://try.localhost:3200"]) assert.ok(demoOriginAllowed(ok, ALLOWED), ok);
  for (const bad of ["https://app.rebatehq.app", "https://staging.rebatehq.app", "https://rebatehq.app", "http://try.rebatehq.app", "https://try.rebatehq.app.evil.example", "https://evil.example/try.rebatehq.app",
    "https://a.b.rebatehq-try.pages.dev", "https://evilrebatehq-try.pages.dev", "http://try.localhost:3100", "http://localhost:3200", "https://try.rebatehq.app/", "null", "", "javascript:alert(1)"]) assert.equal(demoOriginAllowed(bad, ALLOWED), false, bad);
  assert.equal(demoOriginAllowed("https://try.rebatehq.app", []), false, "an empty allow-list allows nothing");
});

test("the blocked set names real commands and keeps the sample readable", () => {
  for (const action of DEMO_BLOCKED) assert.ok(action in ACTIONS, `${action} is not a worker command`);
  for (const needed of ["init", "create", "unlock", "vaultReset", "passphraseChange", "licenceSet", "backupExport", "backupRestore", "priceExport", "sharePublish", "shareExport", "relaySync", "benchShared", "folderSet", "studioFolder", "quoteShare"] as Action[]) assert.ok(DEMO_BLOCKED.has(needed), `${needed} must be refused in the Playground`);
  for (const open of ["status", "home", "leaks", "leakRows", "marginMath", "supplierClaims", "quoteCreate", "simRun", "leakReport", "playgroundLoad", "demoStart"] as Action[]) assert.equal(DEMO_BLOCKED.has(open), false, `${open} must work in the Playground`);
});

test("a demo worker refuses every blocked command before any role check or query", async () => {
  const s = new VaultService(() => undefined);
  s.demo = true;
  for (const action of DEMO_BLOCKED) {
    await assert.rejects(dispatch(s, { id: "1", action, data: {} } as unknown as Request, { signal: () => new AbortController().signal, progress: () => undefined }), (e: { code?: string }) => e.code === "DEMO", action);
  }
});

test("demoStart refuses outside the allow-list and leaves the worker as it was", async () => {
  const s = new VaultService(() => undefined);
  await assert.rejects(s.demoStart(() => undefined, "https://app.rebatehq.app"), (e: { code?: string }) => e.code === "DEMO");
  assert.equal(s.demo, false); assert.equal(s.storage, undefined); assert.equal(s.licence.demoMode, false); assert.equal(s.licence.claims, null);
  // A worker that has already chosen a real vault cannot become a Playground, and the reverse.
  Object.assign(s, { storage: {} });
  assert.throws(() => s.demoGuard("demoStart"), (e: { code?: string }) => e.code === "STATE");
  const d = new VaultService(() => undefined); d.demo = true;
  assert.throws(() => d.demoGuard("demoStart"), (e: { code?: string }) => e.code === "STATE");
});

test("the demo entitlement is Scale for this tab only and no signed licence can replace it", async () => {
  const claims = demoClaims(Date.UTC(2026, 11, 11));
  assert.equal(claims.tier, "scale"); assert.equal(claims.sub, DEMO_SCOPE.userId); assert.equal(claims.workspace, DEMO_SCOPE.tenantId);
  assert.ok(licenceWritable(claims, Date.UTC(2026, 11, 11), false));
  const licence = new VaultLicence("");
  licence.demo(claims);
  assert.equal(licence.tier, "scale"); assert.ok(licence.writable);
  await assert.rejects(licence.set({ payload: "x", signature: "y" }, DEMO_SCOPE, "device", false), (e: { code?: string }) => e.code === "DEMO");
  assert.equal(licence.claims, claims);
  // The Playground scope is never a real one: real user and workspace ids are UUIDs.
  assert.doesNotMatch(DEMO_SCOPE.userId, /^[0-9a-f-]{36}$/); assert.doesNotMatch(DEMO_SCOPE.tenantId, /^[0-9a-f-]{36}$/);
});

test("a demo worker saves nothing: save is a no-op and its storage refuses to write", async () => {
  const storage = demoStorage();
  assert.equal(await storage.exists(), false);
  await assert.rejects(storage.publish(new Uint8Array(1), {} as never, "1"));
  await assert.rejects(storage.file("x"));
  (storage as unknown as { markReady: () => void }).markReady();
  assert.equal(await storage.exists(), true);
  const s = new VaultService(() => undefined);
  Object.assign(s, { demo: true, storage, engine: {}, dirty: true, status: async () => "status" });
  assert.equal(await s.save(), "status"); assert.equal((s as unknown as { dirty: boolean }).dirty, false);
  // Background jobs do nothing in the Playground (no backup folder, no import folder, no relay).
  assert.equal(await s.folderPickupDue(), null);
  assert.equal(await s.relayBackground(true), false);
  assert.equal(await s.backupDue(), undefined);
});

test("every PDF page made in a demo worker carries the sample watermark, top and bottom", () => {
  try {
    setPdfWatermark("SAMPLE - RebateHQ Playground - fictional data");
    const pdf = new Pdf(); pdf.page().text(40, 700, "Page one"); pdf.page().text(40, 700, "Page two");
    const text = new TextDecoder().decode(pdf.bytes("Leak Report"));
    assert.equal(text.split("(SAMPLE - RebateHQ Playground - fictional data) Tj").length - 1, 4);
  } finally { setPdfWatermark(null); }
  const plain = new TextDecoder().decode(new Pdf().bytes("Leak Report"));
  assert.doesNotMatch(plain, /Playground/);
});
