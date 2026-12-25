"use client";
import {ReportsView} from './ReportsView';
import { useCallback, useEffect, useRef, useState } from "react";
import type { HomeData } from "@/lib/vault/protocol";
import { CurrencySettings } from './CurrencySettings';
import { IdleLock } from './IdleLock';
import { VaultClient } from "@/lib/vault/client";
import { ACTIVITY, acquireVaultClient, releaseVaultClient } from "@/lib/vault/shared-client";
import { SignOut } from "@/components/SignOut";
import { LiveUpdate } from "./LiveUpdate";
import { ChangeHistory, MissingRows, ReplacedNotice } from "./ChangeHistory";
import { AppLink } from "@/components/ui/AppLink";
import type { Scope, StorageStatus, Tier, VaultStatus } from "@/lib/vault/protocol";
import { fmt, msg, say, t, useLocale, setWorkspaceCurrency, type MessageKey } from "@/lib/i18n";
import { AccentPicker, Preferences } from "@/components/Preferences";
import { AccountMenu, type AccountMenuLink } from "./AccountMenu";
import { OnboardingSteps, RecoveryCheck } from "./Onboarding";
import { Icon, type IconName } from "@/components/ui/Icon";
import { Button, ButtonLink, Card, Field, PassphraseInput, Grid, Notice, PageHeader, StatTile } from "@/components/ui/ui";
import { SideNav, type SideNavItem } from "./SideNav";
import { useDrawer } from "./drawer";
import { MOVED, SECTION_HASH, SUBPAGE_EVENT, pageOfHash, planOfPage, primarySection, sectionOfHash, sectionPages, teamRoute, withoutTeam, type TeamPart } from "./subtabs";
import { DemoBar, DemoLoading, DemoTour, PlanBadge } from "./Playground";
import type { AccountLink } from "@/lib/account-nav";
import { GridTotalsProvider } from "@/components/ui/DataGrid";
import type { GridType } from "@/lib/grid/core";
import ui from "@/components/ui/ui.module.css";
import { PricingView } from "./PricingView";
import { RebatesView } from "./RebatesView";
import { QuotesView } from "./QuotesView";
import { supportFile } from "@/lib/ops-status";
import { download as downloadSupport } from "./PricingView";
import { BackupView } from "./BackupView";
import { ImportStudio } from "./ImportStudio";
import { OwnFile } from "./OwnFile";
import { MarginView, LeakReportButton } from "./MarginView";
import { DocumentsView } from "./Documents";
import { CreateNew, HomeView } from "./HomeView";
import hs from "./home.module.css";
import { CleanupView } from "./CleanupView";
import { CostBasisView } from "./CostBasisView";
import { RecordsView } from "./RecordsView";
import { Simulator, VendorsView } from "./VendorsView";
import { TeamSharing } from "./TeamSharing";
import type { TeamDirectory } from "@/lib/team";
import { loadTeam } from "@/lib/team-client";
import { SharedBanner } from "./SharedBanner";
import { PriceLabel } from "./PriceLabel";
import { SharedLockProvider } from "./sharedLock";
import { lockedPacks } from "@/lib/sharing/governed";
/** Team sharing S3: the sections that hold shared packs, for the read-only banner on a receiving seat. */
const SHARED_SECTIONS: Record<string, readonly string[] | undefined> = { Pricing: ["book", "contracts", "guards", "cost_floors"], "Data Hub": ["items", "customers", "cost"], "Rebates & Contracts": ["contracts"] };
import { RelayOnboarding, RelayPanel } from './RelayPanel';
import { QuoteBranding } from './QuoteBranding';
import { AgentsInbox } from './AgentsInbox';
import { AuditPackButton } from './Templates';
import { OfflineCard, clearOfflineCopy, useOfflineWorker } from './OfflineMode';
import { forgetInviteRoles } from '@/lib/invite-roles';
import { BenchmarksView } from './BenchmarksView';
import { CommandPalette, OPEN_PALETTE_EVENT } from "./CommandPalette";
import { GlossaryCard } from "./Glossary";
import { recoveryIntent } from "@/lib/recovery-intent";
import { PassphraseCard, StartAgain, Recover, RecoveryCode, RecoveryNeeded } from "./Recovery";
import { confirmsCode, newRecoveryCode } from "@/lib/recovery-code";
import { waitingDevices } from "@/lib/licence-devices";
import { NeedsYou, Waiting } from "./TeamAccess";
import { CloudCopy } from "./CloudCopy";
import { NewerCopy } from "./NewerCopy";
import { CloudSettings, CloudStopped } from "./CloudSettings";
import { LeaveDialog } from "./LeaveDialog";
import { openAtTop, scrollToHeading } from "./scroll";
import { Badge } from "@/components/ui/ui";
import { tierName } from "./labels";
import styles from "./vault.module.css";
import sh from "./shell.module.css";
import { keepFocus, nextFocusTurn } from "./focus";
// Section ids are stable identifiers (hash links, role access lists); labels are message keys.
export const sections = ["Home", "Data Hub", "Margin", "Pricing", "Quotes", "Rebates & Contracts", "Vendors", "Reports", "Settings"] as const;
export type Section = typeof sections[number];
export const SECTION_LABEL: Record<Section, MessageKey> = { Home: "shell.section.home", "Data Hub": "shell.section.dataHub", Margin: "shell.section.margin", Pricing: "shell.section.pricing", Quotes: "shell.section.quotes", "Rebates & Contracts": "rebate.section", Vendors: "vendor.section", Reports: "shell.section.reports", Settings: "shell.section.settings" };
const SECTION_DESC: Record<Section, MessageKey> = { Home: "shell.desc.home", "Data Hub": "shell.desc.dataHub", Margin: "shell.desc.margin", Pricing: "shell.desc.pricing", Quotes: "shell.desc.quotes", "Rebates & Contracts": "rebate.description", Vendors: "vendor.description", Reports: "shell.desc.reports", Settings: "shell.desc.settings" };
/** Pages whose own description says more than the section's (UI audit S01, S06 and S08, 4 Dec 2026). */
const PAGE_DESC: Record<string, MessageKey> = {
  "settings-general": "pagedesc.settingsGeneral", "settings-currency": "pagedesc.settingsGeneral", "settings-branding": "pagedesc.settingsGeneral", "settings-glossary": "glossary.intro",
  "settings-passphrase": "pagedesc.settingsSecurity", "settings-backup": "pagedesc.settingsSecurity", "settings-storage": "pagedesc.settingsSecurity", "settings-offline": "pagedesc.settingsSecurity",
  "settings-team": "pagedesc.settingsTeam",
  "reports-review": "pagedesc.reportsReview", "reports-leak": "pagedesc.reportsLeak", "reports-roi": "pagedesc.reportsRoi", "reports-scorecard": "pagedesc.reportsScorecard",
  "settings-sharing": "pagedesc.settingsSharing", "settings-cloud": "pagedesc.settingsSecurity",
  "margin-health": "monitor.homeHealthHelp", "margin-bridge": "ops.bridgeIntro", "vendors-dead": "dead.intro",
  "reports-audit": "pagedesc.reportsAudit", "reports-documents": "pagedesc.reportsDocuments", "reports-benchmarks": "pagedesc.reportsBench", "pricing-simulator": "pagedesc.pricingSimulator",
};
const SECTION_ICON: Record<Section, IconName> = { Home: "home", "Data Hub": "database", Margin: "chart", Pricing: "tag", Quotes: "quote", "Rebates & Contracts": "coins", Vendors: "inbox", Reports: "report", Settings: "settings" };
export const sectionHash = (s: Section) => s === "Rebates & Contracts" ? "rebates" : s.toLowerCase().replace(" ", "-");
const NAV_KEY = "rebatehq.nav";
/** Switches that only the lab page reads, for the local browser gates (the relay and the invite flow have no sign-in there). */
const labFlag = (name: "relayAuto" | "invited" | "cloudCopies" | "signOut" | "team") => { try { return localStorage.getItem("rebatehq.lab." + name) === "1"; } catch { return false; } };
export function VaultApp({ verifiedUntil = 0, scope, email, workspace, lab = false, demo = false, relayEnabled = false, cloudCopies = false, account = [], team = null, workspaceRole = null }: { verifiedUntil?: number; scope: Scope; email: string; workspace: string; lab?: boolean; /** The open Playground (blueprint item 44): sample data in memory, no sign-in, nothing saved. */ demo?: boolean; relayEnabled?: boolean; /** PR 4.4: this server keeps cloud copies of people's own vaults (VAULT_SYNC_ENABLED). */ cloudCopies?: boolean; account?: AccountLink[]; /** Members and invitations for Team and roles (null in the lab). */ team?: TeamDirectory | null; /** The server membership role, to recognise an invited colleague (review R2). */ workspaceRole?: string | null }) {
  useLocale(); // re-render every screen when the language changes
  const client = useRef<VaultClient | null>(null);
  // Every grid totals its selected rows through the worker (DuckDB), never in the page.
  const gridTotals = useCallback((types: GridType[], values: (string | null)[][]) => { if (!client.current) return Promise.reject(new Error("locked")); return client.current.call("gridTotals", { types, values }); }, []);
  // PR 5.1a: the workspace's people and invitations. The page brings the first list; it is asked for again where people are managed, and it is
  // kept here, not in the People page, so that someone who was removed does not come back when that page is opened again.
  const [directory, setDirectory] = useState<TeamDirectory | null>(team), [teamChecked, setTeamChecked] = useState<"yes" | "no" | "failed">("no"), teamRead = useRef(0);
  const readTeam = useCallback(async () => {
    const known = team ?? (lab && labFlag("team") ? { canInvite: true } : null); if (!known) return;
    const mine = ++teamRead.current;
    try { const now = await loadTeam(known.canInvite); if (mine === teamRead.current) { setDirectory(was => ({ ...now, devices: now.devices ?? was?.devices })); setTeamChecked("yes"); } }
    catch { if (mine === teamRead.current) setTeamChecked("failed"); }
  }, [team, lab]);
  const [guided,setGuided] = useState(false);
  useEffect(() => { if (!demo) setGuided(recoveryIntent("read")); }, [demo]);
  const endRecovery = useCallback(() => { recoveryIntent("end"); setGuided(false); }, []);
  const [status, setStatus] = useState<VaultStatus | null>(null), [section, setSection] = useState<Section>("Home");
  // The address bar's hash picks the sub-page shown under a section (23 Nov 2026); views read the same hash.
  const [hash, setHash] = useState("");
  useOfflineWorker(!demo); // 8C-2: offline copy of the app shell (production builds only; never in the Playground)
  // Status and error text are kept as message references, so a language switch re-renders them.
  useEffect(() => { setWorkspaceCurrency(status?.state === "unlocked" ? status.currency : "USD"); }, [status?.state, status?.currency]);
  const cloudOn = !demo && (cloudCopies || (lab && labFlag("cloudCopies"))), [cloudFound, setCloudFound] = useState(false), [emptyVault, setEmptyVault] = useState(false);
  const relayOn = relayEnabled || (lab && labFlag("relayAuto")), invited = lab ? labFlag("invited") : relayEnabled && !!workspaceRole && workspaceRole !== "owner";
  useEffect(() => { if (invited && status && !status.exists) setOwnerName(name => name || email.split("@")[0]); }, [invited, status?.exists, email]);
  // Review R1: a new vault starts at the licensed capacity, so a Scale customer who leaves the field alone gets Scale.
  const licensedTier = status?.licence?.tier;
  useEffect(() => { if (status && !status.exists && licensedTier) setTier(licensedTier); }, [status?.exists, licensedTier]);
  const [error, setError] = useState(""), [message, setMessage] = useState(msg("shell.opening")), [busy, setBusy] = useState(false);
  const [passphrase, setPassphrase] = useState(""), [repeat, setRepeat] = useState(""), [tier, setTier] = useState<Tier>("starter"), [ownerName, setOwnerName] = useState("");
  const [storage, setStorage] = useState<StorageStatus | null>(null), [progress, setProgress] = useState<{ stage: string; done: string; total: string; kind?: import("@/lib/studio/studio").ProgressKind } | null>(null);
  const [supported, setSupported] = useState(true);
  // Home header: the caller's own name, role label and Pricing Owner, from the role-checked `home` read.
  const [homeInfo, setHomeInfo] = useState<{ name: string | null; role: string; owner: string | null } | null>(null);
  const onHome = useCallback((h: HomeData) => setHomeInfo({ name: h.displayName, role: h.access.roleLabel, owner: h.pricingOwner }), []);
  // Layout preferences only (never business data): a collapsed sidebar is remembered in this browser.
  const [collapsed, setCollapsed] = useState(false);
  const nav = useDrawer(), drawer = nav.open; // UI audit I01: a modal drawer on phones
  // Audit B-8 and X-4: the idle-lock warning, and a worker that stopped.
  const [locking, setLocking] = useState(false), [dead, setDead] = useState(false);
  // Audit B-5: tell the workspace Owner when a device is waiting for approval (an in-app badge; decision D10).
  const [waiting, setWaiting] = useState(0);
  useEffect(() => { try { setCollapsed(localStorage.getItem(NAV_KEY) === "collapsed"); } catch {} }, []);
  const toggleNav = () => setCollapsed(c => { try { localStorage.setItem(NAV_KEY, c ? "open" : "collapsed"); } catch {} return !c; });
  useEffect(() => {
    let active = true;
    // 11 Dec 2026: the worker outlives this view (lib/vault/shared-client.ts), so opening an account page and coming back keeps the vault unlocked.
    const c = acquireVaultClient(scope, event => {
      if (!active) return;
      if(event.event === "licence"){setStatus(event.status);}
      else if (event.event === "locking") setLocking(true);
      else if (event.event === "progressEnd") setProgress(null);
      else if (event.event === "progress") { setProgress(event); window.dispatchEvent(new CustomEvent("vault-progress", { detail: { stage: event.stage } })); }
      else if (event.event === "writable" || event.event === "agents" || event.event === "relay") { void c.call("status", {}).then(s => { if (active) setStatus(s); }).catch(() => undefined); }
      else if (event.event === "pickup") {
        // Roadmap 15.1: the scheduled folder pickup imported files or left them for review; Import Studio reloads its batch.
        const r = event.result, name = event.name ?? "";
        setMessage(r.error ? msg("pickup.noticeError", { name }) : r.imported ? msg("pickup.noticeImported", { count: r.added, name }) : msg("pickup.noticeReview", { count: r.added, name }));
        window.dispatchEvent(new CustomEvent("vault-pickup"));
        void c.call("status", {}).then(s => { if (active) setStatus(s); }).catch(() => undefined);
      }
      // PR 1.4: the screen locks at once; the worker may still be sending the last edit to the team for a few seconds.
      else { setStatus(s => s && { ...s, state: "locked" as const, phase: "locked" as const }); setLocking(false); setPassphrase(""); setMessage(event.reason); void c.call("status", {}).then(s => { if (active) setStatus(s); }); }
    }, () => { if (active) setDead(true); }, { demo });
    // A worker that never answers is treated as dead, instead of an endless "starting" card (audit X-4). The Playground's
    // start also loads the sample distributor, so it is given longer.
    const startTimer = setTimeout(() => { if (active) setDead(d => d || !gotStatus); }, demo ? 300_000 : 45_000);
    let gotStatus = false;
    client.current = c;
    c.ready.then(() => c.call("status", {})).then(s => { gotStatus = true; clearTimeout(startTimer); if (active) { setStatus(s); if (s.state === "locked") setMessage(msg(s.exists ? "shell.unlockPrompt" : "shell.createPrompt")); else if (demo) setMessage(""); } }).catch(e => { if (active) setError(e instanceof Error ? e.message : msg("common.operationFailed")); });
    void c.call("storage", {}).then(s => { if (active) setStorage(s); }).catch(() => undefined);
    setSupported(/Chrome|Edg\/|Firefox\//.test(navigator.userAgent));
    // The worker hears about activity from lib/vault/shared-client.ts, on every page; here it only clears the warning.
    const touch = () => setLocking(false);
    for (const [name, options] of ACTIVITY) window.addEventListener(name, touch, options);
    const hash = () => { const moved = MOVED[location.hash.slice(1)]; if (moved) { history.replaceState(null, "", "#" + moved); } const raw = location.hash.slice(1); setHash(raw); const match = sectionOfHash(raw); if (match) setSection(match); setError(""); };
    // A view that changes its own sub-page (an opened quote) rewrites the hash without a hashchange event.
    const subpage = () => setHash(location.hash.slice(1));
    hash(); window.addEventListener("hashchange", hash); window.addEventListener(SUBPAGE_EVENT, subpage);
    return () => { active = false; clearTimeout(startTimer); for (const [name, options] of ACTIVITY) window.removeEventListener(name, touch, options); window.removeEventListener("hashchange", hash); window.removeEventListener(SUBPAGE_EVENT, subpage); releaseVaultClient(c); client.current = null; };
  }, [scope.userId, scope.tenantId]);
  async function operation(work: () => Promise<void>) {
    const before = document.activeElement, turn = nextFocusTurn();
    setBusy(true); setError(""); setProgress(null);
    try { await work(); } catch (e) { setError(e instanceof Error && e.message ? e.message : msg("common.operationFailed")); try { setStatus(await client.current!.call("status", {})); } catch {} }
    finally { setBusy(false); setProgress(null); keepFocus(before, 60, turn); }
  }
  // 9.2: the page reads the worker's one phase value instead of combining flags.
  const restoring = progress?.kind === "restore";
  useEffect(() => {
    if (!restoring) return;
    const warn = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = true; };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [restoring]);
  const unlocked = !!status && status.phase !== "none" && status.phase !== "locked", access = status?.access, caps = access?.caps ?? [];
  // Playground Phase 2: the owner checked their own file in this tab, so the sample's tour and examples no longer apply.
  const ownFile = demo && status?.sample === "none";
  // Settings › Sharing (this device's set-up, status and keys) is there when sharing is on (or the lab), for the collaborate
  // capability, on Professional or Scale. Simple sharing (15 Dec 2026) removed the Inbox section: approvals are in Quotes ›
  // Approval inbox. Someone who opens Settings only for Sharing (a Sales Rep) does not see Settings while sharing is off.
  useEffect(() => { if (guided && status?.state === "unlocked") endRecovery(); }, [guided,status?.state,endRecovery]);
  const sharing = (relayEnabled || lab) && caps.includes("collaborate") && status?.licence?.tier !== "starter" && !!status?.licence?.tier && !demo;
  const settingsAdmin = caps.includes("roles") || caps.includes("backup") || caps.includes("audit");
  // Simple sharing, part 2b (15 Dec 2026): with sharing on, the worker sets up this device's key, joins and, on an Owner's
  // device, publishes new keys by itself. Nothing reaches the relay while sharing is off; the lab turns this on only for the
  // relay gate (a lab-only flag in this browser's storage).
  const autoSharing = sharing && relayOn;
  // PR 1.5: this computer waits for an Owner. The card stays until the team's data is there, also after the approval itself.
  const awaiting = !!status?.licence?.awaiting, [joining, setJoining] = useState(false), skipped = useRef(false);
  useEffect(() => { if (unlocked && awaiting && relayOn && status?.licence?.tier !== "starter") setJoining(true); if (!unlocked) setJoining(false); }, [unlocked, awaiting, relayOn, status?.licence?.tier]);
  const [syncWarning, setSyncWarning] = useState(false);
  // PR 4.7a: the vault was deleted and made again on this computer. Its sharing key went with it, and the server rightly takes no second key for a computer it knows.
  const [keyLost, setKeyLost] = useState(false), [leaving, setLeaving] = useState(false);
  useEffect(() => {
    const c = client.current;
    let active = true;
    setSyncWarning(false); setKeyLost(false);
    if (!unlocked || !autoSharing || awaiting || !c) return;
    const check = () => void c.call("relayAuto", {}).then(view => {
      if (active) { setSyncWarning(view.sync.status === "conflict"); if (!view.joined && invited && !skipped.current && status?.sample === "empty") setJoining(true); }
    }).catch(e => { if (!active) return; if ((e as { code?: string }).code === "DEVICE") { setKeyLost(true); setJoining(false); } else setSyncWarning(true); });
    check();
    window.addEventListener("online", check);
    return () => { active = false; window.removeEventListener("online", check); };
  }, [unlocked, autoSharing, awaiting]);
  const approvesHere = autoSharing && (lab ? !invited : workspaceRole === "owner") && caps.includes("roles") && !!status?.licence?.writable;
  const visible = joining && status?.sample === "empty" ? ["Home" as Section] : (access?.sections ?? [...sections]).filter(s => s !== "Settings" || settingsAdmin || sharing || cloudOn), shown: Section = visible.includes(section) ? section : "Home";
  const primary = unlocked ? primarySection(caps) : null;
  const navItems = sections.filter(item => !unlocked || visible.includes(item)).sort((a, b) => (a === "Home" ? -2 : a === primary ? -1 : 0) - (b === "Home" ? -2 : b === primary ? -1 : 0));
  // Sub-pages per section (23 Nov 2026): the same role and tier rules as each view; Settings also lists the account pages.
  const navCtx = { caps, tier: status?.licence?.tier, demo, sharing, cloud: cloudOn };
  const pagesOf = (s: Section) => [
    ...sectionPages(s, navCtx).map(p => ({ href: "#" + p.hash, hash: p.hash, label: t(p.label), testId: p.testId, note: undefined as string | undefined, group: p.group ? t(p.group) : undefined })),
    ...(s === "Settings" ? account.map((a, i) => ({ href: a.href, hash: "", label: t(a.label), testId: undefined, note: t("shell.accountLeaves"), group: i === 0 ? t("nav.group.account") : undefined })) : []),
  ];
  // S3c: whether a write is read-only on this receiving seat (the same rule the worker enforces).
  const sharedLock = (action: import("@/lib/vault/protocol").Action) => lockedPacks(action, access?.shared ?? null).length > 0;
  // PR 5.1b and 5.5: #settings-sharing, #settings-grid and #settings-handoff are parts of the team page for whoever has it; the address then says so.
  const [teamPart, setTeamPart] = useState<{ name: TeamPart; n: number } | null>(null);
  const pages = pagesOf(shown), route = unlocked && shown === "Settings" ? teamRoute(hash, pages) : null, page = route ? "settings-team" : pageOfHash(withoutTeam(hash, pages), pages.filter(p => p.hash)) ?? "", pageInfo = pages.length > 1 ? pages.find(p => p.hash === page) : undefined;
  const sideItems: SideNavItem[] = navItems.map(item => ({ href: `#${SECTION_HASH[item]}`, label: t(SECTION_LABEL[item]), icon: SECTION_ICON[item], current: shown === item,
    children: pagesOf(item).map(p => ({ href: p.href, label: p.label, testId: p.testId, note: p.note, alert: p.href === "#settings-passphrase" && status?.recoveryEnabled === false ? t("recover.setupTitle") : undefined, group: p.group, current: shown === item && !!p.hash && p.hash === page })) }));
  // Overnight sweep: a status line such as "Audit chain verified" belongs to the page it came from, so it clears when another page opens.
  // Stress test S15 (17 Dec 2026): another page opens at the top, not at the scroll position of the page before.
  const shownPage = useRef(""); useEffect(() => { const key = `${shown}|${page}`; if (unlocked && shownPage.current && shownPage.current !== key) { setMessage(""); openAtTop(); } shownPage.current = key; }, [shown, page, unlocked]);
  useEffect(() => { if (!route) return; setTeamPart(p => ({ name: route, n: (p?.n ?? 0) + 1 })); history.replaceState(null, "", "#settings-team"); setHash("settings-team"); }, [route]);
  useEffect(() => { if (page !== "settings-team") setTeamPart(null); }, [page]);
  // UI audit S11 (30 Nov 2026): the browser tab and history name the page, not just the product.
  const pageTitle = !unlocked ? "" : pageInfo ? pageInfo.label : t(SECTION_LABEL[shown]);
  useEffect(() => { document.title = pageTitle ? `${pageTitle} · ${t("app.name")}` : t("app.name"); }, [pageTitle]);
  const navigate = (href: string) => { const s = href.startsWith("#") ? sectionOfHash(href) : null; if (s) setSection(s); if (drawer) nav.close(); };
  useEffect(() => {
    if (!unlocked || lab || demo) { setWaiting(0); return; }
    let on = true;
    void waitingDevices().then(n => { if (on) setWaiting(n); }).catch(() => undefined);
    return () => { on = false; };
  }, [unlocked, lab]);
  // PR 2.3: the code of the vault about to be made. It protects nothing until then, and it leaves the page once the vault exists.
  const [recovery, setRecovery] = useState(""), [kept, setKept] = useState(""), making = !demo && !!status && !status.exists && !unlocked;
  useEffect(() => { setRecovery(making ? newRecoveryCode() : ""); setKept(""); }, [making]);
  // A failed action's red notice belongs to the page it happened on: changing page clears it.
  useEffect(() => { setError(""); }, [shown]);
  const locked = !unlocked;
  // PR 2.2: both ways to sign out, also on the unlock screen, which has no workspace menu.
  const signOut = !demo && (!lab || labFlag("signOut")) && <SignOut everywhere ask={() => { if (!status?.exists || !client.current) return false; setLeaving(true); return true; }}/>;
  const lock = () => void operation(async () => { setStatus(s => s && { ...s, state: "locked" as const, phase: "locked" as const }); setStatus(await client.current!.call("lock", {})); setPassphrase(""); setMessage(msg("shell.locked")); });
  // Settings links only for roles that can open Settings; every role gets the theme and language pickers in the menu.
  const accountMenuLinks: AccountMenuLink[] = [
    ...(!unlocked || visible.includes("Settings") ? [{ href: "#settings-general", label: t("shell.section.settings"), icon: "settings" as const }, ...(demo || !settingsAdmin ? [] : [{ href: "#settings-team", label: t("roles.teamAndRoles"), icon: "users" as const }])] : []),
    ...(!demo ? account.map(a => ({ href: a.href, label: t(a.label), icon: (a.href.endsWith("licence") ? "key" : a.href.endsWith("audit") ? "shield" : a.href.endsWith("users") ? "users" : "settings") as IconName, note: t("shell.accountLeaves") })) : []),
  ];
  // Pre-pilot plan 4: a read-only line names its cause (data-problem, and the reason text) and offers "Check again".
  const recheck = () => void operation(async () => { const next = await client.current!.recheckLicence(); setStatus(next); if (next.licence?.writable) setMessage(msg("shell.licenceRestored")); });
  const licenceLine = awaiting && relayOn && joining && status?.sample === "empty" ? null : !demo && status?.licence && <p role="status" data-testid="licence-status" className={sh.licence} data-tone={status.licence.writable ? "ok" : "bad"} data-problem={status.licence.problem || undefined}>
    <Icon name={status.licence.writable ? "shield" : "alert"} size={15}/>
    <span>{status.licence.writable?(t("shell.licensed", { tier: tierName(status.licence.tier) })+(status.licence.offline?t("shell.offlineGrace"):'')):t("shell.readOnly", { reason: say(status.licence.reason) })}{t("common.listSeparator")}<AppLink href="/account/licence">{t("shell.licenceLink")}</AppLink></span>
    {!status.licence.writable && client.current && <Button size="sm" variant="ghost" data-testid="licence-recheck" disabled={busy} onClick={recheck}>{t("shell.licenceRecheck")}</Button>}
  </p>;
  return <GridTotalsProvider value={gridTotals}><div className={`${styles.shell} ${sh.frame}`} data-nav={collapsed ? "collapsed" : "open"} data-drawer={drawer ? "open" : "closed"} data-locked={locked ? "yes" : undefined}>
    {/* Stress test S27 (17 Dec 2026): the app routes on the address's # part, so following "#local-content" replaced the page
        address. The link moves focus to the content itself; the href stays for a browser without scripts. */}
    <a className={sh.skip} href="#local-content" {...nav.backgroundProps} data-testid="skip-link" onClick={e => { e.preventDefault(); const main = document.getElementById("local-content"); main?.focus(); main?.scrollIntoView({ block: "start" }); }}>{t("shell.skip")}</a>
    {/* Until the vault is unlocked only the unlock card shows: no navigation, search or business screens (16 Nov 2026). */}
    {!locked && <aside className={sh.sidebar} id="app-sidebar" aria-label={t("shell.sidebar")} {...nav.drawerProps}>
      {drawer && nav.phone && <button type="button" ref={nav.closeRef} className={sh.drawerClose} aria-label={t("shell.closeMenu")} onClick={nav.close}><Icon name="close"/></button>}
      {/* A full-page link to /home reloaded the app, which wipes the vault key from memory and locks it. The logo stays in the app like every sidebar link. */}
      <a href="#home" className={sh.brand} data-testid="brand-home" onClick={() => navigate("#home")}><span className={sh.mark} aria-hidden="true">{t("shell.brandMark")}</span><span className={sh.label}>{t("app.name")}</span></a>
      <SideNav label={t("shell.mainNav")} items={sideItems} collapsed={collapsed} onNavigate={navigate}/>
      <div className={sh.sideFoot}>
        <div className={sh.workspace}><strong translate="no">{workspace}</strong><span translate="no">{email}</span></div>
        {/* QA 11 Dec 2026 (trust signals): one short answer to "where does my data go?", always one click away. */}
        {!collapsed && <details className={sh.privacy} data-testid="privacy-note"><summary><Icon name="shield" size={14}/>{t("shell.privacy.title")}</summary><p>{t(demo ? "shell.privacy.demo" : cloudOn ? "shell.privacy.cloud" : "shell.privacy.body")}</p></details>}
        <button type="button" className={sh.collapse} aria-pressed={collapsed} onClick={toggleNav}><Icon name="sidebar"/><span className={sh.label}>{t(collapsed ? "shell.expandNav" : "shell.collapseNav")}</span></button>
      </div>
    </aside>}
    {!locked && drawer && <div className={sh.scrim} aria-hidden="true" onClick={nav.close}/>}
    <div className={sh.main} {...nav.backgroundProps}>
      {!locked && <header className={sh.topbar}>
        <button type="button" ref={nav.menuRef} className={sh.menuButton} aria-label={t("shell.menu")} aria-expanded={drawer} aria-controls="app-sidebar" onClick={nav.openDrawer}><Icon name="menu"/></button>
        <button type="button" className={sh.search} title={t("shell.paletteButton")} aria-keyshortcuts="Control+K Meta+K" onClick={() => window.dispatchEvent(new CustomEvent(OPEN_PALETTE_EVENT))}><Icon name="search" size={16}/><span className={sh.searchText}>{t("shell.searchLabel")}</span>{" "}<kbd className={sh.kbd}>{t("shell.paletteShortcut")}</kbd></button>
        {/* V2 (23 Nov 2026): the vault summary is a chip in the top bar; the other counts open from it. The licence line stays
            visible, so a read-only licence is never hidden behind a click. */}
        {unlocked && status && <div className={sh.status}>
          <details className={sh.vaultInfo}>
            <summary title={t("shell.summaryLabel")}><Icon name="database" size={15}/><span data-testid="line-count" data-value={status.lines} data-capacity={status.tier}>{fmt.int(status.lines)}</span><span>{t("shell.stat.lines")}</span></summary>
            <dl className={sh.summary} aria-label={t("shell.summaryLabel")}>
              <div><dt>{t("shell.stat.products")}</dt><dd>{fmt.int(status.products)}</dd></div>
              <div><dt>{t("shell.stat.customers")}</dt><dd>{fmt.int(status.customers)}</dd></div>
              <div><dt>{t("shell.stat.generation")}</dt><dd>{fmt.int(status.generation)}</dd></div>
            </dl>
          </details>
          {licenceLine}
          {waiting > 0 && <AppLink href={approvesHere ? "#home" : "/account/licence"} data-testid="devices-waiting"><Badge tone="warn" icon="key">{t("shell.devicesWaiting", { count: waiting })}</Badge></AppLink>}
        </div>}
        <div className={sh.tools}>
          {/* UI audit I08 and S06: Lock vault keeps one fixed place in the top bar; theme and language are in Settings, and the
              workspace menu holds the account pages and Sign out. */}
          {unlocked && !demo && <button type="button" className={sh.iconButton} disabled={busy} onClick={lock} aria-label={t("shell.lock")} title={t("shell.lock")}><Icon name="lock" size={17}/></button>}
          <AccountMenu label={t("shell.account.menu")} workspace={workspace} email={email} role={access ? say(access.roleLabel) : ""} links={accountMenuLinks} prefs={<><p className={sh.accountPrefsTitle}>{t("shell.account.prefs")}</p><Preferences pseudo={lab} demo={demo}/></>} footer={signOut || undefined}/>
        </div>
      </header>}
      {lab && <p className={sh.labNotice} role="note"><Icon name="flask" size={15}/><span>{t("shell.labNotice")}</span></p>}
      {unlocked && <CommandPalette demo={demo} sharing={sharing} cloud={cloudOn} client={client.current} caps={caps} tier={status?.licence?.tier} sections={navItems} storageKey={`rebatehq.palette.recent:${scope.tenantId}:${scope.userId}`} go={item => { setSection(item); location.hash = sectionHash(item); }} commands={{
        lock: unlocked && !demo ? lock : undefined,
        save: unlocked && !demo && status?.dirty ? () => void operation(async () => { setStatus(await client.current!.call("save", {})); setMessage(msg("shell.saved")); }) : undefined,
      }}/>}
      <main id="local-content" className={sh.content} tabIndex={-1}><SharedLockProvider value={access?.shared}>
        {unlocked && shown === "Home" && <PageHeader eyebrow={<span translate="no">{workspace}</span>} title={demo ? t(ownFile ? "own.home.title" : "demo.home.title") : homeInfo?.name ? t("home.welcome", { name: homeInfo.name }) : t("home.welcomeBack")}
          description={demo ? <span data-testid="role-banner">{ownFile ? t("own.home.role") : access?.viewAs ? t("demo.home.preview", { role: say(access.roleLabel) }) : t("demo.home.role")}</span> : homeInfo && <span data-testid="role-banner">{t("home.yourRole", { roleLabel: homeInfo.role })}{t("common.listSeparator")}{homeInfo.owner ? t("home.pricingOwnerTheyApprove", { pricingOwner: homeInfo.owner }) : t("home.noPricingOwnerIs")}</span>}
          actions={joining ? undefined : <div className={hs.headerActions}><CreateNew items={[
            ...(caps.includes("quote") && visible.includes("Quotes") && status?.licence?.tier !== "starter" ? [{ href: "#quotes-new", label: t("home.create.quote"), icon: "quote" as const }] : []),
            ...(caps.includes("data") && visible.includes("Data Hub") && !demo ? [{ href: "#data-hub", label: t("home.create.import"), icon: "upload" as const }] : []),
            ...(caps.includes("pricing") && visible.includes("Pricing") ? [{ href: "#pricing-rules", label: t("home.create.rule"), icon: "tag" as const }] : []),
          ]}/></div>}/>}
        {/* V1 (23 Nov 2026): "Section › Page" over the page's own name, in place of the row of tabs. */}
        {unlocked && shown !== "Home" && <PageHeader eyebrow={pageInfo ? <span className={sh.crumb} data-testid="breadcrumb">{t(SECTION_LABEL[shown])}<Icon name="chevronRight" size={12}/>{pageInfo.label}</span> : undefined}
          title={pageInfo ? pageInfo.label : t(SECTION_LABEL[shown])} description={t(PAGE_DESC[page] ?? SECTION_DESC[shown])}
          actions={demo && page ? <PlanBadge plan={planOfPage(page, caps)}/> : client.current && status && autoSharing && (shown === "Pricing" || shown === "Quotes") ? <PriceLabel client={client.current} version={`${status.lines}|${status.generation}`}/> : undefined}/>}
        {/* While the Playground builds, its loader is the one status on screen (11 Dec preview check). */}
        <p role="status" aria-live="polite" className={sh.message}>{demo && !unlocked ? "" : say(message)}</p>
        {/* V7 (23 Nov 2026): notices stack as one group under the header, each keeping its own action. */}
        <div className={sh.notices}>
          {!supported && <Notice data-testid="browser-support-notice" tone="warn">{t("shell.browserNotice")}</Notice>}
          {error && <Notice tone="bad" role="alert">{say(error)}</Notice>}
          {status?.phase === "preparing" && <Notice tone="info" data-testid="preparing">{t("shell.preparing")}</Notice>}
          {locking && unlocked && <Notice tone="warn" role="alert" data-testid="locking-soon" actions={<Button size="sm" variant="primary" onClick={() => { setLocking(false); void client.current?.call("touch", {}).catch(() => undefined); }}>{t("shell.stayUnlocked")}</Button>}>{t("shell.lockingSoon")}</Notice>}
          {status?.recovered && <Notice tone="warn">{t("shell.recovered")}</Notice>}
          {unlocked && status?.size?.near && <Notice tone="warn" data-testid="vault-size-near">{t("shell.sizeNear", { used: String(Math.ceil(Number(status.size.bytes) / 1048576)), limit: String(Math.ceil(Number(status.size.limit) / 1048576)) })}</Notice>}
        </div>
        {/* 11 Dec 2026 QA: while the Playground builds its sample, the bar names no CSV file and offers no Cancel import. */}
        {restoring && <Notice className={sh.progress} tone="warn" role="status" data-testid="restore-progress">
          {say(progress.stage)}. {t("drill.stay")}
          <progress aria-label={say(progress.stage)} value={Number(progress.done)} max={Number(progress.total)}/>
        </Notice>}
        {progress && !restoring && !(demo && !status) && <div className={sh.progress}><label htmlFor="vault-progress">{demo && !unlocked ? t("demo.building") : say(progress.stage)}</label><progress id="vault-progress" value={Number(progress.done)} max={Math.max(1, Number(progress.total))}/>{!(demo && !unlocked) && progress.kind !== "save" && <Button size="sm" onClick={() => void client.current!.call("cancel", {})}>{t(progress.kind === "sim" ? "sim.cancel" : progress.kind === "check" ? "cadence.cancel" : progress.kind === "cloud" ? "cloud.cancel" : "shell.cancelImport")}</Button>}</div>}
        {dead ? <section className={ui.card} role="alert" data-testid="worker-failed"><h2>{t("shell.workerFailed.title")}</h2><p>{t("shell.workerFailed.body")}</p><Button variant="primary" onClick={() => location.reload()}>{t("shell.workerFailed.reload")}</Button></section>
          : !status ? demo ? <DemoLoading progress={progress}/> : <section className={ui.card} aria-busy="true">{t("shell.startingWorker")}</section> : !unlocked ? <div className={sh.auth}>
          <section className={`${ui.card} ${sh.authCard}`} aria-labelledby="auth-heading">
            <p className={sh.authBrand}><span className={sh.mark} aria-hidden="true">{t("shell.brandMark")}</span><span>{t("app.name")}</span></p>
            <span className={sh.authIcon}><Icon name="lock" size={24}/></span>
            {!demo && status.exists && client.current && <NewerCopy client={client.current} unlocked={false} ready={!!status.licence?.writable} busy={busy} operation={operation} onStatus={setStatus} setMessage={setMessage}/>}
            {cloudOn && !status.exists && client.current && <CloudCopy client={client.current} busy={busy} operation={operation} onStatus={setStatus} setMessage={setMessage} guided={!!guided} owner={workspaceRole === "owner"} awaiting={!!status.licence?.awaiting}
              ready={!!status.licence?.writable && status.licence.tier !== "starter"} verifiedUntil={lab ? Number.MAX_SAFE_INTEGER : verifiedUntil} onFound={found => { setCloudFound(found); if (found) setMessage(msg("cloud.prompt")); }}/>}
            {cloudOn && !status.exists && cloudFound && !emptyVault && !guided ? <Button variant="ghost" data-testid="cloud-instead" disabled={busy} onClick={() => setEmptyVault(true)}>{t("cloud.setupInstead")}</Button> : guided && !status.exists ? <>
              <h2 id="auth-heading">{t("shell.reset.link")}</h2>
              <Notice tone="warn" data-testid="empty-recovery">{t("recover.emptyProfile")}</Notice>
              <Button disabled={busy} variant="ghost" data-testid="exit-recovery" onClick={endRecovery}>{t("recover.exitRecovery")}</Button>
            </> : <>
            {cloudOn && !status.exists && cloudFound && <p>{t("cloud.setupInsteadBody")}</p>}
            <h2 id="auth-heading">{t(status.exists ? "shell.unlockHeading" : "shell.createHeading")}</h2>
            {status.exists ? <p className={sh.authNote}>{t("shell.passphraseNote")}</p> : invited ? <Notice data-testid="invited-note">{t("shell.invitedNote")}</Notice> : <><OnboardingSteps/><p>{t("recover.emptyProfile")}</p></>}
            <form onSubmit={event => { event.preventDefault(); if (!status.exists && (repeat !== passphrase || !confirmsCode(recovery, kept))) return; const secret = passphrase; setPassphrase(""); setRepeat(""); void operation(async () => { const result = status.exists ? await client.current!.call("unlock", { passphrase: secret }) : await client.current!.call("create", { passphrase: secret, tier, ownerName, recovery }); setStatus(result); setMessage(msg("shell.vaultReady")); window.dispatchEvent(new CustomEvent("vault-ready")); }); }}>
              {!status.exists && invited && <Field label={t("shell.yourName")} hint={t("shell.ownerHelpInvited")}><input required maxLength={160} value={ownerName} onChange={event => setOwnerName(event.target.value)} disabled={busy}/></Field>}
              <Field label={t("shell.passphrase")} hint={status.exists ? undefined : t("shell.passphraseHint")}><PassphraseInput showLabel={t("common.showPassphrase")} minLength={12} maxLength={256} required autoComplete={status.exists ? "current-password" : "new-password"} value={passphrase} onChange={event => setPassphrase(event.target.value)} disabled={busy}/></Field>
              {/* The passphrase is typed twice, and the recovery code is confirmed below it. */}
              {!status.exists && <Field label={t("shell.passphraseRepeat")} hint={repeat && repeat !== passphrase ? <span role="alert">{t("shell.passphraseMismatch")}</span> : undefined}><PassphraseInput showLabel={t("common.showPassphrase")} minLength={12} maxLength={256} required autoComplete="new-password" value={repeat} onChange={event => setRepeat(event.target.value)} disabled={busy}/></Field>}
              {!status.exists && !invited && <Field label={t("shell.ownerName")} hint={t("shell.ownerHelp")}><input required maxLength={160} value={ownerName} onChange={event => setOwnerName(event.target.value)} disabled={busy}/></Field>}
              {!status.exists && !invited && <Field label={t("shell.capacity")} hint={t("shell.capacityHint")}><select value={tier} onChange={event => setTier(event.target.value as Tier)} disabled={busy}><option value="starter">{t("shell.tier.starter")}</option><option value="professional" disabled={status.licence?.tier==='starter'}>{t("shell.tier.professional")}</option><option value="scale" disabled={status.licence?.tier!=='scale'}>{t("shell.tier.scale")}</option></select></Field>}
              {!status.exists && <RecoveryCode code={recovery} typed={kept} onTyped={setKept} busy={busy}/>}
              <Button type="submit" variant="primary" size="lg" block icon={status.exists ? "key" : "shield"} disabled={busy || (!status.exists && (!ownerName.trim() || repeat !== passphrase || !confirmsCode(recovery, kept)))}>{busy ? t("shell.openingButton") : t(status.exists ? "shell.unlockButton" : "shell.createButton")}</Button>
            </form>
            </>}
            {licenceLine}
            {status.exists && client.current && <StartAgain guided={guided} verifiedUntil={lab ? Number.MAX_SAFE_INTEGER : verifiedUntil} client={client.current} workspace={workspace} busy={busy} operation={operation} onStatus={setStatus} setMessage={setMessage}/>}
            <p className={sh.authFoot}>{t("shell.autoLockNote")}</p>
          </section>
          <div className={sh.authAccount}><span translate="no">{email}</span>{signOut}</div>
          {/* Restoring only works into an empty vault, so the restore card is offered only before a vault exists. */}
          {client.current && !status.exists && <div className={sh.authSide}><BackupView client={client.current} busy={busy} operation={operation} unlocked={false} onStatus={restored=>{
            setStatus(restored);
            setMessage(msg("drill.done",{lines:fmt.int(restored.lines),products:fmt.int(restored.products),customers:fmt.int(restored.customers)}));
          }}/><Recover backup guided={guided} verifiedUntil={lab ? Number.MAX_SAFE_INTEGER : verifiedUntil} client={client.current} busy={busy} operation={operation} onStatus={setStatus} setMessage={setMessage}/></div>}
        </div> : joining && client.current && status.sample === "empty" ? <Waiting client={client.current} onApproved={async () => setStatus(await client.current!.recheckLicence())}
          onReady={async code => { const view = await client.current!.call(code ? "relayJoin" : "relayAuto", code ? { fingerprint: code } : {}) as import("@/lib/vault/protocol").Results["relayAuto"]; return view.joined ? "joined" : view.requireCode ? "code" : "wait"; }}
          onDone={async arrived => { skipped.current = !arrived; setStatus(await client.current!.call("status", {})); setJoining(false); setMessage(msg(arrived ? "devices.ready" : "devices.readyLater")); }}/> : <>
          <div className={sh.notices}>
            {/* PR 4.5: also where cloud copies are switched off: a computer that was behind asks once more, and is let go. It asks nothing unless this person keeps a copy. */}
            {!demo && client.current && <NewerCopy client={client.current} unlocked ready={!!status.licence?.writable} busy={busy} operation={operation} onStatus={setStatus} setMessage={setMessage}/>}
            {cloudOn && client.current && <CloudStopped client={client.current} page={shown === "Settings" ? page : ""} busy={busy} operation={operation}/>}
            {autoSharing && keyLost && <Notice tone="warn" title={t("devices.keyLostTitle")} data-testid="key-lost" actions={<Button size="sm" variant="primary" disabled={busy} data-testid="key-lost-ask" onClick={() => void operation(async () => { await client.current!.call("lock", {}); client.current!.newDevice(); location.reload(); })}>{t("cloud.askAgain")}</Button>}>{t("devices.keyLost")}</Notice>}
            {autoSharing && syncWarning && <Notice tone="warn" role="status" actions={<Button size="sm" disabled={busy} onClick={() => void operation(async () => {
              const view = await client.current!.call("relaySync", {});
              setSyncWarning(view.sync.status !== "synced");
            })}>{t("ops.retry")}</Button>}>{t("ops.sync")}</Notice>}
            {/* PR 3.1: a colleague's change that arrives while this page is open. */}
            {autoSharing && client.current && <LiveUpdate client={client.current} version={`${status.lines}|${status.generation}`}/>}
            {autoSharing && client.current && <ReplacedNotice client={client.current} version={`${status.lines}|${status.generation}`} userId={scope.userId}/>}
            {autoSharing && client.current && (shown === "Home" || page === "settings-sharing" || page === "settings-team") && <MissingRows client={client.current} version={`${status.lines}|${status.generation}`} onChange={async () => setStatus(await client.current!.call("status", {}))}/>}
            {access?.viewAs && <Notice tone="warn" role="status" data-testid="preview-banner" actions={<Button size="sm" disabled={busy} onClick={() => void operation(async () => { await client.current!.call("rolePreview", { role: null }); setStatus(await client.current!.call("status", {})); })}>{t("shell.returnView")}</Button>}>{t("shell.previewBanner", { role: say(access.roleLabel) })}</Notice>}
            {demo && <DemoBar own={ownFile} viewAs={access?.viewAs ?? null} busy={busy} onView={role => void operation(async () => { await client.current!.call("rolePreview", { role }); setStatus(await client.current!.call("status", {})); })}/>}
            {status.dirty && !demo && <Notice tone="bad" actions={<Button size="sm" onClick={() => void operation(async () => { setStatus(await client.current!.call("save", {})); setMessage(msg("shell.saved")); })}>{t("shell.retrySave")}</Button>}>{t("shell.unsaved")}</Notice>}
            {/* First-run activation (20 Nov 2026): while the Playground's sample files are loaded, every section says so. */}
            {!demo && (status.sample === "only" || status.sample === "mixed") && <Notice tone="info" data-testid="sample-banner" actions={caps.includes("data") ? <>
              {status.sample === "only" && visible.includes("Data Hub") && <ButtonLink size="sm" variant="primary" icon="upload" href="#data-hub">{t("shell.sample.import")}</ButtonLink>}
              <Button size="sm" variant="ghost" disabled={busy} onClick={() => void operation(async () => { const out = await client.current!.call("playgroundRemove", {}); setStatus(out.status); setMessage(msg("studio.removedPlaygroundFilesAnd", { count: Number(out.removed) })); })}>{t("shell.sample.remove")}</Button>
            </> : undefined}>{t(status.sample === "only" ? "shell.sample.only" : "shell.sample.mixed")}</Notice>}
            {shown === "Home" && !demo && client.current && !access?.viewAs && status.recoveryEnabled === false && <RecoveryNeeded client={client.current} busy={busy} operation={operation} onStatus={setStatus} setMessage={setMessage}/>}
            {shown === "Home" && client.current && caps.includes("backup") && status.ownData && <RecoveryCheck client={client.current} version={status.generation}/>}
          </div>
          {/* 11 Dec 2026 QA: the tour panel stays on every page, so Next can lead from page to page. */}
          {demo && !ownFile && !access?.viewAs && <DemoTour/>}
          {shown === "Home" && client.current && approvesHere && <NeedsYou client={client.current} onChange={async () => { void readTeam(); setStatus(await client.current!.call("status", {})); }}/>}
          {shown === "Home" && client.current && <HomeView sample={status.sample} supplierExample={visible.includes("Rebates & Contracts") && sectionPages("Rebates & Contracts", navCtx).some(p => p.hash === "rebates-claims")} client={client.current} userId={scope.userId} version={`${status.lines}|${status.generation}|${access?.role}`} busy={busy} operation={operation} refresh={async () => setStatus(await client.current!.call("status", {}))} onHome={onHome}
            afterWork={!demo && caps.includes('collaborate') && status.licence?.tier !== 'starter' ? <RelayOnboarding client={client.current} userId={scope.userId} tenantId={scope.tenantId} relayEnabled={relayEnabled}/> : null}/>}
          {shown === "Home" && client.current && caps.includes("cost") && status.licence?.tier !== "starter" && <AgentsInbox client={client.current} version={`${status.lines}|${status.generation}`} canPrice={caps.includes("pricing")} busy={busy} operation={operation}/>}
          {/* Settings › Sharing: this device's set-up, status and keys (simple sharing, 15 Dec 2026). */}
          {shown === "Settings" && client.current && page === "settings-sharing" && sharing && <RelayPanel client={client.current} userId={scope.userId} tenantId={scope.tenantId} relayEnabled={relayEnabled} onChange={async()=>setStatus(await client.current!.call('status',{}))}/>}
          {shown === "Settings" && client.current && page === "settings-sharing" && sharing && <ChangeHistory client={client.current} version={`${status.lines}|${status.generation}`} onChange={async () => setStatus(await client.current!.call("status", {}))}/>}
          {/* D1 (23 Nov 2026): Data Hub's sections are split over four sub-pages picked in the sidebar. */}
          {client.current && SHARED_SECTIONS[shown] && <SharedBanner client={client.current} packs={SHARED_SECTIONS[shown]!} version={`${status.lines}|${status.generation}`}/>}
          {shown === "Data Hub" && client.current && demo && page === "data-hub-import" && <OwnFile client={client.current} busy={busy} own={ownFile} operation={operation} onStatus={setStatus}/>}
          {shown === "Data Hub" && client.current && !(demo && page === "data-hub-import") && (page === "data-hub-import" || page === "data-hub-fix") && <ImportStudio part={page === "data-hub-fix" ? "fix" : "import"} client={client.current} status={status} caps={caps} busy={busy} operation={operation} onStatus={setStatus} setMessage={setMessage}/>}
          {shown === "Data Hub" && client.current && page === "data-hub-cleanup" && <>
            <CleanupView client={client.current} version={`${status.lines}|${status.generation}`} busy={busy || !!sharedLock("cleanupApply")} operation={operation} onStatus={setStatus} setMessage={setMessage}/>
            {caps.includes("cost") && <CostBasisView client={client.current} version={`${status.lines}|${status.generation}`} busy={busy} operation={operation} canChoose={caps.includes("data") && !sharedLock("costBasisSet")}/>}
          </>}
          {shown === "Data Hub" && client.current && page === "data-hub-records" && caps.includes("data") && <RecordsView client={client.current} version={`${status.lines}|${status.generation}`}/>}
          {shown === "Data Hub" && page === "data-hub-import" && <>
            <details className={styles.card}><summary>{t("shell.columns.summary")}</summary>
              <p className={styles.small}><strong>{t("shell.columns.salesLabel")}</strong> <span translate="no">{t("shell.columns.sales")}</span></p>
              <p className={styles.small}><strong>{t("shell.columns.itemsLabel")}</strong> <span translate="no">{t("shell.columns.items")}</span> <strong>{t("shell.columns.customersLabel")}</strong> <span translate="no">{t("shell.columns.customers")}</span></p>
              <p className={styles.small}><strong>{t("shell.columns.vendorLabel")}</strong> <span translate="no">{t("shell.columns.vendor")}</span> <strong>{t("shell.columns.priceLabel")}</strong> <span translate="no">{t("shell.columns.price")}</span></p>
              <p className={styles.muted}>{t("shell.columns.note")}</p>
            </details>
          </>}
          {shown === "Margin" && client.current && <MarginView shares={sharing} client={client.current} status={status} busy={busy} operation={operation} setMessage={setMessage} onStatus={setStatus}/>}
          {shown === "Pricing" && client.current && page === "pricing-simulator" && (status.licence?.tier === "scale" ? <Simulator client={client.current} version={`${status.lines}|${status.generation}`} operation={operation}/> : <Card title={t("sim.heading")}><Notice data-testid="sim-scale-required">{t("sim.needScale")}</Notice></Card>)}
          {shown === "Pricing" && client.current && page !== "pricing-simulator" && <PricingView version={`${status.lines}|${status.generation}`} tier={status.licence?.tier??'starter'} client={client.current} userId={scope.userId} caps={caps} busy={busy} operation={operation} refresh={async()=>setStatus(await client.current!.call("status",{}))}/>}
          {shown === "Quotes" && client.current && <QuotesView shares={sharing} version={`${status.lines}|${status.generation}`} client={client.current} userId={scope.userId} caps={caps} tier={status.licence?.tier} busy={busy} operation={operation} relayEnabled={relayEnabled || lab} example={demo && !ownFile ? { productId: "P-00001", customerId: "C-0001" } : undefined}/>}
          {shown === "Vendors" && client.current && <VendorsView client={client.current} tier={status.licence?.tier} version={`${status.lines}|${status.generation}`} canImport={caps.includes("data")} canSimulate={caps.includes("pricing")} canPrice={caps.includes("pricing")} busy={busy} operation={operation}/>}
          {shown === "Rebates & Contracts" && client.current && <RebatesView demo={demo} client={client.current} caps={caps} tier={status.licence?.tier} busy={busy} version={status.generation} operation={operation} refresh={async()=>setStatus(await client.current!.call("status",{}))}/>}
          {shown === "Reports" && client.current && <ReportsView shares={sharing} page={page} client={client.current} caps={caps} tier={status.licence?.tier} busy={busy} version={`${status.lines}|${status.generation}`} operation={operation} refresh={async()=>setStatus(await client.current!.call("status",{}))}/>}
          {shown === "Reports" && page === "reports-leak" && caps.includes("cost") && client.current && <Card headingId="report-card-heading" title={t("shell.report.heading")} description={t("shell.report.body")}><LeakReportButton caps={sharing ? caps : []} client={client.current} busy={busy || status.lines === "0"} operation={operation} setMessage={setMessage} onStatus={setStatus}/><ButtonLink variant="ghost" icon="search" href="#margin" data-testid="leak-choose-findings" onClick={() => setTimeout(() => scrollToHeading("leaks-heading"), 50)}>{t("shell.report.choose")}</ButtonLink></Card>}
          {shown === "Reports" && page === "reports-documents" && sharing && client.current && <DocumentsView client={client.current} version={String(status.generation)}/>}
          {shown === "Reports" && page === "reports-benchmarks" && caps.includes("cost") && status.licence?.tier !== "starter" && client.current && <BenchmarksView client={client.current} version={`${status.lines}|${status.generation}`} busy={busy} operation={operation} pendingKey={`rebatehq.bench.withdrawPending:${scope.tenantId}:${scope.userId}`}/>}
          {shown === "Reports" && page === "reports-audit" && caps.includes("audit") && <Card headingId="audit-heading" title={t("shell.audit.heading")} description={t("shell.audit.body", { entries: Number(status.auditEntries), version: status.schemaVersion })}><Button variant="primary" icon="shield" disabled={busy} onClick={() => void operation(async () => { const result = await client.current!.call("verify", {}); if (!result.valid) throw new Error(msg("shell.audit.failed")); setMessage(msg("shell.audit.verified", { entries: Number(result.entries) })); })}>{t("shell.audit.button")}</Button> <AuditPackButton client={client.current!} busy={busy} operation={operation} setMessage={setMessage}/><p className={styles.muted}>{t("shell.audit.note")}</p><p className={styles.muted}>{t("auditpack.help")}</p></Card>}
          {/* D2 (23 Nov 2026): Settings is three sub-pages (general, security and storage, team); account pages follow in the sidebar. */}
          {shown === "Settings" && page === "settings-general" && <Card headingId="prefs-heading" title={t("shell.prefs.heading")} description={t("shell.prefs.body")}><Preferences pseudo={lab} demo={demo} className={styles.row}/><AccentPicker demo={demo}/>
              {!demo && settingsAdmin && <Button data-testid="support-status" disabled={busy} onClick={() => void operation(async () => {
                const start = performance.now();
                const backup = caps.includes("backup") ? await client.current!.call("backupStatus", {}).catch(() => null) : null;
                const health = autoSharing && caps.includes("collaborate") ? await client.current!.call("shareHealth", {}).catch(() => null) : null;
                const record = supportFile({health, build:process.env.NEXT_PUBLIC_BUILD_REVISION, backup, online:navigator.onLine,
                  syncWarning, sharing:autoSharing, writable:!!status.licence?.writable, elapsed:performance.now()-start});
                downloadSupport("rebatehq-diagnostics.json",record);
              })}>{t("ops.diagnostics")}</Button>}<p>{t("fx.moneyNote", {code:status.currency})}</p></Card>}
          {shown === "Settings" && page === "settings-currency" && client.current && <CurrencySettings client={client.current} status={status} busy={busy} operation={operation} onStatus={setStatus}/>}
          {shown === "Settings" && page === "settings-backup" && client.current && caps.includes("backup") && <BackupView client={client.current} busy={busy} operation={operation} unlocked onStatus={setStatus}/>}
          {shown === "Settings" && page === "settings-passphrase" && client.current && <PassphraseCard enabled={status.recoveryEnabled} client={client.current} busy={busy} operation={operation} onStatus={setStatus} setMessage={setMessage}/>}
          {shown === "Settings" && page === "settings-passphrase" && client.current && <IdleLock client={client.current} status={status} busy={busy} operation={operation} onStatus={setStatus} setMessage={setMessage}/>}
          {shown === "Settings" && page === "settings-team" && client.current && <TeamSharing client={client.current} scope={scope} status={status} caps={caps} busy={busy} operation={operation} onStatus={setStatus} setMessage={setMessage}
            team={directory} teamChecked={teamChecked} readTeam={readTeam} approves={approvesHere} sharing={sharing} relayEnabled={relayEnabled} part={teamPart} signOutAll={!demo && (!lab || labFlag("signOut")) ? <SignOut only/> : null}/>}
          {shown === "Settings" && page === "settings-branding" && client.current && caps.includes("quote") && status.licence?.tier !== "starter" && <QuoteBranding client={client.current} busy={busy} operation={operation} canEdit={caps.includes("roles")}/>}
          {/* 8.17: used and available space as tiles in MB or GB, not byte counts. */}
          {shown === "Settings" && page === "settings-cloud" && cloudOn && client.current && <CloudSettings client={client.current} busy={busy} operation={operation} setMessage={setMessage}/>}
          {shown === "Settings" && page === "settings-storage" && <Card headingId="storage-heading" title={t("shell.storage.heading")} description={t("shell.storage.summary", { minutes: status.idleMinutes, saved: status.lastSaved ? fmt.dateTime(status.lastSaved) : t("common.none") })}
            actions={status.licence?.writable&&status.tier!==status.licence.tier&&caps.includes('roles')?<Button disabled={busy} onClick={()=>void operation(async()=>{setStatus(await client.current!.call('capacityUpgrade',{}));setMessage(msg("shell.storage.upgraded"));})}>{t("shell.storage.upgrade")}</Button>:undefined}>
            <Grid min={180} data-testid="storage-tiles">
              <StatTile icon="database" label={t("shell.storage.used")} value={storage?.usage ? fmt.bytes(Number(storage.usage)) : t("common.unknown")} valueProps={{ "data-testid": "storage-used" }} hint={storage?.namedOpfsBytes ? t("shell.storage.vaultFiles", { size: fmt.bytes(Number(storage.namedOpfsBytes)) }) : undefined}/>
              <StatTile icon="download" label={t("shell.storage.available")} value={storage?.quota ? fmt.bytes(Math.max(0, Number(storage.quota) - Number(storage.usage ?? 0))) : t("common.unknown")} valueProps={{ "data-testid": "storage-available" }} hint={storage?.quota ? t("shell.storage.ofQuota", { size: fmt.bytes(Number(storage.quota)) }) : undefined}/>
              <StatTile icon="shield" tone={storage?.persistent ? "ok" : "warn"} label={t("shell.storage.persistenceLabel")} value={storage ? t(storage.persistent ? "shell.storage.granted" : "shell.storage.notGranted") : t("common.unknown")} valueProps={{ "data-testid": "storage-persistence" }}/>
            </Grid>
            <Button variant="primary" onClick={() => void operation(async () => { await navigator.storage.persist(); setStorage(await client.current!.call("storage", {})); setMessage(msg("shell.storage.refreshed")); })}>{t("shell.storage.request")}</Button>
            <p className={styles.muted}>{t("shell.storage.note")}</p>{lab && <p><AppLink href="/lab/elsewhere" data-testid="lab-elsewhere">{t("shell.storage.team")}</AppLink></p>}{!lab && <p><AppLink href="/account/users">{t("shell.storage.team")}</AppLink>{t("common.listSeparator")}<AppLink href="/account/workspace">{t("shell.storage.workspace")}</AppLink></p>}</Card>}
          {shown === "Settings" && page === "settings-glossary" && <GlossaryCard/>}
          {shown === "Settings" && page === "settings-offline" && <OfflineCard licenceUntil={status.licence?.offline && status.licence.until ? new Date(Number(status.licence.until)).toISOString() : null}/>}
        </>}
      </SharedLockProvider></main>
    </div>
    {/* PR 4.7: outside the locked and the unlocked screen, because removing the vault goes from one to the other. */}
    {leaving && client.current && <LeaveDialog client={client.current} scope={scope} workspace={workspace} onStatus={setStatus} onClose={() => setLeaving(false)}/>}
  </div></GridTotalsProvider>;
}
