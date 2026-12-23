"use client";
// Sharing programme PR 1.5 (22 Dec 2026): joining a team in one step on each side. `NeedsYou` is the Owner's card for each computer
// that waits, with one Approve; `Waiting` is what the new person sees from the moment their vault is set up until the team's data is
// there. The worker does the work (deviceApprove, deviceWait in lib/vault/service.ts); nothing here decides who may join.
import { useCallback, useEffect, useId, useRef, useState } from "react";
import type { VaultClient } from "@/lib/vault/client";
import type { Results } from "@/lib/vault/protocol";
import { INVITE_ROLES, type InviteRole } from "@/lib/invite-roles";
import { ROLE_LABEL } from "@/lib/roles/access";
import { fmt, msg, say, t } from "@/lib/i18n";
import styles from "./vault.module.css";
import { Badge, Button, Card, Field, Notice } from "@/components/ui/ui";
import { Icon } from "@/components/ui/Icon";

type List = Results["deviceList"];
type Row = List["waiting"][number];
const said = (e: unknown) => e instanceof Error && e.message ? e.message : msg("relay.sharingCouldNotFinish");
/** Calls `work` now and then every `ms`, only while the page is visible, and never twice at once. */
export function usePoll(work: () => Promise<void>, ms: number, on: boolean) {
  const latest = useRef(work); latest.current = work;
  useEffect(() => {
    if (!on) return; let busy = false, stopped = false;
    const run = async () => { if (busy || stopped || document.visibilityState !== "visible") return; busy = true; try { await latest.current(); } finally { busy = false; } };
    void run(); const timer = setInterval(() => void run(), ms), seen = () => void run();
    document.addEventListener("visibilitychange", seen); return () => { stopped = true; clearInterval(timer); document.removeEventListener("visibilitychange", seen); };
  }, [ms, on]);
}

/** Home, for an Owner: who waits, and one Approve or Decline each. Shows nothing while nobody waits. */
export function NeedsYou({ client, onChange }: { client: VaultClient; onChange: () => Promise<void> }) {
  const [list, setList] = useState<List | null>(null), [done, setDone] = useState(""), [working, setWorking] = useState(false), [approvedLast, setApprovedLast] = useState("");
  const load = useCallback(async () => { try { setList(await client.call("deviceList", {})); } catch { /* offline: keep what is shown */ } }, [client]);
  usePoll(load, 20_000, !working);
  if (!list?.waiting.length && !done) return null;
  return <Card data-testid="needs-you" headingId="needs-you-heading" title={<span className={styles.row}><Icon name="users"/>{t("devices.needsYou")}</span>}>
    <p role="status" aria-live="polite" data-testid="needs-you-status">{say(done)}</p>
    {done && list?.ownCode && approvedLast && <p className={styles.small}>{t("devices.ownCode", { name: approvedLast })}<br/><code data-testid="needs-you-own-code">{list.ownCode}</code></p>}
    {list?.waiting.map(row => <WaitingRow key={row.deviceId} row={row} list={list} client={client} setWorking={setWorking} onDone={async (next, note, name) => { setList(next); setDone(note); setApprovedLast(name); await onChange(); }}/>)}
  </Card>;
}

const NEXT = { sent: "devices.approved", setup: "devices.approvedSetup", code: "devices.approvedCode", offline: "devices.approvedLater" } as const;
function WaitingRow({ row, list, client, setWorking, onDone }: { row: Row; list: List; client: VaultClient; setWorking: (v: boolean) => void; onDone: (next: List, note: string, approved: string) => Promise<void> }) {
  const [role, setRole] = useState<InviteRole | "">(row.hint ?? ""), [busy, setBusy] = useState<"" | "approve" | "decline">(""), [error, setError] = useState(""), [typed, setTyped] = useState(""), [sure, setSure] = useState(false);
  const id = useId(), name = row.name || row.email, elsewhere = list.state === "elsewhere";
  // PR 4.4: another computer of a colleague that has no vault yet: approve it now, compare its code when the vault is there.
  const later = list.codeLater || ((row.known || row.returning) && !row.codeReady), typesCode = list.requireCode && !later;
  async function run(what: "approve" | "decline") {
    setBusy(what); setWorking(true); setError("");
    try {
      if (what === "approve") {
        const next = await client.call("deviceApprove", { deviceId: row.deviceId, userId: row.userId, role: row.known ? null : role || null, code: later ? null : list.requireCode ? typed : row.code });
        await onDone(next, msg(NEXT[next.next], { name }), name);
      } else await onDone(await client.call("deviceDecline", { deviceId: row.deviceId, userId: row.userId }), msg("devices.declined", { name }), "");
    } catch (e) { setError(said(e)); }
    finally { setBusy(""); setWorking(false); }
  }
  return <div role="group" aria-labelledby={id} data-testid="needs-you-row" data-device={row.deviceId}>
    <p id={id}><strong translate="no">{name}</strong>{" "}<Badge tone="info">{t(row.known ? "devices.newComputer" : "devices.newPerson")}</Badge>{row.name && <><br/><span className={styles.muted} translate="no">{row.email}</span></>}<br/><span className={styles.small}>{t("devices.since", { date: fmt.dateTime(row.since) })}</span></p>
    {!row.known && <Field label={t("devices.role")} hint={row.hint ? t("devices.roleInvited") : t("devices.rolePick")}>
      <select data-testid="needs-you-role" value={role} disabled={!!busy} onChange={e => setRole(e.target.value as InviteRole)}><option value="">{t("devices.choose")}</option>{INVITE_ROLES.map(r => <option key={r} value={r}>{say(ROLE_LABEL[r])}</option>)}</select></Field>}
    {list.requireCode && later && <p className={styles.small} data-testid="needs-you-code-later">{t("devices.codeLater", { name })}</p>}
    {typesCode && <>{row.codeReady ? <Field label={t("devices.compared")} hint={t("devices.compare", { name })}><input data-testid="needs-you-code" autoComplete="off" spellCheck={false} disabled={!!busy} value={typed} onChange={e => setTyped(e.target.value)}/></Field> : <p>{t("devices.codeComing", { name })}</p>}</>}
    {list.state === "start" && <p className={styles.small} data-testid="needs-you-starts">{t("devices.starts")}</p>}
    {elsewhere && <Notice tone="warn">{t("devices.elsewhere")}</Notice>}
    {error && <Notice tone="bad" role="alert" data-testid="needs-you-error">{say(error)}</Notice>}
    {sure ? <Notice tone="warn" role="alert" data-testid="needs-you-decline-confirm" actions={<><Button size="sm" disabled={!!busy} onClick={() => void run("decline")} data-testid="needs-you-decline-yes">{t("devices.decline")}</Button><Button size="sm" variant="ghost" disabled={!!busy} onClick={() => setSure(false)}>{t("people.dialog.cancel")}</Button></>}>{t(row.known ? "devices.declineComputer" : "devices.declinePerson", { name })}</Notice>
      : <div className={styles.row}>
        <Button variant="primary" data-testid="needs-you-approve" disabled={!!busy || elsewhere || (!row.known && !role) || (typesCode && (!row.codeReady || !typed.trim()))} onClick={() => void run("approve")}>{t(busy === "approve" ? "devices.approving" : error ? "devices.retry" : "devices.approve")}</Button>
        <Button variant="ghost" data-testid="needs-you-decline" disabled={!!busy} onClick={() => setSure(true)}>{t("devices.decline")}</Button></div>}
  </div>;
}

/**
 * The new person's screen. The state is asked for every three seconds from a light request of its own; the licence is fetched again
 * only once the computer is approved, because that route is limited to a few requests a minute.
 */
export function Waiting({ client, onApproved, onReady, onDone }: { client: VaultClient; onApproved: () => Promise<void>; onReady: (code?: string) => Promise<"joined" | "wait" | "code">; onDone: (arrived: boolean) => Promise<void> }) {
  const [state, setState] = useState<Results["deviceWait"] | null>(null), [finished, setFinished] = useState(false), approved = useRef(false), joinedAt = useRef(0);
  const [askCode, setAskCode] = useState(false), [code, setCode] = useState(""), [checking, setChecking] = useState(false), [error, setError] = useState("");
  usePoll(async () => {
    let next: Results["deviceWait"]; try { next = await client.call("deviceWait", {}); } catch { return; }
    setState(next);
    if (next.device === "active" && !approved.current) { approved.current = true; await onApproved().catch(() => { approved.current = false; }); }
    if (next.device === "active" && next.included) { try {
      const now = await onReady(); if (now === "code") { setAskCode(true); return; } if (now !== "joined") return;
      // The team's data is sent right after the keys. This screen says it is there only when it is; after a minute without it (the
      // Owner's app was closed halfway) it lets the person in and says the data is still to come.
      joinedAt.current ||= Date.now(); const { missing } = await client.call("deviceWait", {});
      if (!missing || Date.now() - joinedAt.current > 60_000) { await onDone(!missing); setFinished(true); }
    } catch { /* tried again on the next round */ } }
  }, 3_000, !finished && !askCode);
  const join = async () => { setChecking(true); setError(""); try { if (await onReady(code.replace(/[\s-]/g, "").toLowerCase()) === "joined") setAskCode(false); else setError(msg("devices.ownerCodeWrong")); } catch { setError(msg("devices.ownerCodeWrong")); } finally { setChecking(false); } };
  const seen = useRef<string | null>(null); if (state?.owner) seen.current = state.owner;
  const owner = seen.current ?? t("devices.yourOwner"), over = state?.device === "revoked" || state?.device === "ended";
  return <Card data-testid="waiting" headingId="waiting-heading" title={t(state?.device === "active" ? "devices.waitData" : over ? "devices.waitDeclined" : "devices.waitTitle")}>
    <p role="status" aria-live="polite" data-testid="waiting-status" data-state={state?.device ?? ""}>{state?.device === "active" ? askCode ? t("devices.askOwner", { owner }) : t(state.included ? "devices.waitGetting" : "devices.waitOwnerOpens", { owner }) : state?.device === "ended" ? t("devices.waitEnded", { owner }) : state?.device === "revoked" ? t("devices.waitDeclinedBody", { owner }) : t("devices.waitBody", { owner })}</p>
    {/* Approved, but nobody has sent this computer its keys (an Owner whose app is closed, or a workspace that never started sharing). */}
    {state?.device === "active" && !state.included && <Button variant="ghost" data-testid="waiting-skip" onClick={() => { setFinished(true); void onDone(false); }}>{t("devices.skip")}</Button>}
    {askCode && !finished && <form onSubmit={e => { e.preventDefault(); void join(); }}><Field label={t("devices.ownerCode", { owner })} hint={t("devices.ownerCodeHelp", { owner })}><input data-testid="waiting-owner-code" autoComplete="off" spellCheck={false} required disabled={checking} value={code} onChange={e => setCode(e.target.value)}/></Field>
      {error && <Notice tone="bad" role="alert">{say(error)}</Notice>}<Button type="submit" variant="primary" data-testid="waiting-join" disabled={checking || !code.trim()}>{t("devices.join")}</Button></form>}
    {state?.device !== "active" && !over && <><p className={styles.muted}>{t("devices.waitClose")}</p>
      {state?.code && <details className={styles.small}><summary>{t("devices.waitCode", { owner })}</summary><p>{t("devices.waitCodeHelp", { owner })}</p><code data-testid="waiting-code">{state.code}</code></details>}</>}
  </Card>;
}
