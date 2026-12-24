// A small, valid copy of shared results, with one finding of `cents`, for tests that do not need real sales.
import { checkResults, type SharedResults } from "../../lib/sharing/results";
export function smallResults(cents: number, by = { userId: "11111111-1111-4111-8111-111111111111", deviceId: "33333333-3333-4333-8333-333333333333", name: "Adi Owner" }, at = "2026-12-25T01:00:00.000Z"): SharedResults {
  const c = String(cents), leaks = (from: string | null, to: string | null) => ({ from, to, findings: [{ id: "below_cost|all", type: "below_cost", label: "Below cost", title: "Lines below cost", scope: [["rule", "net price below cost"]], lines: "2", cents: c, formula: "f", detail: "SECRET-RESULT-MARK" }],
    totalCents: c, overlapCents: "0", overlapLines: "0", dedupedCents: c, affectedLines: "2", checked: { saleLines: "10", creditLines: "0", uncostedLines: "0", untieredLines: "0", tiers: "1" } });
  const zero = { lines: "0", list: "0", discount: "0", rebate: "0", freight: "0", pocket: "0" };
  const steps = [["list", "1000", "start"], ["discount", "-100", "minus"], ["rebate", "0", "minus"], ["freight", "0", "minus"], ["salesPocket", "900", "subtotal"], ["credits", "0", "plus"], ["netPocket", "900", "subtotal"], ["uncostedPocket", "0", "excluded"], ["costedPocket", "900", "subtotal"], ["cost", "-600", "minus"], ["margin", "300", "end"]];
  return checkResults({ v: "1", by, at, currency: "USD", sample: false, rejected: "0", skipped: "0", recent: leaks("2026-09-27", "2026-12-26"), all: leaks("2025-01-01", "2026-12-24"),
    margin: { lines: "10", sales: { ...zero, lines: "10", list: "1000", discount: "100", pocket: "900" }, credits: zero, netPocket: "900", costedLines: "10", costedPocket: "900", cost: "600", margin: "300", rate: "33.33%", uncostedLines: "0", uncostedPocket: "0", steps: steps.map(([key, cents, kind]) => ({ key, label: key, cents, kind })) } });
}
