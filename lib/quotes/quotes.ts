import {matrixLookup} from '../pricing/book';
import { businessToday } from "../vault/today";
// Quote Desk and Price Check (chunk 7B). Runs in the vault worker against the local DuckDB.
// Prices are whole cents per unit; quantities are decimals; totals are exact integer cents.
// Decision 16: the views below carry cost and margin ONLY when the caller passes withCost
// (the "cost" capability). A Sales Rep sees price, start/target/floor and the zone, never cost.
import type { Engine } from "../vault/engine";
import { sqlText as Q } from "../spike/exact";
import { guardStatus } from "../pricing/rules";
import { rateBp } from "../margin/decimal";
import { rhaSql } from "../margin/sql";
import { VaultError } from "../vault/protocol";
import { msg } from "../i18n/core";
import { creditSignal, type CreditSignal } from "./credit";
import { outcomeOf, type OutcomeView } from "./winloss";

export type Guard = "green" | "yellow" | "red" | "unset";
export type PriceSource = "customer" | "tier" | "category" | "list" | "none";
export type PricePoint = {
  productId: string; description: string; category: string; uom: string;
  customerId: string | null; customerName: string; tier: string;
  /** Book price for the quantity and date, in cents per unit, from the price list (else the item list price). */
  bookCents: string | null; source: PriceSource; qtyBreak: string | null;
  startCents: string | null; targetCents: string | null; floorCents: string | null; guard: Guard;
  credit: CreditSignal;
};
export type QuoteStatus = "draft" | "submitted" | "pending" | "approved" | "rejected";
/** What the caller may do next with a quote (Phase 1, 20 Nov 2026). The screen shows buttons from this list only. */
export type QuoteAction = "edit" | "submit" | "withdraw" | "decide" | "copy" | "revise" | "pdf";
/**
 * Every allowed status move, in one place (the supplier-claims pattern, lib/rebate/supplier.ts).
 * Editing a draft or rejected quote saves it as a draft; submit goes to "submitted", or "pending" when a line is
 * below its floor; a pending quote is approved, rejected, or withdrawn by its author back to a draft.
 */
export const TRANSITIONS: Readonly<Record<QuoteStatus, readonly QuoteStatus[]>> = {
  draft: ["draft", "submitted", "pending"],
  rejected: ["draft", "submitted", "pending"],
  pending: ["approved", "rejected", "draft"],
  submitted: [],
  approved: [],
};
export const canMove = (from: string, to: QuoteStatus) => (TRANSITIONS as Record<string, readonly QuoteStatus[]>)[from]?.includes(to) ?? false;
/** The single guard for a status move; the message says why the move is refused. */
export function assertMove(from: string, to: QuoteStatus, key: "quote.notEditable" | "quote.notPending") { if (!canMove(from, to)) bad(key); }
/** The moves this caller can make: authors edit, submit and withdraw their own quotes; approvers decide other people's. */
export function allowedNext(status: QuoteStatus, mine: boolean, canApprove: boolean): QuoteAction[] {
  const out: QuoteAction[] = [];
  if (mine && canMove(status, "draft") && status !== "pending") out.push("edit", "submit");
  if (mine && status === "pending") out.push("withdraw");
  if (!mine && canApprove && canMove(status, "approved")) out.push("decide");
  // Phase 11: anyone who can open a quote may copy it into a new draft of their own; a sent quote is changed by revising
  // it into a new version (author or approver), and only a sent quote prints as a customer PDF.
  out.push("copy");
  if ((mine || canApprove) && (status === "submitted" || status === "approved")) out.push("revise");
  if (status === "submitted" || status === "approved") out.push("pdf");
  return out;
}
export type QuoteLineView = { lineNo: number; productId: string; description: string; quantity: string; unitCents: string; bookCents: string | null; source: PriceSource; startCents: string | null; targetCents: string | null; floorCents: string | null; guard: Guard; totalCents: string; costCents?: string | null; marginCents?: string | null; marginRate?: string | null };
/**
 * Sharing programme PR 3.2: what changed for a line of an open quote since its lines were last saved. A gone line's item is no longer in the
 * items; the others have another book price or another target or floor today, or need approval now and did not before.
 */
export type LineChange = { lineNo: number; productId: string; gone: boolean; bookWas: string | null; bookNow: string | null; limits: boolean; approvalNow: boolean };
/** The author's answer to it. Both check every line against today's floor; "update" also moves the lines that stood at the old book price. */
export type PriceChoice = "update" | "keep";
export type QuoteView = {
  id: string; number: string; customerId: string; customerName: string; tier: string; status: QuoteStatus; createdBy: string; createdAt: string; updatedAt: string;
  exceptionReason: string | null; decidedBy: string | null; decidedAt: string | null; decisionNote: string | null; relayObject: string | null;
  /** Only for the author of a quote that can still be edited. */
  changes: LineChange[];
  lines: QuoteLineView[]; totalCents: string; worst: Guard; credit: CreditSignal; warnings: string[];
  /** Price position: sum of quoted prices against the sum of targets, in basis points (no cost involved). */
  positionBp: string | null; needsApproval: boolean; mine: boolean;
  /** The moves this caller can make next (never cost). */
  allowedNext: QuoteAction[];
  /** 8C-1 win/loss outcome, when recorded. */
  outcome: OutcomeView | null;
  /** Phase 11: the date the quoted prices hold until (YYYY-MM-DD), whether that date has passed, and the quote this one revises. */
  validUntil: string | null; expired: boolean; revisionOf: { id: string; number: string } | null;
  costCents?: string | null; marginCents?: string | null; marginRate?: string | null; uncostedLines?: number;
};
export type QuoteSummary = { linked: boolean; id: string; number: string; customerId: string; customerName: string; status: QuoteStatus; totalCents: string; worst: Guard; updatedAt: string; createdBy: string };
export type LineInput = { productId: string; quantity: string; unitCents?: string | null };

const bad = (key: Parameters<typeof msg>[0], params?: Parameters<typeof msg>[1]): never => { throw new VaultError("QUOTE", msg(key, params)); };
async function rows(e: Engine, sql: string) { return (await e.conn.query(sql)).toArray().map(r => ({ ...r })) as Record<string, unknown>[]; }
const str = (v: unknown) => v === null || v === undefined ? null : String(v);
const today = () => businessToday();
const ID = /^[^\x00-\x1f]{1,64}$/;
// Stress test S11 (17 Dec 2026): a quantity has up to 9 whole digits (999,999,999.9999, as an import allows), and a line's
// total stays under MAX_LINE_CENTS, so 200 lines always sum inside the database's exact BIGINT totals.
const QTY = /^(0|[1-9]\d{0,8})(\.\d{1,4})?$/, CENTS = /^(0|[1-9]\d{0,12})$/;
export const MAX_LINE_CENTS = BigInt("99999999999999");
export const MAX_LINES = 200;
const RANK: Record<Guard, number> = { unset: 0, green: 1, yellow: 2, red: 3 };
const worstOf = (gs: Guard[]) => gs.reduce<Guard>((w, g) => RANK[g] > RANK[w] ? g : w, gs.length ? "green" : "unset");

/** Book price and guardrail for one SKU, customer, quantity and date. */
/** costFloors (team sharing, vault v24): a floor flagged as cost plus a margin is shown only to a role that can see cost;
 *  anyone else gets the target in its place, so below target needs approval (fail closed, as in a shared sales copy). */
export async function pricePoint(e: Engine, productId: string, customerId: string | null, quantity: string, date = today(), costFloors = false, withCredit = true): Promise<PricePoint> {
  if (!ID.test(productId)) bad("quote.chooseProduct");
  if (customerId !== null && !ID.test(customerId)) bad("quote.chooseCustomer");
  if (!QTY.test(quantity) || Number(quantity) <= 0) bad("quote.quantityInvalid");
  // 11.5: a scanned UPC/EAN finds its item too; an exact SKU always wins over a barcode.
  const p = (await rows(e, `SELECT product_id, description, category, uom, list_price::VARCHAR AS list FROM products WHERE product_id=${Q(productId)} OR barcode=${Q(productId.trim())} ORDER BY (product_id=${Q(productId)}) DESC, product_id LIMIT 1`))[0];
  if (!p) bad("quote.unknownProduct", { id: productId });
  const c = customerId === null ? null : (await rows(e, `SELECT customer_id, name, tier FROM customers WHERE customer_id=${Q(customerId)}`))[0];
  if (customerId !== null && !c) bad("quote.unknownCustomer", { id: customerId });
  const tier = String(c?.tier ?? ""), cat = String(p.category ?? "");
  // Most specific valid row wins: the customer's own price, then the tier, then a category-wide price;
  // a product row beats a category row; the highest quantity break at or below the quantity; the newest start.
  const found = (await rows(e,matrixLookup({product:Q(String(p.product_id)),category:Q(cat),customer:customerId===null?'NULL':Q(customerId),tier:Q(tier),quantity,date:'DATE '+Q(date)})))[0];
  const m:Record<string,unknown>|null=found?{...found,price:String(found.price),qb:String(found.qty_break)}:null;
  const source: PriceSource = m ? m.customer_id !== null ? "customer" : m.product_id === null ? "category" : "tier" : p.list !== null ? "list" : "none";
  const book = m ? String(m.price) : str(p.list);
  const g = (await rows(e, `SELECT start::VARCHAR AS s, target::VARCHAR AS t, ${costFloors ? "floor" : "CASE WHEN coalesce(floor_from_cost,false) THEN target ELSE floor END"}::VARCHAR AS f FROM price_guardrails WHERE tier=${Q(tier)} AND category=${Q(cat)}`))[0];
  return {
    productId: String(p.product_id), description: String(p.description ?? ""), category: cat, uom: String(p.uom ?? ""),
    customerId: c ? String(c.customer_id) : null, customerName: String(c?.name ?? ""), tier,
    bookCents: book, source, qtyBreak: m ? String(m.qb) : null,
    startCents: str(g?.s), targetCents: str(g?.t), floorCents: str(g?.f),
    guard: g && book !== null ? guardStatus(BigInt(book), BigInt(String(g.t)), BigInt(String(g.f))) as Guard : "unset",
    credit: customerId === null || !withCredit ? creditSignal(null) : await credit(e, customerId),
  };
}

export async function credit(e: Engine, customerId: string): Promise<CreditSignal> {
  const r = (await rows(e, `SELECT strftime(as_of,'%Y-%m-%d') AS as_of, current_cents::VARCHAR AS c0, d1_30_cents::VARCHAR AS c1, d31_60_cents::VARCHAR AS c2, d61_90_cents::VARCHAR AS c3, d90_plus_cents::VARCHAR AS c4, credit_limit_cents::VARCHAR AS lim, dso_days::VARCHAR AS dso FROM credit_profiles WHERE customer_id=${Q(customerId)}`))[0];
  if (!r) return creditSignal(null);
  return creditSignal({ asOf: str(r.as_of), current: BigInt(String(r.c0)), d1_30: BigInt(String(r.c1)), d31_60: BigInt(String(r.c2)), d61_90: BigInt(String(r.c3)), d90plus: BigInt(String(r.c4)), limit: r.lim === null ? null : BigInt(String(r.lim)), dso: str(r.dso) });
}

/** SQL for a new draft quote with the next number (Q-YYYY-0001, per vault and year; revisions add -R1, -R2 and are not counted). */
export async function createSql(e: Engine, customerId: string, userId: string, at: string) {
  if (!ID.test(customerId)) bad("quote.chooseCustomer");
  if (!(await rows(e, `SELECT 1 FROM customers WHERE customer_id=${Q(customerId)}`)).length) bad("quote.unknownCustomer", { id: customerId });
  const year = at.slice(0, 4), n = Number((await rows(e, `SELECT count(*) AS n FROM quotes WHERE number LIKE ${Q(`Q-${year}-%`)} AND NOT regexp_matches(number, '-R[0-9]+$')`))[0].n) + 1;
  const id = crypto.randomUUID(), number = `Q-${year}-${String(n).padStart(4, "0")}`;
  return { id, number, sql: `INSERT INTO quotes(id,number,customer_id,status,created_by,created_at,updated_at) VALUES(${Q(id)},${Q(number)},${Q(customerId)},'draft',${Q(userId)},${Q(at)},${Q(at)});` };
}

async function quoteRow(e: Engine, id: string) {
  const q = (await rows(e, `SELECT * FROM quotes WHERE id=${Q(id)}`))[0];
  if (!q) bad("quote.notFound");
  return q;
}
/** Replace a draft's lines: each line is priced and checked against its guardrail now, and keeps that snapshot. */
export async function linesSql(e: Engine, id: string, lines: LineInput[], userId: string, at: string, costFloors = false, choice?: PriceChoice) {
  const q = await quoteRow(e, id);
  assertMove(String(q.status), "draft", "quote.notEditable");
  if (String(q.status) === "pending") bad("quote.notEditable"); // a pending quote is withdrawn first (quoteWithdraw)
  if (String(q.created_by) !== userId) bad("quote.notYours");
  if (choice !== undefined && choice !== "update" && choice !== "keep") bad("vault.badInput");
  if (!Array.isArray(lines) || lines.length > MAX_LINES) bad("quote.tooManyLines", { max: MAX_LINES });
  let values: string[] | null = null;
  // PR 3.2: saving lines takes a new snapshot of every line, so a price that changed meanwhile would pass unseen. The author answers first.
  if (choice === undefined && blocking(await lineChanges(e, id, String(q.customer_id), costFloors))) {
    values = await onlyRemoved(e, id, lines);
    if (!values) bad("quote.pricesChanged");
  }
  if (choice === "update") lines = await atNewBook(e, id, String(q.customer_id), lines, costFloors);
  values ??= await lineValues(e, id, String(q.customer_id), lines, costFloors);
  return `DELETE FROM quote_lines WHERE quote_id=${Q(id)};${values.length ? `INSERT INTO quote_lines VALUES ${values.join(",")};` : ""}
UPDATE quotes SET status='draft', updated_at=${Q(at)}, decided_by=NULL, decided_at=NULL, decision_note=NULL, relay_object=NULL WHERE id=${Q(id)};`; // a changed quote never inherits an approval shared for its old lines
}
/**
 * Stress test S2 (17 Dec 2026): a price below cost must not go out unchecked when no guardrail is set. A line becomes
 * red (an exception reason and the Pricing Owner's approval on submit) when:
 *  - master cost is missing, even for a price inside the guardrail. A person who is not sent costs has none on their computer; for them it
 *    is missing only when the team has none either (`onFile`, PR 3.2b), which says nothing about the amount;
 *  - the person pricing it can see cost (`withCost`) and the price is below the item's cost, guardrail or not;
 *  - the person cannot see cost (a Sales Rep), the line has no guardrail, and the price is below the book price or there
 *    is no book price. Their lines never depend on the cost amount: otherwise trying prices until a line turned red would reveal
 *    it (decision 16). A guardrail floor based on cost is already replaced by the target for them (`costFloors`).
 */
export function needsApproval(guard: Guard, unit: bigint, bookCents: string | null, costCents: string | null, withCost: boolean, onFile = false): Guard {
  if (costCents === null && (withCost || !onFile)) return "red";
  if (guard === "red") return guard;
  if (withCost) return unit < BigInt(costCents!) ? "red" : guard;
  return guard === "unset" && (bookCents === null || unit < BigInt(bookCents)) ? "red" : guard;
}
/** One line today: its price point, the item's cost and the zone of `unit` (the book price when null). */
async function checkLine(e: Engine, customerId: string, productId: string, quantity: string, unitCents: string | null, costFloors: boolean) {
  const point = await pricePoint(e, productId, customerId, quantity, today(), costFloors, false), unit = unitCents ?? point.bookCents ?? "0";
  if (!CENTS.test(unit)) bad("quote.priceInvalid");
  const zone: Guard = point.targetCents !== null && point.floorCents !== null ? guardStatus(BigInt(unit), BigInt(point.targetCents), BigInt(point.floorCents)) as Guard : "unset";
  const item = (await rows(e, `SELECT current_cost::VARCHAR AS c, coalesce(cost_on_file,false) AS on_file FROM products WHERE product_id=${Q(point.productId)}`))[0], cost = str(item?.c);
  return { point, unit, cost, guard: needsApproval(zone, BigInt(unit), point.bookCents, cost, costFloors, item?.on_file === true) };
}
/** PR 3.2: the lines that would be priced or checked differently today than when they were saved. The snapshot in quote_lines is what the author last saw. */
async function lineChanges(e: Engine, id: string, customerId: string, costFloors: boolean): Promise<LineChange[]> {
  if (!(await rows(e, `SELECT 1 FROM customers WHERE customer_id=${Q(customerId)}`)).length) return []; // nothing to compare with
  const saved = await rows(e, `SELECT l.line_no, l.product_id, l.quantity::VARCHAR AS qty, l.unit_price_cents::VARCHAR AS unit, l.book_price_cents::VARCHAR AS book, l.target_cents::VARCHAR AS t, l.floor_cents::VARCHAR AS f, l.guard_status, p.product_id IS NULL AS gone
FROM quote_lines l LEFT JOIN products p USING(product_id) WHERE l.quote_id=${Q(id)} ORDER BY l.line_no`);
  const out: LineChange[] = [];
  for (const l of saved) {
    const line = { lineNo: Number(l.line_no), productId: String(l.product_id), bookWas: str(l.book) };
    if (l.gone) { out.push({ ...line, gone: true, bookNow: null, limits: false, approvalNow: false }); continue; }
    const { point, guard } = await checkLine(e, customerId, line.productId, plainQty(l.qty), String(l.unit), costFloors);
    const limits = point.targetCents !== str(l.t) || point.floorCents !== str(l.f);
    // A line whose check only got better (a missing cost was filled in) waits for nobody.
    const approvalNow = guard === "red" && l.guard_status !== "red";
    if (limits || point.bookCents !== line.bookWas || approvalNow) out.push({ ...line, gone: false, bookNow: point.bookCents, limits, approvalNow });
  }
  return out;
}
/** An item that is gone has no new price to accept: its line is removed, or sent with a reason as before. */
const blocking = (changes: LineChange[]) => changes.some(c => !c.gone);
/** The saved rows that stay, unchanged, when `lines` only leaves some of them out; null when anything else differs. Removing a line needs no
 *  answer about prices, and what changed for the other lines is still there to answer. */
async function onlyRemoved(e: Engine, id: string, lines: LineInput[]): Promise<string[] | null> {
  const saved = await rows(e, `SELECT product_id, quantity::VARCHAR AS qty, unit_price_cents::VARCHAR AS unit, book_price_cents::VARCHAR AS book, price_source, start_cents::VARCHAR AS s, target_cents::VARCHAR AS t, floor_cents::VARCHAR AS f, guard_status, cost_cents::VARCHAR AS cost FROM quote_lines WHERE quote_id=${Q(id)} ORDER BY line_no`);
  if (lines.length >= saved.length) return null;
  const values: string[] = [], n = (v: unknown) => str(v) ?? "NULL";
  let at = 0;
  for (const r of saved) {
    const l = lines[at];
    if (!l || l.productId !== r.product_id || plainQty(l.quantity) !== plainQty(r.qty) || String(l.unitCents) !== r.unit) continue;
    values.push(`(${Q(id)},${++at},${Q(String(r.product_id))},${r.qty},${r.unit},${n(r.book)},${Q(String(r.price_source))},${n(r.s)},${n(r.t)},${n(r.f)},${Q(String(r.guard_status))},${n(r.cost)})`);
  }
  return at === lines.length ? values : null;
}
/** "Update lines": a line still at its old book price takes today's. A price the author chose stays, and so does the old price where there is no book price now. */
async function atNewBook(e: Engine, id: string, customerId: string, lines: LineInput[], costFloors: boolean): Promise<LineInput[]> {
  const old = new Set((await rows(e, `SELECT product_id, book_price_cents::VARCHAR AS book FROM quote_lines WHERE quote_id=${Q(id)} AND book_price_cents IS NOT NULL`)).map(r => `${r.book} ${r.product_id}`));
  const out: LineInput[] = [];
  for (const l of lines) {
    const follows = l?.unitCents !== undefined && l.unitCents !== null && old.has(`${l.unitCents} ${l.productId}`);
    out.push(follows ? { ...l, unitCents: (await pricePoint(e, l.productId, customerId, String(l.quantity ?? ""), today(), costFloors, false)).bookCents ?? l.unitCents } : l);
  }
  return out;
}
/** SQL: the line's cost is missing for this person (see `needsApproval`). `l` is quote_lines, `p` the item. */
const noCost = (withCost: boolean) => withCost ? "(l.cost_cents IS NULL OR p.current_cost IS NULL)" : "(p.current_cost IS NULL AND NOT coalesce(p.cost_on_file,false))";
/** quote_lines rows for a quote: each line priced and checked against today's guardrail, keeping that snapshot. */
async function lineValues(e: Engine, id: string, customerId: string, lines: LineInput[], costFloors: boolean) {
  if (!Array.isArray(lines) || lines.length > MAX_LINES) bad("quote.tooManyLines", { max: MAX_LINES });
  const values: string[] = [];
  for (const [i, l] of lines.entries()) {
    const qty = String(l?.quantity ?? "");
    const { point, unit, cost, guard } = await checkLine(e, customerId, String(l?.productId ?? ""), qty, l?.unitCents === undefined || l.unitCents === null || l.unitCents === "" ? null : String(l.unitCents), costFloors);
    const [whole, frac = ""] = qty.split("."), scaled = BigInt(whole) * BigInt(10000) + BigInt(frac.padEnd(4, "0"));
    if (BigInt(unit) * scaled > MAX_LINE_CENTS * BigInt(10000)) bad("quote.lineTooLarge", { line: String(i + 1) });
    const n = (v: string | null) => v === null ? "NULL" : v;
    values.push(`(${Q(id)},${i + 1},${Q(point.productId)},${qty},${unit},${n(point.bookCents)},${Q(point.source)},${n(point.startCents)},${n(point.targetCents)},${n(point.floorCents)},${Q(guard)},${n(cost)})`);
  }
  return values;
}
/** The lines of an existing quote as input: same items, quantities and quoted prices. */
/** A quantity as a person types it: "10.0000" is "10". */
const plainQty = (v: unknown) => String(v).replace(/(\.\d*?)0+$/, "$1").replace(/\.$/, "");
async function sourceLines(e: Engine, id: string): Promise<LineInput[]> {
  return (await rows(e, `SELECT product_id, quantity::VARCHAR AS qty, unit_price_cents::VARCHAR AS unit FROM quote_lines WHERE quote_id=${Q(id)} ORDER BY line_no`))
    .map(r => ({ productId: String(r.product_id), quantity: plainQty(r.qty), unitCents: String(r.unit) }));
}
/**
 * Phase 11.1: copy any quote the caller can open into a new draft of their own for the same customer. The lines keep
 * their items, quantities and quoted prices, but are priced and checked against today's guardrails again. Nothing of
 * the source's status, approval, reason, validity or relay link comes across.
 */
export async function copySql(e: Engine, id: string, userId: string, at: string, costFloors = false) {
  const q = await quoteRow(e, id), plan = await createSql(e, String(q.customer_id), userId, at);
  const values = await lineValues(e, plan.id, String(q.customer_id), await sourceLines(e, id), costFloors);
  return { ...plan, sql: plan.sql + (values.length ? `INSERT INTO quote_lines VALUES ${values.join(",")};` : "") };
}
/**
 * Phase 11.1: revise a submitted or approved quote as a new version. The revision is a fresh draft numbered after the
 * original (Q-2026-0001-R1, -R2, ...) and pointing at it; it never inherits the approval, which a below-floor line must
 * earn again when the revision is submitted. The original stays as it was.
 */
export async function reviseSql(e: Engine, id: string, userId: string, canApprove: boolean, at: string, costFloors = false) {
  const q = await quoteRow(e, id), status = String(q.status);
  if (status !== "submitted" && status !== "approved") bad("quote.reviseSentOnly");
  if (String(q.created_by) !== userId && !canApprove) bad("quote.notYours");
  const base = String(q.number).replace(/-R\d+$/, "");
  const k = Number((await rows(e, `SELECT count(*) AS n FROM quotes WHERE number LIKE ${Q(base + "-R%")}`))[0].n) + 1;
  const newId = crypto.randomUUID(), number = `${base}-R${k}`;
  const values = await lineValues(e, newId, String(q.customer_id), await sourceLines(e, id), costFloors);
  return { id: newId, number, sql: `INSERT INTO quotes(id,number,customer_id,status,created_by,created_at,updated_at,revision_of) VALUES(${Q(newId)},${Q(number)},${Q(String(q.customer_id))},'draft',${Q(userId)},${Q(at)},${Q(at)},${Q(id)});`
    + (values.length ? `INSERT INTO quote_lines VALUES ${values.join(",")};` : "") };
}
/** Phase 11.2: the date the quoted prices hold until. Set by the author while the quote can still be edited; from today up to a year ahead, or cleared. */
export async function validitySql(e: Engine, id: string, validUntil: string | null, userId: string, at: string, todayIs = today()) {
  const q = await quoteRow(e, id);
  if (String(q.status) !== "draft" && String(q.status) !== "rejected") bad("quote.notEditable");
  if (String(q.created_by) !== userId) bad("quote.notYours");
  if (validUntil !== null) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(validUntil) || Number.isNaN(Date.parse(validUntil + "T00:00:00Z"))) bad("quote.validityInvalid");
    const limit = new Date(Date.parse(todayIs + "T00:00:00Z") + 366 * 86_400_000).toISOString().slice(0, 10);
    if (validUntil < todayIs || validUntil > limit) bad("quote.validityRange", { from: todayIs, to: limit });
  }
  return `UPDATE quotes SET valid_until=${validUntil === null ? "NULL" : `DATE ${Q(validUntil)}`}, updated_at=${Q(at)} WHERE id=${Q(id)};`;
}

/** Submit: a red line (below its floor, below cost, or with no guardrail below the book price; see `needsApproval`) needs
 *  an exception reason and the Pricing Owner's approval; below target is a soft warning. */
export async function submitSql(e: Engine, id: string, reason: string | null, userId: string, at: string, costFloors = false) {
  const q = await quoteRow(e, id);
  assertMove(String(q.status), "submitted", "quote.notEditable");
  if (String(q.created_by) !== userId) bad("quote.notYours");
  const lines = await rows(e, `SELECT l.guard_status, ${noCost(costFloors)} AS missing_cost FROM quote_lines l LEFT JOIN products p USING(product_id) WHERE l.quote_id=${Q(id)}`);
  if (!lines.length) bad("quote.noLines");
  // PR 3.2: the saved zones may be older than today's floor. Nothing goes out on them until the author has seen what changed.
  if (blocking(await lineChanges(e, id, String(q.customer_id), costFloors))) bad("quote.pricesChanged");
  const text = (reason ?? "").trim();
  if (text.length > 500 || /[\x00-\x08\x0b-\x1f]/.test(text)) bad("quote.reasonInvalid");
  const red = lines.some(l => l.missing_cost || l.guard_status === "red");
  if (red && !text) bad("quote.reasonRequired");
  const status: QuoteStatus = red ? "pending" : "submitted";
  return { status, sql: `UPDATE quotes SET status=${Q(status)}, exception_reason=${text ? Q(text) : "NULL"}, updated_at=${Q(at)} WHERE id=${Q(id)};` };
}

/** Approve or reject a pending exception. Nobody approves their own quote. */
export async function decideSql(e: Engine, id: string, decision: "approve" | "reject", note: string | null, userId: string, at: string, via: string | null = null) {
  const q = await quoteRow(e, id);
  assertMove(String(q.status), "approved", "quote.notPending");
  if (via === null && String(q.created_by) === userId) bad("quote.noSelfApproval");
  if (decision !== "approve" && decision !== "reject") bad("quote.decisionInvalid");
  const text = (note ?? "").trim();
  if (text.length > 500 || /[\x00-\x08\x0b-\x1f]/.test(text)) bad("quote.reasonInvalid");
  return `UPDATE quotes SET status=${Q(decision === "approve" ? "approved" : "rejected")}, decided_by=${Q(via ?? userId)}, decided_at=${Q(at)}, decision_note=${text ? Q(text) : "NULL"}, updated_at=${Q(at)}${via === null ? ", relay_object=NULL" : ""} WHERE id=${Q(id)};`;
}

/** Withdraw: the author takes a pending quote back to a draft to change it. Any approval link is dropped, so a
 * decision made on the old lines can never apply to the changed quote. */
export async function withdrawSql(e: Engine, id: string, userId: string, at: string) {
  const q = await quoteRow(e, id);
  if (String(q.status) !== "pending") bad("quote.notPending");
  assertMove(String(q.status), "draft", "quote.notPending");
  if (String(q.created_by) !== userId) bad("quote.notYours");
  return `UPDATE quotes SET status='draft', exception_reason=NULL, decided_by=NULL, decided_at=NULL, decision_note=NULL, relay_object=NULL, updated_at=${Q(at)} WHERE id=${Q(id)};`;
}

export async function linkSql(e: Engine, id: string, relayObject: string, at: string) {
  await quoteRow(e, id);
  return `UPDATE quotes SET relay_object=${Q(relayObject)}, updated_at=${Q(at)} WHERE id=${Q(id)};`;
}

/** One quote, with cost and margin only for a caller allowed to see cost. */
export async function view(e: Engine, id: string, userId: string, withCost: boolean, canApprove = false): Promise<QuoteView> {
  const q = await quoteRow(e, id);
  const c = (await rows(e, `SELECT name, tier FROM customers WHERE customer_id=${Q(String(q.customer_id))}`))[0];
  const total = (qty: string, unit: string) => rhaSql(`CAST(${unit} AS HUGEINT)*CAST(${qty}*10000 AS HUGEINT)`, "10000");
  const ls = await rows(e, `SELECT l.line_no, l.product_id, coalesce(p.description,'') AS description, l.quantity::VARCHAR AS qty, l.unit_price_cents::VARCHAR AS unit, l.book_price_cents::VARCHAR AS book, l.price_source,
 l.start_cents::VARCHAR AS s, l.target_cents::VARCHAR AS t, l.floor_cents::VARCHAR AS f, l.guard_status, l.cost_cents::VARCHAR AS cost, ${noCost(withCost)} AS missing_cost,
 CAST(${total("l.quantity", "l.unit_price_cents")} AS BIGINT)::VARCHAR AS line_total,
 CASE WHEN l.cost_cents IS NULL THEN NULL ELSE CAST(${total("l.quantity", "l.cost_cents")} AS BIGINT)::VARCHAR END AS line_cost,
 CASE WHEN l.target_cents IS NULL THEN NULL ELSE CAST(${total("l.quantity", "l.target_cents")} AS BIGINT)::VARCHAR END AS line_target
FROM quote_lines l LEFT JOIN products p USING(product_id) WHERE l.quote_id=${Q(id)} ORDER BY l.line_no`);
  let sum = BigInt(0), cost = BigInt(0), costedPrice = BigInt(0), uncosted = 0, targeted = BigInt(0), targetSum = BigInt(0);
  const lines = ls.map(r => {
    const lineTotal = BigInt(String(r.line_total)); sum += lineTotal;
    if (r.line_cost === null) uncosted++; else { cost += BigInt(String(r.line_cost)); costedPrice += lineTotal; }
    if (r.line_target !== null) { targeted += lineTotal; targetSum += BigInt(String(r.line_target)); }
    const base: QuoteLineView = { lineNo: Number(r.line_no), productId: String(r.product_id), description: String(r.description), quantity: String(r.qty), unitCents: String(r.unit), bookCents: str(r.book), source: String(r.price_source) as PriceSource, startCents: str(r.s), targetCents: str(r.t), floorCents: str(r.f), guard: q.status === "draft" && r.missing_cost ? "red" : String(r.guard_status) as Guard, totalCents: lineTotal.toString() };
    if (!withCost) return base;
    const lc = r.line_cost === null ? null : BigInt(String(r.line_cost)), margin = lc === null ? null : lineTotal - lc;
    return { ...base, costCents: str(r.cost), marginCents: margin === null ? null : margin.toString(), marginRate: margin === null ? null : bp(rateBp(margin, lineTotal)) };
  });
  const credit_ = await credit(e, String(q.customer_id)), worst = worstOf(lines.map(l => l.guard).filter(g => g !== "unset"));
  const warnings: string[] = [];
  const belowFloor = lines.some(l => l.guard === "red" && l.floorCents !== null && BigInt(l.unitCents) < BigInt(l.floorCents));
  if (belowFloor) warnings.push(msg("quote.warnBelowFloor"));
  else if (lines.some(l => l.guard === "red")) warnings.push(msg("quote.warnNeedsApproval")); // S2: below cost, or below book with no guardrail
  else if (lines.some(l => l.guard === "yellow")) warnings.push(msg("quote.warnBelowTarget"));
  if ((credit_.level === "red" || credit_.level === "amber") && lines.some(l => l.guard === "yellow" || l.guard === "red")) warnings.push(msg("quote.warnSlowPayer"));
  if (lines.some(l => l.guard === "unset")) warnings.push(msg("quote.warnNoGuardrail"));
  const out: QuoteView = {
    id, number: String(q.number), customerId: String(q.customer_id), customerName: String(c?.name ?? ""), tier: String(c?.tier ?? ""), status: String(q.status) as QuoteStatus,
    createdBy: String(q.created_by), createdAt: String(q.created_at), updatedAt: String(q.updated_at), exceptionReason: str(q.exception_reason), decidedBy: str(q.decided_by), decidedAt: str(q.decided_at), decisionNote: str(q.decision_note), relayObject: str(q.relay_object),
    lines, totalCents: sum.toString(), worst, credit: credit_, warnings,
    positionBp: targetSum > BigInt(0) ? (targeted * BigInt(10000) / targetSum).toString() : null,
    needsApproval: lines.some(l => l.guard === "red"), mine: String(q.created_by) === userId, changes: [], outcome: await outcomeOf(e, id),
    validUntil: q.valid_until === null || q.valid_until === undefined ? null : dateText(q.valid_until), expired: false,
    revisionOf: q.revision_of ? await revisionRef(e, String(q.revision_of)) : null,
    allowedNext: allowedNext(String(q.status) as QuoteStatus, String(q.created_by) === userId, canApprove),
  };
  out.expired = out.validUntil !== null && out.validUntil < today();
  if (out.allowedNext.includes("edit")) out.changes = await lineChanges(e, id, out.customerId, withCost);
  if (withCost) { const m = costedPrice - cost; Object.assign(out, { costCents: uncosted === lines.length && lines.length ? null : cost.toString(), marginCents: costedPrice === BigInt(0) && uncosted ? null : m.toString(), marginRate: bp(rateBp(m, costedPrice)), uncostedLines: uncosted }); }
  return out;
}
const bp = (v: bigint | null) => v === null ? null : (Number(v) / 100).toFixed(2);
/** A DuckDB DATE (a Date, days since 1970 or text) as YYYY-MM-DD. */
function dateText(v: unknown): string {
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  if (typeof v === "number" || typeof v === "bigint") return new Date(Number(v) * (Number(v) > 1e11 ? 1 : 86_400_000)).toISOString().slice(0, 10);
  return String(v).slice(0, 10);
}
async function revisionRef(e: Engine, id: string) { const r = (await rows(e, `SELECT number FROM quotes WHERE id=${Q(id)}`))[0]; return r ? { id, number: String(r.number) } : null; }

/** Quote history. `pendingOnly` is the approval inbox; `mineOnly` limits a rep to their own quotes. */
export async function list(e: Engine, opts: { pendingOnly?: boolean; latestDraft?: boolean; userId: string; mineOnly: boolean; withCost: boolean }): Promise<QuoteSummary[]> {
  const where = [opts.latestDraft ? "q.status='draft'" : "true", opts.pendingOnly ? "q.status='pending'" : "true", (opts.mineOnly || opts.latestDraft) ? `q.created_by=${Q(opts.userId)}` : "true"].join(" AND ");
  const r = await rows(e, `SELECT q.id, q.number, q.customer_id, coalesce(c.name,'') AS name, q.relay_object IS NOT NULL AS linked, q.status, q.updated_at, q.created_by,
 coalesce((SELECT sum(CAST(${rhaSql("CAST(l.unit_price_cents AS HUGEINT)*CAST(CAST(l.quantity AS DECIMAL(38,4))*10000 AS HUGEINT)", "10000")} AS BIGINT)) FROM quote_lines l WHERE l.quote_id=q.id),0)::VARCHAR AS total,
 coalesce((SELECT max(CASE WHEN q.status='draft' AND ${noCost(opts.withCost)} THEN 3
 ELSE CASE guard_status WHEN 'red' THEN 3 WHEN 'yellow' THEN 2 WHEN 'green' THEN 1 ELSE 0 END END)
 FROM quote_lines l LEFT JOIN products p USING(product_id) WHERE l.quote_id=q.id),0) AS worst
FROM quotes q LEFT JOIN customers c USING(customer_id) WHERE ${where} ORDER BY q.updated_at DESC, q.number DESC LIMIT ${opts.latestDraft ? 1 : 200}`);
  const W: Guard[] = ["unset", "green", "yellow", "red"];
  return r.map(x => ({ id: String(x.id), number: String(x.number), customerId: String(x.customer_id), customerName: String(x.name), linked: Boolean(x.linked), status: String(x.status) as QuoteStatus, totalCents: String(x.total), worst: W[Number(x.worst)], updatedAt: String(x.updated_at), createdBy: String(x.created_by) }));
}
