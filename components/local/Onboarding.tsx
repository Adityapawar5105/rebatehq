"use client";
// UI audit L03 (4 Dec 2026): trust, onboarding and recovery. Signing in, opening the vault and restoring it use three
// different things; the create screen names them as three steps instead of a paragraph, and Home asks for a first
// backup once real data is in the vault (a recovery check after the first import).
import { useEffect, useState } from "react";
import type { VaultClient } from "@/lib/vault/client";
import { t } from "@/lib/i18n";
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

/** Home: once the vault holds the person's own data and no backup was ever made, say how to recover it. */
export function RecoveryCheck({ client, version }: { client: VaultClient; version: string }) {
  const [missing, setMissing] = useState(false);
  useEffect(() => { let on = true; void client.call("backupStatus", {}).then(b => { if (on) setMissing(!b.last); }).catch(() => undefined); return () => { on = false; }; }, [client, version]);
  if (!missing) return null;
  return <Notice tone="warn" data-testid="recovery-check" actions={<ButtonLink size="sm" variant="primary" icon="download" href="#settings-security">{t("recover.action")}</ButtonLink>}>
    <strong>{t("recover.title")}</strong> {t("recover.body")}
  </Notice>;
}
