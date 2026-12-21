"use client";
// Recovery (audit B-3, 20 Nov 2026): "Start again on this device" for a forgotten passphrase, on the unlock card, and
// "Change passphrase" in Settings. Passphrases go straight to the vault worker and are cleared from the page after use.
import { useEffect, useState } from "react";
import type { VaultClient } from "@/lib/vault/client";
import type { VaultStatus } from "@/lib/vault/protocol";
import { fmt, msg, t } from "@/lib/i18n";
import { Button, Card, Field, PassphraseInput, Notice } from "@/components/ui/ui";
import styles from "./vault.module.css";

type Op = (work: () => Promise<void>) => Promise<void>;

/** Shown on the unlock card only. Deletes this device's copy of the vault after the workspace name is typed. */
export function StartAgain({ guided, verifiedUntil, client, workspace, busy, operation, onStatus, setMessage }: { guided?: boolean; client: VaultClient; verifiedUntil: number; workspace: string; busy: boolean; operation: Op; onStatus: (s: VaultStatus) => void; setMessage: (m: string) => void }) {
  const [open, setOpen] = useState(false), [typed, setTyped] = useState("");
  if (!open) return <>
    <Recover guided={guided} {...{verifiedUntil, client, busy, operation, onStatus, setMessage}}/>
    {!guided && <details>
      <summary>{t("shell.reset.title")}</summary>
      <Button variant="danger" data-testid="start-again-open" onClick={() => setOpen(true)}>{t("shell.reset.button")}</Button>
    </details>}
  </>;
  return <Notice tone="warn" title={t("shell.reset.title")} data-testid="start-again">
    <p>{t("shell.reset.body")}</p>
    <Field label={t("shell.reset.confirmLabel", { workspace })}><input value={typed} onChange={e => setTyped(e.target.value)} autoComplete="off" data-testid="start-again-confirm"/></Field>
    <div className={styles.row}>
      <Button variant="danger" disabled={busy || !workspace.trim() || typed !== workspace} data-testid="start-again-button" onClick={() => void operation(async () => { onStatus(await client.call("vaultReset", {})); setOpen(false); setTyped(""); setMessage(msg("shell.reset.done")); })}>{t("shell.reset.button")}</Button>
      <Button variant="ghost" onClick={() => { setOpen(false); setTyped(""); }}>{t("notes.cancel")}</Button>
    </div>
  </Notice>;
}

/** Settings: re-encrypt the vault under a new passphrase. */
export function PassphraseCard({ enabled, client, busy, operation, onStatus, setMessage }: { enabled?: boolean; client: VaultClient; busy: boolean; operation: Op; onStatus: (s: VaultStatus) => void; setMessage: (m: string) => void }) {
  const [current, setCurrent] = useState(""), [next, setNext] = useState(""), [again, setAgain] = useState(""), [error, setError] = useState("");
  const submit = () => {
    setError("");
    if (next !== again) { setError(msg("passphrase.mismatch")); return; }
    const secrets = { current, next }; setCurrent(""); setNext(""); setAgain("");
    void operation(async () => { onStatus(await client.call("passphraseChange", secrets)); setMessage(msg("passphrase.done")); });
  };
  return <Card headingId="passphrase-heading" title={t("passphrase.heading")} description={t("passphrase.body")} data-testid="passphrase-card">
    <form onSubmit={e => { e.preventDefault(); submit(); }}>
      <Field label={t("passphrase.current")}><PassphraseInput showLabel={t("common.showPassphrase")} autoComplete="current-password" minLength={12} maxLength={256} required value={current} onChange={e => setCurrent(e.target.value)} data-testid="passphrase-current"/></Field>
      <Field label={t("passphrase.next")}><PassphraseInput showLabel={t("common.showPassphrase")} autoComplete="new-password" minLength={12} maxLength={256} required value={next} onChange={e => setNext(e.target.value)} data-testid="passphrase-next"/></Field>
      <Field label={t("passphrase.again")}><PassphraseInput showLabel={t("common.showPassphrase")} autoComplete="new-password" minLength={12} maxLength={256} required value={again} onChange={e => setAgain(e.target.value)} data-testid="passphrase-again"/></Field>
      {error && <Notice tone="bad" role="alert">{error}</Notice>}
      <Button type="submit" variant="primary" icon="key" disabled={busy || !current || !next || !again} data-testid="passphrase-submit">{t("passphrase.button")}</Button>
    </form>
    <Enroll {...{enabled, client, busy, operation, onStatus, setMessage}}/>
  </Card>;
}

type Props = {
  client: VaultClient; busy: boolean; operation: Op;
  onStatus: (s: VaultStatus) => void; setMessage: (m: string) => void;
};
const normalize = (text: string) => text.replace(/[\s-]/g, "").toUpperCase();

function Enroll({ enabled, client, busy, operation, onStatus, setMessage }: Props & {enabled?: boolean}) {
  const [code, show] = useState(""), [saved, confirm] = useState(""), [current, setCurrent] = useState("");
  const clear = () => { show(""); confirm(""); setCurrent(""); };
  useEffect(() => {
    if (!code) return;
    const timer = setTimeout(clear, 300_000);
    return () => clearTimeout(timer);
  }, [code]);
  const generate = () => show(Array.from(crypto.getRandomValues(new Uint8Array(20)),
    byte => byte.toString(16).padStart(2, "0")).join("").toUpperCase());
  const ready = !busy && code && normalize(saved) === code && current.length >= 12;
  return <section data-testid="recovery-enroll">
    <h3>{t("recovery.title")}</h3>
    <p>{t(enabled ? "recovery.enabled" : "recovery.disabled")}</p>
    <p>{t("recovery.safety")}</p>
    {!code ? <Button disabled={busy} data-testid="recovery-generate" onClick={generate}>{t("recovery.generate")}</Button> :
      <form autoComplete="off" onSubmit={e => {
        e.preventDefault();
        if (!ready) return;
        const input = { current, next: current, enroll: code };
        clear();
        void operation(async () => {
          onStatus(await client.call("passphraseChange", input));
          setMessage(msg("recovery.enabled"));
        });
      }}>
        <p>{t("recovery.save")}</p>
        <code translate="no" style={{overflowWrap:"anywhere",userSelect:"all"}} data-testid="recovery-secret">{code.match(/.{5}/g)?.join("-")}</code>
        <Field label={t("recovery.repeat")}><input type="password" autoComplete="off" data-testid="recovery-confirm" value={saved} onChange={e=>confirm(e.target.value)}/></Field>
        <Field label={t("passphrase.current")}><input type="password" autoComplete="current-password" data-testid="recovery-current" value={current} onChange={e=>setCurrent(e.target.value)}/></Field>
        <Button variant="primary" type="submit" disabled={!ready} data-testid="recovery-enable">{t("recovery.activate")}</Button>
        <Button type="button" onClick={clear}>{t("notes.cancel")}</Button>
      </form>}
  </section>;
}

type RecoveryProps = Props & {verifiedUntil:number; guided?:boolean; backup?:boolean};

export function Recover(props: RecoveryProps) {
  const [expanded, setExpanded] = useState(!!props.guided);
  return <details open={expanded} data-testid="recovery-help" onToggle={e => setExpanded(e.currentTarget.open)}>
    <summary>{t("shell.reset.link")}</summary>
    {expanded && <RecoveryForm {...props}/>}
  </details>;
}

function RecoveryForm({ verifiedUntil, backup, client, busy, operation, onStatus, setMessage }: RecoveryProps) {
  const [code,setCode] = useState(""), [next,setNext] = useState(""), [again,setAgain] = useState("");
  const [file,setFile] = useState<File>(), [verified,setVerified] = useState(false);
  useEffect(() => {
    const remaining = verifiedUntil - Date.now();
    setVerified(remaining > 0);
    if (remaining <= 0 || verifiedUntil === Number.MAX_SAFE_INTEGER) return;
    const timer = setTimeout(() => { setVerified(false); setCode(""); setNext(""); setAgain(""); setFile(undefined); }, remaining);
    return () => clearTimeout(timer);
  }, [verifiedUntil]);
  const ready = verified && !busy && (!backup || !!file) && /^[A-F0-9]{40}$/.test(normalize(code)) && next.length >= 12 && next === again;
  return <>
    <p>{t("shell.reset.help")}</p>
    <a href="/login?mode=recovery">{t("recovery.verify")}</a>
    {verified ? <form autoComplete="off" onSubmit={e => {
      e.preventDefault();
      if (!ready || Date.now() >= verifiedUntil) { if (Date.now() >= verifiedUntil) setVerified(false); return; }
      const request = {recover:true as const, code:normalize(code), next, file};
      setCode(""); setNext(""); setAgain(""); setFile(undefined);
      void operation(async () => {
        const restored = await client.call("passphraseChange", request);
        onStatus(restored);
        setMessage(msg("drill.recovered",{lines:fmt.int(restored.lines),products:fmt.int(restored.products),customers:fmt.int(restored.customers)}));
      });
    }}>
      <p>{t("recovery.rotate")}</p>
      {backup && <Field label={t("backup.encryptedBackupFile")}><input type="file" accept=".enc" onChange={e=>setFile(e.target.files?.[0])}/></Field>}
      <Field label={t("recovery.title")}><input type="password" autoComplete="off" data-testid="recover-code" value={code} onChange={e=>setCode(e.target.value)}/></Field>
      <Field label={t("passphrase.next")}><input type="password" autoComplete="new-password" maxLength={256} data-testid="recover-next" value={next} onChange={e=>setNext(e.target.value)}/></Field>
      <Field label={t("passphrase.again")}><input type="password" autoComplete="new-password" maxLength={256} data-testid="recover-again" value={again} onChange={e=>setAgain(e.target.value)}/></Field>
      {again && next !== again && <Notice tone="bad" role="alert">{t("passphrase.mismatch")}</Notice>}
      <Button type="submit" variant="primary" disabled={!ready} data-testid="recover-submit">{t("recovery.submit")}</Button>
    </form> : <p>{t("recovery.email")}</p>}
  </>;
}
