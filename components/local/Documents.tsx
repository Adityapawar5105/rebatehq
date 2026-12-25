"use client";
// Sharing programme PR 6.3: the documents of the team (leak reports, review packs, quotes), and the button that shares one. Nothing is shared by itself:
// the button first says who will receive it. A document that shows cost never reaches a role without cost: it is locked a second time on its way
// (lib/sharing/documents.ts), so such a person sees neither it nor that there is one.
import { useEffect, useState } from "react";
import type { VaultClient } from "@/lib/vault/client";
import type { Commands, Results } from "@/lib/vault/protocol";
import type { GridQuery } from "@/lib/grid/core";
import type { Cap } from "@/lib/roles/access";
import { fmt, say, t, type MessageKey } from "@/lib/i18n";
import { DataGrid } from "@/components/ui/DataGrid";
import { Badge, Button, Card, Dialog, EmptyState, Notice, Skeleton, uiStyles as ui } from "@/components/ui/ui";
import styles from "./vault.module.css";

type Page = Results["docList"]; type Row = Page["rows"][number]; type What = Commands["docShare"]["what"];
const PAGE = 25, MB = 1024 * 1024;
const KIND: Record<string, MessageKey> = { leak_report: "docs.kind.leak_report", review_pack: "docs.kind.review_pack", weekly_digest: "docs.kind.weekly_digest", quote: "docs.kind.quote" };
const kindName = (kind: string) => t(Object.hasOwn(KIND, kind) ? KIND[kind] : "docs.kind.other");
const said = (e: unknown, other: MessageKey) => e instanceof Error && e.message ? say(e.message) : t(other);

export function DocumentsView({ client, version }: { client: VaultClient; version: string }) {
  const [page, setPage] = useState<Page | null>(null), [query, setQuery] = useState<GridQuery>({}), [offset, setOffset] = useState(0), [failed, setFailed] = useState(false), [busy, setBusy] = useState(false), [error, setError] = useState(""), [back, setBack] = useState<Row | null>(null);
  useEffect(() => { let on = true; void client.call("docList", { offset, grid: query }).then(p => { if (on) { setPage(p); setFailed(false); } }).catch(() => { if (on) setFailed(true); }); return () => { on = false; }; }, [client, version, offset, query]);
  const act = async (work: () => Promise<void>) => { setBusy(true); setError(""); try { await work(); } catch (e) { setError(said(e, "docs.failed")); } finally { setBusy(false); } };
  const open = (id: string) => act(async () => {
    const f = await client.call("docOpen", { id }), url = URL.createObjectURL(f.blob), a = document.createElement("a"); a.href = url; a.download = f.name; a.click(); setTimeout(() => URL.revokeObjectURL(url), 10_000);
  });
  const sends = !!page?.used, count = page?.used?.count ?? 0;
  return <Card headingId="documents-heading" title={t("docs.title")} description={t("docs.help")} data-testid="documents">
    {failed && <Notice tone="warn" role="alert">{t("docs.failed")}</Notice>}{error && <Notice tone="bad" role="alert">{error}</Notice>}
    {!page ? !failed && <Skeleton/> : <>
      {page.full && <Notice tone="warn" role="status" data-testid="documents-full">{t("docs.full")}</Notice>}
      {!page.receives && page.grid.total === "0" ? <Notice tone="info" data-testid="documents-off">{t("docs.off")}</Notice>
        : page.grid.total === "0" ? <EmptyState icon="report" title={t("docs.empty")} body={t(sends ? "docs.emptyHelp" : "docs.emptyReader")}/> : <>
        <DataGrid label={t("docs.title")} testId="documents-grid" selectable={false} rows={page.rows} rowKey={r => r.id} remote={{ query, onQuery: q => { setQuery(q); setOffset(0); }, meta: page.grid, fetch: g => client.call("docList", { offset: 0, grid: g }).then(v => v.grid) }} columns={[
          { id: "kind", name: t("docs.col.kind"), value: (r: Row) => r.kind, label: v => kindName(String(v)), cell: (r: Row) => <><button className={ui.numLink} disabled={busy} data-testid="document-open" aria-label={t("docs.open", { name: r.about || kindName(r.kind) })} onClick={() => void open(r.id)}>{kindName(r.kind)}</button>{r.restricted && <> <Badge>{t("docs.shows")}</Badge></>}{r.sample && <> <Badge tone="info">{t("monitor.sampleBadge")}</Badge></>}{r.state !== "team" && <> <Badge tone="warn">{t(r.state === "waiting" ? "docs.waiting" : "docs.leaving")}</Badge></>}</> },
          { id: "about", name: t("docs.col.about"), value: r => r.about, cell: r => <span translate="no">{r.about}</span> },
          { id: "from", name: t("docs.col.from"), type: "date", value: r => r.from, cell: r => r.from && fmt.date(r.from) }, { id: "to", name: t("docs.col.to"), type: "date", value: r => r.to, cell: r => r.to && fmt.date(r.to) },
          { id: "by", name: t("docs.col.by"), value: r => r.by, cell: r => r.passedBy ? t(r.hadFrom ? "docs.passedOnFrom" : "docs.passedOn", { name: say(r.by), sender: say(r.passedBy), from: say(r.hadFrom) }) : r.hadFrom ? t("docs.hadFrom", { name: say(r.by), from: say(r.hadFrom) }) : say(r.by) }, { id: "at", name: t("docs.col.at"), type: "date", value: r => r.at.slice(0, 10), cell: r => fmt.dateTime(r.at) },
          { id: "bytes", name: t("docs.col.size"), type: "int", num: true, value: r => String(r.bytes), cell: r => t("docs.size", { kb: Math.max(1, Math.round(r.bytes / 1024)) }) },
          ...(sends ? [{ id: "back", name: t("docs.takeBack"), header: "", pin: "end" as const, cell: (r: Row) => r.canTakeBack ? <Button size="sm" disabled={busy} data-testid="document-take-back" onClick={() => setBack(r)}>{t("docs.takeBack")}</Button> : null }] : []),
        ]}/>
        {(offset > 0 || Number(page.grid.matched) > PAGE) && <div className={styles.row}><Button size="sm" disabled={!offset} onClick={() => setOffset(Math.max(0, offset - PAGE))}>{t("ops.previous")}</Button><Button size="sm" disabled={offset + PAGE >= Number(page.grid.matched)} onClick={() => setOffset(offset + PAGE)}>{t("ops.next")}</Button></div>}
      </>}
      {page.used && count > 0 && <p className={styles.small}>{t("docs.used", { count, max: page.limits.count, mb: fmt.decimal(page.used.bytes / MB, 1), maxMb: page.limits.total / MB })}</p>}
    </>}
    <Dialog open={!!back} onClose={() => setBack(null)} labelledBy="take-back-title"><h2 id="take-back-title">{t("docs.takeBack")}</h2><p>{t("docs.takeBackAsk")}</p>{back?.closed && <Notice tone="warn" data-testid="document-of-month">{t("months.takeBackPack")}</Notice>}
      <div className={ui.actionRow}><Button variant="danger" disabled={busy} data-testid="document-take-back-yes" onClick={() => { const id = back!.id; setBack(null); void act(async () => { setPage(await client.call("docTakeBack", { id })); setOffset(0); }); }}>{t("docs.takeBack")}</Button><Button onClick={() => setBack(null)}>{t("docs.cancel")}</Button></div></Dialog>
  </Card>;
}

/** Shares the document `what` names. The button is there only for somebody who sends to a team, and asks before it does. */
export function ShareDocument({ client, caps, kind, what, disabled }: { client: VaultClient; caps: readonly Cap[]; kind: "leak_report" | "review_pack" | "weekly_digest" | "quote"; what: () => What; disabled?: boolean }) {
  const may = caps.includes("share"), [on, setOn] = useState(false), [ask, setAsk] = useState<Results["docAudience"] | null>(null), [busy, setBusy] = useState(false), [error, setError] = useState(""), [done, setDone] = useState(false);
  useEffect(() => { let live = true; if (may) void client.call("docAudience", { kind }).then(a => { if (live) setOn(a.on); }, () => { if (live) setOn(false); }); return () => { live = false; }; }, [client, may, kind]);
  if (!may || !on) return null;
  const run = async (work: () => Promise<void>) => { setBusy(true); setError(""); try { await work(); } catch (e) { setError(said(e, "docs.failed")); } finally { setBusy(false); } };
  return <><Button disabled={disabled || busy} data-testid="share-document" onClick={() => { setDone(false); void run(async () => setAsk(await client.call("docAudience", { kind }))); }}>{t("docs.share")}</Button>
    {done && <span role="status" data-testid="share-document-done">{t("docs.shared")} <a href="#reports-documents">{t("docs.title")}</a></span>}{error && !ask && <Notice tone="bad" role="alert">{error}</Notice>}
    <Dialog open={!!ask} onClose={() => { if (!busy) { setAsk(null); setError(""); } }} labelledBy="share-document-title">{ask && <><h2 id="share-document-title">{t("docs.shareTitle")}</h2>
      <p data-testid="share-document-to">{ask.people.length ? t("docs.shareTo", { count: ask.people.length, names: ask.people.map(say).join(", ") }) : t("docs.shareNobody")}</p>
      {ask.cost && <p>{t("docs.shareCost")}</p>}{kind === "leak_report" && <p>{t("docs.shareNoLines")}</p>}{(kind === "review_pack" || kind === "weekly_digest") && <p>{t("docs.shareNoClaims")}</p>}{kind === "quote" && <p>{t("docs.shareCustomer")}</p>}
      {error && <Notice tone="bad" role="alert">{error}</Notice>}
      <div className={ui.actionRow}><Button variant="primary" disabled={busy} data-testid="share-document-yes" onClick={() => void run(async () => { await client.call("docShare", { what: what() }); setAsk(null); setDone(true); })}>{t("docs.share")}</Button><Button disabled={busy} onClick={() => setAsk(null)}>{t("docs.cancel")}</Button></div></>}</Dialog></>;
}
