import { csvDocument } from "../csv";
import type { ReconSummary } from "./aggregate";

/** A snapshot of the visible review, not the full ledger or an approval. */
export function reconciliationCsv(summary: ReconSummary, currency: string) {
  const { checkedAt, lines, invoices, customerMonths, accepted, reconciled, open } = summary;
  const header = ["record","checked_at","currency","lines","invoices","customer_months","accepted_count",
    "reconciled","displayed_open","display_limit","open_total","omitted_open","issue_id","level","scope_key","component","unit",
    "imported","waterfall","source_id","source_row"];
  const rows: unknown[][] = [["summary",checkedAt,currency,lines,invoices,customerMonths,accepted,
    reconciled ? "yes" : "no",open.length,200,summary.openCount,summary.openCount-open.length,...Array(9).fill("")]];
  for (const i of open) {
    const count = i.component === "lines" || i.component === "costed_lines";
    rows.push(["open",checkedAt,currency,...Array(9).fill(""),i.id,i.level,i.scopeKey,i.component,
      count ? "count" : "cents",i.imported,i.waterfall,i.sourceId,i.sourceRow]);
  }
  return "\uFEFF" + csvDocument(header,rows);
}
