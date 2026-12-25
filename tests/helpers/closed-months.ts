// A small, valid closed month for tests that do not need real sales.
import type { MonthContent } from "../../lib/sharing/months";
import { smallResults } from "./shared-results";
export function smallMonth(change: Partial<MonthContent> = {}): MonthContent {
  const r = smallResults(500), l = r.all;
  return { v: "1", month: "2026-11", revision: "1", replaces: null, by: r.by, at: "2026-12-01T09:00:00.000Z", currency: "USD", sample: false, acknowledged: false, openIssues: "0",
    leaks: { types: [{ type: "below_cost", findings: "1", lines: "2", cents: "500" }], top: l.findings, findings: "1", totalCents: "500", overlapCents: "0", overlapLines: "0", dedupedCents: "500", affectedLines: "2", saleLines: "10" }, margin: r.margin, pack: "a".repeat(64), ...change };
}
