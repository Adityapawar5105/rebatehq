"use client";
// Sharing programme PR 4.6: Settings › Cloud copy, for every role, and the notice when a copy has stopped. The worker decides and does everything
// (cloudState, cloudSet, cloudAllow, cloudSend, cloudDelete). Three yeses are needed: RebateHQ's server switch (without it this page is not there),
// the workspace Owner's, and the person's own on this computer. Turning off and deleting work whatever else is wrong.
import { useCallback, useEffect, useRef, useState } from "react";
import type { VaultClient } from "@/lib/vault/client";
import type { CloudState } from "@/lib/vault/protocol";
import { fmt, msg, t, useLocale, type MessageKey } from "@/lib/i18n";
import { Button, ButtonLink, Card, Field, Notice } from "@/components/ui/ui";
import ui from "@/components/ui/ui.module.css";
import { usePoll } from "./TeamAccess";

type Operation = (work: () => Promise<void>) => Promise<void>;
const LOOK_MS = 5_000, SENDING_MS = 1_000, ASK_MS = 60_000, NOTICE_MS = 30_000;
/** Why nothing is saved any more although the person keeps a copy. "Behind" has its own notice (NewerCopy). */
const STOPPED: Partial<Record<CloudState["state"], MessageKey>> = { blocked: "cloudset.state.blocked", plan: "cloudset.state.plan", notHere: "cloudset.state.notHere", signin: "cloudset.state.signin", full: "cloudset.state.full", deleted: "cloudset.state.deleted" };
const CALM: Partial<Record<CloudState["state"], MessageKey>> = { off: "cloudset.state.off", saved: "cloudset.state.saved", waiting: "cloudset.state.waiting", later: "cloudset.state.later", behind: "cloud.behind" };
/** Where "Save now" can help. */
const TRY_NOW = ["saved", "waiting", "sending", "later", "full", "notHere"] as const;
const stopped = (s: CloudState) => s.state === "blocked" && s.asked === true ? undefined : STOPPED[s.state];

function useCloudState(client: VaultClient, on: boolean, ms: number, ask: number | null) {
  const [state, setState] = useState<CloudState | null>(null), alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  const look = useCallback(async (act?: "check") => { const r = await client.call("cloudState", act ? { act } : {}).catch(() => null); if (r && alive.current) setState(r); }, [client]);
  usePoll(() => look("check"), ask ?? ASK_MS, on && ask !== null); usePoll(() => look(), state?.checking || state?.state === "sending" ? SENDING_MS : ms, on);
  return { state, setState, look };
}

export function CloudSettings({ client, busy, operation, setMessage }: { client: VaultClient; busy: boolean; operation: Operation; setMessage: (m: string) => void }) {
  useLocale();
  const { state: s, setState, look } = useCloudState(client, true, LOOK_MS, ASK_MS), [typed, setTyped] = useState("");
  // The copy changed on the server (this computer sent one): ask when it was saved and how large it is.
  const before = useRef<CloudState["state"] | null>(null); useEffect(() => { if (s && s.state === "saved" && before.current !== null && before.current !== "saved") void look("check"); before.current = s?.state ?? null; }, [s, look]);
  if (!s) return <Card headingId="cloudset-heading" title={t("cloudset.title")} description={t("cloudset.body")}><p role="status">{t("cloudset.loading")}</p></Card>;

  const word = t("cloudset.delete.word"), bad = stopped(s), calm = CALM[s.state], act = (work: () => Promise<CloudState>, done?: string) => void operation(async () => { setState(await work()); if (done) setMessage(done); });
  const size = (bytes: number) => t("cloud.size", { size: fmt.int(Math.max(1, Math.round(bytes / 1_000_000))) }), may = s.allowed && s.asked !== false;
  return <>
    <Card headingId="cloudset-heading" title={t("cloudset.title")} description={t("cloudset.body")} data-testid="cloud-settings" data-state={s.state} data-on={s.on}>
      <div className={ui.stack}>
        {bad ? <Notice tone="warn" data-testid="cloudset-state">{t(bad)}</Notice>
          : <p role="status" data-testid="cloudset-state">{s.state === "sending" ? t("cloudset.state.sending", { percent: fmt.percent(s.total ? Math.floor(100 * s.done / s.total) : 0) }) : s.state === "blocked" ? t("cloudset.team.soonOn") : calm && t(calm)}</p>}
        {s.copy ? <p data-testid="cloudset-copy" data-here={s.copy.here}>{t(s.copy.here ? "cloudset.copy.here" : "cloudset.copy.other", { when: fmt.dateTime(s.copy.savedAt), size: size(s.copy.bytes) })}</p>
          : <p data-testid="cloudset-copy">{t(s.checking || s.known === "none" ? "cloudset.copy.asking" : s.known === "ok" ? "cloudset.copy.none" : s.known === "later" ? "cloud.tryLater" : s.known === "signin" ? "cloudset.copy.signin" : "cloudset.copy.off")}</p>}
        {!s.on && s.copy && <Notice tone="warn" data-testid="cloudset-apart">{t(s.copy.here ? "cloudset.off.old" : "cloudset.off.apart")}</Notice>}
        {s.oldKey && s.copy && <p data-testid="cloudset-oldkey">{t(s.on ? "cloudset.oldKey.on" : "cloudset.oldKey.off")}</p>}
        {!s.on && !may && <p data-testid="cloudset-ask">{t(s.asked ? "cloudset.team.soonOn" : s.owner && s.team ? "cloudset.allowFirst" : "cloud.askOwner")}</p>}
        <p className={ui.row}>
          {(!s.on || s.state === "deleted") && <Button variant="primary" disabled={busy || !may} data-testid="cloudset-on" onClick={() => act(() => client.call("cloudSet", { on: true }), msg("cloudset.turnedOn"))}>{t(s.on ? "cloudset.startAgain" : "cloudset.turnOn")}</Button>}
          {(TRY_NOW as readonly string[]).includes(s.state) && <Button disabled={busy || s.state === "sending"} data-testid="cloudset-now" onClick={() => act(async () => { const next = await client.call("cloudSend", {}); if (next.state === "saved") setMessage(msg("cloudset.nothingNew")); return next; })}>{t("cloudset.now")}</Button>}
          {s.on && <Button disabled={busy} data-testid="cloudset-off" onClick={() => act(() => client.call("cloudSet", { on: false }), msg("cloudset.turnedOff"))}>{t("cloudset.turnOff")}</Button>}
        </p>
        <details data-testid="cloudset-delete"><summary>{t("cloudset.delete.title")}</summary><div className={ui.stack}><p>{t("cloudset.delete.body")}</p>
          <Field label={t("cloud.keepWord", { word })}><input value={typed} autoComplete="off" data-testid="cloudset-delete-word" onChange={e => setTyped(e.target.value)}/></Field>
          <p><Button variant="danger" disabled={busy || typed.trim().toLocaleUpperCase() !== word.toLocaleUpperCase()} data-testid="cloudset-delete-go" onClick={() => { setTyped(""); act(() => client.call("cloudDelete", {}), msg("cloudset.deleted")); }}>{t("cloudset.delete.go")}</Button></p></div></details>
      </div>
    </Card>
    {s.team && <Card headingId="cloudteam-heading" title={t("cloudset.team.title")} description={t("cloudset.team.body")} data-testid="cloud-team" data-allowed={s.allowed} data-asked={String(s.asked)}>
      <p role="status">{t(s.asked === true ? "cloudset.team.soonOn" : s.asked === false ? "cloudset.team.soonOff" : s.allowed ? "cloudset.team.on" : "cloudset.team.off")}{!s.owner && <> {t("cloudset.team.ownerChooses")}</>}</p>
      {s.owner && <p><Button disabled={busy} variant={may || s.asked ? "secondary" : "primary"} data-testid="cloud-allow" onClick={() => { const allowed = !(s.asked ?? s.allowed); act(() => client.call("cloudAllow", { allowed })); }}>{t((s.asked ?? s.allowed) ? "cloudset.team.stop" : "cloudset.team.allow")}</Button></p>}
    </Card>}
  </>;
}

/** On every page: the person counts on a copy that is not being updated any more. */
export function CloudStopped({ client, page, busy, operation }: { client: VaultClient; page: string; busy: boolean; operation: Operation }) {
  useLocale(); const { state: s, setState } = useCloudState(client, true, NOTICE_MS, null), why = s?.on ? stopped(s) : undefined;
  if (!s || !why || page === "settings-cloud") return null;
  return <Notice tone="warn" title={t("cloudset.stopped")} data-testid="cloud-stopped" data-state={s.state} actions={<>
    {s.state === "blocked" && s.owner && <Button size="sm" variant="primary" disabled={busy} data-testid="cloud-stopped-allow" onClick={() => void operation(async () => { setState(await client.call("cloudAllow", { allowed: true })); })}>{t("cloudset.team.allow")}</Button>}
    <ButtonLink size="sm" href="#settings-cloud">{t("cloudset.open")}</ButtonLink></>}>{t(why)}</Notice>;
}
