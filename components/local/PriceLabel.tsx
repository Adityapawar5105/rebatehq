"use client";
// Sharing programme PR 5.4 (24 Dec 2026): "Prices updated 3 minutes ago by Priya", on Pricing and Quotes. It says when somebody last changed a
// price, not when a copy was last sent: prices are also sent again when access is renewed, and nothing changed then.
import { useEffect, useState } from "react";
import type { VaultClient } from "@/lib/vault/client";
import type { Results } from "@/lib/vault/protocol";
import { fmt, t } from "@/lib/i18n";
import styles from "./vault.module.css";

const TICK_MS = 30_000;

export function PriceLabel({ client, version }: { client: VaultClient; version: string }) {
  const [last, setLast] = useState<Results["shareState"]["prices"]>(null), [now, setNow] = useState(() => Date.now());
  useEffect(() => { let on = true; void client.call("shareState", {}).then(s => { if (on) { setLast(s.prices); setNow(Date.now()); } }).catch(() => undefined); return () => { on = false; }; }, [client, version]);
  useEffect(() => { const id = setInterval(() => { if (!document.hidden) setNow(Date.now()); }, TICK_MS), shown = () => setNow(Date.now()); document.addEventListener("visibilitychange", shown); return () => { clearInterval(id); document.removeEventListener("visibilitychange", shown); }; }, []);
  if (!last) return null;
  const ago = fmt.ago(last.at, now), when = ago ?? fmt.date(last.at);
  // Not a live region: the notice about a colleague's change (LiveUpdate) is what a screen reader announces.
  return <p className={styles.muted} data-testid="price-label" title={fmt.dateTime(last.at)}>{last.you ? t(ago ? "prices.agoYou" : "prices.onYou", { when }) : <>{t(ago ? "prices.ago" : "prices.on", { when, name: last.name })}</>}</p>;
}
