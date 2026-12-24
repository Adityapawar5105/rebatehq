"use client";
// Sharing programme PR 3.5: when two people change the same value the last edit stands, and nobody is asked. So the person whose value was
// replaced is told (ReplacedNotice), every change can be read with who, when, old and new, and an older value can be put back
// (ChangeHistory). MissingRows is the stop for prices that disappeared here without anyone deleting them.
import { useCallback, useEffect, useState } from "react";
import type { VaultClient } from "@/lib/vault/client";
import type { Results } from "@/lib/vault/protocol";
import type { GridQuery } from "@/lib/grid/core";
import { fmt, say, t, type MessageKey } from "@/lib/i18n";
import { DataGrid } from "@/components/ui/DataGrid";
import { Badge, Button, ButtonLink, Card, EmptyState, Notice, Skeleton } from "@/components/ui/ui";
import styles from "./vault.module.css";

type Entry = Results["shareHistory"]["rows"][number]; type Told = Results["shareState"]["replaced"][number];
const pack = (p: string) => t(`share.pack.${p}` as MessageKey), PAGE = 50;
/** Every value a shared pack can change, by its column (tests/sharing-merge.test.ts checks that none is missing). */
export const FIELD: Record<string, MessageKey> = { description: "history.field.description", category: "history.field.category", uom: "history.field.uom", list_price: "history.field.list_price", barcode: "history.field.barcode", name: "history.field.name", tier: "history.field.tier", branch: "history.field.branch", region: "history.field.region", payment_terms: "history.field.payment_terms", price: "history.field.price", valid_to: "history.field.valid_to", start: "history.field.start", target: "history.field.target", floor: "history.field.floor", current_cost: "history.field.current_cost", vendor: "history.field.vendor", product_id: "history.field.product_id", cost: "history.field.cost", effective_date: "history.field.effective_date", basis: "history.field.basis" };
const KIND: Record<string, MessageKey> = { add: "history.kind.add", delete: "history.kind.delete", bulk: "history.kind.bulk" };
const field = (f: string) => FIELD[f] ? t(FIELD[f]) : f;
const shown = (type: string, v: string | null) => v === null ? t("share.none") : type === "money" ? fmt.currency(v) : type === "date" ? fmt.date(v) : v || t("share.none");
const problem = (e: unknown) => e instanceof Error && e.message ? e.message : t("history.failed");

const seenKey = (user: string) => `rebatehq.replacedSeen:${user}`;
/** Which notices this person closed: random IDs of edits, never what they say. */
const read = (user: string): string[] => { try { const v = JSON.parse(localStorage.getItem(seenKey(user)) ?? "[]"); return Array.isArray(v) ? v.filter(x => typeof x === "string") : []; } catch { return []; } };

export function ReplacedNotice({ client, version, userId }: { client: VaultClient; version: string; userId: string }) {
  const [list, setList] = useState<Told[]>([]), [seen, setSeen] = useState<string[]>([]);
  useEffect(() => { setSeen(read(userId)); }, [userId]);
  useEffect(() => { let on = true; void client.call("shareState", {}).then(s => { if (on) setList(s.replaced); }).catch(() => undefined); return () => { on = false; }; }, [client, version]);
  const id = (x: Told) => x.ref.split("|").slice(0, 2).join("|"), open = list.filter(x => !seen.includes(id(x)));
  const close = () => { const next = [...new Set([...open.map(id), ...seen])].slice(0, 500); setSeen(next); try { localStorage.setItem(seenKey(userId), JSON.stringify(next)); } catch { /* shown again next time */ } };
  // The status region is always there, so a screen reader announces a notice when it appears.
  return <div role="status" data-testid="replaced" data-count={open.length}>{open.length > 0 && <Notice tone="info" actions={<><ButtonLink size="sm" href="#settings-sharing-history">{t("history.see")}</ButtonLink><Button size="sm" variant="ghost" onClick={close} data-testid="replaced-dismiss">{t("live.dismiss")}</Button></>}>
    <ul className={styles.guardList}>{open.slice(0, 3).map(x => <li key={x.ref} translate="no">{t("history.replaced", { name: x.name, what: x.what, field: field(x.field), before: shown(x.type, x.before), after: shown(x.type, x.after) })}</li>)}</ul>
    {open.length > 3 && <p>{t("history.replacedMore", { count: open.length - 3 })}</p>}</Notice>}</div>;
}

export function MissingRows({ client, version, onChange }: { client: VaultClient; version: string; onChange: () => Promise<void> }) {
  const [list, setList] = useState<Results["shareState"]["missing"]>([]), [busy, setBusy] = useState(false), [error, setError] = useState("");
  useEffect(() => { let on = true; void client.call("shareState", {}).then(s => { if (on) setList(s.missing); }).catch(() => undefined); return () => { on = false; }; }, [client, version]);
  if (!list.length) return null;
  const answer = async (p: string, choice: "back" | "remove") => { setBusy(true); setError(""); try { setList((await client.call("shareMissing", { pack: p, choice })).missing); await onChange(); } catch (e) { setError(problem(e)); } finally { setBusy(false); } };
  return <>{list.map(x => <Notice key={x.pack} tone="warn" data-testid="missing-rows" data-pack={x.pack} title={t("history.missingTitle", { pack: pack(x.pack) })} actions={<>
    <Button size="sm" variant="primary" disabled={busy} onClick={() => void answer(x.pack, "back")} data-testid="missing-back">{t("history.missingBack")}</Button>
    <Button size="sm" disabled={busy} onClick={() => void answer(x.pack, "remove")} data-testid="missing-remove">{t("history.missingRemove")}</Button></>}>{t("history.missingBody", { count: x.rows })}</Notice>)}
    {error && <Notice tone="bad" role="alert">{say(error)}</Notice>}</>;
}

export function ChangeHistory({ client, version, onChange }: { client: VaultClient; version: string; onChange: () => Promise<void> }) {
  const [page, setPage] = useState<Results["shareHistory"] | null>(null), [query, setQuery] = useState<GridQuery>({}), [busy, setBusy] = useState(false), [error, setError] = useState(""), [done, setDone] = useState("");
  const load = useCallback(async (q: GridQuery, offset = 0) => setPage(await client.call("shareHistory", { offset, grid: q })), [client]);
  useEffect(() => { let on = true; void client.call("shareHistory", { offset: 0, grid: query }).then(p => { if (on) { setPage(p); setError(""); } }).catch(e => { if (on) setError(problem(e)); }); return () => { on = false; }; }, [client, version]); // eslint-disable-line react-hooks/exhaustive-deps -- the query reloads through onQuery
  const run = async (work: () => Promise<void>) => { setBusy(true); setError(""); try { await work(); } catch (e) { setError(problem(e)); } finally { setBusy(false); } };
  const restore = (r: Entry) => void run(async () => { setDone(""); await client.call("shareRestore", { pack: r.pack, id: r.id, part: r.part, key: r.key, field: r.field }); await load(query, page?.offset ?? 0); setDone(t("history.restored", { what: r.what, value: shown(r.type, r.restore === "after" ? r.after : r.before) })); await onChange(); });
  const kind = (r: Entry) => r.kind === "bulk" ? t("history.bulk", { count: Number(r.n) }) : r.kind === "add" ? t("history.added") : r.kind === "delete" ? t("history.deleted") : field(r.field);
  return <Card headingId="history-title" title={t("history.title")} description={t("history.body")} data-testid="change-history" aria-busy={busy || (!page && !error)}>
    {error && <Notice tone="bad" role="alert">{say(error)}</Notice>}
    <p role="status" aria-live="polite" data-testid="history-status">{done}</p>
    {!page ? !error && <Skeleton/> : page.grid.total === "0" ? <EmptyState icon="checkCircle" title={t("history.empty")}/> : <>
      <DataGrid label={t("history.title")} testId="history-grid" rows={page.rows} rowKey={r => r.ref} rowProps={r => ({ "data-state": r.state, "data-kind": r.kind })}
        remote={{ query, onQuery: q => { setQuery(q); void run(() => load(q)); }, meta: page.grid, fetch: g => client.call("shareHistory", { offset: 0, grid: g }).then(v => v.grid) }} columns={[
        { id: "what", name: t("history.what"), value: r => r.what, cell: r => r.kind === "bulk" ? t("history.many") : <strong translate="no">{r.what}</strong> },
        { id: "pack", name: t("history.list"), value: r => r.pack, label: v => pack(v), cell: r => pack(r.pack) },
        { id: "change", name: t("history.change"), value: r => r.change, label: v => KIND[v] ? t(KIND[v]) : field(v), cell: r => <>{kind(r)}{r.state === "replaced" && <> <Badge tone="info">{t("history.state.replaced")}</Badge></>}{r.state === "waiting" && <> <Badge tone="warn">{t("history.state.waiting")}</Badge></>}</> },
        { id: "before", name: t("history.before"), num: true, value: r => r.before, label: v => v, cell: r => r.kind === "bulk" ? "" : <span translate="no">{shown(r.type, r.before)}</span> },
        { id: "after", name: t("history.after"), num: true, value: r => r.after, label: v => v, cell: r => r.kind === "bulk" ? "" : <span translate="no">{shown(r.type, r.after)}</span> },
        { id: "who", name: t("history.who"), value: r => r.who, cell: r => <span translate="no">{r.who}</span> },
        { id: "at", name: t("history.when"), type: "date", value: r => r.at, cell: r => fmt.dateTime(r.at) },
        { id: "actions", name: t("quotes.actions"), cell: r => r.restore && page.restores.includes(r.pack) ? <Button size="sm" disabled={busy} data-testid="history-restore" onClick={() => restore(r)}>{t("history.restore", { value: shown(r.type, r.restore === "after" ? r.after : r.before) })}</Button> : "" },
      ]}/>
      <div className={styles.row}><Button size="sm" disabled={busy || !page.offset} onClick={() => void run(() => load(query, page.offset - PAGE))}>{t("ops.previous")}</Button><Button size="sm" disabled={busy || page.offset + PAGE >= Number(page.grid.matched)} onClick={() => void run(() => load(query, page.offset + PAGE))}>{t("ops.next")}</Button></div>
    </>}
  </Card>;
}
