// One vault worker for the life of the browser page (11 Dec 2026 team test: opening an account page from Settings and coming
// back asked for the passphrase again, because the vault page unmounted and closed its worker, and the account pages were
// full page loads). The client now outlives the vault page's view: navigating inside the app (Next links) detaches the view and
// keeps the unlocked worker, and the view that returns takes it over. Nothing is stored: a real page load, a sign-out or a
// reload still ends the worker, and the worker's own idle timer still locks it while another page is open.
import { VaultClient } from "./client";
import type { Response, Scope } from "./protocol";

type Handler = (event: Extract<Response, { event: string }>) => void;
let current: { key: string; client: VaultClient; unwatch: () => void } | null = null;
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
function closeCurrent() { if (!current) return; current.unwatch(); current.client.close(); current = null; }

/** The running client for this person and workspace, rebound to the caller, or a new one. A client for another person, or a
 *  worker that has stopped, is closed first. */
export function acquireVaultClient(scope: Scope, onEvent: Handler, onFailed?: () => void, options: { demo?: boolean } = {}): VaultClient {
  const key = keyOf(scope) + (options.demo ? ":demo" : "");
  if (current && (current.key !== key || current.client.failed)) closeCurrent();
  if (current) { current.client.rebind(onEvent, onFailed); return current.client; }
  const client = new VaultClient(scope, onEvent, onFailed, options);
  current = { key, client, unwatch: lockOnPageHide(client) };
  return client;
}

/** True while a worker is running for this page, so a link to another app page can keep it by moving with the client router. */
export const hasVaultClient = () => !!current && !current.client.failed;

/** The view is going away but the page is not: keep the worker. */
export function releaseVaultClient(client: VaultClient) { if (current?.client === client) client.detach(); else client.close(); }
