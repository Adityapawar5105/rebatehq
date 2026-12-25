import { costRole } from "../sharing/catalog";
// Local roles and what each may do. The worker (lib/vault/service.ts) checks these
// before it runs a query, so a role that may not see cost never receives a cost value;
// the UI only mirrors the result. Money here is never computed; this module is policy.
import type { Action } from "../vault/protocol";
import { ROLE_IDS } from "../vault/schema";
import { msg } from "../i18n/core";
export type RoleId = typeof ROLE_IDS[number];
export const ROLES: Array<{ id: RoleId; label: string; summary: string }> = [
  // Labels are message references (English text plus key); the UI shows them with say().
  { id: "owner", label: msg("role.owner"), summary: msg("role.owner.summary") },
  { id: "pricing_owner", label: msg("role.pricing_owner"), summary: msg("role.pricing_owner.summary") },
  { id: "pricing_manager", label: msg("role.pricing_manager"), summary: msg("role.pricing_manager.summary") },
  { id: "sales_manager", label: msg("role.sales_manager"), summary: msg("role.sales_manager.summary") },
  { id: "sales_rep", label: msg("role.sales_rep"), summary: msg("role.sales_rep.summary") },
  { id: "accountant", label: msg("role.accountant"), summary: msg("role.accountant.summary") },
  { id: "admin", label: msg("role.admin"), summary: msg("role.admin.summary") },
];
export const ROLE_LABEL = Object.fromEntries(ROLES.map(r => [r.id, r.label])) as Record<RoleId, string>;
export const isRole = (value: unknown): value is RoleId => typeof value === "string" && (ROLE_IDS as readonly string[]).includes(value);
/**
 * view: counts and price totals (never cost). guards: price floors and targets.
 * cost: cost, margin, leaks and the ROI total. data: imports, Fix Later, item cleanup, cost basis choice.
 * pricing: guardrails, rules, simulations. approve: approve a price change. export: ERP files.
 * reconcile: reconciliation. audit: verify the audit chain. roles: team roles. backup: backups.
 * quote (7B): Quote Desk and Price Check. A quote shows price, start/target/floor and the zone; its cost and
 * margin need "cost" as well, so a Sales Rep quotes without ever receiving cost (decision 16).
 * quoteApprove (7B): decide a below-floor quote exception (Sales Manager, Pricing Owner, Owner / CFO). It is
 * separate from "approve", which approves price changes and belongs to the named Pricing Owner only.
 * share (team sharing, blueprint item 38): publish data packs to colleagues (Owner, Pricing Owner and the named Pricing
 * Owner). Receiving needs only "view"; a pack with cost is still refused for a role without "cost" (decision D18).
 */
export type Cap = "view" | "guards" | "cost" | "data" | "pricing" | "approve" | "export" | "reconcile" | "audit" | "roles" | "backup" | "collaborate" | "quote" | "quoteApprove" | "rebates" | "rebateManage" | "share";
export const CAPS_ALL: Cap[] = ["view", "guards", "cost", "data", "pricing", "approve", "export", "reconcile", "audit", "roles", "backup", "collaborate", "quote", "quoteApprove", "rebates", "rebateManage", "share"];
const PRICING_OWNER: Cap[] = CAPS_ALL;
const BASE: Cap[] = ["view", "guards", "collaborate","rebates"];
const BY_ROLE: Record<RoleId, Cap[]> = {
  owner: CAPS_ALL.filter(c => c !== "approve"), // approval belongs to the named Pricing Owner
  pricing_owner: PRICING_OWNER,
  pricing_manager: [...BASE, "cost", "data", "pricing", "export", "reconcile", "audit", "quote","rebateManage"],
  sales_manager: [...BASE, "cost", "quote", "quoteApprove"],
  sales_rep: [...BASE, "quote"],
  accountant: [...BASE, "cost", "reconcile", "audit","rebateManage"],
  admin: ["view", "guards", "roles", "backup", "audit"],
};
/**
 * Capabilities of one person: their role, plus everything a Pricing Owner may do when they are the named owner.
 * A Sales Rep never gets "cost" (blueprint decision 16). The 5A owner switch that allowed it was removed in 7B;
 * a vault that still stores it "on" is ignored. Someone trusted with margins gets the Sales Manager role instead.
 */
export function capsFor(role: RoleId, namedOwner: boolean): Cap[] {
  const set = new Set<Cap>(BY_ROLE[role]);
  // Stress test S9 (17 Dec 2026): a Sales Rep named Pricing Owner (in a vault from before the check, or through a
  // mirrored role table) gains nothing: decision 16 holds whatever the pricing settings say.
  if (namedOwner && costRole(role)) for (const c of PRICING_OWNER) set.add(c);
  return CAPS_ALL.filter(c => set.has(c));
}
/** The owner previews another role without elevating: only capabilities both hold remain. */
export const intersect = (a: Cap[], b: Cap[]) => a.filter(c => b.includes(c));
/**
 * What each worker command needs. `null` commands touch no business data (vault open/close,
 * progress, storage). Every command must be listed: TypeScript and tests/roles.test.ts
 * fail when a new command is added without a decision.
 */
/** Roadmap 9.3 (audit B-6): whether a command only reads, writes, or may run with no licence at all. A command that writes
 *  needs a writable licence; a read keeps working while the licence is read-only. Kept beside the capability so the two
 *  cannot drift apart (they were two hand-kept lists before). */
export type Mode = "read" | "write" | "always";
const r = (cap: Cap | null) => ({ cap, mode: "read" as Mode }), w = (cap: Cap | null) => ({ cap, mode: "write" as Mode }), always = (cap: Cap | null) => ({ cap, mode: "always" as Mode });
export const ACTIONS: Record<Action, { cap: Cap | null; mode: Mode }> = {
  reportState:r("cost"),reportCheck:w("cost"),reportExport:w("cost"),roiV2:r("cost"),roiRows:r("cost"),roiRecord:w("reconcile"),roiVoid:w("reconcile"),scorecard:r("quote"),scorecardOptIn:w("quote"),
  vendorSheets:r("cost"),vendorReview:r("cost"),vendorReviewQuotes:r("cost"),vendorPpv:r("cost"),vendorPpvLines:r("cost"),
  // 7E-2: the historical simulator is a pricing simulation (every role with "pricing" also has "cost"); Scale only.
  simOptions:r("pricing"),simRun:r("pricing"),simRows:r("pricing"),simSaved:r("pricing"),simSave:w("pricing"),simSavedDelete:w("pricing"),
  // 8A: deal guidance and cross-sell are Quote Desk reads; rep-safe and scanned for decision 16 (tests/quotes.test.ts).
  quoteGuidance:r("quote"),quoteCrossSell:r("quote"),
  // v2.6 gap 2: local yes/no for the relay set-up card (reviewed for decision 16 in tests/quotes.test.ts).
  relayLocal:r("collaborate"),shareHealth:r("collaborate"),
  // Team sharing S1: the hand-off file. Export is a publisher's; anyone with a vault may open and import one (cost packs
  // are refused in the worker for a role without "cost").
  // PR 3.5: the history of shared data, without cost for a role without it. Putting a value back, or answering for missing rows, also needs the
  // right to make that edit, checked in the worker for the pack in question.
  shareHistory:r("view"),shareRestore:w("data"),shareMissing:w("data"),
  shareState:r("view"),senderState:r("view"),shareCounts:r("share"),shareExport:w("share"),shareImportPreview:r("view"),shareImport:w("view"),
  // S3a: the sharing grid (roles and pack ticks only, never business data). Editing it needs the Team and roles capability;
  // the worker also requires the caller to be an Owner under the signed grid.
  shareGrid:r("roles"),whoSeesPdf:w("roles"),shareGridSave:w("roles"),shareGridDiscard:w("roles"),
  // S3: publishing data packs to the team through the relay (publishers only; the worker checks the signed grid too).
  sharePublish:w("share"),
  // PR 1.4: the page is being hidden, so an edit that is waiting to be sent goes now. It carries and returns nothing.
  shareFlush:r(null),
  // PR 1.5: the server lets only an Owner see who waits, and only an Owner answer.
  deviceWait:w("view"),deviceList:r("roles"),deviceApprove:w("roles"),deviceDecline:w("roles"),
  // 8B-1: Margin Drain inbox and cost index triggers read cost; saving settings and triggers is a pricing decision.
  agentState:r("cost"),agentRows:r("cost"),agentRun:w("cost"),agentMark:w("cost"),agentSettingsSave:w("pricing"),indexState:r("cost"),indexSkus:r("cost"),indexTriggerSave:w("pricing"),indexTriggerDelete:w("pricing"),deadState:r("cost"),benchState:r("cost"),benchPreview:r("cost"),benchMapSave:w("cost"),benchShared:w("cost"),benchFiguresSave:w("cost"),benchWithdrawn:w("cost"),deadRows:r("cost"),deadSettingsSave:w("pricing"),deadDraft:w("pricing"),
  // 7F-2: folder re-import is an import (Import Studio, every tier).
  folderGet:r("data"),folderSet:r("data"),studioFolder:w("data"),folderPickup:r("data"),folderPickupSet:r("data"),
  supplierClaims:r("cost"),supplierPurchases:r("cost"),supplierProgress:r("cost"),supplierClaimPreview:r("cost"),supplierClaimSave:w("rebateManage"),supplierClaimStatus:w("rebateManage"),supplierClaimExport:w("rebateManage"),supplierClaimBalance:r("cost"),supplierPaymentRecord:w("rebateManage"),supplierPaymentVoid:w("rebateManage"),supplierPaymentCheck:r("rebateManage"),supplierClaimAdjust:w("rebateManage"),supplierClaimReopen:w("rebateManage"),supplierSettlementExceptions:r("cost"),supplierStatementReview:r("rebateManage"),supplierStatementConfirm:w("rebateManage"),rebateFinanceExport:w("cost"),rebateControllerExport:w("cost"),rebateFinancePackage:w("cost"),
  customerList:r("data"),productList:r("data"),noteSet:w("data"),sourceRemovePreview:r("data"),
  gridTotals:r("view"),
  rebateProgress:r("rebates"),rebateState:r("cost"),rebateRows:r("cost"),rebateSave:w("rebateManage"),rebateDelete:w("rebateManage"),rebateRecalculate:w("rebateManage"),
  currencySet:w("roles"),
  // PR 1.1: the idle lock time. "roles" opens Team and roles; the worker also requires the Owner role itself.
  idleSet:w("roles"),
  competitorList:r("cost"),
  homeMonitor:r("cost"),
  competitorAdd:w("pricing"),
  priceGrid:r("pricing"),
  priceGridPaste:r("pricing"),
  priceGridDraft:w("pricing"),
  ruleWhatIf:r("pricing"),
  priceLandedState:r("pricing"),
  priceLandedCheck:w("pricing"),
  serviceOrders:r("cost"),
  serviceFlag:w("pricing"),
  marginBridge:r("cost"),priceOpsState:r("pricing"),priceExceptions:r("cost"),priceExpiry:r("cost"),pricePlan:w("pricing"),priceRollback:w("pricing"),priceLetter:w("pricing"),quoteOutcome:w("quote"),winLoss:r("quote"),auditPack:w("audit"),templateVendors:r("cost"),negotiationSheet:w("cost"),rebateAgreement:w("rebateManage"),
  relayView:w("collaborate"),relayRegister:w("collaborate"),relayJoin:w("collaborate"),relayRotate:w("collaborate"),relaySync:w("collaborate"),relayShare:w("collaborate"),relayRequest:w("collaborate"),relayDecide:w("collaborate"),relayRetry:w("collaborate"),relayAuto:w("collaborate"),relayDiscard:w("collaborate"),
  capacityUpgrade:w("roles"), licenceSet:r(null), init:r(null), demoStart:r(null), create:w(null), unlock:r(null), vaultReset:always(null), leaveCheck:r(null), leaveRemove:always(null), passphraseChange:w(null), lock:r(null), touch:r(null), cancel:r(null), save:r(null), storage:r(null),
  status:r(null), search:r("view"), home:r("view"), checklist:r("view"), checklistMark:w("roles"), roleList:r("view"),
  // Previewing a role can only remove capabilities (see accessFor), so anyone may use it, which also lets an Owner leave a preview.
  roleSet:w("roles"), roleRemove:w("roles"), memberLeft:w("roles"), rolePreview:r("view"),
  pricingState:r("guards"), pricingOwner:w("roles"), guardSet:w("pricing"), ruleSave:w("pricing"), ruleSimulate:w("pricing"), rulePreview:r("pricing"), ruleApprove:w("approve"), priceExport:w("export"), exportLayouts:r("export"), exportLayoutSave:w("export"), exportLayoutDelete:w("export"),
  backupStatus:r("backup"), backupConfigure:r("backup"), backupNow:r("backup"), backupExport:r("backup"), backupSaved:r("backup"), backupRestore:w(null), cloudLook:r(null), cloudNewer:r(null), cloudFile:r(null), cloudTake:w(null), cloudKeep:w(null), cloudState:r(null), cloudSet:r(null), cloudSend:r(null), cloudDelete:r(null), cloudAllow:w("roles"), cloudFetch:r(null), cloudOpen:w(null), backupReplace:w("backup"),
  verify:r("audit"),
  studioAdd:w("data"), studioUpdate:w("data"), studioDrop:w("data"), studioClear:w("data"), studioState:r("data"), studioPlan:w("data"), studioCommit:w("data"), studioDownload:r("data"), studioZip:r("data"),
  recipeSave:w("data"), recipeApply:w("data"), recipeExport:r("data"), recipeImport:w("data"), sources:r("data"), sourceRemove:w("data"),
  fixGroups:r("data"), fixRows:r("data"), fixSet:w("data"), fixDismiss:w("data"), fixRecheck:w("data"), health:r("data"),
  playgroundLoad:w("data"), playgroundRemove:w("data"), demoClear:w("data"), demoRestore:w("data"), demoAudit:r("cost"), creditsLoad:w("data"),
  cleanupScan:r("data"), cleanupApply:w("data"), cleanupUndo:w("data"), cleanupMergeAll:w("data"), cleanupUndoMany:w("data"), cleanupHistory:r("data"), costBasis:r("cost"), costBasisSet:w("data"),
  marginWaterfall:r("cost"), marginDrill:r("cost"), marginWhale:r("cost"), marginMath:r("cost"), leaks:r("cost"), resultsState:r("cost"), resultsFindings:r("cost"), resultsUse:w("cost"), teamClaims:r("cost"), teamClaim:r("cost"), teamPrograms:r("cost"), teamClaimsUse:w("cost"), docList:r("view"), docOpen:r("view"), docAudience:r("share"), docShare:w("share"), docTakeBack:w("share"), monthList:r("cost"), monthOpen:r("cost"), monthClose:w("share"), monthSeen:w("share"), leakRows:r("cost"), leakReport:w("cost"), roi:r("cost"),
  reconcile:r("reconcile"), reconAccept:w("reconcile"), reconRebuild:w("reconcile"),
  // 7B. Cost and margin inside a quote view also need "cost" (checked in the service, not here).
  priceCheck:r("quote"), quoteCreate:w("quote"), quoteLines:w("quote"), quoteSubmit:w("quote"), quoteWithdraw:w("quote"), quoteCopy:w("quote"), quoteRevise:w("quote"), quoteValidity:w("quote"), quotePdf:r("quote"), brandingGet:r("quote"), brandingSet:w("roles"), priceList:w("quote"), priceMailing:w("pricing"), quoteGet:r("quote"), quoteList:r("quote"), quoteShare:w("quote"), quoteRelaySync:w("quote"), quoteRelayInbox:w("quote"), quoteRelayDecide:w("quoteApprove"), quoteDecide:w("quoteApprove"),
};
/** The capability each command needs, read from ACTIONS. */
export const ACTION_CAP = Object.fromEntries(Object.entries(ACTIONS).map(([action, v]) => [action, v.cap])) as Record<Action, Cap | null>;
/** Commands that keep working while the licence is read-only, read from ACTIONS. */
/** Commands that need a capability but may run while the vault is locked: they read local settings only (review flaw 15). */
export const LOCKED_ACTIONS: ReadonlySet<Action> = new Set<Action>(["backupStatus"]);
export const READ_ONLY_ACTIONS: ReadonlySet<Action> = new Set((Object.keys(ACTIONS) as Action[]).filter(action => ACTIONS[action].mode === "read"));
/** Sections of the app a role can open (the worker still checks every command). Since simple sharing (15 Dec 2026) the
 *  collaborate capability opens Settings for its Sharing page, and the page shows Settings only while sharing is on. */
export function sectionsFor(caps: Cap[]): string[] {
  const has = (c: Cap) => caps.includes(c);
  return ["Home", ...(has("data") ? ["Data Hub"] : []), ...(has("cost") ? ["Margin"] : []), ...(has("guards") ? ["Pricing"] : []), ...(has("quote") ? ["Quotes"] : []), ...(has("rebates") ? ["Rebates & Contracts"] : []), ...(has("cost") ? ["Vendors"] : []), ...(has("cost") || has("reconcile") || has("audit") || has("quote") ? ["Reports"] : []), ...(has("roles") || has("backup") || has("audit") || has("collaborate") ? ["Settings"] : [])];
}
