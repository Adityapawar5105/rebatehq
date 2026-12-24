"use client";
// Sharing programme PR 6.2: the supplier claims a colleague keeps, to read. The Accountant finds here what a supplier owes, how late it is, the
// terms and what was paid, without importing a file. Nothing here changes a claim or records a payment: the one who keeps the claims does, so that
// a remittance cannot be recorded twice. It stands apart from this person's own claims and never mixes with them.
import { useEffect, useState } from "react";
import type { VaultClient } from "@/lib/vault/client";
import type { Results } from "@/lib/vault/protocol";
import type { GridQuery } from "@/lib/grid/core";
import { fmt, say, t } from "@/lib/i18n";
import { DataGrid } from "@/components/ui/DataGrid";
import { Badge, Button, Card, DataTable, Dialog, EmptyState, Grid, Notice, StatTile, numCell, uiStyles as ui } from "@/components/ui/ui";
import { ADJUST, METHODS, VOID } from "./RebateFinance";
import { CLAIM_STATUS } from "./claim-labels";
import styles from "./vault.module.css";

type Page = Results["teamClaims"]; type Row = Page["rows"][number]; type One = Results["teamClaim"];
const PAGE = 25;
const source = (x: { by: string; passedBy: string | null; at: string }) => t(x.passedBy ? "claims.passedOn" : "claims.by", { name: say(x.by), when: fmt.dateTime(x.at), sender: say(x.passedBy) });
const lateBadge = (late: string | null) => late === null ? "" : <Badge tone="warn">{t("payment.pastDue", { count: Number(late) })}</Badge>;
/** Totals under a selection are in this workspace's currency, so nothing is added up when the claims are in another. */
const sameMoney = (currency: string) => fmt.currency("0", currency) === fmt.currency("0");

/** `onReader`: told whether this person only reads the team's claims, so that the page does not invite them to keep a list nobody else sees. */
export function TeamClaims({ client, version, onReader }: { client: VaultClient; version: string; onReader?: (reads: boolean) => void }) {
  const [page, setPage] = useState<Page | null>(null), [query, setQuery] = useState<GridQuery>({}), [offset, setOffset] = useState(0), [failed, setFailed] = useState(false), [busy, setBusy] = useState(false), [error, setError] = useState(""), [open, setOpen] = useState<string | null>(null);
  useEffect(() => { let on = true; void client.call("teamClaims", { offset, grid: query }).then(p => { if (on) { setPage(p); setFailed(false); } }).catch(e => { if (!on) return; if ((e as { code?: string })?.code === "FORBIDDEN") setPage(null); else setFailed(true); }); return () => { on = false; }; }, [client, version, offset, query]);
  const reads = !!page?.team && !page.team.mine && !page.sends; useEffect(() => { onReader?.(reads); }, [onReader, reads]);
  if (failed && !page) return <Notice tone="warn" role="alert">{t("claims.failed")}</Notice>;
  const team = page?.team; if (!page || !team) return null;
  if (team.mine) return <p className={styles.muted} data-testid="claims-mine">{t("claims.mine", { when: fmt.dateTime(team.at) })}</p>;
  const keeper = say(team.passedBy ?? team.by), $ = (c: string) => fmt.currency(c, team.currency);
  const use = async () => { setBusy(true); setError(""); try { setPage(await client.call("teamClaimsUse", {})); setOffset(0); } catch (e) { setError(e instanceof Error && e.message ? e.message : t("claims.failed")); } finally { setBusy(false); } };
  return <Card headingId="team-claims-heading" title={t("claims.title", { name: keeper })} description={source(team)} data-testid="team-claims" actions={team.sample ? <Badge tone="info">{t("monitor.sampleBadge")}</Badge> : undefined}>
    {page.sends && page.hasOwn && <Notice tone="info" role="status" data-testid="claims-other" data-chosen={page.chosen ? "yes" : "no"} title={t("claims.otherTitle", { name: keeper })}
      actions={page.canUseMine && !page.chosen ? <Button size="sm" disabled={busy} onClick={() => void use()} data-testid="claims-use">{t("claims.useMine")}</Button> : undefined}>{page.chosen ? t("claims.chosen", { name: keeper }) : t("claims.otherBody", { name: keeper })}</Notice>}
    {error && <Notice tone="bad" role="alert">{say(error)}</Notice>}
    {team.claims === 0 ? <EmptyState icon="checkCircle" title={t("claims.none", { name: keeper })}/> : <>
      <Grid min={200} className={ui.kpis}>
        <StatTile icon="coins" label={t("claims.open")} value={$(team.open)} hint={t("claims.count", { count: team.openCount })} valueProps={{ "data-testid": "team-claims-open" }}/>
        <StatTile icon="alert" tone={team.lateCount ? "warn" : "ok"} label={t("claims.late")} value={$(team.late)} hint={t("claims.count", { count: team.lateCount })} valueProps={{ "data-testid": "team-claims-late" }}/>
      </Grid>
      <p className={styles.small} data-testid="claims-read-only">{t("claims.readOnly", { name: keeper })}</p>
      <DataGrid label={t("claims.title", { name: keeper })} testId="team-claims-grid" selectable={sameMoney(team.currency)} rows={page.rows} rowKey={r => r.id} remote={{ query, onQuery: q => { setQuery(q); setOffset(0); }, meta: page.grid, fetch: g => client.call("teamClaims", { offset: 0, grid: g }).then(v => v.grid) }} columns={[
        { id: "reference", name: t("supplier.reference"), value: (r: Row) => r.reference, cell: (r: Row) => <><button className={ui.numLink} translate="no" aria-label={t("claims.openOne", { reference: r.reference })} onClick={() => setOpen(r.id)}>{r.reference}</button>{r.sample && !team.sample && <> <Badge tone="info">{t("monitor.sampleBadge")}</Badge></>}</> },
        { id: "supplier", name: t("supplier.supplier"), value: r => r.supplier }, { id: "program", name: t("supplier.program"), value: r => r.program },
        { id: "open", name: t("payment.outstanding"), type: "money", num: true, value: r => r.open, cell: r => r.open === null ? t("supplier.notPrepared") : $(r.open) },
        { id: "late", name: t("supplier.daysPastDue"), type: "int", num: true, value: r => r.late, cell: r => lateBadge(r.late) },
        { id: "due", name: t("supplier.due"), type: "date", value: r => r.due }, { id: "status", name: t("supplier.status"), value: r => r.status, label: v => t(CLAIM_STATUS[v as Row["status"]]) },
        { id: "claimed", name: t("payment.claimed"), type: "money", num: true, value: r => r.claimed, cell: r => r.claimed === null ? "" : $(r.claimed) }, { id: "received", name: t("payment.paid"), type: "money", num: true, value: r => r.received, cell: r => $(r.received) },
      ]}/>
      <Pager offset={offset} matched={page.grid.matched} go={setOffset}/>
    </>}
    <TeamClaim client={client} id={open} version={version} onClose={() => setOpen(null)}/>
  </Card>;
}
function Pager({ offset, matched, go }: { offset: number; matched: string; go: (n: number) => void }) {
  return Number(matched) <= PAGE && !offset ? null : <div className={styles.row}><Button size="sm" disabled={!offset} onClick={() => go(Math.max(0, offset - PAGE))}>{t("ops.previous")}</Button><Button size="sm" disabled={offset + PAGE >= Number(matched)} onClick={() => go(offset + PAGE)}>{t("ops.next")}</Button></div>;
}
/** The terms as one line for each tier, so that the rate is always in view. */
const Tiers = ({ tiers, money }: { tiers: One["tiers"]; money: (c: string) => string }) => <ul data-testid="team-claim-tiers">{tiers.map(x => <li key={x.from}>{t("claims.rateFrom", { rate: x.rate, amount: money(x.from) })}</li>)}</ul>;
/** One claim: what is owed, the terms to quote to the supplier, and every payment so far. */
function TeamClaim({ client, id, version, onClose }: { client: VaultClient; id: string | null; version: string; onClose: () => void }) {
  const [claim, setClaim] = useState<One | null>(null), [failed, setFailed] = useState(false);
  useEffect(() => { let on = true; setFailed(false); if (!id) { setClaim(null); return; } void client.call("teamClaim", { id }).then(c => { if (on) setClaim(c); }).catch(() => { if (on) { setClaim(null); setFailed(true); } }); return () => { on = false; }; }, [client, id, version]);
  const $ = (c: string) => fmt.currency(c, claim?.currency), row = (label: string, value: React.ReactNode, testId?: string) => <tr><th scope="row">{label}</th><td data-testid={testId}>{value}</td></tr>;
  return <Dialog open={!!id} onClose={onClose} labelledBy="team-claim-title"><h2 id="team-claim-title" translate="no">{claim?.reference ?? t("supplier.claims")}</h2>
    {failed && <Notice tone="warn" role="alert">{t("claims.err.gone")}</Notice>}
    {claim && <div data-testid="team-claim">
      <DataTable label={claim.reference}><tbody>
        {row(t("supplier.supplier"), claim.supplier)}{row(t("supplier.program"), claim.program)}{row(t("supplier.type"), t(claim.type === "rebate" ? "supplier.rebateType" : "supplier.shipType"))}
        {row(t("rebate.period"), t("results.range", { from: fmt.date(claim.from), to: fmt.date(claim.to) }))}{row(t("supplier.status"), t(CLAIM_STATUS[claim.status]))}
        {row(t("supplier.due"), <>{fmt.date(claim.due)} {lateBadge(claim.late)}</>)}{claim.authorization && row(t("supplier.authorization"), claim.authorization)}
        {claim.claimed !== null && <>{row(t("payment.claimed"), $(claim.claimed))}{row(t("payment.paid"), $(claim.received))}{claim.adjusted !== "0" && row(t("payment.adjusted"), $(claim.adjusted))}{row(t("payment.outstanding"), <strong>{$(claim.open)}</strong>, "team-claim-open")}</>}
        {claim.live && <>{row(t("supplier.qualifying"), $(claim.live.spend))}{claim.live.earned !== null && row(t("supplier.expected"), $(claim.live.earned))}</>}
        {claim.eligible.length > 0 && row(t("rebate.eligibleSkus"), claim.eligible.join(", "))}{claim.excluded.length > 0 && row(t("rebate.excludedSkus"), claim.excluded.join(", "))}
      </tbody></DataTable>
      {claim.live && <p className={styles.small}>{t("claims.workedOut", { name: say(claim.keeper) })}</p>}
      {claim.tiers.length > 0 && <><h3>{t("rebate.tiers")}</h3><p className={styles.small}>{t(claim.mode === "retroactive" ? "rebate.retroactive" : "rebate.incremental")}</p><Tiers tiers={claim.tiers} money={$}/></>}
      <h3>{t("payment.heading")}</h3>
      {!claim.payments.length ? <p>{t("payment.none")}</p> : <DataTable label={t("payment.heading")}><thead><tr><th scope="col">{t("payment.received")}</th><th scope="col" className={numCell}>{t("payment.amount")}</th><th scope="col">{t("payment.reference")}</th><th scope="col">{t("payment.method")}</th><th scope="col">{t("payment.recordedBy")}</th></tr></thead>
        <tbody>{claim.payments.map((p, i) => <tr key={i} data-voided={p.voided ? "yes" : undefined}><td>{fmt.date(p.received)}</td><td className={numCell}>{p.voided ? <s>{$(p.amount)}</s> : $(p.amount)}</td><td translate="no">{p.reference}</td><td>{p.kind === "adjustment" ? <>{t("payment.kind.adjustment")}{p.reason && <>: {t(ADJUST[p.reason])}</>}</> : t(METHODS[p.method])}{p.voided && <> <Badge tone="warn">{t("claims.voided")}{p.voidReason && <>: {t(VOID[p.voidReason])}</>}</Badge></>}</td><td>{say(p.by)}</td></tr>)}</tbody></DataTable>}
      <p className={styles.small}>{t("claims.readOnly", { name: say(claim.keeper) })}</p>
    </div>}
    <div className={ui.actionRow}><Button onClick={onClose}>{t("common.close")}</Button></div></Dialog>;
}
/** Customer rebate agreements a colleague shares, to read. */
export function TeamPrograms({ client, version }: { client: VaultClient; version: string }) {
  const [page, setPage] = useState<Results["teamPrograms"] | null>(null), [query, setQuery] = useState<GridQuery>({}), [offset, setOffset] = useState(0);
  useEffect(() => { let on = true; void client.call("teamPrograms", { offset, grid: query }).then(p => { if (on) setPage(p); }).catch(() => { if (on) setPage(null); }); return () => { on = false; }; }, [client, version, offset, query]);
  const team = page?.team; if (!page || !team || team.mine || page.grid.total === "0") return null;
  const title = t("claims.programs", { name: say(team.passedBy ?? team.by) });
  return <Card title={title} description={source(team)} data-testid="team-programs">
    <DataGrid label={title} testId="team-programs-grid" rows={page.rows} rowKey={r => r.id} remote={{ query, onQuery: q => { setQuery(q); setOffset(0); }, meta: page.grid, fetch: g => client.call("teamPrograms", { offset: 0, grid: g }).then(v => v.grid) }} columns={[
      { id: "reference", name: t("rebate.program"), value: r => r.reference }, { id: "customer", name: t("rebate.customer"), value: r => r.customer }, { id: "name", name: t("claims.programName"), value: r => r.name },
      { id: "from", name: t("rebate.periodStart"), type: "date", value: r => r.from }, { id: "to", name: t("rebate.periodEnd"), type: "date", value: r => r.to },
      { id: "mode", name: t("rebate.mode"), value: r => r.mode, label: v => t(v === "retroactive" ? "rebate.retroactive" : "rebate.incremental"), cell: r => <span>{r.tiers.map(x => t("claims.rateFrom", { rate: x.rate, amount: fmt.currency(x.from, team.currency) })).join(" · ")}</span> },
    ]}/>
    <Pager offset={offset} matched={page.grid.matched} go={setOffset}/>
  </Card>;
}
