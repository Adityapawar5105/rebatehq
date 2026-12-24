"use client";
// Recovery (audit B-3, 20 Nov 2026): "Start again on this device" for a forgotten passphrase, on the unlock card, and
// "Change passphrase" in Settings. Passphrases go straight to the vault worker and are cleared from the page after use.
import { useEffect, useState } from "react";
import type { VaultClient } from "@/lib/vault/client";
import type { VaultStatus } from "@/lib/vault/protocol";
import { fmt, msg, t } from "@/lib/i18n";
import { Button, Card, Field, PassphraseInput, Notice } from "@/components/ui/ui";
import { confirmsCode, groupedCode, newRecoveryCode, normalizeCode } from "@/lib/recovery-code";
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
    void operation(async () => { onStatus(await client.call("passphraseChange", secrets));
      // PR 4.6: a cloud copy from before opens with the earlier one until it is replaced or deleted; someone who changes a passphrase that others know has to hear that here.
      const cloud = await client.call("cloudState", {}).catch(() => null); setMessage(msg(!cloud?.oldKey ? "passphrase.done" : cloud.on ? "passphrase.doneCloudOn" : "passphrase.doneCloudOff")); });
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
/** PR 2.3: the code, once, with three ways to keep it and the check that it was kept. Used when a vault is made and when a code is replaced. */
export function RecoveryCode({ code, typed, onTyped, busy }: { code: string; typed: string; onTyped: (v: string) => void; busy: boolean }) {
  const [copied, setCopied] = useState<"" | "yes" | "no">("");
  const wrong = normalizeCode(typed).length >= 4 && !confirmsCode(code, typed);
  const download = () => {
    const url = URL.createObjectURL(new Blob([t("recovery.file", { code: groupedCode(code), date: fmt.date(new Date().toISOString()) }) + "\n"], { type: "text/plain" })), a = document.createElement("a");
    a.href = url; a.download = "rebatehq-recovery-code.txt"; a.click(); setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  // Only the code is printed: the rest of the page is hidden while body carries this mark (app/globals.css).
  const print = () => { document.body.dataset.printOnly = "recovery"; try { window.print(); } finally { delete document.body.dataset.printOnly; } };
  return <div role="group" aria-label={t("recovery.title")}>
    <p>{t("recovery.save")}</p>
    <div className="print-only-recovery"><p><strong>{t("app.name")} · {t("recovery.title")}</strong></p><code translate="no" style={{ overflowWrap: "anywhere", userSelect: "all" }} data-testid="recovery-secret">{groupedCode(code)}</code></div>
    <div className={styles.row}>
      <Button size="sm" icon="download" disabled={busy || !code} onClick={download} data-testid="recovery-download">{t("recovery.download")}</Button>
      <Button size="sm" disabled={busy || !code} onClick={print} data-testid="recovery-print">{t("recovery.print")}</Button>
      <Button size="sm" disabled={busy || !code} onClick={() => void navigator.clipboard.writeText(groupedCode(code)).then(() => setCopied("yes"), () => setCopied("no"))} data-testid="recovery-copy">{t("recovery.copy")}</Button>
    </div>
    <p role="status">{copied === "yes" ? t("recovery.copied") : copied === "no" ? t("recovery.notCopied") : ""}</p>
    <Field label={t("recovery.repeat")} hint={wrong ? <span role="alert">{t("recovery.repeatWrong")}</span> : undefined}><input type="text" autoComplete="off" autoCapitalize="characters" spellCheck={false} maxLength={9} required disabled={busy} data-testid="recovery-confirm" value={typed} onChange={e => onTyped(e.target.value)}/></Field>
  </div>;
}

/** Home, for anyone whose vault has no active code: an older vault, or one whose passphrase was changed or recovered. */
export function RecoveryNeeded(props: Props) {
  const [open, setOpen] = useState(false);
  return <Notice tone="warn" title={t("recover.setupTitle")} data-testid="setup-recovery" actions={open ? undefined : <Button size="sm" variant="primary" icon="key" onClick={() => setOpen(true)} data-testid="setup-recovery-open">{t("recover.setupLink")}</Button>}>
    <p>{t("recover.setupReminder")}</p>
    {open && <Enroll {...props} start/>}
  </Notice>;
}

function Enroll({ enabled, start, client, busy, operation, onStatus, setMessage }: Props & {enabled?: boolean; /** Show a code at once: the person has just asked for one. */ start?: boolean}) {
  const [code, show] = useState(() => start ? newRecoveryCode() : ""), [saved, confirm] = useState(""), [current, setCurrent] = useState("");
  const clear = () => { show(""); confirm(""); setCurrent(""); };
  useEffect(() => {
    if (!code) return;
    const timer = setTimeout(clear, 300_000);
    return () => clearTimeout(timer);
  }, [code]);
  const generate = () => show(newRecoveryCode());
  const ready = !busy && confirmsCode(code, saved) && current.length >= 12;
  return <section data-testid="recovery-enroll">
    {!start && <><h3>{t("recovery.title")}</h3>
    <p>{t(enabled ? "recovery.enabled" : "recovery.disabled")}</p></>}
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
        <RecoveryCode code={code} typed={saved} onTyped={confirm} busy={busy}/>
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
  const ready = verified && !busy && (!backup || !!file) && /^[A-F0-9]{40}$/.test(normalizeCode(code)) && next.length >= 12 && next === again;
  return <>
    <p>{t("shell.reset.help")}</p>
    <a href="/login?mode=recovery">{t("recovery.verify")}</a>
    {verified ? <form autoComplete="off" onSubmit={e => {
      e.preventDefault();
      if (!ready || Date.now() >= verifiedUntil) { if (Date.now() >= verifiedUntil) setVerified(false); return; }
      const request = {recover:true as const, code:normalizeCode(code), next, file};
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
    <p data-testid="recovery-no-code">{t("recovery.noCode")}</p>
  </>;
}
