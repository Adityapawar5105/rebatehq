/// <reference lib="webworker" />
import { VaultService } from "./service";
import { dispatch } from "./dispatch";
import { StudioError } from "../studio/formats";
import { VaultError, type Request, type Response } from "./protocol";
import {RelayError} from '../relay/protocol';
import { msg } from "../i18n/core";
import { Jobs } from "./jobs";
const scope = self as unknown as DedicatedWorkerGlobalScope;
const post = (value: Response) => scope.postMessage(value);
let queue = Promise.resolve();
const jobs = new Jobs(); // which job Cancel stops: lib/vault/jobs.ts
// Requests from the page that are queued or running. The idle lock never cancels one of them (audit B-8): it waits
// until they end, then warns and locks a minute later unless the person comes back.
let inFlight = 0, lockAfterWork = false;
const service = new VaultService(() => {
  if (inFlight > 0) { lockAfterWork = true; return; }
  queue = queue.then(() => jobs.background(async () => { const minutes = service.idleMinutes(), tell = (saved: boolean) => post({ event: "locked", reason: saved ? msg("vault.worker.lockedAfterIdle", { minutes }) : msg("vault.worker.autoLockedTheLast") }); await service.autoLock(tell); }));
}, undefined, undefined, undefined, () => post({ event: "locking" }));
let reported = false;
const progress = (stage: string, done: string, total: string, kind?: import("../studio/studio").ProgressKind) => { reported = true; post({ event: "progress", stage, done, total, ...(kind ? { kind } : {}) }); };
async function handle(request: Request, controller: AbortController) {
  reported = false;
  try {
    const work = () => jobs.page(request.id, controller, () => dispatch(service, request, { signal: () => controller.signal, progress, unlocked: () => { void service.warmup()?.then(() => { post({ event: "writable" }); agentsDue(); relayDue(); unsentDue(); }); } }));
    const result = await service.pageWork(work);
    post({ id: request.id, action: request.action, result } as Response);
  } finally { if (reported) { reported = false; post({ event: "progressEnd" }); } }
}
scope.onmessage = event => {
  const request = event.data as Request;
  if (!request || typeof request.id !== "string" || !request.data || typeof request.action !== "string") return;
  if (request.action === "cancel") { if (jobs.cancel()) void service.engine?.conn.cancelSent(); post({ id: request.id, action: "cancel", result: { ok: true } }); return; }
  if (request.action === "lock") { jobs.lock(); void service.engine?.conn.cancelSent(); }
  if (request.action === "touch") lockAfterWork = false; // the person came back during a long job
  inFlight++;
  const controller = jobs.enqueue(request.id, request.action);
  queue = queue.then(() => handle(request, controller)).catch(error => {
    // Only our own fixed messages cross the boundary; engine errors can embed cell values.
    const own = error instanceof VaultError || error instanceof StudioError || error instanceof RelayError;
    const cancelled = controller.signal.aborted && !own;
    // DuckDB's out-of-memory error can quote cell values, so only the fact is passed on, never its text (QA 10 Dec 2026).
    const memory = !own && !cancelled && /out of memory|failed to pin block|could not allocate block/i.test(String((error as { message?: unknown } | null)?.message ?? ""));
    post({ id: request.id, error: { code: error instanceof VaultError || error instanceof RelayError ? error.code : cancelled ? "CANCELLED" : error instanceof StudioError ? error.code : own ? "STUDIO" : memory ? "MEMORY" : "LOCAL", message: own ? error.message : cancelled ? request.action.startsWith('sim') ? msg("sim.cancelled") : request.action.startsWith('relay') ? msg("vault.worker.sharingCancelledSyncTo") : msg("vault.worker.importCancelledNoRows") : memory ? msg("vault.worker.outOfMemory") : msg("vault.worker.theLocalOperationFailed") } });
  }).finally(() => {
    inFlight--;
    if (inFlight === 0 && lockAfterWork) { lockAfterWork = false; service.graceLock(); }
  });
};

// Scheduled work is serialized with every mutation and runs only while unlocked.
// 8B-1: Margin Drain agents run on their saved schedule while the app is open, queued like any other work.
const agentsDue = () => { queue = queue.then(() => jobs.background(() => service.agentsDue())).then(ran => { if (ran) post({ event: "agents" }); }).catch(() => undefined); };
// Roadmap 15.1: the folder pickup joins the same tick; a check that added files tells the page.
const pickupDue = () => { queue = queue.then(() => jobs.background(() => service.folderPickupDue())).then(async result => { if (result && (result.added || result.error)) post({ event: "pickup", result, name: (await service.folderGet()).name }); }).catch(() => undefined); };
// Team sharing S4: the 60-second poll of a joined device, and an immediate sync when the Realtime doorbell rings (one
// publish rings once per pack, so rings within a second and a half become one sync).
const relayDue = (ring = false) => { queue = queue.then(() => jobs.background(() => service.relayBackground(ring))).then(changed => { if (changed) post({ event: "relay" }); }).catch(() => undefined); };
let ringTimer: ReturnType<typeof setTimeout> | null = null;
service.onRelayRing(() => { if (ringTimer) return; ringTimer = setTimeout(() => { ringTimer = null; relayDue(true); }, 1500); });
// PR 1.4: an edit goes to the team seconds after the last one. The 60-second tick below stays as the fallback.
let publishTimer: ReturnType<typeof setTimeout> | null = null;
service.onPublishDue(at => { if (publishTimer) clearTimeout(publishTimer); publishTimer = setTimeout(() => { publishTimer = null; relayDue(); }, Math.max(0, at - Date.now()) + 20); });
/** After an unlock: an edit that did not go out before the app was closed. */
const unsentDue = () => { queue = queue.then(() => jobs.background(() => service.findUnsent())).then(() => undefined).catch(() => undefined); };
// PR 1.2: a confirmed role change or sharing choice goes out two seconds after the last one, and within five of the first.
let changeTimer: ReturnType<typeof setTimeout> | null = null, changeBy = 0;
service.onGridChange(() => { const now = Date.now(); if (changeTimer) clearTimeout(changeTimer); else changeBy = now + 5000;
  changeTimer = setTimeout(() => { changeTimer = null; relayDue(true); }, Math.max(0, Math.min(2000, changeBy - now))); });
setInterval(()=>{queue=queue.then(()=>jobs.background(()=>service.backupDue())).catch(()=>undefined);agentsDue();pickupDue();relayDue();},60_000);

