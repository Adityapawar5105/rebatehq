// Sharing programme 6.2 (docs/evidence/SHARING_PROGRAMME_PROGRESS.md, "Design of PR 6.2"): what a shared copy of the supplier claims and rebate
// agreements holds. One whole snapshot by the person who keeps them, to read and never to merge: the rules that stop a remittance from being
// recorded twice look into one vault, so two joined lists of payments could hold a claim that is overpaid.
//
// Every field is named here (strict schemas), so nothing else can travel: no purchase line, receipt number or file, no frozen evidence and no
// free-text note. The data set is locked like cost (lib/sharing/catalog.ts).
import { z } from "zod";
import { VaultError } from "../vault/protocol";
import { msg } from "../i18n/core";
import { ADJUST_REASONS, VOID_REASONS, openCents } from "../rebate/settlement";

/** Limits only keep a damaged or hostile copy from filling a vault. */
export const MAX_CLAIMS = 20_000, MAX_PAYMENTS = 100_000;
const cents = z.string().regex(/^(0|-?[1-9][0-9]{0,29})$/), positive = z.string().regex(/^(0|[1-9][0-9]{0,29})$/), text = (max: number) => z.string().min(1).max(max);
// Real days only, in years a page can draw.
const day = z.iso.date().refine(d => d >= "1900-01-01" && d <= "2999-12-31");
const sku = z.array(text(64)).max(50), rate = z.string().regex(/^\d{1,3}(\.\d{1,3})?$/), Mode = z.enum(["retroactive", "incremental"]);
const Tiers = z.array(z.object({ from: positive, to: positive.nullable(), rate }).strict()).max(100);
const Payment = z.object({
  kind: z.enum(["payment", "adjustment"]), received: day, amount: positive.refine(v => v !== "0"), reference: text(100), method: z.enum(["transfer", "cheque", "credit_memo", "deduction", "other"]),
  reason: z.enum(ADJUST_REASONS).nullable(), by: text(100), voided: z.boolean(), voidReason: z.enum(VOID_REASONS).nullable(),
}).strict();
const Claim = z.object({
  id: text(100), reference: text(100), supplier: text(64), program: text(100), type: z.enum(["rebate", "ship_and_debit"]), from: day, to: day, due: day, mode: Mode, tiers: Tiers, eligible: sku, excluded: sku,
  authorization: z.string().max(200), status: z.enum(["draft", "prepared", "submitted", "approved", "rejected", "paid", "cancelled"]), requested: positive.nullable(), claimed: positive.nullable(), sample: z.boolean(),
  /** What the sender's vault worked out from the purchases; the reader has none. Left out for a cancelled claim. */
  live: z.object({ spend: cents, earned: cents.nullable(), remaining: positive.nullable(), nextRate: rate.nullable() }).strict().nullable(),
  received: positive, adjusted: positive, open: positive, payments: z.array(Payment).max(10_000),
}).strict();
const Program = z.object({ id: text(100), reference: text(100), name: z.string().max(200), customer: text(64), mode: Mode, treatment: z.enum(["additional", "replace"]), from: day, to: day, eligible: sku, excluded: sku, enabled: z.boolean(), tiers: Tiers }).strict();
const Shared = z.object({
  v: z.literal("1"), by: z.object({ userId: z.uuid(), deviceId: z.uuid(), name: z.string().trim().min(1).max(320) }).strict(), at: z.iso.datetime(), currency: z.string().regex(/^[A-Z]{3}$/),
  claims: z.array(Claim).max(MAX_CLAIMS), programs: z.array(Program).max(MAX_CLAIMS),
}).strict();
export type SharedTerms = z.infer<typeof Shared>;
export type SharedClaim = SharedTerms["claims"][number];

const n = BigInt, unique = (v: string[]) => new Set(v).size === v.length;
/** For each claim, claimed = received + written off + open, worked out again from the payments; a voided one counts for nothing. */
function addsUp(t: SharedTerms): boolean {
  if (t.claims.reduce((s, c) => s + c.payments.length, 0) > MAX_PAYMENTS || !unique(t.claims.map(c => c.id)) || !unique(t.claims.map(c => c.reference)) || !unique(t.programs.map(p => p.id))) return false;
  return t.programs.every(p => p.from <= p.to) && t.claims.every(c => {
    const sum = (kind: string) => c.payments.reduce((s, p) => p.kind === kind && !p.voided ? s + n(p.amount) : s, n(0));
    return c.from <= c.to && n(c.received) === sum("payment") && n(c.adjusted) === sum("adjustment") && n(c.open) === openCents(c.status, c.claimed === null ? null : n(c.claimed), n(c.received), n(c.adjusted));
  });
}
/** A copy as it may be stored, sent or shown. Used before sending and after receiving; one that does not add up is refused whole. */
export function checkTerms(value: unknown): SharedTerms {
  const r = Shared.safeParse(value);
  if (!r.success || !addsUp(r.data)) throw new VaultError("SHARE", msg("share.err.damaged"));
  return r.data;
}
