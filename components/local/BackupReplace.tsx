"use client";
// Settings › Security › Restore from a backup file (10 Dec 2026 team test). Restore used to be offered only before a vault
// existed. Here it replaces an unlocked vault, behind three guards: a safety copy of the current vault is downloaded first,
// the backup's own passphrase is required, and a word is typed to confirm. The worker (`backupReplace`) authenticates the
// backup before it touches anything and leaves the current vault in place when the backup cannot be used.
import { useState } from "react";
import { Button, Checkbox, Field, Notice, PassphraseInput } from "@/components/ui/ui";
import type { VaultClient } from "@/lib/vault/client";
import type { VaultStatus } from "@/lib/vault/protocol";
import { download } from "./PricingView";
import { fmt, msg, say, t } from "@/lib/i18n";
import styles from "./vault.module.css";

export function BackupReplace({ client, busy, operation, onStatus }: {
  client: VaultClient; busy: boolean; operation: (f: () => Promise<void>) => Promise<void>; onStatus: (s: VaultStatus) => void;
}) {
  const [file, setFile] = useState<File | null>(null), [secret, setSecret] = useState(""), [typed, setTyped] = useState("");
  const [generation,setGeneration]=useState("");
  const [copied, setCopied] = useState(false), [note, setNote] = useState(""), [round, setRound] = useState(0);
  const word = t("backup.replace.word");
  const ready = !!generation && copied && !!file && secret.length > 0 && typed.trim().toLocaleUpperCase() === word.toLocaleUpperCase();
  const safetyCopy = () => void operation(async () => {
    setCopied(false); setGeneration(""); setNote("");
    const r = await client.call("backupExport", {});
    download(r.name, r.blob); setGeneration(r.generation); setNote(msg("backup.replace.copied"));
  });
  const replace = () => {
    const passphrase = secret, chosen = file!;
    setSecret("");
    void operation(async () => {
      const r = await client.call("backupReplace", { file: chosen, passphrase, generation });
      onStatus(r.status); setGeneration(""); setFile(null); setTyped(""); setCopied(false); setRound(n => n + 1);
      setNote(msg("backup.replace.done", {
        beforeLines: fmt.int(r.before.lines), beforeProducts: fmt.int(r.before.products), beforeCustomers: fmt.int(r.before.customers),
        afterLines: fmt.int(r.after.lines), afterProducts: fmt.int(r.after.products), afterCustomers: fmt.int(r.after.customers),
      }));
    });
  };
  return <section aria-labelledby="backup-replace-heading" data-testid="backup-replace">
    <h3 id="backup-replace-heading">{t("backup.replace.heading")}</h3>
    <p>{t("backup.replace.intro")}</p>
    <p>{t("backup.replace.step1")}</p>
    <p><Button disabled={busy} data-testid="backup-replace-safety" onClick={safetyCopy}>{t("backup.replace.safetyCopy")}</Button></p>
    {generation && <Checkbox data-testid="backup-safety-confirm" label={t("backup.download.confirm")} checked={copied} disabled={busy} onChange={e=>setCopied(e.target.checked)}/>}
    <p>{t("backup.replace.step2")}</p>
    <Field label={t("backup.encryptedBackupFile")}><input key={round} type="file" accept=".enc" data-testid="backup-replace-file" onChange={e => setFile(e.target.files?.[0] ?? null)} /></Field>
    <Field label={t("backup.backupPassphrase")}><PassphraseInput showLabel={t("common.showPassphrase")} autoComplete="off" value={secret} onChange={e => setSecret(e.target.value)} /></Field>
    <Field label={t("backup.replace.confirmLabel", { word })}><input value={typed} autoComplete="off" data-testid="backup-replace-word" onChange={e => setTyped(e.target.value)} /></Field>
    <Notice tone="warn">{t("backup.replace.sharing")}</Notice>
    <p><Button variant="primary" disabled={busy || !ready} data-testid="backup-replace-go" onClick={replace}>{t("backup.replace.go")}</Button></p>
    {note && <p role="status" data-testid="backup-replace-note" className={styles.muted}>{say(note)}</p>}
  </section>;
}
