"use client";
// Sharing programme PR 4.5: one computer writes at a time. When the person's other computer saved a newer copy, this says so on every page and brings
// it here. The worker refuses changes until then (behindGuard) and does the work (cloudNewer, cloudFile, cloudTake, cloudKeep). The passphrase goes
// straight to it and is cleared from the page.
import { useCallback, useEffect, useRef, useState } from "react";
import type { VaultClient } from "@/lib/vault/client";
import type { CloudNewer, VaultStatus } from "@/lib/vault/protocol";
import { fmt, msg, t, type MessageKey } from "@/lib/i18n";
import { Button, Checkbox, Field, Notice, PassphraseInput } from "@/components/ui/ui";
import ui from "@/components/ui/ui.module.css";
import { usePoll } from "./TeamAccess";
import { download } from "./PricingView";

/** The server is asked this often; what this computer knows already is looked at more often. */
const ASK_MS = 300_000, LOOK_MS = 10_000, PROGRESS_MS = 1_000;
const PROBLEM: Partial<Record<CloudNewer["state"], MessageKey>> = { later: "cloud.later", stopped: "cloud.stopped", damaged: "cloud.damaged", signin: "cloud.signin" };
type Props = { client: VaultClient; unlocked: boolean;
  /** The licence is in: only then can the server be asked. */
  ready: boolean; busy: boolean; operation: (work: () => Promise<void>) => Promise<void>; onStatus: (s: VaultStatus) => void; setMessage: (m: string) => void };

export function NewerCopy({ client, unlocked, ready: licensed, busy, operation, onStatus, setMessage }: Props) {
  const [n, setN] = useState<CloudNewer>({ state: "none", checking: false }), [kept, setKept] = useState<string | null>(null), [filed, setFiled] = useState<string | null>(null), [passphrase, setPassphrase] = useState(""), [typed, setTyped] = useState("");
  const alive = useRef(true); useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  const look = useCallback(async (act?: "check" | "start" | "stop") => { const r = await client.call("cloudNewer", act ? { act } : {}).catch(() => null); if (r && alive.current) setN(r); }, [client]);
  usePoll(() => look("check"), ASK_MS, licensed); usePoll(() => look(), n.checking || n.state === "fetching" ? PROGRESS_MS : LOOK_MS, true);
  if (n.state === "none") return null;
  const when = fmt.dateTime(n.savedAt);
  if (!unlocked) return <Notice tone="warn" data-testid="newer-copy" data-state="locked">{t("cloud.newerLocked", { when })}</Notice>;

  const word = t("backup.replace.word"), problem = PROBLEM[n.state];
  const file = () => void operation(async () => { const unsent = n.unsent, r = await client.call("cloudFile", {}); download(r.name, r.blob); setFiled(unsent); });
  const take = () => { const secret = passphrase; setPassphrase(""); void operation(async () => {
    const s = await client.call("cloudTake", { unsent: kept, ...(n.passphrase ? { passphrase: secret } : {}) }); onStatus(s); setMessage(msg(n.passphrase ? "cloud.takenPassphrase" : "cloud.taken")); setKept(null); setFiled(null); await look("check"); }); };
  const keep = () => { setTyped(""); void operation(async () => { setN(await client.call("cloudKeep", {})); onStatus(await client.call("status", {})); }); };
  const ready = (n.unsent === null || kept === n.unsent) && (!n.passphrase || passphrase.length >= 12);
  return <Notice tone="warn" title={t("cloud.newerTitle")} data-testid="newer-copy" data-state={n.state}><div className={ui.stack}>
    <p>{t("cloud.newerBody", { when })}</p>
    {n.state === "fetching" ? <><p role="status" data-testid="newer-progress">{t("cloud.progress", { percent: fmt.percent(n.total ? Math.floor(100 * n.done / n.total) : 0) })}</p><p><Button size="sm" data-testid="newer-stop" onClick={() => void look("stop")}>{t("cloud.cancel")}</Button></p></>
      : n.state === "ready" ? <form className={ui.stack} autoComplete="off" onSubmit={e => { e.preventDefault(); if (ready) take(); }}>
        {n.unsent !== null && <><p data-testid="newer-unsent">{t("cloud.newerUnsent")} {n.passphrase && t("cloud.newerUnsentOld")}</p>
          <p><Button type="button" size="sm" icon="download" disabled={busy} data-testid="newer-file" onClick={file}>{t("cloud.keepFile")}</Button></p>
          {filed === n.unsent && <Checkbox data-testid="newer-kept" label={t("cloud.kept")} checked={kept === n.unsent} disabled={busy} onChange={e => setKept(e.target.checked ? n.unsent : null)}/>}</>}
        {n.passphrase && <Field label={t("cloud.newPassphrase")}><PassphraseInput showLabel={t("common.showPassphrase")} minLength={12} maxLength={256} required autoComplete="current-password" data-testid="newer-passphrase" value={passphrase} onChange={e => setPassphrase(e.target.value)} disabled={busy}/></Field>}
        <p><Button type="submit" variant="primary" disabled={busy || !ready} data-testid="newer-take">{t("cloud.take")}</Button></p>
      </form> : <>
        {n.state === "full" ? <p role="alert" data-testid="newer-problem">{t("cloud.full", { size: t("cloud.size", { size: fmt.int(Math.max(1, Math.round(n.bytes * 2 / 1_000_000))) }) })}</p> : problem && <p role="alert" data-testid="newer-problem">{t(problem)}</p>}
        <p><Button variant="primary" icon="download" disabled={busy} data-testid="newer-download" onClick={() => void look("start")}>{t(n.state === "later" || n.state === "stopped" ? "cloud.goOn" : "cloud.download")}</Button></p>
        {n.state === "damaged" && <details data-testid="newer-damaged"><summary>{t("cloud.keepTitle")}</summary><p>{t("cloud.keepBody")}</p>
          <Field label={t("cloud.keepWord", { word })}><input value={typed} autoComplete="off" data-testid="newer-keep-word" onChange={e => setTyped(e.target.value)}/></Field>
          <p><Button variant="danger" disabled={busy || typed.trim().toLocaleUpperCase() !== word.toLocaleUpperCase()} data-testid="newer-keep" onClick={keep}>{t("cloud.keep")}</Button></p></details>}
      </>}
  </div></Notice>;
}
