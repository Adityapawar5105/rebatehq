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
  "init", "create", "unlock", "vaultReset", "passphraseChange", "capacityUpgrade", "licenceSet", "idleSet",
  // Backups and restores.
  "backupStatus", "backupConfigure", "backupNow", "backupExport", "backupSaved", "backupRestore", "backupReplace", "cloudLook", "cloudNewer", "cloudFile", "cloudTake", "cloudKeep", "cloudState", "cloudSet", "cloudAllow", "cloudSend", "cloudDelete", "leaveCheck", "leaveRemove", "cloudFetch", "cloudOpen",
  // The import folder and its scheduled pickup.
  "folderGet", "folderSet", "studioFolder", "folderPickup", "folderPickupSet",
  // Exports meant for the ERP (a 20-row watermarked preview is shown instead).
  "priceExport",
  // Sharing, the relay and the hand-off file.
  "docList", "docOpen", "docAudience", "docShare", "docTakeBack", "monthList", "monthOpen", "monthClose", "monthSeen", "shareExport", "shareImportPreview", "shareImport", "shareGridSave", "shareGridDiscard", "sharePublish",
  "relayView", "relayRegister", "relayJoin", "relayRotate", "relaySync", "relayShare", "relayRequest", "relayDecide",
  "relayRetry", "relayDiscard", "relayAuto", "deviceWait", "deviceList", "deviceApprove", "deviceDecline", "memberLeft",
  "quoteShare", "quoteRelaySync", "quoteRelayInbox", "quoteRelayDecide",
  // Anonymous benchmarks (they send bands to the server).
  "benchPreview", "benchMapSave", "benchShared", "benchFiguresSave", "benchWithdrawn",
  // Removing the sample would leave an empty Playground.
  "playgroundRemove",
  // A recipe file is loaded into a saved vault in the pilot; the Playground only writes one.
  "recipeImport",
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

/**
 * Playground Phase 2 (blueprint item 44 (4)): what the owner's own invoice file shows. Definite losses are lines sold
 * at a negative pocket margin; everything else the finder raises (price and discount differences a
 * contract may explain, cost-to-serve estimates) is worth reviewing. Each finding keeps its own lines on the Margin page.
 */
export const DEFINITE_LEAKS: ReadonlySet<string> = new Set(["below_cost", "negative_margin"]);
export type DemoAudit = {
  fx: { source: string; rate: string; workspace: string; at: string; evidence?: { provider: string; effective: string } } | null;
  /** First and last invoice date in the file, ISO; null when nothing loaded. */
  from: string | null; to: string | null;
  missingCosts: { row: string; invoice: string; product: string }[];
  lines: string; uncosted: string; untiered: string;
  definite: import("../margin/leaks").Finding[]; review: import("../margin/leaks").Finding[];
  definiteCents: string; reviewCents: string; dedupedCents: string;
};
/** Splits the finder's findings into definite losses and worth reviewing, each biggest first, with each group's total. */
export function splitAudit(findings: import("../margin/leaks").Finding[]) {
  const big = (a: { cents: string }, b: { cents: string }) => { const d = BigInt(b.cents) - BigInt(a.cents); return d > BigInt(0) ? 1 : d < BigInt(0) ? -1 : 0; };
  const definite = findings.filter(f => DEFINITE_LEAKS.has(f.type)).sort(big), review = findings.filter(f => !DEFINITE_LEAKS.has(f.type)).sort(big);
  const sum = (list: { cents: string }[]) => list.reduce((t, f) => t + BigInt(f.cents), BigInt(0)).toString();
  return { definite, review, definiteCents: sum(definite), reviewCents: sum(review) };
}

/** A required column the person should look at: not found, or matched with less than 90% confidence. Doubts about
 *  optional columns (discount, freight, cost) do not stop the check: those fields only add findings. */
export const needsCheck = (file: Pick<import("../studio/studio").FileView, "missing" | "fields">) => file.missing.length > 0 || file.fields.some(f => f.required && (f.source.kind === "none" || (f.source.kind === "column" && f.confidence < 0.9)));
/** The first day of the month `months` whole months before `today` (ISO), for "check the last N months". */
export function monthsBack(today: string, months: number) {
  const [y, m] = today.split("-").map(Number), index = y * 12 + (m - 1) - (months - 1);
  return `${Math.floor(index / 12)}-${String(index % 12 + 1).padStart(2, "0")}-01`;
}
