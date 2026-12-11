// Open Playground demo mode (blueprint section 22, item 44). The public Playground runs this same worker with the
// database in memory only: nothing is saved, nothing is sent, and the commands below are refused in the worker itself,
// not just hidden on the screen. Demo mode starts only on an origin on the build-time allow-list, so the app's own
// origin (app.rebatehq.app) can never enter it, and a real vault can never be opened in a demo worker.
import type { Action, Scope } from "./protocol";
import type { VaultStorage } from "./storage";
import type { LicenceClaims } from "../licence-policy";

/** Where the open Playground lives (P1). The public walkthrough and the website link here. */
export const PLAYGROUND_URL = "https://try.rebatehq.app/";

/** The fixed scope of every Playground session. It is never a real user or workspace id (those are UUIDs). */
export const DEMO_SCOPE: Scope = { userId: "playground", tenantId: "playground" };

declare const __PLAYGROUND_ORIGINS__: string[] | undefined;
/**
 * Origins where demo mode may start, embedded when the worker is built (scripts/build-spike.mjs). Each entry is an exact
 * origin, or a pattern whose only wildcard is a leading "*." for one DNS label (preview builds on the static host).
 */
export const playgroundOrigins = (): string[] => typeof __PLAYGROUND_ORIGINS__ === "undefined" ? [] : __PLAYGROUND_ORIGINS__;

/** True when `origin` is on the allow-list. Anything that is not a plain http(s) origin is refused. */
export function demoOriginAllowed(origin: string, allowed: readonly string[] = playgroundOrigins()): boolean {
  let url: URL;
  try { url = new URL(origin); } catch { return false; }
  if (!["http:", "https:"].includes(url.protocol) || url.origin !== origin) return false;
  return allowed.some(entry => {
    const wild = /^(https?:\/\/)\*\.(.+)$/.exec(entry);
    if (!wild) return entry === origin;
    if (!origin.startsWith(wild[1])) return false;
    const host = origin.slice(wild[1].length), suffix = "." + wild[2];
    return host.endsWith(suffix) && /^[a-z0-9-]+$/.test(host.slice(0, -suffix.length));
  });
}

/**
 * Commands a Playground worker refuses, whoever asks. Exports to an ERP, sharing and the relay, benchmarks, the hand-off
 * file, backups and restores, the import folder, licence calls, and every command that creates, opens, resets or re-keys a
 * saved vault. Reads, imports into memory, reports and PDFs (watermarked) stay available.
 */
export const DEMO_BLOCKED: ReadonlySet<Action> = new Set<Action>([
  // A saved vault: never created, opened, reset or re-keyed in the Playground.
  "init", "create", "unlock", "vaultReset", "passphraseChange", "capacityUpgrade", "licenceSet",
  // Backups and restores.
  "backupStatus", "backupConfigure", "backupNow", "backupExport", "backupRestore", "backupReplace",
  // The import folder and its scheduled pickup.
  "folderGet", "folderSet", "studioFolder", "folderPickup", "folderPickupSet",
  // Exports meant for the ERP (a 20-row watermarked preview is shown instead).
  "priceExport",
  // Sharing, the relay and the hand-off file.
  "shareExport", "shareImportPreview", "shareImport", "shareGridSave", "shareGridDiscard", "sharePublish",
  "relayView", "relayRegister", "relayJoin", "relayRotate", "relaySync", "relayShare", "relayRequest", "relayDecide",
  "relayComment", "relayRetry", "relayDiscard", "relayThreadOpen", "relayThreadReply", "relayThreadStatus",
  "quoteShare", "quoteRelaySync",
  // Anonymous benchmarks (they send bands to the server).
  "benchPreview", "benchMapSave", "benchShared", "benchFiguresSave", "benchWithdrawn",
  // Removing the sample would leave an empty Playground.
  "playgroundRemove",
]);

/** The built-in demo entitlement: Scale features for one browser tab. It is not a signed licence and never reaches one. */
export function demoClaims(now = Date.now()): LicenceClaims {
  const issued = Math.floor(now / 1000), day = 86_400;
  return { v: 1, sub: DEMO_SCOPE.userId, workspace: DEMO_SCOPE.tenantId, device: "playground", tier: "scale", state: "active", issued, expires: issued + 30 * day, offlineUntil: issued + 30 * day, reason: "" };
}

/**
 * Storage for a Playground worker: it holds nothing. Saving is skipped in demo mode, so `publish` and `file` are never
 * reached; they refuse rather than write. `exists` turns true once the in-memory vault is set up.
 */
export function demoStorage(): VaultStorage {
  let ready = false;
  const refuse = async (): Promise<never> => { throw new Error("The Playground keeps nothing."); };
  const storage = {
    scope: "playground", activeHead: null, directory: null,
    exists: async () => ready, readHead: async () => null, candidates: async () => [],
    file: refuse, publish: refuse, clear: async () => undefined, dropOlder: async () => undefined, markReady: () => { ready = true; },
  };
  return storage as unknown as VaultStorage;
}
