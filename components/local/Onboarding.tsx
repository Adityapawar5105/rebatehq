"use client";
// UI audit L03 (4 Dec 2026): trust, onboarding and recovery. Signing in, opening the vault and restoring it use three
// different things; the create screen names them as three steps instead of a paragraph, and Home asks for a first
// backup once real data is in the vault (a recovery check after the first import).
import { useEffect, useState } from "react";
import type { VaultClient } from "@/lib/vault/client";
import { fmt, t } from "@/lib/i18n";
import { Icon, type IconName } from "@/components/ui/Icon";
import { ButtonLink, Notice } from "@/components/ui/ui";
import sh from "./shell.module.css";

const STEPS: { icon: IconName; title: "onboard.account" | "onboard.vault" | "onboard.backup"; body: "onboard.accountBody" | "onboard.vaultBody" | "onboard.backupBody" }[] = [
  { icon: "users", title: "onboard.account", body: "onboard.accountBody" },
  { icon: "key", title: "onboard.vault", body: "onboard.vaultBody" },
  { icon: "download", title: "onboard.backup", body: "onboard.backupBody" },
];

/** The three things that keep a vault safe, shown where it is created. */
export function OnboardingSteps() {
  return <div className={sh.onboard} data-testid="onboarding-steps">
    <p className={sh.onboardTitle}>{t("onboard.title")}</p>
    <ol>{STEPS.map((s, i) => <li key={s.title}><span className={sh.onboardMark} aria-hidden="true"><Icon name={s.icon} size={16}/></span>
      <span><strong>{t("onboard.step", { n: i + 1, name: t(s.title) })}</strong><span>{t(s.body)}</span></span></li>)}</ol>
  </div>;
}

/**
 * Home: once the vault holds the person's own data (invoice lines, purchases or supplier claims), say how to recover it when no
 * backup was ever made, and again when the last one is older than the Pricing Owner's backup interval (pilot plan item 1).
 */
export function RecoveryCheck({ client, version }: { client: VaultClient; version: string }) {
  const [state, setState] = useState<{ last: string | null; days: number; accessPaused:boolean; failed: boolean } | null>(null);
  useEffect(() => { let on = true; void client.call("backupStatus", {}).then(b => { if (on) setState(b.reminder || b.error ? { last: b.last, days: b.days, accessPaused:b.accessPaused, failed: !!b.error } : null); }).catch(() => undefined); return () => { on = false; }; }, [client, version]);
  if (!state) return null;
  if (state.failed||state.accessPaused) return <Notice role="status" tone="warn" actions={<ButtonLink href="#settings-backup">{t("recover.action")}</ButtonLink>}>{t(state.accessPaused?"backup.reconnect":"backup.theLastFolderBackup")}</Notice>;
  return <Notice tone="warn" data-testid="recovery-check" data-state={state.last ? "stale" : "never"} actions={<ButtonLink size="sm" variant="primary" icon="download" href="#settings-backup">{t(state.last ? "recover.actionStale" : "recover.action")}</ButtonLink>}>
    <strong>{t("recover.title")}</strong> {state.last ? t("recover.stale", { date: fmt.date(state.last), days: fmt.int(state.days) }) : t("recover.body")}
  </Notice>;
}
