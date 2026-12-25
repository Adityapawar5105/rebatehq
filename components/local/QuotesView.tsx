"use client";
// Quote Desk and Price Check (chunk 7B). Cost and margin appear only when the worker sends them,
// which it does only for the "cost" capability (decision 16): this screen never derives them.
import { ShareDocument } from "./Documents";
import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { useLiveReload } from "./useLiveReload";
import { useNearError } from "./useNearError";
import type { VaultClient } from "@/lib/vault/client";
import type { Cap } from "@/lib/roles/access";
import type { Guard, LineChange, LineInput, PriceChoice, PricePoint, PriceSource, QuoteStatus, QuoteSummary, QuoteView } from "@/lib/quotes/quotes";
import type { CreditSignal } from "@/lib/quotes/credit";
import type { Basis, Reason } from "@/lib/quotes/guidance";
import type { QuoteRelayInbox, Results } from "@/lib/vault/protocol";
import { levelsFor } from "@/lib/relay/approval-levels";
import { fmt, getLocale, msg, say, t, type MessageKey } from "@/lib/i18n";
import styles from "./vault.module.css";
import { DataGrid } from "@/components/ui/DataGrid";
import { OutcomePanel, WinLossReport } from "./WinLoss";
import { Lookup } from "./Lookup";
import { Badge, Button, Card, Field, MoneyInput, Notice, type Tone } from "@/components/ui/ui";
import { centsToPrice, priceToCents } from "@/lib/money-text";
import { markSubPage, pageOfHash } from "./subtabs";
import { Icon } from "@/components/ui/Icon";

type Op = (f: () => Promise<void>) => Promise<void>;
type Tab = "check" | "new" | "inbox" | "history" | "winloss";
const TAB: Record<Tab, MessageKey> = { check: "quotes.tab.check", new: "quotes.tab.new", inbox: "quotes.tab.inbox", history: "quotes.tab.history", winloss: "winloss.tab" };
const GUARD: Record<Guard, MessageKey> = { green: "quotes.zone.green", yellow: "quotes.zone.yellow", red: "quotes.zone.red", unset: "quotes.zone.unset" };
const SOURCE: Record<PriceSource, MessageKey> = { customer: "quotes.source.customer", tier: "quotes.source.tier", category: "quotes.source.category", list: "quotes.source.list", none: "quotes.source.none" };
const STATUS: Record<QuoteStatus, MessageKey> = { draft: "quotes.status.draft", submitted: "quotes.status.submitted", pending: "quotes.status.pending", approved: "quotes.status.approved", rejected: "quotes.status.rejected" };
const ANSWER: Record<Guard, MessageKey> = { green: "quotes.answer.green", yellow: "quotes.answer.yellow", red: "quotes.answer.red", unset: "quotes.answer.unset" };
// 8.13: the status pill takes the tone of the status, so a waiting or rejected quote stands out.
const STATUS_TONE: Record<QuoteStatus, Tone> = { draft: "info", submitted: "accent", pending: "warn", approved: "ok", rejected: "bad" };
const CREDIT: Record<CreditSignal["level"], MessageKey> = { green: "quotes.credit.green", amber: "quotes.credit.amber", red: "quotes.credit.red", unknown: "quotes.credit.unknown" };
// Style hooks use tone names, not colour words (theme test: colours come only from tokens).
const TONE: Record<string, string> = { green: "ok", yellow: "warn", amber: "warn", red: "bad" };
/** Hands a file built in the worker to the browser as a download (nothing is uploaded). */
const saveFile = (name: string, blob: Blob) => { const url = URL.createObjectURL(blob), a = document.createElement("a"); a.href = url; a.download = name; document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 60_000); };
/** PR 3.2: lines named in the "prices changed" notice; the rest are counted. */
const SHOWN_CHANGES = 8;
const money = (v: string | null | undefined) => v === null || v === undefined ? t("quotes.none") : fmt.currency(v);

// Typed prices go through lib/money-text.ts, shared with the price guardrails (pre-pilot audit, 5 Dec 2026).
const trimQty = (q: string) => q.includes(".") ? q.replace(/0+$/, "").replace(/\.$/, "") : q;
const centsToText = (c: string) => centsToPrice(c);

/** Where a price sits against floor, target and start. Prices only: no cost is involved.
 *  8.7: the marker carries the price, each boundary is labelled where it sits, and one line says how far above or below the floor. */
export function Thermometer({ value, floor, target, start, label }: { value: string | null; floor: string | null; target: string | null; start: string | null; label: string }) {
  if (value === null || floor === null || target === null || start === null) return <p className={styles.muted}>{t("quotes.noGuardrail")}</p>;
  const f = Number(floor), tg = Number(target), s = Number(start), v = Number(value), span = Math.max(s - f, 1);
  const lo = Math.max(0, f - span * 0.25), hi = s + span * 0.15, at = (x: number) => Math.min(100, Math.max(0, (x - lo) / (hi - lo) * 100));
  const zone: Guard = v < f ? "red" : v < tg ? "yellow" : "green";
  // A label near either end is pinned inside the bar, so it never pushes the page sideways on a phone.
  const place = (pct: number) => ({ left: `${pct}%`, transform: `translateX(${pct < 12 ? "0" : pct > 88 ? "-100%" : "-50%"})` });
  const gap = centsGap(value, floor);
  return <div className={styles.thermo} role="meter" aria-label={label} aria-valuemin={lo} aria-valuemax={hi} aria-valuenow={Math.min(hi, Math.max(lo, v))} aria-valuetext={t("quotes.meterText", { zone: t(GUARD[zone]), price: fmt.currency(value) })}>
    <div className={styles.thermoMarkRow} aria-hidden="true"><span className={styles.thermoMarkLabel} style={place(at(v))}>{fmt.currency(value)}</span></div>
    <div className={styles.thermoTrack} aria-hidden="true">
      <span className={styles.thermoRed} style={{ width: `${at(f)}%` }}/>
      <span className={styles.thermoYellow} style={{ left: `${at(f)}%`, width: `${at(tg) - at(f)}%` }}/>
      <span className={styles.thermoGreen} style={{ left: `${at(tg)}%`, width: `${100 - at(tg)}%` }}/>
      <span className={styles.thermoMark} style={{ left: `${at(v)}%` }}/>
    </div>
    <div className={styles.thermoScale} aria-hidden="true">
      <span style={place(at(f))}>{t("quotes.floorShort", { price: fmt.currency(floor) })}</span>
      <span style={place(at(s))}>{t("quotes.startShort", { price: fmt.currency(start) })}</span>
      <span className={styles.thermoScaleLow} style={place(at(tg))}>{t("quotes.targetShort", { price: fmt.currency(target) })}</span>
    </div>
    {gap && <p className={styles.thermoNote} data-testid="thermo-gap">{t(gap.above ? "quotes.aboveFloor" : "quotes.belowFloor", { amount: fmt.currency(gap.cents) })}</p>}
  </div>;
}
/** The distance between two whole-cent prices, kept exact with BigInt. */
function centsGap(value: string, floor: string): { above: boolean; cents: string } | null {
  try { const d = BigInt(value) - BigInt(floor); return { above: d >= BigInt(0), cents: (d < BigInt(0) ? -d : d).toString() }; } catch { return null; }
}

/** Stress test S2: a red line is below its floor, or needs approval for another reason (below cost, or below the book
 *  price with no guardrail). "Below floor" is said only where a floor is known to be crossed. */
const lineBelowFloor = (l: { unitCents: string; floorCents: string | null }) => { try { return l.floorCents !== null && BigInt(l.unitCents) < BigInt(l.floorCents); } catch { return false; } };
const zoneKey = (guard: Guard, floor: boolean): MessageKey => guard === "red" && !floor ? "quotes.zone.approval" : GUARD[guard];
const answerKey = (guard: Guard, floor: boolean): MessageKey => guard === "red" && !floor ? "quotes.answer.approval" : ANSWER[guard];
function Zone({ guard, floor = true }: { guard: Guard; floor?: boolean }) { return <span className={styles.pill} data-tone={TONE[guard] ?? "none"} data-zone={guard}>{t(zoneKey(guard, floor))}</span>; }
/** 8.7: the one answer a rep reads first, as a large pill with a plain sentence. */
function Answer({ guard, floor = true }: { guard: Guard; floor?: boolean }) { return <p className={styles.answer}><span className={styles.pill} data-size="lg" data-tone={TONE[guard] ?? "none"} data-testid="quote-answer" data-zone={guard}>{t(answerKey(guard, floor))}</span></p>; }

/** 8.7: credit as one chip with an icon, the level in words, the date and the first reason; "More" opens the rest. */
function Credit({ credit }: { credit: CreditSignal }) {
  const [first, ...rest] = credit.reasons;
  return <div className={styles.creditChip} data-tone={TONE[credit.level] ?? "none"} data-level={credit.level} data-testid="credit-signal">
    <Icon name={credit.level === "green" ? "checkCircle" : credit.level === "unknown" ? "info" : "alert"} size={15}/>
    <strong>{t(CREDIT[credit.level])}</strong>{credit.asOf && <span className={styles.muted}>{t("quotes.credit.asOf", { date: fmt.date(credit.asOf) })}</span>}
    {first && <span>{say(first)}</span>}
    {rest.length > 0 && <details><summary>{t("quotes.credit.more")}</summary><ul>{rest.map(r => <li key={r}>{say(r)}</li>)}</ul></details>}
  </div>;
}
/** 8A: one guidance reason as a sentence in the user's language and the workspace currency. */
function reasonText(r: Reason) {
  const used = "used" in r && r.used ? " " + t("guidance.usedTag") : "";
  switch (r.code) {
    case "history": return t("guidance.r.history", { count: fmt.int(r.count), price: money(r.cents), date: fmt.date(r.date) }) + used;
    case "similar": return t("guidance.r.similar", { tier: r.tier, price: money(r.cents), count: fmt.int(r.count), customers: fmt.int(r.customers) }) + used;
    case "target": return (r.floorCents === null ? t("guidance.r.targetNoFloor", { price: money(r.cents) }) : t("guidance.r.target", { price: money(r.cents), floor: money(r.floorCents) })) + used;
    case "book": return t("guidance.r.book", { price: money(r.cents) }) + used;
    case "costRise": return t(r.applied ? "guidance.r.costRiseApplied" : "guidance.r.costRise");
    case "floor": return t("guidance.r.floor", { price: money(r.cents) });
    case "start": return t("guidance.r.start", { price: money(r.cents) });
    default: return t("guidance.r.none");
  }
}
const BASIS: Record<Basis, MessageKey> = { history: "guidance.basis.history", similar: "guidance.basis.similar", target: "guidance.basis.target", book: "guidance.basis.book", none: "guidance.basis.none" };
const BASIS_LABELS = [...new Set([...Object.values(BASIS), "guidance.basis.none"])] as MessageKey[];

export function QuotesView({ client, version, userId, caps, tier, busy, operation, relayEnabled = false, example, shares }: { /** Sharing is on for this person: a quote can be shared with the team. */ shares?: boolean; client: VaultClient; version: string; userId: string; caps: Cap[]; tier: string | undefined; busy: boolean; operation: Op; relayEnabled?: boolean; /** The Playground opens Price Check already run on one sample item and customer (QA 11 Dec 2026: the page was empty). */ example?: { productId: string; customerId: string } }) {
  // Sharing works only when the server has the relay on and this role may collaborate; otherwise no one else can see a quote.
  const canApprove = caps.includes("quoteApprove"), seesCost = caps.includes("cost"), canShare = caps.includes("collaborate") && relayEnabled;
  const tabs: Tab[] = ["check", "new", ...(canApprove ? ["inbox" as const] : []), "history", "winloss"];
  const [requireExpiry, setRequireExpiry] = useState(false);
  const [tab, setTab] = useState<Tab>("check"), [note, setNote] = useState("");
  // "#quotes-<tab>" opens a tab (Home > Create new, the command palette); "#quotes-open-<id>" (a Home work-list row) opens that quote;
  // "#quotes-check-product-<id>" or "#quotes-check-customer-<id>" (a Sales Rep's palette pick) opens Price Check with the field filled.
  useEffect(() => {
    const read = () => {
      const m = /^#quotes-open-(.+)$/.exec(location.hash), tabHash = /^#quotes-(check|new|inbox|history|winloss)$/.exec(location.hash), fill = /^#quotes-check-(product|customer)-(.+)$/.exec(location.hash);
      if (m) open(decodeURIComponent(m[1]));
      else if (fill) { const v = decodeURIComponent(fill[2]); setCheck(c => fill[1] === "product" ? { ...c, productId: v } : { ...c, customerId: v }); setTab("check"); }
      else if (tabHash && tabs.includes(tabHash[1] as Tab)) { setNote(""); setTab(tabHash[1] as Tab); }
      else if (location.hash === "#quotes") { setNote(""); setTab("check"); } // the sidebar's Quotes link opens the first page
    };
    read(); window.addEventListener("hashchange", read); return () => window.removeEventListener("hashchange", read);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  // The page list is in the sidebar (23 Nov 2026): when this view moves itself (an opened quote shows on the Quote page),
  // the address bar follows so the sidebar and breadcrumb mark the right page.
  useEffect(() => {
    const now = location.hash.slice(1);
    if (now.startsWith("quotes") && pageOfHash(now, tabs.map(x => ({ hash: "quotes-" + x }))) !== "quotes-" + tab) markSubPage("quotes-" + tab);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab]);
  const [check, setCheck] = useState({ productId: example?.productId ?? "", customerId: example?.customerId ?? "", quantity: "1" }), [point, setPoint] = useState<PricePoint | null>(null);
  useEffect(() => { if (example) void operation(async () => { await lookUp({ productId: example.productId, customerId: example.customerId, quantity: "1" }); }); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const [customer, setCustomer] = useState(""), [quote, setQuote] = useState<QuoteView | null>(null), [lines, setLines] = useState<{ productId: string; quantity: string; price: string }[]>([]);
  const [add, setAdd] = useState({ productId: "", quantity: "1" }), [reason, setReason] = useState(""), [decisionNote, setDecisionNote] = useState("");
  const [list, setList] = useState<QuoteSummary[]>([]), [confirmNew, setConfirmNew] = useState(false), [confirmPdf, setConfirmPdf] = useState(false);
  // Simple sharing (15 Dec 2026): a pending quote is sent for approval from here, to the people picked below, and shared
  // quotes sent to this person are decided in the Approval inbox. Both read the sharing roster through quoteRelayInbox.
  const [relay, setRelay] = useState<QuoteRelayInbox | null>(null), [picked, setPicked] = useState<string[]>(["", ""]);
  const loadRelay = async () => { try { setRelay(await client.call("quoteRelayInbox", {})); } catch (e) { setRelay(null); setNote(e instanceof Error ? e.message : msg("common.operationFailed")); } };
  const sendable = !!quote && canShare && quote.status === "pending" && quote.mine && !quote.relayObject;
  useEffect(() => { if (sendable || (tab === "inbox" && canShare)) void loadRelay(); else setRelay(null); setPicked(["", ""]); }, [sendable, quote?.id, tab]); // eslint-disable-line react-hooks/exhaustive-deps
  // 11.2: the validity date being typed; it follows the open quote.
  const [validity, setValidity] = useState("");
  useEffect(() => { setValidity(quote?.validUntil ?? ""); }, [quote?.id, quote?.validUntil]);
  // 8A: guidance and cross-sell for the open quote, refreshed whenever its lines change.
  const [guide, setGuide] = useState<Results["quoteGuidance"] | null>(null), [cross, setCross] = useState<Results["quoteCrossSell"] | null>(null);
  const quoteKey = quote ? `${quote.id}|${quote.updatedAt}|${quote.lines.map(l => l.productId + ":" + l.unitCents).join(",")}` : "";
  useEffect(() => {
    if (!quote || !quote.lines.length) { setGuide(null); setCross(null); return; }
    let on = true;
    void Promise.all([client.call("quoteGuidance", { id: quote.id }), client.call("quoteCrossSell", { id: quote.id })]).then(([g, x]) => { if (on) { setGuide(g); setCross(x); } }).catch(() => { if (on) { setGuide(null); setCross(null); } });
    return () => { on = false; };
  }, [client, quoteKey]); // eslint-disable-line react-hooks/exhaustive-deps
  const [recent, setRecent] = useState<QuoteSummary | null>(null);
  useEffect(() => {
    let active = true;
    setRecent(null);
    if (tab === "new" && !quote && tier !== "starter") {
      void client.call("quoteList", { latestDraft: true }).then(rows => {
        if (active && rows[0]?.createdBy === userId) setRecent(rows[0]);
      }).catch(() => { if (active) setNote(msg("common.operationFailed")); });
    }
    return () => { active = false; };
  }, [client, userId, tier, tab, quote]);
  const load = async (pendingOnly: boolean) => setList(await client.call("quoteList", { pendingOnly }));
  useEffect(() => { if (tab === "inbox" || tab === "history") void load(tab === "inbox").catch(e => setNote(e instanceof Error ? e.message : msg("common.operationFailed"))); }, [tab, client]);
  // PR 3.1: an answer on the screen follows a colleague's change by itself. It asks again for what was checked, not for what is being typed.
  const checked = useRef<{ productId: string; customerId: string | null; quantity: string } | null>(null), [was, setWas] = useState<string | null>(null);
  const lookUp = async (args: { productId: string; customerId: string | null; quantity: string }) => { checked.current = null; setWas(null); setPoint(null); const p = await client.call("priceCheck", args); checked.current = args; setPoint(p); };
  useLiveReload(version, busy, () => {
    const args = checked.current, before = point?.bookCents;
    if (args && point) void client.call("priceCheck", args).then(p => { if (checked.current !== args) return; if (before !== undefined && p.bookCents !== before) setWas(before); setPoint(p); }).catch(() => undefined);
    if (tab === "inbox" || tab === "history") void load(tab === "inbox").catch(() => undefined);
    void recheck();
  });
  // PR 3.2: the open quote is read again, to see what changed for its lines. What the person has typed is never replaced, and an answer that
  // is older than their last save is dropped.
  const recheck = async () => {
    if (!quote) return;
    try { const v = await client.call("quoteGet", { id: quote.id }); setQuote(q => q && q.id === v.id && q.updatedAt === v.updatedAt ? v : q); } catch { /* the next change, or the next save, asks again */ }
  };
  if (tier === "starter") return <Card title={t("quotes.heading")}><p>{t("quotes.needsProfessional")}</p></Card>;

  // Stress test S6 (17 Dec 2026): a refused Price Check, line change, submit or decision is shown beside its button,
  // with focus, not in the status line at the top of the page.
  const checkError = useNearError(operation, "price-check-error"), lineError = useNearError(operation, "quote-line-error");
  const submitError = useNearError(operation, "quote-submit-error"), actionError = useNearError(operation, "quote-action-error"), choiceError = useNearError(operation, "quote-choice-error");
  const changeText = (c: LineChange) => c.gone ? t("quotes.changes.gone") : [
    ...(c.bookNow !== c.bookWas ? [t("quotes.changes.book", { was: money(c.bookWas), now: money(c.bookNow) })] : []),
    ...(c.limits ? [t("quotes.changes.limits")] : []),
    ...(c.approvalNow ? [t("quotes.changes.approval")] : []),
  ].join(" ");
  const show = (v: QuoteView) => { setQuote(v); setLines(v.lines.map(l => ({ productId: l.productId, quantity: trimQty(l.quantity), price: centsToText(l.unitCents) }))); };
  // The worker says which moves this person can make next; the buttons follow that list only.
  const next = quote?.allowedNext ?? [], editable = next.includes("edit");
  // Typed quantities and prices that differ from the saved lines. Submit saves them first, so a typed price is never dropped.
  const dirty = !!quote && editable && (lines.length !== quote.lines.length || lines.some((l, i) => l.quantity.trim() !== trimQty(quote.lines[i].quantity) || l.price.trim() !== centsToText(quote.lines[i].unitCents)));
  // PR 3.2: prices or limits changed since the lines were saved. Nothing is saved or sent until the person has answered; an item that is gone has no answer to give.
  const changes = editable && quote ? quote.changes : [], undecided = changes.some(c => !c.gone), newBook = changes.some(c => !c.gone && c.bookNow !== null && c.bookNow !== c.bookWas);
  const save = async (changed: typeof lines, choice?: PriceChoice): Promise<QuoteView | null> => {
    if (undecided && !choice) throw new Error(msg("quote.pricesChanged"));
    const input: LineInput[] = [];
    for (const l of changed) {
      const unit = l.price.trim() === "" ? null : priceToCents(l.price);
      if (l.price.trim() !== "" && unit === null) throw new Error(msg("quotes.priceFormat"));
      input.push({ productId: l.productId, quantity: l.quantity, unitCents: unit });
    }
    try { const v = await client.call("quoteLines", { id: quote!.id, lines: input, ...(choice ? { choice } : {}) }); show(v); return v; }
    catch (e) { await recheck(); throw e; } // a change that arrived a moment ago: show it with its choices
  };
  /** Removing a line needs no answer about prices. While one is waited for, only the saved line goes and the other typed values stay as they are. */
  const remove = async (at: number) => {
    if (!undecided) { await save(lines.filter((_, j) => j !== at)); return; }
    const kept = lines.filter((_, j) => j !== at);
    setQuote(await client.call("quoteLines", { id: quote!.id, lines: quote!.lines.filter((_, j) => j !== at).map(l => ({ productId: l.productId, quantity: trimQty(l.quantity), unitCents: l.unitCents })) }));
    setLines(kept);
  };
  const submit = async () => {
    let v: QuoteView | null = quote;
    if (undecided) throw new Error(msg("quote.pricesChanged"));
    if (dirty) { v = await save(lines); if (!v) return; }
    // A typed price can take a line below its floor: then the reason box appears and nothing is sent yet.
    if (v!.needsApproval && !reason.trim()) throw new Error(msg("quotes.reasonNowNeeded"));
    let sent: QuoteView;
    try { sent = await client.call("quoteSubmit", { id: v!.id, reason: reason.trim() || null }); } catch (e) { await recheck(); throw e; }
    show(sent); setNote(msg(v!.needsApproval ? (canShare ? "quotes.exceptionRequested" : "quotes.exceptionLocal") : "quotes.submitted"));
  };
  const open = (id: string) => void operation(async () => { show(await client.call("quoteGet", { id })); setTab("new"); });

  const reset = () => { setConfirmNew(false); setConfirmPdf(false); setQuote(null); setLines([]); setReason(""); setDecisionNote(""); };
  /** Stress test S30 (17 Dec 2026): Enter in a line's price or quantity applies the typed lines, as Update prices does. */
  const applyOnEnter = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key !== "Enter" || e.nativeEvent.isComposing || busy || !lines.length) return;
    e.preventDefault(); void lineError.run(async () => { await save(lines); });
  };
  /** The customer PDF of the open quote (prices only). */
  const downloadPdf = () => { if (quote) void operation(async () => { const f = await client.call("quotePdf", { id: quote.id, locale: getLocale() }); saveFile(f.name, new Blob([f.bytes as BlobPart], { type: "application/pdf" })); setNote(msg("qdoc.pdfSaved", { name: f.name })); }); };
  return <>
    <p role="status">{say(note)}</p>
    <div>

    {tab === "check" && <Card title={t("quotes.check.heading")} headingId="price-check-heading" description={t("quotes.check.body")}>
      {example && <p className={styles.muted} data-testid="price-check-example">{t("demo.priceCheckExample")}</p>}
      <form className={styles.quoteForm} onSubmit={e => { e.preventDefault(); void checkError.run(async () => { await lookUp({ productId: check.productId.trim(), customerId: check.customerId.trim() || null, quantity: check.quantity.trim() || "1" }); }); }}>
        <Lookup client={client} kind="product" label={t("quotes.sku")} value={check.productId} onChange={v => setCheck(c => ({ ...c, productId: v }))} testId="check-sku"/>
        <Lookup client={client} kind="customer" label={t("quotes.customer")} value={check.customerId} onChange={v => setCheck(c => ({ ...c, customerId: v }))} testId="check-customer"/>
        <Field label={t("quotes.quantity")}><input value={check.quantity} inputMode="decimal" onChange={e => setCheck({ ...check, quantity: e.target.value })} maxLength={20}/></Field>
        <Button variant="primary" type="submit" disabled={busy || !check.productId.trim()}>{t("quotes.check.run")}</Button>
      </form>
      {checkError.node}
      {/* 11.4: the chosen customer's book prices at quantity 1, as a file (prices only). */}
      <div className={styles.row} data-testid="price-list-export">
        <span className={styles.muted}>{t("qdoc.priceListHelp")} {t("qdoc.excelHint")}</span>
        <Button variant="primary" size="sm" icon="download" disabled={busy || !check.customerId.trim()} data-testid="price-list-xlsx" onClick={() => void operation(async () => { const f = await client.call("priceList", { customerId: check.customerId.trim(), format: "xlsx" }); saveFile(f.name, f.blob); setNote(msg("qdoc.priceListSaved", { count: f.rows })); })}>{t("qdoc.priceListXlsx")}</Button>
        <Button size="sm" icon="download" disabled={busy || !check.customerId.trim()} data-testid="price-list-csv" onClick={() => void operation(async () => { const f = await client.call("priceList", { customerId: check.customerId.trim(), format: "csv" }); saveFile(f.name, f.blob); setNote(msg("qdoc.priceListSaved", { count: f.rows })); })}>{t("qdoc.priceListCsv")}</Button>
      </div>
      {point && <div data-testid="price-check-result" data-zone={point.guard}>
        <h3><span translate="no">{point.productId}</span> {point.description}</h3>
        <Answer guard={point.guard}/>
        <p>{t("quotes.bookPrice", { price: money(point.bookCents), source: t(SOURCE[point.source]) })}</p>
        {was !== null && <p data-testid="price-check-was">{t("live.priceWas", { price: money(was) })}</p>}
        {point.customerId && <div className={styles.row}><span>{t("quotes.customerTier", { name: point.customerName || point.customerId, tier: point.tier || t("quotes.none") })}</span><Credit credit={point.credit}/></div>}
        <Thermometer value={point.bookCents} floor={point.floorCents} target={point.targetCents} start={point.startCents} label={t("quotes.meterLabel", { sku: point.productId })}/>
        {/* UI audit S04 (30 Nov 2026): carry the check into a draft instead of typing the customer and item again. */}
        <div className={styles.row}>{point.customerId
          ? <Button variant="primary" icon="quote" disabled={busy} data-testid="check-start-quote" onClick={() => void operation(async () => {
              const draft = await client.call("quoteCreate", { customerId: point.customerId! });
              show(await client.call("quoteLines", { id: draft.id, lines: [{ productId: point.productId, quantity: check.quantity.trim() || "1", unitCents: null }] }));
              setCustomer(point.customerId!); setNote(msg("quotes.startedFromCheck", { sku: point.productId })); setTab("new");
            })}>{t("quotes.startFromCheck")}</Button>
          : <p className={styles.muted} data-testid="check-start-hint">{t("quotes.startNeedsCustomer")}</p>}</div>
      </div>}
    </Card>}

    {tab === "new" && !quote && <Card title={t("quotes.new.heading")} headingId="new-quote-heading">
      {recent && <Button data-testid="resume-draft" disabled={busy} onClick={() => open(recent.id)}>
        {t("quotes.resumeDraft", { number: recent.number, customer: recent.customerName || recent.customerId })}
      </Button>}
      <form className={styles.quoteForm} onSubmit={e => { e.preventDefault(); void operation(async () => { show(await client.call("quoteCreate", { customerId: customer.trim() })); }); }}>
        <Lookup client={client} kind="customer" label={t("quotes.customer")} value={customer} onChange={setCustomer} testId="quote-customer"/>
        <Button variant="primary" type="submit" disabled={busy || !customer.trim()}>{t("quotes.new.start")}</Button>
      </form></Card>}

    {tab === "new" && quote && <Card headingId="quote-heading" data-testid="quote" data-status={quote.status}
      title={<><span translate="no">{quote.number}</span> <Badge tone={STATUS_TONE[quote.status]} data-testid="quote-status">{t(quote.status === "pending" && !quote.relayObject ? "quotes.status.pendingLocal" : STATUS[quote.status])}</Badge> <Zone guard={quote.worst} floor={quote.lines.some(lineBelowFloor)}/></>}
      actions={<>
        {/* Phase 11: copy, revise a sent quote as a new version, and the customer PDF (prices only). */}
        {next.includes("pdf") && <label><input type="checkbox" data-testid="quote-require-expiry" checked={requireExpiry} onChange={e => setRequireExpiry(e.target.checked)}/>{t("qdoc.requireExpiry")}</label>}
        {next.includes("pdf") && <Button icon="download" disabled={busy || (requireExpiry && !quote.validUntil)} data-testid="quote-pdf" onClick={() => { if (!quote.validUntil) setConfirmPdf(true); else downloadPdf(); }}>{t("qdoc.pdfButton")}</Button>}
        {next.includes("pdf") && <ShareDocument key={quote.id} client={client} caps={shares ? caps : []} kind="quote" disabled={busy || dirty} what={() => ({ kind: "quote", id: quote.id, locale: getLocale() })}/>}
        {next.includes("revise") && <Button disabled={busy} data-testid="quote-revise" onClick={() => void operation(async () => { show(await client.call("quoteRevise", { id: quote.id })); setReason(""); setDecisionNote(""); setNote(msg("qdoc.revised")); })}>{t("qdoc.reviseButton")}</Button>}
        {next.includes("copy") && <Button disabled={busy || dirty} data-testid="quote-copy" onClick={() => void operation(async () => { show(await client.call("quoteCopy", { id: quote.id })); setReason(""); setDecisionNote(""); setNote(msg("qdoc.copied")); })}>{t("qdoc.copyButton")}</Button>}
        <Button icon="plus" disabled={busy} data-testid="quote-new-another" onClick={() => { if (dirty) setConfirmNew(true); else reset(); }}>{t("quotes.new.another")}</Button></>}>
      {/* Stress test S27 (17 Dec 2026): a quote with no expiry date is confirmed here, in the page, not in the browser's own box. */}
      {confirmPdf && !quote.validUntil && <Notice tone="warn" role="alert" data-testid="quote-pdf-confirm" actions={<>
        <Button size="sm" variant="primary" data-testid="quote-pdf-confirm-yes" disabled={busy} onClick={() => { setConfirmPdf(false); downloadPdf(); }}>{t("qdoc.confirmOpenYes")}</Button>
        <Button size="sm" data-testid="quote-pdf-confirm-no" onClick={() => setConfirmPdf(false)}>{t("qdoc.confirmOpenNo")}</Button></>}>{t("qdoc.confirmOpen")}</Notice>}
      {confirmNew && <Notice tone="warn" role="alert" data-testid="quote-discard-confirm" title={t("quotes.discard.title")} actions={<>
        <Button variant="danger" size="sm" onClick={reset}>{t("quotes.discard.yes")}</Button>
        <Button size="sm" onClick={() => setConfirmNew(false)}>{t("quotes.discard.no")}</Button></>}>{t("quotes.discard.body")}</Notice>}
      <Answer guard={quote.worst} floor={quote.lines.some(lineBelowFloor)}/>
      <div className={styles.row}><span>{t("quotes.customerTier", { name: quote.customerName || quote.customerId, tier: quote.tier || t("quotes.none") })}</span><Credit credit={quote.credit}/></div>
      <div className={styles.row} data-testid="quote-validity">
        {quote.validUntil ? <Badge tone={quote.expired ? "bad" : "info"} data-testid="quote-valid-until" data-expired={quote.expired ? "yes" : "no"}>{t(quote.expired ? "qdoc.expiredOn" : "qdoc.validUntilShort", { date: fmt.date(quote.validUntil) })}</Badge> : <span className={styles.muted}>{t("qdoc.noValidity")}</span>}
        {quote.revisionOf && <span className={styles.muted} data-testid="quote-revision-of">{t("qdoc.revisionOfLine", { number: quote.revisionOf.number })}</span>}
      </div>
      {editable && <form className={styles.quoteForm} data-testid="quote-validity-form" onSubmit={e => { e.preventDefault(); void operation(async () => { show(await client.call("quoteValidity", { id: quote.id, validUntil: validity || null })); setNote(msg("qdoc.validitySaved")); }); }}>
        <Field label={t("qdoc.validUntil")}><input type="date" value={validity} onChange={e => setValidity(e.target.value)} data-testid="quote-validity-input"/></Field>
        <Button type="submit" disabled={busy || validity === (quote.validUntil ?? "")}>{t("qdoc.validitySave")}</Button>
      </form>}
      {quote.warnings.length > 0 && <Notice tone="warn" role="note"><ul>{quote.warnings.map(w => <li key={w}>{say(w)}</li>)}</ul></Notice>}
      {changes.length > 0 && <Notice tone="warn" role="status" data-testid="quote-changes" data-undecided={undecided ? "yes" : "no"} actions={undecided ? <>
        {newBook && <Button size="sm" variant="primary" disabled={busy} data-testid="quote-update-lines" onClick={() => void choiceError.run(async () => { if (await save(lines, "update")) setNote(msg("quotes.changes.updated")); })}>{t("quotes.changes.update")}</Button>}
        <Button size="sm" variant={newBook ? undefined : "primary"} disabled={busy} data-testid="quote-keep-prices" onClick={() => void choiceError.run(async () => { if (await save(lines, "keep")) setNote(msg("quotes.changes.kept")); })}>{t("quotes.changes.keep")}</Button></> : undefined}>
        {undecided && <p><strong>{t("quotes.changes.title")}</strong> {t(newBook ? "quotes.changes.body" : "quotes.changes.bodyLimits")}</p>}
        <ul>{changes.slice(0, SHOWN_CHANGES).map(c => <li key={c.lineNo} data-testid={`quote-change-${c.lineNo}`}><span translate="no">{c.productId}</span>{": "}<span>{changeText(c)}</span></li>)}</ul>
        {changes.length > SHOWN_CHANGES && <p>{t("quotes.changes.more", { count: changes.length - SHOWN_CHANGES })}</p>}
      </Notice>}
      {choiceError.node}
      <dl className={styles.totals}>
        <div><dt>{t("quotes.total")}</dt><dd data-testid="quote-total">{fmt.currency(quote.totalCents)}</dd></div>
        <div><dt>{t("quotes.position")}</dt><dd>{quote.positionBp === null ? t("quotes.none") : fmt.percent((Number(quote.positionBp) / 100).toFixed(1))}</dd></div>
        {seesCost && <div><dt>{t("quotes.margin")}</dt><dd data-testid="quote-margin">{quote.marginRate == null ? t("quotes.none") : fmt.percent(quote.marginRate)}</dd></div>}
        {seesCost && <div><dt>{t("quotes.marginAmount")}</dt><dd>{money(quote.marginCents)}</dd></div>}
      </dl>
      {seesCost && !!quote.uncostedLines && <p className={styles.muted}>{t("quotes.uncosted", { count: quote.uncostedLines })}</p>}
      <DataGrid label={t("quotes.linesLabel")} testId="quote-lines" rows={quote.lines} rowKey={l => String(l.lineNo)} rowProps={l => ({ "data-zone": l.guard })} columns={[
        // 8.14: the row shows the zone pill; the thermometer opens with the row's "Price position" detail instead of drawing in every row.
        { id: "sku", name: t("quotes.sku"), value: l => l.productId, cell: l => <span className={styles.wrap}><span translate="no">{l.productId}</span><br/><span className={styles.muted}>{l.description}</span>
          <details className={styles.lineDetail} data-testid={`line-position-${l.lineNo}`}><summary>{t("quotes.positionDetail")}</summary><Thermometer value={l.unitCents} floor={l.floorCents} target={l.targetCents} start={l.startCents} label={t("quotes.meterLabel", { sku: l.productId })}/></details></span> },
        { id: "quantity", name: t("quotes.quantity"), type: "decimal", value: l => trimQty(l.quantity), cell: l => { const i = quote.lines.indexOf(l); return editable ? <input aria-label={t("quotes.quantityFor", { sku: l.productId })} onKeyDown={applyOnEnter} inputMode="decimal" value={lines[i]?.quantity ?? ""} onChange={e => setLines(lines.map((x, j) => j === i ? { ...x, quantity: e.target.value } : x))}/> : fmt.decimal(trimQty(l.quantity)); } },
        { id: "unit", name: t("quotes.unitPrice"), type: "money", value: l => String(l.unitCents), cell: l => { const i = quote.lines.indexOf(l); return editable ? <MoneyInput aria-label={t("quotes.priceFor", { sku: l.productId })} onKeyDown={applyOnEnter} value={lines[i]?.price ?? ""} onValue={v => setLines(lines.map((x, j) => j === i ? { ...x, price: v } : x))} data-testid={`price-${l.lineNo}`}/> : fmt.currency(l.unitCents); } },
        { id: "book", name: t("quotes.book"), type: "money", value: l => l.bookCents === null || l.bookCents === undefined ? null : String(l.bookCents), cell: l => <>{money(l.bookCents)}<br/><span className={styles.muted}>{t(SOURCE[l.source])}</span></> },
        { id: "zone", name: t("quotes.zone"), value: l => t(zoneKey(l.guard, lineBelowFloor(l))), cell: l => <Zone guard={l.guard} floor={lineBelowFloor(l)}/> },
        { id: "suggested", name: t("guidance.column"), type: "money", value: l => guide?.lines.find(g => g.lineNo === l.lineNo)?.suggestedCents ?? null, cell: l => {
          const g = guide?.lines.find(x => x.lineNo === l.lineNo), i = quote.lines.indexOf(l);
          // The row keeps one height, while it loads and whatever comes, so nothing below it moves (CI on PR #209: a label that wrapped pushed Submit away): the
          // label's place is as large as the largest of them, in this language and at this width.
          const label = (shown: MessageKey | null) => <span className={styles.oneOf}>{BASIS_LABELS.map(k => <span key={k} className={styles.muted} aria-hidden={k !== shown || undefined} data-shown={k === shown ? "yes" : "no"}>{t(k)}</span>)}</span>;
          const room = editable && <Button size="sm" disabled tabIndex={-1} aria-hidden="true" style={{ visibility: "hidden" }}>{t("guidance.use")}</Button>;
          if (!g) return <div className={styles.wrap} aria-hidden="true" style={{ visibility: "hidden" }}><strong>0</strong><br/>{label(null)}<details><summary>0</summary></details>{room}</div>;
          return <div className={styles.wrap} data-testid={`guidance-${l.lineNo}`} data-suggested={g.suggestedCents ?? ""} data-basis={g.basis}>
            <strong>{g.suggestedCents === null ? "—" : money(g.suggestedCents)}</strong><br/>{label(g.suggestedCents === null ? "guidance.basis.none" : BASIS[g.basis])}
            <details><summary>{t("guidance.why")}</summary><ul className={styles.small}>{g.reasons.map((r, n) => <li key={n}>{reasonText(r)}</li>)}</ul></details>
            {g.suggestedCents === null || g.suggestedCents === String(l.unitCents) ? room : editable && <Button size="sm" disabled={busy || undecided} aria-label={t("guidance.useFor", { sku: l.productId })} data-testid={`guidance-use-${l.lineNo}`}
              onClick={() => void lineError.run(async () => { await save(lines.map((x, j) => j === i ? { ...x, price: centsToText(g.suggestedCents!) } : x)); })}>{t("guidance.use")}</Button>}
          </div>;
        } },
        { id: "total", name: t("quotes.lineTotal"), type: "money", value: l => String(l.totalCents) },
        ...(seesCost ? [{ id: "margin", name: t("quotes.lineMargin"), type: "percent" as const, value: (l: QuoteView["lines"][number]) => l.marginRate == null ? null : String(l.marginRate), cell: (l: QuoteView["lines"][number]) => l.marginRate == null ? t("quotes.none") : fmt.percent(l.marginRate) }] : []),
        ...(editable ? [{ id: "actions", name: t("quotes.actions"), cell: (l: QuoteView["lines"][number]) => <Button size="sm" variant="ghost" disabled={busy} onClick={() => void lineError.run(() => remove(quote.lines.indexOf(l)))}>{t("quotes.remove")}</Button> }] : []),
      ]}/>
      {quote.lines.length > 0 && <p className={styles.small}>{t("guidance.note")}</p>}
      {editable && <>
        {dirty && <p className={styles.muted} role="status" data-testid="quote-unsaved">{t("quotes.unsaved")}</p>}
        <Button disabled={busy || undecided || !lines.length} onClick={() => void lineError.run(async () => { await save(lines); })}>{t("quotes.reprice")}</Button>
        <form className={styles.quoteForm} onSubmit={e => { e.preventDefault(); if (!add.productId.trim()) return; void lineError.run(async () => { await save([...lines, { productId: add.productId.trim(), quantity: add.quantity.trim() || "1", price: "" }]); setAdd({ productId: "", quantity: "1" }); }); }}>
          <Lookup client={client} kind="product" label={t("quotes.addSku")} value={add.productId} onChange={v => setAdd(a => ({ ...a, productId: v }))} testId="add-sku"/>
          <Field label={t("quotes.quantity")}><input value={add.quantity} inputMode="decimal" onChange={e => setAdd({ ...add, quantity: e.target.value })} maxLength={20}/></Field>
          <Button type="submit" disabled={busy || undecided || !add.productId.trim()}>{t("quotes.addLine")}</Button>
        </form>
        {lineError.node}
        {quote.needsApproval && !canShare && <Notice tone="warn" data-testid="quote-sharing-warning">{t("quotes.sharingOffBefore")}</Notice>}
        {quote.needsApproval && <Field label={t("quotes.reason")}><textarea className={styles.textarea} value={reason} maxLength={500} onChange={e => setReason(e.target.value)} data-testid="exception-reason"/></Field>}
        <Button variant="primary" disabled={busy || undecided || !lines.length || (!dirty && quote.needsApproval && !reason.trim())} data-testid="quote-submit" onClick={() => void submitError.run(submit)}>{t(quote.needsApproval ? "quotes.requestException" : "quotes.submit")}</Button>
        {submitError.node}
      </>}
      {/* Below the buttons (23 Dec 2026): it loads a moment after a line is added, and above them it pushed Submit away from under the pointer,
          so that a click in that moment did nothing. */}
      {quote.lines.length > 0 && cross && <section aria-labelledby="cross-heading" data-testid="cross-sell">
        <h3 id="cross-heading">{t("cross.heading")}</h3><p className={styles.small}>{t("cross.help")}</p>
        {!cross.suggestions.length ? <p className={styles.muted} data-testid="cross-sell-empty">{t("cross.none")}</p> :
        <DataGrid label={t("cross.heading")} testId="cross-sell-grid" rows={cross.suggestions} rowKey={x => x.productId} columns={[
          { id: "item", name: t("cross.item"), value: x => x.productId, cell: x => <span className={styles.wrap}><span translate="no">{x.productId}</span>{x.description ? <><br/><span className={styles.muted}>{x.description}</span></> : null}</span> },
          { id: "basedOn", name: t("cross.basedOn"), value: x => x.basedOn, cell: x => <span translate="no">{x.basedOn}</span> },
          { id: "together", name: t("cross.together"), type: "int", num: true, value: x => x.together },
          { id: "confidence", name: t("cross.confidence"), type: "percent", num: true, value: x => x.confidence, cell: x => fmt.percent(x.confidence) },
          { id: "lift", name: t("cross.lift"), type: "decimal", num: true, value: x => x.lift, cell: x => fmt.decimal(x.lift) },
          ...(editable ? [{ id: "add", name: t("quotes.actions"), cell: (x: Results["quoteCrossSell"]["suggestions"][number]) => <Button size="sm" disabled={busy || undecided} aria-label={t("cross.addFor", { sku: x.productId })} data-testid={`cross-add-${x.productId}`}
            onClick={() => void lineError.run(async () => { await save([...lines, { productId: x.productId, quantity: "1", price: "" }]); })}>{t("cross.add")}</Button> }] : []),
        ]}/>}
      </section>}
      {quote.exceptionReason && <p><strong>{t("quotes.reasonLabel")}</strong> {quote.exceptionReason}</p>}
      {quote.decidedAt && <p>{t("quotes.decided", { status: t(STATUS[quote.status]), date: fmt.date(quote.decidedAt.slice(0, 10)) })}{quote.decisionNote && <span> {quote.decisionNote}</span>}</p>}
      {next.includes("withdraw") && <div className={styles.row}>
        <Button disabled={busy} data-testid="quote-withdraw" onClick={() => void actionError.run(async () => { const reasonWas = quote.exceptionReason ?? ""; show(await client.call("quoteWithdraw", { id: quote.id })); setReason(reasonWas); setNote(msg("quotes.withdrawn")); })}>{t("quotes.withdraw")}</Button>
      </div>}
      {next.includes("withdraw") && !canShare && <p className={styles.muted} role="note" data-testid="quote-sharing-off">{t("quotes.sharingOff")}</p>}
      {next.includes("withdraw") && canShare && <div className={styles.row}>
        {!quote.relayObject && <SendForApproval relay={relay} levels={levelsFor(String(quote.totalCents), "standard")} picked={picked} setPicked={setPicked} busy={busy}
          onSend={approvers => void actionError.run(async () => { show(await client.call("quoteShare", { id: quote.id, preset: "standard", approvers })); setNote(msg("quotes.shared")); })}/>}
        {quote.relayObject && <Button disabled={busy} data-testid="quote-check-decision" onClick={() => void actionError.run(async () => { show(await client.call("quoteRelaySync", { id: quote.id })); })}>{t("quotes.checkDecision")}</Button>}
      </div>}
      {next.includes("decide") && <div>
        <Field label={t("quotes.decisionNote")}><textarea className={styles.textarea} value={decisionNote} maxLength={500} onChange={e => setDecisionNote(e.target.value)}/></Field>
        <div className={styles.row}>
          <Button variant="primary" disabled={busy} onClick={() => void actionError.run(async () => { show(await client.call("quoteDecide", { id: quote.id, decision: "approve", note: decisionNote.trim() || null })); setNote(msg("quotes.approvedNote")); })}>{t("quotes.approve")}</Button>
          <Button disabled={busy} onClick={() => void actionError.run(async () => { show(await client.call("quoteDecide", { id: quote.id, decision: "reject", note: decisionNote.trim() || null })); setNote(msg("quotes.rejectedNote")); })}>{t("quotes.reject")}</Button>
        </div></div>}
      {actionError.node}
      {quote.status !== "draft" && (quote.mine || canApprove || seesCost) && <OutcomePanel client={client} quote={quote} busy={busy} operation={operation} onSaved={v => { show(v); setNote(msg("winloss.saved")); }}/>}
    </Card>}
    {tab === "winloss" && <WinLossReport client={client} busy={busy} operation={operation}/>}

    {tab === "inbox" && canShare && <SharedApprovals relay={relay} busy={busy} refresh={() => void operation(loadRelay)}
      decide={(id, decision) => void operation(async () => { setRelay(await client.call("quoteRelayDecide", { id, decision })); setNote(msg(decision === "approve" ? "quotes.relay.approved" : "quotes.relay.rejected")); })}/>}
    {(tab === "inbox" || tab === "history") && <Card title={t(tab === "inbox" ? "quotes.inbox.heading" : "quotes.history.heading")} headingId="quote-list-heading">
      {!list.length ? <p>{t(tab === "inbox" ? "quotes.inbox.empty" : "quotes.history.empty")}</p> : <DataGrid label={t(tab === "inbox" ? "quotes.inbox.heading" : "quotes.history.heading")} testId="quote-list" rows={list} rowKey={q => q.id} columns={[
        { id: "number", name: t("quotes.number"), value: q => q.number, cell: q => <Button size="sm" variant="ghost" disabled={busy} onClick={() => open(q.id)}><span translate="no">{q.number}</span></Button> },
        { id: "customer", name: t("quotes.customer"), value: q => q.customerName || q.customerId },
        { id: "status", name: t("quotes.statusLabel"), value: q => t(q.status === "pending" && !q.linked ? "quotes.status.pendingLocal" : STATUS[q.status]) },
        { id: "zone", name: t("quotes.zone"), value: q => t(zoneKey(q.worst, false)), cell: q => <Zone guard={q.worst} floor={false}/> },
        { id: "total", name: t("quotes.total"), type: "money", value: q => String(q.totalCents) },
        { id: "updated", name: t("quotes.updated"), type: "date", value: q => q.updatedAt.slice(0, 10) },
      ]}/>}
    </Card>}
    </div>
  </>;
}

/** The approvers a pending quote needs: one Pricing Owner, and a second-level manager when the amount needs two levels. */
function SendForApproval({ relay, levels, picked, setPicked, busy, onSend }: { relay: QuoteRelayInbox | null; levels: 1 | 2; picked: string[]; setPicked: (v: string[]) => void; busy: boolean; onSend: (approvers: string[]) => void }) {
  if (!relay) return null;
  if (!relay.joined) return <p className={styles.muted} role="note" data-testid="quote-sharing-setup">{t("quotes.notJoined")}</p>;
  if (relay.approvers.length < levels) return <p className={styles.muted} role="note" data-testid="quote-no-approvers">{t("quotes.noApprovers")}</p>;
  const chosen = picked.slice(0, levels), ready = chosen.every(Boolean) && new Set(chosen).size === levels;
  const select = (i: number, label: MessageKey) => <Field label={t(label)}><select value={picked[i]} data-testid={"quote-approver-" + (i + 1)} onChange={e => { const v = [...picked]; v[i] = e.target.value; setPicked(v); }}>
    <option value="">{t("quotes.approverChoose")}</option>
    {relay.approvers.filter(a => i === 0 || a.userId !== picked[0]).map(a => <option key={a.userId} value={a.userId}>{a.label}</option>)}
  </select></Field>;
  return <form className={styles.row} data-testid="quote-send-approval" onSubmit={e => { e.preventDefault(); if (ready) onSend(chosen); }}>
    {select(0, "quotes.approverFirst")}{levels === 2 && select(1, "quotes.approverSecond")}
    <Button type="submit" variant="primary" disabled={busy || !ready}>{t("quotes.share")}</Button>
  </form>;
}

/** Quotes › Approval inbox: shared quotes other members sent to this person, decided here. */
function SharedApprovals({ relay, busy, refresh, decide }: { relay: QuoteRelayInbox | null; busy: boolean; refresh: () => void; decide: (id: string, decision: "approve" | "reject") => void }) {
  const items = relay?.items ?? [];
  return <Card title={t("quotes.relay.heading")} headingId="quote-relay-heading" data-testid="quote-relay-inbox" actions={<Button size="sm" disabled={busy} onClick={refresh}>{t("quotes.relay.refresh")}</Button>}>
    {relay && !relay.joined ? <p className={styles.muted}>{t("quotes.notJoined")}</p>
    : !items.length ? <p>{t("quotes.relay.empty")}</p>
    : <DataGrid label={t("quotes.relay.heading")} testId="quote-relay-list" rows={items} rowKey={i => i.id} columns={[
      { id: "number", name: t("quotes.number"), value: i => i.reference, cell: i => <span translate="no">{i.reference}</span> },
      { id: "from", name: t("quotes.relay.from"), value: i => i.authorLabel, cell: i => <span translate="no">{i.authorLabel}</span> },
      { id: "total", name: t("quotes.total"), type: "money", value: i => i.amountMinor },
      { id: "level", name: t("quotes.relay.level"), value: i => t("quotes.relay.levelOf", { level: String(i.level), count: String(i.levels) }) },
      { id: "decide", name: t("quotes.relay.decide"), cell: i => <span className={styles.row}>
        <Button size="sm" variant="primary" disabled={busy} onClick={() => decide(i.id, "approve")}>{t("quotes.approve")}</Button>
        <Button size="sm" disabled={busy} onClick={() => decide(i.id, "reject")}>{t("quotes.reject")}</Button></span> },
    ]}/>}
  </Card>;
}
