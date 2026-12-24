// A small, valid copy of shared supplier claims: one with $350.00 still owed, one draft, and one customer agreement.
import { checkTerms, type SharedTerms } from "../../lib/sharing/terms";
export function smallTerms(by = { userId: "11111111-1111-4111-8111-111111111111", deviceId: "33333333-3333-4333-8333-333333333333", name: "Adi Owner" }, at = "2026-12-25T01:00:00.000Z"): SharedTerms {
  const terms = { supplier: "Harborline", program: "Volume rebate", type: "rebate", mode: "retroactive", tiers: [{ from: "0", to: null, rate: "4" }], eligible: [], excluded: [], authorization: "", requested: null, sample: false };
  return checkTerms({ v: "1", by, at, currency: "USD", claims: [
    { ...terms, id: "c1", reference: "HAR-2026-Q3", from: "2026-07-01", to: "2026-09-30", due: "2026-10-31", status: "submitted", claimed: "130000", live: { spend: "3250000", earned: "130000", remaining: null, nextRate: null }, received: "95000", adjusted: "0", open: "35000",
      payments: [{ kind: "payment", received: "2026-10-20", amount: "95000", reference: "CM-1", method: "credit_memo", reason: null, by: by.userId, voided: false, voidReason: null }] },
    { ...terms, id: "c2", reference: "HAR-2026-Q4", from: "2026-10-01", to: "2026-12-31", due: "2027-01-31", status: "draft", claimed: null, live: { spend: "100000", earned: "4000", remaining: null, nextRate: null }, received: "0", adjusted: "0", open: "0", payments: [] },
  ], programs: [{ id: "p1", reference: "CUST-1", name: "Growth", customer: "C1", mode: "incremental", treatment: "additional", from: "2026-01-01", to: "2026-12-31", eligible: [], excluded: [], enabled: true, tiers: [{ from: "0", to: "1000000", rate: "1" }, { from: "1000000", to: null, rate: "2.5" }] }] });
}
