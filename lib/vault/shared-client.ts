// One vault worker for the life of the browser page (11 Dec 2026 team test: opening an account page from Settings and coming
// back asked for the passphrase again, because the vault page unmounted and closed its worker, and the account pages were
// full page loads). The client now outlives the vault page's view: navigating inside the app (Next links) detaches the view and
// keeps the unlocked worker, and the view that returns takes it over. Nothing is stored: a real page load, a sign-out or a
// reload still ends the worker, and the worker's own idle timer still locks it while another page is open.
import { VaultClient } from "./client";
import type { Response, Scope } from "./protocol";

type Handler = (event: Extract<Response, { event: string }>) => void;
let current: { key: string; client: VaultClient; unwatch: () => void } | null = null;
/** What counts as the person being active. */
export const ACTIVITY: readonly (readonly [string, AddEventListenerOptions])[] = [["pointerdown", {}], ["keydown", {}], ["wheel", { passive: true }], ["scroll", { passive: true, capture: true }]];
const keyOf = (scope: Scope) => `${scope.userId}:${scope.tenantId}`;

/**
 * Leaving the page locks the worker (the browser may freeze the page for its back button, or end it). It is registered here, once per
 * worker, and not by the view, so it stays in force while the view is detached on another app page.
 */
function lockOnPageHide(client: VaultClient) {
  if (typeof window === "undefined") return () => undefined;
  const leaving = () => { void client.call("lock", {}).catch(() => undefined); };
  window.addEventListener("pagehide", leaving);
  return () => window.removeEventListener("pagehide", leaving);
}
/** PR 1.4: the page is hidden (another tab, a minimised window, often the moment before it closes), so an edit still waiting to be sent goes
 *  to the team now. The vault stays unlocked. */
function sendOnHide(client: VaultClient) {
  if (typeof document === "undefined") return () => undefined;
  const hidden = () => { if (document.visibilityState === "hidden") void client.call("shareFlush", {}).catch(() => undefined); };
  document.addEventListener("visibilitychange", hidden);
  return () => document.removeEventListener("visibilitychange", hidden);
}
/** At most one "touch" to the worker in this long, however busy the person is. */
const TOUCH_MS = 5000;
/**
 * The person's activity keeps the vault open on every page of the app, not only the vault's own (PR 1.1): registered by the view,
 * it stopped while an account page was open, so the idle lock ran out under someone working there. Reading counts as well: the
 * mouse wheel and scrolling (audit B-8).
 */
function touchOnActivity(client: VaultClient) {
  if (typeof window === "undefined") return () => undefined;
  let last = 0;
  const touch = () => { if (Date.now() - last > TOUCH_MS) { last = Date.now(); void client.call("touch", {}).catch(() => undefined); } };
  for (const [name, options] of ACTIVITY) window.addEventListener(name, touch, options);
  return () => { for (const [name, options] of ACTIVITY) window.removeEventListener(name, touch, options); };
}
function closeCurrent() { if (!current) return; current.unwatch(); current.client.close(); current = null; }

/** The running client for this person and workspace, rebound to the caller, or a new one. A client for another person, or a
 *  worker that has stopped, is closed first. */
export function acquireVaultClient(scope: Scope, onEvent: Handler, onFailed?: () => void, options: { demo?: boolean } = {}): VaultClient {
  const key = keyOf(scope) + (options.demo ? ":demo" : "");
  if (current && (current.key !== key || current.client.failed)) closeCurrent();
  if (current) { current.client.rebind(onEvent, onFailed); return current.client; }
  const client = new VaultClient(scope, onEvent, onFailed, options);
  const unhide = lockOnPageHide(client), untouch = touchOnActivity(client), unsend = sendOnHide(client);
  current = { key, client, unwatch: () => { unhide(); untouch(); unsend(); } };
  return client;
}

/** True while a worker is running for this page, so a link to another app page can keep it by moving with the client router. */
export const hasVaultClient = () => !!current && !current.client.failed;

/** That worker, for a page without a vault view (PR 4.7: signing out on an account page), and whose vault it has. */
export const runningVault = (): { client: VaultClient; scope: Scope } | null => { if (!hasVaultClient()) return null; const [userId, tenantId] = current!.key.split(":"); return { client: current!.client, scope: { userId, tenantId } }; };

/** The view is going away but the page is not: keep the worker. */
export function releaseVaultClient(client: VaultClient) { if (current?.client === client) client.detach(); else client.close(); }
