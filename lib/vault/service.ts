import * as recovery from '../reports/roi';
import * as cadence from '../reports/pack';
import * as compliance from '../reports/scorecard';
import {reportPdf} from '../reports/pdf';
import * as suppliers from '../rebate/supplier';
import * as finance from "../rebate/finance";
import { freezeHeaders } from "../rebate/workbook";
import * as controller from "../rebate/controller";
import * as reconciliation from "../rebate/reconciliation";
import * as layouts from "../pricing/layouts";
import * as simRuns from "../vendor/sim-runs";
import {claimExport} from '../rebate/claim-export';
import * as rebates from '../rebate/store';
import {salesInput} from '../rebate/input';
import { currencyChangeSql, workspaceCurrency } from './currency';
import {customerHealth,monitoringWindow} from '../margin/monitor';
import {valuesTotals} from '../grid/sql';
import * as notes from '../notes/notes';
import * as vendor from '../vendor/review';
import * as sim from '../vendor/simulate';
import { quoteGuidance } from '../quotes/guidance';
import * as agents from '../agents/agents';
import * as costindex from '../agents/costindex';
import * as deadstock from '../inventory/deadstock';
import * as bench from '../bench/local';
import { lastCompleteQuarter } from '../bench/payload';
import * as winloss from '../quotes/winloss';
import { auditPack } from '../reports/auditpack';
import { whoSeesPdf } from '../reports/who-sees';
import { labelsFor, whoSees } from '../roles/who-sees';
import * as templates from '../reports/templates';
import { crossSell } from '../quotes/crosssell';
import { parquetReader } from './parquet-engine';
import { importLimit, LICENCE_LIMITS } from '../licence-policy';
import { kindOf, StudioError } from '../studio/formats';
import { financePackage } from "../rebate/finance-package";
import { fileFingerprint } from '../studio/studio';
import { forgetImportFolder, importFolder, storeImportFolder, pickupConfig, storePickupConfig, checkPickupSettings, pickupDue, reviewReason, readPermission, folderFiles, type PickupResult } from "./folder";
import * as grid from '../pricing/grid';
import * as market from '../pricing/market';
import {whatIf} from '../pricing/whatif';
import * as serviceCost from '../margin/service-cost';
import * as ops from "../pricing/ops";
import {bridge,type BridgeInput} from "../margin/bridge";
import { VaultLicence, capacitySql } from "./licence";
import type { Action } from "./protocol";
import * as pricing from '../pricing/rules';
import { folderPermission, paused, backupConfig, forgetBackupConfig, storeBackupConfig, writeBackup } from './backup';
import { openMemory, bootMemory, attachSnapshot, snapshotBytes, closeMemory, makeWritable, readyToWrite, startWarmup, type Engine } from "./engine";
import { VaultStorage } from "./storage";
import { CloudSaver } from "../vault-sync/saver";
import { EMPTY_RECORD, recordFile, unsent } from "../vault-sync/record";
import { checkBehind, type Newer } from "../vault-sync/behind";
import { isOwnChange } from "../vault-sync/own";
import { syncHttp } from "../vault-sync/http";
import type { SyncTransport } from "../vault-sync/upload";
import { classifySaveError, publishWithRetry, type SaveFailure } from "./save-errors";
import { MAX_VAULT_BYTES, NEAR_VAULT_BYTES, decrypt, deriveKey, enrolledKey, opensWith, type Key } from "./crypto";
/** Whole MiB, for the size messages. */
/** The first new try after access could not be sent (25 Dec 2026; it was five minutes). */
const RENEW_AGAIN_MS = 10_000;
export const mib = (bytes: number) => String(Math.ceil(bytes / (1024 * 1024)));
/** Ten seconds plus one for every 4 MiB of the last snapshot, at most three minutes (review flaw 11). */
export const snapshotTimeout = (bytes: number) => Math.min(180_000, 10_000 + Math.ceil(bytes / (4 * 1024 * 1024)) * 1000);
/** The message for a failed save: the cause when the browser named one (QA 10 Dec 2026, RHQ-03), else the general one. */
export const saveMessage = (kind: SaveFailure) => kind === "quota" ? msg("vault.save.quota") : kind === "busy" ? msg("vault.save.busy") : kind === "blocked" ? msg("vault.save.blocked") : msg("vault.theChangeIsIn");
/** The size line in the status: near from 85% of the limit. */
export const vaultSize = (bytes: number) => bytes > 0 ? { bytes: String(bytes), limit: String(MAX_VAULT_BYTES), near: bytes >= NEAR_VAULT_BYTES } : undefined;
import { appendAudit, verifyAudit, GENESIS } from "./audit";
import { V1_SQL, SCHEMA_VERSION, upgradeSql } from "./schema";
import { sqlText } from "../spike/exact";
import { Studio, listSources, loadRecipes, recipeSql, removeSource, type Progress } from "../studio/studio";
import { parseRecipeFile, recipeFileText } from "../studio/recipe-file";
import { isoDate, type Role, type Settings, type SettingsPatch } from "../studio/formats";
import type { ErpProfile, FieldSource } from "../studio/mapper";
import { capUsage } from "../studio/load";
import { fitsLicenceCapacity } from "../licence-policy";
import { dismissSql, fixGroups, fixRows, fixSetSql, recheck, roleOf } from "../studio/fixlater";
import { health } from "../studio/health";
import { PLAYGROUND_PREFIX, SAMPLE_COUNTS_SQL, generatePlayground, playgroundRebateFile, sampleState } from "../studio/playground";
import { REMOVE_PLAYGROUND_CLAIMS_SQL, loadPlaygroundClaims, playgroundPurchasesFile } from "../studio/playground-supplier";
import { DEFAULT_IDLE_MINUTES, idleField, isIdleMinutes, readIdle, type IdleMinutes } from "./idle";
import { download, newestOf, vaultBytes } from "../vault-sync/download";
import type { VaultHead } from "../vault-sync/protocol";
import { openPart, partFile, removePart } from "../vault-sync/part";
import { PIECE_BYTES } from "../vault-sync/limits";
import { SyncError, cleanUp, purgeOlder } from "../vault-sync/upload";
import { WARM_QUIET_MS, WARM_LATEST_MS, LOCK_WARNING_MS, LEASE_WAIT_MS, VaultError, vaultPhase, type CloudFetched, type CloudLook, type CloudNewer, type CloudState, type Leaving, type LeaksView, type Scope, type Tier, type VaultStatus } from "./protocol";
import { RECON_PREVIEW, REBUILD_SQL, differencesChanged, effectiveRebuildSql, findDifferences, reconSummary, recordSql } from "../margin/aggregate";
import { drill, math, waterfall, whale, type Dim, type Filters, type Metric } from "../margin/views";
import { LEAK_LABELS, findLeaks, leakRows, scopeTotals, type LeakResult, type LeakWatch } from "../margin/leaks";
import { REMOVE_SAMPLE_SQL, ledgerSql, roiSummary } from "../margin/roi";
import { leakReport } from "../margin/report";
import { loadCredits } from "../margin/credits";
import * as cleanup from "../cleanup/item-master";
import { basisSql, costBasis, type BasisId } from "../cost/basis";
import * as setup from "../setup/checklist";
import * as roles from "../roles/store";
import { LOCKED_ACTIONS, isRole, type Cap, type RoleId } from "../roles/access";
import type { Access, CleanupApplied, CleanupMergedAll, CleanupUndone, HomeData, RoleList, SearchHit, QuoteRelayInbox } from "./protocol";
import { isLocale, plainText, translate } from "../i18n/core";
import * as quotes from "../quotes/quotes";
import * as documents from "../quotes/documents";
import {RelaySession,emptyRelay,resendsOf,takenOver,type GridFor,type RelayState,type RelayView} from '../relay/session';
import { doorbell, type Doorbell, type DoorbellToken } from '../relay/doorbell';
import {relayHttp} from '../relay/http';
import {RelayError,levelsFor,type WaitingDevice} from '../relay/protocol';
import {minorUnits} from '../spike/exact';
import { msg } from "../i18n/core";
import { businessToday } from "./today";
import * as sharing from "../sharing/packs";
import * as delta from "../sharing/delta";
import * as merge from "../sharing/merge";
import * as history from "../sharing/history";
import { gridQuery, memoryPage } from "../grid/sql";
import * as team from "./team-copy";
import * as outcome from "./team-results";
import * as whole from "./team-whole";
import * as terms from "./team-terms";
import * as docs from "./team-documents";
import * as months from "./team-months";
import { MAX_MONTHS, buildMonth, sameFigures, sealMonth } from "../sharing/months";
import { buildResults, type SharedLeaks } from "../sharing/results";
import { sameWhole, type WholeData } from "../sharing/whole";
import { Timings } from "../sharing/timing";
import { newCode, openHandoff, packHash, sealHandoff, type Payload } from "../sharing/handoff";
import { ROLE_IDS } from "./schema";
import { capsFor } from "../roles/access";
import { DOCS, RECOMMENDED, WHOLE_IDS, isSnapshot, isWhole, packsFor, costRole, type AnyPack, type SnapshotId, type WholeId } from "../sharing/catalog";
import { DOC_LIMITS, MAX_GONE, checkDocs, opensAll, showsCost, type DocKind, type SharedDoc } from "../sharing/documents";
import { b64, sha256 } from "../sharing/bytes";
import { GOVERNED, lockedPacks } from "../sharing/governed";
import { isInviteRole, type InviteRole } from "../invite-roles";
import { roleConflict } from "../team";
import { GridSchema, autoJoinOn, copiesOn, codeCheckField, type Grid, type RelayRole } from "../relay/protocol";
import { checkGrid, fingerprint, gridBody, gridPublisher, verifyDevice } from "../relay/crypto";
import { addChanges, applyChanges, diffGrid, earlierRole, nextGrid, readyChanges, type GridChange, type Roster } from "../relay/grid-changes";
import { DEMO_BLOCKED, DEMO_SCOPE, demoClaims, demoOriginAllowed, demoStorage, splitAudit, type DemoAudit } from "./demo";
import { setPdfWatermark } from "../margin/pdf";
/** Stress test S14 (17 Dec 2026): a command's `input` must be an object; anything else is refused in plain words.
 * Checked after the command's own plan and role checks, so those still answer first. */
function inputObject(value: unknown) { if (!value || typeof value !== "object" || Array.isArray(value)) throw new VaultError("INPUT", msg("vault.badInput")); }
type Brought = "ok" | "first" | "wait" | { over: { version: string; hash: string } };
/** Why a confirmed change could not go out: the newest team keys are not for this computer (PR 4.4a), or the server could not be reached. */
const notSent = (error: unknown) => error instanceof RelayError && error.code === "KEY" ? "lost" as const : "offline" as const;
export class VaultService {
  /** PR 4.3: the command that runs now is this person's own change (lib/vault-sync/own.ts). Set by dispatch and by the folder pickup's import. */
  ownChange = false;
  /** The next save has something for the cloud copy although no command of the person's runs: their last save failed, or a save ended an upload. */
  private cloudOwed = false;
  /** After an unlock, or when the licence arrives later. A vault opened from an older save waits for its next change: the pointer still names the damaged one. */
  private cloudOpened() { if (this.engine && !this.recovered) void this.noteCopies().then(() => this.cloud()?.opened()).then(() => this.cloudCleanup(new AbortController().signal)).catch(() => undefined); }
  /**
   * PR 4.6: the Owner's yes, from the team list this computer verified itself, never from what the server says about it. Without a list there is nobody
   * to say yes but an Owner themselves; a computer that has not joined its team yet waits for the list.
   */
  private async ownersYes(): Promise<boolean> {
    const state = await this.relayStateRead(); if (state.epochs.length) return copiesOn(this.signedGrid(state));
    const roles = (await this.requireEngine().conn.query("SELECT user_id,role FROM role_assignments")).toArray(); return !roles.length || roles.some(r => String(r.user_id) === this.identity.userId && String(r.role) === "owner");
  }
  /** Writes that answer where every tab reads it before it sends. True when the yes has just come. */
  private async noteCopies(): Promise<boolean> {
    if (this.demo || !this.engine || !this.storage) return false; const record = recordFile(this.storage.directory, this.storage.scope), r = await record.read(); if (!r.on) return false;
    const yes = await this.ownersYes(); if (yes === r.yes) return false; await record.update(x => ({ ...x, yes }));
    // Taken back: an upload that runs now stops, in whichever tab it runs. Not waited for, because a save may already hold the upload lock.
    if (!yes) void this.cloud()?.without(async () => undefined).catch(() => undefined); return yes;
  }
  private saver: CloudSaver | null = null;
  /** The person's own cloud copy, or null in the Playground and before a workspace is chosen. It lives as long as this worker, also while the vault is locked. */
  cloud(): CloudSaver | null {
    if (this.demo || !this.storage) return null;
    if (this.saver) return this.saver;
    const storage = this.storage, { tenantId, userId } = this.identity, lock = "rebatehq-cloud-upload-" + storage.scope;
    return this.saver = new CloudSaver({ record: recordFile(storage.directory, storage.scope), scope: storage.scope, tenantId, userId, permitted: () => this.ownersYes(), allowed: () => !!this.licence.claims && this.licence.writable && this.licence.tier !== "starter",
      hold: async () => { const head = await storage.readHead().catch(() => null); if (!head) return null; storage.sending = head.current; const file = await storage.file(head.current).catch(() => null); return file && { name: head.current, generation: head.sequence, file }; },
      release: () => { storage.sending = null; }, transport: signal => this.cloudTransport(signal),
      alone: async work => await navigator.locks.request(lock, { ifAvailable: true }, async got => { if (!got) return false;
        // A tab whose vault is locked can still be sending, so stopping an upload has to reach the other tabs.
        const tabs = new BroadcastChannel(lock); tabs.onmessage = () => { void this.saver?.end(); };
        try { await work(); } finally { tabs.close(); } return true; }),
      exclusive: async work => {
        // Longer than the last step of an upload can take: whoever still holds the lock after that is not sending any more.
        const tabs = new BroadcastChannel(lock), ask = () => tabs.postMessage("stop"); ask();
        // Said again until this tab has the lock: another one may have begun just after the first time.
        const repeat = setInterval(ask, 250), quiet = () => { clearInterval(repeat); tabs.close(); };
        let started = false; const run = () => { started = true; quiet(); return work(); };
        try { return await navigator.locks.request(lock, { signal: AbortSignal.timeout(45_000) }, run); } catch (e) { if (started) throw e; return run(); }
      } });
  }
  /** PR 4.4: a cloud copy that is complete on this computer's disk and not opened yet. */
  private fetched: { version: string; sequence: number; bytes: number } | null = null;
  /** Only a computer that has no vault for this workspace looks for a copy, and only with a licence it could keep one under. */
  private async cloudWanted() { return !this.demo && !this.engine && !!this.storage && !!this.licence.claims && this.licence.writable && this.licence.tier !== "starter" && !await this.storage.exists(); }
  async cloudLook(signal: AbortSignal): Promise<CloudLook> {
    return await this.cloudWanted() ? this.newestCopy(signal) : { state: "none" };
  }
  private async newestCopy(signal: AbortSignal): Promise<CloudLook> {
    try { const head = await this.cloudTransport(signal).head(), copy = head.ready ? newestOf(head) : null, bytes = copy && vaultBytes(copy); return copy && bytes ? { state: "copy", bytes, savedAt: copy.savedAt } : { state: "none" }; }
    catch (e) { if (!(e instanceof SyncError)) throw e; return { state: e.code === "SIGNIN" ? "signin" : e.code === "NETWORK" || e.code === "LIMIT" ? "later" : "none" }; }
  }
  /** Brings the newest copy to this computer's disk. It asks for no passphrase, so none waits in memory during a long download, and a wrong one later fetches nothing again. */
  async cloudFetch(signal: AbortSignal, progress?: Progress): Promise<CloudFetched> {
    this.fetched = null; if (!await this.cloudWanted()) return { state: "none" };
    await this.lease();
    try { return await this.cloudWanted() ? await this.fetchCopy(signal, (n, of) => progress?.(msg("cloud.fetching"), String(n), String(of), "cloud")) : { state: "none" }; }
    finally { this.releaseLease?.(); this.releaseLease = null; }
  }
  /** Only one at a time can write the file; another tab that does makes this one wait for its next try. */
  private async fetchCopy(signal: AbortSignal, progress: (done: number, total: number) => void): Promise<CloudFetched> {
    const { directory, scope } = this.storage, record = recordFile(directory, scope); let part: Awaited<ReturnType<typeof openPart>> | null = null;
    try {
      const look = await this.newestCopy(signal); if (look.state !== "copy") return look;
      // The copy and the vault that is made from it are on disk together for a moment. What an earlier try left there is part of it.
      const estimate = await navigator.storage.estimate().catch(() => null); part = await openPart(directory).catch(() => null); if (!part) return { state: "later" };
      const held = (await record.read()).fetching?.done ?? 0; if (estimate?.quota && estimate.quota - (estimate.usage ?? 0) < 2 * look.bytes - held * PIECE_BYTES) return { state: "full" };
      const r = await download({ transport: this.cloudTransport(signal), record, part, scope, tenantId: this.identity.tenantId, userId: this.identity.userId, signal, progress });
      if (r.state === "damaged") this.damaged = r.version;
      if (r.state !== "ready") return { state: r.state === "off" ? "none" : r.state };
      this.fetched = { version: r.copy.version, sequence: r.copy.sequence, bytes: r.bytes }; return { state: "ready" };
    } finally { part?.close(); }
  }
  /** Opens the fetched copy as a backup file is opened, with the passphrase or the recovery code. */
  async cloudOpen(key: { passphrase: string } | { code: string; next: string }, progress?: Progress): Promise<VaultStatus> {
    const got = this.fetched, { directory, scope } = this.storage, file = got && await partFile(directory, got.bytes).catch(() => null);
    if (!got || !file || !await this.cloudWanted()) { this.fetched = null; throw new VaultError("BACKUP", msg("cloud.fetchAgain")); }
    const status = "code" in key ? await this.recoverVault(key.code, key.next, file, progress, "cloud") : await this.backupRestore(file, key.passphrase, undefined, progress, "cloud");
    // Only now, with the vault saved here: noted earlier, a crash could let an empty vault made next go over the copy.
    const head = this.storage.activeHead!, recovered = "code" in key; this.fetched = null;
    await recordFile(directory, scope).update(() => ({ ...EMPTY_RECORD, on: true, agreed: { version: got.version, sequence: got.sequence }, sent: recovered ? null : { snapshot: head.current, generation: head.sequence }, purge: recovered ? head.sequence : null }));
    await this.noteCopies();
    // Nobody knew the old passphrase any more: the vault under the new one takes the copy's place at once.
    if (recovered) await this.cloud()?.turn(true, head.sequence);
    return status;
  }
  /**
   * PR 4.6: the person's switch, for this computer. On asks the server first: a copy that was deleted is started again only here, by this click, and a
   * computer that finds another one's copy is behind and takes that first (PR 4.5). Off always works, and leaves the copy that is there.
   */
  async cloudSet(on: boolean, signal: AbortSignal): Promise<void> {
    this.requireEngine(); if (this.demo) return; const { directory, scope } = this.storage, record = recordFile(directory, scope), cloud = this.cloud()!;
    if (!on) { if (!(await record.read()).on) return; await cloud.turn(false, this.generation); this.arriving?.stop.abort(); await this.cloudAudit("backup.cloud_off"); return; }
    if (!await this.ownersYes()) throw new VaultError("CLOUD", msg("cloud.askOwner"));
    const head = await this.cloudHead(signal).catch(e => { if (!(e instanceof SyncError)) throw e; throw new VaultError("CLOUD", msg(e.code === "SIGNIN" ? "cloud.signin" : e.code === "OFF" || e.code === "ACCESS" ? "cloud.notHere" : "cloud.tryLater")); });
    if (!head.ready) throw new VaultError("CLOUD", msg("cloud.notHere")); if (this.dirty) await this.save();
    await this.cloudAudit("backup.cloud_on");
    // What this vault holds is in no copy as far as anyone knows: if another computer has a copy, this vault is kept as a file before that one takes its place.
    await record.update(r => ({ ...r, on: true, yes: true, edit: this.generation, sent: null, restart: head.sequence > 0 && !newestOf(head) ? head.sequence : null }));
    if (!await checkBehind({ head: async () => head }, record)) await cloud.turn(true, this.generation);
  }
  /** Noted in the vault's log where it can be; a vault that is read-only now must not keep anybody from switching off or deleting. */
  private async cloudAudit(action: string) { if (this.licence.writable && this.engine) await this.pricingWrite(action, async () => {}).catch(() => undefined); }
  /** The server forgets its half of the key first: from then on nobody can open a piece that is left somewhere. Then the pieces go. */
  async cloudDelete(signal: AbortSignal): Promise<void> {
    this.requireEngine(); if (this.demo) return; const { directory, scope } = this.storage, record = recordFile(directory, scope); await this.cloud()!.turn(false, this.generation); this.arriving?.stop.abort();
    try { await this.withoutUpload(async () => { await this.cloudTransport(signal).drop(true); await record.update(r => ({ ...EMPTY_RECORD, yes: r.yes, cleanup: true })); }); }
    catch (e) { if (!(e instanceof SyncError)) throw e; throw new VaultError("CLOUD", msg(e.code === "SIGNIN" ? "cloud.signin" : e.code === "OFF" || e.code === "ACCESS" ? "cloud.notHere" : "cloud.tryLater")); }
    this.fetched = null; this.seen = { known: "none", head: null }; await removePart(directory); await this.cloudAudit("backup.cloud_deleted"); await this.cloudCleanup(signal);
  }
  /** What a lost connection left after a delete or a new passphrase. Tried again at every unlock, also with the switch off. */
  async cloudCleanup(signal: AbortSignal): Promise<void> {
    if (this.demo || !this.storage || !this.licence.claims) return; const record = recordFile(this.storage.directory, this.storage.scope), r = await record.read(); if (!r.cleanup && r.purge === null) return;
    try { const t = this.cloudTransport(signal); await purgeOlder(t, record, this.identity.tenantId, this.identity.userId); if (!r.cleanup) return; await cleanUp(t, await t.head(), this.identity.tenantId, this.identity.userId); await record.update(r => ({ ...r, cleanup: false })); } catch (e) { if (!(e instanceof SyncError)) throw e; }
  }
  /** What the server said last about the person's copies; kept by this worker only. */
  private seen: { known: CloudState["known"]; head: VaultHead | null } = { known: "none", head: null }; private asking = false;
  /** Asks the server for the person's copies, and keeps the answer for the page and the notice. */
  private async cloudHead(signal: AbortSignal): Promise<VaultHead> {
    try { const head = await this.cloudTransport(signal).head(); this.seen = { known: "ok", head }; return head; }
    catch (e) { const c = e instanceof SyncError ? e.code : "NETWORK";
      // What was seen before is kept only while the server is out of reach.
      this.seen = c === "SIGNIN" ? { known: "signin", head: null } : c === "OFF" || c === "ACCESS" ? { known: "off", head: null } : { known: "later", head: this.seen.head }; throw e; }
  }
  /** PR 4.6: how the cloud copy stands. `check` asks the server beside the queue, so a slow line holds nobody up; the page looks again. */
  async cloudState(act?: "check"): Promise<CloudState> {
    this.requireEngine(); const record = recordFile(this.storage.directory, this.storage.scope), cloud = this.cloud(), plan = !this.licence.claims || this.licence.writable && this.licence.tier !== "starter"; // before the licence is in, nothing is said about the plan
    if (act === "check" && !this.asking && cloud && this.licence.claims) {
      this.asking = true; void this.cloudHead(AbortSignal.timeout(30_000)).catch(() => undefined).finally(() => { this.asking = false; });
    }
    const r = await record.read(), relay = await this.relayStateRead(), signed = this.signedGrid(relay), role = await this.access(), newest = this.seen.head && newestOf(this.seen.head), last = cloud?.last?.state, busy = !!cloud?.busy(), sent = !unsent(r), allowed = await this.ownersYes();
    // Deleted on another computer: there is a number but no copy. An answer from before this computer's own newer copy says nothing.
    const h = this.seen.head, deleted = !!h && h.sequence > 0 && !newest && r.restart !== h.sequence && !(r.agreed && r.agreed.sequence > h.sequence);
    const state: CloudState["state"] = !r.on ? "off" : r.behind ? "behind" : !allowed ? "blocked" : !plan ? "plan" : deleted ? "deleted" : sent ? "saved" : busy ? "sending" : last === "off" ? "notHere" : last === "signin" || last === "full" || last === "later" || last === "deleted" ? last : "waiting";
    const waiting = (relay.gridChanges ?? []).flatMap(c => c.kind === "copies" ? [c.allowed] : []).at(-1);
    return { on: r.on, checking: this.asking, known: this.seen.known, copy: newest ? { savedAt: newest.savedAt, bytes: vaultBytes(newest) ?? 0, here: newest.deviceId === this.licence.claims?.device } : null, state, done: cloud?.progress?.done ?? 0, total: cloud?.progress?.total ?? 0,
      oldKey: r.purge !== null, team: relay.epochs.length > 0, owner: role.role === "owner" && !role.viewAs && (!signed || signed.people.some(p => p.userId === this.identity.userId && p.role === "owner")), allowed, asked: waiting === undefined || waiting === allowed ? null : waiting };
  }
  /** The workspace Owner's yes for everybody. It joins the team list the Owner signs next, seconds later; without a list there is nobody else to allow. */
  async cloudAllow(allowed: boolean): Promise<CloudState> {
    const now = await this.cloudState(); if (!now.owner) throw new VaultError("FORBIDDEN", msg("cloud.ownerOnly"));
    if (now.team && (now.asked ?? now.allowed) !== allowed) await this.gridChange([{ kind: "copies", allowed }]); return this.cloudState();
  }
  /** "Save now". With nothing unsent there is nothing to do, and the page says so. */
  async cloudSend(): Promise<CloudState> { this.requireEngine(); if (this.dirty) await this.save(); await this.cloud()?.now(); return this.cloudState(); }
  /** PR 4.5: the newer copy this computer's vault has to take before it takes changes again. Read from the record each time: another tab may have noted it. */
  async cloudBehind(): Promise<Newer | null> { if (this.demo || !this.storage) return null; const r = await recordFile(this.storage.directory, this.storage.scope).read(); return r.on ? r.behind : null; }
  /** The download of a newer copy while the vault is open. It runs beside the queue, so nobody waits for it, and ends with a lock: what has arrived stays on disk. */
  private arriving: { stop: AbortController; done: number; total: number } | null = null; private arrival: Exclude<CloudFetched["state"], "ready" | "none"> | null = null; private damaged: string | null = null;
  /** The one before has let go of the file: "Stop" and "Go on" can come right after each other. */
  private lastFetch: Promise<void> = Promise.resolve();
  private fetchNewer() {
    if (this.arriving) return; const mine = this.arriving = { stop: new AbortController(), done: 0, total: 0 }; this.arrival = null; this.fetched = null;
    this.lastFetch = this.lastFetch.then(() => mine.stop.signal.aborted ? { state: "stopped" } as const : this.fetchCopy(mine.stop.signal, (done, total) => { mine.done = done; mine.total = total; })).catch((): CloudFetched => ({ state: "later" })).then(r => {
      if (this.arriving !== mine) return; this.arriving = null; if (r.state !== "ready" && r.state !== "none") this.arrival = r.state;
    });
  }
  /**
   * Whether another computer saved a newer copy, and how far it is on its way here. `check` asks the server; it needs no key, so the locked screen asks
   * too. Nothing is asked unless this person keeps a copy. The question runs beside the queue: on a slow line it must not hold up Unlock.
   */
  private checking = false;
  async cloudNewer(act: "check" | "start" | "stop" | undefined): Promise<CloudNewer> {
    const { directory, scope } = this.storage, record = recordFile(directory, scope);
    if (act === "check" && !this.checking && !this.demo && this.licence.claims && !this.cloud()?.busy() && (await record.read()).on) {
      this.checking = true; void checkBehind({ head: () => this.cloudHead(new AbortController().signal) }, record).catch(() => undefined).finally(() => { this.checking = false; });
    }
    const newer = await this.cloudBehind(), checking = this.checking; if (!newer) { this.arriving?.stop.abort(); return { state: "none", checking }; }
    // Yet another copy since: what was fetched, or found damaged, was an older one.
    if (this.arrival === "damaged" && this.damaged !== newer.version) this.arrival = null; if (this.fetched && this.fetched.sequence < newer.sequence) this.fetched = null;
    if (act === "stop") { this.arriving?.stop.abort(); this.arriving = null; this.arrival = "stopped"; }
    if (act === "start" && this.engine) this.fetchNewer();
    const r = await record.read(), file = this.fetched && !this.arriving ? await partFile(directory, this.fetched.bytes).catch(() => null) : null, b = this.arriving;
    return { checking, state: b ? "fetching" : file ? "ready" : this.arrival ?? "newer", savedAt: newer.savedAt, bytes: newer.bytes, done: b?.done ?? 0, total: b?.total ?? 0, unsent: unsent(r) ? r.edit : null,
      passphrase: !!file && !!this.key && !await opensWith(file, scope, this.key) };
  }
  /** This vault as an encrypted file, for somebody whose role has no backups: only while a newer copy is about to replace changes that are in no copy. Everything else needs the backup right. */
  async cloudFile() {
    this.requireEngine(); const r = await recordFile(this.storage.directory, this.storage.scope).read();
    if (this.demo || !r.on || !r.behind || !unsent(r)) throw new VaultError("FORBIDDEN", msg("cloud.nothingToKeep")); return this.backupExport("backup.cloud_kept");
  }
  /**
   * The newer copy takes this vault's place. Changes that were never sent are not in it, so the person first keeps this vault as a file and says so by
   * naming the change (`unsent`); the team's part of them is sent before. This computer keeps its own sharing key.
   */
  async cloudTake(input: { unsent: string | null; passphrase?: string }, progress?: Progress): Promise<VaultStatus> {
    this.requireEngine(); const got = this.fetched, { directory, scope } = this.storage, record = recordFile(directory, scope), r = await record.read(), file = got && !this.arriving ? await partFile(directory, got.bytes).catch(() => null) : null;
    if (!got || !file || !r.behind || got.sequence < r.behind.sequence) throw new VaultError("BACKUP", msg("cloud.fetchAgain"));
    if (unsent(r) && input.unsent !== r.edit) throw new VaultError("BACKUP", msg("cloud.keepFirst"));
    const known = await opensWith(file, scope, this.key!), key = known ? this.key! : input.passphrase; if (!key) throw new VaultError("PASSPHRASE", msg("cloud.newPassphrase"));
    if (this.dirty) await this.save(); await this.sendBeforeLock();
    const { status } = await this.withoutUpload(() => this.backupReplaceNow(file, key, this.generation, progress, async () => {
      const head = this.storage.activeHead!; this.cloudOwed = false; this.fetched = null;
      await record.update(() => ({ ...EMPTY_RECORD, on: true, agreed: { version: got.version, sequence: got.sequence }, sent: { snapshot: head.current, generation: head.sequence },
        // It opens with another passphrase than the copies before it; the computer that changed it may not have got to dropping them.
        purge: known ? null : head.sequence })).then(() => this.noteCopies()).catch(() => undefined); // the vault is in place; without the note this computer only asks again
    }));
    await removePart(directory); return status;
  }
  /** The newest copy cannot be opened (damaged), and nobody can save a new one: this computer's vault becomes the newest. The earlier copies stay for now. */
  async cloudKeep(signal: AbortSignal): Promise<CloudNewer> {
    this.requireEngine(); const { directory, scope } = this.storage, record = recordFile(directory, scope), newer = await checkBehind({ head: async () => this.cloudTransport(signal).head() }, record);
    if (this.arrival !== "damaged" || this.arriving) throw new VaultError("BACKUP", msg("cloud.fetchAgain"));
    if (newer && newer.version !== this.damaged) { this.arrival = null; throw new VaultError("BEHIND", msg("cloud.behind")); } // the other computer has saved a good one since
    if (newer) { if (this.dirty) await this.save(); await record.update(r => ({ ...r, agreed: { version: newer.version, sequence: newer.sequence }, sent: null, pending: null, fetching: null, behind: null })); await this.cloud()!.turn(true, this.generation); }
    this.arrival = null; await removePart(directory); return { state: "none", checking: false };
  }
  /** One computer writes at a time: the person's own changes wait until this vault is the newest one. What the team sends still arrives. */
  async behindGuard(action: Action) { if (this.engine && isOwnChange(action) && await this.cloudBehind()) throw new VaultError("BEHIND", msg("cloud.behind")); }
  /** A vault is here now, however it came: a download that was never opened would only take room. */
  private async dropDownload() {
    if (this.demo || await this.cloudBehind()) return; this.fetched = null; // PR 4.5: a newer copy that is on its way goes on
    try { await removePart(this.storage.directory); const r = recordFile(this.storage.directory, this.storage.scope); if ((await r.read()).fetching) await r.update(x => ({ ...x, fetching: null })); } catch { /* the next unlock tries again */ }
  }
  /** Work after which an earlier saved vault must not become the newest cloud copy: no tab uploads before it is done. */
  private withoutUpload<T>(work: () => Promise<T>): Promise<T> { const c = this.cloud(); return c ? c.without(work) : work(); }
  protected cloudTransport(signal: AbortSignal): SyncTransport { return syncHttp(this.licence.claims!.device, signal); }
  /** v2.6 gap 2: whether this device already has a relay identity, read from the vault only (no network request).
   *  Roadmap 8.4: also whether a send is waiting and when the inbox last synced, so the sharing card can show its status
   *  without opening the inbox. A conflict needs the server's head, so only the opened inbox can report one. */
  // ---- Team sharing S1: the encrypted hand-off file (SHARING_DESIGN.md; blueprint section 22, item 38) ----------
  private shareTier(){if(this.licence.tier==='starter')throw new VaultError('LICENCE',msg('share.err.tier'));}
  /** What this device has received, the price changes its last copy made, and what this person may do. */
  async shareState(){
    const e=this.requireEngine(),a=await this.access(),cost=a.caps.includes('cost');
    const known=(p:string):p is sharing.PackId=>(sharing.PACK_IDS as readonly string[]).includes(p);
    const books=(await e.conn.query('SELECT pack,version,publisher_name,published_at,received_at,via,rows::VARCHAR AS rows FROM shared_books ORDER BY pack')).toArray()
      .map(r=>({pack:String(r.pack),version:String(r.version),publisher:String(r.publisher_name),publishedAt:String(r.published_at),receivedAt:String(r.received_at),via:String(r.via),rows:String(r.rows)}))
      .filter(b=>known(b.pack)&&(cost||!sharing.PACKS[b.pack].cost));
    const changes=(await e.conn.query('SELECT pack,key,before_value,after_value FROM shared_changes ORDER BY pack,seq LIMIT 200')).toArray()
      .map(r=>({pack:String(r.pack),key:String(r.key),before:r.before_value===null?null:String(r.before_value),after:r.after_value===null?null:String(r.after_value)}))
      .filter(c=>known(c.pack)&&!sharing.PACKS[c.pack].cost);
    // S3: a receiving seat (relay copies, not a publisher) shows shared sections as read-only; a relay copy is stale only when
    // this device has not synced for a week, not when the publisher simply had nothing new to send.
    const receiving=!!(await this.receivingPacks()),relay=await this.relayStateRead(),lastSyncedAt=relay.lastSyncedAt??null;
    const awaited=receiving?(await this.awaitedPacks(relay)).filter(x=>cost||!sharing.PACKS[x.pack].cost):[];
    const missing=[...this.missing].filter(([p])=>cost||!sharing.PACKS[p].cost).map(([pack,list])=>({pack,rows:list.length}));
    return {books,changes,receiving,lastSyncedAt,awaited,missing,prices:await this.pricesChanged(),replaced:await this.replacedHere(cost),tier:this.licence.tier,canExport:a.caps.includes('share')&&this.licence.tier!=='starter',
      roles:ROLE_IDS.map(role=>({role,locked:!capsFor(role,false).includes('cost')}))};
  }
  /** PR 5.4: who last changed a price or a price limit, from the history of the team's data and the edits here that still wait to be sent; null without sharing. Never a cost. */
  private async pricesChanged(){
    const e=this.requireEngine(),lines:history.Line[]=[];for(const p of history.PRICE_PACKS)lines.push(...await team.historyLines(e,p),...(await team.edits(e,p)).filter(x=>x.kind!=='kept').map(history.waitingLine));
    return history.latest(lines,this.identity.userId,await this.historyNames());
  }
  private async historyNames(){return new Map((await this.requireEngine().conn.query('SELECT user_id,display_name FROM role_assignments')).toArray().map(r=>[String(r.user_id),String(r.display_name)] as [string,string]).filter(([,n])=>n));}
  /** PR 3.5: values of this person that someone replaced without having seen them. Cost only for a role that may see it. */
  private async replacedHere(cost:boolean):Promise<history.Told[]>{
    const e=this.requireEngine(),names=await this.historyNames(),out:history.Told[]=[];
    for(const p of sharing.PACK_IDS)if(cost||!sharing.PACKS[p].cost)out.push(...history.told(p,[...await team.historyLines(e,p),...(await team.edits(e,p)).filter(x=>x.kind!=='kept').map(history.waitingLine)],this.identity.userId,names));
    return out.sort((a,b)=>a.at<b.at?1:-1).slice(0,50);
  }
  /** The capability a person needs to put an older value of a pack back: the one for the ordinary edit it stands for. A
   *  shared price is edited by importing a price list, which needs `data` (`approve` is for a rule run); a guardrail needs `pricing`. */
  private static readonly RESTORE:Record<sharing.PackId,Cap>={items:'data',customers:'data',book:'data',contracts:'data',guards:'pricing',cost:'data',cost_floors:'pricing'};
  /** Every change to the team's prices, floors, items, customers and (for a role that may see it) costs: who, when, old and new. */
  async shareHistory(offset=0,query?:unknown){
    const e=this.requireEngine(),caps=(await this.access()).caps,state=await this.relayStateRead(),signed=this.signedGrid(state),sends=!!signed&&gridPublisher(signed,this.identity.userId),names=await this.historyNames(),all:(history.Entry&{change:string})[]=[];
    const packs=sharing.PACK_IDS.filter(p=>caps.includes('cost')||!sharing.PACKS[p].cost);
    for(const p of packs)all.push(...history.entries(p,await team.historyLines(e,p),sends?(await team.edits(e,p)).filter(x=>x.kind!=='kept').slice(0,merge.HISTORY_LIMIT).map(history.waitingLine):[],names).map(x=>({...x,change:x.kind==='edit'?x.field:x.kind})));
    all.sort((a,b)=>a.at<b.at?1:a.at>b.at?-1:a.ref<b.ref?-1:1);
    const spec={what:'text',pack:'text',change:'text',before:'text',after:'text',who:'text',at:'date'} as const,cols=(Object.keys(spec) as (keyof typeof spec)[]).map(id=>({id,type:spec[id],value:(r:typeof all[number])=>r[id]}));
    const page=await memoryPage(e,all,cols,spec,gridQuery(spec,query),{limit:50,offset});
    return {...page,offset,restores:sends?packs.filter(p=>caps.includes(VaultService.RESTORE[p])):[]};
  }
  /** Refused unless this person may make the same change as an ordinary edit. */
  private async mayRestore(p:sharing.PackId){
    const caps=(await this.access()).caps;if(!caps.includes(VaultService.RESTORE[p])||(sharing.PACKS[p].cost&&!caps.includes('cost')))throw new VaultError('FORBIDDEN',msg('history.notYours'));
    if(p==='guards'||p==='cost_floors')await this.requireOwnerNamed();
  }
  /** Puts an older value back, as a normal new edit by this person: checked against the same rules, noted, and sent like one. */
  async shareRestore(input:unknown){
    inputObject(input);const x=input as {pack?:unknown;id?:unknown;part?:unknown;key?:unknown;field?:unknown},p=x.pack as sharing.PackId,e=this.requireEngine();
    if(!sharing.PACK_IDS.includes(p)||typeof x.field!=='string')throw new VaultError('INPUT',msg('vault.badInput'));
    await this.mayRestore(p);
    const lines=await team.historyLines(e,p),l=lines.find(r=>r.id===x.id&&r.part===Number(x.part)&&r.key===x.key&&r.kind!=='bulk');if(!l)throw new VaultError('SHARE',msg('history.gone'));
    const now=(await team.own(e,p)).groups[l.part].get(l.key)?.rows??[],row=history.restored(p,l,history.replacedBy(p,l,lines,x.field)?'after':'before',x.field,now);
    if(!row)throw new VaultError('SHARE',msg('history.gone'));
    if(!merge.allowed(p,l.part,row))throw new VaultError('SHARE',msg('history.notAllowed'));
    await this.write('share.restored',{actor:this.identity.userId,pack:p,edit:l.id},async w=>{await sharing.applyRows(w,p,[{part:l.part,key:l.key,after:[row]}]);await w.conn.query('UPDATE vault_meta SET pricing_revision=pricing_revision+1 WHERE id=1');});
    return {ok:true as const};
  }
  /** PR 3.5 (rule 7): rows of a pack are gone here and nobody deleted them. The person puts them back, or removes them for everyone. */
  async shareMissing(pack:unknown,choice:unknown){
    const p=pack as sharing.PackId,list=this.missing.get(p);if(!list||(choice!=='back'&&choice!=='remove'))throw new VaultError('INPUT',msg('vault.badInput'));
    await this.mayRestore(p);
    const a=await team.agreed(this.requireEngine(),p,await this.relayStateRead());if(!a)throw new VaultError('SHARE',msg('share.err.damaged'));
    const known=merge.withEdits(p,a.copy,await team.edits(this.requireEngine(),p)),who=await this.who();
    await this.write('share.missing_'+choice,{actor:this.identity.userId,pack:p,rows:String(list.length)},async w=>{
      if(choice==='back')await sharing.applyRows(w,p,list.map(c=>({...c,after:c.before})));else await this.storeEdits(p,team.asEdits(p,known,list,who),w);
    });
    this.missing.delete(p);await this.sharedChanged(false);return this.shareState();
  }
  /** Rows in each pack on this (publishing) device, for the export screen. */
  async shareCounts(){
    this.shareTier();const e=this.requireEngine(),out:{pack:sharing.PackId;locked:boolean;rows:string}[]=[];
    for(const p of sharing.PACK_IDS){let n=0;for(const part of sharing.PACKS[p].parts)n+=Number((await e.conn.query(`SELECT count(*) AS n FROM ${part.table} WHERE ${part.where}`)).toArray()[0].n);out.push({pack:p,locked:sharing.PACKS[p].cost,rows:String(n)});}
    return out;
  }
  /** Export a pack selection for a colleague in the given role. The one-time code is returned once and never stored. */
  async shareExport(packs:string[],role:RoleId,name:string){
    this.shareTier();const chosen=sharing.selection(packs);
    if(!isRole(role))throw new VaultError('SHARE',msg('share.err.role'));
    const recipient=typeof name==='string'?name.trim().slice(0,160):'';
    const locked=chosen.filter(p=>!sharing.packAllowed(p,role));
    if(locked.length)throw new VaultError('SHARE',msg('share.err.locked',{pack:msg(sharing.PACK_LABEL[locked[0]])}));
    const a=await this.access();if(chosen.some(p=>sharing.PACKS[p].cost)&&!a.caps.includes('cost'))throw new VaultError('FORBIDDEN',msg('share.err.locked',{pack:msg('share.pack.cost')}));
    const e=this.requireEngine(),data:Payload['packs']={},hashes:Payload['hashes']={};
    for(const p of chosen){const d=await sharing.readPack(e,p);data[p]=d;hashes[p]=await packHash(d);}
    const me=(await e.conn.query(`SELECT display_name FROM role_assignments WHERE user_id=${sqlText(this.identity.userId)}`)).toArray()[0];
    const owner=(await pricing.pricingState(e)).owner;
    const publisher=me?String(me.display_name):owner?.id===this.identity.userId?owner.name:this.identity.userId;
    const payload:Payload={v:1,tenant:this.identity.tenantId,currency:await workspaceCurrency(e),id:crypto.randomUUID(),exportedAt:new Date().toISOString(),exportedBy:{userId:this.identity.userId,name:publisher.slice(0,160)},recipient:{role,name:recipient},packs:data,hashes};
    const code=newCode(),blob=await sealHandoff(payload,code);
    await this.write('share.exported',{actor:this.identity.userId,id:payload.id,packs:chosen.join(','),role},async()=>{});
    return {name:`rebatehq-share-${payload.exportedAt.slice(0,10)}.rhqshare`,blob,code,id:payload.id,packs:chosen.map(p=>({pack:p,rows:String(data[p]!.reduce((n,d)=>n+d.rows.length,0))}))};
  }
  /** Open a hand-off file and check it against this vault before anything changes. */
  private async openShare(file:Blob,code:string){
    this.shareTier();const e=this.requireEngine();
    if(!(file instanceof Blob))throw new VaultError('SHARE',msg('share.err.notHandoff'));
    const payload=await openHandoff(file,code,this.identity.tenantId),packs=sharing.PACK_IDS.filter(p=>payload.packs[p]);
    if(!packs.length)throw new VaultError('SHARE',msg('share.err.damaged'));
    sharing.selection(packs);
    if(payload.currency!==await workspaceCurrency(e))throw new VaultError('CURRENCY',msg('share.err.currency',{code:payload.currency}));
    const a=await this.access();
    if(packs.some(p=>!sharing.packAllowed(p,payload.recipient.role)))throw new VaultError('SHARE',msg('share.err.damaged'));
    if(packs.some(p=>sharing.PACKS[p].cost)&&!a.caps.includes('cost'))throw new VaultError('FORBIDDEN',msg('share.err.costNotForYou'));
    const held=new Map((await e.conn.query('SELECT pack,published_at FROM shared_books')).toArray().map(r=>[String(r.pack),String(r.published_at)]));
    const older=packs.filter(p=>held.has(p)&&held.get(p)!>payload.exportedAt);
    return {payload,packs,older};
  }
  async shareImportPreview(file:Blob,code:string){
    const {payload,packs,older}=await this.openShare(file,code);
    return {id:payload.id,publisher:payload.exportedBy.name,exportedAt:payload.exportedAt,recipientRole:payload.recipient.role,recipientName:payload.recipient.name,
      packs:packs.map(p=>({pack:p,rows:String(payload.packs[p]!.reduce((n,d)=>n+d.rows.length,0)),older:older.includes(p)}))};
  }
  /** Apply every pack in the file in one audited transaction. A copy older than the one already held is refused. */
  async shareImport(file:Blob,code:string){
    const {payload,packs,older}=await this.openShare(file,code);
    if(older.length)throw new VaultError('SHARE',msg('share.err.older'));
    const changed=await this.applyShared('share.imported',{actor:this.identity.userId,id:payload.id,packs:packs.join(','),from:payload.exportedBy.userId},
      packs.map(p=>({pack:p,data:payload.packs[p]!,version:payload.id,publisherId:payload.exportedBy.userId,publisherName:payload.exportedBy.name,publishedAt:payload.exportedAt,hash:payload.hashes[p]!})),'file',payload.recipient.role);
    this.accessCache=null;
    return {packs:packs.map(p=>({pack:p,rows:String(payload.packs[p]!.reduce((n,d)=>n+d.rows.length,0))})),changed:String(changed),publisher:payload.exportedBy.name,exportedAt:payload.exportedAt,state:await this.shareState()};
  }
  /** Apply shared packs in one audited write: governed tables, shared_books (where each came from) and shared_changes. */
  private async applyShared(action:string,details:Record<string,string>,entries:{pack:sharing.PackId;data:sharing.PackData;version:string;publisherId:string;publisherName:string;publishedAt:string;hash:string;rows?:delta.PackRows}[],via:'file'|'relay',role:string|null){
    const at=new Date().toISOString();let changed=0;
    await this.write(action,details,async e=>{
      for(const x of entries){const p=x.pack;
        const r=await sharing.applyPack(e,p,x.data);changed+=r.changes.length;
        await e.conn.query(`DELETE FROM shared_books WHERE pack=${sqlText(p)};INSERT INTO shared_books VALUES(${[p,x.version,x.publisherId,x.publisherName.slice(0,160),x.publishedAt,at,via].map(v=>sqlText(v)).join(',')},${r.rows},${sqlText(x.hash)},${role===null?'NULL':sqlText(role)});DELETE FROM shared_changes WHERE pack=${sqlText(p)};`);
        for(let i=0;i<r.changes.length;i+=500)await e.conn.query(`INSERT INTO shared_changes VALUES ${r.changes.slice(i,i+500).map((c,j)=>`(${sqlText(p)},${i+j+1},${sqlText(c.key)},${c.before===null?'NULL':sqlText(c.before)},${c.after===null?'NULL':sqlText(c.after)})`).join(',')}`);
        if(x.rows)await team.savePackRows(e,p,x.rows);
      }
      const packs=entries.map(x=>x.pack),lines=Number((await e.conn.query('SELECT count(*) AS n FROM (SELECT 1 FROM sales_lines LIMIT 1)')).toArray()[0].n);
      // Review R2 (flaw 3.9): shared items count against this vault's capacity like imported ones. Over it, the whole write
      // rolls back, so a Scale publisher cannot push a Professional seat past the cap its later imports would be refused at.
      if(packs.includes('items')){const used=await capUsage(e,new Set(),null);if(!fitsLicenceCapacity(this.tier,used.products,BigInt(0)))throw new VaultError('LICENCE',msg('share.overCapacity',{tier:msg(`tier.${this.tier}` as import("../i18n/core").MessageKey)}));}
      if(lines&&(packs.includes('items')||packs.includes('customers')))await this.financialBody(e);
      else await e.conn.query('UPDATE vault_meta SET pricing_revision=pricing_revision+1 WHERE id=1');
    });
    return changed;
  }
  // Team sharing S4: while the app is open and unlocked, the worker's 60-second tick syncs a joined device (the path that
  // guarantees delivery), and the Realtime doorbell makes it sync at once when a held pack gets a new version. Both run in
  // the worker's one queue, so they never race a rotate or a publish; they never count as the person being active.
  private bell: { epoch: string; door: Doorbell } | null = null;
  private bellToken: { value: DoorbellToken; until: number } | null = null;
  private lastBackground = 0;
  /** Review R2: packs a relay receipt refused for this vault's capacity, with when; retried after an hour. */
  private capacityRefused = new Map<string, number>();
  /** Review R2 (R26): a publish that failed (a chunk that would not upload) is tried again by the background tick, after
   *  1 minute, then 2, 4 and so on up to an hour, until one succeeds. Kept in memory: reopening the vault starts again. */
  private republishAt = 0;
  private republishWait = 60_000;
  /**
   * Simple sharing, part 2a (15 Dec 2026): a change to shared data on a publisher's device is published by itself. A
   * governed write sets the time it may go out: about a minute after the last such change, and at least five minutes after
   * the previous automatic publish, so quick edits go out together and the workspace's lifetime storage (256 MB, no
   * compaction yet) is spent slowly. Only packs that changed are sent. Kept in memory: a change made just before the vault
   * locks goes out as it locks, or else after the next unlock (PR 1.4).
   */
  private publishDueAt = 0;
  private lastAutoPublish = 0;
  /**
   * Simple sharing, part 2b (15 Dec 2026): the page says sharing is on for this person (relayAuto). Only then does the
   * worker set up this device's sharing key, join by itself and, on a grid Owner's device, publish new keys when the
   * roster changes, so a workspace with sharing off never reaches the relay. Automatic key renewals are at least five
   * minutes apart, with back-off after a failure, because each one republishes every pack in full.
   */
  private relayOn = false;
  private autoRotateAt = 0;
  private autoRotateWait = RENEW_AGAIN_MS;
  /** PR 1.4 (22 Dec 2026): an edit goes out five seconds after the last one, sends start at least 15 seconds apart, and steady
   *  editing cannot hold one back for longer than that. They were one and five minutes. */
  static readonly AUTO_PUBLISH_QUIET_MS = 5_000;
  static readonly AUTO_PUBLISH_GAP_MS = 15_000;
  /** How long locking may wait for the network to take an edit that has not been sent. */
  static readonly LOCK_SEND_MS = 5_000;
  /** At most one full copy of a pack in this long, however many devices ask for one. */
  static readonly RESEND_GAP_MS = 600_000;
  /** When the first edit that has not been sent was made, and how long the last send took. */
  private unsentSince = 0;
  private publishTook = 0;
  /** PR 3.3: how long changes take, as numbers only (lib/sharing/timing.ts): from an edit here until it is sent, and from the server receiving a change until it is in this vault. */
  private sentTimes = new Timings();
  private appliedTimes = new Timings();
  private editedAt = 0;
  /** When this vault, once open, first looked for changes: one that was already waiting then says nothing about speed. */
  private followingSince = 0;
  static readonly SENDER_ASK_MS = 50_000;
  private senderAsked: { at: number; open: boolean | null } = { at: 0, open: null };
  private publishHook: ((at: number) => void) | null = null;
  /** The worker passes how to run a send at a given time. */
  onPublishDue(hook: (at: number) => void) { this.publishHook = hook; }
  // ---- PR 3.5: several people send the team's data; the last edit wins (lib/sharing/merge.ts, lib/vault/team-copy.ts) ----
  /** This computer's clock, and how far the server's is ahead of it once the server has answered. */
  private clock = () => Date.now();
  private clockAhead: number | null = null;
  private teamTime() { return this.clock() + (this.clockAhead ?? 0); }
  /** Times of edits typed before the server's clock was known are corrected, and none is later than now. */
  private async learnClock(session: RelaySession) {
    const c = session.serverClock; if (!c) return;
    this.clockAhead = c.now + (Date.now() - c.at) - this.clock();
    const e = this.requireEngine(), now = Math.round(this.teamTime()), off = Math.round(this.clockAhead);
    if (Number((await e.conn.query(`SELECT count(*) AS n FROM shared_edits WHERE raw_clock OR edited_at>${now}`)).toArray()[0].n)) { await e.conn.query(`UPDATE shared_edits SET edited_at=greatest(0,least(CASE WHEN raw_clock THEN edited_at+(${off}) ELSE edited_at END,${now})),raw_clock=false WHERE raw_clock OR edited_at>${now}`); this.dirty = true; }
  }
  private async who(at = this.teamTime()): Promise<team.Who> {
    const r = (await this.requireEngine().conn.query(`SELECT display_name FROM role_assignments WHERE user_id=${sqlText(this.identity.userId)}`)).toArray()[0];
    return { user: this.identity.userId, name: r ? String(r.display_name) : "", at };
  }
  /** Set by the dispatcher while a command that edits shared data runs: the edit is noted in the same save that stores it. */
  private noting: readonly sharing.PackId[] | null = null;
  private noted = false;
  editing(packs: readonly sharing.PackId[] | null) { this.noting = packs; if (packs) this.noted = false; }
  /** Notes what the person just changed in the team's data, with the time, so that it can be sent and compared with what others change. */
  private async noteEdits(packs: readonly sharing.PackId[] = sharing.PACK_IDS): Promise<number> {
    const e = this.requireEngine(), state = await this.relayStateRead(), signed = this.signedGrid(state); let n = 0;
    if (this.demo || !state.epochs.length || !signed || !gridPublisher(signed, this.identity.userId)) return 0;
    if (packs.includes("book")) await sharing.importedOverShared(e);
    for (const p of packs) {
      const a = await team.agreed(e, p, state); if (!a) continue;
      const { known, list } = await team.unnoted(e, p, a); if (!list.length) continue;
      n += list.length; await this.storeEdits(p, team.asEdits(p, known, list, await this.who()));
    }
    if (n) this.dirty = true;
    return n;
  }
  private async storeEdits(p: sharing.PackId, list: readonly merge.Edit[], e = this.requireEngine()) {
    const keys = list.map(x => `(${x.part},${sqlText(x.key)})`);
    for (let i = 0; i < keys.length; i += 500) await e.conn.query(`DELETE FROM shared_edits WHERE pack=${sqlText(p)} AND kind='kept' AND (part,row_key) IN (${keys.slice(i, i + 500).join(",")})`);
    await team.saveEdits(e, list, this.clockAhead === null);
  }
  /**
   * Rule 7: before a pack is received or sent, this vault must hold what the notes say. A row that is there without a note was added by a command
   * that is not an edit of shared data (credit notes can bring a new item): it is noted now, with the time of the vault's last change. A row
   * that is missing without a note was not deleted by anyone: the pack waits, and Home says so, until the person decides.
   */
  private readonly missing = new Map<sharing.PackId, merge.Change[]>();
  private async settleOwn(p: sharing.PackId, a: team.Agreed) {
    const e = this.requireEngine(), { known, list } = await team.unnoted(e, p, a), gone = a.merged ? list.filter(c => !c.after.length) : [], extra = list.filter(c => !gone.includes(c));
    if (extra.length) { const last = (await e.conn.query("SELECT occurred_at FROM audit_log ORDER BY sequence DESC LIMIT 1")).toArray()[0]; await this.storeEdits(p, team.asEdits(p, known, extra, await this.who(Math.min(this.teamTime(), (Date.parse(String(last?.occurred_at)) || this.clock()) + (this.clockAhead ?? 0))))); this.dirty = true; }
    if (gone.length) this.missing.set(p, gone); else this.missing.delete(p);
  }
  /** What each pack's copy is after this session looked: the newest ('ok'), none on the server yet ('first'), only broken sends of this device
   *  since, up to that version (over), or not known or not usable, and then nothing may be sent ('wait'). */
  private readonly brought = new WeakMap<RelaySession, Map<sharing.PackId, Brought>>();
  /** Brings the packs a sending vault holds up to the team's newest version, with this person's own edits kept. */
  private async bring(session: RelaySession, view: RelayView | undefined, only?: sharing.PackId) {
    const done = this.brought.get(session) ?? new Map<sharing.PackId, Brought>(); this.brought.set(session, done);
    const packs = sharing.PACK_IDS.filter(p => session.heldPacks().includes(p) && (!only || p === only) && !done.has(p)), failed: sharing.PackId[] = []; let unreachable: unknown = null, full = false, early = false;
    if (!packs.length) return { done, failed, unreachable, full };
    const stop = (error: unknown) => { if (error instanceof DOMException && error.name === "AbortError") throw error; };
    let heads: NonNullable<Awaited<ReturnType<RelaySession["packHeadsNow"]>>>;
    try { const news = await session.packHeadsNow(); if (!news) throw new RelayError("NETWORK", msg("relay.http.sharingIsUnavailableYour")); heads = news; } catch (error) { stop(error); for (const p of packs) done.set(p, "wait"); return { done, failed, unreachable: error, full }; }
    await this.learnClock(session);
    for (const p of packs) {
      const head = heads.version(p); if (head === session.applied(p)) { done.set(p, head === "0" ? "first" : "ok"); continue; }
      if ((this.capacityRefused.get(p) ?? 0) > Date.now() - 3_600_000) { full = true; done.set(p, "wait"); continue; }
      done.set(p, "wait");
      const mine = async () => { try { return await session.packOwnOnly(p); } catch (error) { stop(error); return null; } };
      let got: Awaited<ReturnType<VaultService["receivePack"]>> = null, trouble: { error: unknown } | null = null, part = false;
      try { got = await this.receivePack(session, p); } catch (error) { stop(error); trouble = { error }; }
      if (!got) {
        const own = await mine(); if (own && "over" in own) { done.set(p, own); continue; }
        // A vault put back from a backup: this device's own sends that did arrive come in first, then it goes over the one that broke off.
        if (own) try { got = await this.receivePack(session, p, own.upTo); part = !!got; trouble = null; } catch (error) { stop(error); trouble = { error }; }
      }
      if (!got) { const error = trouble?.error; if (!trouble) continue; if (error instanceof RelayError && ["NETWORK", "LIMIT", "NOT_READY", "ROTATE", "CONFLICT"].includes(error.code)) { if (error.code !== "NOT_READY") unreachable = error; else early = true; } else failed.push(p); continue; }
      try { await this.takeIn(session, p, got, view); } catch (error) { if (error instanceof VaultError && error.code === "LICENCE") { this.capacityRefused.set(p, Date.now()); full = true; continue; } throw error; }
      this.capacityRefused.delete(p);
      if (session.applied(p) === head) done.set(p, "ok");
      else if (part) { const own = await mine(); if (own && "over" in own) done.set(p, own); }
    }
    this.accessCache = null; if (early || unreachable || !only) this.lookAgain(early || !!unreachable);
    return { done, failed, unreachable, full };
  }
  /** Rules 4 to 6: the team's newest copy goes into this vault with this person's unsent edits in it, and becomes the agreed one. */
  private async takeIn(session: RelaySession, p: sharing.PackId, { got, rows }: NonNullable<Awaited<ReturnType<VaultService["receivePack"]>>>, view: RelayView | undefined) {
    const e = this.requireEngine(), state = session.held(), held = await team.agreed(e, p, state);
    if (held) await this.settleOwn(p, held);
    const theirs = merge.open(p, rows), waiting = (await team.edits(e, p)).filter(x => !theirs.history.has(JSON.stringify([x.id, String(x.part), x.key, "0"])));
    // A vault from before this version that meets another person's full copy cannot tell what they deleted from what they never had, so
    // nothing of its own counts as deleted: its rows are additions, as on a computer that joins with data of its own.
    const base = held && (held.merged || !got.foreignFull) ? held : null, before = base ? merge.withEdits(p, base.copy, waiting) : await team.own(e, p), added: merge.Edit[] = [];
    if (!base) { const known = new Set(waiting.map(x => `${x.part} ${x.key}`)); added.push(...team.asEdits(p, theirs, merge.changes(p, theirs, before).filter(c => !c.before.length && !known.has(`${c.part} ${c.key}`) && !theirs.groups[c.part].get(c.key)?.mark), await this.who())); }
    const next = merge.withEdits(p, theirs, [...waiting, ...added]), lost = new Set((this.missing.get(p) ?? []).map(c => `${c.part} ${c.key}`)), list = merge.changes(p, before, next);
    const labels = new Map<string, string>((view?.devices ?? []).map((d: { userId: string; label: string }) => [d.userId, d.label])), named = (await e.conn.query("SELECT user_id,display_name FROM role_assignments")).toArray().find(r => String(r.user_id) === got.sender), name = named ? String(named.display_name) : labels.get(got.sender) ?? got.sender;
    const floors = p === "cost_floors" ? new Map([...(await team.agreed(e, "guards", state))?.copy.groups[0] ?? []].map(([k, g]) => [k, g.rows[0]?.[4] ?? null])) : undefined;
    await this.write("share.received", { actor: this.identity.userId, pack: p, version: got.version, from: got.sender }, async w => {
      const shown = list.length ? await sharing.applyRows(w, p, list, floors) : [], at = new Date().toISOString();
      await w.conn.query(`DELETE FROM shared_books WHERE pack=${sqlText(p)};INSERT INTO shared_books VALUES(${[p, got.version, got.sender, name.slice(0, 160), got.createdAt, at, "relay"].map(v => sqlText(v)).join(",")},${theirs.groups.reduce((n, g) => n + [...g.values()].reduce((m, x) => m + x.rows.length, 0), 0)},${sqlText(got.head.hash)},NULL);DELETE FROM shared_changes WHERE pack=${sqlText(p)}`);
      for (let i = 0; i < Math.min(shown.length, sharing.CHANGE_LIMIT); i += 500) await w.conn.query(`INSERT INTO shared_changes VALUES ${shown.slice(i, i + 500).map((c, j) => `(${sqlText(p)},${i + j + 1},${sqlText(c.key)},${c.before === null ? "NULL" : sqlText(c.before)},${c.after === null ? "NULL" : sqlText(c.after)})`).join(",")}`);
      await team.saveAgreed(w, p, { epoch: got.epoch, version: got.version, hash: got.head.hash, snapshotVersion: got.snapshot?.version ?? held?.snapshotVersion ?? got.version, snapshotAt: got.snapshot?.at ?? held?.snapshotAt ?? got.createdAt, deltas: got.steps.filter(x => x.kind === "delta").length + (got.snapshot ? 0 : held?.deltas ?? 0) }, rows, held?.rows);
      await w.conn.query(`DELETE FROM shared_edits WHERE pack=${sqlText(p)}`); await team.saveEdits(w, [...waiting.filter(x => x.kind !== "kept"), ...added]);
      // What still differs is no edit of this person: an item the team removed that sales lines here still use, for example.
      const rest = merge.changes(p, next, await team.own(w, p)).filter(c => !lost.has(`${c.part} ${c.key}`));
      await team.saveEdits(w, rest.map(c => ({ pack: p, id: crypto.randomUUID(), part: c.part, key: c.key, at: 0, seen: 0, user: "", name: "", kind: "kept" as const, before: c.before, after: c.after, bulk: false })));
      if (list.length && (p === "items" || p === "customers")) {
        if (p === "items") { const used = await capUsage(w, new Set(), null); if (!fitsLicenceCapacity(this.tier, used.products, BigInt(0))) throw new VaultError("LICENCE", msg("share.overCapacity", { tier: msg(`tier.${this.tier}` as import("../i18n/core").MessageKey) })); }
        if (Number((await w.conn.query("SELECT count(*) AS n FROM (SELECT 1 FROM sales_lines LIMIT 1)")).toArray()[0].n)) await this.financialBody(w);
      } else if (list.length) await w.conn.query("UPDATE vault_meta SET pricing_revision=pricing_revision+1 WHERE id=1");
    }, list.length > 0); // a copy that says what this vault has already changes nothing
    if (got.waitingSince !== null && got.waitingSince >= this.followingSince) this.appliedTimes.add(Date.now() - got.waitingSince);
    await session.packMarkApplied(p, got.version, got.head);
    if (added.length) await this.sharedChanged(false);
  }
  /** Called after a write that changes data a shared pack carries (dispatch, and the folder pickup's own import). */
  async sharedChanged(note = true) {
    if (!this.engine || this.demo) return;
    if (note && !this.noted && await this.noteEdits() && !this.oneSave) await this.save();
    this.noted = false;
    const state = await this.relayStateRead(), signed = this.signedGrid(state);
    if (!state.epochs.length || !signed || !gridPublisher(signed, this.identity.userId)) return;
    const now = Date.now(); this.unsentSince ||= now; this.editedAt ||= now;
    // On a very large vault a send takes seconds, and the vault does nothing else meanwhile: it may use a quarter of the time.
    const gap = Math.max(VaultService.AUTO_PUBLISH_GAP_MS, this.publishTook * 4);
    this.publishDueAt = Math.max(Math.min(now + VaultService.AUTO_PUBLISH_QUIET_MS, this.unsentSince + gap), this.lastAutoPublish + gap);
    this.publishHook?.(this.publishDueAt);
  }
  /** PR 1.4: the page is being hidden, so a waiting edit is sent now instead of a few seconds later. */
  flushSoon() {
    this.cloud()?.soon(false);
    if (this.engine && this.publishDueAt > Date.now()) { this.publishDueAt = Date.now(); this.publishHook?.(this.publishDueAt); }
    return { ok: true };
  }
  /**
   * PR 1.4: after an unlock, an edit that did not reach the team before the app was closed is sent, as if it had just been made. Only a
   * difference from the team's copy this vault last agreed on counts. A vault that holds no such copy has nothing unsent by that alone:
   * otherwise a second publisher's empty or older vault would change the team's data just by being opened. The one exception is the device that signed the newest keys: sending every pack under them is its job,
   * and it finishes that here if it was closed in between.
   */
  async findUnsent(): Promise<boolean> {
    if (!this.engine || this.demo || !this.licence.claims || !this.licence.writable || this.licence.tier === "starter" || this.publishDueAt) return false;
    const e = this.engine, state = await this.relayStateRead(), signed = this.signedGrid(state);
    if (!state.epochs.length || !signed || !gridPublisher(signed, this.identity.userId)) return false;
    const clean = !this.dirty;
    for (const p of sharing.PACK_IDS) { const a = await team.agreed(e, p, state); if (a) await this.settleOwn(p, a); }
    // What was noted is saved now: left open, it would refuse the next change, the one that takes in or sends the team's data among them.
    if (clean && this.dirty && !this.oneSave) await this.save().catch(() => undefined);
    const newest = state.epochs.at(-1)!.epoch, sent = (await e.conn.query("SELECT pack,version,epoch FROM shared_published")).toArray();
    const owes = newest.signerDevice === state.identity?.device.deviceId && Object.keys(state.epochs.at(-1)!.packs ?? {}).some(p => (sharing.PACK_IDS as readonly string[]).includes(p) && !sent.some(r => String(r.pack) === p && String(r.epoch) === newest.id));
    // Also a month that was closed, or a document that was shared, just before the app went away (6.3 and 6.4).
    const waits = Number((await e.conn.query("SELECT (SELECT count(*) FROM closed_months WHERE state='waiting')+(SELECT count(*) FROM shared_documents WHERE state<>'team') AS n")).toArray()[0].n) > 0;
    if (owes || waits || Number((await e.conn.query("SELECT count(*) AS n FROM shared_edits WHERE kind<>'kept'")).toArray()[0].n)) { await this.sharedChanged(false); return true; }
    return false;
  }
  /**
   * PR 1.4: locking sends a waiting edit first, for at most LOCK_SEND_MS of network time. The screen is locked before this runs. What
   * does not get through is found again at the next unlock (findUnsent), so a failure here is not an error.
   */
  private async sendBeforeLock() {
    if (!this.engine || this.demo || !(this.publishDueAt || this.republishAt)) return;
    const stop = new AbortController(), timer = setTimeout(() => stop.abort(), VaultService.LOCK_SEND_MS);
    this.quiet = true;
    try { const session = await this.relaySession(stop.signal); await session.sync(); if (session.isPublisher()) { await this.publishAll(session, false, true); await this.workOutTerms(); await this.wholeTurn(session, "supplier"); if (months.owes(await months.list(this.requireEngine()))) await this.wholeTurn(session, "results"); await this.docsTurn(session); }
      this.publishDueAt = 0; this.unsentSince = 0; this.republishAt = 0; } // it is out: nothing waits any more (PR 4.7 asks)
    catch { /* sent after the next unlock */ }
    finally { clearTimeout(timer); this.quiet = false; }
  }
  /**
   * PR 1.4: several changes made in one go are committed one by one but written to disk once, at the end. Every save writes the
   * whole vault, and a send or receive makes several changes for each pack. If the app closes in between, the server's signed
   * chain is ahead of this vault, which it already handles: the next send goes in full and the next receive applies again.
   */
  private oneSave = false;
  private async withOneSave<T>(work: () => Promise<T>): Promise<T> {
    if (this.oneSave || this.dirty) return work();
    this.oneSave = true;
    try { return await work(); }
    finally { this.oneSave = false; if (this.engine && this.dirty) await this.save(); }
  }
  /** For the browser gate and tests: when the pending automatic publish may go out (0 when none is pending). */
  autoPublishDue() { return this.publishDueAt; }
  private ringHook: (() => void) | null = null;
  /** The worker passes how to queue an immediate sync when the doorbell rings. */
  onRelayRing(hook: () => void) { this.ringHook = hook; }
  private lookTimer: ReturnType<typeof setTimeout> | null = null;
  private lookTries = 0;
  /**
   * PR 3.4: a version is announced before its data is uploaded, so a device that answers the doorbell at once can find the data missing. It
   * looks again after 2 seconds, then 4, 8 and so on up to a minute: with the doorbell open its own check comes only every ten minutes.
   * PR 3.5: the same after a request that failed, so that one lost request does not cost ten minutes either.
   */
  private lookAgain(early: boolean) {
    if (this.lookTimer) clearTimeout(this.lookTimer); this.lookTimer = null;
    if (!early || !this.ringHook) { this.lookTries = 0; return; }
    this.lookTimer = setTimeout(() => { this.lookTimer = null; this.ringHook?.(); }, Math.min(60_000, 2_000 * 2 ** this.lookTries)); this.lookTries++;
  }
  private stopBell() { this.bell?.door.stop(); this.bell = null; this.bellToken = null; }
  /** Returns true when the sync applied newer shared data or changed what the inbox shows, so the page refreshes. */
  async relayBackground(ring = false): Promise<boolean> {
    if (!this.engine || this.demo || !this.licence.claims || !this.licence.writable || this.licence.tier === "starter") { this.stopBell(); return false; }
    const state = await this.relayStateRead();
    // PR 4.4a: a vault that came from another computer is set up again, for this one.
    const device = this.licence.claims.device, moved = !!device && !!state.identity && state.identity.device.deviceId !== device;
    if (this.relayOn && (!state.identity || !state.epochs.length || moved)) {
      // Not set up or not joined yet: register (every five minutes while the server refuses, as for a device not yet
      // approved) and join once the Owner's device has published keys for this one (every minute).
      if (!ring && Date.now() - this.lastBackground < (state.identity ? 55_000 : 300_000)) return false;
      this.lastBackground = Date.now(); this.quiet = true;
      try { return !!((await this.relay({ id: "auto", action: "relayAuto", data: {} } as never, new AbortController().signal)) as RelayView).joined; }
      catch { return false; } finally { this.quiet = false; }
    }
    if (!state.epochs.length || !state.identity) { this.stopBell(); return false; }
    // A grid Owner's device looks for new or removed devices every minute, even with the doorbell open: no ring announces them.
    // A change an Owner confirmed goes out from any joined device of theirs, whether or not the page turned automatic joining on.
    const owner = (this.relayOn || !!state.gridChanges?.length) && !!this.signedGrid(state)?.people.some(p => p.userId === this.identity.userId && p.role === "owner");
    // With the doorbell joined, a slow safety poll is enough; without it, every minute.
    // An automatic publish that is due runs on this tick, whatever the poll interval.
    const publishDue = this.publishDueAt > 0 && Date.now() >= this.publishDueAt, signedNow = this.signedGrid(state);
    // PR 1.4: a publisher's device also looks every minute, because a request for a fresh copy rings no doorbell.
    const watches = owner || (!!signedNow && gridPublisher(signedNow, this.identity.userId));
    if (!ring && !publishDue && Date.now() - this.lastBackground < (this.bell?.door.open() && !watches ? 595_000 : 55_000)) return false;
    this.lastBackground = Date.now();
    const seen = async () => JSON.stringify((await this.requireEngine().conn.query("SELECT pack,version FROM shared_books ORDER BY pack")).toArray().map(r => [String(r.pack), String(r.version)]));
    const before = await seen(), head = state.head?.sequence ?? "0";
    this.quiet = true;
    try {
      if (!ring) { await this.workOutResults().catch(() => undefined); await this.workOutTerms().catch(() => undefined); } // tried again a minute later
      const session = await this.relaySession(new AbortController().signal);
      // Its key may not have reached the server the first time; until it does, nobody can let this computer in.
      if (this.relayOn && state.retired.length && !(await session.view()).registered) await session.register();
      const view = await session.sync();
      await this.mirrorGrid(session, view);
      let published = false;
      if (!session.isPublisher()) this.publishDueAt = 0;
      await this.receiveAll(session, view, true);
      if (!session.isPublisher()) { /* nothing to send */ }
      else if (publishDue) {
        this.publishDueAt = 0; this.unsentSince = 0; this.lastAutoPublish = Date.now();
        published = await this.publishAll(session, false, true).then(r => r.published.length > 0, () => false);
        this.publishTook = Date.now() - this.lastAutoPublish;
      }
      else if (this.republishAt && Date.now() >= this.republishAt) await this.publishAll(session, false, true).catch(() => undefined);
      if (owner && session.isPublisher() && await this.renewKeys(session, view)) published = true;
      if (await this.wholesTurn(session).catch(() => false)) published = true;
      // Last, and never in the way: a fresh copy that cannot be sent must not hold up a role change or a removal.
      if (session.isPublisher() && await this.answerResends(session).catch(() => false)) published = true;
      // PR 3.4: the team can see that new changes will arrive. A miss is made up a minute later.
      if (session.isPublisher()) await session.server.sender?.(true).catch(() => undefined);
      this.relayListen(session);
      return published || before !== await seen() || ((await this.relayStateRead()).head?.sequence ?? "0") !== head;
    } catch (error) { if (owner && state.gridChanges?.length) this.changesWait = notSent(error); if (this.engine) this.lookAgain(true); return false; }
    finally { this.quiet = false; }
  }
  /**
   * A grid Owner's device publishes new keys by itself: at once for confirmed role changes and sharing choices (PR 1.2), and
   * for a changed roster at most every five minutes, with back-off (part 2b). A change that cannot go out yet stays in the
   * list, with the reason Team and roles shows, and is tried again on every tick: until the new grid is on the server, a
   * person whose role was lowered can still open what they could before, and the Owner must be able to see that.
   */
  private async renewKeys(session: RelaySession, view: RelayView): Promise<boolean> {
    const signed = session.grid(); if (!signed) return false;
    const state = await this.relayStateRead(), list = state.gridChanges ?? [], sorted = readyChanges(list, new Map(view.devices.map(d => [d.userId, { access: d.role as RelayRole }])));
    // An edit about someone who is on the roster but not in the signed grid yet is not "already so": it goes out with their first grid.
    const joining = sorted.ready.some(c => "userId" in c && !signed.people.some(p => p.userId === c.userId));
    const same = !joining && this.signedHash(applyChanges(signed, sorted.ready)) === this.signedHash(applyChanges(signed, []));
    // Already so in the newest signed grid (another Owner made the same change, or it was undone): nothing to send.
    if (same && sorted.ready.length) await this.gridChangesDone(sorted.ready);
    this.changesWait = sorted.access.length ? "access" : null;
    // PR 5.1a: a computer that is out of the workspace does not wait for the next turn, nor for longer after each failure.
    const gone = (state.epochs.at(-1)?.epoch.members ?? []).some(m => !view.devices.some(d => d.deviceId === m.deviceId));
    if (same && !gone && Date.now() < this.autoRotateAt) return false;
    let defaulted: string[] = [];
    const build: GridFor = (users, previous, roster) => { const next = this.ownerGrid(users, previous, roster, same ? [] : sorted.ready, earlierRole(state.epochs)); defaulted = next.defaulted; return next.grid; };
    try {
      if (!await session.autoRotate(build, !same, state.confirmed ?? [])) { if (!same) this.changesWait = session.waiting ?? "sending"; this.keysWait = session.waiting; return false; }
      this.keysWait = null;
      this.autoRotateAt = Date.now() + 300_000; this.autoRotateWait = RENEW_AGAIN_MS;
      await this.gridChangesDone(same ? [] : sorted.ready, defaulted);
      if (state.confirmed?.length) await this.gridStateWrite("sharing.devices_added", s => { const left = (s.confirmed ?? []).filter(c => !s.epochs.at(-1)?.epoch.members.some(m => m.deviceId === c.deviceId)); if (left.length) s.confirmed = left; else delete s.confirmed; });
      await this.mirrorGrid(session, await session.view());
      await this.publishAll(session, true).catch(() => undefined);
      return true;
    } catch (error) {
      this.keysWait = notSent(error);
      if (!same) this.changesWait = notSent(error);
      // One request that got lost must not keep somebody who was just approved waiting for minutes: again after ten seconds, then 30, 90 and so on.
      this.renewAgain(this.autoRotateWait); this.autoRotateAt = same ? Date.now() + this.autoRotateWait : 0; this.autoRotateWait = Math.min(this.autoRotateWait * 3, 3_600_000);
      return false;
    }
  }
  private renewTimer: ReturnType<typeof setTimeout> | null = null;
  private renewAgain(ms: number) {
    if (this.renewTimer) clearTimeout(this.renewTimer); this.renewTimer = null;
    if (this.ringHook) this.renewTimer = setTimeout(() => { this.renewTimer = null; this.ringHook?.(); }, ms + 50);
  }
  /** PR 1.2: why confirmed changes have not gone out yet. Kept in memory; every try works it out again. */
  private changesWait: "sending" | "device" | "lost" | "access" | "offline" | null = null;
  /** PR 5.1a: why new keys could not be made after someone left or a computer joined, for the People page. */
  private keysWait: "sending" | "device" | "lost" | "offline" | null = null;
  private changesHook: (() => void) | null = null;
  /** The worker passes how to queue a sync soon after a confirmed change, so several quick ones go out as one signed grid. */
  onGridChange(hook: () => void) { this.changesHook = hook; }
  /** Join the channels of the packs this device holds; a new epoch rejoins, because the server checks the key at join. */
  private watchBell(session: RelaySession, epoch: string) {
    if (this.bell && this.bell.epoch !== epoch) this.stopBell();
    const deviceId = this.licence.claims?.device ?? "";
    if (!this.bell) {
      const token = async () => {
        if (!this.bellToken || this.bellToken.until < Date.now() + 120_000) {
          const t = await relayHttp(deviceId, new AbortController().signal).token!();
          this.bellToken = { value: t, until: Date.parse(t.expiresAt) || Date.now() + 300_000 };
        }
        return this.bellToken.value;
      };
      this.bell = { epoch, door: doorbell(this.identity.tenantId, token, () => this.ringHook?.()) };
    }
    this.bell.door.watch(session.heldPacks());
  }
  async relayLocal(){
    const deviceId=this.licence.claims?.device??'',rows=(await this.requireEngine().conn.query('SELECT payload FROM relay_state WHERE id=1')).toArray();
    let identity=false,pending=false,lastSyncedAt:string|null=null;
    try{const state=rows.length?JSON.parse(String(rows[0].payload)) as RelayState:null;identity=!!state?.identity&&state.identity.device.deviceId===deviceId;
      if(identity){pending=!!state!.pending||!!state!.pendingEpoch;lastSyncedAt=typeof state!.lastSyncedAt==='string'?state!.lastSyncedAt:null;}}catch{identity=false;}
    // S4: the doorbell's state (joined channels, rings), for the sync status and for diagnosing a socket that never joins.
    return {identity,pending,lastSyncedAt,live:this.bell?.door.state()??null};
  }
  /** PR 3.4: who the last shared change came from and when it was sent, while nobody who sends has RebateHQ open. Null when someone does, when this vault does not receive, and when it is not known. */
  async senderState():Promise<{name:string;at:string}|null>{
    if(!(await this.receivingPacks()))return null;
    const cost=(await this.access()).caps.includes('cost'),last=(await this.requireEngine().conn.query("SELECT pack,publisher_name,published_at FROM shared_books WHERE via='relay' ORDER BY published_at DESC")).toArray()
      .find(r=>sharing.PACK_IDS.includes(String(r.pack) as sharing.PackId)&&(cost||!sharing.PACKS[String(r.pack) as sharing.PackId].cost));
    if(!last)return null;
    if(Date.now()-this.senderAsked.at>=VaultService.SENDER_ASK_MS){
      this.senderAsked={at:Date.now(),open:null};
      try{this.senderAsked.open=(await (await this.relaySession(new AbortController().signal)).server.sender!(false)).open;}catch{/* offline, or no licence: not known */}
    }
    return this.senderAsked.open===false?{name:String(last.publisher_name),at:String(last.published_at)}:null;
  }
  /** PR 3.3: how sharing is doing on this device: live or checking every minute, the last change received and from whom, and how long changes take. Local reads only. */
  async shareHealth(){
    const state=await this.relayStateRead(),cost=(await this.access()).caps.includes('cost');
    const books=(await this.requireEngine().conn.query("SELECT pack,publisher_name,received_at FROM shared_books WHERE via='relay' ORDER BY received_at DESC,pack")).toArray()
      .map(r=>({pack:String(r.pack) as sharing.PackId,name:String(r.publisher_name),at:String(r.received_at)})).filter(b=>sharing.PACK_IDS.includes(b.pack)&&(cost||!sharing.PACKS[b.pack].cost));
    // Packs of one change arrive a moment apart.
    const newest=books[0],last=newest?{name:newest.name,at:newest.at,packs:books.filter(b=>b.name===newest.name&&Date.parse(newest.at)-Date.parse(b.at)<60_000).map(b=>b.pack)}:null;
    const mode:'off'|'live'|'checking'=!state.identity||!state.epochs.length?'off':this.bell?.door.state().joined.length?'live':'checking';
    return {mode,last,sent:this.sentTimes.summary(),applied:this.appliedTimes.summary()};
  }
  async relay(request:Extract<import('./protocol').Request,{action:`relay${string}`}>,signal:AbortSignal){
    // Set before anything can fail: one failed set-up call (a network blip, a 429) must not turn automation off until reload.
    if(request.action==='relayAuto')this.relayOn=true;
    const session=await this.relaySession(signal);
    const result=await this.relayAction(session,request);
    await this.mirrorGrid(session,result as RelayView);
    // Team sharing S3: a key rotation by a publisher re-publishes every pack under the new keys (so nobody removed can
    // read what follows, and new holders can read it); a sync or join on a receiving seat applies newer packs.
    if(request.action==='relayRotate'&&session.isPublisher())await this.publishAll(session,true);
    if((request.action==='relaySync'||request.action==='relayJoin'||(request.action==='relayAuto'&&(result as RelayView).joined)))await this.receiveAll(session,result as RelayView);
    // 6.1 and 6.2: the whole copies follow the data; what goes wrong with them alone is tried again by the next look, and never fails this action.
    await this.wholesTurn(session).catch(error=>{if(error instanceof DOMException&&error.name==='AbortError')throw error;});
    // S4: a device that has just opened, joined, synced or rotated listens at once. Waiting for the first background
    // poll left up to two minutes in which a publish could only arrive by polling (CI runs 238 to 247 of PR #37).
    this.relayListen(session);
    return result;
  }
  /** Join the doorbell for this session's packs when the device has joined sharing and may write; never throws. */
  private relayListen(session: RelaySession) {
    try {
      if (!this.engine || !this.licence.writable || this.licence.tier === "starter" || !session.heldPacks().length) return;
      void this.relayStateRead().then(state => { if (state.epochs.length && state.identity) this.watchBell(session, state.epochs.at(-1)?.epoch.id ?? ""); }).catch(() => undefined);
    } catch { /* the poll still delivers */ }
  }
  private async relaySession(signal:AbortSignal){
    this.licence.assert();if(this.licence.tier==='starter')throw new VaultError('LICENCE',msg("vault.workspaceSharingRequiresProfessional"));
    const deviceId=this.licence.claims?.device??'';
    if(!/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(deviceId))throw new VaultError('LICENCE',msg("vault.reconnectToVerifyThis"));
    const rows=(await this.requireEngine().conn.query('SELECT payload FROM relay_state WHERE id=1')).toArray();
    const state:RelayState=rows.length?JSON.parse(String(rows[0].payload)):emptyRelay();
    return new RelaySession({...this.identity,deviceId},state,relayHttp(deviceId,signal),this.relaySaver(),signal);
  }
  /** How a sharing session is saved into this vault. */
  private relaySaver(){
    return async(session:RelayState,stage:string)=>{
      // PR 1.2: the waiting changes belong to the vault, not to the session, which works on the copy it was opened with. Before,
      // a session that went on saving after a key publication (publishing the packs) put the draft just signed back in place.
      const own=await this.relayStateRead(),value:RelayState={...session};
      for(const field of ['gridDraft','gridDraftBase','gridChanges','gridDefaulted','confirmed'] as const){delete value[field];if(own[field]!==undefined)Object.assign(value,{[field]:own[field]});}
      await this.write('relay.'+stage,{actor:this.identity.userId},async e=>{await e.conn.query(`INSERT INTO relay_state VALUES(1,${sqlText(JSON.stringify(value))}) ON CONFLICT(id) DO UPDATE SET payload=excluded.payload`);},false);
    };
  }
  /**
   * Publish the packs this device holds (a publisher only). Team sharing S4b (SHARING_DESIGN.md section 5):
   * - after a key rotation every pack goes out as a full snapshot, under the new keys. The epoch of each publish is
   *   recorded, so if that re-publish failed, the next publish still sends full copies of every pack;
   * - otherwise only packs that changed are sent, so a change to cost alone reaches no device without cost;
   * - a changed pack goes out as a delta (rows changed, keys removed) unless a snapshot is due: no earlier publish here,
   *   a week or 50 deltas since the last snapshot, more than a quarter of the pack changed, or another publisher went in
   *   between (the relay session checks the server's head);
   * - when nothing changed at all, Publish now sends a fresh full copy of every pack, which is how a seat whose copy
   *   failed recovers.
   * The publisher's record is written only once the version and all its chunks are on the server.
   */
  /** `auto` (simple sharing, part 2a): send nothing when nothing changed, instead of Publish now's fresh full copy. */
  private async publishAll(session:RelaySession,rotated:boolean,auto=false,only?:sharing.PackId){
    try {
      const r = await this.withOneSave(() => this.publishAllOnce(session, rotated, auto, only));
      if (!only) { if (this.editedAt && r.published.length) this.sentTimes.add(Date.now() - this.editedAt); this.editedAt = 0; }
      // A pack that had to wait keeps its edits and is tried again, as after a failed send.
      if (r.waiting && Number((await this.requireEngine().conn.query("SELECT count(*) AS n FROM shared_edits WHERE kind<>'kept'")).toArray()[0].n) + (rotated ? 1 : 0)) { this.republishAt = Date.now() + this.republishWait; this.republishWait = Math.min(this.republishWait * 2, 3_600_000); return r; }
      this.republishAt = 0; this.republishWait = 60_000; return r;
    }
    catch (error) {
      if (!(error instanceof DOMException && error.name === "AbortError")) { this.republishAt = Date.now() + this.republishWait; this.republishWait = Math.min(this.republishWait * 2, 3_600_000); }
      throw error;
    }
  }
  /**
   * PR 1.4: requests from receiving devices whose copy of a pack failed its checks. The device that signed the failed version sends
   * that pack in full, once for all who asked, unless a full copy went out since. Decided requests are remembered until the
   * vault locks; after that the server's chain gives the same answer again.
   */
  private readonly resendDone = new Set<string>();
  private readonly resendAt = new Map<sharing.PackId|SnapshotId, number>();
  private async answerResends(session:RelaySession):Promise<boolean>{
    let sent=false;
    for(const r of session.resends()){
      if(this.resendDone.has(r.id)||!session.heldPacks().includes(r.pack))continue;
      const must=await session.mustResend(r);if(must==='later')continue;if(!must){this.resendDone.add(r.id);continue;}
      if(Date.now()-(this.resendAt.get(r.pack)??0)<VaultService.RESEND_GAP_MS)continue;
      if(r.pack===DOCS)await this.docsTurn(session,true);else if(isWhole(r.pack))await this.wholeTurn(session,r.pack,true);else await this.publishAll(session,true,false,r.pack);
      this.resendAt.set(r.pack,Date.now());this.resendDone.add(r.id);sent=true;
    }
    return sent;
  }
  // ---- PR 6.1 and 6.2: data sets of the team that travel as one whole copy, never merged; the rules on whose goes out are in team-whole.ts. ----
  /** Nobody waits for a scan: it runs once the app has not been used for this long, or uses what the screens have already worked out. */
  static readonly RESULTS_IDLE_MS = 20_000;
  /** The state of the vault, and the day, for which the results were last found to be up to date. */
  private resultsLooked = "";
  /** Works out this person's own results again when something they rest on has changed. Only on a computer that sends, and never on one that is behind. */
  private async workOutResults(): Promise<void> {
    const e = this.requireEngine(), state = await this.relayStateRead(), signed = this.signedGrid(state), look = [this.dataVersion, monitoringWindow().to].join("|");
    if (look === this.resultsLooked || this.derivedStale || !signed || !gridPublisher(signed, this.identity.userId) || !state.epochs.at(-1)?.packs?.results || await this.cloudBehind()) return;
    const old = await whole.ownCopy(e, "results"), sent = await whole.teamCopy(e, "results"), me = this.wholeMe(state);
    // Someone who removed all their sales says so with an empty copy, but only over a copy of their own.
    if (!await outcome.hasSales(e) && !(sent && whole.isMine(sent, me, me.devices))) { if (old) await this.write("results.removed", {}, async w => { await w.conn.query(whole.clearOwn("results")); }, false); this.resultsLooked = [this.dataVersion, monitoringWindow().to].join("|"); return; }
    const currency = await workspaceCurrency(e), print = await outcome.fingerprint(e, "full", currency);
    if (old?.fingerprint === print) { this.resultsLooked = look; return; }
    const window = monitoringWindow(), key = (from: string, to: string) => ["true", from, to].join("|"), cache = this.leakCache;
    const ready = cache?.engine === e && cache.version === this.dataVersion && cache.results.has(key("", "")) && cache.results.has(key(window.from, window.to));
    if (!ready && Date.now() - this.lastActive < VaultService.RESULTS_IDLE_MS) return;
    const recent = await this.leakFor(window), all = await this.leakResult(), margin = await waterfall(e), sales = (await listSources(e)).filter(s => s.role === "sales_history"), who = await this.who(), at = new Date().toISOString();
    const days = (await e.conn.query("SELECT strftime(min(sale_date),'%Y-%m-%d') AS a, strftime(max(sale_date),'%Y-%m-%d') AS b FROM sales_lines")).toArray()[0], day = (v: unknown) => v === null || v === undefined ? null : String(v);
    const results = buildResults({ by: { userId: me.userId, deviceId: me.deviceId, name: who.name || msg("role.owner") }, at, currency, sample: await this.isSample(e), rejected: sales.reduce((n, s) => n + Number(s.rowsRejected), 0), skipped: sales.reduce((n, s) => n + Number(s.rowsSkipped), 0),
      recent: { leaks: recent, range: { from: window.from, to: window.to } }, all: { leaks: all, range: { from: day(days.a), to: day(days.b) } }, margin });
    await this.write("results.worked_out", { findings: String(results.all.findings.length), sample: String(results.sample) }, async w => { await w.conn.query(whole.saveOwn("results", { data: results, at, fingerprint: print, over: old?.over ?? null })); }, false);
    this.resultsLooked = [this.dataVersion, monitoringWindow().to].join("|");
  }
  private termsLooked = -1;
  /** 6.2: takes this person's supplier claims and rebate agreements out of their tables again when something in them changed. It is quick, so a payment
   *  goes out like a price and does not wait for a pause. Only on a computer that sends, and never on one that is behind. */
  private async workOutTerms(): Promise<void> {
    const e = this.requireEngine(), state = await this.relayStateRead(), signed = this.signedGrid(state), look = this.dataVersion;
    if (look === this.termsLooked || !signed || !gridPublisher(signed, this.identity.userId) || !state.epochs.at(-1)?.packs?.supplier || await this.cloudBehind()) return;
    const old = await whole.ownCopy(e, "supplier"), sent = await whole.teamCopy(e, "supplier"), me = this.wholeMe(state);
    // Someone who removed all of theirs says so with an empty copy, but only over a copy of their own.
    if (!await terms.hasTerms(e) && !(sent && whole.isMine(sent, me, me.devices))) { if (old) await this.write("claims.removed", {}, async w => { await w.conn.query(whole.clearOwn("supplier")); }, false); this.termsLooked = this.dataVersion; return; }
    const currency = await workspaceCurrency(e), print = await terms.fingerprint(e, "full", currency);
    if (old?.fingerprint === print) { this.termsLooked = look; return; }
    const at = new Date().toISOString(), data = await terms.buildTerms(e, { userId: me.userId, deviceId: me.deviceId, name: (await this.who()).name || msg("role.owner") }, at, currency);
    await this.write("claims.worked_out", { claims: String(data.claims.length), programs: String(data.programs.length) }, async w => { await w.conn.query(whole.saveOwn("supplier", { data, at, fingerprint: print, over: old?.over ?? null })); }, false);
    this.termsLooked = this.dataVersion;
  }
  private wholeMe(state: Readonly<RelayState>) { return { userId: this.identity.userId, deviceId: state.identity?.device.deviceId ?? "", devices: (state.epochs.at(-1)?.epoch.members ?? []).map(m => m.deviceId) }; }
  /** After a sync: each data set in turn. What goes wrong with one does not hold up the others; it is told once they had theirs. */
  private async wholesTurn(session: RelaySession): Promise<boolean> {
    let changed = false, trouble: unknown = null;
    for (const pack of WHOLE_IDS) try { if (await this.wholeTurn(session, pack)) changed = true; } catch (error) { if (error instanceof DOMException && error.name === "AbortError") throw error; trouble ??= error; }
    try { if (await this.docsTurn(session)) changed = true; } catch (error) { if (error instanceof DOMException && error.name === "AbortError") throw error; trouble ??= error; }
    if (trouble && !changed) throw trouble; return changed;
  }
  /** Takes in a newer copy and sends this person's when they owe the team one. Returns whether anything changed. */
  private wholeTurn(session: RelaySession, pack: WholeId, again = false) { return this.withOneSave(() => this.wholeTurnOnce(session, pack, again)); }
  private async wholeTurnOnce<K extends WholeId>(session: RelaySession, pack: K, again: boolean): Promise<boolean> {
    const e = this.requireEngine(), closing = pack === "results"; let changed = false, over: { version: string; hash: string } | null = null, held = closing ? await months.list(e) : [];
    // A role that no longer receives them loses the copy, as with cost.
    if (!session.heldPacks().includes(pack)) {
      if (!held.length && !await whole.hasCopies(e, pack)) return false;
      await this.write("share.cost_removed", { actor: this.identity.userId, pack }, async w => { await w.conn.query(whole.clearCopies(pack) + (closing ? months.CLEAR : "")); }, false); session.packReset(pack); await session.packForget(); return true;
    }
    if (!session.isPublisher() && held.some(m => m.state === "waiting" || m.state === "lost")) { await this.write("months.dropped", { actor: this.identity.userId }, async w => { await w.conn.query(months.NO_SENDER); }, false); held = await months.list(e); changed = true; }
    if (!session.heads) return changed; // what the server has is not known now
    if (session.applied(pack) !== "0" && !await whole.teamCopy(e, pack)) session.packReset(pack); // noted as taken in, but not here: from the start
    if (!session.heads.walked(pack)) {
      const stop = (error: unknown) => { if (error instanceof DOMException && error.name === "AbortError") throw error; return error; };
      let got: Awaited<ReturnType<typeof session.wholeReceive<K>>> = null, trouble: unknown = null;
      try { got = await session.wholeReceive(pack); } catch (error) { trouble = stop(error); }
      if (!got && session.isPublisher()) {
        // Sends of this very computer that broke off can be read by nobody: it goes over exactly those (as for the other data sets).
        const own = await session.packOwnOnly(pack).catch(error => { stop(error); return null; });
        if (own && "over" in own) over = own.over;
        else if (own) try { got = await session.wholeReceive(pack, own.upTo); trouble = null; } catch (error) { trouble = stop(error); }
      }
      if (got) {
        const copy: whole.TeamCopy<K> = { data: got.data, at: new Date().toISOString(), version: got.version, epoch: got.epoch, sender: whole.vouchedBy(pack, { data: got.data, sender: got.sender }, await whole.teamCopy(e, pack)) }, head = got.head;
        // A colleague closed the month first: the review pack that went with the closing made here goes too, or the team would have two with other figures.
        const lost = closing ? months.beaten(held, got.closed) : [], unused = lost.length ? (await docs.list(e)).filter(d => d.state !== "leaving" && lost.some(m => months.isPackOf(m, d) && d.at === m.at) && !got!.closed.some(x => x.month.pack === d.id)) : [];
        await this.write("share.received", { actor: this.identity.userId, pack, version: got.version, from: got.sender }, async w => { await w.conn.query(whole.saveTeam(pack, copy) + (closing ? months.taken(held, got!.closed, got!.sender, copy.at, businessToday()) : "") + docs.remove(unused.filter(d => d.state === "waiting").map(d => d.id)) + unused.filter(d => d.state === "team").map(d => docs.setState(d.id, "leaving")).join("")); }, false);
        await session.packMarkApplied(pack, copy.version, head); changed = true; if (closing) held = await months.list(e);
      } else if (trouble && !over) {
        const code = trouble instanceof RelayError ? trouble.code : "";
        if (code === "NOT_READY") this.lookAgain(true); else if (!["NETWORK", "LIMIT", "ROTATE", "CONFLICT"].includes(code)) await session.requestResend(pack);
        return changed;
      }
    }
    if (!session.isPublisher() || await this.cloudBehind()) return changed;
    const state = session.held(), me = this.wholeMe(state), signer = state.epochs.at(-1)?.epoch.signerDevice === me.deviceId, mine = await whole.teamCopy(e, pack);
    // Only versions under keys this computer never had: the one that made the newest keys may start again, everyone else waits for it. It asks a
    // colleague who sends first, because their copy has the months that were closed (6.4) and an empty computer has not.
    if (!over && !mine && session.heads.version(pack) !== "0") {
      if (!signer) return changed; const tip = await session.packTip(pack);
      if (tip) { if (!await this.mayBeginAgain(session, pack, tip.version, true)) return changed; over = tip; }
    }
    const own = await whole.ownCopy(e, pack), o = whole.owed(pack, { team: mine, own, me, devices: me.devices, epoch: session.epochId() ?? "", signer, again });
    // 6.4: a closed month that the team does not have goes out with the results as they are. Never with a copy that carries this person's name under
    // somebody else's signature: signing that one would make it genuine.
    const adds = closing && months.owes(held), send = o?.send ?? (adds && mine && !(mine.data.by.userId === me.userId && mine.sender !== me.userId) ? mine.data : null);
    if (!send) return changed;
    const closed = closing ? months.all(held) : [], r = await session.wholePublish(pack, send, over, closed);
    await this.write("share.published", { actor: this.identity.userId, pack, version: r.version, kind: r.kind }, async w => { await w.conn.query(whole.saveTeam(pack, { data: send, at: new Date().toISOString(), version: r.version, epoch: r.epoch, sender: !o || o.why === "access" ? mine!.sender : me.userId }) + months.sent(closed)); }, false);
    await this.compactPack(session, pack, r.version);
    return true;
  }
  /** The team's copy of one data set and this person's own, whose the team's is, and whether this person can put theirs in its place. Names come from
   *  the team list, by the ID. Only an author whose own signature stands behind the copy may name themselves in it. */
  private async wholeState<K extends WholeId>(pack: K) {
    const e = this.requireEngine(), state = await this.relayStateRead(), signed = this.signedGrid(state), sends = !!signed && gridPublisher(signed, this.identity.userId), me = this.wholeMe(state);
    const got = this.licence.tier === "starter" ? null : await whole.teamCopy(e, pack), own = await whole.ownCopy(e, pack), mine = !!got && whole.isMine(got, me, me.devices);
    const names = await this.historyNames(), byId = got?.data.by.userId ?? "", signedIt = got?.sender === byId, by = names.get(byId) ?? (signedIt ? got!.data.by.name : msg("results.someone")), passedBy = got && !signedIt ? names.get(got.sender) ?? msg("results.someone") : null;
    // Offered only where it can do something: this person sends, has data of their own, and the team sees someone else's.
    return { got, sends, mine, by, passedBy, names, canUseMine: sends && !!own && !!got && !mine && !sameWhole(pack, own.data as WholeData[K], got.data as WholeData[K]), chosen: !!own && !!got && own.over === got.version && !mine };
  }
  // PR 6.3: the documents of the team. Several people add to them, so what a person did here is applied to the team's newest list (team-documents.ts).
  /** How long to wait for a colleague who has the documents this computer could not read, before a new list begins. */
  private startOverMs = 86_400_000;
  /** Whether a new list may follow versions this computer cannot open. Whoever sends to the team as well is asked for theirs first; without anybody to
   *  ask, or without an answer for a day, it may. `first`: with nobody to ask, only for the computer that made the newest keys (or that has a part). */
  private async mayBeginAgain(session: RelaySession, pack: SnapshotId, stuck: string, first: boolean): Promise<boolean> {
    const state = session.held();
    const grid = state.epochs.at(-1)?.epoch.v === "2" ? this.signedGrid(state) : null, alone = !grid?.people.some(p => p.userId !== this.identity.userId && gridPublisher(grid, p.userId)), asked = session.resends().filter(r => r.pack === pack && r.version === stuck && r.device === this.licence.claims?.device).map(r => Date.parse(r.at)).sort((a, b) => a - b)[0];
    if ((alone && first) || (asked && Date.now() - asked > this.startOverMs)) return true;
    await session.requestResend(pack); return false;
  }
  private docsTurn(session: RelaySession, again = false) { return this.withOneSave(() => this.docsTurnOnce(session, again)); }
  private async docsTurnOnce(session: RelaySession, again: boolean): Promise<boolean> {
    const e = this.requireEngine(), held = session.heldPacks() as readonly string[], note = (action: string, details: Record<string, string>, sql: string) => this.write(action, { actor: this.identity.userId, pack: DOCS, ...details }, async w => { if (sql) await w.conn.query(sql); }, false);
    let changed = false, over: { version: string; hash: string } | null = null, here = await docs.list(e);
    if (!held.includes(DOCS)) {
      if (!here.length && !await docs.head(e)) return false;
      await note("share.documents_removed", { documents: String(here.length) }, docs.CLEAR); session.packReset(DOCS); await session.packForget(); return true;
    }
    // A role that lost cost, results or contract prices keeps the quotes, and loses the reports at once, also those that waited here.
    if (!opensAll(held) && here.some(d => showsCost(d.kind))) { await note("share.cost_removed", {}, docs.remove(here.filter(d => showsCost(d.kind)).map(d => d.id)) + docs.PARTIAL); here = await docs.list(e); changed = true; }
    if (!session.isPublisher() && here.some(d => d.state !== "team")) { await note("share.documents_dropped", {}, docs.NO_SENDER); here = await docs.list(e); changed = true; }
    if (!session.heads) return changed;
    // Gone from this vault, or read when a part could not be opened that can be opened now: read again.
    { const h = await docs.head(e); if (session.applied(DOCS) !== "0" && (!h || (!h.whole && session.opensDocs(h.epoch)))) session.packReset(DOCS); }
    if (!session.heads.walked(DOCS)) {
      const stop = (error: unknown) => { if (error instanceof DOMException && error.name === "AbortError") throw error; return error; };
      let got: Awaited<ReturnType<RelaySession["docsReceive"]>> = null, trouble: unknown = null;
      try { got = await session.docsReceive(); } catch (error) { trouble = stop(error); }
      if (!got && session.isPublisher()) {
        const own = await session.packOwnOnly(DOCS).catch(error => { stop(error); return null; });
        if (own && "over" in own) over = own.over; else if (own) try { got = await session.docsReceive(own.upTo); trouble = null; } catch (error) { trouble = stop(error); }
      }
      if (got) {
        // Only with the list of what was taken back at hand, and complete: otherwise nothing is added again.
        const had = await docs.head(e), again = had && had.line.id !== got.line.id && session.isPublisher() && got.whole && got.line.gone.length < MAX_GONE ? { all: had.version === got.line.after, me: this.identity.userId, gone: got.line.gone } : null;
        await note("share.received", { version: got.version, from: got.sender, documents: String(got.data.length) }, docs.taken(here, got.data, got.sender, again) + docs.saveHead(got, new Date().toISOString())); await session.packMarkApplied(DOCS, got.version, got.head); changed = true; here = await docs.list(e);
      } else if (trouble && !over) {
        const code = trouble instanceof RelayError ? trouble.code : "";
        if (code === "NOT_READY") this.lookAgain(true); else if (!["NETWORK", "LIMIT", "ROTATE", "CONFLICT"].includes(code)) await session.requestResend(DOCS);
        return changed;
      }
    }
    if (!session.isPublisher() || await this.cloudBehind()) return changed;
    const state = session.held(), signer = state.epochs.at(-1)?.epoch.signerDevice === state.identity?.device.deviceId, mine = await docs.head(e), waits = here.some(d => d.state !== "team");
    const first = over || mine || !waits ? null : await session.packTip(DOCS);
    // No list here, or one with a part missing (this person became a sender a moment ago): sending it would take documents away from everyone. The
    // colleagues who send are asked for the whole one. With nobody to ask, or without an answer for a day, a new list begins; whoever has the old one adds theirs.
    let line = mine?.line ?? { id: crypto.randomUUID(), after: "0", gone: [] };
    if ((mine && !mine.whole) || first) {
      if (!waits && !(mine && signer)) return changed;
      const stuck = first?.version ?? mine!.version; // a request for an earlier version says nothing about how long this one is missing
      if (!await this.mayBeginAgain(session, DOCS, stuck, signer || !!mine)) return changed;
      line = { id: crypto.randomUUID(), after: stuck, gone: [] }; if (first) over = first;
    }
    const renew = !!mine && (again || (signer && mine.epoch !== session.epochId()));
    if (!waits && !renew) return changed;
    // Over the limit together with what a colleague shared meanwhile: the documents here wait, and the page says so.
    const stay = here.filter(d => d.state !== "leaving"), next = docs.fits(stay) ? stay : stay.filter(d => d.state === "team");
    if (!renew && !next.some(d => d.state === "waiting") && !here.some(d => d.state === "leaving")) return changed;
    { const now = new Set(next.map(d => d.id)); line = { ...line, gone: [...new Set([...line.gone, ...here.filter(d => d.state === "leaving").map(d => d.id)])].filter(id => !now.has(id)).slice(-MAX_GONE) }; }
    const r = await session.docsPublish(await docs.full(e, next.map(d => d.id)), line, over), sent = new Set(next.map(d => d.id));
    await note("share.published", { version: r.version, kind: r.kind, documents: String(next.length) }, docs.remove(here.filter(d => d.state === "leaving").map(d => d.id)) + here.filter(d => d.state === "waiting" && sent.has(d.id)).map(d => docs.setState(d.id, "team")).join("") + docs.saveHead({ version: r.version, epoch: r.epoch, sender: this.identity.userId, whole: true, line }, new Date().toISOString()));
    await this.compactPack(session, DOCS, r.version); return true;
  }
  /** The documents this person may see. Those that show cost are not even counted for a role without it. */
  async docList(offset = 0, query?: unknown) {
    this.rebateTier(); const e = this.requireEngine(), a = await this.access(), cost = a.caps.includes("cost"), share = a.caps.includes("share"), state = await this.relayStateRead(), signed = this.signedGrid(state), all = await docs.list(e), names = await this.historyNames(), me = this.identity.userId;
    const kept = months.keptPacks(await months.list(e), all), owner = signed?.people.some(p => p.userId === me && p.role === "owner") ?? false, seen = docs.visible(all, cost).map(({ by, via, from_sender, ...d }) => ({ ...d, restricted: showsCost(d.kind), by: names.get(by.userId) ?? msg("results.someone"), passedBy: from_sender ? names.get(from_sender) ?? msg("results.someone") : null, hadFrom: via && via !== by.userId && via !== from_sender ? names.get(via) ?? msg("results.someone") : null, mine: by.userId === me, /** The newest closing of a month names it: only an Owner may take it back, and is told so. */ closed: kept.has(d.id), canTakeBack: share && d.state !== "leaving" && (owner || (by.userId === me && !kept.has(d.id))) }));
    const spec = { kind: "text", about: "text", from: "date", to: "date", by: "text", at: "date", bytes: "int" } as const, cols = (Object.keys(spec) as (keyof typeof spec)[]).map(id => ({ id, type: spec[id], value: (d: typeof seen[number]) => id === "at" ? d.at.slice(0, 10) : d[id] === null ? null : String(d[id]) }));
    return { ...await memoryPage(e, seen, cols, spec, gridQuery(spec, query), { limit: 25, offset }), offset, receives: !!state.epochs.at(-1)?.packs?.documents, full: share && !docs.fits(all.filter(d => d.state !== "leaving")), used: share ? docs.size(all.filter(d => d.state !== "leaving")) : null, limits: { count: DOC_LIMITS.count, total: DOC_LIMITS.total } };
  }
  async docOpen(id: unknown) {
    this.rebateTier(); const d = typeof id === "string" && /^[0-9a-f]{64}$/.test(id) ? (await docs.full(this.requireEngine(), [id]))[0] : undefined;
    if (!d || (showsCost(d.kind) && !(await this.access()).caps.includes("cost"))) throw new VaultError("INPUT", msg("docs.err.gone"));
    return { name: d.file, blob: new Blob([Uint8Array.from(atob(d.data), c => c.charCodeAt(0))], { type: "application/pdf" }) };
  }
  /** Who will receive a document of this kind, by the list that is in force. */
  async docAudience(kind: unknown) {
    this.rebateTier(); if (typeof kind !== "string") throw new VaultError("INPUT", msg("vault.badInput")); const signed = this.signedGrid(await this.relayStateRead()), names = await this.historyNames(), cost = showsCost(kind);
    const gets = (signed?.people ?? []).filter(p => p.userId !== this.identity.userId).map(p => ({ name: names.get(p.userId) ?? msg("results.someone"), packs: packsFor(p.role, signed!.namedOwner === p.userId, Object.fromEntries(signed!.ticks), p.extras) })).filter(p => p.packs.includes(DOCS) && (!cost || opensAll(p.packs)));
    return { on: !!signed, cost, people: gets.map(p => p.name) };
  }
  /** Shares a document this vault makes now. The page names what to share and never sends the bytes. */
  async docShare(what: { kind?: unknown; id?: unknown; ids?: unknown; locale?: unknown; acknowledge?: unknown }) {
    this.rebateTier(); if (!what || typeof what !== "object") throw new VaultError("INPUT", msg("vault.badInput"));
    const e = this.requireEngine(), signed = this.signedGrid(await this.relayStateRead()), locale = isLocale(what.locale) ? what.locale : "en";
    if (!signed || !gridPublisher(signed, this.identity.userId)) throw new VaultError("INPUT", msg("docs.err.off"));
    let kind: DocKind, bytes: Uint8Array, about = "", from: string | null = null, to: string | null = null, sample = false; const stem = new Date().toISOString().slice(0, 10);
    if (what.kind === "leak_report") { const r = await this.leakPdf(locale, what.ids ?? undefined, true); kind = "leak_report"; ({ bytes, from, to } = r); sample = r.view.sample; }
    else if (what.kind === "report") { const p = this.checkedPack(what.id, what.acknowledge); ({ kind, bytes, from, to, sample } = await this.packDocument(p, locale)); }
    else if (what.kind === "quote" && typeof what.id === "string") { await this.ownQuote(what.id); const v = await quotes.view(e, what.id, this.identity.userId, false, false), f = await this.quotePdf(what.id, locale); kind = "quote"; bytes = f.bytes; sample = await this.isSample(e); about = [v.number, v.customerName || v.customerId].join(" · ").replace(/[\u0000-\u001f\u007f]/g, " ").slice(0, 200); }
    else throw new VaultError("INPUT", msg("vault.badInput"));
    const x = await this.documentSql({ kind, bytes, about, from, to, sample, stem });
    if (x.sql) await this.write("documents.shared", { id: x.id, kind, actor: this.identity.userId }, async w => { await w.conn.query(x.sql); }, false);
    return this.docList();
  }
  /** The check on the screen, if it is still this one; with open differences only after they were acknowledged. */
  private checkedPack(id: unknown, acknowledge: unknown): cadence.Pack {
    const p = this.currentPack(); if (!p || p.id !== id) throw new VaultError("REPORT", msg("cadence.stale"));
    if (p.needsReview && acknowledge !== true) throw new VaultError("REPORT", msg("checks.review", { rows: p.openIssues })); return p;
  }
  /** A review pack or weekly digest as the team gets it: without supplier claims, rebate agreements and single price exceptions. */
  private async packDocument(p: cadence.Pack, locale: Parameters<typeof reportPdf>[1]) {
    const e = this.requireEngine(), kind: DocKind = p.kind === "monthly" ? "review_pack" : "weekly_digest";
    return { kind, bytes: reportPdf(p, locale, await documents.documentBrand(e), true), from: p.window.from, to: new Date(Date.parse(p.window.to) - 86_400_000).toISOString().slice(0, 10), sample: await this.isSample(e) };
  }
  /** What stores a document as waiting to be sent. Nothing when the very same one is there already. */
  private async documentSql(d: { at?: string; kind: DocKind; bytes: Uint8Array; about: string; from: string | null; to: string | null; sample: boolean; stem: string }): Promise<{ id: string; sql: string }> {
    const { kind, bytes, about, from, to, sample } = d; if (bytes.length > DOC_LIMITS.bytes) throw new VaultError("INPUT", msg("docs.err.big"));
    const doc: SharedDoc = { id: await sha256(bytes), kind, about, file: `rebatehq-${kind.replace("_", "-")}-${to ?? d.stem}.pdf`, from, to, by: { userId: this.identity.userId, name: (await this.who()).name || "RebateHQ" }, at: d.at ?? new Date().toISOString(), bytes: bytes.length, sample, data: b64(bytes) };
    await checkDocs([doc]); const all = await docs.list(this.requireEngine()), same = all.find(x => x.id === doc.id);
    if (!same && !docs.fits([...all.filter(x => x.state !== "leaving"), doc])) throw new VaultError("INPUT", msg("docs.err.full"));
    return { id: doc.id, sql: !same ? docs.insert(doc, "waiting") : same.state === "leaving" ? docs.setState(doc.id, "team") : "" };
  }
  async docTakeBack(id: unknown) {
    this.rebateTier(); const d = (await docs.list(this.requireEngine())).find(x => x.id === id && x.state !== "leaving"), me = this.identity.userId, owner = this.signedGrid(await this.relayStateRead())?.people.some(p => p.userId === me && p.role === "owner");
    if (!d || (d.by.userId !== me && !owner)) throw new VaultError("INPUT", msg("docs.err.gone"));
    if (!owner && months.keptPacks(await months.list(this.requireEngine()), [d]).has(d.id)) throw new VaultError("INPUT", msg("months.err.packStays"));
    await this.write("documents.taken_back", { id: d.id, kind: d.kind, actor: me }, async w => { await w.conn.query(d.state === "waiting" ? docs.remove([d.id]) : docs.setState(d.id, "leaving")); }, false);
    return this.docList();
  }
  // PR 6.4: closing a month (lib/sharing/months.ts, team-months.ts). The figures are frozen here, once, from the check the person has on the screen.
  /** The closed months, for everyone who receives the results, and for a person who sends whether they can close one now. */
  async monthList(offset = 0, query?: unknown) {
    this.rebateTier(); const e = this.requireEngine(), held = await months.list(e), names = await this.historyNames(), someone = msg("results.someone"), { got, sends, mine } = await this.wholeState("results"), here = new Set((await docs.list(e)).filter(d => d.state !== "leaving").map(d => d.id));
    const stands = months.standing(held), row = (m: months.StoredMonth) => ({ code: m.code, month: m.month, revision: m.revision, state: m.state, at: m.at, currency: m.currency, sample: m.sample, by: names.get(m.by.userId) ?? (months.genuine(m) ? m.by.name : someone), passedBy: m.sender === m.by.userId ? null : names.get(m.sender) ?? someone, hadFrom: m.via === null ? null : names.get(m.via) ?? someone,
      newest: months.current(held, m.month)?.code === m.code, /** Two people closed it with different figures, and both reached the team. */ twice: stands.some(x => x.code !== m.code && x.month === m.month && x.revision === m.revision), leaks: m.leaks.dedupedCents, netPocket: m.margin.netPocket, margin: m.margin.margin, rate: m.margin.rate, pack: here.has(m.pack) ? m.pack : null });
    const seen = stands.map(row), spec = { month: "text", by: "text", at: "date", leaks: "money", netPocket: "money", margin: "money", code: "text" } as const, cols = (Object.keys(spec) as (keyof typeof spec)[]).map(id => ({ id, type: spec[id], value: (r: typeof seen[number]) => id === "at" ? r.at.slice(0, 10) : r[id] }));
    // Closed here while a colleague was faster: who it was, until the person has read it.
    const lost = held.filter(m => m.state === "lost").map(m => { const w = months.current(held, m.month); return { month: m.month, by: w ? row(w).by : someone }; });
    return { ...await memoryPage(e, seen, cols, spec, gridQuery(spec, query), { limit: 25, offset }), offset, sends, /** Only whose results the team sees now may close a month. */ canClose: sends && !!got && mine, whose: got && !mine ? (names.get(got.sender) ?? someone) : null, lost, closed: seen.filter(r => r.newest).map(r => ({ month: r.month, revision: r.revision, waits: r.state === "waiting" })) };
  }
  /** One closed month with everything that was frozen. */
  async monthOpen(code: unknown) {
    this.rebateTier(); const held = await months.list(this.requireEngine()), m = months.standing(held).find(x => x.code === code); if (!m) throw new VaultError("INPUT", msg("months.err.gone"));
    const { by: _, sender: __, via: ___, state, ...rest } = m; return { ...rest, leaks: { ...m.leaks, types: m.leaks.types.map(x => ({ ...x, label: LEAK_LABELS[x.type] })) }, state, newest: months.current(held, m.month)?.code === m.code };
  }
  /** Freezes the month of the check on the screen, and shares its review pack with it. */
  async monthClose(input: { id?: unknown; acknowledge?: unknown; locale?: unknown }) {
    this.rebateTier(); if (!input || typeof input !== "object") throw new VaultError("INPUT", msg("vault.badInput"));
    const e = this.requireEngine(), state = await this.relayStateRead(), signed = this.signedGrid(state), locale = isLocale(input.locale) ? input.locale : "en";
    if (!signed || !gridPublisher(signed, this.identity.userId)) throw new VaultError("INPUT", msg("docs.err.off"));
    const p = this.checkedPack(input.id, input.acknowledge); if (p.kind !== "monthly" || p.lines === "0") throw new VaultError("REPORT", msg("months.err.noSales"));
    if (p.window.to > businessToday()) throw new VaultError("REPORT", msg("months.err.notOver"));
    const { got, mine } = await this.wholeState("results"); if (!got) throw new VaultError("REPORT", msg("months.err.notYet")); if (!mine) throw new VaultError("REPORT", msg("months.err.notYours"));
    const held = await months.list(e), last = months.current(held, p.window.month); if (last?.state === "waiting") throw new VaultError("REPORT", msg("months.err.waits")); if (held.length >= MAX_MONTHS || Number(last?.revision ?? 0) >= 999) throw new VaultError("REPORT", msg("months.err.full"));
    const at = new Date().toISOString(), file = await this.packDocument(p, locale), doc = await this.documentSql({ ...file, at, about: "", stem: p.window.month }), me = this.wholeMe(state);
    const content = buildMonth({ month: p.window.month, revision: String(Number(last?.revision ?? 0) + 1), replaces: last?.code ?? null, by: { userId: me.userId, deviceId: me.deviceId, name: (await this.who()).name || msg("role.owner") }, at, currency: p.currency, sample: file.sample, acknowledged: p.needsReview, openIssues: p.openIssues, leaks: p.leaks, margin: await waterfall(e, { by: [], from: p.window.month, to: p.window.month }), pack: doc.id });
    if (last && sameFigures(last, content)) throw new VaultError("REPORT", msg("months.err.same"));
    const month = await sealMonth(content);
    await this.write("month.closed", { month: month.month, revision: month.revision, code: month.code, exceptionsAcknowledged: String(month.acknowledged), actor: this.identity.userId }, async w => { await w.conn.query(doc.sql + months.insert(month, "waiting", this.identity.userId, at)); }, false);
    return this.monthList();
  }
  /** The person has read that a colleague was first. */
  async monthSeen() { this.rebateTier(); if ((await months.list(this.requireEngine())).some(m => m.state === "lost")) await this.write("month.seen", { actor: this.identity.userId }, async w => { await w.conn.query("DELETE FROM closed_months WHERE state='lost'"); }, false); return this.monthList(); }
  /** What the pages show: the team's results without their findings, whose they are, and whether this person's own say something else. Cost roles only. */
  async resultsState() {
    const { got, sends, mine, by, passedBy, canUseMine, chosen } = await this.wholeState("results"), sales = await outcome.hasSales(this.requireEngine());
    const brief = ({ findings, ...l }: SharedLeaks) => ({ ...l, count: findings.length });
    return { hasSales: sales, sends, team: got && { by, passedBy, at: got.data.at, receivedAt: got.at, currency: got.data.currency, sample: got.data.sample, rejected: got.data.rejected, skipped: got.data.skipped, recent: brief(got.data.recent), all: brief(got.data.all), margin: got.data.margin, mine },
      canUseMine: canUseMine && sales, chosen };
  }
  async resultsFindings(view: unknown, offset = 0, query?: unknown) {
    if (view !== "recent" && view !== "all") throw new VaultError("INPUT", msg("vault.badInput"));
    const e = this.requireEngine(), got = this.licence.tier === "starter" ? null : await whole.teamCopy(e, "results"), all = got?.data[view].findings ?? [];
    const spec = { title: "text", label: "text", lines: "int", cents: "money" } as const, cols = (Object.keys(spec) as (keyof typeof spec)[]).map(id => ({ id, type: spec[id], value: (f: typeof all[number]) => f[id] }));
    return { ...await memoryPage(e, all, cols, spec, gridQuery(spec, query), { limit: 25, offset }), offset };
  }
  /** A second person with sales of their own: the team gets theirs instead, over exactly the copy they have seen. */
  async resultsUse() {
    if (!(await this.resultsState()).canUseMine) throw new VaultError("INPUT", msg("results.err.cannotUse"));
    await this.useMine("results", "results.chosen"); return this.resultsState();
  }
  private async useMine(pack: WholeId, event: string) {
    const got = (await whole.teamCopy(this.requireEngine(), pack))!;
    await this.write(event, { over: got.version }, async w => { await w.conn.query(whole.chooseOwn(pack, got.version)); }, false);
    this.changesHook?.();
  }
  // PR 6.2: the supplier claims and rebate agreements a colleague shares, to read. They never mix with this vault's own claims, exceptions, finance
  // files or review packs, and nothing here records a payment.
  async teamClaims(offset = 0, query?: unknown) {
    this.rebateTier();
    const { got, sends, mine, by, passedBy, canUseMine, chosen } = await this.wholeState("supplier"), lines = (got?.data.claims ?? []).map(c => terms.claimLine(c, businessToday()));
    const cols = Object.entries(terms.CLAIM_COLUMNS).map(([id, type]) => ({ id, type, value: (l: terms.ClaimLine) => l[id as keyof typeof terms.CLAIM_COLUMNS] }));
    const page = await memoryPage(this.requireEngine(), lines, cols, terms.CLAIM_COLUMNS, gridQuery(terms.CLAIM_COLUMNS, query), { limit: 25, offset });
    return { ...page, offset, sends, canUseMine, chosen, hasOwn: await terms.hasTerms(this.requireEngine()), team: got && { by, passedBy, mine, at: got.data.at, receivedAt: got.at, currency: got.data.currency, claims: lines.length, programs: got.data.programs.length, sample: lines.length > 0 && lines.every(l => l.sample), ...terms.owedNow(lines) } };
  }
  /** One claim of the team with its terms and payments. Who recorded a payment is named from the team list. */
  async teamClaim(id: unknown) {
    this.rebateTier(); const { got, by, passedBy, names } = await this.wholeState("supplier"), c = typeof id === "string" ? got?.data.claims.find(c => c.id === id) : undefined;
    if (!got || !c) throw new VaultError("INPUT", msg("claims.err.gone"));
    return { ...c, late: terms.claimLine(c, businessToday()).late, currency: got.data.currency, keeper: passedBy ?? by, payments: c.payments.map(p => ({ ...p, by: names.get(p.by) ?? msg("results.someone") })) };
  }
  async teamPrograms(offset = 0, query?: unknown) {
    this.rebateTier(); const { got, mine, by, passedBy } = await this.wholeState("supplier"), all = got?.data.programs ?? [];
    const cols = Object.entries(terms.PROGRAM_COLUMNS).map(([id, type]) => ({ id, type, value: (p: typeof all[number]) => p[id as keyof typeof terms.PROGRAM_COLUMNS] }));
    return { ...await memoryPage(this.requireEngine(), all, cols, terms.PROGRAM_COLUMNS, gridQuery(terms.PROGRAM_COLUMNS, query), { limit: 25, offset }), offset, team: got && { by, passedBy, mine, at: got.data.at, currency: got.data.currency } };
  }
  /** A second person with claims of their own: the team gets theirs instead, over exactly the copy they have seen. */
  async teamClaimsUse() {
    if (!(await this.teamClaims()).canUseMine) throw new VaultError("INPUT", msg("claims.err.cannotUse"));
    await this.useMine("supplier", "claims.chosen"); this.termsLooked = -1; return this.teamClaims();
  }
  /**
   * PR 3.5: what goes out is the team's copy with this person's noted edits in it, never this vault's tables. Every path that sends comes
   * through here, so every one receives first; a pack that could not be received is left for later with its edits. A version that arrives in
   * between makes the server's newest differ from the copy here: the send is refused, and it receives and tries again.
   */
  private async publishAllOnce(session:RelaySession,rotated:boolean,auto=false,only?:sharing.PackId){
    const e=this.requireEngine(),out:{pack:string;version:string;rows:string;kind:'snapshot'|'delta'}[]=[];let waiting=false,fresh=false;
    for(let round=0;round<4;round++){
      const {done}=await this.bring(session,undefined,only),state=session.held(),epoch=session.epochId()??'',signer=state.epochs.at(-1)?.epoch.signerDevice===state.identity?.device.deviceId;
      const plans=[];waiting=false;
      for(const p of sharing.PACK_IDS){
        if(!session.heldPacks().includes(p)||(only&&p!==only)||out.some(x=>x.pack===p))continue;
        const at=done.get(p);if(!at||at==='wait'){waiting=true;continue;}
        // The first version of a pack is this vault's own data, and only from the device that signed the newest keys.
        if(at==='first'&&!signer)continue;
        const a=at==='first'?null:await team.agreed(e,p,state);if(!a&&at!=='first'){waiting=true;continue;}
        if(a)await this.settleOwn(p,a);
        if(this.missing.has(p)){waiting=true;continue;}
        const edits=a?await team.edits(e,p):[],next=a?merge.withEdits(p,a.copy,edits):await team.own(e,p);
        plans.push({p,a,edits,next,forced:rotated||!a||typeof at==='object'||(signer&&a.epoch!==epoch),over:typeof at==='object'?at.over:null});
      }
      // Whether the team has a cost for an item is worked out from the team's costs, the same way on every computer that sends.
      const items=plans.find(x=>x.p==='items'),costs=plans.find(x=>x.p==='cost');
      if(items&&costs)for(const [k,g] of items.next.groups[0])if(g.rows.length)items.next.groups[0].set(k,{...g,rows:g.rows.map(r=>[...r.slice(0,6),String(!!costs.next.groups[0].get(k)?.rows.length)])});
      const ready=[];
      for(const x of plans){const rows=merge.close(x.p,x.next,this.teamTime());ready.push({...x,rows,d:x.a?await delta.diffPack(x.p,x.a.rows,rows,x.a.version):null});}
      fresh=!only&&ready.every(x=>!x.forced&&x.d?.size===0)&&!out.length;
      if(auto&&fresh)return {published:out,fresh:false,waiting};
      let again=false;
      for(const {p,a,edits,rows,forced,over,d} of ready){
        if(!forced&&!fresh&&d&&d.size===0)continue;
        // How much changed is counted in the pack's own rows: the edit times and the history beside them would make every edit of a short list a full copy.
        const own=sharing.stampsPart(p),size=d?.parts.slice(0,own).reduce((n,x)=>n+x.rows.length+x.removed.length,0)??0,total=rows.slice(0,own).reduce((n,x)=>n+x.size,0);
        const snapshot=forced||fresh||!a||!d||a.epoch!==epoch||delta.needsSnapshot({rotated:false,last:a,size,total});
        let r:Awaited<ReturnType<RelaySession['packPublish']>>;
        try{r=await session.packPublish(p,delta.toData(p,rows),snapshot?undefined:{data:{kind:'delta',base:d!.base,result:d!.result,parts:d!.parts},baseHash:a!.hash},over);}
        catch(error){if(error instanceof RelayError&&error.code==='CONFLICT'){done.delete(p);again=true;continue;}throw error;}
        const snap=r.kind==='snapshot',at=new Date().toISOString();
        await this.write('share.published',{actor:this.identity.userId,pack:p,version:r.version,kind:r.kind},async w=>{
          await team.saveAgreed(w,p,{epoch:r.epoch,version:r.version,hash:r.hash,snapshotVersion:snap?r.version:a!.snapshotVersion,snapshotAt:snap?at:a!.snapshotAt,deltas:snap?0:a!.deltas+1},rows,a?.rows);
          for(const id of new Set(edits.filter(x=>x.kind!=='kept').map(x=>x.id)))await w.conn.query(`DELETE FROM shared_edits WHERE pack=${sqlText(p)} AND id=${sqlText(id)}`);
        },false);
        out.push({pack:p,version:r.version,rows:r.rows,kind:r.kind});
        if(snap)await this.compactPack(session,p,r.version);
      }
      if(!again)return {published:out,fresh,waiting};
    }
    return {published:out,fresh,waiting:true};
  }
  /**
   * Stress test F10 (15 Dec 2026): after a snapshot, the versions before it are dropped on the server. It is housekeeping:
   * the snapshot is already published and recorded, so a failure here (a database without the migration answers
   * "nothing removed"; a network error) is left for the next snapshot to retry, and only a cancel stops the publish.
   */
  private async compactPack(session:RelaySession,p:sharing.PackId|SnapshotId,version:string){
    try{await session.packCompact(p,version);}
    catch(error){if(error instanceof DOMException&&error.name==='AbortError')throw error;}
  }
  /**
   * S4b: what one pack's chain gives this vault, rebuilt into full rows. A chain that starts with a delta applies to the
   * relay copy this vault holds; when that copy is not the delta's base (an upgrade from v24, a file import in between,
   * a role change) or the rebuilt rows do not match the publisher's digest, the walk starts again from the newest
   * snapshot, once.
   */
  private async receivePack(session:RelaySession,p:sharing.PackId,upTo:string|null=null){
    const e=this.requireEngine();
    for(let attempt=0;;attempt++){
      const got=await session.packReceive(p,upTo);if(!got)return null;
      // PR 3.5: each version's edit times and history must be possible: nothing later than the server received it, no known line altered, and in
      // a small copy only its signer's own lines. A refusal is final here: starting again from a full copy must not get round it.
      const [stampPart,historyPart]=[sharing.stampsPart(p),sharing.historyPart(p)],known=new Map([...(await team.packRows(e,p))[historyPart]].map(([k,t])=>[JSON.stringify((JSON.parse(k) as unknown[]).slice(0,-1)),t]));
      const bodies=got.steps.map(step=>step.kind==='snapshot'?step.data:step.data.parts),lines=(i:number)=>bodies[i][historyPart]?.rows??[];
      // A full copy that directly follows the version held here can bring only its signer's new lines, like a small one: this vault saw all the others.
      let last=(await team.agreed(e,p,session.held()))?.version??null;
      for(const [i,step] of got.steps.entries()){const parts=bodies[i],coming=new Map(step.kind==='snapshot'?bodies.slice(i+1).flatMap((_,j)=>lines(i+1+j).map(r=>[JSON.stringify([r[0],r[1],r[2]]),JSON.stringify(r)] as const)):[]);
        if(!merge.credible(known,parts[stampPart]?.rows??[],parts[historyPart]?.rows??[],(step.receivedAt??this.teamTime())+60_000,step.kind==='delta'||last!==null&&BigInt(step.version)===BigInt(last)+BigInt(1)?step.sender:null,step.kind==='delta'?step.data.parts[historyPart]?.removed??[]:null,coming))throw new RelayError('CONTENT',msg('share.err.damaged'));last=step.version;}
      try{
        let rows:delta.PackRows|null=null;const changes:delta.DeltaData[]=[];
        for(const step of got.steps){
          if(step.kind==='snapshot'){rows=delta.toRows(p,step.data);changes.length=0;continue;}
          if(!rows){
            const base=await team.agreed(e,p,session.held());
            if(!base||base.version!==step.data.base)throw new RelayError('CONTENT',msg('share.err.damaged'));
            rows=base.rows;
          }
          changes.push(step.data);
        }
        if(!rows)return null;
        if(changes.length)rows=await delta.applyDeltas(p,rows,changes);
        return {got,rows};
      }catch(error){
        if(attempt||!(error instanceof RelayError&&error.code==='CONTENT'))throw error;
        session.packReset(p);
      }
    }
  }
  /** PR 1.2: removes a cost pack received from the team, with its history and any edit of it that was not sent. True when there was a received copy.
   *  PR 3.5: a person who sent the team's costs and whose role is lowered loses them too, their own rows included: they are the team's copy, which
   *  the server keeps and every Owner's vault receives. Cost that was never part of a copy (an import before sharing) stays, and the role hides it. */
  private async clearReceivedCost(p:sharing.PackId):Promise<boolean>{
    const e=this.requireEngine(),count=async(sql:string)=>Number((await e.conn.query(sql)).toArray()[0].n);
    const sent=await count(`SELECT count(*) AS n FROM shared_published WHERE pack=${sqlText(p)} AND merged`)>0,received=sent||await count(`SELECT count(*) AS n FROM shared_books WHERE pack=${sqlText(p)} AND via='relay'`)>0;
    const clear=`DELETE FROM shared_pack_rows WHERE pack=${sqlText(p)};DELETE FROM shared_edits WHERE pack=${sqlText(p)};DELETE FROM shared_published WHERE pack=${sqlText(p)}`;
    if(!received&&!await count(`SELECT (SELECT count(*) FROM shared_pack_rows WHERE pack=${sqlText(p)})+(SELECT count(*) FROM shared_edits WHERE pack=${sqlText(p)}) AS n`))return false;
    if(!received){await this.write('share.base_cleared',{actor:this.identity.userId,pack:p},async w=>{await w.conn.query(clear);},false);return false;}
    const kept=await team.packRows(e,p),own=kept.slice(0,sharing.stampsPart(p)),ids=(i:number)=>[...own[i]?.keys()??[]].map(k=>String((JSON.parse(k) as unknown[])[0])),products=own.some(m=>m.size)?ids(0):null;
    await this.write('share.cost_removed',{actor:this.identity.userId,pack:p},async w=>{
      await sharing.removeCostPack(w,p,products,p==='cost'?ids(1):[]);
      await w.conn.query(`${clear};DELETE FROM shared_books WHERE pack=${sqlText(p)};DELETE FROM shared_changes WHERE pack=${sqlText(p)}`);
      // Margins and totals were worked out with the removed cost: build them again, which also drops saved leak results.
      await this.financialBody(w);
    });
    return true;
  }
  /** Bring each pack this device holds up to its newest version, verified end to end. A seat that only receives takes the team's copy as it is;
   *  a person who also sends keeps their own unsent edits (bring). */
  private receiveAll(session:RelaySession,view:RelayView|undefined,quiet=false){return this.withOneSave(()=>this.receiveAllOnce(session,view,quiet));}
  private async receiveAllOnce(session:RelaySession,view:RelayView|undefined,quiet:boolean){
    const labels=new Map((view?.devices??[]).map((d:{userId:string;label:string})=>[d.userId,d.label]));
    if(session.isPublisher()){
      this.followingSince||=Date.now();const r=await this.bring(session,view);
      if(r.full&&!quiet)throw new VaultError('LICENCE',msg('share.overCapacity',{tier:msg(`tier.${this.tier}` as import("../i18n/core").MessageKey)}));
      for(const p of r.failed)await session.requestResend(p);
      if(r.failed.length&&!quiet)throw new VaultError('SHARE',msg('share.receiveFailed',{name:await this.publisherName(r.failed[0],session.grid(),labels)}));
      if(r.unreachable&&!quiet)throw r.unreachable;
      return;
    }
    // Edits noted while this person could send, and not sent before their role changed, are not theirs to send any more.
    if(Number((await this.requireEngine().conn.query('SELECT count(*) AS n FROM shared_edits')).toArray()[0].n))await this.write('share.edits_dropped',{actor:this.identity.userId},async w=>{await w.conn.query('DELETE FROM shared_edits');},false);
    // One pack that fails its checks (a chunk missing after a restore or a half-finished publish, or changed bytes) is
    // skipped without touching the vault; the others still apply, and the person is told to ask for a fresh publish.
    // PR 1.4: the device then asks for a fresh copy by itself. Only a copy that arrived and is unusable counts as failed, not a
    // network problem or a limit, which the next sync settles.
    this.followingSince||=Date.now();
    const failed:sharing.PackId[]=[];let unreachable:unknown=null,overCapacity=false,early=false;const cost=(await this.access()).caps.includes('cost');
    // PR 3.4: one read says which packs have news. When it cannot be had, nothing is asked for one by one: the next sync tries again.
    let news:Awaited<ReturnType<RelaySession['packHeadsNow']>>=null,blind=false;try{news=await session.packHeadsNow();}catch(error){if(error instanceof DOMException&&error.name==='AbortError')throw error;unreachable=error;blind=true;}
    for(const p of sharing.PACK_IDS){
      if(sharing.PACKS[p].cost&&(!cost||!session.heldPacks().includes(p))){
        // PR 1.2: a seat that no longer receives a cost pack (its role was lowered, or the Owner stopped sending it) deletes
        // what that pack put in its vault, not only the delta base (S4b). The walk is reset with it, so a later role with
        // cost starts from a full copy.
        if(await this.clearReceivedCost(p)){session.packReset(p);await session.packForget();}
        continue;
      }
      if(!session.heldPacks().includes(p))continue;
      // Review R2: a pack refused for capacity is not downloaded and applied again on every tick; retry after an hour.
      if((this.capacityRefused.get(p)??0)>Date.now()-3_600_000){overCapacity=true;continue;}
      if(blind||news?.walked(p))continue;
      let got:Awaited<ReturnType<VaultService['receivePack']>>;
      // S4: a version whose chunks are still uploading (the doorbell can ring first) is not ready yet, not a failure.
      try{got=await this.receivePack(session,p);}catch(error){if(error instanceof DOMException&&error.name==='AbortError')throw error;if(error instanceof RelayError&&['NETWORK','LIMIT','NOT_READY','ROTATE','CONFLICT'].includes(error.code)){if(error.code!=='NOT_READY')unreachable=error;else early=true;}else failed.push(p);continue;}
      if(!got)continue;
      const full=delta.toData(p,got.rows),g=got.got;
      try{await this.applyShared('share.received',{actor:this.identity.userId,pack:p,version:g.version,from:g.sender},[{pack:p,data:full,version:g.version,publisherId:g.sender,publisherName:labels.get(g.sender)??g.sender,publishedAt:g.createdAt,hash:await packHash(full),rows:got.rows}],'relay',null);}
      catch(error){if(error instanceof VaultError&&error.code==='LICENCE'){this.capacityRefused.set(p,Date.now());overCapacity=true;continue;}throw error;} // over capacity: the other packs still apply
      this.capacityRefused.delete(p);
      if(g.waitingSince!==null&&g.waitingSince>=this.followingSince)this.appliedTimes.add(Date.now()-g.waitingSince);
      await session.packMarkApplied(p,g.version,g.head);
    }
    this.accessCache=null;this.lookAgain(early||!!unreachable);
    if(overCapacity&&!quiet)throw new VaultError('LICENCE',msg('share.overCapacity',{tier:msg(`tier.${this.tier}` as import("../i18n/core").MessageKey)}));
    for(const p of failed)await session.requestResend(p);
    if(failed.length&&!quiet)throw new VaultError('SHARE',msg('share.receiveFailed',{name:await this.publisherName(failed[0],session.grid(),labels)}));
    if(unreachable&&!quiet)throw unreachable;
  }
  /** Who sends a pack: the person its last good copy came from, or else a workspace Owner. */
  private async publisherName(p:sharing.PackId,signed:Grid|null,labels:Map<string,string>=new Map()):Promise<string>{
    const e=this.requireEngine(),from=(await e.conn.query(`SELECT publisher_name FROM shared_books WHERE pack=${sqlText(p)} AND via='relay'`)).toArray()[0];
    if(from)return String(from.publisher_name);
    const owner=signed?.people.find(x=>x.role==='owner')?.userId??'',known=(await e.conn.query(`SELECT display_name FROM role_assignments WHERE user_id=${sqlText(owner)}`)).toArray()[0];
    return known?String(known.display_name):labels.get(owner)??msg('role.owner');
  }
  /** PR 1.4: packs this device asked a fresh copy of and has not received since, for the note on the shared pages. */
  private async awaitedPacks(state:RelayState):Promise<{pack:sharing.PackId;name:string}[]>{
    const device=state.identity?.device.deviceId,out:{pack:sharing.PackId;name:string}[]=[];
    for(const p of new Set(resendsOf(state).filter(r=>r.device===device&&BigInt(r.version)>BigInt(state.packHeads?.[r.pack]?.version??'0')).flatMap(r=>isSnapshot(r.pack)?[]:[r.pack])))
      out.push({pack:p,name:await this.publisherName(p,this.signedGrid(state))});
    return out;
  }
  /** Settings Ã¢â‚¬Âº Who receives what Ã¢â‚¬Âº Publish now: send every pack this publisher's device holds to the team. */
  async sharePublish(signal:AbortSignal){
    const session=await this.relaySession(signal);await session.sync();
    if(!session.isPublisher())throw new VaultError('FORBIDDEN',msg('share.grid.ownerOnly'));
    return await this.publishAll(session,false);
  }
  /** Team sharing S2b: the grid an Owner or Pricing Owner signs when it starts sharing or publishes keys by hand. The very first
   *  grid comes from this vault's Team and roles; someone without a role there gets the role chosen on their invitation if it has no cost
   *  (PR 1.2), or else is a Sales Rep (least privilege, as in accessFor), and the ticks are the "Recommended" preset. After that the
   *  last signed grid is the base (ownerGrid). Only an Owner changes a grid, so anyone else signs the previous one unchanged. */
  private async gridBuilder(requireCode=false):Promise<{build:GridFor;done:()=>{changes:GridChange[];defaulted:string[]}}>{
    const e=this.requireEngine(),me=this.identity.userId,state=await this.relayStateRead(),list=state.gridChanges??[];
    const roles=new Map((await e.conn.query('SELECT user_id,role FROM role_assignments')).toArray().map(r=>[String(r.user_id),String(r.role)]));
    const named=(await e.conn.query('SELECT owner_id FROM pricing_settings WHERE id=1')).toArray()[0]?.owner_id,idle=await this.loadIdle();
    let changes:GridChange[]=[],defaulted:string[]=[];
    const build:GridFor=(users,previous,roster)=>{
      if(previous&&previous.people.find(p=>p.userId===me)?.role!=='owner')return previous;
      if(previous){changes=readyChanges(list,roster).ready;const next=this.ownerGrid(users,previous,roster,changes,earlierRole(state.epochs));defaulted=next.defaulted;return next.grid;}
      const first:Grid={v:'1',namedOwner:typeof named==='string'?named:null,people:users.flatMap(u=>{const r=roles.get(u)??(roles.size===0&&u===me?'owner':undefined);return isRole(r)?[{userId:u,role:r,extras:[]}]:[];}),
        ticks:ROLE_IDS.map(r=>[r,[...RECOMMENDED[r]]]) as Grid['ticks'],...codeCheckField(requireCode),...idleField(idle)};
      const next=nextGrid(first,users,roster,[],()=>null);defaulted=next.defaulted;return next.grid;
    };
    return {build,done:()=>({changes,defaulted})};
  }
  /** The next grid from a grid Owner's device (lib/relay/grid-changes.ts); refused on anyone else's, or once this person's own
   *  workspace access is no longer Owner, because every device would refuse what it signs. */
  private ownerGrid(users:string[],previous:Grid|null,roster:Roster,changes:readonly GridChange[],earlier:(userId:string)=>RoleId|null){
    const me=this.identity.userId;
    if(!previous||previous.people.find(p=>p.userId===me)?.role!=='owner'||roster.get(me)?.access!=='owner')throw new VaultError('SHARE',msg('share.grid.ownerOnly'));
    return nextGrid(previous,users,roster,changes,earlier);
  }
  /**
   * Team sharing S2b: on a device whose person is not a grid Owner, the signed role table becomes this vault's Team and
   * roles, and the grid's named Pricing Owner its Pricing Owner. A rep's own vault therefore stops treating them as its
   * Owner once they join, and loses cost (decision 16). An Owner's vault is the grid's source and is never overwritten.
   */
  private async mirrorGrid(session:RelaySession,view:RelayView|undefined){
    const signed=session.grid();if(!signed||!view)return;
    const pending=await this.relayStateRead(),me=signed.people.find(p=>p.userId===this.identity.userId);if(!me)return;
    // PR 1.2: this Owner's own confirmed changes count here before they are signed, so Team and roles never flips back.
    const grid=me.role==='owner'?applyChanges(signed,pending.gridChanges??[]):signed;
    // PR 1.1: everyone follows the Owner's idle lock time; a grid without it means the default.
    if(readIdle(grid.idleMinutes)!==await this.loadIdle())await this.idleSave(readIdle(grid.idleMinutes),'workspace.idle_lock_received');
    const e=this.requireEngine(),labels=new Map<string,string>((view.devices??[]).map((d:{userId:string;label:string})=>[d.userId,d.label]));
    const current=(await e.conn.query('SELECT user_id,display_name,role FROM role_assignments ORDER BY user_id')).toArray().map(r=>[String(r.user_id),String(r.role)].join('|')).join(',');
    const wanted=[...grid.people].sort((a,b)=>a.userId<b.userId?-1:1).map(p=>[p.userId,p.role].join('|')).join(',');
    const owner=(await e.conn.query('SELECT owner_id FROM pricing_settings WHERE id=1')).toArray()[0]?.owner_id??null;
    if(current===wanted&&(owner??'')===(grid.namedOwner??''))return;
    const names=new Map((await e.conn.query('SELECT user_id,display_name FROM role_assignments')).toArray().map(r=>[String(r.user_id),String(r.display_name)]));
    const at=new Date().toISOString(),name=(u:string)=>(names.get(u)??labels.get(u)??u).slice(0,160)||u;
    await this.write('roles.mirrored_from_grid',{actor:this.identity.userId,people:String(grid.people.length)},async w=>{
      await w.conn.query(`DELETE FROM role_assignments;INSERT INTO role_assignments VALUES ${grid.people.map(p=>`(${sqlText(p.userId)},${sqlText(name(p.userId))},${sqlText(p.role)},'relay',${sqlText(at)})`).join(',')};`);
      await w.conn.query(grid.namedOwner?`INSERT INTO pricing_settings VALUES(1,${sqlText(grid.namedOwner)},${sqlText(name(grid.namedOwner))},7) ON CONFLICT(id) DO UPDATE SET owner_id=excluded.owner_id,owner_name=excluded.owner_name`:`UPDATE pricing_settings SET owner_id='',owner_name='' WHERE id=1`);
    },false);
    this.accessCache=null;
  }
  // ---- Team sharing S3a: the signed grid, the Owner's draft, and the Settings Ã¢â‚¬Âº Sharing grid ----
  private async relayStateRead():Promise<RelayState>{const rows=(await this.requireEngine().conn.query('SELECT payload FROM relay_state WHERE id=1')).toArray();return rows.length?JSON.parse(String(rows[0].payload)):emptyRelay();}
  private signedGrid(state:RelayState):Grid|null{const e=state.epochs.at(-1)?.epoch;return e?.v==='2'?e.grid:null;}
  /** A stable fingerprint of a signed grid, to tie a draft to the grid it was edited from. */
  private signedHash(grid:Grid){return JSON.stringify(gridBody(grid));}
  /** Stores the vault's own part of the sharing state: the confirmed changes that have not gone out yet. */
  private async gridStateWrite(action:string,change:(state:RelayState)=>void){
    const state=await this.relayStateRead();change(state);
    await this.write(action,{actor:this.identity.userId},async w=>{await w.conn.query(`INSERT INTO relay_state VALUES(1,${sqlText(JSON.stringify(state))}) ON CONFLICT(id) DO UPDATE SET payload=excluded.payload`);});
  }
  /** PR 1.2: an Owner's confirmed change to who has which role or who receives what. It is kept in the vault first, so it is not
   *  lost if the app closes, and goes out with the next signed grid, seconds later. On anyone else's device, or before
   *  sharing starts, there is nothing to send: the next signed grid replaces a local edit. */
  private async gridChange(edits:Parameters<typeof addChanges>[1]){
    const signed=this.signedGrid(await this.relayStateRead());
    if(!edits.length||!signed?.people.some(p=>p.userId===this.identity.userId&&p.role==='owner'))return;
    await this.gridStateWrite('sharing.change_confirmed',state=>{
      state.gridChanges=addChanges(state.gridChanges??[],edits);
      const chosen=new Set(edits.flatMap(c=>c.kind==='role'?[c.userId]:[]));
      if(state.gridDefaulted)state.gridDefaulted=state.gridDefaulted.filter(u=>!chosen.has(u));
    });
    this.changesHook?.();
  }
  private async gridChangesDone(sent:readonly GridChange[],defaulted:readonly string[]=[]){
    if(!sent.length&&!defaulted.length)return;const ids=new Set(sent.map(c=>c.id));
    await this.gridStateWrite('sharing.change_signed',state=>{
      const left=(state.gridChanges??[]).filter(c=>!ids.has(c.id));if(left.length)state.gridChanges=left;else delete state.gridChanges;
      if(defaulted.length)state.gridDefaulted=[...new Set([...(state.gridDefaulted??[]),...defaulted])];
    });
  }
  /** What this workspace is set to once the confirmed changes are in: the signed grid with them applied. */
  private effectiveGrid(state:RelayState){const signed=this.signedGrid(state);return signed&&applyChanges(signed,state.gridChanges??[]);}
  /**
   * PR 1.5: the computers waiting for approval, for an Owner. `state` says what Approve can do from this computer: `ready`, or
   * `start` when sharing has not started (Approve then starts it), or `elsewhere` when another of the Owner's computers holds the keys.
   */
  async deviceList(signal: AbortSignal) {
    const session = await this.relaySession(signal), { waiting: list, keysFirst } = await session.server.waiting!(), stored = await this.relayStateRead(), signed = this.signedGrid(stored);
    // Keys this computer signed but had not heard back about when the app closed are its own start, not another computer's.
    const newest = signed ? null : (await session.server.directory()).latest, latest = newest?.id === stored.pendingEpoch?.epoch.id ? null : newest, joined = !!signed?.people.some(p => p.userId === this.identity.userId && p.role === "owner");
    const requireCode = !!signed && !autoJoinOn(signed);
    // With the code check on, the code is not given to the page: the Owner types the one their colleague reads out, so an Owner who has
    // not heard it cannot approve (security review, 22 Dec 2026). The page only learns that the computer is ready to be checked.
    // The check runs both ways: the new computer asks its person for this one's code before it trusts the keys.
    const own = requireCode ? (await this.relayStateRead()).identity : null;
    return { state: joined ? "ready" as const : signed || latest ? "elsewhere" as const : "start" as const, requireCode, ownCode: own ? await fingerprint(own.device) : null,
      // Only on a server where a waiting computer cannot register its key yet: the code is then typed after the approval.
      codeLater: requireCode && !keysFirst,
      waiting: (await this.waitingCodes(list)).map(({ w, code }) => ({ codeReady: code !== null, code: requireCode ? null : code, deviceId: w.deviceId, userId: w.userId, email: w.email, name: w.name, access: w.access, hint: w.hint, since: w.since, known: w.known, returning: !!w.returning })) };
  }
  private waitingCodes(list: readonly WaitingDevice[]) { return Promise.all(list.map(async w => ({ w, code: w.key ? await fingerprint(await verifyDevice(w.key)) : null }))); }
  /**
   * PR 1.5: the Owner's one Approve. The order matters, because the app can close between any two steps: the role is written down
   * before the computer is let in, so whatever finishes the job later (this command again, or the background renewal) signs that
   * role and never a different one; and sharing is started first, so there is always a signed grid for that renewal to work from.
   */
  async deviceApprove(input: { deviceId: string; userId: string; role: InviteRole | null; code: string | null }, signal: AbortSignal) {
    const refuse = (key: "devices.changed" | "devices.gone" | "devices.elsewhere" | "devices.codeFirst" | "devices.access" | "devices.pickRole") => new VaultError("DEVICE", msg(key));
    if (!input || typeof input !== "object" || (input.role !== null && !isInviteRole(input.role))) throw refuse("devices.pickRole");
    const session = await this.relaySession(signal), before = await this.deviceList(signal), row = before.waiting.find(w => w.deviceId === input.deviceId);
    const actual = row ? (await this.waitingCodes((await session.server.waiting!()).waiting.filter(w => w.deviceId === row.deviceId)))[0]?.code ?? null : null;
    // Typed with spaces, dashes or capitals, it is still the same code.
    // PR 4.4: another computer of someone who already works here, or whose lost computer was removed, without a vault yet. It has no code to
    // compare, and it needs the approval to get the vault. It gets no key of the team by that: once its vault is open it registers one, which waits for its code like any other.
    const early = before.requireCode && !before.codeLater && !!(row?.known || row?.returning) && !actual;
    const given = !early && typeof input.code === "string" ? input.code.replace(/[\s-]/g, "").toLowerCase() : null;
    if (before.state === "elsewhere") throw refuse("devices.elsewhere");
    if (!row) {
      // Approved already, by this command before it was interrupted or by another Owner: finish what is left and say so.
      const listed = (await session.server.directory()).devices.some(d => d.deviceId === input.deviceId && d.userId === input.userId);
      if (!listed) throw refuse("devices.gone");
    } else {
      if (row.userId !== input.userId) throw refuse("devices.changed");
      if (before.requireCode && !before.codeLater && !early ? !actual || given !== actual : given && given !== actual) throw refuse(before.requireCode ? "devices.codeFirst" : "devices.changed");
      if (!row.known && !input.role) throw refuse("devices.pickRole");
      if (input.role && roleConflict(input.role, false, row.access)) throw refuse("devices.access");
      if (before.state === "start") {
        let view = await session.view(); if (!view.registered) view = await session.register();
        // A start that was interrupted is finished as it was signed; if the server no longer accepts it, it is signed again.
        const half = !!(await this.relayStateRead()).pendingEpoch;
        const resumed = half && await session.retry().then(() => true, async (e: unknown) => { if (!(e instanceof RelayError) || e.code === "NETWORK") throw e; view = await session.discard(); return false; });
        if (!resumed) {
          const grid = await this.gridBuilder(false);
          await session.rotate(view.devices.map(d => ({ deviceId: d.deviceId, fingerprint: d.fingerprint })), grid.build);
          const { changes, defaulted } = grid.done(); await this.gridChangesDone(changes, defaulted);
        }
      }
      if (!row.known && input.role) await this.gridChange([{ kind: "role", userId: row.userId, role: input.role }]);
      if (given) await this.gridStateWrite("sharing.device_confirmed", s => { s.confirmed = [...(s.confirmed ?? []).filter(c => c.deviceId !== row.deviceId), { deviceId: row.deviceId, fingerprint: given }]; });
      await session.server.setDevice!(row.deviceId, "active");
    }
    this.relayOn = true; this.autoRotateAt = 0;
    const fresh = await this.relaySession(signal), sent = await this.renewKeys(fresh, await fresh.sync());
    // What the Owner is told next: the data is on its way; the person still sets up their vault; a code is still to be typed; or offline.
    const next = early ? "code" as const : sent ? "sent" as const : before.codeLater ? "code" as const : !(await fresh.server.directory()).devices.some(d => d.deviceId === input.deviceId) ? "setup" as const : "offline" as const;
    return { next, ...await this.deviceList(signal) };
  }
  private waitTried = 0;
  /**
   * PR 1.5: the waiting computer's own view: is it approved, are its keys there, and who approves. It registers this computer's key
   * and the person's name on the way; neither is needed for the approval itself, so a refusal is tried again later and not shown.
   */
  async deviceWait(signal: AbortSignal) {
    // Asked every few seconds by a page nobody may be looking at, so it never counts as the person being active (the idle lock).
    this.quiet = true; try { return await this.waitingState(signal); } finally { this.quiet = false; }
  }
  private waitingState(signal: AbortSignal) {
    return this.licence.whileWaiting(async () => {
      const session = await this.relaySession(signal); let state = await session.server.deviceState!();
      if (state.device === "pending" && !state.registered && Date.now() - this.waitTried > 60_000) {
        this.waitTried = Date.now();
        const mine = (await this.requireEngine().conn.query(`SELECT display_name FROM role_assignments WHERE user_id=${sqlText(this.identity.userId)}`)).toArray()[0];
        if (mine) await session.server.setName!(plainText(String(mine.display_name)).slice(0, 120)).catch(() => undefined);
        await session.registerKey().then(async () => { state = await session.server.deviceState!(); }, () => undefined);
      }
      const own = await this.relayStateRead(), held = own.epochs.at(-1)?.packs ?? {};
      // Keys arrive a moment before the data they open: how many of the packs this computer may open have not come yet.
      const here = new Set((await this.requireEngine().conn.query("SELECT pack FROM shared_books")).toArray().map(r => String(r.pack)));
      return { ...state, code: own.identity ? await fingerprint(own.identity.device) : null, joined: own.epochs.length > 0, missing: Object.keys(held).filter(p => p in sharing.PACKS && !here.has(p)).length };
    });
  }
  /** PR 1.5: Decline. A new person loses their place in the workspace; someone who already works here loses only this computer. */
  async deviceDecline(input: { deviceId: string; userId: string }, signal: AbortSignal) {
    const session = await this.relaySession(signal), row = (await session.server.waiting!()).waiting.find(w => w.deviceId === input?.deviceId && w.userId === input.userId);
    if (!row) throw new VaultError("DEVICE", msg("devices.gone"));
    // One call each, so a decline is never half done: removing a person also shuts out their computers.
    if (row.known || row.userId === this.identity.userId) await session.server.setDevice!(row.deviceId, "revoked"); else await session.server.removeMember!(row.userId);
    const state = await this.relayStateRead(), about = (c: GridChange) => !row.known && "userId" in c && c.userId === row.userId;
    if (state.confirmed?.some(c => c.deviceId === row.deviceId) || state.gridChanges?.some(about)) await this.gridStateWrite("sharing.device_declined", s => {
      s.confirmed = (s.confirmed ?? []).filter(c => c.deviceId !== row.deviceId); if (!s.confirmed.length) delete s.confirmed;
      s.gridChanges = (s.gridChanges ?? []).filter(c => !about(c)); if (!s.gridChanges.length) delete s.gridChanges; });
    return this.deviceList(signal);
  }
  /** The confirmed changes still to be sent, and why; edits about people who have no device in the team are not counted. */
  private waitingChanges(state:RelayState,grid:Grid|null){
    const list=(state.gridChanges??[]).filter(c=>!('userId' in c)||grid?.people.some(p=>p.userId===c.userId));
    return list.length?{count:list.length,people:[...new Set(list.flatMap(c=>'userId' in c?[c.userId]:[]))],reason:this.changesWait??'sending' as const}:null;
  }
  /** A draft an earlier version left behind (never confirmed as final): offered for review while its base is still the newest grid. */
  private oldDraft(state:RelayState,signed:Grid|null){const d=state.gridDraft;return d&&signed&&state.gridDraftBase===this.signedHash(signed)?d:null;}
  async shareGrid(){
    const state=await this.relayStateRead(),signed=this.signedGrid(state),e=this.requireEngine();
    const names=new Map((await e.conn.query('SELECT user_id,display_name FROM role_assignments')).toArray().map(r=>[String(r.user_id),String(r.display_name)]));
    const grid=this.effectiveGrid(state);
    return {signed,grid,oldDraft:this.oldDraft(state,signed),waiting:this.waitingChanges(state,grid),joined:state.epochs.length>0,canSign:!!signed&&signed.people.some(p=>p.userId===this.identity.userId&&p.role==='owner'),
      canPublish:!!signed&&gridPublisher(signed,this.identity.userId),
      people:(grid?.people??[]).map(p=>({userId:p.userId,name:names.get(p.userId)??p.userId,you:p.userId===this.identity.userId}))};
  }
  async shareGridSave(grid:unknown){
    const state=await this.relayStateRead(),signed=this.signedGrid(state),now=this.effectiveGrid(state);
    if(!signed||!now)throw new VaultError('SHARE',msg('share.grid.notStarted'));
    if(!signed.people.some(p=>p.userId===this.identity.userId&&p.role==='owner'))throw new VaultError('FORBIDDEN',msg('share.grid.ownerOnly'));
    const parsed=GridSchema.safeParse(grid);if(!parsed.success)throw new VaultError('SHARE',msg('share.grid.invalid'));
    try{checkGrid(parsed.data,[]);}catch{throw new VaultError('SHARE',msg('share.grid.invalid'));}
    if(JSON.stringify(parsed.data.people.map(p=>p.userId))!==JSON.stringify(signed.people.map(p=>p.userId)))throw new VaultError('SHARE',msg('share.grid.invalid'));
    const edits=diffGrid(now,parsed.data);
    // Your own role is never changed here, as in Team and roles: it could leave the workspace with nobody to sign for it.
    if(edits.some(c=>c.kind==='role'&&c.userId===this.identity.userId))throw new VaultError('SHARE',msg('share.grid.invalid'));
    if(state.gridDraft)await this.gridStateWrite('sharing.old_draft_closed',s=>{delete s.gridDraft;delete s.gridDraftBase;});
    await this.gridChange(edits);return this.shareGrid();
  }
  /** Sets aside a draft an earlier version left. Confirmed changes are not drafts and are not undone here. */
  async shareGridDiscard(){if((await this.relayStateRead()).gridDraft)await this.gridStateWrite('sharing.old_draft_closed',s=>{delete s.gridDraft;delete s.gridDraftBase;});return this.shareGrid();}
  private async relayAction(session:RelaySession,request:Extract<import('./protocol').Request,{action:`relay${string}`}>){
    switch(request.action){
      case 'relayView':return session.view();case 'relayRegister':return session.register();case 'relayJoin':return session.join(request.data.fingerprint);
      case 'relayRotate':{const grid=await this.gridBuilder(request.data.requireCode===true),view=await session.rotate(request.data.confirmations,grid.build),{changes,defaulted}=grid.done();await this.gridChangesDone(changes,defaulted);return view;}case 'relaySync':return session.sync();
      case 'relayShare':{const {amount,...input}=request.data.input;const currency=await workspaceCurrency(this.requireEngine());if(input.currency!==currency)throw new VaultError('CURRENCY',msg('fx.current',{code:currency}));let amountMinor:string;try{amountMinor=minorUnits(amount).toString();}catch{throw new RelayError('CONTENT',msg("vault.enterANonNegative"));}return session.share({...input,amountMinor});}
      case 'relayRequest':return session.request(request.data.id,request.data.approvers);case 'relayDecide':return session.decide(request.data.id,request.data.decision);
      case 'relayRetry':return session.retry();case 'relayDiscard':return session.discard();
      // Simple sharing, part 2b: set up this device's key if the server does not list it yet, then join if keys are waiting.
      case 'relayAuto':{let view=await session.view();if(!view.registered)view=await session.register();if(!view.joined&&await session.autoJoin())view=await session.view();return view;}
    }
  }
  engine: Engine | null = null;
  async capacityUpgrade(){
    this.licence.assert();const tier=this.licence.tier;
    await this.write('licence.capacity_applied',{tier},async e=>{await e.conn.query(capacitySql(tier));});
    this.vaultTier=tier;this.tier=tier;return this.status();
  }
  readonly licence = new VaultLicence(process.env.NEXT_PUBLIC_LICENCE_VERIFY_KEY || "");
  // Starting again on this device deletes only local files: it never needs a licence (audit B-3).
  /** 9.3: the licence rule comes from ACTIONS (vaultReset is marked "always": a forgotten passphrase needs no licence). */
  licenceGuard(action:Action) { this.licence.guard(action); }
  /** Open Playground (blueprint item 44): true in a demo worker, where nothing is saved or sent. */
  demo = false;
  /** Refuses, in a demo worker, every command the Playground does not allow (lib/vault/demo.ts). */
  demoGuard(action:Action) {
    if (this.demo && DEMO_BLOCKED.has(action)) throw new VaultError("DEMO", msg("demo.blocked"));
    if (action === "demoStart" && (this.demo || this.storage || this.engine)) throw new VaultError("STATE", msg("vault.workspaceIsAlreadySelected"));
  }
  /**
   * Starts the open Playground: only on an allow-listed origin, with the fixed Playground scope, the built-in demo
   * entitlement and storage that keeps nothing. The vault is set up in memory and the sample distributor is loaded through
   * the normal import path. There is no passphrase: the in-memory vault is never encrypted because it is never saved.
   */
  async demoStart(progress: Progress, origin: string = typeof self !== "undefined" && self.location ? self.location.origin : "") {
    if (!demoOriginAllowed(origin)) throw new VaultError("DEMO", msg("demo.notHere"));
    this.demo = true; this.identity = { ...DEMO_SCOPE }; this.storage = demoStorage(); this.licence.demo(demoClaims());
    setPdfWatermark(plainText(msg("demo.pdfWatermark")));
    await this.create("", "scale", msg("demo.ownerName"));
    (this.storage as unknown as { markReady: () => void }).markReady();
    return (await this.playgroundLoad(progress)).status;
  }
  /** Team sharing S3: on a receiving seat, refuse a write to data the publisher shares through the relay. The publisher is
   *  authoritative, so a local edit would be replaced at the next publish (lib/sharing/governed.ts classifies every write). */
  async sharedGuard(action:Action, data?:unknown) {
    if (!GOVERNED[action] || !this.engine) return;
    const held = (await this.access()).shared ?? null; if (!held) return;
    // An import is decided by the kinds of the files it writes: the staged batch, or for Fix Later the one earlier file.
    const sourceId = action === "fixRecheck" ? (data as { sourceId?: unknown } | undefined)?.sourceId : undefined;
    const roles = GOVERNED[action] !== "import" ? [] : action === "fixRecheck" ? (typeof sourceId === "string" ? [await roleOf(this.engine, sourceId)] : []) : (await this.studioState()).files.map(f => f.role);
    const hit = lockedPacks(action, held, roles)[0]; if (!hit) return;
    throw new VaultError("SHARE", msg("share.readOnly", { name: held.packs[hit], pack: msg(`share.pack.${hit}` as import("../i18n/core").MessageKey) }));
  }
  /** The packs this device received through the relay while it is not a publisher under the signed grid, with each
   *  publisher's name; null on a publisher, without sharing, or with nothing received. */
  private async receivingPacks(): Promise<Map<string, string> | null> {
    const state = await this.relayStateRead(), signed = this.signedGrid(state);
    if (!state.epochs.length || !signed || gridPublisher(signed, this.identity.userId)) return null;
    const rows = (await this.requireEngine().conn.query("SELECT pack,publisher_name FROM shared_books WHERE via='relay'")).toArray();
    return rows.length ? new Map(rows.map(r => [String(r.pack), String(r.publisher_name)])) : null;
  }
  async licenceSet(envelope:import("../licence-policy").LicenceEnvelope|null,device:string,offline:boolean,problem:import("../licence-policy").LicenceProblem|""="",serverTime?:number){try{await this.licence.set(envelope,this.identity,device,offline,problem,serverTime);}catch{/* Invalid assertions clear authority but never prevent read-only unlock/recovery. */}this.tier=this.licence.effective(this.vaultTier);this.cloudOpened();return this.status();}
  private identity!: Scope;
  storage!: VaultStorage;
  private key: Key | null = null;
  private verifyRotation?: { passphrase: string; code?: string };
  private generation = "0";
  private lastSaved: string | null = null;
  private dirty = false;
  private recovered = false;
  /**
   * Pilot plan item 1 (12 Dec 2026): when an encrypted download was last prepared. Preparing a download is not a backup:
   * the browser cannot say whether the file was saved, so the backup date is recorded only when the person confirms it
   * (backupSaved), and it is the time the file was made, not the time of the confirmation.
   */
  private preparedBackup: string | null = null;
  /** Bytes of the last snapshot read or written (review flaw 11). */
  private snapshotSize = 0;
  /** Review flaw 16: an import committed but its totals rebuild failed twice; the next change rebuilds them. */
  private derivedStale = false;
  private tier: Tier = "starter";
  /** The capacity saved in the open vault (vault_meta.tier); `tier` is this capped by the licence (pre-pilot plan 4). */
  private vaultTier: Tier = "starter";
  private accessCache: Access | null = null;
  private viewAs: RoleId | null = null;
  private releaseLease: (() => void) | null = null;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private warnTimer: ReturnType<typeof setTimeout> | null = null;
  readonly studio = new Studio();
  // autoWarm: start the copy-on-write in the background right after unlock.
  // fixedIdleMs: an idle time for tests; the app leaves it unset and the vault's own setting applies.
  constructor(private onIdle: () => void, private fixedIdleMs?: number, private leaseWaitMs = LEASE_WAIT_MS, private autoWarm = true, private onWarn?: () => void) {}
  private preparedEngine: Promise<Engine> | null = null;
  async init(scope: Scope) {
    if (this.storage) throw new VaultError("STATE", msg("vault.workspaceIsAlreadySelected"));
    if (!navigator.storage?.getDirectory || !navigator.locks) throw new VaultError("BROWSER", msg("vault.useACurrentChrome"));
    this.identity = { ...scope }; this.storage = await VaultStorage.open(scope);
    const status = await this.status();
    // Only an empty engine is prepared. Authentication and the lease still
    // precede any snapshot attachment. Release it if nobody unlocks.
    if (status.exists && !this.demo) {
      const pending = this.preparedEngine = bootMemory();
      void pending.then(engine => {
        if (this.preparedEngine === pending) setTimeout(() => {
          if (this.preparedEngine !== pending) return;
          this.preparedEngine = null;
          void closeMemory(engine).catch(() => undefined);
        }, 15_000);
      }, () => { if (this.preparedEngine === pending) this.preparedEngine = null; });
    }
    return status;
  }
  private async lease() {
    if (this.releaseLease || this.demo) return; // Each Playground tab has its own in-memory vault: nothing to share a lease over.
    // Wait briefly instead of failing at once: right after a tab is closed or
    // crashes, the browser may not yet have released that tab's lease.
    const signal = AbortSignal.timeout(this.leaseWaitMs);
    await new Promise<void>((resolve, reject) => {
      navigator.locks.request(`rebatehq-vault-${this.storage.scope}`, { signal }, async () => {
        await new Promise<void>(release => { this.releaseLease = release; resolve(); });
      }).catch(error => reject(signal.aborted ? new VaultError("OTHER_TAB", msg("vault.thisVaultIsOpen")) : error));
    });
  }
  /** Background work (the folder pickup) must not count as the person being active. */
  private quiet = false;
  touch() {
    if (this.quiet) return;
    this.lastActive = Date.now(); this.armIdle();
    return { ok: true };
  }
  /** The idle lock time in use: the Owner's choice in this vault, or the default before it is read. */
  private idleChoice: IdleMinutes = DEFAULT_IDLE_MINUTES;
  private lastActive = 0;
  idleMinutes(): IdleMinutes { return this.idleChoice; }
  private idleTime() { return this.fixedIdleMs ?? this.idleChoice * 60_000; }
  /** Starts the idle timers from the person's last activity, so a changed setting never restarts the wait. */
  private armIdle() {
    if (this.timer) clearTimeout(this.timer);
    if (this.warnTimer) clearTimeout(this.warnTimer);
    this.timer = this.warnTimer = null;
    if (!this.engine || this.demo) return; // The Playground never locks: there is nothing to unlock it with.
    const left = Math.max(0, this.lastActive + this.idleTime() - Date.now());
    this.timer = setTimeout(this.onIdle, left);
    // A minute's warning before the idle lock, so nobody loses unsaved mapping by surprise (audit B-8).
    if (this.onWarn && left > LOCK_WARNING_MS) this.warnTimer = setTimeout(this.onWarn, left - LOCK_WARNING_MS);
  }
  /** Reads the setting from the open vault and applies a change at once. A vault from before schema 27 has the default. */
  private async loadIdle() {
    const row = await this.requireEngine().conn.query("SELECT value FROM workspace_prefs WHERE name='idle_minutes'").then(r => r.toArray()[0], () => undefined);
    const minutes = readIdle(row?.value);
    if (minutes !== this.idleChoice) { this.idleChoice = minutes; if (this.timer) this.armIdle(); }
    return minutes;
  }
  private async idleSave(minutes: IdleMinutes, action: string) {
    await this.write(action, { actor: this.identity.userId, minutes: String(minutes) }, async w => { await w.conn.query(`INSERT INTO workspace_prefs VALUES('idle_minutes',${sqlText(String(minutes))},${sqlText(this.identity.userId)},${sqlText(new Date().toISOString())}) ON CONFLICT(name) DO UPDATE SET value=excluded.value,updated_by=excluded.updated_by,updated_at=excluded.updated_at`); });
    await this.loadIdle();
  }
  /** PR 1.1: the workspace Owner picks the idle lock time. With sharing on, it joins the grid the Owner signs next. */
  async idleSet(minutes: unknown) {
    if (!isIdleMinutes(minutes)) throw new VaultError("IDLE", msg("idle.choose"));
    if ((await this.access()).role !== "owner") throw new VaultError("FORBIDDEN", msg("idle.ownerOnly"));
    const state = await this.relayStateRead(), signed = this.signedGrid(state);
    if (signed) {
      if (!signed.people.some(p => p.userId === this.identity.userId && p.role === "owner")) throw new VaultError("FORBIDDEN", msg("idle.ownerOnly"));
      await this.gridChange([{ kind: "idle", minutes }]);
    }
    await this.idleSave(minutes, "workspace.idle_lock_set");
    return this.status();
  }
  /** The idle time ran out while a job was running: warn now and lock a minute later unless the person comes back. */
  graceLock() {
    if (!this.engine) return;
    if (this.timer) clearTimeout(this.timer);
    if (this.warnTimer) clearTimeout(this.warnTimer);
    this.warnTimer = null; this.timer = setTimeout(this.onIdle, Math.min(LOCK_WARNING_MS, this.idleTime()));
    this.onWarn?.();
  }
  /** `ownerName` names the Pricing Owner at setup (the worker requires it; direct harness calls may omit it). */
  /** PR 1.5: a person whose computer still waits for approval sets their vault up now, so that Approve is the last step. */
  create(passphrase: string, tier: Tier, ownerName?: string, recovery?: string) { return this.licence.whileWaiting(() => this.createNow(passphrase, tier, ownerName, recovery)); }
  private async createNow(passphrase: string, tier: Tier, ownerName?: string, recovery?: string) {
    this.licence.assert(); tier=this.licence.effective(tier);
    if (this.engine || await this.storage.exists()) throw new VaultError("EXISTS", msg("vault.aVaultAlreadyExists"));
    if (!["starter", "professional", "scale"].includes(tier)) throw new VaultError("TIER", msg("vault.chooseASupportedPlan"));
    // 11 Dec 2026 QA: a name is stored as plain text. A message reference (the Playground owner) used to be stored with its
    // hidden key, which showed as stray characters wherever the name is printed as is, such as "Recorded by".
    const owner = ownerName === undefined ? undefined : pricing.label(plainText(ownerName));
    await this.lease();
    try {
      // PR 2.3: every new vault has a recovery code from its first save, and that save is read back with the passphrase and with the code.
      if (!this.demo) { this.key = await enrolledKey(passphrase, recovery ?? "", this.storage.scope); this.verifyRotation = { passphrase, code: recovery }; }
      passphrase = ""; recovery = "";
      this.engine = await openMemory(); this.vaultTier = tier; this.tier = tier;
      await this.engine.conn.query(`BEGIN; ${V1_SQL} INSERT INTO vault_meta VALUES(1,1,${sqlText(tier)},${sqlText(this.storage.scope)},${sqlText(GENESIS)},0)`);
      await appendAudit(this.engine, "vault.created", { schema_version: "1" });
      await this.engine.conn.query("COMMIT");
      await this.migrate(); this.dirty = true; await this.save(); this.verifyRotation = undefined;
      if (owner !== undefined) await this.setupOwner(owner);
      await this.dropDownload(); this.touch(); return this.status();
    } catch (error) { await this.dispose(); if (error instanceof VaultError && error.code === "SAVE") throw new VaultError("SAVE", msg("vault.initialVaultSetupCould")); throw error; }
    finally { this.verifyRotation = undefined; }
  }
  /** The person creating the vault is its first Owner and names themselves Pricing Owner (required at setup). */
  private async setupOwner(name: string) {
    const id = this.identity.userId, at = new Date().toISOString();
    await this.write("pricing.owner_set", { actor: id, setup: "true" }, async e => { await e.conn.query(`INSERT INTO pricing_settings VALUES(1,${sqlText(id)},${sqlText(name)},7); ${roles.seedSql(id, name, at)} UPDATE vault_meta SET pricing_revision=pricing_revision+1 WHERE id=1`); });
    this.accessCache = null;
  }
  private async migrate() {
    const engine = this.requireEngine();
    const version = Number((await engine.conn.query("SELECT schema_version FROM vault_meta WHERE id=1")).toArray()[0]?.schema_version);
    const sql = upgradeSql(version);
    if (!sql) return;
    await makeWritable(engine);
    // v5 adds the margin pre-aggregate; build it from the lines already in the vault.
    // Review flaw 12: any failure, the upgrade statements included, rolls back to the old version in memory; nothing
    // is saved, so the encrypted snapshot on disk is unchanged and the next open tries again. The person gets the
    // upgrade's own message rather than "wrong passphrase".
    await engine.conn.query("BEGIN");
    try {
      await engine.conn.query(`${sql} ${version < 5 ? REBUILD_SQL : ""} UPDATE vault_meta SET schema_version=${SCHEMA_VERSION} WHERE id=1`);
      await appendAudit(engine, "vault.schema_upgraded", { from: String(version), to: String(SCHEMA_VERSION) }); await engine.conn.query("COMMIT"); this.dirty = true;
    } catch {
      await engine.conn.query("ROLLBACK").catch(() => undefined);
      throw new VaultError("UPGRADE", msg("vault.upgradeFailed", { from: String(version), to: String(SCHEMA_VERSION) }));
    }
  }
  async unlock(passphrase: string, progress?: Progress, recovery = false) {
    if (this.engine) throw new VaultError("STATE", msg("vault.theVaultIsAlready"));
    await this.lease();
    // QA 30 Nov 2026: the engine takes 2 to 3 seconds to start whatever the vault's size, so it starts while the snapshot
    // is decrypted. A wrong passphrase still reads as one; the engine started for it is closed.
    let booting: Promise<{ engine?: Engine }> | null = null;
    const stage = (key: "vault.unlockStage.decrypt" | "vault.unlockStage.engine" | "vault.unlockStage.check", done: number) => progress?.(msg(key), String(done), "3", "save");
    try {
      const candidates = await this.storage.candidates();
      if (!candidates.length) throw new VaultError("RECOVERY", msg("vault.noValidVaultPointer"));
      const t0 = performance.now(), times: Record<string, number> = {}; let clock = t0; const lap = (k: string) => { const now = performance.now(); times[k] = Math.round(now - clock); clock = now; };
      stage("vault.unlockStage.decrypt", 0);
      booting = (this.preparedEngine ?? bootMemory()).then(engine => ({ engine }), () => ({}));
      this.preparedEngine = null;
      let decoded: Awaited<ReturnType<typeof decrypt>> | null = null, chosen = candidates[0];
      // Never silently roll back to a predecessor with a revoked code.
      for (const candidate of recovery ? candidates.slice(0, 1) : candidates) {
        if (recovery && candidate.recovered) break;
        try {
          const value = await decrypt(await this.storage.file(candidate.name), passphrase, this.storage.scope, recovery);
          if (candidate.sequence !== null && candidate.sequence !== value.sequence) { value.bytes.fill(0); continue; }
          decoded = value; chosen = candidate; break;
        } catch { /* Try only retained, committed pointers; never orphan files. */ }
      }
      passphrase = "";
      if (!decoded) throw new VaultError("UNLOCK_FAILED", msg("vault.wrongPassphraseOrDamaged"));
      this.key = decoded.key; this.generation = decoded.sequence; this.snapshotSize = decoded.bytes.byteLength; lap("decrypt");
      // The passphrase was right once decrypt succeeded: an engine that fails to start is not a "wrong passphrase" (audit B-11).
      stage("vault.unlockStage.engine", 1);
      const booted = (await booting).engine; booting = null;
      if (!booted) throw new VaultError("ENGINE", msg("vault.engineFailed"));
      this.engine = booted; lap("engineWait");
      try { await attachSnapshot(booted, decoded.bytes); } // one engine; registered RAM buffer only
      catch { throw new VaultError("ENGINE", msg("vault.engineFailed")); }
      lap("attach"); stage("vault.unlockStage.check", 2);
      this.storage.activeHead = { format: 1, current: chosen.name, previous: null, sequence: decoded.sequence, savedAt: chosen.savedAt || "" };
      const rows = (await this.engine.conn.query("SELECT scope,tier FROM vault_meta WHERE id=1")).toArray();
      if (rows.length !== 1 || rows[0].scope !== this.storage.scope || !["starter", "professional", "scale"].includes(String(rows[0].tier))) throw new Error("metadata");
      this.vaultTier = rows[0].tier as Tier; this.tier = this.licence.effective(this.vaultTier);
      const audit = await verifyAudit(this.engine); if (!audit.valid) throw new VaultError("AUDIT", msg("vault.theVaultAuditChain")); lap("audit");
      this.recovered = chosen.recovered; this.lastSaved = chosen.savedAt;
      await this.migrate(); if (this.dirty) await this.save(); lap("migrate"); this.unlockTimings = times;
      await this.dropDownload(); this.cloudOpened(); // PR 4.3: a change that did not reach the cloud copy before
      if (this.autoWarm) { let resolve: (copied: boolean) => void = () => undefined; this.warmDone = { promise: new Promise<boolean>(r => { resolve = r; }), resolve }; this.warmLatest = Date.now() + WARM_LATEST_MS; this.scheduleWarm(); }
      this.touch(); return this.status();
    } catch (error) {
      if (booting) void booting.then(r => r.engine ? closeMemory(r.engine) : undefined).catch(() => undefined);
      await this.dispose(); if (error instanceof VaultError && error.code === "SAVE") throw new VaultError("SAVE", msg("vault.theSchemaUpgradeCould")); throw error instanceof VaultError ? error : new VaultError("UNLOCK_FAILED", msg("vault.wrongPassphraseDamagedVault")); }
  }
  /**
   * Audit B-3: "Start again on this device" for a forgotten passphrase. Deletes this vault's files on this device only,
   * while it is locked and not open in another tab (the vault lease). An encrypted backup and its passphrase bring the
   * data back; the restore card shows once no vault exists.
   */
  async vaultReset() {
    if (this.engine) throw new VaultError("STATE", msg("vault.reset.lockFirst"));
    await this.lease();
    try { await this.withoutUpload(() => this.storage.clear()); this.recovered = false; this.lastSaved = null; this.generation = "0"; }
    finally { this.releaseLease?.(); this.releaseLease = null; }
    return this.status();
  }
  /**
   * PR 4.7: does the person's cloud copy hold the very vault that is on this disk, in a way they can open? Read from the disk each time: another tab may have
   * saved. A switch that is off notes no changes, so then there is no telling; and a copy the server gives nobody (no plan, no permission) is no copy.
   */
  private async copyHolds(signal: AbortSignal): Promise<Leaving> {
    const { directory, scope } = this.storage, saved = await this.storage.readHead(); if (!saved) return "none";
    const r = await recordFile(directory, scope).read(); if (!r.on) return "noCopy"; if (!this.licence.claims) return "unknown";
    let head: VaultHead; try { head = await this.cloudHead(AbortSignal.any([signal, AbortSignal.timeout(10_000)])); } catch (e) { if (!(e instanceof SyncError)) throw e; return e.code === "OFF" || e.code === "ACCESS" ? "noCopy" : "unknown"; }
    const newest = head.ready ? newestOf(head) : null; if (!newest || !r.agreed) return "noCopy";
    // Only the very copy this vault agrees with. A newer one of another computer need not hold what is here: that computer may have gone on with its own vault
    // over a damaged copy (cloudKeep), or started again after a delete.
    if (newest.version !== r.agreed.version) return "behind";
    return unsent(r) || r.sent?.snapshot !== saved.current ? "unsent" : "safe";
  }
  /** Something this person changed for the team that has not gone out. It would be lost: another computer never sends it for this one. */
  private async teamWaits(): Promise<boolean> {
    const state = await this.relayStateRead(); if (!state.epochs.length) return false; if (state.gridChanges?.length || state.confirmed?.length || state.pending || state.pendingEpoch || this.publishDueAt || this.republishAt) return true;
    const signed = this.signedGrid(state); if (!signed) return true; // nobody can tell
    if (!gridPublisher(signed, this.identity.userId)) return false;
    // `findUnsent` looks closely, but only where it could also send; without that nobody knows, and "no" would lose a price.
    if (!this.licence.claims || !this.licence.writable || this.licence.tier === "starter") return true;
    return await this.findUnsent() || Number((await this.requireEngine().conn.query("SELECT count(*) AS n FROM shared_edits WHERE kind<>'kept'")).toArray()[0].n) > 0;
  }
  /** Before anything is done: what the box at sign-out may promise. An open vault that only has to be sent first says `unsent`. */
  async leaveCheck(signal: AbortSignal): Promise<{ state: Leaving }> {
    if (this.demo || !this.storage) return { state: "none" }; const state = await this.copyHolds(signal); if (state !== "safe") return { state };
    return { state: !this.engine ? "locked" : this.dirty ? "unsent" : await this.teamWaits() ? "team" : "safe" };
  }
  /**
   * PR 4.7: removes the vault from this computer. First everything goes where it belongs: the last change to disk, the team's part to the team, the vault to the
   * cloud copy. Then the vault is locked, and the last look at the server and the removal happen under one lease, so no other tab can save in between.
   * Without `lose` it removes only what the copy holds; otherwise the vault stays, and the answer says why.
   */
  async leaveRemove(lose: boolean, signal: AbortSignal, progress?: Progress): Promise<{ removed: boolean; state: Leaving }> {
    if (this.demo || !this.storage || !await this.storage.readHead()) return { removed: false, state: "none" };
    let state: Leaving = this.engine ? "safe" : "locked"; const cloud = this.cloud()!, stop = () => { void cloud.end(); }; signal.addEventListener("abort", stop, { once: true });
    try {
      if (this.engine) {
        if (this.dirty) await this.save();
        // The same rounds as the minute's check, now: a role change or an approval is signed, prices are sent.
        for (let round = 0; round < 3 && !signal.aborted && await this.teamWaits(); round++) { this.lastBackground = 0; this.autoRotateAt = 0; if (this.publishDueAt) this.publishDueAt = Math.min(this.publishDueAt, Date.now()); await this.relayBackground().catch(() => false); }
        if (await this.teamWaits()) { await this.sendBeforeLock(); if (await this.teamWaits()) state = "team"; } if (this.dirty) await this.save();
        if (state === "team" && !lose) return { removed: false, state };
        // Stopped before the upload began: nothing was running yet that could be ended, so it must not begin.
        if (signal.aborted) return { removed: false, state: "unknown" };
        const record = recordFile(this.storage.directory, this.storage.scope), r = await record.read(), now = this.storage.activeHead!.current;
        if (r.on && !r.behind && r.sent?.snapshot !== now) {
          // Also what only the team sent, or a change whose note was lost: what goes has to be exactly what the copy holds.
          await record.update(x => ({ ...x, edit: this.generation, sent: null })); const watch = setInterval(() => { const p = cloud.progress; if (p) progress?.(msg("leave.saving"), String(p.done), String(p.total)); }, 500);
          try { await cloud.complete(signal); } finally { clearInterval(watch); }
        }
        // Looked at while the vault is still open, so that "Try again" can send once more.
        if (!lose) { const holds = await this.copyHolds(signal); if (signal.aborted || holds !== "safe") return { removed: false, state: holds === "safe" ? "unknown" : holds }; }
        if (signal.aborted) return { removed: false, state: "unknown" }; await this.dispose();
      }
      if (state === "locked" && !lose) return { removed: false, state };
      await this.lease();
      try {
        return await this.withoutUpload(async () => {
          const holds = await this.copyHolds(signal); if (holds !== "safe") state = holds; if (state !== "safe" && !lose) return { removed: false, state };
          if (signal.aborted) return { removed: false, state: state === "safe" ? "unknown" : state }; await this.storage.clear(); this.recovered = false; this.lastSaved = null; this.generation = "0"; this.fetched = null; this.seen = { known: "none", head: null };
          for (const forget of [forgetImportFolder, forgetBackupConfig]) await forget(this.storage.scope).catch(() => undefined); return { removed: true, state };
        });
      } finally { this.releaseLease?.(); this.releaseLease = null; }
    } finally { signal.removeEventListener("abort", stop); if (signal.aborted && this.engine) await cloud.saved().catch(() => undefined); } // stopped, not switched off: the change goes out by itself later
  }
  /**
   * Audit B-3: change the passphrase. The current one is checked against the saved snapshot, the vault is saved again
   * under a key from the new one, and every older snapshot on this device is removed, so the old passphrase opens nothing
   * here. Backups already downloaded keep the passphrase they were made with.
   */
  async recoverVault(code: string, next: string, file?: Blob, progress?: Progress, from: "file" | "cloud" = "file") {
    if (this.engine || this.demo || !/^[0-9A-F]{40}$/.test(code) || code === next)
      throw new VaultError("PASSPHRASE", msg("recovery.invalid"));
    const fresh = await deriveKey(next);
    if (file) return this.backupRestore(file, code, { fresh, next }, progress, from);
    await this.unlock(code, undefined, true);
    try { return await this.withoutUpload(async () => {
      this.key = fresh;
      this.verifyRotation = { passphrase: next };
      await this.write("vault.passphrase_changed", { method: "recovery" }, async () => undefined);
      try { await this.storage.dropOlder(); }
      catch { throw new VaultError("SAVE", msg("vault.passphrase.cleanupFailed")); }
      return await this.status();
    }); } catch (error) { await this.dispose(); throw error; }
    finally { this.verifyRotation = undefined; }
  }

  async passphraseChange(current: string, next: string, enroll?: string) {
    this.requireEngine();
    if (typeof current !== "string" || typeof next !== "string" || (enroll === undefined ? next === current : next !== current)) throw new VaultError("PASSPHRASE", msg("vault.passphrase.same"));
    const head = this.storage.activeHead;
    if (!head) throw new VaultError("STATE", msg("vault.unlockYourVaultFirst"));
    try { const check = await decrypt(await this.storage.file(head.current), current, this.storage.scope); check.bytes.fill(0); }
    catch { throw new VaultError("PASSPHRASE", msg("vault.passphrase.currentWrong")); }
    current = "";
    // PR 4.6: the other computer's newer copy still opens with the present passphrase, and taking it would bring that one back. Without a connection the change goes on; it reaches the cloud copy later.
    if (!this.demo && this.licence.claims && !this.cloud()?.busy() && await checkBehind({ head: async () => this.cloudTransport(AbortSignal.timeout(10_000)).head() }, recordFile(this.storage.directory, this.storage.scope)).catch(() => null)) throw new VaultError("BEHIND", msg("cloud.behind"));
    const key = enroll === undefined ? await deriveKey(next) : await enrolledKey(next, enroll, this.storage.scope);
    // PR 4.3: an upload of the vault under the old passphrase must not become the newest copy now.
    await this.withoutUpload(async () => {
    this.verifyRotation = { passphrase: next, code: enroll }; next = "";
    const old = this.key; this.key = key;
    try { await this.write("vault.passphrase_changed", enroll ? { method: "enroll" } : {}, async () => undefined); }
    catch (error) { this.key = old; throw error; }
    finally { this.verifyRotation = undefined; }
    try { await this.storage.dropOlder(); } catch { throw new VaultError("SAVE", msg("vault.passphrase.cleanupFailed")); }
    });
    return this.status();
  }
  private requireEngine() { if (!this.engine) throw new VaultError("LOCKED", msg("vault.unlockYourVaultFirst")); return this.engine; }
  async save() {
    const engine = this.requireEngine();
    if (this.demo) { this.dirty = false; return this.status(); } // Open Playground: nothing is ever saved.
    if (!this.dirty) return this.status();
    // PR 3.5: an edit of shared data is noted in the same save that stores it. If noting fails the edit is still saved; it is noted after the command.
    if (this.noting) { const packs = this.noting; this.noting = null; this.noted = await this.noteEdits(packs).then(() => true, () => false); }
    const bytes = await snapshotBytes(engine, snapshotTimeout(this.snapshotSize));
    if (bytes.byteLength > MAX_VAULT_BYTES) {
      const size = mib(bytes.byteLength); bytes.fill(0);
      throw new VaultError("SAVE", msg("vault.size.tooLarge", { size, limit: mib(MAX_VAULT_BYTES) }));
    }
    const cloud = this.cloud(), newKey = !!this.verifyRotation, own = this.ownChange || this.cloudOwed || newKey;
    try {
      const sequence = (BigInt(this.generation) + BigInt(1)).toString(), publish = () => publishWithRetry(() => this.storage.publish(bytes, this.key!, sequence, this.verifyRotation));
      // PR 4.3: a fault in keeping the cloud copy's record never costs the save.
      if (own) await cloud?.edited(sequence, newKey).catch(() => undefined);
      const head = await publish().catch(async error => {
        // An older snapshot, kept only for the upload, takes room that this save needs more: give it up, once.
        const held = this.storage.sending; if (!held || classifySaveError(error) !== "quota" || !await this.storage.discard(held)) throw error;
        this.cloudOwed = true; await cloud!.end(); return publish();
      });
      this.generation = sequence; this.lastSaved = head.savedAt; this.dirty = false; this.snapshotSize = bytes.byteLength;
    } catch (error) { this.cloudOwed ||= own; throw new VaultError("SAVE", saveMessage(classifySaveError(error))); }
    finally { if (bytes.byteLength) bytes.fill(0); }
    // The list may have changed with this save. A yes that has just come sends what was waiting for it.
    const now = cloud ? await this.noteCopies().catch(() => false) : false;
    if (own || this.cloudOwed) { this.cloudOwed = false; await cloud?.saved().catch(() => undefined); if (newKey) await cloud?.now().catch(() => undefined); } else if (now) void cloud!.opened().catch(() => undefined);
    return this.status();
  }
  /** Resolves when the background copy finishes (true) or failed (false); null when not running. */
  warmup() { return this.engine?.warming ?? this.warmDone?.promise ?? null; }
  // QA 30 Nov 2026 (first report after unlock: 6.3 s at 1M lines, 10.4 s at 2M): the copy for the first change is
  // secondary work, and the engine runs one statement at a time, so it no longer starts with the unlock. It starts once
  // the page has made no request for WARM_QUIET_MS (the first screen's reports run on an idle engine), WARM_LATEST_MS
  // after the unlock at the latest, or at once when a change needs it. `warmup()` resolves when it has finished, as before.
  private warmTimer: ReturnType<typeof setTimeout> | null = null; private warmLatest = 0;
  private warmDone: { promise: Promise<boolean>; resolve: (copied: boolean) => void } | null = null;
  private pageBusy = 0;
  /** The worker runs each page request through this, so the deferred copy waits for a quiet moment. */
  async pageWork<T>(work: () => Promise<T>): Promise<T> { this.pageBusy++; if (this.warmTimer) this.scheduleWarm(); try { return await work(); } finally { this.pageBusy--; } }
  private scheduleWarm() {
    if (this.warmTimer) clearTimeout(this.warmTimer);
    const wait = Math.max(0, Math.min(WARM_QUIET_MS, this.warmLatest - Date.now()));
    this.warmTimer = setTimeout(() => { this.warmTimer = null; if (!this.engine) return; if (this.pageBusy > 0 && Date.now() < this.warmLatest) this.scheduleWarm(); else void this.warmNow(); }, wait);
  }
  /** Start the deferred copy now; resolves like `warmup()`. */
  warmNow() {
    const engine = this.engine, done = this.warmDone;
    if (!engine || !done) return this.warmup();
    if (this.warmTimer) { clearTimeout(this.warmTimer); this.warmTimer = null; }
    this.warmDone = null;
    const copy = startWarmup(engine) ?? Promise.resolve(engine.warm === "writable");
    void copy.then(done.resolve, () => done.resolve(false));
    return copy;
  }
  /** Wait for the background copy (or do it now) before the first change. */
  private async writable(progress?: Progress) {
    this.licence.assert();
    const engine = this.requireEngine();
    if (this.dirty && !this.oneSave) throw new VaultError("SAVE", msg("vault.saveThePendingChange"));
    if (engine.warm !== "writable") { progress?.(engine.warm === "copying" || engine.warm === "copied" ? msg("vault.finishingPreparingTheVault") : msg("vault.preparingTheVaultFor"), "0", "1"); void this.warmNow(); await makeWritable(engine); }
    return engine;
  }
  private async recipes() { return loadRecipes(this.requireEngine()); }
  async studioState() {
    const state = this.studio.state(await this.recipes());
    if (this.demo) return state;
    const limit = LICENCE_LIMITS[this.tier].lines;
    const used = (await this.requireEngine().conn.query(
      "SELECT (SELECT count(*) FROM sales_lines) + (SELECT count(*) FROM purchases) AS used_lines"
    )).toArray()[0].used_lines;
    return { ...state, capacity:{limit,batch:importLimit(this.tier),remaining:Math.max(0,limit-Number(used))} };
  }
  async studioAdd(files: File[], replaces: string | null = null) { const e = this.requireEngine(); await this.studio.add(files, await this.recipes(), replaces, await workspaceCurrency(e), { parquet: parquetReader(e) }); return this.studioState(); }
  // 7F-2 folder re-import: the remembered folder handle, and adding the folder's files that match a saved recipe.
  async folderGet() { const d = await importFolder(this.storage.scope); return { directory: d, name: d?.name ?? null }; }
  async folderSet(directory: FileSystemDirectoryHandle | null) { await storeImportFolder(this.storage.scope, directory ?? null); return this.folderGet(); }
  // Roadmap 15.1: scheduled pickup from the remembered folder, only while the app is open and unlocked, and only with
  // the read permission already granted in this session (the worker cannot show a prompt). New files a saved recipe
  // recognises are added to Import Studio; with "import automatically" on, a batch with nothing to decide is imported
  // under the signed-in person's role and audited as usual; anything else waits for review. A batch someone is
  // preparing is never touched, and the check does not keep the vault from locking.
  async folderPickup() { const scope = this.storage.scope, c = await pickupConfig(scope), d = await importFolder(scope); return { ...c, name: d?.name ?? null, permission: d ? await readPermission(d) : null }; }
  async folderPickupSet(every: unknown, auto: unknown) { const scope = this.storage.scope, v = checkPickupSettings(every, auto); await storePickupConfig(scope, { ...await pickupConfig(scope), ...v }); return this.folderPickup(); }
  async folderPickupDue(): Promise<PickupResult | null> {
    if (!this.engine || this.dirty || this.demo) return null;
    const scope = this.storage.scope, c = await pickupConfig(scope);
    if (!pickupDue(c, Date.now())) return null;
    const d = await importFolder(scope);
    if (!d || await readPermission(d) !== "granted") return null; // retried on the next tick once permission is granted
    if (!(await this.access()).caps.includes("data") || (await this.studioState()).files.length) return null;
    const at = new Date().toISOString(); let result: PickupResult;
    this.quiet = true;
    try {
      const files = await folderFiles(d, name => !!kindOf(name));
      const st = files.length ? await this.studioFolder(files) : null, added = st?.folder.added.length ?? 0, skipped = st?.folder.skipped.length ?? 0;
      let imported = false;
      // Review R1: the page's commands pass sharedGuard in dispatch; this background import must too, or a receiving
      // seat would write data its publisher shares. A refusal leaves the files staged for review.
      const shared = added && c.auto && this.licence.writable ? await this.sharedGuard("studioCommit").then(() => false, () => true) : false;
      let reason: PickupResult["reason"] = !added ? undefined : !c.auto ? "manual" :
        await this.cloudBehind() ? "behind" : !this.licence.writable ? "readonly" : shared ? "shared" : undefined;
      if (added && !reason) {
        const planned = await this.studioPlan(new AbortController().signal, () => undefined);
        reason = reviewReason(planned.report, planned.files.map(f => f.role));
        if (!reason) { this.ownChange = true; try { await this.studioCommit(false, () => undefined); } finally { this.ownChange = false; } imported = true; await this.sharedChanged(); }
      }
      result = { at, added, skipped, imported, reason, review: added > 0 && !imported, error: false };
    } catch (e) {
      const review = (await this.studioState()).files.length > 0;
      result = { at, added: 0, skipped: 0, imported: false, review, error: true,
        reason: e instanceof StudioError && e.code === "ROW_CAP" ? "cap" : undefined };
    }
    finally { this.quiet = false; }
    await storePickupConfig(scope, { ...c, last: at, result });
    return result;
  }
  async studioFolder(files: File[]) {
    const e = this.requireEngine();
    if (!Array.isArray(files) || files.length > 500 || !files.every(f => f instanceof File)) throw new VaultError("FOLDER", msg("folder.invalid"));
    const known = new Set((await e.conn.query("SELECT fingerprint FROM import_batches WHERE fingerprint IS NOT NULL")).toArray().map(r => String(r.fingerprint)));
    const fresh: File[] = [], skipped: { name: string; reason: string }[] = [];
    for (const f of files) {
      if (!kindOf(f.name)) { skipped.push({ name: f.name, reason: msg("folder.skipKind") }); continue; }
      if (f.size > 0 && known.has(await fileFingerprint(f))) { skipped.push({ name: f.name, reason: msg("folder.skipImported") }); continue; }
      fresh.push(f);
    }
    const r = await this.studio.addMatching(fresh, await this.recipes(), await workspaceCurrency(e), { parquet: parquetReader(e) });
    this.touch();
    return { ...(await this.studioState()), folder: { added: r.added, skipped: [...skipped, ...r.skipped] } };
  }
  async studioUpdate(id: string, settings: SettingsPatch = {}, role?: Role | null, extra: { erp?: ErpProfile; field?: { name: string; source: FieldSource }; confirmed?: boolean; range?: { from: string | null; to: string | null } } = {}) {
    this.requireEngine(); await this.studio.update(id, { ...settings, ...(role !== undefined ? { role } : {}), ...extra }); return this.studioState();
  }
  async studioDrop(id: string) { this.requireEngine(); this.studio.drop(id); return this.studioState(); }
  async studioClear() { this.requireEngine(); this.studio.clear(); return this.studioState(); }
  private rebateTier(){if(this.licence.tier==='starter')throw new VaultError('LICENCE',msg('rebate.proRequired'));}
  private async rebateImportGuard(source?:string){
    const roles=source?[(await this.requireEngine().conn.query(`SELECT coalesce(k.kind,s.role) AS role FROM source_files s LEFT JOIN source_kinds k ON k.source_id=s.id WHERE s.id=${sqlText(source)}`)).toArray()[0]?.role]:(await this.studioState()).files.map(f=>f.role);
    if(roles.some(role=>role==='rebate_agreement'||role==='purchases')){this.rebateTier();await this.guard('rebateManage');}
  }
  /** The vault data version the reviewed plan was made against (audit 1.3): Import refuses a plan made before another change. */
  private planVersion: number | null = null;
  async studioPlan(signal: AbortSignal, progress: Progress) { await this.rebateImportGuard();await this.studio.plan(this.requireEngine(), this.tier, signal, progress, this.demo); this.planVersion = this.dataVersion; return this.studioState(); }
  async studioCommit(acknowledge: boolean, progress: Progress) {
    await this.rebateImportGuard();
    if (this.planVersion !== this.dataVersion) throw new VaultError("STUDIO", msg("studio.planStale"));
    const engine = await this.writable(progress);
    progress(msg("vault.loadingRowsIntoThe"), "0", "1");
    const result = await this.studio.commit(engine, acknowledge);
    // The rows are committed. Review flaw 16: a failed totals rebuild is tried once more; if it fails again the rows are
    // still saved, the totals are rebuilt with the next change, and the person is told (Reconciliation shows the gap).
    this.dirty = true; progress(msg("vault.updatingMarginTotals2"), "0", "1");
    const rebuilt = await this.derived(engine, false).then(() => true, () => this.derived(engine, false).then(() => true, () => false));
    this.derivedStale = !rebuilt;
    progress(msg("vault.savingEncryptedSnapshot"), "0", "1", "save"); await this.save();
    progress(msg("vault.saved"), "1", "1", "save"); this.touch();
    return { status: await this.status(), studio: await this.studioState(), result: rebuilt ? result : { ...result, totalsStale: true } };
  }
  async studioDownload(id: string, signal: AbortSignal) { this.requireEngine(); return this.studio.download(id, signal); }
  async studioZip(signal: AbortSignal) { this.requireEngine(); return this.studio.zip(signal); }
  async recipeSave(id: string, name: string) {
    const recipe = this.studio.recipeFor(id, name), engine = await this.writable();
    await engine.conn.query("BEGIN");
    try { await engine.conn.query(recipeSql(recipe)); await appendAudit(engine, "recipe.saved", { name: recipe.name, profile: recipe.profile }); await engine.conn.query("COMMIT"); }
    catch (error) { await engine.conn.query("ROLLBACK"); throw error; }
    this.dirty = true; await this.save(); return this.studioState();
  }
  /** Playground phase 3: the column recipe as a small file (header names and field choices only). */
  async recipeExport(id: string, name: string) {
    this.requireEngine();
    const { recipe, headers } = this.studio.recipeExport(id, name);
    return { text: recipeFileText(recipe, headers) };
  }
  /** Loads a recipe file kept from the Playground, so the first real import matches its columns. */
  async recipeImport(text: string) {
    const recipe = parseRecipeFile(text);
    if (!recipe) throw new VaultError("RECIPE", msg("import.recipeFileInvalid"));
    const engine = await this.writable();
    await engine.conn.query("BEGIN");
    try { await engine.conn.query(recipeSql(recipe)); await appendAudit(engine, "recipe.imported", { name: recipe.name, profile: recipe.profile }); await engine.conn.query("COMMIT"); }
    catch (error) { await engine.conn.query("ROLLBACK"); throw error; }
    this.dirty = true; await this.save(); return this.studioState();
  }
  async recipeApply(id: string, recipeId: string) {
    const recipe = (await this.recipes()).find(r => r.id === recipeId);
    if (!recipe) throw new VaultError("RECIPE", msg("vault.thatRecipeNoLonger"));
    this.studio.apply(id, recipe); return this.studioState();
  }
  async sources() { return listSources(this.requireEngine()); }
  async sourceRemove(id: string) {
    const engine = await this.writable();
    const cleanup = await removeSource(engine, id);
    this.dirty = true; await this.derived(engine, false); await this.save(); this.touch();
    return { status: await this.status(), cleanup };
  }
  async fixGroups() { return fixGroups(this.requireEngine()); }
  async fixRows(sourceId: string, code: string, offset = 0) { return fixRows(this.requireEngine(), sourceId, code, offset); }
  /** Bulk or row-level correction; audited and saved like any other change. */
  async fixSet(sourceId: string, code: string, field: string, value: string, rows: number[] | null = null) {
    const engine = await this.writable(), { sql } = await fixSetSql(engine, sourceId, code, field, value, rows);
    await engine.conn.query("BEGIN");
    try { await engine.conn.query(sql); await appendAudit(engine, "fixlater.corrected", { source_id: sourceId, code, field, rows: rows ? String(rows.length) : "group" }); await engine.conn.query("COMMIT"); }
    catch (error) { await engine.conn.query("ROLLBACK"); throw error; }
    this.dirty = true; await this.save(); this.touch(); return fixGroups(engine);
  }
  async fixDismiss(sourceId: string, code: string, rows: number[] | null = null) {
    const engine = await this.writable();
    await engine.conn.query("BEGIN");
    try { await engine.conn.query(dismissSql(sourceId, code, rows)); await appendAudit(engine, "fixlater.dismissed", { source_id: sourceId, code, rows: rows ? String(rows.length) : "group" }); await engine.conn.query("COMMIT"); }
    catch (error) { await engine.conn.query("ROLLBACK"); throw error; }
    this.dirty = true; await this.save(); this.touch(); return { status: await this.status(), groups: await fixGroups(engine) };
  }
  async fixRecheck(sourceId: string, code: string) {
    await this.rebateImportGuard(sourceId);
    const engine = await this.writable(), out = await recheck(engine, sourceId, code, this.tier);
    if (out.loaded !== "0") { this.dirty = true; await this.derived(engine); await this.save(); }
    this.touch(); return { status: await this.status(), groups: await fixGroups(engine), ...out };
  }
  async health() { return health(this.requireEngine()); }
  /** Load the fictional Playground through the normal import path, into a vault with no other data. */
  async playgroundLoad(progress: Progress) {
    const engine = await this.writable(progress), existing = await listSources(engine);
    if (existing.some(s => !s.name.startsWith(PLAYGROUND_PREFIX))) throw new VaultError("PLAYGROUND", msg("vault.thePlaygroundLoadsOnly"));
    if (existing.length) throw new VaultError("PLAYGROUND", msg("vault.thePlaygroundIsAlready"));
    const { files, manifest } = generatePlayground();
    // Pre-pilot plan 3.1: on Professional and Scale, where supplier claims exist, the Playground also carries the public
    // walkthrough's supplier: its purchases file joins this batch, and its two claims are made after the commit.
    const supplierCase = this.tier !== "starter";
    this.studio.clear();
    await this.studio.add([...files, ...(supplierCase ? [playgroundPurchasesFile(), playgroundRebateFile()] : [])].map(f => new File([f.text], f.name, { type: "text/csv" })), []);
    await this.studio.plan(engine, this.tier, new AbortController().signal, progress);
    progress(msg("vault.loadingPlaygroundRows"), "0", "1");
    await this.studio.commit(engine, true);
    if (supplierCase) await loadPlaygroundClaims(engine, this.identity.userId, businessToday());
    this.dirty = true; progress(msg("vault.updatingMarginTotals"), "0", "1"); await this.derived(engine, false); await this.save(); this.touch();
    return { status: await this.status(), manifest };
  }
  async playgroundRemove() {
    const engine = await this.writable(), sources = (await listSources(engine)).filter(s => s.name.startsWith(PLAYGROUND_PREFIX));
    for (const s of sources) await removeSource(engine, s.id);
    if (sources.length) { this.dirty = true; await engine.conn.query(REMOVE_SAMPLE_SQL + REMOVE_PLAYGROUND_CLAIMS_SQL); await this.derived(engine); await this.save(); }
    return { status: await this.status(), removed: String(sources.length) };
  }
  /**
   * Playground Phase 2 (blueprint item 44 (4)): before the owner's own invoice file is loaded, every file in this tab's
   * in-memory vault is taken out, the sample included, so what follows comes from their file alone. The staged file in
   * the Studio is kept. Demo workers only: a real vault never runs this.
   */
  private demoRateEvidence?: { provider: string; effective: string };
  async demoClear(evidence?: { provider: string; effective: string }) {
    if (!this.demo) throw new VaultError("DEMO", msg("demo.onlyPlayground"));
    if (evidence && (!evidence.provider.trim() || evidence.provider.length > 48 ||
        /[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/.test(evidence.provider) ||
        isoDate(evidence.effective, "YYYY-MM-DD") !== evidence.effective)) {
      throw new VaultError("DEMO", msg("own.invalidEvidence"));
    }
    this.demoRateEvidence = evidence;
    const engine = await this.writable(), sources = await listSources(engine);
    for (const s of sources) await removeSource(engine, s.id);
    await engine.conn.query(REMOVE_SAMPLE_SQL + REMOVE_PLAYGROUND_CLAIMS_SQL);
    this.dirty = true; await this.derived(engine); await this.save();
    setPdfWatermark(plainText(msg("demo.uploadWatermark")));
    return { status: await this.status(), removed: String(sources.length) };
  }
  /**
   * Stress test plan F7 (15 Dec 2026): a refused own-file check used to leave the tab empty (0 lines) until a reload, because
   * the sample is taken out before the file is checked. This puts the sample back when nothing else is loaded, and keeps
   * the person's staged file in the Studio so they can fix its columns and check it again. Demo workers only.
   */
  async demoRestore(progress: Progress) {
    if (!this.demo) throw new VaultError("DEMO", msg("demo.onlyPlayground"));
    const engine = await this.writable(progress);
    if ((await listSources(engine)).length) return { status: await this.status(), restored: false };
    const putBack = this.studio.hold();
    try { await this.playgroundLoad(progress); } finally { putBack(); }
    this.demoRateEvidence = undefined; setPdfWatermark(plainText(msg("demo.pdfWatermark")));
    return { status: await this.status(), restored: true };
  }
  /** What the owner's own file shows: its dates, its lines, and the finder's findings split into definite losses and
   *  worth reviewing (lib/vault/demo.ts). Demo workers only. */
  async demoAudit(): Promise<DemoAudit> {
    if (!this.demo) throw new VaultError("DEMO", msg("demo.onlyPlayground"));
    const result = await this.leakFor(undefined, true), engine = this.requireEngine();
    const row = (await engine.conn.query("SELECT min(sale_date)::VARCHAR AS a, max(sale_date)::VARCHAR AS b FROM sales_lines WHERE line_kind='sale'")).toArray()[0] ?? {};
    const batch = (await engine.conn.query("SELECT source_currency, fx_rate, workspace_currency, imported_at FROM import_batches ORDER BY imported_at DESC LIMIT 1")).toArray()[0];
    const fx = batch ? { source: String(batch.source_currency), rate: String(batch.fx_rate), workspace: String(batch.workspace_currency), at: String(batch.imported_at), evidence: this.demoRateEvidence } : null;
    const missingCosts = result.checked.uncostedLines === "0" ? [] : (await engine.conn.query(
      "SELECT source_row, invoice_id, product_id FROM lf_lines WHERE cost_cents IS NULL ORDER BY source_row LIMIT 20"
    )).toArray().map(r => ({ row: String(r.source_row), invoice: String(r.invoice_id ?? ""), product: String(r.product_id) }));
    const split = splitAudit(result.findings);
    // Use the same active evidence tables and per-line maximum as Margin.
    for (const group of ["definite", "review"] as const) {
      if (split[group].length > 1) {
        const scope = await scopeTotals(engine, split[group].map(f => f.id));
        split[group === "definite" ? "definiteCents" : "reviewCents"] = scope.dedupedCents;
      }
    }
    this.touch();
    return { from: row.a == null ? null : String(row.a), to: row.b == null ? null : String(row.b), lines: result.checked.saleLines, uncosted: result.checked.uncostedLines, untiered: result.checked.untieredLines, ...split, fx, missingCosts, dedupedCents: result.dedupedCents };
  }
  // ---- Margin intelligence (chunk 4D) -------------------------------------------------
  private dataVersion = 0;
  // Roadmap 14.1 (audit B-7): leak results are kept per date window for the current data version, so Home (90 days)
  // and Margin (full history) each run the finder once and no longer throw each other's result away. The finder's
  // temporary tables hold only the last window it ran; `tables` names that window, for the evidence rows and totals.
  /** QA 30 Nov 2026: milliseconds per step of the last unlock (decrypt, engine, audit, migrate), for the benchmarks. */
  unlockTimings: Record<string, number> = {};
  private leakCache: { engine: Engine; version: number; results: Map<string, LeakResult>; tables: string | null } | null = null;
  /** After any change to sales lines: rebuild the pre-aggregate and reconcile it with the lines (same transaction).
   * Roadmap 14.2 (audit B-14): an import or a file removal already rebuilt the rebate accruals inside its own
   * transaction (where an overlapping agreement rolls the import back), so those callers pass `accruals: false`. */
  private async derived(engine: Engine, accruals = true) {
    await engine.conn.query("BEGIN");
    try {
      await this.financialBody(engine, accruals);
      await engine.conn.query("COMMIT");
    } catch (error) { await engine.conn.query("ROLLBACK").catch(() => undefined); throw error; }
    finally { this.dataVersion++; this.leakCache = null; this.dirty = true; }
  }
  private async financialBody(engine:Engine,accruals=true){
    if(accruals)await rebates.rebuildAccruals(engine);await engine.conn.query(await effectiveRebuildSql(engine));
    await engine.conn.query('UPDATE vault_meta SET pricing_revision=pricing_revision+1 WHERE id=1');
    const d=await findDifferences(engine);await engine.conn.query(await recordSql(d.found,new Date().toISOString()));
  }
  async supplierClaims(offset=0,grid?:unknown){this.rebateTier();return suppliers.claims(this.requireEngine(),offset,grid);}
  async supplierPurchases(offset=0,grid?:unknown,claimId?:string){this.rebateTier();return suppliers.purchases(this.requireEngine(),offset,grid,claimId);}
  async supplierProgress(offset=0,grid?:unknown){this.rebateTier();return suppliers.progress(this.requireEngine(),offset,grid);}
  async supplierClaimPreview(id:string){this.rebateTier();return suppliers.preview(this.requireEngine(),id);}
  async supplierClaimSave(input:suppliers.ClaimInput){this.rebateTier();const p=await suppliers.saveSql(this.requireEngine(),input,this.identity.userId);await this.write('supplier.claim_saved',{id:p.id,actor:this.identity.userId},e=>e.conn.query(p.sql).then(()=>undefined));return suppliers.preview(this.requireEngine(),p.id);}
  async supplierClaimStatus(id:string,status:suppliers.ClaimStatus){this.rebateTier();const sql=await suppliers.statusSql(this.requireEngine(),id,status);await this.write('supplier.claim_status',{id,status,actor:this.identity.userId},e=>e.conn.query(sql).then(()=>undefined));return suppliers.preview(this.requireEngine(),id);}
  async supplierClaimExport(id:string,format:'csv'|'xlsx',fingerprint:string){this.rebateTier();if(!['csv','xlsx'].includes(format))suppliers.bad();const p=await suppliers.exportPlan(this.requireEngine(),id,fingerprint),file=await freezeHeaders(claimExport(p,format));await this.write('supplier.claim_exported',{id,format,actor:this.identity.userId},async e=>{if(p.sql)await e.conn.query(p.sql);});return file;}
  // Roadmap 15.3: payments received against supplier claims, and the accrual export for finance.
  async supplierClaimBalance(id:string){this.rebateTier();return finance.balance(this.requireEngine(),id,businessToday());}
  // Pre-pilot audit B1/B2: a retry with the same request id records nothing new; a remittance on another claim of the
  // same supplier needs the split confirmed (supplierPaymentCheck tells the form first).
  async supplierPaymentRecord(input:finance.PaymentInput){this.rebateTier();const p=await finance.paymentSql(this.requireEngine(),input,this.identity.userId,new Date().toISOString(),businessToday());if(p.sql)await this.write('supplier.payment_recorded',{id:p.id,claim:String(input.claim),method:String(input.method),full:String(p.full),split:String(input.split===true),actor:this.identity.userId},e=>e.conn.query(p.sql).then(()=>undefined));return this.supplierClaimBalance(String(input.claim));}
  async supplierPaymentCheck(input:{claim:string;reference:string}){this.rebateTier();return finance.paymentCheck(this.requireEngine(),input,businessToday());}
  async supplierClaimAdjust(input:finance.AdjustmentInput){this.rebateTier();const p=await finance.adjustmentSql(this.requireEngine(),input,this.identity.userId,new Date().toISOString(),businessToday());if(p.sql)await this.write('supplier.claim_adjusted',{id:p.id,claim:String(input.claim),reason:p.reason,full:String(p.full),actor:this.identity.userId},e=>e.conn.query(p.sql).then(()=>undefined));return this.supplierClaimBalance(String(input.claim));}
  async supplierClaimReopen(id:string,reason:import('../rebate/settlement').ReopenReason){this.rebateTier();const p=await finance.reopenSql(this.requireEngine(),id,reason,new Date().toISOString(),businessToday());await this.write('supplier.claim_reopened',{id:p.claim,reason:p.reason,actor:this.identity.userId},e=>e.conn.query(p.sql).then(()=>undefined));return suppliers.preview(this.requireEngine(),p.claim);}
  async supplierSettlementExceptions(){this.rebateTier();return finance.exceptions(this.requireEngine());}
  async supplierStatementReview(file:File){
    this.rebateTier();
    return reconciliation.statementReview(this.requireEngine(),file,businessToday());
  }
  async supplierStatementConfirm(file:File,row:number,token:string){
    this.rebateTier();
    const actor=this.identity.userId;
    const p=await reconciliation.statementPayment(this.requireEngine(),file,row,token,actor,new Date().toISOString(),businessToday());
    await this.write('supplier.statement_credit_recorded',{id:p.id,claim:p.claim,row:String(p.sourceRow),statementHash:p.statementHash,full:String(p.full),actor},e=>e.conn.query(p.sql).then(()=>undefined));
    return this.supplierClaimBalance(p.claim);
  }
  async supplierPaymentVoid(id:string,input:{reason:import('../rebate/settlement').VoidReason;note?:string}){this.rebateTier();const p=await finance.voidSql(this.requireEngine(),id,input,this.identity.userId,new Date().toISOString(),businessToday());await this.write('supplier.payment_voided',{id,claim:p.claim,reason:p.reason,actor:this.identity.userId},e=>e.conn.query(p.sql).then(()=>undefined));return this.supplierClaimBalance(p.claim);}
  private requireFinanceTotals() {
    this.rebateTier();
    if (this.derivedStale) throw new VaultError("SUPPLIER",msg("finance.staleTotals"));
  }
  async rebateFinancePackage(locale?:unknown) {
    this.requireFinanceTotals();
    const file = await financePackage(this.requireEngine(),businessToday(),new Date().toISOString(),isLocale(locale)?locale:"en");
    await this.write("rebate.finance_package_exported", {
      actor:this.identity.userId, generatedAt:file.manifest.generatedAt,
      hashes:file.manifest.files.map(f=>f.sha256).join(",")
    },async()=>undefined);
    return file;
  }
  async rebateFinanceExport(format:'csv'|'xlsx'){this.requireFinanceTotals();if(!['csv','xlsx'].includes(format))throw new VaultError('SUPPLIER',msg('payment.invalid'));const today=businessToday(),data=await finance.financeRows(this.requireEngine(),today,new Date().toISOString()),file=await freezeHeaders(finance.financeFile(data,format,today));await this.write('rebate.finance_exported',{format,rows:file.rows,actor:this.identity.userId},async()=>undefined);return {...file,claims:String(data.filter(r=>r.record_type==='supplier_claim').length),currency:data[0]?.currency??await workspaceCurrency(this.requireEngine()),at:data[0]?.exported_at??new Date().toISOString()};}
  /** Pilot plan item 3: the controller workbook, expected, received, written off and still owed per claim with the source behind each difference. */
  async rebateControllerExport(locale?:unknown){this.requireFinanceTotals();const today=businessToday(),data=await controller.controllerRows(this.requireEngine(),today,new Date().toISOString()),file=await freezeHeaders(controller.controllerFile(data,today,isLocale(locale)?locale:"en"));await this.write('rebate.controller_exported',{claims:file.claims,actor:this.identity.userId},async()=>undefined);return {...file,at:data.exportedAt,currency:data.currency,totals:controller.controllerTotals(data)};}
  async rebateProgress(offset=0,grid?:unknown){this.rebateTier();return rebates.progress(this.requireEngine(),offset,grid);}
  async rebateState(){this.rebateTier();return rebates.state(this.requireEngine());}
  async rebateRows(id:string,offset=0,grid?:unknown){this.rebateTier();return rebates.evidence(this.requireEngine(),id,offset,grid);}
  async rebateSave(input:rebates.ProgramInput){
    this.rebateTier();const plan=await rebates.saveSql(this.requireEngine(),input,this.identity.userId);
    await this.write('rebate.program_saved',{id:plan.id,actor:this.identity.userId},async e=>{await e.conn.query(plan.sql);await this.financialBody(e);});return this.rebateState();
  }
  async rebateDelete(id:string){this.rebateTier();const sql=await rebates.removeSql(this.requireEngine(),id);await this.write('rebate.program_removed',{id,actor:this.identity.userId},async e=>{await e.conn.query(sql);await this.financialBody(e);});return this.rebateState();}
  async rebateRecalculate(){this.rebateTier();await this.write('rebate.recalculated',{actor:this.identity.userId},e=>this.financialBody(e));return this.rebateState();}
  async creditsLoad(sourceId: string) {
    const engine = await this.writable(), out = await loadCredits(engine, sourceId, this.tier);
    if (out.loaded !== "0") { this.dirty = true; await this.derived(engine); await this.save(); }
    this.touch(); return { status: await this.status(), groups: await fixGroups(engine), ...out };
  }
  async marginWaterfall(filters?: Filters) { return waterfall(this.requireEngine(), filters); }
  async marginDrill(dim: Dim, filters?: Filters, sort?: "margin" | "pocket" | "rate", grid?: unknown) { return drill(this.requireEngine(), dim, filters, sort, 100, grid); }
  async marginWhale(filters?: Filters) { return whale(this.requireEngine(), this.tier, filters); }
  async marginMath(metric: Metric, filters?: Filters, offset = 0, grid?: unknown) { return math(this.requireEngine(), metric, filters, offset, grid); }
  private async isSample(engine: Engine) { const s = await listSources(engine); return s.length > 0 && s.every(x => x.name.startsWith(PLAYGROUND_PREFIX)); }
  private async leakFor(window?: { from: string; to: string }, tables = false, watch?: LeakWatch) {
    const engine = this.requireEngine(), costToServe = this.licence.tier !== 'starter', key = [costToServe, window?.from ?? '', window?.to ?? ''].join('|');
    if (!this.leakCache || this.leakCache.engine !== engine || this.leakCache.version !== this.dataVersion) this.leakCache = { engine, version: this.dataVersion, results: new Map(), tables: null };
    const cache = this.leakCache;
    let result = cache.results.get(key);
    // The temporary tables name no window while the finder runs, so a run that fails part-way is never read as complete.
    if (!result || (tables && cache.tables !== key)) { cache.tables = null; result = await findLeaks(engine, costToServe, window, watch); cache.results.set(key, result); cache.tables = key; }
    return result;
  }
  private leakResult(watch?: LeakWatch) { return this.leakFor(undefined, false, watch); }
  /** Run the leak finder and record new or changed findings in the ROI ledger (audited, saved). */
  /** signal and progress: the person's own scan shows its steps and can be cancelled (QA 30 Nov 2026); a cached result returns at once. */
  async leaks(signal?: AbortSignal, progress?: Progress): Promise<LeaksView> {
    const result = await this.leakResult({ signal, progress }), engine = this.requireEngine(), sample = await this.isSample(engine);
    const { sql, changed } = await ledgerSql(engine, result.findings, sample, new Date().toISOString());
    // A read-only command (audit B-6): the ROI ledger is updated only while the licence allows writes; the findings show either way.
    if (changed && this.licence.writable) {
      const w = await this.writable();
      await w.conn.query("BEGIN");
      try { await w.conn.query(sql); await appendAudit(w, "leaks.recorded", { findings: String(result.findings.length), changed: String(changed), sample: String(sample) }); await w.conn.query("COMMIT"); }
      catch (error) { await w.conn.query("ROLLBACK").catch(() => undefined); throw error; }
      this.dirty = true; await this.save();
    }
    this.touch(); return { result, roi: await roiSummary(engine), sample, recorded: changed };
  }
  async leakRows(id: string, offset = 0, grid?: unknown) { await this.leakFor(undefined, true); return leakRows(this.requireEngine(), id, offset, 25, grid); }
  async roi() { return roiSummary(this.requireEngine()); }
  /** Read-only, cost-gated by dispatch. Does not renew the inactivity timer or
   * write the ROI ledger. Home only requests this while the screen is mounted. */
  /** Selection totals for a grid held in the browser (7V-3a): DuckDB sums only the values the caller already
   * shows, so it reveals nothing the role cannot see. Read-only; no audit row. */
  // ---- 7V-3b: row notes and the customer list / item master grids (capability `data`) ----
  async customerList(offset=0,grid?:unknown){return notes.customerList(this.requireEngine(),offset,grid);}
  async productList(offset=0,grid?:unknown){return notes.productList(this.requireEngine(),(await this.access()).caps.includes("cost"),offset,grid);}
  /** Saves one note. The audit records the kind and row ID, never the note text. */
  async noteSet(kind:unknown,id:unknown,text:unknown){let saved:string|null=null;await this.write("data.note_saved",{kind:String(kind),id:String(id)},async e=>{await e.conn.query(await notes.noteSql(e,kind,id,text));saved=notes.checkNote(text);});return {kind,id,notes:saved};}
  async sourceRemovePreview(id:string){return notes.removalNotes(this.requireEngine(),id);}
  // ---- 7E-1: vendor price review and purchase price variance (Professional and Scale; capability `cost`) ----
  // 7E-2 historical simulator: Scale licence only, checked here in the worker. The run lives in a temporary table of
  // this engine and is valid only while the data it replayed is unchanged.
  private simLast:{engine:Engine;version:number;result:Awaited<ReturnType<typeof sim.simulate>>}|null=null;
  private scaleTier(){if(this.licence.tier!=='scale')throw new VaultError('LICENCE',msg('sim.needScale'));}
  private simCurrent(){const e=this.requireEngine(),l=this.simLast;return l&&l.engine===e&&l.version===this.dataVersion?l:null;}
  async simOptions(){this.scaleTier();const e=this.requireEngine();return {...await sim.simOptions(e),last:this.simCurrent()?.result??null};}
  async simRun(scenario:unknown,signal:AbortSignal,progress:Progress){this.scaleTier();const e=this.requireEngine();this.simLast=null;const result=await sim.simulate(e,scenario,signal,progress);this.simLast={engine:e,version:this.dataVersion,result};this.touch();return result;}
  // Roadmap 15.7: saved runs to compare. Saving keeps the last run's totals and a stamp of the data it replayed.
  async simSaved(){this.scaleTier();return simRuns.saved(this.requireEngine());}
  async simSave(name:unknown){this.scaleTier();const l=this.simCurrent();if(!l)throw new VaultError('SIM',msg('sim.runFirst'));const p=await simRuns.saveSql(l.engine,name,l.result,this.identity.userId,new Date().toISOString());const kept=l.engine.warm==='writable';await this.write('sim.run_saved',{id:p.id,actor:this.identity.userId},e=>e.conn.query(p.sql).then(()=>undefined));this.keepSim(l,kept);return this.simSaved();}
  async simSavedDelete(id:unknown){this.scaleTier();const sql=await simRuns.deleteSql(this.requireEngine(),id);const l=this.simCurrent(),kept=l?.engine.warm==='writable';await this.write('sim.run_deleted',{id:String(id),actor:this.identity.userId},e=>e.conn.query(sql).then(()=>undefined));this.keepSim(l,kept);return this.simSaved();}
  /** Saving or deleting a run changes no replayed data: the run in the temporary table stays current, as long as the
   * engine was already writable (the first write after unlock can swap the engine and drop temporary tables). */
  private keepSim(l:typeof this.simLast,kept:boolean){if(l&&kept&&this.simLast===l&&this.engine===l.engine)this.simLast={...l,version:this.dataVersion};}
  async simRows(dim:unknown,offset=0,grid?:unknown){this.scaleTier();const l=this.simCurrent();if(!l)throw new VaultError('SIM',msg('sim.runFirst'));return sim.simRows(l.engine,dim,offset,grid);}

  private packLast:{engine:Engine;version:number;data:cadence.Pack}|null=null;
  private currentPack(){const p=this.packLast;return p&&p.engine===this.engine&&p.version===this.dataVersion?p.data:null;}
  async reportState(){this.opsTier();return {...await cadence.state(this.requireEngine()),ready:this.currentPack()};}
  async reportCheck(kind:cadence.PackKind,month:string|undefined,signal:AbortSignal,progress:Progress){
    this.opsTier();const e=await this.writable(progress);this.packLast=null;
    if(this.derivedStale)throw new VaultError("REPORT",msg("finance.staleTotals"));
    try{const {stamp,...data}=await cadence.check(e,kind,month,signal,progress);if(signal.aborted)throw cadence.cancelled();progress(msg('vault.savingEncryptedSnapshot'),'0','1','save');await this.write('report.checked',{id:data.id,kind},engine=>engine.conn.query(stamp).then(()=>undefined));this.packLast={engine:e,version:this.dataVersion,data};return data;}
    catch(error){if(signal.aborted)throw cadence.cancelled();if(error instanceof VaultError)throw error;throw new VaultError('REPORT',msg('cadence.failed'));}finally{if(this.leakCache)this.leakCache.tables=null;}
  }
  async reportExport(id:string,locale?:string,acknowledge=false){this.opsTier();const p=this.currentPack();if(!p||p.id!==id)throw new VaultError('REPORT',msg('cadence.stale'));if(!isLocale(locale))throw new VaultError('REPORT',msg('cadence.invalid'));if(p.needsReview&&!acknowledge)throw new VaultError("REPORT",msg("checks.review",{rows:p.openIssues}));
    const bytes=reportPdf(p,locale,await documents.documentBrand(this.requireEngine()));await this.write('report.cadence_pdf',{id:p.id,kind:p.kind,locale,exceptionsAcknowledged:String(p.needsReview)},async()=>undefined);this.packLast={engine:this.requireEngine(),version:this.dataVersion,data:p};return {name:'rebatehq-'+p.kind+'-'+p.window.from+'.pdf',blob:new Blob([bytes as Uint8Array<ArrayBuffer>],{type:'application/pdf'})};}
  async roiV2(){return recovery.summary(this.requireEngine());}
  async roiRows(kind:recovery.RoiKind,offset=0,grid?:unknown){return recovery.page(this.requireEngine(),kind,offset,grid);}
  async roiRecord(input:recovery.RecoveryInput){await this.guard('cost');const p=await recovery.recordSql(this.requireEngine(),input,this.identity.userId);await this.write('roi.recovery_recorded',{id:p.id,ledger:input.ledger,run:input.run},e=>e.conn.query(p.sql).then(()=>undefined));return this.roiV2();}
  async roiVoid(id:string){await this.guard('cost');const sql=await recovery.voidSql(this.requireEngine(),id,this.identity.userId);await this.write('roi.recovery_voided',{id},e=>e.conn.query(sql).then(()=>undefined));return this.roiV2();}
  async scorecard(input:compliance.ScoreInput={}){this.quoteTier();return compliance.scorecard(this.requireEngine(),this.identity.userId,input);}
  async scorecardOptIn(optIn:boolean){this.quoteTier();const sql=compliance.consentSql(this.identity.userId,optIn);await this.write('scorecard.consent',{actor:this.identity.userId},e=>e.conn.query(sql).then(()=>undefined));return {optIn};}

  async vendorSheets(){this.opsTier();return vendor.vendorSheets(this.requireEngine());}
  async vendorReview(sheet:unknown,window?:unknown,offset=0,grid?:unknown){this.opsTier();return vendor.vendorReview(this.requireEngine(),sheet,window,offset,grid);}
  async vendorReviewQuotes(sheet:unknown,offset=0,grid?:unknown){this.opsTier();return vendor.vendorReviewQuotes(this.requireEngine(),sheet,offset,grid);}
  async vendorPpv(range:{from?:unknown;to?:unknown}={},offset=0,grid?:unknown){this.opsTier();return vendor.ppv(this.requireEngine(),range,offset,grid);}
  async vendorPpvLines(product:unknown,range:{from?:unknown;to?:unknown}={},offset=0,grid?:unknown){this.opsTier();return vendor.ppvLines(this.requireEngine(),product,range,offset,grid);}
  async gridTotals(types:unknown,values:unknown){return valuesTotals(this.requireEngine(),types,values);}
  async homeMonitor(thresholdBp='500'){
    const e=this.requireEngine();
    try{
      const health=await customerHealth(e,thresholdBp,undefined,500),leaks=await this.leakFor(health.window);
      return {health,leaks,currency:await workspaceCurrency(e),checkedAt:new Date().toISOString()};
    }catch(error){if(error instanceof VaultError)throw error;throw new VaultError('QUERY',msg('monitor.failed'));}
  }
  // ---------------------------------------------------------------- Quote Desk and Price Check (7B)
  private quoteTier() { if (this.licence.tier === "starter") throw new VaultError("LICENCE", msg("quote.needsProfessional")); }
  private async quoteView(id: string) { const a = await this.access(); return quotes.view(this.requireEngine(), id, this.identity.userId, a.caps.includes("cost"), a.caps.includes("quoteApprove")); }
  private async ownQuote(id: string) { const v = await this.quoteView(id); const a = await this.access(); if (!v.mine && !a.caps.includes("quoteApprove") && !a.caps.includes("cost")) throw new VaultError("FORBIDDEN", msg("vault.cannotDoThisAsk", { roleLabel: a.roleLabel })); return v; }
  /** Price Check: book price, start/target/floor and the zone for one SKU and customer. Never cost (decision 16). */
  /** Team sharing: a floor flagged as based on cost reaches only roles with cost; others get the target in its place. */
  private async costFloors() { return (await this.access()).caps.includes("cost"); }
  async priceCheck(productId: string, customerId: string | null, quantity: string) { this.quoteTier(); return quotes.pricePoint(this.requireEngine(), productId, customerId, quantity || "1", undefined, await this.costFloors()); }
  async quoteCreate(customerId: string) {
    this.quoteTier(); const at = new Date().toISOString(), plan = await quotes.createSql(this.requireEngine(), customerId, this.identity.userId, at);
    await this.write("quote.created", { quote_id: plan.id, actor: this.identity.userId }, async w => { await w.conn.query(plan.sql); });
    return this.quoteView(plan.id);
  }
  async quoteLines(id: string, lines: quotes.LineInput[], choice?: quotes.PriceChoice) {
    this.quoteTier(); const sql = await quotes.linesSql(this.requireEngine(), id, lines, this.identity.userId, new Date().toISOString(), await this.costFloors(), choice);
    await this.write("quote.lines", { quote_id: id, lines: String(lines.length), ...(choice ? { choice } : {}) }, async w => { await w.conn.query(sql); });
    return this.quoteView(id);
  }
  async quoteSubmit(id: string, reason: string | null) {
    this.quoteTier(); const plan = await quotes.submitSql(this.requireEngine(), id, reason, this.identity.userId, new Date().toISOString(), await this.costFloors());
    await this.write("quote.submitted", { quote_id: id, status: plan.status }, async w => { await w.conn.query(plan.sql); });
    return this.quoteView(id);
  }
  async quoteDecide(id: string, decision: "approve" | "reject", note: string | null) {
    this.quoteTier(); const sql = await quotes.decideSql(this.requireEngine(), id, decision, note, this.identity.userId, new Date().toISOString());
    await this.write("quote.decided", { quote_id: id, decision }, async w => { await w.conn.query(sql); });
    return this.quoteView(id);
  }
  /** The author takes a pending quote back to a draft (Phase 1): the fix for an exception nobody can approve. */
  async quoteWithdraw(id: string) {
    this.quoteTier(); const sql = await quotes.withdrawSql(this.requireEngine(), id, this.identity.userId, new Date().toISOString());
    await this.write("quote.withdrawn", { quote_id: id, actor: this.identity.userId }, async w => { await w.conn.query(sql); });
    return this.quoteView(id);
  }
  async quoteGet(id: string) { this.quoteTier(); return this.ownQuote(id); }
  // ---- Roadmap Phase 11: copy and revise, validity date, customer PDF, branding, price list and mailing list -------
  /** 11.1: a new draft of the caller's own from any quote they can open. */
  async quoteCopy(id: string) {
    this.quoteTier(); await this.ownQuote(id); const plan = await quotes.copySql(this.requireEngine(), id, this.identity.userId, new Date().toISOString(), await this.costFloors());
    await this.write("quote.copied", { quote_id: plan.id, from: id, actor: this.identity.userId }, async w => { await w.conn.query(plan.sql); });
    return this.quoteView(plan.id);
  }
  /** 11.1: a sent quote changed as a new version; the approval is never carried over. */
  async quoteRevise(id: string) {
    this.quoteTier(); await this.ownQuote(id); const a = await this.access();
    const plan = await quotes.reviseSql(this.requireEngine(), id, this.identity.userId, a.caps.includes("quoteApprove"), new Date().toISOString(), a.caps.includes("cost"));
    await this.write("quote.revised", { quote_id: plan.id, from: id, actor: this.identity.userId }, async w => { await w.conn.query(plan.sql); });
    return this.quoteView(plan.id);
  }
  /** 11.2: the date the quoted prices hold until. */
  async quoteValidity(id: string, validUntil: string | null) {
    this.quoteTier(); const sql = await quotes.validitySql(this.requireEngine(), id, validUntil, this.identity.userId, new Date().toISOString());
    await this.write("quote.validity", { quote_id: id }, async w => { await w.conn.query(sql); });
    return this.quoteView(id);
  }
  /** 11.3: the customer quote PDF, always drawn from a view WITHOUT cost, whoever asks (decision 16). */
  async quotePdf(id: string, locale: import("../i18n/core").Locale) {
    this.quoteTier(); if (!isLocale(locale)) throw new VaultError("QUOTE", msg("qdoc.localeInvalid"));
    await this.ownQuote(id); const e = this.requireEngine(), a = await this.access();
    const v = await quotes.view(e, id, this.identity.userId, false, a.caps.includes("quoteApprove"));
    return documents.quotePdf(v, await documents.branding(e), locale, await workspaceCurrency(e), businessToday());
  }
  async brandingGet() { this.quoteTier(); return documents.branding(this.requireEngine()); }
  async brandingSet(input: unknown) {
    this.quoteTier(); const sql = await documents.brandingSql(this.requireEngine(), input, this.identity.userId, new Date().toISOString());
    await this.write("quote.branding_saved", { actor: this.identity.userId }, async w => { await w.conn.query(sql); });
    return documents.branding(this.requireEngine());
  }
  /** 11.4: one customer's book prices at quantity 1, as a file (prices only). */
  async priceList(customerId: string, format: "csv" | "xlsx") {
    this.quoteTier(); const out = await documents.priceList(this.requireEngine(), customerId, format, businessToday());
    await this.write("quote.price_list_exported", { customer_id: customerId, rows: String(out.rows), format }, async () => undefined);
    return out;
  }
  /** 11.4: who a planned price increase reaches, for the letter's mail-out. */
  async priceMailing(runId: string) {
    this.opsTier(); const out = await documents.mailingList(this.requireEngine(), runId, businessToday());
    await this.write("pricing.mailing_exported", { run_id: runId, rows: String(out.rows) }, async () => undefined);
    return out;
  }
  // ---- 8B-1: Margin Drain agents and cost index triggers (Professional and Scale; worker checks) ----------------
  /** The first scheduled check after an unlock is recorded as the "open" check. */
  private agentsOpened = false;
  /** Agent bookkeeping: audited and saved, but it neither resets the idle lock timer nor counts as a data change. */
  private async agentWrite(details: Record<string, string>, work: (e: Engine) => Promise<void>) {
    const e = await this.writable(); await e.conn.query('BEGIN');
    try { await work(e); await appendAudit(e, 'agents.checked', details); await e.conn.query('COMMIT'); }
    catch (error) { await e.conn.query('ROLLBACK').catch(() => undefined); throw error; }
    this.dirty = true; await this.save();
  }
  private async agentPass(reason: 'schedule' | 'open' | 'manual', signal?: AbortSignal, progress?: (n: number) => void) {
    const e = this.requireEngine(), s = await agents.settings(e), startedAt = new Date().toISOString();
    const found = await agents.collect(e, s, () => this.leakResult(), businessToday(), signal, progress);
    const r = await agents.reconcileSql(e, found, reason, startedAt, new Date().toISOString());
    await this.agentWrite({ reason, findings: r.stats.findings, fresh: r.stats.fresh, resolved: r.stats.resolved }, x => x.conn.query(r.sql).then(() => undefined));
    return r.stats;
  }
  async agentState() {
    this.opsTier(); const e = this.requireEngine(), s = await agents.settings(e), last = await agents.lastRun(e);
    return { settings: s, last, due: agents.due(s, last, Date.now()), nextAt: last && s.enabled ? new Date(Date.parse(last.finishedAt) + s.intervalMinutes * 60_000).toISOString() : null, counts: await agents.counts(e) };
  }
  async agentRows(offset = 0, grid?: unknown) { this.opsTier(); return agents.inbox(this.requireEngine(), offset, grid); }
  async agentRun(signal: AbortSignal, progress: Progress) { this.opsTier(); await this.agentPass('manual', signal, n => progress(msg('agents.progress', { step: n + 1 }), String(n), '7', 'check')); this.touch(); return this.agentState(); }
  async agentMark(key: unknown, status: unknown) { this.opsTier(); const sql = agents.markSql(key, status); await this.write('agents.marked', { status: String(status) }, e => e.conn.query(sql).then(() => undefined)); return this.agentState(); }
  async agentSettingsSave(input: unknown) { this.opsTier(); const sql = agents.settingsSql(input, new Date().toISOString()); await this.write('agents.settings_saved', {}, e => e.conn.query(sql).then(() => undefined)); return this.agentState(); }
  /** Called by the worker every minute and right after unlock: runs a due check for a cost role, silently. Returns whether it ran. */
  async agentsDue() {
    if (!this.engine || !this.licence.writable || this.licence.tier === 'starter') return false;
    try {
      const a = await this.access(); if (!a.caps.includes('cost')) return false;
      const e = this.engine, s = await agents.settings(e);
      if (!agents.due(s, await agents.lastRun(e), Date.now())) return false;
      await this.agentPass(this.agentsOpened ? 'schedule' : 'open'); return true;
    } catch { return false; } finally { this.agentsOpened = true; }
  }
  async indexState() { this.opsTier(); const e = this.requireEngine(); return { series: await costindex.series(e), triggers: await costindex.triggers(e) }; }
  async indexSkus(id: unknown, offset = 0, grid?: unknown) { this.opsTier(); return costindex.triggerSkus(this.requireEngine(), id, offset, grid); }
  async indexTriggerSave(input: costindex.TriggerInput) { this.opsTier(); const p = await costindex.triggerSql(this.requireEngine(), input, this.identity.userId, new Date().toISOString()); await this.write('index.trigger_saved', { id: p.id }, e => e.conn.query(p.sql).then(() => undefined)); return this.indexState(); }
  async indexTriggerDelete(id: unknown) { this.opsTier(); const sql = costindex.deleteSql(id); await this.write('index.trigger_deleted', { id: String(id) }, e => e.conn.query(sql).then(() => undefined)); return this.indexState(); }
  // 8D: opt-in anonymous benchmarks (BENCHMARKS_DESIGN.md). Professional/Scale. Cost roles read the bands and the
  // fetched figures; only the local Owner maps categories and records shares, figures and withdrawal. The network call
  // itself is the Owner's explicit click on the Benchmarks screen; the worker never sends anything.
  private async benchOwner() { this.opsTier(); if ((await this.access()).role !== 'owner') throw new VaultError('FORBIDDEN', msg('bench.ownerOnly')); }
  async benchState() { this.opsTier(); const a = await this.access(); return { ...await bench.state(this.requireEngine()), quarter: lastCompleteQuarter(), owner: a.role === 'owner' }; }
  async benchPreview(quarter: unknown) { this.opsTier(); return bench.preview(this.requireEngine(), quarter); }
  async benchMapSave(mapping: unknown) { await this.benchOwner(); const sql = bench.mappingSql(mapping, new Date().toISOString()); await this.write('bench.mapping_saved', { categories: String(Object.keys(mapping as object).length) }, e => e.conn.query(sql).then(() => undefined)); return this.benchState(); }
  async benchShared(payload: unknown, stored: unknown) { await this.benchOwner(); const p = bench.shareSql(payload, stored, this.identity.userId, new Date().toISOString()); await this.write('bench.shared', { quarter: p.quarter, rows: String(p.rows) }, e => e.conn.query(p.sql).then(() => undefined)); return this.benchState(); }
  async benchFiguresSave(quarter: unknown, cells: unknown) { await this.benchOwner(); const sql = bench.figuresSql(quarter, cells, new Date().toISOString()); await this.write('bench.figures_saved', { quarter: String(quarter), cells: String((cells as unknown[]).length) }, e => e.conn.query(sql).then(() => undefined)); return this.benchState(); }
  async benchWithdrawn() { await this.benchOwner(); await this.write('bench.withdrawn', {}, e => e.conn.query(bench.withdrawnSql(new Date().toISOString())).then(() => undefined)); return this.benchState(); }
  // 8B-2: the dead-stock clearance optimiser (Professional/Scale). Reads need cost; settings and drafts need pricing, and a
  // draft goes through the normal changeset, Pricing Owner approval and export.
  async deadState() { this.opsTier(); const e = this.requireEngine(), s = await deadstock.settings(e), today = businessToday(); return { settings: s, summary: await deadstock.summary(e, s, today), page: await deadstock.page(e, s, today) }; }
  async deadRows(offset = 0, grid?: unknown) { this.opsTier(); const e = this.requireEngine(); return deadstock.page(e, await deadstock.settings(e), businessToday(), offset, grid); }
  async deadSettingsSave(input: unknown) { this.opsTier(); const sql = deadstock.settingsSql(input, new Date().toISOString()); await this.write('dead.settings_saved', {}, e => e.conn.query(sql).then(() => undefined)); return this.deadState(); }
  async deadDraft(ids: unknown) {
    this.opsTier(); await this.requireOwnerNamed(); const e = this.requireEngine();
    const picks = await deadstock.picks(e, await deadstock.settings(e), businessToday(), ids);
    if (!picks.length) throw new VaultError('DEADSTOCK', msg('dead.noneToDraft'));
    let run = ''; const details = { actor: this.identity.userId, run_id: '', items: String(picks.length) };
    await this.write('dead.draft_created', details, async w => { run = await ops.clearanceDraft(w, picks, this.identity.userId); details.run_id = run; });
    return this.rulePreview(run);
  }
  // 8C-1: the win/loss log. The quote's author, or a role that may approve or see cost, records the outcome; reports
  // follow the quote list rule (a Sales Rep sees only their own quotes) and carry margin only for "cost".
  async quoteOutcome(id: string, input: unknown) {
    this.quoteTier(); await this.ownQuote(id); const sql = await winloss.outcomeSql(this.requireEngine(), id, input, this.identity.userId, new Date().toISOString());
    const o = input as winloss.OutcomeInput; await this.write('quote.outcome', { quote_id: id, outcome: String(o.outcome), reason: String(o.reason) }, e => e.conn.query(sql).then(() => undefined)); return this.ownQuote(id);
  }
  async winLoss(input: winloss.ReportInput = {}) { this.quoteTier(); const a = await this.access(); const cost = a.caps.includes('cost'); return winloss.report(this.requireEngine(), input, { userId: this.identity.userId, mineOnly: !a.caps.includes('quoteApprove') && !cost, withCost: cost }); }
  // 8C-1: the audit and compliance pack (every tier) and two local document templates (Professional/Scale).
  private async exported(action: string, details: Record<string, string>) { if (this.licence.writable) await this.write(action, details, async () => undefined); }
  async auditPack(locale: unknown) {
    if (!isLocale(locale)) throw new VaultError('AUDIT', msg('cadence.invalid'));
    const p = await auditPack(this.requireEngine(), locale); await this.exported('audit.pack_exported', { entries: p.verification.entries, valid: String(p.verification.chain_valid) });
    return { name: p.name, blob: new Blob([p.bytes as BlobPart], { type: 'application/zip' }), verification: p.verification };
  }
  /** PR 5.2: who sees what, as a file. The settings are the ones this vault holds, and only those in force; the page sends the language and how people are
   *  called on screen (name and address, which the vault may not know). */
  async whoSeesPdf(locale: unknown, names?: unknown) {
    if (!isLocale(locale)) throw new VaultError('TEMPLATE', msg('templates.invalid'));
    const { signed, people } = await this.shareGrid(), sees = whoSees(signed), f = await whoSeesPdf(this.requireEngine(), sees, labelsFor(signed, new Map(people.map(p => [p.userId, p.name])), names), locale);
    await this.exported('template.who_sees_what', { own: String(sees.own) });
    return { name: f.name, blob: new Blob([f.bytes as BlobPart], { type: 'application/pdf' }) };
  }
  async templateVendors() { this.opsTier(); return (await this.requireEngine().conn.query("SELECT DISTINCT vendor FROM vendor_costs ORDER BY vendor LIMIT 1000")).toArray().map(r => String(r.vendor)); }
  async negotiationSheet(vendor: unknown, locale: unknown) {
    this.opsTier(); if (!isLocale(locale)) throw new VaultError('TEMPLATE', msg('templates.invalid'));
    const e = this.requireEngine(), f = await templates.negotiationSheet(e, vendor, locale, await workspaceCurrency(e)); await this.exported('template.negotiation_sheet', { vendor: String(vendor), items: String(f.facts.items) });
    return { name: f.name, blob: new Blob([f.bytes as BlobPart], { type: 'application/pdf' }) };
  }
  async rebateAgreement(id: unknown, locale: unknown) {
    this.rebateTier(); if (!isLocale(locale)) throw new VaultError('TEMPLATE', msg('templates.invalid'));
    const e = this.requireEngine(), f = await templates.rebateAgreement(e, id, locale, await workspaceCurrency(e)); await this.exported('template.rebate_agreement', { program_id: String(id) });
    return { name: f.name, blob: new Blob([f.bytes as BlobPart], { type: 'application/pdf' }) };
  }
  // 8A: explainable deal guidance and cross-sell for a quote the caller may open. Both are rep-safe (decision 16).
  async quoteGuidance(id: string) { this.quoteTier(); await this.ownQuote(id); return quoteGuidance(this.requireEngine(), id); }
  async quoteCrossSell(id: string) { this.quoteTier(); const v = await this.ownQuote(id); return { quoteId: id, suggestions: await crossSell(this.requireEngine(), v.customerId, v.lines.map(l => l.productId)) }; }
  async quoteList(pendingOnly: boolean, latestDraft = false) {
    this.quoteTier(); const a = await this.access();
    return quotes.list(this.requireEngine(), { pendingOnly, latestDraft, userId: this.identity.userId, mineOnly: !a.caps.includes("quoteApprove") && !a.caps.includes("cost"), withCost: a.caps.includes("cost") });
  }
  /**
   * Send a pending quote for approval on another device (simple sharing, 15 Dec 2026): the shared reference is the quote
   * number and its price total, never cost, and the approval is requested in the same step from the people the rep picked
   * (one Pricing Owner, plus a second-level manager when the amount needs two levels). If the reference went out but the
   * request did not, sending again requests it on the same reference.
   */
  async quoteShare(id: string, preset: "standard" | "conservative", approvers: string[], signal: AbortSignal) {
    this.quoteTier(); await this.guard("collaborate"); const v = await this.ownQuote(id);
    if (v.status !== "pending") throw new VaultError("QUOTE", msg("quote.notPending"));
    const picked = Array.isArray(approvers) ? approvers.filter(a => typeof a === "string" && a.length > 0 && a.length <= 200) : [];
    if (picked.length !== levelsFor(v.totalCents, preset) || new Set(picked).size !== picked.length || picked.includes(this.identity.userId)) throw new VaultError("QUOTE", msg("quote.approversNeeded"));
    if (v.relayObject) {
      const view = await this.relay({ id: "quote", action: "relaySync", data: {} } as never, signal) as { objects?: { id: string; approval?: unknown }[] };
      const object = view.objects?.find(o => o.id === v.relayObject);
      if (object && !object.approval) await this.relay({ id: "quote", action: "relayRequest", data: { id: object.id, approvers: picked } } as never, signal);
      return this.quoteView(id);
    }
    const cents = BigInt(v.totalCents), amount = `${cents / BigInt(100)}.${(cents % BigInt(100)).toString().padStart(2, "0")}`;
    const shared = await this.relay({ id: "quote", action: "relayShare", data: { input: { objectKind: "quote", title: plainText(msg("quote.shareTitle", { number: v.number })), reference: v.number, amount, currency: await workspaceCurrency(this.requireEngine()), preset: preset === "conservative" ? "conservative" : "standard" } } } as never, signal) as { objects?: { id: string; author: string; subject: { reference: string } }[] };
    // Quote numbers are per vault, so match this author's newest object with the number.
    const object = shared.objects?.filter(o => o.subject.reference === v.number && o.author === this.identity.userId).pop();
    if (!object) throw new VaultError("QUOTE", msg("quote.shareFailed"));
    const sql = await quotes.linkSql(this.requireEngine(), id, object.id, new Date().toISOString());
    await this.write("quote.linked", { quote_id: id }, async w => { await w.conn.query(sql); });
    await this.relay({ id: "quote", action: "relayRequest", data: { id: object.id, approvers: picked } } as never, signal);
    return this.quoteView(id);
  }
  /**
   * Quotes Ã¢â‚¬Âº Approval inbox for shared quotes: the people this rep can send a quote to (Owners and managers in the
   * sharing roster, not this person) and the quotes other members sent to this person, where this person is the next
   * approver. A shared quote carries only its number and price total, as its author chose to share it.
   */
  async quoteRelayInbox(signal: AbortSignal): Promise<QuoteRelayInbox> {
    this.quoteTier(); await this.guard("collaborate");
    // A device that has not joined sharing has no one to send to and nothing to decide, and is not asked to reach the server.
    const state = await this.relayStateRead();
    if (!state.identity || !state.epochs.length) return { joined: false, approvers: [], items: [] };
    const view = await this.relay({ id: "quote", action: "relaySync", data: {} } as never, signal) as RelayView;
    const me = this.identity.userId, names = new Map(view.devices.map(d => [d.userId, d.label]));
    const approvers = [...new Map(view.devices.filter(d => ["owner", "manager"].includes(d.role) && d.userId !== me).map(d => [d.userId, { userId: d.userId, label: d.label, role: d.role }])).values()];
    const items = view.objects.filter(o => o.kind === "quote" && o.author !== me && o.approval?.status === "pending" && o.approval.approvers[o.approval.decisions.length] === me)
      .map(o => ({ id: o.id, title: o.subject.title, reference: o.subject.reference, amountMinor: o.subject.amountMinor, currency: o.subject.currency, author: o.author, authorLabel: names.get(o.author) ?? o.author, level: o.approval!.decisions.length + 1, levels: o.approval!.approvers.length }));
    return { joined: view.joined, approvers, items };
  }
  /** Approve or reject a shared quote sent to this person (the rep's "Check decision" then applies it to the quote). */
  async quoteRelayDecide(id: string, decision: "approve" | "reject", signal: AbortSignal): Promise<QuoteRelayInbox> {
    this.quoteTier(); await this.guard("collaborate");
    if (decision !== "approve" && decision !== "reject") throw new VaultError("QUOTE", msg("quote.relayNotApprover"));
    const inbox = await this.quoteRelayInbox(signal);
    if (!inbox.items.some(i => i.id === id)) throw new VaultError("QUOTE", msg("quote.relayNotApprover"));
    await this.relay({ id: "quote", action: "relayDecide", data: { id, decision } } as never, signal);
    return this.quoteRelayInbox(signal);
  }
  /**
   * Apply a signed 7A decision (verified by the relay session) to the local quote. The shared subject must still
   * match the quote (number and price total), and an approval counts only when every approver holds quoteApprove
   * in this vault and is not the quote's author. A rejection is always applied (it only makes the quote stricter).
   */
  async quoteRelaySync(id: string, signal: AbortSignal) {
    this.quoteTier(); await this.guard("collaborate"); const v = await this.ownQuote(id);
    if (!v.relayObject || v.status !== "pending" || !v.mine) return v;
    const view = await this.relay({ id: "quote", action: "relaySync", data: {} } as never, signal) as { objects?: { id: string; author: string; subject: { reference: string; amountMinor: string; currency: string }; approval?: { status: string; decisions: { userId: string; decision: string }[] } | null }[] };
    const object = view.objects?.find(o => o.id === v.relayObject);
    const status = object?.approval?.status;
    if (!object || (status !== "approved" && status !== "rejected")) return v;
    if (object.author !== this.identity.userId || object.subject.reference !== v.number || String(object.subject.amountMinor) !== v.totalCents || object.subject.currency !== await workspaceCurrency(this.requireEngine())) throw new VaultError("QUOTE", msg("quote.relayMismatch"));
    if (status === "approved") {
      const approvers = object.approval!.decisions.filter(d => d.decision === "approve").map(d => d.userId);
      if (!approvers.length) throw new VaultError("QUOTE", msg("quote.relayNotApprover"));
      for (const userId of approvers) {
        if (userId === v.createdBy || !(await roles.assignedCaps(this.requireEngine(), userId)).includes("quoteApprove")) throw new VaultError("QUOTE", msg("quote.relayNotApprover"));
      }
    }
    const sql = await quotes.decideSql(this.requireEngine(), id, status === "approved" ? "approve" : "reject", null, this.identity.userId, new Date().toISOString(), "relay:" + v.relayObject);
    await this.write("quote.decided", { quote_id: id, decision: status, via: "relay" }, async w => { await w.conn.query(sql); });
    return this.quoteView(id);
  }
  /** Command palette search over product and customer IDs and names. No cost or price column is read. */
  async search(query: string): Promise<SearchHit[]> {
    const e = this.requireEngine();
    if (typeof query !== "string" || query.length > 80 || /[\x00-\x1f]/.test(query)) throw new VaultError("SEARCH", msg("vault.searchInvalid"));
    const q = query.trim(); if (q.length < 2) return [];
    // ILIKE with an explicit escape character, so % and _ typed by the user match literally.
    const like = sqlText("%" + q.replace(/[!%_]/g, c => "!" + c) + "%");
    // Notes are searched and returned only for a role with `data` (7V-3b); a Sales Rep's search never reads them.
    const withNotes = (await this.access()).caps.includes("data"), note = (col: string) => withNotes ? `, CASE WHEN ${col} ILIKE ${like} ESCAPE '!' THEN left(${col}, 120) END AS note` : "", inNote = (col: string) => withNotes ? ` OR ${col} ILIKE ${like} ESCAPE '!'` : "";
    const products = (await e.conn.query(`SELECT product_id AS id, description AS label, category AS detail${note("notes")} FROM products WHERE product_id ILIKE ${like} ESCAPE '!' OR description ILIKE ${like} ESCAPE '!' OR barcode = ${sqlText(q)}${inNote("notes")} ORDER BY (barcode = ${sqlText(q)}) DESC NULLS LAST, product_id LIMIT 8`)).toArray();
    const customers = (await e.conn.query(`SELECT customer_id AS id, name AS label, tier AS detail${note("notes")} FROM customers WHERE customer_id ILIKE ${like} ESCAPE '!' OR name ILIKE ${like} ESCAPE '!'${inNote("notes")} ORDER BY customer_id LIMIT 8`)).toArray();
    const hit = (kind: SearchHit["kind"]) => (r: Record<string, unknown>): SearchHit => ({ kind, id: String(r.id), label: String(r.label ?? ""), detail: String(r.detail ?? ""), ...(withNotes && r.note !== null && r.note !== undefined ? { note: String(r.note) } : {}) });
    return [...products.map(hit("product")), ...customers.map(hit("customer"))];
  }
  /** Build the Margin Leak Report PDF in this worker (no upload), in the user's language; the export is audited.
   * `ids` limits the report to the findings selected on screen; without it every finding is in the report. */
  async leakReport(locale?: string, ids?: unknown) {
    const { bytes, view, generatedAt, chosen, of } = await this.leakPdf(locale, ids, false);
    const w = await this.writable();
    await w.conn.query("BEGIN");
    try { await appendAudit(w, "report.leak_pdf", { findings: String(chosen), of: String(of), bytes: String(bytes.byteLength), sample: String(view.sample) }); await w.conn.query("COMMIT"); }
    catch (error) { await w.conn.query("ROLLBACK").catch(() => undefined); throw error; }
    this.dirty = true; await this.save(); this.touch();
    return { name: `rebatehq-leak-report-${generatedAt.slice(0, 10)}.pdf`, blob: new Blob([bytes as Uint8Array<ArrayBuffer>], { type: "application/pdf" }), bytes: String(bytes.byteLength), status: await this.status() };
  }
  /** `shared`: the version for the team. Invoices, their lines and the names of the source files are never shared (decision D17), so it is built without them. */
  private async leakPdf(locale: string | undefined, ids: unknown, shared: boolean) {
    const view = await this.leaks(), engine = this.requireEngine(), all = view.result;
    let chosen = all.findings;
    if (ids !== undefined && ids !== null) {
      if (!Array.isArray(ids) || !ids.length || ids.length > all.findings.length || ids.some(id => typeof id !== "string") || new Set(ids).size !== ids.length) throw new VaultError("INPUT", msg("report.badSelection"));
      const known = new Set(all.findings.map(f => f.id)); if (ids.some(id => !known.has(id as string))) throw new VaultError("INPUT", msg("report.badSelection"));
      const pick = new Set(ids as string[]); chosen = all.findings.filter(f => pick.has(f.id));
    }
    await this.leakFor(undefined, true);
    const totals = await scopeTotals(engine, chosen.map(f => f.id));
    const result = { ...all, findings: chosen, totalCents: totals.totalCents, overlapCents: totals.overlapCents, overlapLines: totals.overlapLines, dedupedCents: totals.dedupedCents, affectedLines: totals.affectedLines };
    const evidence: Record<string, Awaited<ReturnType<typeof leakRows>>["rows"]> = {};
    if (!shared) for (const f of result.findings.slice(0, 6)) evidence[f.id] = (await leakRows(engine, f.id, 0)).rows.slice(0, 5);
    const meta = (await engine.conn.query("SELECT count(*)::VARCHAR AS n, strftime(min(sale_date), '%Y-%m-%d') AS a, strftime(max(sale_date), '%Y-%m-%d') AS b FROM sales_lines")).toArray()[0];
    const sales = (await listSources(engine)).filter(s => s.role === "sales_history");
    const rejected = sales.reduce((sum, s) => sum + Number(s.rowsRejected), 0);
    const skipped = sales.reduce((sum, s) => sum + Number(s.rowsSkipped), 0);
    const sources = shared ? [] : sales.map(s =>
      s.sourceCurrency === s.workspaceCurrency ? s.name :
        s.name + " (" + translate(isLocale(locale) ? locale : "en", "own.rateReceipt", {
          source: s.sourceCurrency, rate: s.fxRate, target: s.workspaceCurrency, date: s.importedAt.slice(0, 10)
        }) + " Ã‚Â· " + (this.demo && this.demoRateEvidence
          ? translate(isLocale(locale) ? locale : "en", "own.evidence", { ...this.demoRateEvidence })
          : translate(isLocale(locale) ? locale : "en", "own.unverified")) + ")");
    const generatedAt = new Date().toISOString();
    if (this.demo) setPdfWatermark(translate(isLocale(locale) ? locale : "en", view.sample ? "demo.pdfWatermark" : "demo.uploadWatermark"));
    const bytes = leakReport({ shared, rejected, skipped, brand: await documents.documentBrand(engine), currency: await workspaceCurrency(engine), locale: isLocale(locale) ? locale : "en", generatedAt, sample: view.sample, lines: String(meta.n), from: meta.a === null ? null : String(meta.a), to: meta.b === null ? null : String(meta.b), sources, waterfall: await waterfall(engine), leaks: result, roi: view.roi, evidence, scope: { chosen: chosen.length, of: all.findings.length, affectedLines: totals.affectedLines } });
    return { bytes, view, generatedAt, chosen: chosen.length, of: all.findings.length, from: meta.a === null ? null : String(meta.a), to: meta.b === null ? null : String(meta.b) };
  }
  /** Re-run reconciliation; open differences are replaced, accepted ones keep their status. */
  async reconcile() {
    const engine = this.requireEngine(), d = await findDifferences(engine), at = new Date().toISOString();
    // A read-only command (audit B-6): open differences are recorded only while the licence allows writes. Roadmap 14.5
    // (audit L-1): and only when they changed; before, every visit with an open difference rewrote and saved the vault.
    if (this.licence.writable && await differencesChanged(engine, d.found)) {
      const w = await this.writable();
      await w.conn.query("BEGIN");
      try { await w.conn.query(await recordSql(d.found, at)); await appendAudit(w, "reconcile.recorded", { open: String(d.found.length) }); await w.conn.query("COMMIT"); } catch (error) { await w.conn.query("ROLLBACK").catch(() => undefined); throw error; }
      this.packLast=null; this.dirty = true; await this.save();
    }
    return reconSummary(engine, d, at);
  }
  async reconAccept(id: string | null) {
    const engine = await this.writable();
    if (id === null && Number((await engine.conn.query("SELECT count(*) AS n FROM recon_issues WHERE status='open'")).toArray()[0].n)>RECON_PREVIEW)
      throw new VaultError("REPORT",msg("checks.unseen"));
    await engine.conn.query("BEGIN");
    try {
      await engine.conn.query(`UPDATE recon_issues SET status='accepted' WHERE status='open'${id === null ? "" : ` AND id=${sqlText(id)}`}`);
      await appendAudit(engine, "reconcile.accepted", { issue: id ?? "all open" }); await engine.conn.query("COMMIT");
    } catch (error) { await engine.conn.query("ROLLBACK").catch(() => undefined); throw error; }
    this.packLast=null; this.dirty = true; await this.save();
    const d = await findDifferences(engine);
    return { status: await this.status(), recon: await reconSummary(engine, d, new Date().toISOString()) };
  }
  /** Rebuild the pre-aggregate from the imported lines (never edits the lines), then reconcile. */
  async reconRebuild() {
    const engine = await this.writable();
    await this.derived(engine);
    await engine.conn.query("BEGIN");
    try { await appendAudit(engine, "reconcile.rebuilt", {}); await engine.conn.query("COMMIT"); } catch (error) { await engine.conn.query("ROLLBACK").catch(() => undefined); throw error; }
    await this.save();
    const d = await findDifferences(engine);
    return { status: await this.status(), recon: await reconSummary(engine, d, new Date().toISOString()) };
  }

  private async pricingWrite(action: string, work: (e: Engine) => Promise<void>) { await this.write(action, { actor: this.identity.userId }, work); }
  /** One audited, atomic change that is saved before it returns. */
  /** `data`: false for what sharing keeps for itself (its keys and log, the copies of the team). It is audited and saved the same way, but it is no
   *  change of the vault's own data: an import someone has just reviewed stays valid, and finished results are kept. */
  private async write(action: string, details: Record<string, string>, work: (e: Engine) => Promise<void>, data = true) {
    const e=await this.writable(); await e.conn.query('BEGIN');
    // Review flaw 16: totals left out of date by a failed rebuild after an import are rebuilt inside the next change.
    const counts=data||this.derivedStale;
    try {await work(e);if(this.derivedStale)await this.financialBody(e);await appendAudit(e,action,details);await e.conn.query('COMMIT');this.derivedStale=false;}
    catch(error){await e.conn.query('ROLLBACK').catch(()=>undefined);throw error;}
    this.dirty=true;if(counts){this.dataVersion++;this.leakCache=null;}if(!this.oneSave)await this.save();this.touch();
  }
  // ---- 5A: access, home, checklist, item cleanup, cost basis -----------------------------
  /** What the signed-in person may do here (cached until a role, the owner or the preview changes). */
  async access(): Promise<Access> {
    const e = this.requireEngine();
    // S3c: what this seat holds read-only travels with the role, so screens can disable those writes before they are tried.
    if (!this.accessCache) { const a = await roles.accessFor(e, this.identity.userId, this.viewAs);
      // Vaults since v9 always have relay_state; a hand-built test vault without it simply shares nothing.
      const held = await this.receivingPacks().catch(error => { if (/relay_state/.test(String(error))) return null; throw error; }); this.accessCache = { ...a, shared: held ? { packs: Object.fromEntries(held) } : null }; }
    return this.accessCache;
  }
  /** Called by the command dispatcher before every command: a role that may not do something never reaches its query. */
  /**
   * Review flaw 15: roles live inside the encrypted vault, so while it is locked no role can be checked. A command
   * that needs one is refused then, except those in LOCKED_ACTIONS (the restore card reads its backup reminder).
   */
  async guard(cap: Cap | null, action?: Action) {
    if (!cap) return;
    if (!this.engine) { if (action && LOCKED_ACTIONS.has(action)) return; throw new VaultError("LOCKED", msg("vault.unlockYourVaultFirst")); }
    const a = await this.access();
    if (!a.caps.includes(cap)) throw new VaultError("FORBIDDEN", msg("vault.cannotDoThisAsk", { roleLabel: a.roleLabel }));
  }
  /** A vault from before roles existed has none; whoever unlocks it becomes its Owner, once. */
  private async seedRoles() {
    const e = this.requireEngine();
    if (Number((await e.conn.query("SELECT count(*) AS n FROM role_assignments")).toArray()[0].n) > 0) return;
    if (!this.licence.writable) return; // seeding is a write; a read-only vault keeps the default owner access until it can save (audit B-6)
    const owner = (await pricing.pricingState(e)).owner, id = this.identity.userId;
    await this.write("roles.seeded", { actor: id }, async w => { await w.conn.query(roles.seedSql(id, owner && owner.id === id ? owner.name : "Vault owner", new Date().toISOString())); });
    this.accessCache = null;
  }
  async home(): Promise<HomeData> {
    const e = this.requireEngine(), access = await this.access(), has = (c: Cap) => access.caps.includes(c), state = await pricing.pricingState(e);
    // The greeting uses the caller's own name only: their role assignment, else the Pricing Owner name when that is them.
    const named = (await e.conn.query(`SELECT display_name FROM role_assignments WHERE user_id=${sqlText(this.identity.userId)} AND display_name<>'Vault owner'`)).toArray()[0];
    const displayName = named ? String(named.display_name) : state.owner?.id === this.identity.userId ? state.owner.name : null;
    const out: HomeData = { access, checklist: await this.checklist(), pricingOwner: state.owner?.name ?? null, guardrails: String(state.guards.length), displayName };
    const count = async (sql: string) => String((await e.conn.query(sql)).toArray()[0].n);
    if (has("cost")) { const w = await waterfall(e); out.margin = { netPocket: w.netPocket, margin: w.margin, rate: w.rate, uncostedLines: w.uncostedLines, lines: w.lines }; out.roi = await roiSummary(e); }
    if (has("data")) out.openFixLater = await count("SELECT count(*) AS n FROM rejected_rows WHERE status='open'");
    if (has("reconcile")) out.openRecon = await count("SELECT count(*) AS n FROM recon_issues WHERE status='open'");
    if (has("pricing")) { out.previews = await count("SELECT count(*) AS n FROM rule_runs WHERE status='preview'"); out.rules = await count("SELECT count(*) AS n FROM rules"); }
    return out;
  }
  async checklist() {
    const e = this.requireEngine(), { view, newly } = await setup.read(e);
    // Persist newly reached steps only when that costs nothing extra (no unsaved change, vault already writable).
    if (this.licence.writable && newly.length && !this.dirty && readyToWrite(e)) {
      await this.write("setup.steps", { steps: newly.join(",") }, async w => { await w.conn.query(setup.saveSql(newly, "auto", new Date().toISOString())); });
      return (await setup.read(this.requireEngine())).view;
    }
    return view;
  }
  async checklistMark(step: setup.Step) {
    if (!setup.STEP_INFO[step]?.manual) throw new VaultError("SETUP", msg("vault.onlyTheTeamStep"));
    await this.write("setup.marked", { step }, async w => { await w.conn.query(setup.saveSql([step], "manual", new Date().toISOString())); });
    return this.checklist();
  }
  private async actor() { const a = await roles.accessFor(this.requireEngine(), this.identity.userId, null); const owner = (await pricing.pricingState(this.requireEngine())).owner; return { userId: this.identity.userId, role: a.role, namedOwner: costRole(a.role) && owner?.id === this.identity.userId }; }
  async roleList(): Promise<RoleList> {
    await this.seedRoles();
    const e = this.requireEngine(), you = await this.access(), canManage = you.caps.includes("roles"), all = await roles.people(e, this.identity.userId);
    return { canPreview: await this.ownRole() === "owner", people: canManage ? all : all.filter(p => p.you), you, pricingOwner: (await pricing.pricingState(e)).owner?.name ?? null, canManage, sharing: await this.roleSharing(canManage) };
  }
  /** What Team and roles shows about sharing: the draft or signed grid decides who receives which built packs. */
  private async roleSharing(canManage: boolean): Promise<import("./protocol").RoleSharing> {
    const state = await this.relayStateRead(), signed = this.signedGrid(state), grid = this.effectiveGrid(state);
    const canSign = !!signed && signed.people.some(p => p.userId === this.identity.userId && p.role === "owner"), built = new Set<string>(sharing.PACK_IDS);
    const receives = grid && canManage ? Object.fromEntries(grid.people.map(p => [p.userId,
      packsFor(p.role, grid.namedOwner === p.userId, Object.fromEntries(grid.ticks) as Partial<Record<typeof p.role, readonly AnyPack[]>>, p.extras).filter(x => built.has(x))])) : null;
    return { joined: state.epochs.length > 0, canSign, receives, waiting: canSign ? this.waitingChanges(state, grid) : null, oldDraft: canSign && !!this.oldDraft(state, signed), keysWait: !canSign ? null : this.licence.writable ? this.keysWait : "licence",
      defaulted: canSign ? (state.gridDefaulted ?? []).filter(u => grid?.people.some(p => p.userId === u && p.role === "sales_rep")) : [] };
  }
  async roleSet(userId: string, name: string, role: RoleId) {
    await this.seedRoles();
    const e = this.requireEngine(), plan = await roles.setSql(e, await this.actor(), { userId, name, role }, new Date().toISOString());
    await this.write("roles.assigned", { actor: this.identity.userId, user: plan.userId, role }, async w => { await w.conn.query(plan.sql); });
    this.accessCache = null; await this.gridChange([{ kind: "role", userId: plan.userId, role }]); return this.roleList();
  }
  async roleRemove(userId: string) {
    const sql = await roles.removeSql(this.requireEngine(), await this.actor(), userId);
    await this.write("roles.removed", { actor: this.identity.userId, user: userId }, async w => { await w.conn.query(sql); });
    this.accessCache = null; await this.gridChange([{ kind: "role", userId, role: "sales_rep" }]); return this.roleList();
  }
  /**
   * PR 5.1a: someone was removed from the workspace. The server has shut them out already; here everyone else gets new keys at once
   * instead of on a later tick, and nothing decided about this person earlier is left to come back with them. If the keys cannot go
   * out now, the background tick makes them as soon as it can, because the server no longer lists the person.
   */
  async memberLeft(userId: string, signal: AbortSignal): Promise<RoleList> {
    if (typeof userId !== "string" || !userId || userId === this.identity.userId) throw new VaultError("ROLES", msg("err.roles.youCannotRemoveYour"));
    const state = await this.relayStateRead(), about = (c: GridChange) => "userId" in c && c.userId === userId;
    if (state.gridChanges?.some(about)) await this.gridStateWrite("sharing.member_left", s => { s.gridChanges = (s.gridChanges ?? []).filter(c => !about(c)); if (!s.gridChanges.length) delete s.gridChanges; });
    if (!state.epochs.length) {
      // Without sharing this vault keeps the roles itself. The named Pricing Owner stays until another one is named.
      const sql = await roles.removeSql(this.requireEngine(), await this.actor(), userId).catch((e: unknown) => { if (e instanceof VaultError) return null; throw e; });
      if (sql) await this.write("roles.removed", { actor: this.identity.userId, user: userId }, async w => { await w.conn.query(sql); });
      this.accessCache = null; return this.roleList();
    }
    try { const session = await this.relaySession(signal); await this.renewKeys(session, await session.sync()); }
    catch (error) { if (signal.aborted) throw error; this.keysWait = notSent(error); this.lookAgain(true); }
    return this.roleList();
  }
  /** The person's own role, whatever they are previewing. */
  private async ownRole() { return (await roles.accessFor(this.requireEngine(), this.identity.userId, null)).role; }
  /** Preview another role's view. It only ever removes capabilities from your own, and resets on lock. */
  async rolePreview(role: RoleId | null) {
    if (role !== null && !isRole(role)) throw new VaultError("ROLES", msg("vault.chooseOneOfThe"));
    this.requireEngine();
    // PR 1.3: only an Owner looks through another role. Leaving a preview (null) is always allowed.
    if (role !== null && await this.ownRole() !== "owner") throw new VaultError("FORBIDDEN", msg("roles.previewOwnerOnly"));
    this.viewAs = role; this.accessCache = null; return this.roleList();
  }
  async costBasis() { return costBasis(this.requireEngine()); }
  async costBasisSet(group: string, basis: BasisId | null) {
    const sql = basisSql(group, basis);
    await this.write("costbasis.set", { actor: this.identity.userId, group: group.slice(0, 160), basis: basis ?? "invoice" }, async w => { await w.conn.query(sql); });
    return costBasis(this.requireEngine());
  }
  async cleanupScan() { return cleanup.scan(this.requireEngine()); }
  async cleanupHistory() { return cleanup.history(this.requireEngine()); }
  /** One fix inside its own transaction (the caller rebuilds the margin totals and saves). Returns whether a merge's second step finished. */
  private async applyFix(e: Engine, kind: cleanup.FixKind, key: string, target: string | null) {
    const p = await cleanup.plan(e, kind, key, target, this.identity.userId, new Date().toISOString());
    await e.conn.query("BEGIN");
    try { await e.conn.query(p.sql); await appendAudit(e, "cleanup.applied", { fix_id: p.fixId, kind, cells: String(p.cells) }); await e.conn.query("COMMIT"); }
    catch (error) { await e.conn.query("ROLLBACK").catch(() => undefined); throw error; }
    let finished = true;
    if (p.finishSql) { try { await e.conn.query(`BEGIN; ${p.finishSql} COMMIT`); } catch { await e.conn.query("ROLLBACK").catch(() => undefined); finished = false; } }
    return { id: p.fixId, summary: p.summary, finished };
  }
  private async undoFix(e: Engine, id: string) {
    const p = await cleanup.undoPlan(e, id, this.identity.userId, new Date().toISOString());
    await e.conn.query("BEGIN");
    try { await e.conn.query(p.sql); await appendAudit(e, "cleanup.undone", { fix_id: id, kind: p.kind, restored: String(p.restored), skipped: String(p.skipped) }); await e.conn.query("COMMIT"); }
    catch (error) { await e.conn.query("ROLLBACK").catch(() => undefined); throw error; }
    return p;
  }
  /** After fixes: merges changed product IDs on lines, so rebuild the margin totals once; then save. */
  private async afterFixes(e: Engine, merged: boolean) {
    this.dirty = true; if (merged) await this.derived(e); else { this.dataVersion++; this.leakCache = null; }
    await this.save(); this.touch();
  }
  async cleanupApply(kind: cleanup.FixKind, key: string, target: string | null = null): Promise<CleanupApplied> {
    const e = await this.writable(), fix = await this.applyFix(e, kind, key, target);
    await this.afterFixes(e, kind === "merge_duplicates");
    return { fix: fix.summary, finished: fix.finished, status: await this.status(), scan: await cleanup.scan(e), history: await cleanup.history(e) };
  }
  async cleanupUndo(id: string): Promise<CleanupUndone> {
    const e = await this.writable(), p = await this.undoFix(e, id);
    await this.afterFixes(e, p.kind === "merge_duplicates");
    return { summary: p.summary, restored: String(p.restored), skipped: String(p.skipped), status: await this.status(), scan: await cleanup.scan(e), history: await cleanup.history(e) };
  }
  /** Merge every "certain" duplicate group (case or spacing only) as one batch: each group is its own undoable fix, but the margin totals are rebuilt and saved once. */
  async cleanupMergeAll(progress?: Progress): Promise<CleanupMergedAll> {
    const e = await this.writable(progress), ids: string[] = [], tried = new Set<string>(); let unfinished = 0, skipped = 0, merged = false;
    try {
      for (let pass = 0; pass < 200; pass++) {
        const groups = (await cleanup.scan(e)).duplicates.filter(g => g.confidence === "certain" && !tried.has(g.key));
        if (!groups.length) break;
        for (const g of groups) {
          tried.add(g.key); progress?.(msg("vault.mergingDuplicateSkus"), String(ids.length + skipped), String(ids.length + skipped + groups.length));
          try { const fix = await this.applyFix(e, "merge_duplicates", g.key, null); ids.push(fix.id); merged = true; if (!fix.finished) unfinished++; }
          catch (error) { if (error instanceof VaultError) skipped++; else throw error; } // for example a group over the line limit: leave it for a manual merge
        }
      }
    } finally { if (merged) await this.afterFixes(e, true); }
    return { merged: String(ids.length), skipped: String(skipped), unfinished: String(unfinished), ids, status: await this.status(), scan: await cleanup.scan(e), history: await cleanup.history(e) };
  }
  /** Undo several fixes (newest first) with one rebuild and one save. */
  async cleanupUndoMany(ids: string[]): Promise<CleanupUndone> {
    if (!Array.isArray(ids) || ids.length > 5000 || ids.some(i => typeof i !== "string" || i.length > 64)) throw new VaultError("CLEANUP", msg("vault.chooseTheFixesTo"));
    const e = await this.writable(); let restored = 0, skipped = 0, merged = false, count = 0;
    try { for (const id of [...ids].reverse()) { const p = await this.undoFix(e, id); restored += p.restored; skipped += p.skipped; count++; merged ||= p.kind === "merge_duplicates"; } }
    finally { if (count) await this.afterFixes(e, merged); }
    return { summary: msg("vault.fixCount", { count }), restored: String(restored), skipped: String(skipped), status: await this.status(), scan: await cleanup.scan(e), history: await cleanup.history(e) };
  }  /** Guardrails and price floors are visible to every role; rules, simulations and their costs only to roles that edit pricing. */
  async competitorList(product:string,customer:string|null=null){this.opsTier();return market.competitors(this.requireEngine(),product,customer);}
  async competitorAdd(input:market.CompetitorInput){this.opsTier();inputObject(input);await this.pricingWrite('pricing.competitor_recorded',async e=>{await e.conn.query(await market.competitorSql(e,input,this.identity.userId));});return this.competitorList(input.product);}
  async priceGrid(offset=0,search='',query?:unknown){return grid.gridRows(this.requireEngine(),this.licence.tier!=='starter',offset,search,query);}
  async priceGridPaste(text:string,keys:string[],start:number){return grid.pastedPrices(text,keys,start);}
  async priceGridDraft(edits:grid.GridEdit[],revision:string){await this.requireOwnerNamed();let id='';await this.pricingWrite('pricing.grid_drafted',async e=>{id=await grid.gridDraft(e,edits,revision,this.identity.userId,this.licence.tier);});return this.rulePreview(id);}
  async ruleWhatIf(id:string,increase:string,exact:boolean){this.opsTier();if(typeof exact!=='boolean')grid.fail();return whatIf(this.requireEngine(),id,increase,exact,this.dataVersion);}
  async serviceOrders(offset=0,query?:unknown){this.opsTier();return serviceCost.serviceOrders(this.requireEngine(),offset,query);}
  async serviceFlag(key:string,free:boolean){this.opsTier();await this.pricingWrite('pricing.delivery_confirmed',async e=>{await e.conn.query(await serviceCost.serviceFlagSql(e,key,free,this.identity.userId));});return this.serviceOrders();}
  async priceLandedState(id?:string,offset=0,query?:unknown){this.opsTier();return market.landedState(this.requireEngine(),id,offset,query);}
  async priceLandedCheck(receipt:string,file:File,signal?:AbortSignal){this.opsTier();const e=this.requireEngine(),r=(await pricing.rows(e,`SELECT rows_json FROM price_export_receipts WHERE id=${sqlText(receipt)}`))[0];if(!r)grid.fail();const result=await market.landedFile(file,JSON.parse(r.rows_json),signal),id=crypto.randomUUID();await this.pricingWrite('pricing.landed_checked',async db=>{await db.conn.query(`INSERT INTO price_landed_checks VALUES(${sqlText(id)},${sqlText(receipt)},${sqlText(file.name.slice(0,160))},${sqlText(new Date().toISOString())},${sqlText(JSON.stringify(result))})`);});return this.priceLandedState(id);}
  private opsTier(){if(this.licence.tier==='starter')throw new VaultError('LICENCE',msg('ops.needPro'));}
  async marginBridge(input?:BridgeInput){this.opsTier();if(input!==undefined)inputObject(input);return bridge(this.requireEngine(),input);}
  async priceOpsState(){this.opsTier();return ops.opsState(this.requireEngine());}
  async priceExceptions(input?:ops.ExceptionInput){this.opsTier();return ops.exceptions(this.requireEngine(),input);}
  async priceExpiry(days:number,asOf?:string,offset?:number,query?:unknown){this.opsTier();return ops.expiry(this.requireEngine(),days,asOf,offset,query);}
  async pricePlan(input:ops.PlanInput){this.opsTier();inputObject(input);await this.requireOwnerNamed();let run='';const details={actor:this.identity.userId,run_id:''};await this.write('pricing.plan_drafted',details,async e=>{run=await ops.planDraft(e,input,this.identity.userId);details.run_id=run;});return this.rulePreview(run);}
  async priceRollback(version:string){this.opsTier();await this.requireOwnerNamed();let run='';const details={actor:this.identity.userId,run_id:'',version_id:version};await this.write('pricing.rollback_drafted',details,async e=>{run=await grid.gridRollback(e,version,this.identity.userId,this.licence.tier)??await ops.rollbackDraft(e,version,this.identity.userId);details.run_id=run;});return this.rulePreview(run);}
  async priceLetter(id:string,locale:import('../i18n/core').Locale){this.opsTier();const file=await ops.increaseLetter(this.requireEngine(),id,locale);await this.pricingWrite('pricing.letter_exported',async()=>{});return file;}
  async pricingState(){const state=await pricing.pricingState(this.requireEngine()),caps=(await this.access()).caps;
    // Team sharing: a floor based on cost is shown only to a role that can see cost (the same rule as the shared guardrails pack).
    const guards=caps.includes('cost')?state.guards:state.guards.map(g=>({tier:g.tier,category:g.category,start:g.start,target:g.target,floor:g.protectedFloor?g.target:g.floor,protectedFloor:false}));
    if(caps.includes('pricing'))return {...state,guards};return {...state,guards,rules:[],runs:[]};}
  /** Pricing changes need a named Pricing Owner (required at setup). */
  private async requireOwnerNamed(){if(!(await this.access()).ownerNamed)throw new VaultError('OWNER',msg("vault.nameAPricingOwner"));}
  async pricingOwner(name:string, userId:string, backupDays=7){
    name=pricing.label(name);userId=pricing.label(userId);
    if(!Number.isInteger(backupDays)||backupDays<1||backupDays>90)throw new VaultError('PRICING',msg("vault.chooseABackupReminder"));
    await this.seedRoles();
    await this.pricingWrite('pricing.owner_set',async e=>{
      // Stress test S9: a role without cost access is never named Pricing Owner.
      if(!costRole(await roles.roleOf(e,userId)))throw new VaultError('ROLES',msg("vault.pricingOwnerIsRep",{name}));
      const current=(await pricing.pricingState(e)).owner;
      // Only the named Pricing Owner hands the role on; a vault Owner may too when the one named lacks cost access, who has no rights to do it.
      if(current){const named=(await e.conn.query("SELECT owner_id FROM pricing_settings WHERE id=1")).toArray()[0]?.owner_id;
        const repair=(await this.access()).role==='owner'&&typeof named==='string'&&!costRole(await roles.roleOf(e,named));
        if(!repair)await pricing.owner(e,this.identity.userId);}
      else if(userId!==this.identity.userId)throw new VaultError('PRICING',msg("vault.firstNameYourselfAs"));await e.conn.query(`DELETE FROM pricing_settings WHERE id=1;INSERT INTO pricing_settings VALUES(1,${sqlText(userId)},${sqlText(name)},${backupDays});UPDATE vault_meta SET pricing_revision=pricing_revision+1 WHERE id=1`);});
    // PR 1.2: with sharing on, the signed grid names the Pricing Owner; without this the next sync put the earlier one back.
    await this.gridChange([{kind:'named',userId}]);
    this.accessCache=null;
    return this.pricingState();
  }
  async guardSet(input: pricing.GuardInput){await this.requireOwnerNamed();await this.pricingWrite('pricing.guardrail',async e=>{await e.conn.query(pricing.guardSql(input));});return this.pricingState();}
  async ruleSave(input: pricing.RuleInput){await this.requireOwnerNamed();let id='';await this.pricingWrite('pricing.rule_version',async e=>{const r=await pricing.ruleSql(e,input);id=r.id;await e.conn.query(r.sql);});return {id,state:await this.pricingState()};}
  async ruleSimulate(id:string){await this.requireOwnerNamed();let result:{id:string;count:number;ms:number}|undefined;
    await this.pricingWrite('pricing.simulated',async e=>{const r=await pricing.simulate(e,id);await e.conn.query(r.sql);result=r;});
    return {...await pricing.preview(this.requireEngine(),result!.id),ms:result!.ms};
  }
  async rulePreview(id:string,offset=0,query?:unknown){if(id.startsWith("ops-"))this.opsTier();return id.startsWith("grid-")?grid.gridPreview(this.requireEngine(),id,this.licence.tier,offset,query):pricing.preview(this.requireEngine(),id,offset,query);}
  async ruleApprove(id:string){if(id.startsWith("ops-"))this.opsTier();await this.pricingWrite('pricing.approved',async e=>{const isGrid=id.startsWith('grid-');await e.conn.query(await pricing.approveSql(e,id,this.identity.userId,isGrid?await grid.gridApproval(e,id,this.licence.tier):await ops.approvalMatrixSql(e,id),isGrid?await grid.gridPreview(e,id,this.licence.tier):undefined));await this.financialBody(e);});const config=await backupConfig(this.storage.scope);if(config.directory)await this.backupNow().catch(()=>undefined);return {preview:await this.rulePreview(id),backup:await this.backupStatus()};}
  // Roadmap 15.6: a workspace's own export layouts. Listing them needs export rights, as does changing them.
  async exportLayouts(){return layouts.layouts(this.requireEngine());}
  async exportLayoutSave(input:unknown,id?:unknown){const p=await layouts.saveSql(this.requireEngine(),input,id,this.identity.userId,new Date().toISOString());await this.write('pricing.layout_saved',{id:p.id,actor:this.identity.userId},e=>e.conn.query(p.sql).then(()=>undefined));return this.exportLayouts();}
  async exportLayoutDelete(id:unknown){const sql=await layouts.deleteSql(this.requireEngine(),id);await this.write('pricing.layout_deleted',{id:String(id),actor:this.identity.userId},e=>e.conn.query(sql).then(()=>undefined));return this.exportLayouts();}
  async priceExport(id:string,profile:ErpProfile,format:'csv'|'xlsx',layout?:string){
    if(id.startsWith('ops-'))this.opsTier();
    if(layout!==undefined&&layout!==null)return this.priceExportCustom(id,layout,format);
    const e=this.requireEngine();const file=id.startsWith('grid-')?await market.gridExport(e,id,profile,format,this.licence.tier,await this.rulePreview(id)):await pricing.exportPrices(e,id,profile,format,await ops.exportCustomer(e,id));
    const receipt=await market.exportReceipt(e,id,profile,this.licence.tier),receiptSql=await market.receiptSql(id,profile,file.blob,receipt);
    await this.pricingWrite('pricing.exported',async e=>{await e.conn.query(`UPDATE rule_runs SET status='exported' WHERE id=${sqlText(id)};${receiptSql}`);});return file;
  }
  /** The approved rows of the run, reshaped by a custom layout. The receipt is the generic one: the same prices. */
  private async priceExportCustom(id:string,layoutId:string,format:'csv'|'xlsx'){
    if(!['csv','xlsx'].includes(format))throw new VaultError('PRICING',msg('layout.invalid'));
    const e=this.requireEngine(),l=await layouts.layout(e,layoutId),status=(await this.rulePreview(id)).status;
    if(!['approved','exported'].includes(status))throw new VaultError('PRICING',msg('rules.thePricingOwnerMust'));
    const receipt=await market.exportReceipt(e,id,'generic',this.licence.tier),file=layouts.layoutFile(l,receipt,format),receiptSql=await market.receiptSql(id,'generic',file.blob,receipt);
    await this.pricingWrite('pricing.exported',async e=>{await e.conn.query(`UPDATE rule_runs SET status='exported' WHERE id=${sqlText(id)};${receiptSql}`);});
    return {...file,logName:'rebatehq-change-log.csv',log:market.csvBlob(market.receiptTable(receipt)),warning:msg('layout.unverified',{name:l.name})};
  }
  async backupStatus(){const c=await backupConfig(this.storage.scope);const settings=this.engine?(await this.pricingState()).owner:null;const days=settings?.backupDays??7;const permission=await folderPermission(c.directory);return {permission,accessPaused:paused(permission),configured:!!c.directory,hours:c.hours,last:c.last,error:c.error||!!c.pendingWrite,days,reminder:paused(permission)||!!c.pendingWrite||!c.last||Date.now()-Date.parse(c.last)>days*86400000};}
  async backupConfigure(directory:FileSystemDirectoryHandle|null,hours:number){this.requireEngine();if(!Number.isInteger(hours)||hours<1||hours>168)throw new VaultError('BACKUP',msg("vault.chooseABackupInterval"));const old=await backupConfig(this.storage.scope);await storeBackupConfig(this.storage.scope,{...old,directory,hours});return this.backupStatus();}
  async backupNow(){
    const c=await backupConfig(this.storage.scope);if(!c.directory)throw new VaultError('BACKUP',msg("vault.chooseABackupFolder"));
    if(paused(await folderPermission(c.directory))) throw new VaultError('BACKUP',msg('backup.reconnect'));
    try {
      if(this.licence.writable)await this.pricingWrite('backup.folder_export',async()=>{});
      const h=await this.storage.readHead();
      const preserve=!!c.pendingWrite;
      await writeBackup(await this.storage.file(h!.current),c.directory,preserve,async()=>{
        await storeBackupConfig(this.storage.scope,{...c,pendingWrite:true});
        c.pendingWrite=true;
      });
      await storeBackupConfig(this.storage.scope,{...c,pendingWrite:false,last:new Date().toISOString(),error:false});
    }
    catch(error){await storeBackupConfig(this.storage.scope,{...c,error:true});throw error;}
    return this.backupStatus();
  }
  async backupDue(){if(!this.engine||this.dirty||this.demo)return;const c=await backupConfig(this.storage.scope);if(c.directory&&(c.pendingWrite||!c.last||Date.now()-Date.parse(c.last)>=c.hours*3600000)&&!paused(await folderPermission(c.directory)))await this.backupNow();}
  async backupExport(why:'backup.file_export'|'backup.cloud_kept'='backup.file_export'){if(this.licence.writable)await this.pricingWrite(why,async()=>{});
    // The file is the saved snapshot, so anything not yet saved is saved first and is in it.
    if(this.engine&&this.dirty)await this.save();
    const h=await this.storage.readHead();const blob=await this.storage.file(h!.current);
    // UI audit L03 (4 Dec 2026) counted a downloaded backup for the reminder the moment it was prepared, before anything was
    // saved. Pilot plan item 1 (12 Dec 2026): it counts once the person confirms the file is saved (backupSaved).
    this.preparedBackup=new Date().toISOString();return {name:'rebatehq-vault.enc',blob,generation:this.generation};}
  /** The person confirms the prepared download is saved: the backup date becomes the time that file was made. */
  async backupSaved(){const at=this.preparedBackup;if(!at)throw new VaultError('BACKUP',msg('vault.backup.nothingPrepared'));this.preparedBackup=null;
    const c=await backupConfig(this.storage.scope);await storeBackupConfig(this.storage.scope,{...c,last:at});return this.backupStatus();}
  /** The vault that was just opened was saved on another computer: what that one had waiting is not this one's to send. */
  private async moveSharing(mine:RelayState|null=null){
    // Without a licence it is not known which computer this is; what waits in a backup is old in any case.
    const moved=takenOver(await this.relayStateRead(),mine,this.licence.claims?.device??'');
    if(moved)await this.requireEngine().conn.query(`INSERT INTO relay_state VALUES(1,${sqlText(JSON.stringify(moved))}) ON CONFLICT(id) DO UPDATE SET payload=excluded.payload`);
  }
  async backupRestore(file:Blob,passphrase:string,recovery?: { fresh: Key; next: string },progress?:Progress,from:'file'|'cloud'='file'){
    if(this.engine||await this.storage.exists())throw new VaultError('BACKUP',msg("vault.restoreIntoAnEmpty"));
    if(file.size>600*1024*1024)throw new VaultError('BACKUP',msg("vault.thisBackupExceedsThe"));
    progress?.(msg("drill.verify"),"0","4","restore");
    await this.lease();let bytes:Uint8Array|undefined;
    // As on unlock, boot an empty engine while authenticating the backup. Never attach unauthenticated bytes.
    const booting = (this.preparedEngine ?? bootMemory()).then(engine => engine, () => null);
    this.preparedEngine = null;
    let attached = false;
    try {
      const value = await decrypt(file,passphrase,this.storage.scope,!!recovery);
      passphrase = "";
      bytes = value.bytes;
      this.snapshotSize = bytes.byteLength;
      const engine = await booting;
      if (!engine) throw new VaultError("ENGINE",msg("vault.engineFailed"));
      this.engine = engine;
      attached = true; // dispose now owns the engine even if attachment fails.
      progress?.(msg("drill.audit"),"1","4","restore");
      await attachSnapshot(engine,bytes);
      this.key = recovery?.fresh ?? value.key;
      if (recovery) this.verifyRotation = { passphrase: recovery.next };
      const meta=(await this.engine.conn.query('SELECT scope,tier FROM vault_meta WHERE id=1')).toArray()[0];if(meta.scope!==this.storage.scope||!['starter','professional','scale'].includes(meta.tier))throw new Error('metadata');
      if(!(await verifyAudit(this.engine)).valid)throw new Error('audit');this.vaultTier=meta.tier as Tier;this.tier=this.licence.effective(this.vaultTier);
      progress?.(msg("drill.build"),"2","4","restore");
      await this.migrate();await makeWritable(this.engine);
      await this.engine.conn.query('BEGIN');await this.moveSharing();await appendAudit(this.engine,'backup.restored',from==='cloud'?{from}:{});await this.engine.conn.query('COMMIT');this.dirty=true;this.generation=value.sequence;
      progress?.(msg("drill.save"),"3","4","restore");
      await this.save();await this.dropDownload();this.touch();return this.status();
    }catch(error){
      if (!attached) {
        bytes?.fill(0);
        await booting.then(e=>e ? closeMemory(e) : undefined).catch(()=>undefined);
      }
      await this.dispose();
      throw error instanceof VaultError?error:new VaultError('BACKUP',msg("vault.wrongPassphraseWorkspaceOr"));
    }
    finally { this.verifyRotation = undefined; }
  }

  /**
   * Restore a backup into a vault that is already unlocked (10 Dec 2026 team test: restore was offered only before a vault
   * existed). The backup is authenticated first, so a wrong passphrase or another workspace's file changes nothing. The
   * current vault is then saved and closed, the backup is opened and checked while this device's own snapshots are still on
   * disk, and only a usable backup replaces them: it is saved under its own key and the older snapshots are removed, as in a
   * passphrase change. A backup that cannot be used leaves the vault locked and unchanged. Returns the counts before and
   * after so the page can show what changed.
   */
  backupReplace(file: Blob, passphrase: string, generation: string, progress?: Progress) { return this.withoutUpload(() => this.backupReplaceNow(file, passphrase, generation, progress)); }
  private async backupReplaceNow(file: Blob, passphrase: string | Key, generation:string, progress?: Progress, saved?: () => Promise<void>) {
    this.requireEngine();
    if (this.dirty || generation !== this.generation) throw new VaultError("BACKUP", msg("drill.stale"));
    if (file.size > 600 * 1024 * 1024) throw new VaultError("BACKUP", msg("vault.thisBackupExceedsThe"));
    progress?.(msg("drill.verify"),"0","4","restore");
    let value: Awaited<ReturnType<typeof decrypt>>;
    try { value = await decrypt(file, passphrase, this.storage.scope); }
    catch { throw new VaultError("BACKUP", msg("vault.wrongPassphraseWorkspaceOr")); }
    finally { passphrase = ""; }
    const count = (s: VaultStatus) => ({ lines: s.lines, products: s.products, customers: s.customers });
    const before = count(await this.status());
    if (this.dirty) await this.save();
    const previous = BigInt(this.generation), mine = await this.relayStateRead(); // PR 4.5: this computer's own sharing key outlives the vault
    await this.dispose();
    await this.lease();
    try {
      progress?.(msg("drill.audit"),"1","4","restore");
      this.snapshotSize = value.bytes.byteLength; this.engine = await openMemory(value.bytes); this.key = value.key;
      const meta = (await this.engine.conn.query("SELECT scope,tier FROM vault_meta WHERE id=1")).toArray()[0];
      if (meta.scope !== this.storage.scope || !["starter", "professional", "scale"].includes(meta.tier)) throw new Error("metadata");
      if (!(await verifyAudit(this.engine)).valid) throw new Error("audit");
      this.vaultTier = meta.tier as Tier; this.tier = this.licence.effective(this.vaultTier);
      progress?.(msg("drill.build"),"2","4","restore");
      await this.migrate(); await makeWritable(this.engine);
      await this.engine.conn.query("BEGIN"); await this.moveSharing(mine); await appendAudit(this.engine, "backup.replaced", saved ? { from: "cloud" } : {}); await this.engine.conn.query("COMMIT");
    } catch { await this.dispose(); throw new VaultError("BACKUP", msg("vault.backup.replaceKeptCurrent")); }
    try {
      // The new snapshot must sort after this device's own, so the pointer moves forward.
      const restored = BigInt(value.sequence); this.generation = (restored > previous ? restored : previous).toString();
      progress?.(msg("drill.save"),"3","4","restore");
      this.dirty = true; await this.save();
    } catch (error) { await this.dispose(); throw error instanceof VaultError ? error : new VaultError("SAVE", msg("vault.backup.replaceKeptCurrent")); }
    await saved?.();
    try { await this.storage.dropOlder(); } catch { throw new VaultError("SAVE", msg("vault.backup.cleanupFailed")); }
    this.recovered = false; this.accessCache = null; this.touch();
    const status = await this.status();
    return { status, before, after: count(status) };
  }

  async verify() { return verifyAudit(this.requireEngine()); }
  async lock() {
    if (this.engine && this.dirty) await this.save();
    this.cloud()?.soon(true);
    await this.sendBeforeLock();
    await this.dispose(); return this.status();
  }
  /** `locked` is called as soon as the last change is on disk, so the screen locks before a waiting edit is sent. */
  async autoLock(locked?: (saved: boolean) => void) {
    let saved = true;
    try { if (this.engine && this.dirty) await this.save(); } catch { saved = false; }
    this.cloud()?.soon(true);
    try { locked?.(saved); if (saved) await this.sendBeforeLock(); }
    finally { await this.dispose(); }
    return saved;
  }
  private async dispose() {
    this.arriving?.stop.abort(); this.arriving = null; this.arrival = null;
    if (this.timer) clearTimeout(this.timer); this.timer = null; this.stopBell(); this.lastBackground = 0; this.lookAgain(false);
    this.publishDueAt = 0; this.unsentSince = 0; this.editedAt = 0; this.followingSince = 0; this.senderAsked = { at: 0, open: null }; this.republishAt = 0; this.oneSave = false; this.resendDone.clear(); this.missing.clear(); this.noting = null; this.noted = false;
    if (this.warmTimer) clearTimeout(this.warmTimer); this.warmTimer = null; this.warmDone?.resolve(false); this.warmDone = null;
    const engine = this.engine; this.engine = null; this.key = null; this.packLast=null; this.agentsOpened = false; this.studio.clear(); this.leakCache = null; this.accessCache = null; this.viewAs = null;
    if (engine) await closeMemory(engine).catch(() => undefined);
    this.releaseLease?.(); this.releaseLease = null; this.dirty = false; this.snapshotSize = 0; this.idleChoice = DEFAULT_IDLE_MINUTES;
  }
  async currencySet(currency: string) {
    await this.write('workspace.currency_set', {}, async e => { const sql = await currencyChangeSql(e, currency); if (sql) await e.conn.query(sql); });
    this.studio.clear();
    return this.status();
  }
  async status(): Promise<VaultStatus> {
    const base: VaultStatus = { phase: "none", recoveryEnabled: !!this.key?.slots, licence:this.licence.view(), state: this.engine ? "unlocked" : "locked", exists: await this.storage.exists(), dirty: this.dirty,
      writable: !!this.engine && readyToWrite(this.engine), preparing: this.engine?.warm === "copying", recovered: this.recovered, lines: "0", products: "0", customers: "0", auditEntries: "0", idleMinutes: this.idleChoice, currency: "USD", schemaVersion: "0", generation: this.generation, tier: this.tier, lastSaved: this.lastSaved, ...(this.demo ? { demo: true as const } : {}) };
    base.phase = vaultPhase(base); // 9.2: one value beside the flags, from the same facts
    if (!this.engine) return base;
    base.idleMinutes = await this.loadIdle();
    const data = (await this.engine.conn.query(`SELECT (SELECT count(*) FROM sales_lines)::VARCHAR AS lines,(SELECT count(*) FROM products)::VARCHAR AS products,(SELECT count(*) FROM customers)::VARCHAR AS customers,audit_count::VARCHAR AS entries,schema_version::VARCHAR AS version FROM vault_meta WHERE id=1`)).toArray()[0];
    // A role without cost access never has cost or margin selected: the query itself leaves them out.
    const access = await this.access(), cost = access.caps.includes("cost");
    const files = (await this.engine.conn.query(SAMPLE_COUNTS_SQL)).toArray()[0], sample = sampleState(Number(files.sample), Number(files.real));
    // A vault from before supplier claims (schema 16) has no such table until it is upgraded; it then has no claims.
    const claims = await this.engine.conn.query("SELECT count(*)::VARCHAR AS n FROM supplier_claims").then(r => Number(r.toArray()[0].n), () => 0);
    const ownData = sample !== "only" && (Number(files.real) > 0 || claims > 0 || String(data.lines) !== "0");
    const totals = (await this.engine.conn.query(`SELECT coalesce(sum(list_cents),0)::VARCHAR AS list,coalesce(sum(discount_cents),0)::VARCHAR AS discounts,coalesce(sum(freight_cents),0)::VARCHAR AS freight,coalesce(sum(rebate_cents),0)::VARCHAR AS rebates,coalesce(sum(list_cents-discount_cents-freight_cents-rebate_cents),0)::VARCHAR AS pocket${cost ? `,coalesce(sum(cost_cents),0)::VARCHAR AS cost,coalesce(sum(list_cents-discount_cents-freight_cents-rebate_cents-cost_cents),0)::VARCHAR AS margin` : ""} FROM ${await salesInput(this.engine)}`)).toArray()[0];
    return { ...base, size: vaultSize(this.snapshotSize), currency: await workspaceCurrency(this.requireEngine()), lines: String(data.lines), products: String(data.products), customers: String(data.customers), auditEntries: String(data.entries), schemaVersion: String(data.version), sample, ownData, totals: { cost: null, margin: null, ...totals } as VaultStatus["totals"], access };
  }
}
