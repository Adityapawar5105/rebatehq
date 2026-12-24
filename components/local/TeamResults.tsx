"use client";
// Sharing programme PR 6.1: the leak and margin results a colleague shared. Someone without sales of their own reads them here, on Margin and on
// Home, with the name and the dates they rest on. Someone with sales of their own sees their own figures as before, and one line saying whose the
// team sees. The figures are the sender's and are only drawn: nothing here is worked out again.
import { useEffect, useState } from "react";
import type { VaultClient } from "@/lib/vault/client";
import type { Results } from "@/lib/vault/protocol";
import type { GridQuery } from "@/lib/grid/core";
import { fmt, say, t } from "@/lib/i18n";
import { DataGrid } from "@/components/ui/DataGrid";
import { Badge, Button, ButtonLink, Card, Dialog, EmptyState, Grid, Notice, Skeleton, StatTile, Tabs, numCell, uiStyles as ui } from "@/components/ui/ui";
import { Term } from "./Glossary";
import { goTo } from "./scroll";
import styles from "./vault.module.css";

export type ResultsView = Results["resultsState"]; type Team = NonNullable<ResultsView["team"]>; type Found = Results["resultsFindings"]; type Row = Found["rows"][number];
const PAGE = 25;
/** The day before: the 90 days are kept with the first day that no longer counts. */
const before = (day: string) => { const at = Date.parse(day); return Number.isNaN(at) ? day : new Date(at - 86_400_000).toISOString().slice(0, 10); };
const range = (l: Team["recent"], open: boolean) => l.from && l.to ? t("results.range", { from: fmt.date(l.from), to: fmt.date(open ? before(l.to) : l.to) }) : "";

/** Who worked it out and when; and who passed it on, when only their signature stands behind it. */
const source = (x: Team) => t(x.passedBy ? "results.passedOn" : "results.by", { name: say(x.by), when: fmt.dateTime(x.at), sender: say(x.passedBy) });
/** Null until it is read; `failed` when it cannot be. A person who has just lost cost is refused, and then there is nothing to show. */
export function useTeamResults(client: VaultClient, version: string) {
  const [state, setState] = useState<ResultsView | null>(null), [failed, setFailed] = useState(false);
  useEffect(() => { let on = true; void client.call("resultsState", {}).then(s => { if (on) { setState(s); setFailed(false); } }).catch(e => { if (!on) return; if ((e as { code?: string })?.code === "FORBIDDEN") setState(null); else setFailed(true); }); return () => { on = false; }; }, [client, version]);
  return { state, setState, failed };
}

/** Home: the 90-day leak of the team, for someone who has no sales here. */
export function TeamLeakCard({ team }: { team: Team }) {
  return <Card headingId="cash-leak-heading" title={t("monitor.cashLeak")} description={t("monitor.windowHelp")} data-testid="team-leak" actions={team.sample ? <Badge tone="info">{t("monitor.sampleBadge")}</Badge> : undefined}>
    <StatTile wide icon="coins" tone="warn" label={range(team.recent, true)} value={fmt.currency(team.recent.dedupedCents, team.currency)} valueProps={{ "data-testid": "team-leak-value" }}/>
    <p className={ui.cardDesc} translate="no">{source(team)}</p>
    <div className={ui.actionRow}><ButtonLink variant="primary" href="#margin" icon="chart" onClick={e => { e.preventDefault(); goTo("#margin", "results-heading"); }}>{t("results.open")}</ButtonLink></div>
  </Card>;
}

/** Margin, for someone with sales of their own: whose results the team sees, and the way to change that. */
export function WhoseResults({ client, state, onChange }: { client: VaultClient; state: ResultsView; onChange: (s: ResultsView) => void }) {
  const [busy, setBusy] = useState(false), [error, setError] = useState(""), team = state.team;
  if (!team || !state.hasSales) return null;
  const name = say(team.passedBy ?? team.by);
  if (team.mine) return <p className={styles.muted} data-testid="results-mine">{t("results.mine", { when: fmt.dateTime(team.at) })}</p>;
  const use = async () => { setBusy(true); setError(""); try { onChange(await client.call("resultsUse", {})); } catch (e) { setError(e instanceof Error && e.message ? e.message : t("results.failed")); } finally { setBusy(false); } };
  return <><Notice tone="info" role="status" data-testid="results-other" data-chosen={state.chosen ? "yes" : "no"} title={t("results.otherTitle", { name })}
    actions={state.canUseMine && !state.chosen ? <Button size="sm" disabled={busy} onClick={() => void use()} data-testid="results-use">{t("results.useMine")}</Button> : undefined}>
    {state.chosen ? t("results.chosen", { name }) : state.canUseMine ? t("results.otherBody", { amount: fmt.currency(team.all.dedupedCents, team.currency), name }) : t("results.otherSame", { amount: fmt.currency(team.all.dedupedCents, team.currency) })}</Notice>
    {error && <Notice tone="bad" role="alert">{say(error)}</Notice>}</>;
}

/** Margin, for someone without sales of their own: everything that was shared. */
export function TeamResults({ client, team, version }: { client: VaultClient; team: Team; version: string }) {
  const $ = (c: string) => fmt.currency(c, team.currency), m = team.margin, empty = team.all.checked.saleLines === "0";
  return <Card headingId="results-heading" title={t("results.title", { name: say(team.passedBy ?? team.by) })} description={source(team)} data-testid="team-results" actions={team.sample ? <Badge tone="info">{t("monitor.sampleBadge")}</Badge> : undefined}>
    {empty ? <EmptyState icon="chart" title={t("results.gone", { name: say(team.by) })}/> : <>
      <Grid min={200} className={ui.kpis}>
        <StatTile icon="alert" tone="warn" label={<Term id="leak">{t("margin.leaksAllSales")}</Term>} value={$(team.all.dedupedCents)} hint={range(team.all, false)} valueProps={{ "data-testid": "results-leak" }}/>
        <StatTile icon="coins" tone="warn" label={t("monitor.cashLeak")} value={$(team.recent.dedupedCents)} hint={range(team.recent, true)} valueProps={{ "data-testid": "results-leak-recent" }}/>
        <StatTile icon="coins" label={<Term id="netPocket">{t("margin.col.netPocket")}</Term>} value={$(m.netPocket)}/>
        <StatTile icon="trend" tone={m.margin.startsWith("-") ? "bad" : "ok"} label={<Term id="pocketMargin">{t("margin.col.margin")}</Term>} value={$(m.margin)} hint={fmt.percent(m.rate)} valueProps={{ "data-testid": "results-margin" }}/>
      </Grid>
      <p className={styles.small} data-testid="results-coverage">{t("margin.coverage", { checked: fmt.int(team.all.checked.saleLines), uncosted: fmt.int(team.all.checked.uncostedLines) })}{team.rejected !== "0" && " " + t("results.rejected", { count: Number(team.rejected) })} {t("results.noLines")}</p>
      <h3>{t("margin.waterfall")}</h3>
      <div className={ui.tableWrap}><table className={ui.table} aria-label={t("margin.waterfall")}><thead><tr><th scope="col">{t("margin.step")}</th><th scope="col" className={numCell}>{t("margin.amount")}</th></tr></thead>
        <tbody>{m.steps.map(s => <tr key={s.key} data-kind={s.kind}><td>{say(s.label)}</td><td className={numCell}>{$(s.cents)}</td></tr>)}</tbody></table></div>
      <Findings client={client} team={team} version={version}/>
    </>}
  </Card>;
}
function Findings({ client, team, version }: { client: VaultClient; team: Team; version: string }) {
  const [view, setView] = useState<"recent" | "all">("all"), [page, setPage] = useState<Found | null>(null), [query, setQuery] = useState<GridQuery>({}), [offset, setOffset] = useState(0), [failed, setFailed] = useState(false), [math, setMath] = useState<Row | null>(null);
  useEffect(() => { let on = true; void client.call("resultsFindings", { view, offset, grid: query }).then(p => { if (on) { setPage(p); setFailed(false); } }).catch(() => { if (on) setFailed(true); }); return () => { on = false; }; }, [client, version, view, offset, query]);
  const $ = (c: string) => fmt.currency(c, team.currency), pick = (v: "recent" | "all") => { setView(v); setOffset(0); };
  return <>
    <h3>{t("margin.leaks")}</h3>
    <Tabs label={t("results.which")} idPrefix="results" active={view} onChange={pick} tabs={[{ id: "all", label: t("results.all"), testId: "results-tab-all" }, { id: "recent", label: t("results.recent"), testId: "results-tab-recent" }]}/>
    <div role="tabpanel" id="results-panel" aria-labelledby={`results-tab-${view}`}>
      {failed && <Notice tone="warn" role="alert">{t("results.failed")}</Notice>}
      {!page ? !failed && <Skeleton/> : page.grid.total === "0" ? <EmptyState icon="checkCircle" title={t("results.none")}/> : <>
        {/* The totals under a selection are in this workspace's currency, so nothing is added up when the results are in another. */}
        <DataGrid label={t("margin.leakFindings")} testId="results-findings" stickyFirst={false} selectable={fmt.currency("0", team.currency) === fmt.currency("0")} rows={page.rows} rowKey={f => f.id}
          remote={{ query, onQuery: q => { setQuery(q); setOffset(0); }, meta: page.grid, fetch: g => client.call("resultsFindings", { view, offset: 0, grid: g }).then(v => v.grid) }} columns={[
          { id: "label", name: t("margin.col.type"), value: f => f.label, label: v => say(v), cell: f => <Badge tone="warn">{say(f.label)}</Badge> },
          { id: "title", name: t("margin.col.finding"), value: f => f.title, label: v => say(v), cell: f => <span className={styles.wrap}>{say(f.title)}</span> },
          { id: "lines", name: t("margin.col.lines"), type: "int", num: true, value: f => f.lines },
          { id: "cents", name: t("margin.col.leak"), type: "money", num: true, value: f => f.cents, cell: f => <button className={ui.numLink} aria-label={$(f.cents) + " · " + t("margin.mathFor", { label: say(f.title) })} onClick={() => setMath(f)}>{$(f.cents)}</button> },
        ]}/>
        <div className={styles.row}><Button size="sm" disabled={!offset} onClick={() => setOffset(offset - PAGE)}>{t("ops.previous")}</Button><Button size="sm" disabled={offset + PAGE >= Number(page.grid.matched)} onClick={() => setOffset(offset + PAGE)}>{t("ops.next")}</Button></div>
      </>}
    </div>
    <Dialog open={!!math} onClose={() => setMath(null)} labelledBy="results-math">{math && <><h2 id="results-math">{say(math.title)}</h2><p>{say(math.formula)}</p><p>{say(math.detail)}</p><p className={styles.muted}>{t("results.noLines")}</p><div className={ui.actionRow}><Button onClick={() => setMath(null)}>{t("common.close")}</Button></div></>}</Dialog>
  </>;
}
