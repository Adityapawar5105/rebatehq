"use client";
// Sharing programme PR 3.1: a short notice when a colleague's change arrives while RebateHQ is open: what, from whom, and what changed. The
// open page has already read the new data (useLiveReload). Cost is never named to a role without it: shareState leaves those packs out.
import { useEffect, useRef, useState } from "react";
import type { VaultClient } from "@/lib/vault/client";
import type { Results } from "@/lib/vault/protocol";
import { fmt, t, type MessageKey } from "@/lib/i18n";
import { arrivals, seenBooks, together, type Arrival } from "@/lib/sharing/live";
import { Button, Notice } from "@/components/ui/ui";
import styles from "./vault.module.css";

type Change = Results["shareState"]["changes"][number];
const label = (pack: string) => t(`share.pack.${pack}` as MessageKey), JUST_NOW_MS = 60_000;

/** The prices that changed in the newest copies, on the page itself: the sharing page is for Owners only. */
export function WhatChanged({ changes, packs }: { changes: readonly Change[]; packs: readonly string[] }) {
  const list = changes.filter(c => packs.includes(c.pack)); if (!list.length) return null;
  return <details data-testid="what-changed"><summary>{t("live.see")}</summary><ul className={styles.guardList}>{list.map((c, i) => <li key={i} translate="no">{t("share.change", { pack: label(c.pack), key: c.key, before: c.before === null ? t("share.none") : fmt.currency(c.before), after: c.after === null ? t("share.removed") : fmt.currency(c.after) })}</li>)}</ul></details>;
}

export function LiveUpdate({ client, version }: { client: VaultClient; version: string }) {
  const seen = useRef<Map<string, string> | null>(null), [news, setNews] = useState<Arrival | null>(null), [changes, setChanges] = useState<Change[]>([]), [recent, setRecent] = useState(true);
  useEffect(() => {
    let on = true;
    void client.call("shareState", {}).then(s => {
      if (!on) return;
      const before = seen.current; seen.current = seenBooks(s.books); if (!before) return; // PR 3.5: a person who sends also receives
      const got = arrivals(before, s.books); if (got) { setNews(n => together(n, got)); setChanges(s.changes); setRecent(true); }
    }).catch(() => undefined);
    return () => { on = false; };
  }, [client, version]);
  useEffect(() => { if (!news || !recent) return; const id = setTimeout(() => setRecent(false), JUST_NOW_MS); return () => clearTimeout(id); }, [news, recent]);
  // The status region is always there, so a screen reader announces the notice when it appears. The list of prices is outside it.
  return <div data-testid="live-update" data-shown={news ? "yes" : "no"}>
    <div role="status">{news && <Notice tone="info" actions={<Button size="sm" variant="ghost" onClick={() => setNews(null)} data-testid="live-dismiss">{t("live.dismiss")}</Button>}>
      {t(recent ? "live.now" : "live.at", { packs: news.packs.map(label).join(", "), name: news.publishers.join(", "), time: fmt.time(news.at) })}</Notice>}</div>
    {news && <WhatChanged changes={changes} packs={news.packs}/>}
  </div>;
}
