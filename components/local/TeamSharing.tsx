"use client";
// Settings › Team and sharing (sharing programme PR 5.1b, 24 Dec 2026): one page for everything an Owner does with the team. From top to
// bottom: how the team stands, who waits, the people, who sees what, who receives what, sharing on this computer, safety, sharing with a file and what
// changed. It took the place of Team and roles, Sharing, Who receives what and Share with a colleague; their addresses open the matching part here (teamRoute in subtabs.ts). People who
// do not manage the workspace keep a Sharing page of their own, with the same panel.
import { useEffect, useMemo, useState, type ReactNode } from "react";
import type { VaultClient } from "@/lib/vault/client";
import type { Results, VaultStatus } from "@/lib/vault/protocol";
import type { TeamDirectory } from "@/lib/team";
import type { Cap } from "@/lib/roles/access";
import { codeCheckField, autoJoinOn } from "@/lib/relay/grid-fields";
import { Badge, Button, Card } from "@/components/ui/ui";
import { msg, say, t, type MessageKey } from "@/lib/i18n";
import styles from "./vault.module.css";
import { ChangeHistory } from "./ChangeHistory";
import { IdleLock } from "./IdleLock";
import { RelayPanel, RelaySetupLine } from "./RelayPanel";
import { RolesView } from "./RolesView";
import { ShareGrid } from "./ShareGrid";
import { ShareHandoff } from "./ShareHandoff";
import { WhoSees } from "./WhoSees";
import { NeedsYou, usePoll } from "./TeamAccess";
import { scrollToHeading } from "./scroll";
import { useLiveReload } from "./useLiveReload";
import type { TeamPart } from "./subtabs";

const HEADING: Record<TeamPart, string> = { sharing: "relay-title", grid: "team-grid-heading", file: "team-file-heading", history: "team-history-heading" };

/** A part that is closed at first. Nothing in it is read before it is opened; closing it again keeps what was ticked and not saved yet. */
function Fold({ id, title, open, onOpen, testId, children }: { id: string; title: MessageKey; open: boolean; onOpen: (v: boolean) => void; testId: string; children: ReactNode }) {
  const [seen, setSeen] = useState(open); if (open && !seen) setSeen(true);
  return <details className={`${styles.card} ${styles.fold}`} open={open} data-testid={testId} onToggle={e => { if (e.currentTarget.open !== open) onOpen(e.currentTarget.open); }}>
    <summary><h2 id={id}>{t(title)}</h2></summary>{seen && children}</details>;
}

/** `sharing` is null for a role that takes no part in sharing (Admin / IT): this page then says nothing about it, on or off. */
function Summary({ client, team, sharing }: { client: VaultClient; team: TeamDirectory | null; sharing: boolean | null }) {
  const [health, setHealth] = useState<Results["shareHealth"] | null>(null);
  usePoll(async () => { try { setHealth(await client.call("shareHealth", {})); } catch { /* the next round */ } }, 5_000, !!sharing);
  const people = team?.members.filter(m => m.status === "active") ?? [], computers = team?.devices && people.reduce((n, m) => n + (team.devices![m.userId] ?? 0), 0);
  const mode = sharing === null ? null : !sharing || health?.mode === "off" ? "off" : health?.mode;
  return <p className={styles.row} data-testid="team-summary" data-mode={mode ?? ""}>
    {team && <span data-testid="team-summary-people">{t("team.people", { count: people.length })}</span>}
    {typeof computers === "number" && <span data-testid="team-summary-computers">{t("team.computers", { count: computers })}</span>}
    {mode && <Badge tone={mode === "live" ? "ok" : "info"}>{t(mode === "live" ? "relay.live" : mode === "checking" ? "relay.checking" : "team.sharingOff")}</Badge>}
  </p>;
}

/** Whether a new computer needs its code typed. It is one choice, saved by itself onto the newest list, so it undoes nothing else. */
function CodeCheck({ client, busy, version, operation, refresh }: { client: VaultClient; busy: boolean; version: string; operation: (f: () => Promise<void>) => Promise<void>; refresh: () => Promise<void> }) {
  const [state, setState] = useState<Results["shareGrid"] | null>(null), [note, setNote] = useState("");
  const load = () => void client.call("shareGrid", {}).then(setState).catch(() => undefined);
  useEffect(load, [client]); // eslint-disable-line react-hooks/exhaustive-deps
  useLiveReload(version, busy, load);
  if (!state?.grid) return null;
  const on = !autoJoinOn(state.grid);
  return <section aria-labelledby="code-check-heading"><h3 id="code-check-heading">{t("team.codeCheck")}</h3>
    <p data-testid="code-check-now" data-on={on ? "yes" : "no"}>{t(on ? "share.grid.codeOn" : "share.grid.codeOff")}</p>
    <p className={styles.muted}>{t("relay.requireCodeHint")}</p>
    {/* A save closes a draft that an earlier version left, so that one is looked at first (it can hold role changes). */}
    {state.canSign && !!state.oldDraft && <p>{t("people.oldDraft")}</p>}
    {state.canSign && <Button data-testid="code-check-change" disabled={busy || !!state.oldDraft} onClick={() => void operation(async () => {
      const now = await client.call("shareGrid", {}); if (!now.grid || now.oldDraft) { setState(now); return; }
      const { requireCode: _a, autoJoin: _b, ...rest } = now.grid; void _a; void _b;
      setState(await client.call("shareGridSave", { grid: { ...rest, ...codeCheckField(!on) } })); setNote(msg("share.grid.sent")); await refresh();
    })}>{t(on ? "team.codeCheckOff" : "team.codeCheckOn")}</Button>}
    <p role="status">{say(note)}</p></section>;
}

export function TeamSharing({ client, scope, status, caps, busy, operation, onStatus, setMessage, team, teamChecked, readTeam, approves, sharing, relayEnabled, part, signOutAll }: {
  client: VaultClient; scope: { tenantId: string; userId: string }; status: VaultStatus; caps: readonly Cap[]; busy: boolean; operation: (f: () => Promise<void>) => Promise<void>;
  onStatus: (s: VaultStatus) => void; setMessage: (m: string) => void; team: TeamDirectory | null; teamChecked: "yes" | "no" | "failed"; readTeam: () => Promise<void>;
  /** This person approves computers here (an Owner on a server with sharing). */ approves: boolean;
  /** Sharing is on, and this role and plan can share. */ sharing: boolean; relayEnabled: boolean;
  /** The part an address asked for; `n` counts, so that the same link works twice. */ part: { name: TeamPart; n: number } | null; signOutAll: ReactNode;
}) {
  const version = `${status.lines}|${status.generation}`, [open, setOpen] = useState<Record<"grid" | "file" | "history", boolean>>({ grid: part?.name === "grid", file: part?.name === "file", history: part?.name === "history" });
  // The same names as in the list above: the vault may only know the address someone joined with.
  const names = useMemo(() => new Map((team?.members ?? []).map(m => [m.userId, m])), [team]);
  const refresh = async () => onStatus(await client.call("status", {})), manages = caps.includes("roles");
  useEffect(() => { if (!part) return; if (part.name !== "sharing") setOpen(o => ({ ...o, [part.name]: true })); scrollToHeading(HEADING[part.name]); }, [part]);
  return <>
    {manages && <Summary client={client} team={team} sharing={caps.includes("collaborate") ? sharing : null}/>}
    {approves && <NeedsYou client={client} onChange={async () => { void readTeam(); await refresh(); }}/>}
    <RolesView client={client} tenantId={scope.tenantId} busy={busy} operation={operation} team={team} teamChecked={teamChecked} onTeam={readTeam} version={version} refresh={refresh}>
      {caps.includes("collaborate") && status.licence?.tier !== "starter" && <RelaySetupLine client={client} userId={scope.userId} tenantId={scope.tenantId} relayEnabled={relayEnabled}/>}
    </RolesView>
    {manages && <WhoSees client={client} busy={busy} operation={operation} version={version} names={names}/>}
    {sharing && manages && <Fold id="team-grid-heading" title="share.grid.heading" testId="team-grid" open={open.grid} onOpen={v => setOpen(o => ({ ...o, grid: v }))}>
      <ShareGrid client={client} busy={busy} operation={operation} version={version} refresh={refresh} names={names}/></Fold>}
    {sharing && <RelayPanel client={client} userId={scope.userId} tenantId={scope.tenantId} relayEnabled={relayEnabled} onChange={refresh}/>}
    {manages && <Card headingId="team-safety-heading" title={t("team.safety")} data-testid="team-safety">
      {sharing && <CodeCheck client={client} busy={busy} version={version} operation={operation} refresh={refresh}/>}
      <IdleLock bare client={client} status={status} busy={busy} operation={operation} onStatus={onStatus} setMessage={setMessage}/>
      {signOutAll && <section aria-labelledby="sign-out-heading"><h3 id="sign-out-heading">{t("team.signOutHeading")}</h3><p className={styles.muted}>{t("team.signOutBody")}</p>{signOutAll}</section>}
    </Card>}
    {/* The older way, for someone who is not on live sharing: everyone who has this page may receive a file, and the worker decides who may make one. */}
    {status.licence?.tier !== "starter" && <Fold id="team-file-heading" title="share.heading" testId="team-file" open={open.file} onOpen={v => setOpen(o => ({ ...o, file: v }))}>
      <ShareHandoff client={client} busy={busy} operation={operation} refresh={refresh}/></Fold>}
    {sharing && <Fold id="team-history-heading" title="history.title" testId="team-history" open={open.history} onOpen={v => setOpen(o => ({ ...o, history: v }))}>
      <ChangeHistory client={client} version={version} onChange={refresh}/></Fold>}
  </>;
}
