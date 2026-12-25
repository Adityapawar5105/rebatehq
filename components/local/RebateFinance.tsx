"use client";
// Roadmap 15.3 (22 Nov 2026): what suppliers actually paid against a claim, and the accrual export for finance.
// Nothing is posted to an accounting system: the person records a remittance here and downloads a file there.
// Pre-pilot audit B1/B2 (5 Dec 2026): a remittance already on the claim is refused before recording, one already on
// another claim of the supplier needs the split confirmed, a retry sends the same request id, a short payment closes
// only through "Settle the rest" with a reason, a void shows what it reverses and asks for a reason, and a claim marked
// paid without the evidence (before v26) says so and can be reopened.
import { useEffect, useRef, useState } from "react";
import type { VaultClient } from "@/lib/vault/client";
import type { Results } from "@/lib/vault/protocol";
import type { ClaimStatus } from "@/lib/rebate/supplier";
import type { Payment, PaymentMethod } from "@/lib/rebate/finance";
import { ADJUST_REASONS, REOPEN_REASONS, VOID_REASONS, type AdjustReason, type ReopenReason, type VoidReason } from "@/lib/rebate/settlement";
import { centsText } from "@/lib/margin/decimal";
import { getLocale, errorText, fmt, t, type MessageKey } from "@/lib/i18n";
import { download } from "./PricingView";
import { businessToday } from "@/lib/vault/today";
import { Button, ButtonLink, Card, DataTable, Field, Grid, Notice } from "@/components/ui/ui";

export const METHODS: Record<PaymentMethod, MessageKey> = { transfer: "payment.method.transfer", cheque: "payment.method.cheque", credit_memo: "payment.method.credit_memo", deduction: "payment.method.deduction", other: "payment.method.other" };
export const ADJUST: Record<AdjustReason, MessageKey> = { short_payment_accepted: "payment.adjust.short_payment_accepted", supplier_deduction: "payment.adjust.supplier_deduction", dispute_written_off: "payment.adjust.dispute_written_off", rounding: "payment.adjust.rounding", other: "payment.adjust.other" };
export const VOID: Record<VoidReason, MessageKey> = { duplicate: "payment.void.duplicate", wrong_amount: "payment.void.wrong_amount", wrong_claim: "payment.void.wrong_claim", payment_returned: "payment.void.payment_returned", other: "payment.void.other" };
const REOPEN: Record<ReopenReason, MessageKey> = { no_payment_evidence: "payment.reopen.no_payment_evidence", wrong_amount: "payment.reopen.wrong_amount", closed_in_error: "payment.reopen.closed_in_error", other: "payment.reopen.other" };
type Operation = (work: () => Promise<void>) => Promise<void>;
type Balance = Results["supplierClaimBalance"];
const label = <K extends string>(map: Record<K, MessageKey>, key: string | null) => key && key in map ? t(map[key as K]) : key ?? "";
const plus = (...v: string[]) => String(v.reduce((s, x) => s + BigInt(x), BigInt(0)));
const noteOk = (reason: string, note: string) => !!reason && (reason !== "other" || !!note.trim());

export function ClaimPayments({ client, claimId, status, manage, busy, operation, onChanged }: { client: VaultClient; claimId: string; status: ClaimStatus; manage: boolean; busy: boolean; operation: Operation; onChanged: () => Promise<void> }) {
  const [balance, setBalance] = useState<Balance | null>(null), [failed, setFailed] = useState(false), [error, setError] = useState("");
  const [form, setForm] = useState({ received: businessToday(), amount: "", reference: "", method: "transfer" as PaymentMethod });
  // One id per payment being entered: a retried request (a timeout, a double submit) records it once.
  const [requestId, setRequestId] = useState(() => crypto.randomUUID()), [split, setSplit] = useState<string[] | null>(null);
  const [adjust, setAdjust] = useState({ amount: "", reason: "" as AdjustReason | "", note: "", id: crypto.randomUUID() });
  const [voiding, setVoiding] = useState<{ payment: Payment; reason: VoidReason | ""; note: string } | null>(null);
  const [reopen, setReopen] = useState<ReopenReason | "">("");
  useEffect(() => { let on = true; setBalance(null); setFailed(false); void client.call("supplierClaimBalance", { id: claimId }).then(b => { if (on) setBalance(b); }).catch(() => { if (on) setFailed(true); }); return () => { on = false; }; }, [client, claimId, status]);
  // "Settle the rest" starts at whatever is still open, and follows it when the balance changes.
  const open = balance?.outstanding;
  useEffect(() => { if (open !== undefined) setAdjust(a => ({ ...a, amount: open === "0" ? "" : centsText(BigInt(open)) })); }, [open]);
  if (!["submitted", "approved", "paid"].includes(status)) return null;
  const payable = status === "submitted" || status === "approved";
  const changed = async (next: Balance) => { setBalance(next); await onChanged(); };
  // Stress test S6 (17 Dec 2026): an error is shown beside the form that caused it (a payment over the open balance under
  // Record payment, a refused write-off under its button), with focus, not at the top of the section, out of view.
  const [errorAt, setErrorAt] = useState<"top" | "payment" | "adjust">("top"), [shown, setShown] = useState(0), errorRef = useRef<HTMLDivElement>(null);
  useEffect(() => { if (!error) return; errorRef.current?.scrollIntoView?.({ block: "nearest" }); errorRef.current?.focus({ preventScroll: true }); }, [error, shown]);
  const act = (work: () => Promise<void>, at: "top" | "payment" | "adjust" = "top") => void operation(async () => { setError(""); try { await work(); } catch (e) { setError(errorText(e)); setErrorAt(at); setShown(n => n + 1); } });
  const errorNode = (at: "top" | "payment" | "adjust") => error && errorAt === at ? <div ref={errorRef} tabIndex={-1}><Notice tone="warn" role="alert" data-testid="claim-payment-error">{error}</Notice></div> : null;
  const record = (asSplit: boolean) => act(async () => {
    await changed(await client.call("supplierPaymentRecord", { input: { claim: claimId, ...form, id: requestId, split: asSplit } }));
    setForm(f => ({ ...f, amount: "", reference: "" })); setRequestId(crypto.randomUUID()); setSplit(null);
  }, "payment");
  const submit = () => act(async () => {
    setSplit(null);
    const check = await client.call("supplierPaymentCheck", { input: { claim: claimId, reference: form.reference } });
    if (check.duplicate) throw new Error(t("payment.duplicate", { reference: check.duplicate.reference, amount: fmt.currency(check.duplicate.amount), date: fmt.date(check.duplicate.received) }));
    if (check.otherClaims.length) { setSplit(check.otherClaims); return; }
    await changed(await client.call("supplierPaymentRecord", { input: { claim: claimId, ...form, id: requestId } }));
    setForm(f => ({ ...f, amount: "", reference: "" })); setRequestId(crypto.randomUUID());
  }, "payment");
  return <section data-testid="claim-payments" aria-busy={!balance && !failed}>
    <h3>{t("payment.heading")}</h3>
    <p>{t("payment.help")}</p>
    {failed && <Notice tone="warn" role="alert">{t("supplier.loadFailed")}</Notice>}
    {errorNode("top")}
    {balance && <>
      <p data-testid="claim-balance" data-outstanding={balance.outstanding} data-paid={balance.paid} data-adjusted={balance.adjusted}>{t("payment.claimed")}: <strong>{fmt.currency(balance.claimed)}</strong> · {t("payment.paid")}: <strong>{fmt.currency(balance.paid)}</strong>
        {balance.adjusted !== "0" && <> · {t("payment.adjusted")}: <strong data-testid="claim-adjusted">{fmt.currency(balance.adjusted)}</strong></>} · {t("payment.outstanding")}: <strong>{fmt.currency(balance.outstanding)}</strong>
        {balance.daysPastDue !== null && <> · <strong data-testid="claim-past-due">{t("payment.pastDue", { count: balance.daysPastDue })}</strong></>}</p>
      {balance.unsupported && <Notice tone="warn" data-testid="claim-unsupported" title={t("exceptions.unsupported", { open: fmt.currency(balance.outstanding) })}
        actions={manage && <><select aria-label={t("payment.reason")} value={reopen} onChange={e => setReopen(e.target.value as ReopenReason | "")} data-testid="claim-reopen-reason"><option value="">{t("payment.reason")}</option>{REOPEN_REASONS.map(r => <option key={r} value={r}>{t(REOPEN[r])}</option>)}</select>
          <Button disabled={busy || !reopen} data-testid="claim-reopen" onClick={() => act(async () => { await client.call("supplierClaimReopen", { id: claimId, reason: reopen as ReopenReason }); setReopen(""); await onChanged(); })}>{t("payment.reopen")}</Button></>}>
        {t("payment.unsupported", { settled: fmt.currency(plus(balance.paid, balance.adjusted)), claimed: fmt.currency(balance.claimed), open: fmt.currency(balance.outstanding) })}</Notice>}
      {balance.payments.length ? <DataTable label={t("payment.heading")}><thead><tr><th scope="col">{t("payment.received")}</th><th scope="col">{t("payment.amount")}</th><th scope="col">{t("payment.reference")}</th><th scope="col">{t("payment.method")}</th><th scope="col">{t("payment.recordedBy")}</th>{manage && <th scope="col">{t("rebate.actions")}</th>}</tr></thead>
        <tbody>{balance.payments.map(p => <tr key={p.id} data-testid="claim-payment-row" data-voided={p.voided ? "yes" : "no"} data-kind={p.kind}><td>{fmt.date(p.received)}</td><td>{p.voided ? <s>{fmt.currency(p.amount)}</s> : fmt.currency(p.amount)}</td>
          <td translate={p.kind === "payment" ? "no" : undefined}>{p.kind === "adjustment" ? label(ADJUST, p.reason) : p.reference}{p.note && <> · {p.note}</>}</td>
          <td>{p.kind === "adjustment" ? t("payment.kind.adjustment") : t(METHODS[p.method])}{p.voided && <> · <span data-testid="claim-payment-voided">{t("payment.voidedBy", { name: p.voidedBy ?? "", reason: label(VOID, p.voidReason) })}{p.voidNote && <> · {p.voidNote}</>}</span></>}</td>
          <td>{p.recordedBy}</td>
          {manage && <td>{!p.voided && <Button size="sm" disabled={busy} data-testid="claim-payment-void" onClick={() => { setError(""); setVoiding({ payment: p, reason: "", note: "" }); }}>{t("payment.void")}</Button>}</td>}</tr>)}</tbody></DataTable>
        : <p>{t("payment.none")}</p>}
      {manage && voiding && <Notice tone="warn" data-testid="claim-void-confirm" title={t("payment.voidConfirm", { reference: voiding.payment.kind === "adjustment" ? label(ADJUST, voiding.payment.reason) : voiding.payment.reference, amount: fmt.currency(voiding.payment.amount), date: fmt.date(voiding.payment.received), open: fmt.currency(plus(balance.outstanding, voiding.payment.amount)) })}>
        <Grid>
          <Field label={t("payment.reason")}><select required value={voiding.reason} onChange={e => setVoiding(v => v && { ...v, reason: e.target.value as VoidReason | "" })} data-testid="claim-void-reason"><option value="">{t("payment.reason")}</option>{VOID_REASONS.map(r => <option key={r} value={r}>{t(VOID[r])}</option>)}</select></Field>
          <Field label={t("payment.note")}><input maxLength={200} value={voiding.note} onChange={e => setVoiding(v => v && { ...v, note: e.target.value })} data-testid="claim-void-note"/></Field>
        </Grid>
        <Button variant="danger" disabled={busy || !noteOk(voiding.reason, voiding.note)} data-testid="claim-void-do" onClick={() => act(async () => { const v = voiding; await changed(await client.call("supplierPaymentVoid", { id: v.payment.id, input: { reason: v.reason as VoidReason, note: v.note.trim() || undefined } })); setVoiding(null); })}>{t("payment.voidDo")}</Button>
        <Button onClick={() => setVoiding(null)}>{t("payment.cancel")}</Button>
      </Notice>}
      {manage && payable && balance.outstanding !== "0" && <form data-testid="claim-payment-form" onSubmit={e => { e.preventDefault(); submit(); }}>
        <Grid>
          <Field label={t("payment.received")}><input type="date" required max={businessToday()} value={form.received} onChange={e => setForm(f => ({ ...f, received: e.target.value }))} data-testid="payment-received"/></Field>
          <Field label={t("payment.amount")}><input inputMode="decimal" required value={form.amount} onChange={e => { setSplit(null); setForm(f => ({ ...f, amount: e.target.value })); }} data-testid="payment-amount"/></Field>
          <Field label={t("payment.reference")}><input required maxLength={100} value={form.reference} onChange={e => { setSplit(null); setForm(f => ({ ...f, reference: e.target.value })); }} data-testid="payment-reference"/></Field>
          <Field label={t("payment.method")}><select value={form.method} onChange={e => setForm(f => ({ ...f, method: e.target.value as PaymentMethod }))} data-testid="payment-method">{(Object.keys(METHODS) as PaymentMethod[]).map(m => <option key={m} value={m}>{t(METHODS[m])}</option>)}</select></Field>
        </Grid>
        {split ? <Notice tone="warn" data-testid="payment-split-confirm">{t("payment.splitAsk", { reference: form.reference.trim(), claims: split.join(", ") })}{" "}
          <Button variant="primary" disabled={busy} data-testid="payment-split-record" onClick={() => record(true)}>{t("payment.splitRecord")}</Button><Button onClick={() => setSplit(null)}>{t("payment.cancel")}</Button></Notice>
          : <Button type="submit" variant="primary" disabled={busy} data-testid="payment-record">{t("payment.record")}</Button>}
        {errorNode("payment")}
      </form>}
      {manage && payable && balance.outstanding !== "0" && <form data-testid="claim-adjust-form" onSubmit={e => { e.preventDefault(); act(async () => { await changed(await client.call("supplierClaimAdjust", { input: { claim: claimId, amount: adjust.amount, reason: adjust.reason as AdjustReason, note: adjust.note.trim() || undefined, id: adjust.id } })); setAdjust(a => ({ ...a, reason: "", note: "", id: crypto.randomUUID() })); }, "adjust"); }}>
        <h4>{t("payment.adjustHeading")}</h4>
        <p>{t("payment.adjustHelp")}</p>
        <Grid>
          <Field label={t("payment.adjustAmount")}><input inputMode="decimal" required value={adjust.amount} onChange={e => setAdjust(a => ({ ...a, amount: e.target.value }))} data-testid="adjust-amount"/></Field>
          <Field label={t("payment.reason")}><select required value={adjust.reason} onChange={e => setAdjust(a => ({ ...a, reason: e.target.value as AdjustReason | "" }))} data-testid="adjust-reason"><option value="">{t("payment.reason")}</option>{ADJUST_REASONS.map(r => <option key={r} value={r}>{t(ADJUST[r])}</option>)}</select></Field>
          <Field label={t("payment.note")}><input maxLength={200} value={adjust.note} onChange={e => setAdjust(a => ({ ...a, note: e.target.value }))} data-testid="adjust-note"/></Field>
        </Grid>
        <Button type="submit" disabled={busy || !noteOk(adjust.reason, adjust.note)} data-testid="adjust-record">{t("payment.adjustRecord")}</Button>
        {errorNode("adjust")}
      </form>}
    </>}
  </section>;
}

/** Settlement exceptions to clear before trusting the open balances (pre-pilot audit): claims marked paid without full
 * payment, and remittances recorded more than once on one claim. Shown only when there are some. */
export function SettlementExceptions({ client, version, busy, onReview }: { client: VaultClient; version: string; busy: boolean; onReview: (id: string) => void }) {
  const [list, setList] = useState<Results["supplierSettlementExceptions"]>([]);
  useEffect(() => { let on = true; void client.call("supplierSettlementExceptions", {}).then(v => { if (on) setList(v); }).catch(() => { if (on) setList([]); }); return () => { on = false; }; }, [client, version]);
  if (!list.length) return null;
  return <Card title={t("exceptions.heading")} description={t("exceptions.help")} data-testid="settlement-exceptions">
    <DataTable label={t("exceptions.heading")}><thead><tr><th scope="col">{t("supplier.reference")}</th><th scope="col">{t("supplier.supplier")}</th><th scope="col">{t("exceptions.issue")}</th><th scope="col">{t("payment.recordedBy")}</th><th scope="col">{t("rebate.actions")}</th></tr></thead>
      <tbody>{list.map(x => <tr key={x.kind + x.claimId + (x.remittance ?? "")} data-testid="settlement-exception" data-kind={x.kind}><td translate="no">{x.claim}</td><td translate="no">{x.supplier}</td>
        <td>{x.kind === "unsupported_paid" ? t("exceptions.unsupported", { open: fmt.currency(x.open) }) : t("exceptions.duplicate", { reference: x.remittance ?? "", count: x.entries, amount: fmt.currency(x.amount) })}</td>
        <td>{x.actors}</td><td><Button size="sm" disabled={busy} onClick={() => onReview(x.claimId)}>{t("exceptions.review")}</Button></td></tr>)}</tbody></DataTable>
  </Card>;
}

function FinanceReturn({ original }: { original: Blob }) {
  const [result, setResult] = useState(""), [reading, setReading] = useState(false);
  async function compare(returned: File) {
    setReading(true);
    setResult("");
    try {
      const { compareFinanceReturn, MAX_COMPARE_BYTES } = await import("@/lib/rebate/finance-return");
      if (Math.max(original.size,returned.size) > MAX_COMPARE_BYTES) {
        setResult(t("finance.compareInvalid"));
        return;
      }
      const [source, destination] = await Promise.all([original.text(),returned.text()]);
      const counts = compareFinanceReturn(source,destination);
      setResult(counts ? t("finance.compared", counts) : t("finance.compareInvalid"));
    } catch {
      setResult(t("finance.compareInvalid"));
    } finally { setReading(false); }
  }
  return <details>
    <summary>{t("finance.compare")}</summary>
    <label>{t("finance.compareScope")}<input data-testid="finance-return" type="file" accept=".csv" disabled={reading}
      onChange={e => { const selected = e.target.files?.[0]; e.target.value = ""; if (selected) void compare(selected); }}/></label>
    <p role="status" data-testid="finance-comparison">{result}</p>
  </details>;
}

export function FinanceExport({ client, busy, operation }: { revision: string; client: VaultClient; busy: boolean; operation: Operation }) {
  // Stress test S29 (17 Dec 2026): the receipt showed the screen's own refresh counter as "Revision 0.0" and the raw
  // timestamp; it now gives the currency, the claim count and the local date and time the file was made.
  const receipt = (f: { currency: string; at: string; claims: string }) =>
    t("finance.receipt", { currency: f.currency, at: fmt.dateTime(f.at), claims: fmt.int(f.claims) });
  const [file, setFile] = useState<{ receipt: string; name: string; url: string; blob: Blob; format: string; rows: string } | null>(null);
  useEffect(() => () => { if (file) URL.revokeObjectURL(file.url); }, [file]);
  const make = (format: "csv" | "xlsx") => void operation(async () => { const f = await client.call("rebateFinanceExport", { format }); setFile({ receipt: receipt(f), name: f.name, blob: f.blob, url: URL.createObjectURL(f.blob), format, rows: f.rows }); });
  const [book, setBook] = useState<{ receipt: string; name: string; url: string; claims: string; drafts:string; prepared:string; totals: Results["rebateControllerExport"]["totals"] } | null>(null);
  useEffect(() => () => { if (book) URL.revokeObjectURL(book.url); }, [book]);
  const makeController = () => void operation(async () => { const f = await client.call("rebateControllerExport", { locale: getLocale() }); setBook({ receipt: receipt(f), name: f.name, url: URL.createObjectURL(f.blob), claims: f.claims, drafts:f.drafts, prepared:f.prepared, totals: f.totals }); });
  return <Card title={t("finance.heading")} description={t("finance.help")} data-testid="finance-export">
    <p>{t("finance.packageHelp")}</p>
    <Button variant="primary" icon="download" disabled={busy} data-testid="finance-package" onClick={() => void operation(async () => {
      const bundle = await client.call("rebateFinancePackage",{locale:getLocale()});
      download(bundle.name,bundle.blob);
    })}>{t("finance.package")}</Button>
    <Button disabled={busy} onClick={() => make("xlsx")}>{t("finance.xlsx")}</Button>
    <Button disabled={busy} onClick={() => make("csv")} data-testid="finance-csv">{t("finance.csv")}</Button>
    <Button disabled={busy} onClick={makeController} data-testid="controller-xlsx">{t("controller.button")}</Button>
    {!busy && book && <><p data-testid="controller-ready">{t("controller.ready", { claims: Number(book.claims), expected: fmt.currency(book.totals.expected), received: fmt.currency(book.totals.received), writtenOff: fmt.currency(book.totals.writtenOff), owed: fmt.currency(book.totals.owed) })} {" "}{t("controller.excluded", { drafts:Number(book.drafts), prepared:Number(book.prepared) })} · {book.receipt}</p><ButtonLink variant="primary" href={book.url} onClick={e => { e.currentTarget.download = book.name; }} data-testid="controller-download">{t("controller.download")}</ButtonLink></>}
    {!busy && file && <><p data-testid="finance-rows">{t("finance.ready", { count: Number(file.rows) })} · {file.receipt}</p><ButtonLink variant="primary" href={file.url} onClick={e => { e.currentTarget.download = file.name; }} data-testid="finance-download">{t("finance.download", { format: file.format.toUpperCase() })}</ButtonLink>
      {file.format === "csv" && <FinanceReturn key={file.url} original={file.blob}/>}</>}
  </Card>;
}
