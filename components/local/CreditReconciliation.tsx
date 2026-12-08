"use client";

import { useState } from "react";
import { Button, Card, DataTable, Field, Notice } from "@/components/ui/ui";
import { fmt, t, type MessageKey } from "@/lib/i18n";
import { VaultClientError, type VaultClient } from "@/lib/vault/client";
import type { Results } from "@/lib/vault/protocol";

type Review = Results["supplierStatementReview"];
type Match = Review["rows"][number];
const labels: Record<Match["status"], MessageKey> = {
  exact: "creditReview.exact", possible: "creditReview.possible", partial: "creditReview.partial",
  ambiguous: "creditReview.ambiguous", unmatched: "creditReview.unmatched", over: "creditReview.over",
  duplicate: "creditReview.duplicate", recorded: "creditReview.recorded", invalid: "creditReview.invalid",
  currency: "creditReview.currencyMismatch",
};

export function CreditReconciliation({ client, busy, operation, onChanged }: {
  client: VaultClient; busy: boolean; operation: (f: () => Promise<void>) => Promise<void>; onChanged: () => Promise<void>;
}) {
  const [file, setFile] = useState<File>(), [review, setReview] = useState<Review>(), [pending, setPending] = useState<Match>(), [saved, setSaved] = useState<string>();
  const [onlyIssues, setOnlyIssues] = useState(false);
  const ready = review?.rows.filter(row => row.token).length ?? 0;
  const record = (row: Match) => {
    if (!file || !row.token) return;
    const token = row.token;
    setPending(undefined);
    setSaved(undefined);
    void operation(async () => {
      try {
        await client.call("supplierStatementConfirm", { file, row: row.row, token });
      } catch (err) {
        // A changed balance or a second import may invalidate the screen. Never leave old decisions actionable.
        setReview(undefined);
        if (err instanceof VaultClientError && err.code === "SUPPLIER") setReview(await client.call("supplierStatementReview", { file }));
        throw err;
      }
      setSaved(row.credit);
      setReview(undefined);
      setReview(await client.call("supplierStatementReview", { file }));
      await onChanged();
    });
  };
  return <Card title={t("creditReview.title")} description={t("creditReview.help")} data-testid="credit-reconciliation">
    <details>
      <summary>{t("creditReview.open")}</summary>
      <p>{t("creditReview.format")}</p>
      <p><a href="/samples/rebatehq-credit-statement-template.csv" download>{t("creditReview.template")}</a></p>
      <form onSubmit={e => {
        e.preventDefault();
        if (!file) return;
        setReview(undefined); setPending(undefined); setSaved(undefined); setOnlyIssues(false);
        void operation(async () => setReview(await client.call("supplierStatementReview", { file })));
      }}>
        <Field label={t("creditReview.file")}><input type="file" accept=".csv,.xlsx" required disabled={busy} onChange={e => {
          setFile(e.target.files?.[0]); setReview(undefined); setPending(undefined); setSaved(undefined);
        }}/></Field>
        <Button type="submit" disabled={busy || !file || !!pending}>{t("creditReview.preview")}</Button>
      </form>
      {saved && <Notice tone="ok" role="status">{t("creditReview.saved", { credit: saved })}</Notice>}
      {review && <>
        <p role="status">{t("creditReview.count", { total: review.rows.length, ready, code: review.currency })}</p>
        <p data-testid="credit-columns"><strong>{t("creditReview.columnsTitle")}:</strong>{" "}
          {review.columns.map((c, i) => <span key={c.field} translate="no">{i > 0 && "; "}{t("creditReview.columnRead", { header: c.header, field: c.field })}</span>)}</p>
        <label><input type="checkbox" checked={onlyIssues} disabled={busy || !!pending} onChange={e => setOnlyIssues(e.target.checked)}/>{" "}{t("creditReview.filter")}</label>
        {pending?.candidate && pending.cents !== null && <Notice tone="warn" role="status" actions={<>
          <Button disabled={busy} variant="primary" onClick={() => record(pending)}>{t("creditReview.record")}</Button>
          <Button disabled={busy} onClick={() => setPending(undefined)}>{t("common.close")}</Button>
        </>}>{t("creditReview.confirm", { credit: pending.credit, supplier: pending.supplier,
          claim: pending.candidate.reference, amount: fmt.currency(pending.cents, review.currency),
          remaining: fmt.currency(BigInt(pending.candidate.open) - BigInt(pending.cents), review.currency) })}</Notice>}
        <DataTable label={t("creditReview.title")}><thead><tr>
          <th scope="col">{t("rebate.sourceRows")}</th><th scope="col">{t("payment.reference")}</th>
          <th scope="col">{t("payment.received")}</th><th scope="col">{t("payment.amount")}</th>
          <th scope="col">{t("creditReview.claim")}</th><th scope="col">{t("supplier.status")}</th><th scope="col">{t("rebate.actions")}</th>
        </tr></thead><tbody>
          {review.rows.filter(row => !onlyIssues || !row.token && row.status !== "recorded").map(row =>
            <tr key={row.row} data-status={row.status} data-testid="credit-review-row">
              <td>{fmt.int(row.row)}</td><td translate="no">{row.credit}</td><td>{row.date}</td>
              <td>{row.cents !== null && row.currency === review.currency ? fmt.currency(row.cents, review.currency) : [row.amount, row.currency].filter(Boolean).join(" ")}</td>
              <td translate="no">{row.candidate ? <>{row.candidate.reference}<br/>{row.candidate.first} {"–"} {row.candidate.last}</> : row.claimRef}</td>
              <td>{t(labels[row.status])}</td>
              <td>{row.token && <Button size="sm" disabled={busy || !!pending} onClick={() => setPending(row)}>{t("creditReview.inspect")}</Button>}</td>
            </tr>)}
        </tbody></DataTable>
        {onlyIssues && !review.rows.some(row => !row.token && row.status !== "recorded") && <p>{t("creditReview.noIssues")}</p>}
      </>}
    </details>
  </Card>;
}
