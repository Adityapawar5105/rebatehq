"use client";
// Team sharing S3 (SHARING_DESIGN.md section 6): on a receiving seat, the sections that hold shared data say who shares
// it, which version arrived and when, and that it is read-only here (the worker refuses the write, lib/sharing/governed.ts).
// A relay copy is stale when this device has not synced for a week, not when the publisher had nothing new to send.
import { useEffect, useState } from "react";
import type { VaultClient } from "@/lib/vault/client";
import type { Results } from "@/lib/vault/protocol";
import { WhatChanged } from "./LiveUpdate";
import { usePoll } from "./TeamAccess";
import { fmt, t, type MessageKey } from "@/lib/i18n";
import { Button, Notice } from "@/components/ui/ui";
import { STALE_DAYS, daysSince } from "@/lib/sharing/stale";

type Book = { pack: string; version: string; publisher: string; receivedAt: string; via: string };
type State = { changes: Results["shareState"]["changes"]; books: Book[]; receiving: boolean; lastSyncedAt: string | null; awaited: { pack: string; name: string }[] };

export function SharedBanner({ client, packs, version }: { client: VaultClient; packs: readonly string[]; version: string }) {
  const [state, setState] = useState<State | null>(null);
  useEffect(() => { let on = true; void client.call("shareState", {}).then(s => { if (on) setState(s); }).catch(() => { if (on) setState(null); }); return () => { on = false; }; }, [client, version]);
  // PR 3.4: when nobody who sends the data has RebateHQ open, the page says when new changes will come.
  const [closed, setClosed] = useState<Results["senderState"]>(null);
  usePoll(async () => { try { setClosed(await client.call("senderState", {})); } catch { setClosed(null); } }, 60_000, !!state?.receiving);
  const [asking, setAsking] = useState(false);
  const sync = async () => { setAsking(true); try { await client.call("relaySync", {}); setState(await client.call("shareState", {})); } catch { /* the banner stays: it still says how old the data is */ } setAsking(false); };
  if (!state?.receiving) return null;
  const books = state.books.filter(b => b.via === "relay" && packs.includes(b.pack));
  // PR 1.4: a copy that failed its checks is asked for again by itself; the page says who it is coming from.
  const awaited = state.awaited.filter(a => packs.includes(a.pack)), again = awaited.length > 0 && <p data-testid="shared-banner-awaited">{t("share.banner.awaited", { name: awaited[0].name, packs: awaited.map(a => t(`share.pack.${a.pack}` as MessageKey)).join(", ") })}</p>;
  if (!books.length) return again ? <Notice tone="warn" data-testid="shared-banner">{again}</Notice> : null;
  const names = [...new Set(books.map(b => b.publisher))].join(", "), newest = books.reduce((m, b) => b.receivedAt > m ? b.receivedAt : m, books[0].receivedAt);
  const age = daysSince(state.lastSyncedAt), stale = !!state.lastSyncedAt && age > STALE_DAYS;
  return <Notice tone={stale ? "warn" : "info"} title={t("share.banner.title", { name: names })} data-testid="shared-banner">
    <p>{books.map(b => t("share.banner.pack", { pack: t(`share.pack.${b.pack}` as MessageKey), version: b.version })).join(" · ")} · {t("share.banner.received", { date: fmt.date(newest) })}</p>
    <p>{t("share.banner.body")}</p>
    <WhatChanged changes={state.changes} packs={books.map(b => b.pack)}/>
    {closed && <p data-testid="shared-banner-closed">{t("share.banner.closed", { name: closed.name, date: fmt.dateTime(closed.at) })}</p>}
    {again}
    {stale && <p data-testid="shared-banner-stale">{t("share.banner.stale", { count: age })}{" "}<Button size="sm" disabled={asking} data-testid="shared-banner-sync" onClick={() => void sync()}>{t("relay.syncInbox")}</Button></p>}
  </Notice>;
}
