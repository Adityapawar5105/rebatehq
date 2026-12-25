"use client";
// Sharing programme PR 6.4: closing a month. The button on Review packs freezes the figures of the check on the screen and shares the month's review
// pack; the list shows every closed month to everyone who receives the results. The figures and the check code come from the vault and are only drawn.
import { useEffect, useState } from "react";
import type { VaultClient } from "@/lib/vault/client";
import type { Results } from "@/lib/vault/protocol";
import type { GridQuery } from "@/lib/grid/core";
import { fmt, getLocale, say, t } from "@/lib/i18n";
import { DataGrid } from "@/components/ui/DataGrid";
import { Badge, Button, Card, Dialog, EmptyState, Grid, Notice, Skeleton, StatTile, numCell, uiStyles as ui } from "@/components/ui/ui";
import { Term } from "./Glossary";
import styles from "./vault.module.css";

type Page = Results["monthList"]; type Row = Page["rows"][number]; type Month = Results["monthOpen"];
const PAGE = 25;
const said = (e: unknown) => e instanceof Error && e.message ? say(e.message) : t("months.failed");
/** Eight signs to compare over the phone; the whole code stands in the details. */
const short = (code: string) => code.slice(0, 4) + " " + code.slice(4, 8);
/** Who closed it. Only a month that its own person signed is said to be theirs without more (the same words as for documents). */
const who = (r: Row) => r.passedBy ? t(r.hadFrom ? "docs.passedOnFrom" : "docs.passedOn", { name: say(r.by), sender: say(r.passedBy), from: say(r.hadFrom) }) : r.hadFrom ? t("docs.hadFrom", { name: say(r.by), from: say(r.hadFrom) }) : say(r.by);
const source = (r: Row) => r.passedBy || r.hadFrom ? `${who(r)} · ${fmt.dateTime(r.at)}` : t("months.by", { name: say(r.by), when: fmt.dateTime(r.at) });

/** Beside the finished monthly check. Shown only to somebody who sends to the team. */
export function CloseMonth({ client, version, check, acknowledged, disabled, onClosed }: { client: VaultClient; version: string; check: { id: string; month: string; over: boolean; lines: string }; acknowledged: boolean; disabled: boolean; onClosed: () => Promise<void> }) {
  const [list, setList] = useState<Page | null>(null), [ask, setAsk] = useState<Results["docAudience"] | null>(null), [busy, setBusy] = useState(false), [error, setError] = useState("");
  useEffect(() => { let on = true; void client.call("monthList", {}).then(p => { if (on) setList(p); }, () => { if (on) setList(null); }); return () => { on = false; }; }, [client, version]);
  if (!list?.sends || check.lines === "0") return null;
  const month = fmt.month(check.month), before = list.closed.find(c => c.month === check.month), run = async (work: () => Promise<void>) => { setBusy(true); setError(""); try { await work(); } catch (e) { setError(said(e)); } finally { setBusy(false); } };
  if (!check.over) return <p className={styles.small} data-testid="month-not-over">{t("months.notOver", { month })}</p>;
  if (!list.canClose) return <p className={styles.small} data-testid="month-cannot">{list.whose ? t("months.whose", { name: say(list.whose), month }) : t("months.err.notYet")}</p>;
  if (before?.waits) return <p className={styles.small} role="status" data-testid="month-waits">{t("months.waits", { month })}</p>;
  return <><Button disabled={disabled || busy} data-testid="month-close" onClick={() => void run(async () => setAsk(await client.call("docAudience", { kind: "review_pack" })))}>{t(before ? "months.correct" : "months.close", { month })}</Button>
    {error && !ask && <Notice tone="bad" role="alert">{error}</Notice>}
    <Dialog open={!!ask} onClose={() => { if (!busy) { setAsk(null); setError(""); } }} labelledBy="month-close-title">{ask && <><h2 id="month-close-title">{t(before ? "months.correctAsk" : "months.closeAsk", { month })}</h2>
      <p>{t("months.freezes")}</p><p data-testid="month-close-to">{ask.people.length ? t("months.packTo", { count: ask.people.length, names: ask.people.map(say).join(", ") }) : t("months.packNobody")}</p>
      <p>{t(before ? "months.correction" : "months.noUndo")}</p>{error && <Notice tone="bad" role="alert">{error}</Notice>}
      <div className={ui.actionRow}><Button variant="primary" disabled={busy} data-testid="month-close-yes" onClick={() => void run(async () => { setList(await client.call("monthClose", { id: check.id, acknowledge: acknowledged, locale: getLocale() })); setAsk(null); await onClosed(); })}>{t(before ? "months.correct" : "months.close", { month })}</Button><Button disabled={busy} onClick={() => setAsk(null)}>{t("docs.cancel")}</Button></div></>}</Dialog></>;
}

/** Every closed month, for everyone who receives the results. */
export function ClosedMonths({ client, version }: { client: VaultClient; version: string }) {
  const [page, setPage] = useState<Page | null>(null), [query, setQuery] = useState<GridQuery>({}), [offset, setOffset] = useState(0), [failed, setFailed] = useState(false), [error, setError] = useState(""), [open, setOpen] = useState<{ row: Row; month: Month } | null>(null);
  useEffect(() => { let on = true; void client.call("monthList", { offset, grid: query }).then(p => { if (on) { setPage(p); setFailed(false); } }).catch(() => { if (on) setFailed(true); }); return () => { on = false; }; }, [client, version, offset, query]);
  const act = async (work: () => Promise<void>) => { setError(""); try { await work(); } catch (e) { setError(said(e)); } };
  const pack = (id: string) => act(async () => { const f = await client.call("docOpen", { id }), url = URL.createObjectURL(f.blob), a = document.createElement("a"); a.href = url; a.download = f.name; a.click(); setTimeout(() => URL.revokeObjectURL(url), 10_000); });
  const $ = (cents: string, r: { currency: string }) => fmt.currency(cents, r.currency), m = open?.month;
  // The review pack comes a moment after the figures: a window that is open already shows it as soon as it is there.
  const row = open && (page?.rows.find(r => r.code === open.row.code) ?? open.row);
  return <Card headingId="closed-months-heading" title={t("months.title")} description={t("months.help")} data-testid="closed-months">
    {failed && <Notice tone="warn" role="alert">{t("months.failed")}</Notice>}{error && <Notice tone="bad" role="alert">{error}</Notice>}
    {page?.lost.map(l => <Notice key={l.month} tone="warn" role="status" data-testid="month-lost" actions={<Button size="sm" onClick={() => void act(async () => { setPage(await client.call("monthSeen", {})); setOffset(0); })}>{t("months.understood")}</Button>}>{t("months.lost", { name: say(l.by), month: fmt.month(l.month) })}</Notice>)}
    {!page ? !failed && <Skeleton/> : page.grid.total === "0" ? <EmptyState icon="report" title={t("months.empty")} body={t(page.sends ? "months.emptyHelp" : "months.emptyReader")}/> : <>
      <DataGrid label={t("months.title")} testId="closed-months-grid" selectable={false} rows={page.rows} rowKey={r => r.code} remote={{ query, onQuery: q => { setQuery(q); setOffset(0); }, meta: page.grid, fetch: g => client.call("monthList", { offset: 0, grid: g }).then(v => v.grid) }} columns={[
        { id: "month", name: t("cadence.month"), value: r => r.month, label: v => fmt.month(String(v)), cell: (r: Row) => <><button className={ui.numLink} data-testid="month-open" onClick={() => void act(async () => setOpen({ row: r, month: await client.call("monthOpen", { code: r.code }) }))}>{fmt.month(r.month)}</button>{r.revision !== "1" && <> <Badge>{t("months.revision", { number: r.revision })}</Badge></>}{!r.newest && <> <Badge tone="warn">{t("months.replaced")}</Badge></>}{r.twice && <> <Badge tone="bad" data-testid="month-twice">{t("months.twice")}</Badge></>}{r.state === "waiting" && <> <Badge>{t("docs.waiting")}</Badge></>}{r.sample && <> <Badge>{t("monitor.sampleBadge")}</Badge></>}</> },
        { id: "leaks", name: t("cadence.leakValue"), type: "money", num: true, value: r => r.leaks, cell: r => $(r.leaks, r) }, { id: "netPocket", name: t("margin.col.netPocket"), type: "money", num: true, value: r => r.netPocket, cell: r => $(r.netPocket, r) },
        { id: "margin", name: t("margin.col.margin"), type: "money", num: true, value: r => r.margin, cell: r => $(r.margin, r) },
        { id: "code", name: t("months.code"), value: r => r.code, cell: r => <code data-testid="month-code" translate="no">{short(r.code)}</code> },
        { id: "by", name: t("months.closedBy"), value: r => r.by, label: v => say(v), cell: r => who(r) }, { id: "at", name: t("months.closedOn"), type: "date", value: r => r.at.slice(0, 10), cell: r => fmt.date(r.at.slice(0, 10)) },
      ]}/>
      {(offset > 0 || Number(page.grid.matched) > PAGE) && <div className={styles.row}><Button size="sm" disabled={!offset} onClick={() => setOffset(Math.max(0, offset - PAGE))}>{t("ops.previous")}</Button><Button size="sm" disabled={offset + PAGE >= Number(page.grid.matched)} onClick={() => setOffset(offset + PAGE)}>{t("ops.next")}</Button></div>}
    </>}
    <Dialog open={!!open} onClose={() => setOpen(null)} labelledBy="month-open-title">{row && m && <><h2 id="month-open-title">{t("months.openTitle", { month: fmt.month(m.month), number: m.revision })}</h2><p>{source(row)}</p>
      {!row.newest && <Notice tone="warn">{t("months.replacedHelp")}</Notice>}{row.twice && <Notice tone="warn">{t("months.twiceHelp")}</Notice>}{m.acknowledged && <Notice tone="warn" data-testid="month-acknowledged">{t("months.acknowledged", { count: Number(m.openIssues) })}</Notice>}
      <Grid min={180} className={ui.kpis}><StatTile icon="alert" tone="warn" label={t("cadence.leakValue")} value={$(m.leaks.dedupedCents, m)} valueProps={{ "data-testid": "month-leaks" }}/><StatTile icon="coins" label={<Term id="netPocket">{t("margin.col.netPocket")}</Term>} value={$(m.margin.netPocket, m)}/><StatTile icon="trend" tone={m.margin.margin.startsWith("-") ? "bad" : "ok"} label={<Term id="pocketMargin">{t("margin.col.margin")}</Term>} value={$(m.margin.margin, m)} hint={fmt.percent(m.margin.rate)} valueProps={{ "data-testid": "month-margin" }}/></Grid>
      <h3>{t("months.rules")}</h3><div className={ui.tableWrap}><table className={ui.table} aria-label={t("months.rules")}><thead><tr><th scope="col">{t("margin.col.type")}</th><th scope="col" className={numCell}>{t("margin.col.lines")}</th><th scope="col" className={numCell}>{t("margin.col.leak")}</th></tr></thead>
        <tbody>{m.leaks.types.map(x => <tr key={x.type}><td>{say(x.label)}</td><td className={numCell}>{fmt.int(x.lines)}</td><td className={numCell}>{$(x.cents, m)}</td></tr>)}{m.leaks.overlapCents !== "0" && <tr><td>{t("months.overlap")}</td><td className={numCell}>{fmt.int(m.leaks.overlapLines)}</td><td className={numCell}>{$("-" + m.leaks.overlapCents, m)}</td></tr>}</tbody></table></div>
      {m.leaks.top.length > 0 && <><h3>{t("months.largest")}</h3><ul>{m.leaks.top.map(f => <li key={f.id}>{say(f.title)}: <strong>{$(f.cents, m)}</strong></li>)}</ul></>}
      <h3>{t("margin.waterfall")}</h3><div className={ui.tableWrap}><table className={ui.table} aria-label={t("margin.waterfall")}><thead><tr><th scope="col">{t("margin.step")}</th><th scope="col" className={numCell}>{t("margin.amount")}</th></tr></thead><tbody>{m.margin.steps.map(s => <tr key={s.key}><td>{say(s.label)}</td><td className={numCell}>{$(s.cents, m)}</td></tr>)}</tbody></table></div>
      <h3>{t("months.code")}</h3><p>{t("months.codeHelp")}</p><p style={{ overflowWrap: "anywhere" }}><code data-testid="month-full-code" translate="no">{m.code}</code></p>
      <div className={ui.actionRow}>{row.pack ? <Button icon="download" data-testid="month-pack" onClick={() => void pack(row.pack!)}>{t("months.pack")}</Button> : <p className={styles.small}>{t("months.noPack")}</p>}<Button onClick={() => setOpen(null)}>{t("months.done")}</Button></div></>}</Dialog>
  </Card>;
}
