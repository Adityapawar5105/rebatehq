// 11 Dec 2026 team test (batch C): the vault outlives its view, so a link to another app page keeps it unlocked, and each
// Settings card is its own page.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

class FakeWorker {
  static all: FakeWorker[] = [];
  onmessage: ((e: { data: unknown }) => void) | null = null; onerror: ((e: { preventDefault(): void }) => void) | null = null; terminated = false;
  constructor() { FakeWorker.all.push(this); }
  posted: { action: string }[] = [];
  postMessage(message: { action: string }) { this.posted.push(message); /* the commands never answer; only events are tested */ }
  terminate() { this.terminated = true; }
}
const store = new Map<string, string>();
const pageListeners: [string, () => void][] = [];
Object.assign(globalThis, {
  Worker: FakeWorker,
  localStorage: { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k) },
  document: { addEventListener() {}, removeEventListener() {}, visibilityState: "visible" },
  window: { addEventListener(type: string, fn: () => void) { pageListeners.push([type, fn]); }, removeEventListener(type: string, fn: () => void) { const i = pageListeners.findIndex(l => l[0] === type && l[1] === fn); if (i >= 0) pageListeners.splice(i, 1); } },
});

test("the vault client outlives its view: the same worker is taken over, and events follow the newest view", async () => {
  const { acquireVaultClient, releaseVaultClient, hasVaultClient } = await import("../lib/vault/shared-client");
  const scope = { userId: "u1", tenantId: "t1" }, first: string[] = [], second: string[] = [];
  assert.equal(hasVaultClient(), false);
  const a = acquireVaultClient(scope, e => void first.push(e.event)); a.ready.catch(() => undefined);
  assert.equal(hasVaultClient(), true);
  const worker = FakeWorker.all.at(-1)!;
  worker.onmessage!({ data: { event: "locking" } });
  assert.deepEqual(first, ["locking"]);
  // The view goes away without the page unloading: the worker keeps running and events are dropped, not delivered to a dead view.
  releaseVaultClient(a);
  worker.onmessage!({ data: { event: "locking" } });
  assert.deepEqual(first, ["locking"], "a detached view receives nothing");
  assert.equal(worker.terminated, false, "the worker is kept");
  // Leaving the page still locks the worker while the view is detached (a tab close or a back-forward freeze on another app page).
  const lock = (w: FakeWorker) => w.posted.filter(m => m.action === "lock").length;
  assert.equal(lock(worker), 0);
  for (const [type, fn] of [...pageListeners]) if (type === "pagehide") fn();
  assert.equal(lock(worker), 1, "pagehide locks the detached worker");
  // The view that returns gets the very same client and takes over its events.
  const b = acquireVaultClient(scope, e => void second.push(e.event));
  assert.equal(b, a, "the same client is handed back");
  assert.equal(FakeWorker.all.length, 1, "no second worker was started");
  worker.onmessage!({ data: { event: "locking" } });
  assert.deepEqual(second, ["locking"]);
  // Another person or workspace never inherits the unlocked worker.
  const c = acquireVaultClient({ userId: "u2", tenantId: "t1" }, () => undefined); c.ready.catch(() => undefined);
  assert.notEqual(c, a); assert.equal(worker.terminated, true, "the earlier worker was closed");
  assert.equal(pageListeners.filter(l => l[0] === "pagehide").length, 1, "the earlier worker's page-hide lock was removed with it");
  // A worker that stopped is replaced, not reused.
  const failing = FakeWorker.all.at(-1)!; failing.onerror!({ preventDefault() {} });
  assert.equal(hasVaultClient(), false, "a stopped worker is not a running vault");
  const d = acquireVaultClient({ userId: "u2", tenantId: "t1" }, () => undefined); d.ready.catch(() => undefined);
  assert.notEqual(d, c); assert.equal(FakeWorker.all.length, 3);
  d.close();
});

test("a link to another app page moves with the client router only while a vault is running, and never hijacks a modified click", () => {
  const src = readFileSync("components/ui/AppLink.tsx", "utf8");
  assert.match(src, /href\.startsWith\("\/"\) && !href\.startsWith\("\/\/"\)|!href\.startsWith\("\/"\) \|\| href\.startsWith\("\/\/"\)/);
  assert.match(src, /hasVaultClient\(\)\) return;\s*\n\s*e\.preventDefault\(\); window\.location\.assign\(href\)/, "with no vault, an ordinary page load keeps each page's own headers");
  assert.match(src, /e\.button !== 0 \|\| e\.metaKey \|\| e\.ctrlKey \|\| e\.shiftKey \|\| e\.altKey/);
  // The places that used to reload the app now use it.
  for (const [file, needle] of [["components/AccountShell.tsx", '<AppLink href="/home"'], ["components/local/SideNav.tsx", "<AppLink href={item.href}"], ["components/local/SideNav.tsx", "<AppLink href={c.href}"],
    ["components/local/VaultApp.tsx", '<AppLink href="/account/licence"'], ["components/ui/ui.tsx", "<AppLink href={href}"]])
    assert.ok(readFileSync(file, "utf8").includes(needle), `${file}: ${needle}`);
});

test("the vault view hands its worker on instead of closing it", () => {
  const app = readFileSync("components/local/VaultApp.tsx", "utf8");
  assert.match(app, /const c = acquireVaultClient\(scope,/);
  assert.match(app, /releaseVaultClient\(c\); client\.current = null;/);
  assert.doesNotMatch(app, /new VaultClient\(/);
  assert.doesNotMatch(app, /\bc\.close\(\)/, "unmounting no longer closes the worker");
  assert.doesNotMatch(app, /pagehide/, "the page-hide lock lives with the worker (shared-client.ts), not with a view that can be detached");
  assert.match(readFileSync("lib/vault/shared-client.ts", "utf8"), /addEventListener\("pagehide", leaving\)/);
  assert.match(app, /c\.ready\.then\(\(\) => c\.call\("status", \{\}\)\)/, "a returning view reads the worker's current state, not the first one");
  assert.match(app, /if \(s\.state === "locked"\) setMessage/, "the unlock prompt is only for a locked vault");
});

test("the lab's second page is lab only", () => {
  const src = readFileSync("app/lab/elsewhere/page.tsx", "utf8");
  assert.match(src, /process\.env\.VAULT_LAB_ENABLED !== "true"\) notFound\(\)/);
});
