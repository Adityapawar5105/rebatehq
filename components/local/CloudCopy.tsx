"use client";
// Sharing programme PR 4.4: a computer that has no vault yet offers the person's own cloud copy, before it offers to make an empty one. Shown only
// where the server has cloud copies switched on. The worker does the work (cloudLook, cloudFetch, cloudOpen in lib/vault/service.ts); passphrase
// and recovery code go straight to it and are cleared from the page.
import { useCallback, useEffect, useRef, useState } from "react";
import type { VaultClient } from "@/lib/vault/client";
import type { CloudFetched, CloudLook, VaultStatus } from "@/lib/vault/protocol";
import { fmt, msg, t, type MessageKey } from "@/lib/i18n";
import { AppLink } from "@/components/ui/AppLink";
import { Button, Field, Notice, PassphraseInput } from "@/components/ui/ui";
import { normalizeCode } from "@/lib/recovery-code";
import { usePoll } from "./TeamAccess";
import styles from "./vault.module.css";

type Props = { client: VaultClient; busy: boolean; operation: (work: () => Promise<void>) => Promise<void>; onStatus: (s: VaultStatus) => void; setMessage: (m: string) => void;
  /** The licence is in, and this computer may ask. */
  ready: boolean;
  /** An Owner still has to approve this computer. */
  awaiting: boolean; owner: boolean;
  /** Until when this sign-in is fresh enough for the recovery code; also what a new computer id needs. */
  verifiedUntil: number;
  /** The person came here because they forgot the passphrase. */
  guided: boolean;
  /** There is a copy to open, so the form for an empty vault steps back. */
  onFound: (found: boolean) => void };
const megabytes = (bytes: number) => t("cloud.size", { size: fmt.int(Math.max(1, Math.round(bytes / 1_000_000))) });
const PROBLEM: Partial<Record<CloudFetched["state"], MessageKey>> = { later: "cloud.later", damaged: "cloud.damaged", stopped: "cloud.stopped" };

export function CloudCopy({ client, busy, operation, onStatus, setMessage, ready, awaiting, owner, verifiedUntil, guided, onFound }: Props) {
  const [look, setLook] = useState<CloudLook | null>(null), [fetched, setFetched] = useState<CloudFetched["state"] | null>(null);
  const [withCode, setWithCode] = useState(guided), [passphrase, setPassphrase] = useState(""), [code, setCode] = useState(""), [next, setNext] = useState(""), [again, setAgain] = useState("");
  // The shell draws this again with every keystroke and every piece that arrives; only a new client or a button asks the server again.
  const found = useRef(onFound); found.current = onFound;
  const ask = useCallback(async () => { const l = await client.call("cloudLook", {}).catch((): CloudLook => ({ state: "later" })); setLook(l); found.current(l.state === "copy"); }, [client]);
  useEffect(() => { if (ready) void ask(); }, [ready, ask]);
  // Without a vault nothing else asks whether the approval has come.
  usePoll(async () => { await client.recheckLicence().then(onStatus).catch(() => undefined); }, 20_000, awaiting);
  const [verified, setVerified] = useState(false);
  useEffect(() => { const left = verifiedUntil - Date.now(); setVerified(left > 0); if (left <= 0 || verifiedUntil === Number.MAX_SAFE_INTEGER) return; const timer = setTimeout(() => setVerified(false), left); return () => clearTimeout(timer); }, [verifiedUntil]);

  if (awaiting) return <Notice tone="info" title={t("cloud.waitTitle")} data-testid="cloud-waiting"><p>{t("cloud.waitBody")}</p>{owner && <p>{t("cloud.waitOwner")} <AppLink href="/account/licence">{t("cloud.waitOwnerLink")}</AppLink></p>}</Notice>;
  if (!ready || !look || look.state === "none") return null;
  if (look.state === "later") return <Notice tone="warn" data-testid="cloud-later" actions={<Button size="sm" disabled={busy} onClick={() => void ask()}>{t("cloud.again")}</Button>}>{t("cloud.lookLater")}</Notice>;
  if (look.state === "signin") return <Notice tone="warn" title={t("cloud.signinTitle")} data-testid="cloud-signin" actions={verified ? <Button size="sm" data-testid="cloud-new-device" disabled={busy} onClick={() => { client.newDevice(); location.reload(); }}>{t("cloud.askAgain")}</Button> : undefined}>{t(verified ? "cloud.signinAgain" : "cloud.signin")}</Notice>;

  if (look.state !== "copy") return null;
  const download = () => void operation(async () => {
    setFetched(null); const r = await client.call("cloudFetch", {});
    // The copy can be gone, or the access with it, since it was offered.
    if (r.state === "none" || r.state === "signin") await ask(); setFetched(r.state);
  });
  const codeReady = verified && /^[A-F0-9]{40}$/.test(normalizeCode(code)) && next.length >= 12 && next === again;
  const open = () => {
    const key = withCode ? { code: normalizeCode(code), next } : { passphrase }; setPassphrase(""); setCode(""); setNext(""); setAgain("");
    void operation(async () => { const s = await client.call("cloudOpen", key); onStatus(s); setMessage(msg("drill.done", { lines: fmt.int(s.lines), products: fmt.int(s.products), customers: fmt.int(s.customers) })); });
  };
  const when = fmt.dateTime(look.savedAt);
  return <section aria-labelledby="cloud-heading" data-testid="cloud-copy" data-state={fetched ?? "found"}>
    <h2 id="cloud-heading">{t("cloud.title")}</h2>
    {fetched !== "ready" ? <>
      <p data-testid="cloud-found">{t("cloud.found", { size: megabytes(look.bytes), when })}</p><p className={styles.small}>{t("cloud.body")}</p>
      {fetched === "full" && <Notice tone="bad" role="alert" data-testid="cloud-problem">{t("cloud.full", { size: megabytes(look.bytes * 2) })}</Notice>}
      {fetched && PROBLEM[fetched] && <Notice tone={fetched === "damaged" ? "bad" : "warn"} role="alert" data-testid="cloud-problem">{t(PROBLEM[fetched]!)}</Notice>}
      <Button variant="primary" size="lg" block icon="download" disabled={busy} data-testid="cloud-download" onClick={download}>{t(fetched === "later" || fetched === "stopped" ? "cloud.goOn" : "cloud.download")}</Button>
    </> : <form autoComplete="off" onSubmit={e => { e.preventDefault(); if (withCode ? codeReady : passphrase.length >= 12) open(); }}>
      <p role="status">{t(withCode ? "cloud.readyCode" : "cloud.ready")}</p>
      {!withCode ? <Field label={t("shell.passphrase")}><PassphraseInput showLabel={t("common.showPassphrase")} minLength={12} maxLength={256} required autoComplete="current-password" data-testid="cloud-passphrase" value={passphrase} onChange={e => setPassphrase(e.target.value)} disabled={busy}/></Field>
        : !verified ? <p data-testid="cloud-verify">{t("recovery.email")} <a href="/login?mode=recovery">{t("recovery.verify")}</a></p> : <>
          <Field label={t("recovery.title")}><input type="password" autoComplete="off" data-testid="cloud-code" value={code} onChange={e => setCode(e.target.value)} disabled={busy}/></Field>
          <Field label={t("passphrase.next")}><PassphraseInput showLabel={t("common.showPassphrase")} minLength={12} maxLength={256} required autoComplete="new-password" data-testid="cloud-next" value={next} onChange={e => setNext(e.target.value)} disabled={busy}/></Field>
          <Field label={t("passphrase.again")} hint={again && next !== again ? <span role="alert">{t("passphrase.mismatch")}</span> : undefined}><PassphraseInput showLabel={t("common.showPassphrase")} minLength={12} maxLength={256} required autoComplete="new-password" data-testid="cloud-again" value={again} onChange={e => setAgain(e.target.value)} disabled={busy}/></Field></>}
      <Button type="submit" variant="primary" size="lg" block icon="key" data-testid="cloud-open" disabled={busy || (withCode ? !codeReady : passphrase.length < 12)}>{t("cloud.open")}</Button>
      <Button type="button" variant="ghost" size="sm" data-testid="cloud-switch" disabled={busy} onClick={() => setWithCode(v => !v)}>{t(withCode ? "cloud.usePassphrase" : "shell.reset.link")}</Button>
    </form>}
  </section>;
}
