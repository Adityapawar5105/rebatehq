"use client";
// Sharing programme PR 5.4 (24 Dec 2026): "Prices updated 3 minutes ago by Priya", on Pricing and Quotes. It says when somebody last changed a
// price, not when a copy was last sent: prices are also sent again when access is renewed, and nothing changed then.
import { useEffect, useState } from "react";
import type { VaultClient } from "@/lib/vault/client";
import type { Results } from "@/lib/vault/protocol";
import { fmt, t } from "@/lib/i18n";
import styles from "./vault.module.css";

const TICK_MS = 30_000;
/** The time of the last sync is saved every 15 minutes at most (QUIET_SAVE_MS), so a day without one is real. */
const BEHIND_MS = 86_400_000;

export function PriceLabel({ client, version }: { client: VaultClient; version: string }) {
  const [state, setState] = useState<Pick<Results["shareState"], "prices" | "lastSyncedAt"> | null>(null), [now, setNow] = useState(() => Date.now());
  useEffect(() => { let on = true; void client.call("shareState", {}).then(s => { if (on) { setState(s); setNow(Date.now()); } }).catch(() => undefined); return () => { on = false; }; }, [client, version]);
  useEffect(() => { const id = setInterval(() => { if (!document.hidden) setNow(Date.now()); }, TICK_MS), shown = () => setNow(Date.now()); document.addEventListener("visibilitychange", shown); return () => { clearInterval(id); document.removeEventListener("visibilitychange", shown); }; }, []);
  const last = state?.prices; if (!last) return null;
  const ago = fmt.ago(last.at, now), when = ago ?? fmt.date(last.at);
  // Not a live region: the notice about a colleague's change (LiveUpdate) is what a screen reader announces.
  return <p className={styles.muted} data-testid="price-label" title={fmt.dateTime(last.at)}>{last.you ? t(ago ? "prices.agoYou" : "prices.onYou", { when }) : <>{t(ago ? "prices.ago" : "prices.on", { when, name: last.name })}</>}
    {/* An older time then only says what this computer knows. */}
    {state.lastSyncedAt && now - Date.parse(state.lastSyncedAt) > BEHIND_MS && <><br/><span data-testid="price-label-behind">{t("prices.behind", { when: fmt.dateTime(state.lastSyncedAt) })}</span></>}</p>;
}
