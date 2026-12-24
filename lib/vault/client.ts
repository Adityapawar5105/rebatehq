import { deviceId, forgetDevice, refreshLicence, REFRESH_MS } from "../licence-cache";
import type { Action, Commands, Results, Response, Scope } from "./protocol";
import { msg } from "../i18n/core";
/** Seconds between licence retries after a missed reply with no saved licence (pre-pilot plan 4). */
export const LICENCE_RETRY_S=[10,30,60,120] as const;
/** A refused or failed command, with the worker's error code (audit X-4). */
export class VaultClientError extends Error { constructor(public code: string, message: string) { super(message); } }
export class VaultClient {
  /** True once the worker has died: every later call is refused at once and the page offers a reload. */
  failed = false;
  private worker: Worker;
  private sequence = 0;
  private closed=false;
  private refreshTimer:ReturnType<typeof setInterval>|null=null;
  private retryTimer:ReturnType<typeof setTimeout>|null=null;
  private wake:(()=>void)|null=null;
  /** Checks the licence again now (the shell's "Check again"). */
  recheckLicence:()=>Promise<Results["licenceSet"]>;
  /** The next load of the page registers this browser as a new computer, which an Owner then approves. For a browser without a vault (PR 4.4), or one whose sharing key is lost (PR 4.7a). */
  newDevice: () => void;
  private requests = new Map<string, { resolve(value: unknown): void; reject(error: Error): void }>();
  /** Where the page receives events and a worker failure. VaultApp rebinds these when it shows an already running client again. */
  private emit: (event: Extract<Response, { event: string }>) => void;
  private fail: (() => void) | undefined;
  constructor(scope: Scope, onEvent: (event: Extract<Response, { event: string }>) => void, onFailed?: () => void, options: { demo?: boolean } = {}) {
    this.emit = onEvent; this.fail = onFailed;
    // The Playground build names its worker build in the address (scripts/build-playground.mjs), because a cache in front of
    // try.rebatehq.app kept serving the previous /spike/vault-worker.js after a deploy (12 Dec 2026): the new page then
    // asked the old worker for commands it did not have. The app leaves it unset, so its offline worker (public/sw.js),
    // which never stores a query-string request, still stores the worker.
    const workerBuild = process.env.NEXT_PUBLIC_PLAYGROUND_WORKER_BUILD;
    this.worker = new Worker(workerBuild ? `/spike/vault-worker.js?build=${encodeURIComponent(workerBuild)}` : "/spike/vault-worker.js", { type: "module" });
    this.worker.onmessage = ({ data }: MessageEvent<Response>) => {
      if ("event" in data) { this.emit(data); return; }
      const request = this.requests.get(data.id); if (!request) return;
      this.requests.delete(data.id);
      if ("error" in data) request.reject(new VaultClientError(data.error.code, data.error.message)); else request.resolve(data.result);
    };
    this.worker.onerror = event => {
      event.preventDefault(); this.failed = true;
      for (const request of this.requests.values()) request.reject(new VaultClientError("WORKER", msg("vault.client.theVaultWorkerStopped")));
      this.requests.clear(); this.fail?.();
    };
    // Open Playground (blueprint item 44): no licence request, no device id and no timers. The worker checks its own origin.
    this.newDevice = () => forgetDevice(scope);
    if (options.demo) { this.recheckLicence = () => this.call("status", {}); this.ready = this.call("demoStart", {}); return; }
    const device=deviceId(scope);
    // Pre-pilot plan 4 (6 Dec 2026): a missed reply with nothing saved (a slow first start, a dropped connection) used to leave
    // a new device read-only until the next 5-minute check. Now it tries again after 10, 30, 60 and 120 seconds, and checks
    // again when the tab comes back into view or the network returns, at most once a minute. Same request, same route.
    let last=0,attempt=0;
    const refresh=async()=>{
      last=Date.now();if(this.retryTimer){clearTimeout(this.retryTimer);this.retryTimer=null;}
      const result=await refreshLicence(scope,device);const status=await this.call('licenceSet',{...result,device});this.emit({event:'licence',status});
      if(!this.closed&&status.licence?.problem==='noReply'&&attempt<LICENCE_RETRY_S.length){this.retryTimer=setTimeout(()=>void refresh().catch(()=>undefined),LICENCE_RETRY_S[attempt++]*1000);}
      else if(status.licence?.writable)attempt=0;
      return status;
    };
    this.recheckLicence=()=>{attempt=0;return refresh();};
    this.ready=this.call('init',{scope}).then(refresh);
    this.refreshTimer=setInterval(()=>void refresh().catch(()=>undefined),REFRESH_MS);
    if(typeof window!=='undefined'){
      this.wake=()=>{if(document.visibilityState==='visible'&&Date.now()-last>60_000)void refresh().catch(()=>undefined);};
      document.addEventListener('visibilitychange',this.wake);window.addEventListener('online',this.wake);
    }
  }
  ready: Promise<Results["init"]>;
  /** The page that shows this client now takes over its events (a client-side navigation back to the vault page). */
  rebind(onEvent: (event: Extract<Response, { event: string }>) => void, onFailed?: () => void) { this.emit = onEvent; this.fail = onFailed; }
  /** The page that showed this client went away without the page unloading: the worker keeps running, events are dropped until it is rebound. */
  detach() { this.emit = () => undefined; this.fail = undefined; }
  call<K extends Action>(action: K, data: Commands[K]): Promise<Results[K]> {
    if(this.closed)return Promise.reject(new VaultClientError("CLOSED",msg("vault.client.vaultWorkerClosed2")));
    if(this.failed)return Promise.reject(new VaultClientError("WORKER",msg("vault.client.theVaultWorkerStopped")));
    return new Promise((resolve, reject) => {
      const id = String(++this.sequence); this.requests.set(id, { resolve: resolve as (value: unknown) => void, reject });
      this.worker.postMessage({ id, action, data });
    });
  }
  close() { this.closed=true;if(this.refreshTimer)clearInterval(this.refreshTimer);if(this.retryTimer)clearTimeout(this.retryTimer);if(this.wake){document.removeEventListener('visibilitychange',this.wake);window.removeEventListener('online',this.wake);}this.worker.terminate(); for (const request of this.requests.values()) request.reject(new Error(msg("vault.client.vaultWorkerClosed"))); this.requests.clear(); }
}
