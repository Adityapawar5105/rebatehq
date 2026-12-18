"use client";
// Open Playground, Phase 2 (blueprint section 22, item 44 (4)): the owner checks one of their own invoice exports in this
// tab. The file goes through the normal import path into the tab's in-memory vault, after the sample is taken out, so the
// results come from their file alone. Columns are matched automatically; the owner confirms the source currency before any check. Results separate definite losses from findings worth reviewing, and every
// amount opens its invoice lines. Nothing is saved or sent: reloading the page brings the sample back.
import { currencyHeader, billedHeader, isNetHeader } from "@/lib/studio/mapper";
import { CsvWriter } from "@/lib/studio/rows";
import { isoDate, normalizeHeader } from "@/lib/studio/formats";
import { CURRENCIES } from "@/lib/vault/currency";
import { useEffect, useState } from "react";
import type { VaultClient } from "@/lib/vault/client";
import type { VaultStatus } from "@/lib/vault/protocol";
import type { FileView } from "@/lib/studio/studio";
import type { Finding } from "@/lib/margin/leaks";
import { monthsBack, type DemoAudit } from "@/lib/vault/demo";
import { VaultClientError } from "@/lib/vault/client";
import { CAPS } from "@/lib/vault/protocol";
import { businessToday } from "@/lib/vault/today";
import { fmt, msg, say, t } from "@/lib/i18n";
import { Icon } from "@/components/ui/Icon";
import { Button, ButtonLink, Card, FilePick, Grid, Notice, StatTile } from "@/components/ui/ui";
import { MappingEditor, type Patch } from "./ImportStudio";
import { MathView } from "./MarginView";
import { PILOT_URL, closeTour } from "./Playground";
import { useNearError } from "./useNearError";
import styles from "./vault.module.css";

const ACCEPT = ".csv,.tsv,.txt,.xlsx,.xlsm,.xls,.xlsb,.ods";
/** The most lines one Playground tab checks: the Scale plan's import limit (P3). */
const CAP = CAPS.scale.lines;
type Props = { client: VaultClient; busy: boolean; own: boolean; operation: (work: () => Promise<void>) => Promise<void>; onStatus: (s: VaultStatus) => void };

/** The column recipe of the last file checked in this tab. Kept in memory only, so it is gone when the tab closes. */
let skipped = "0";
/** Stress test plan F4: the counts of the last check that left rows out (read = loaded + rejected; skipped rows are blank). */
let leftOut: { read: string; loaded: string; rejected: string; skipped: string } | null = null;
/** QA retest N8: the last check's warnings (dates or amounts outside a sensible range, and the like), shown with the results. */
let checkWarnings: string[] = [];
let mappedCost = false;
let keptRecipe: string | null = null;
const RECIPE_FILE_NAME = "rebatehq-column-recipe.json";
function saveText(name: string, text: string | Blob) {
  const url = URL.createObjectURL(typeof text === "string" ? new Blob([text], { type: "application/json" }) : text), a = document.createElement("a");
  a.href = url; a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function OwnFile({ client, busy, own, operation, onStatus }: Props) {
  const [corrections, setCorrections] = useState<Blob | null>(null);
  const [provider, setProvider] = useState(""), [effective, setEffective] = useState("");
  const [start, setStart] = useState(""), [end, setEnd] = useState("");
  const invalidRange = !!(start || end) && (isoDate(start, "YYYY-MM-DD") !== start || isoDate(end, "YYYY-MM-DD") !== end || start > end);
  const dates = <fieldset disabled={busy}>
    <legend>{t("own.period")}</legend>
    <div className={styles.row}>
      <label>{t("studio.importDatesFrom")}<input type="date" data-testid="own-from" value={start} onChange={e => setStart(e.target.value)}/></label>
      <label>{t("studio.to")}<input type="date" data-testid="own-to" value={end} onChange={e => setEnd(e.target.value)}/></label>
    </div>
    {invalidRange && <p role="alert">{t("import.chooseARealStart")}</p>}
  </fieldset>;
  /** F4: a refused file that still has valid rows can be checked on those rows alone, with the rest left out. */
  const [partial, setPartial] = useState<{ loaded: string; rejected: string } | null>(null);
  const [file, setFile] = useState<FileView | null>(null), [stage, setStage] = useState<"pick" | "check" | "big">("pick"), [audit, setAudit] = useState<DemoAudit | null>(null), [lines, setLines] = useState<Finding | null>(null), [over, setOver] = useState(false);
  // Coming back to this page after a check shows the same results, read again from the tab's vault.
  useEffect(() => { if (own && !audit) void client.call("demoAudit", {}).then(setAudit).catch(() => undefined); }, [own]);
  const workspace = "USD"; // The public Playground always starts in USD.
  const [source, setSource] = useState("USD"), [rate, setRate] = useState("1");
  const patch = (id: string) => async (data: Patch) => { const s = await client.call("studioUpdate", { id, ...data }); setFile(s.files[0] ?? null); };
  // Stress test plan F5: a refused check is shown under the Check button, with focus, not at the top of the page.
  const checkError = useNearError(operation, "own-check-error");
  // QA retest N4: a file refused as it is read (a PDF renamed .csv) is shown under the drop zone, not at the top of the page.
  const pickError = useNearError(operation, "own-pick-error");
  /** Stress test plan F7: once the sample was taken out for a check that then failed, put it back (the staged file stays).
   *  Returns the note to add to the error, or "" when nothing was put back. A failed restore never hides the real error. */
  const restoreSample = async () => {
    try { const out = await client.call("demoRestore", {}); onStatus(out.status); return out.restored ? msg("own.sampleBack") : ""; }
    catch { return ""; }
  };

  /** Read the file and match its columns as invoice lines. */
  const add = (picked: File | undefined) => { if (!picked) return; closeTour(); void pickError.run(async () => {
    setCorrections(null); setProvider(""); setEffective(""); setStart(""); setEnd(""); setAudit(null); setLines(null); await client.call("studioClear", {});
    let s = await client.call("studioAdd", { files: [picked] }), f = s.files[0];
    if (f && f.role !== "sales_history") { s = await client.call("studioUpdate", { id: f.id, role: "sales_history" }); f = s.files[0]; }
    setFile(f ?? null);
    if (!f) return;
    const keys = f.headers.map(normalizeHeader);
    const at = keys.findIndex(currencyHeader);
    const first = f.preview.find(r => r.row > f.headerRowNumber)?.cells[at]?.trim().toUpperCase();
    const code = first && CURRENCIES.includes(first) ? first : f.settings.sourceCurrency ?? "USD";
    setSource(code); setRate(code === f.settings.sourceCurrency ? "1" : "");
    setStage("check");
  }); };
  /** Empty the tab, load the file, and read what it shows. `from` limits a large file to its recent months. */
  async function check(f: FileView, from?: string, to: string | null = null, acceptRejected = false) {
    setCorrections(null); setPartial(null);
    // Stress test S7 (17 Dec 2026): the person ticks "I checked this mapping" themselves; the check never ticks it for them.
    if (f.needsConfirmation && !f.confirmed) throw new Error(msg("own.confirmFirst"));
    if (!f.loadable) { setStage("check"); return; }
    // The normalizer enforces the exact cap after date filtering. Samples can overestimate.
    await client.call("studioUpdate", { id: f.id, range: { from: from || null, to } });
    // Phase 3: keep the column choices (header names and field choices only) before the batch is loaded and cleared.
    keptRecipe = await client.call("recipeExport", { id: f.id, name: t("own.recipe.name") }).then(r => r.text, () => null);
    await client.call("demoClear", source !== workspace && provider.trim() && effective
      ? { rateEvidence: { provider: provider.trim(), effective } } : {});
    // From here on the sample is out of the tab: every failure below puts it back (F7).
    // Phase 4: once the sample is out, a failed load would leave an empty tab with no way back but a reload, so say so.
    let done;
    try {
      const { report } = await client.call("studioPlan", {});
      if (!report) throw new Error(msg("import.reviewTheBatchAgain"));
      if (report.rejected !== "0") {
        const csv = new CsvWriter("download");
        csv.header(["row", "column", "reason", "valid_rows", "rejected_rows", "skipped_rows", "reported_issues", "included_issues"]);
        for (const entry of report.files) {
          for (const issue of entry.issues) {
            csv.row([String(issue.row), issue.column, say(issue.message), entry.rowsLoaded, entry.rowsRejected,
              entry.rowsSkipped, entry.issueCount, String(entry.issues.length)], issue.row);
          }
        }
        if (csv.rows) setCorrections(new Blob(["\uFEFF", csv.blob()], {type:"text/csv;charset=utf-8"}));
      }
      if (report.rejected !== "0" && !acceptRejected) {
        if (report.loaded !== "0") setPartial({ loaded: report.loaded, rejected: report.rejected });
        const issues = report.files.flatMap(r => r.issues).slice(0, 5)
          .map(i => "#" + i.row + " " + i.column + " · " + say(i.message)).join(" / ");
        throw new Error(t("own.rejected", { loaded: fmt.int(report.loaded), rejected: fmt.int(report.rejected), issues }));
      }
      done = await client.call("studioCommit", { acknowledge: acceptRejected });
      skipped = report.files[0]?.rowsSkipped ?? "0";
      leftOut = report.rejected !== "0" ? { read: report.files[0]?.rowsRead ?? "0", loaded: report.loaded, rejected: report.rejected, skipped } : null;
      checkWarnings = report.warnings;
    } catch (e) {
      const back = await restoreSample();
      if (e instanceof VaultClientError && e.code === "ROW_CAP") {
        setStage("big");
        if (!from) return;
        throw new Error(t("own.split") + (back ? " " + back : ""));
      }
      throw new Error(msg("own.failed", { reason: e instanceof Error && e.message ? e.message : msg("common.operationFailed") }) + (back ? " " + back : "")); }
    mappedCost = f.fields.some(field => field.field === "cost_amount" && field.source.kind !== "none");
    onStatus(done.status);
    setAudit(await client.call("demoAudit", {})); setStage("pick"); setFile(null);
  }

  if (audit) return <>
    {lines && <MathView client={client} target={{ leak: lines }} onClose={() => setLines(null)}/>}
    <Card headingId="own-results-heading" title={t("own.result.title")} data-testid="own-results">
      <p data-testid="own-scope">{audit.from && audit.to ? t("own.result.scope", { lines: fmt.int(audit.lines), from: fmt.date(audit.from), to: fmt.date(audit.to) }) : t("own.result.empty")}</p>
      {skipped !== "0" && <Notice tone="warn">{t("studio.skipped")} · {fmt.int(skipped)}</Notice>}
      {leftOut && <Notice tone="warn" data-testid="own-left-out" actions={corrections && <Button size="sm" icon="download" data-testid="own-left-out-download" onClick={() => saveText("rebatehq-corrections.csv", corrections)}>{t("own.corrections")}</Button>}>
        {t("own.leftOut", { read: fmt.int(leftOut.read), loaded: fmt.int(leftOut.loaded), count: Number(leftOut.rejected) })} {t("own.correctionScope")}</Notice>}
      {checkWarnings.length > 0 && <Notice tone="warn" data-testid="own-warnings"><ul>{checkWarnings.map(w => <li key={w}>{say(w)}</li>)}</ul></Notice>}
      {audit.fx && <p data-testid="own-fx">{t("fx.provenance", { source: audit.fx.source, rate: audit.fx.rate, workspace: audit.fx.workspace })} · {audit.fx.at}
        {audit.fx.source !== audit.fx.workspace && <> · {audit.fx.evidence ? t("own.evidence", { ...audit.fx.evidence }) : t("own.unverified")}</>}</p>}
      <StatTile label={t("own.total")} value={fmt.currency(audit.dedupedCents)} valueProps={{ "data-testid": "own-total" }}/>
      <Grid min={200}>
        <StatTile label={t("own.result.definite")} value={fmt.currency(audit.definiteCents)} hint={t("own.result.definiteHint")} valueProps={{ "data-testid": "own-definite" }}/>
        <StatTile label={t("own.result.review")} value={fmt.currency(audit.reviewCents)} hint={t("own.result.reviewHint")} valueProps={{ "data-testid": "own-review" }}/>
      </Grid>
      {audit.uncosted !== "0" && <Notice tone="warn" data-testid="own-uncosted">{t("own.result.noCost", { count: Number(audit.uncosted) })}{" "}
        {t(mappedCost ? "own.costBlank" : "own.costMissing")}
        {audit.missingCosts.length > 0 && <details>
          <summary>{t("own.costRows", { count: audit.missingCosts.length })}</summary>
          <ul>{audit.missingCosts.map(r => <li key={r.row}>{t("own.costLine", r)}</li>)}</ul>
        </details>}</Notice>}
      <Group title={t("own.result.definite")} list={audit.definite} open={setLines} testId="own-definite-list"/>
      <Group title={t("own.result.review")} list={audit.review} open={setLines} testId="own-review-list"/>
      <p className={styles.muted}>{t("own.result.overlap")}</p>
      {keptRecipe && <Notice tone="info" data-testid="own-recipe" title={t("own.recipe.title")} actions={<Button size="sm" icon="download" data-testid="own-recipe-save" onClick={() => saveText(RECIPE_FILE_NAME, keptRecipe!)}>{t("own.recipe.save")}</Button>}>
        <p>{t("own.recipe.body")}</p>
      </Notice>}
      <div className={styles.row}>
        <ButtonLink size="sm" variant="primary" href={PILOT_URL} target="_blank" rel="noopener noreferrer">{t("demo.bar.pilot")}</ButtonLink>
        <ButtonLink size="sm" href="#margin">{t("own.result.margin")}</ButtonLink>
        <Button size="sm" variant="ghost" disabled={busy} onClick={() => setAudit(null)}>{t("own.result.again")}</Button>
        <Button size="sm" variant="ghost" onClick={() => location.reload()}>{t("own.result.sample")}</Button>
      </div>
    </Card>
  </>;

  return <Card headingId="own-heading" title={t("own.title")} data-testid="own-file">
    <p>{t("own.intro")}</p>
    <p className={styles.muted}>{t("own.needs")}</p>
    {stage === "pick" && <div className={styles.drop} data-over={over || undefined} onDragOver={e => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)}
      onDrop={e => { e.preventDefault(); setOver(false); if (!busy) add(e.dataTransfer.files[0]); }}>
      <span aria-hidden="true"><Icon name="upload" size={22}/></span>
      <p><strong>{t("own.drop")}</strong></p>
      <FilePick primary label={t("own.choose")} data-testid="own-pick" accept={ACCEPT} disabled={busy} onChange={e => { const f = e.target.files?.[0]; e.target.value = ""; add(f); }}/>
      <p className={styles.small} data-testid="own-privacy"><Icon name="shield" size={14}/> {t("own.privacy")}</p>
    </div>}
    {stage === "pick" && pickError.node}
    {stage === "pick" && <p className={styles.muted}>{t("own.replaces")}</p>}
    {corrections && stage !== "pick" && <Notice tone="warn" actions={<Button data-testid="own-corrections" icon="download" onClick={() => saveText("rebatehq-corrections.csv", corrections)}>{t("own.corrections")}</Button>}>{t("own.correctionScope")}</Notice>}
    {stage === "check" && file && <div data-testid="own-check">
      <h3>{t("own.check.title")}</h3>
      <p>{t("own.check.body", { name: file.name })}</p>
      {file.reason && <Notice tone="warn">{say(file.reason)}</Notice>}
      {/* Stress test S20: what the import noticed about the file (dates that read two ways, a heading used twice, too many columns). */}
      {file.notices.length > 0 && <Notice tone="warn" data-testid="own-notices"><ul>{file.notices.map(n => <li key={n}>{say(n)}</li>)}</ul></Notice>}
      {file.headers.map(normalizeHeader).some(isNetHeader) && <Notice tone="warn">{t("own.net")}</Notice>}
      {file.headers.map(normalizeHeader).some(billedHeader) && <Notice tone="warn">{t("own.billed")}</Notice>}
      {/* Stress test plan F8: say which column each row's currency is read from, before the check. */}
      {(() => { const at = file.headers.map(normalizeHeader).findIndex(currencyHeader); return at >= 0 && <p className={styles.small} data-testid="own-currency-column">{t("own.currencyColumn", { column: `${file.columnLabels[at] ?? ""} (${file.headers[at]})`, currency: source })}</p>; })()}
      <>
        <label>{t("fx.source")}<select data-testid="own-currency" disabled={busy} value={source} onChange={e => {setSource(e.target.value); setRate(e.target.value === workspace ? "1" : "");}}>{CURRENCIES.map(c => <option key={c}>{c}</option>)}</select></label>
        {source !== workspace && <label>{t("fx.rate")} ({source} → {workspace})<input data-testid="own-rate" disabled={busy} inputMode="decimal" value={rate} onChange={e => setRate(e.target.value)}/></label>}
      </>
      {dates}
      {source !== workspace && <div className={styles.row}>
        <label>{t("own.provider")}<input data-testid="own-provider" disabled={busy} maxLength={48} value={provider} onChange={e => setProvider(e.target.value)}/></label>
        <label>{t("own.effective")}<input type="date" data-testid="own-effective" disabled={busy} value={effective} onChange={e => setEffective(e.target.value)}/></label>
      </div>}
      <MappingEditor file={file} busy={busy} patch={patch(file.id)}/>
      <div className={styles.row}>
        <Button variant="primary" data-testid="own-check-go" disabled={busy || invalidRange || (source !== workspace && !!(provider.trim() || effective) &&
            (!provider.trim() || isoDate(effective,"YYYY-MM-DD") !== effective)) || file.missing.length > 0 || file.noData || !rate.trim()} onClick={() => void checkError.run(async () => {
          const updated = await client.call("studioUpdate", { id: file.id, settings: { sourceCurrency: source, fxRate: rate } });
          setFile(updated.files[0]);
          await check(updated.files[0], start, end || null);
        })}>{t("own.check.go")}</Button>
        <Button variant="ghost" disabled={busy} onClick={() => { checkError.clear(); setPartial(null); setStage("pick"); setFile(null); void client.call("studioClear", {}); }}>{t("own.cancel")}</Button>
      </div>
      {checkError.node}
      {partial && <div className={styles.row}><Button data-testid="own-load-valid" disabled={busy} onClick={() => void checkError.run(async () => {
          const updated = await client.call("studioUpdate", { id: file.id, settings: { sourceCurrency: source, fxRate: rate } });
          setFile(updated.files[0]);
          await check(updated.files[0], start, end || null, true);
        })}>{t("own.loadValid", { loaded: fmt.int(partial.loaded), rejected: fmt.int(partial.rejected), count: Number(partial.rejected) })}</Button></div>}
    </div>}
    {stage === "big" && file && <div data-testid="own-big">
      <h3 role="alert">{t("own.big.title")}</h3>
      <p>{t("own.big.body", { cap: fmt.int(String(CAP)) })}</p>
      {dates}
      <Button variant="primary" data-testid="own-range-go" disabled={busy || invalidRange || !start || !end} onClick={() => void checkError.run(() => check(file, start, end))}>{t("own.check.go")}</Button>
      <div className={styles.row}>{[12, 6, 3].map(n => <Button key={n} disabled={busy} onClick={() => void checkError.run(() => check(file, monthsBack(businessToday(), n)))}>{t("own.big.months", { count: n })}</Button>)}
        <Button variant="ghost" disabled={busy} onClick={() => { checkError.clear(); setStage("pick"); setFile(null); void client.call("studioClear", {}); }}>{t("own.cancel")}</Button></div>
      {checkError.node}
    </div>}
  </Card>;
}

function Group({ title, list, open, testId }: { title: string; list: Finding[]; open: (f: Finding) => void; testId: string }) {
  return <section data-testid={testId}>
    <h3>{title}</h3>
    {!list.length ? <p className={styles.muted}>{t("own.result.none")}</p> : <div className={styles.tableWrap}><table className={styles.table}>
      <thead><tr><th scope="col">{t("own.result.finding")}</th><th scope="col">{t("own.result.lines")}</th><th scope="col">{t("own.result.amount")}</th></tr></thead>
      <tbody>{list.map(f => <tr key={f.id}>
        <td className={styles.wrap}><strong>{say(f.title)}</strong><br/><span className={styles.muted}>{say(f.label)}</span></td>
        <td>{fmt.int(f.lines)}</td>
        <td><button type="button" className={styles.linkish} onClick={() => open(f)} aria-label={t("own.result.openLines", { amount: fmt.currency(f.cents) })}>{fmt.currency(f.cents)}</button></td>
      </tr>)}</tbody>
    </table></div>}
  </section>;
}
