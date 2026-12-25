// Sharing programme 6.2: the supplier claims and rebate agreements a person who sends shares with the team, taken from the very rows their own
// pages show; and a received copy as the reader's pages need it. How the copy is kept and sent is in team-whole.ts.
import type { Engine } from "./engine";
import { rows } from "../pricing/rules";
import { live, allClaims } from "../rebate/supplier";
import { programs } from "../rebate/store";
import { SETTLED_SQL, OPEN_SQL } from "../rebate/settlement";
import { PLAYGROUND_CLAIM_PREFIX } from "../studio/playground-supplier";
import { checkTerms, type SharedClaim, type SharedTerms } from "../sharing/terms";

export const hasTerms = async (e: Engine) => String((await rows(e, "SELECT (SELECT count(*) FROM supplier_claims)+(SELECT count(*) FROM rebate_programs) AS n"))[0].n) !== "0";
/** Everything the copy is made from, as one short text: when it is the same, nothing is read again. The purchases are part of it, because what a claim
 *  has earned so far is worked out from them. */
export async function fingerprint(e: Engine, plan: string, currency: string): Promise<string> {
  const sum = (table: string, columns = "t") => `(SELECT concat(count(*),':',coalesce(sum(hash(${columns}))::VARCHAR,'')) FROM ${table} t)`;
  const r = (await rows(e, `SELECT concat_ws('|',${[sum("supplier_claims"), sum("claim_payments"), sum("rebate_programs", "id,reference,name,customer_id,mode,booking_mode,period_start,period_end,eligible_skus,excluded_skus,enabled"), sum("rebate_tiers"), sum("purchases", "supplier,product_id,receipt_date,amount_cents")].join(",")}) AS f`))[0];
  return [plan, currency, String(r.f)].join("|");
}
export async function buildTerms(e: Engine, by: SharedTerms["by"], at: string, currency: string): Promise<SharedTerms> {
  const paid = new Map<string, SharedClaim["payments"]>();
  for (const p of await rows(e, "SELECT claim_id,kind,received_on::VARCHAR received,amount_cents::VARCHAR amount,reference,method,reason,recorded_by,voided_at IS NOT NULL AS voided,void_reason FROM claim_payments ORDER BY received_on,recorded_at,id")) {
    const list = paid.get(String(p.claim_id)) ?? []; paid.set(String(p.claim_id), list);
    list.push({ kind: p.kind === "adjustment" ? "adjustment" : "payment", received: String(p.received), amount: String(p.amount), reference: String(p.reference), method: p.method as SharedClaim["payments"][number]["method"], reason: (p.reason ?? null) as SharedClaim["payments"][number]["reason"], by: String(p.recorded_by), voided: !!p.voided, voidReason: (p.void_reason ?? null) as SharedClaim["payments"][number]["voidReason"] });
  }
  const settled = new Map((await rows(e, `SELECT c.id,coalesce(s.received,0)::VARCHAR received,coalesce(s.adjusted,0)::VARCHAR adjusted,${OPEN_SQL}::VARCHAR open FROM supplier_claims c LEFT JOIN (${SETTLED_SQL}) s ON s.claim_id=c.id`)).map(r => [String(r.id), r]));
  const claims: SharedClaim[] = [];
  for (const c of await allClaims(e)) {
    const v = c.status === "cancelled" ? null : await live(e, c), s = settled.get(c.id)!;
    claims.push({ id: c.id, reference: c.reference, supplier: c.supplier, program: c.program, type: c.type, from: c.from, to: c.to, due: c.due, mode: c.mode, tiers: c.tiers.map(t => ({ from: t.from, to: t.to, rate: t.rate })), eligible: c.eligible, excluded: c.excluded,
      authorization: c.authorization, status: c.status, requested: c.requested, claimed: c.claimed, sample: c.id.startsWith(PLAYGROUND_CLAIM_PREFIX), live: v && { spend: String(v.spend), earned: v.earned, remaining: v.remaining, nextRate: v.nextRate },
      received: String(s.received), adjusted: String(s.adjusted), open: String(s.open), payments: paid.get(c.id) ?? [] });
  }
  return checkTerms({ v: "1", by, at, currency, claims,
    programs: (await programs(e)).map(p => ({ id: p.id, reference: p.reference, name: p.name ?? "", customer: p.customer, mode: p.mode, treatment: p.treatment, from: p.from, to: p.to, eligible: p.eligible, excluded: p.excluded, enabled: p.enabled, tiers: p.tiers.map(t => ({ from: t.from, to: t.to, rate: t.rate })) })) });
}

const dayNumber = (iso: string) => Math.round(Date.parse(iso + "T00:00:00Z") / 86_400_000);
/** One line for each claim. The days past due are counted on the reader's own day: a number that was sent would be wrong the next morning. */
export const claimLine = (c: SharedClaim, today: string) => ({ id: c.id, reference: c.reference, supplier: c.supplier, program: c.program, status: c.status, due: c.due, claimed: c.claimed, received: c.received, adjusted: c.adjusted, open: c.status === "draft" ? null : c.open,
  late: BigInt(c.open) > BigInt(0) && today > c.due ? String(dayNumber(today) - dayNumber(c.due)) : null, sample: c.sample });
export const CLAIM_COLUMNS = { reference: "text", supplier: "text", program: "text", status: "text", due: "date", late: "int", claimed: "money", received: "money", open: "money" } as const;
export const PROGRAM_COLUMNS = { reference: "text", customer: "text", name: "text", from: "date", to: "date", mode: "text" } as const;
export type ClaimLine = ReturnType<typeof claimLine>;
/** What is owed in all, and how much of it is past due. */
export function owedNow(lines: readonly ClaimLine[]) {
  const total = (of: readonly ClaimLine[]) => String(of.reduce((s, l) => s + BigInt(l.open ?? "0"), BigInt(0))), late = lines.filter(l => l.late !== null);
  return { open: total(lines), openCount: lines.filter(l => BigInt(l.open ?? "0") > BigInt(0)).length, late: total(late), lateCount: late.length };
}
