// Sharing programme 6.2: what a shared copy of the supplier claims may hold, and what it refuses.
import test from "node:test";
import assert from "node:assert/strict";
import { duckdbConnection, rows as q } from "./helpers/duckdb-node";
import { checkTerms } from "../lib/sharing/terms";
import { sameWhole, wholeRows } from "../lib/sharing/whole";
import { OPEN_SQL, SETTLED_SQL, openCents } from "../lib/rebate/settlement";
import { claimLine, owedNow } from "../lib/vault/team-terms";
import { COST_PACKS, RECOMMENDED, VAULT_ROLES, WHOLE_IDS, packsFor } from "../lib/sharing/catalog";
import { smallTerms } from "./helpers/shared-terms";

const damaged = (change: (t: any) => void, why: string) => { const t = structuredClone(smallTerms()) as any; change(t); assert.throws(() => checkTerms(t), { code: "SHARE" }, why); };
test("6.2: a copy that does not add up is refused whole", () => {
  const t = smallTerms(); assert.deepEqual(checkTerms(t), t); assert.equal(wholeRows("supplier", t), 3);
  damaged(t => { t.claims[0].open = "0"; }, "an open amount that is not claimed less received and written off");
  damaged(t => { t.claims[0].received = "130000"; t.claims[0].open = "0"; }, "a received amount without its payment");
  damaged(t => { t.claims[0].payments[0].amount = "1"; }, "a changed payment");
  damaged(t => { t.claims[0].payments[0].voided = true; }, "a payment that no longer counts");
  damaged(t => { t.claims[1].id = t.claims[0].id; }, "two claims with one ID"); damaged(t => { t.claims[1].reference = t.claims[0].reference; }, "two claims with one reference");
  damaged(t => { t.claims[0].status = "rejected"; }, "money owed on a claim the supplier refused");
  damaged(t => { t.claims[0].due = "2026-02-31"; }, "a day that does not exist"); damaged(t => { t.claims[0].from = "2027-01-01"; }, "a period that ends before it starts"); damaged(t => { t.programs[0].tiers[0].rate = "2%"; }, "a rate that is no number");
});
test("6.2: a note, a receipt, a file name or the frozen evidence has no place in a copy", () => {
  for (const [field, value] of [["note", "private"], ["snapshot_json", "{}"], ["source_file", "purchases.csv"], ["receipt_ref", "PO-1"]]) damaged(t => { t.claims[0][field] = value; }, field);
  for (const field of ["note", "voidNote"]) damaged(t => { t.claims[0].payments[0][field] = "private"; }, field); damaged(t => { t.purchases = []; }, "purchases");
});
test("6.2: the balance in a copy is worked out exactly as the one of this vault's own claims", async () => {
  const c = await duckdbConnection(); try {
    c.query("CREATE TABLE supplier_claims(id VARCHAR,status VARCHAR,amount_claimed BIGINT);CREATE TABLE claim_payments(claim_id VARCHAR,kind VARCHAR,amount_cents BIGINT,voided_at VARCHAR)"); let i = 0;
    for (const status of ["draft", "prepared", "submitted", "approved", "rejected", "paid", "cancelled"]) for (const claimed of [null, 1000]) for (const [paid, off] of [[0, 0], [400, 0], [400, 600], [900, 300]]) {
      const id = `c${i++}`; c.query(`INSERT INTO supplier_claims VALUES('${id}','${status}',${claimed ?? "NULL"})`); if (paid) c.query(`INSERT INTO claim_payments VALUES('${id}','payment',${paid},NULL),('${id}','payment',77,'2026-12-01')`); if (off) c.query(`INSERT INTO claim_payments VALUES('${id}','adjustment',${off},NULL)`);
      const r = q(c, `SELECT ${OPEN_SQL}::VARCHAR AS open FROM supplier_claims c LEFT JOIN (${SETTLED_SQL}) s ON s.claim_id=c.id WHERE c.id='${id}'`)[0];
      assert.equal(String(openCents(status, claimed === null ? null : BigInt(claimed), BigInt(paid), BigInt(off))), String(r.open), `${status} ${claimed} ${paid} ${off}`);
    }
  } finally { c.close(); }
});
test("6.2: the days past due are the reader's, not the sender's", () => {
  const [open, draft] = smallTerms().claims; assert.equal(claimLine(open, "2026-10-31").late, null); assert.equal(claimLine(open, "2026-11-01").late, "1"); assert.equal(claimLine(open, "2026-12-25").late, "55");
  assert.deepEqual([claimLine(draft, "2027-12-25").late, claimLine(draft, "2027-12-25").open], [null, null], "nothing is owed on a draft");
  assert.deepEqual(owedNow(smallTerms().claims.map(c => claimLine(c, "2026-12-25"))), { open: "35000", openCount: 1, late: "35000", lateCount: 1 });
});
test("6.2: two copies say the same whoever made them and when, and one payment makes them differ", () => {
  const a = smallTerms(), b = structuredClone(a); b.at = "2026-12-26T01:00:00.000Z"; b.by.deviceId = "44444444-4444-4444-8444-444444444444"; assert.ok(sameWhole("supplier", a, b));
  b.claims[0].payments.push({ ...b.claims[0].payments[0], reference: "CM-2", amount: "5000" }); b.claims[0].received = "100000"; b.claims[0].open = "30000"; assert.ok(!sameWhole("supplier", a, b));
});
test("6.2: supplier terms are locked like cost: whoever ticks them, a Sales Rep and Admin / IT never hold them, and a Sales Manager only when ticked", () => {
  assert.ok(WHOLE_IDS.every(p => COST_PACKS.includes(p)));
  for (const role of VAULT_ROLES) assert.equal(packsFor(role, false, { [role]: ["supplier"] }, ["supplier"]).includes("supplier"), !["sales_rep", "admin"].includes(role), role);
  assert.deepEqual(VAULT_ROLES.filter(r => packsFor(r, false, RECOMMENDED).includes("supplier")), VAULT_ROLES.filter(r => ["owner", "pricing_owner", "pricing_manager", "accountant"].includes(r)));
});
