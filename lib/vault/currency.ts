import {hasSupplier} from '../rebate/input';
import {hasRebates} from '../rebate/input';
// Local-only cent-denominated currencies and exact, manually supplied batch FX.
import type { Engine } from './engine';
import { sqlText as Q } from '../spike/exact';
import { rha } from '../margin/decimal';
import { rhaSql } from '../margin/sql';
import { msg } from '../i18n/core';
import { VaultError } from './protocol';

// This engine reconciles cents. Zero/three-minor-unit ISO currencies need a future
// scale migration; accepting them today would silently misstate stored amounts.
const CENT_CODES = Intl.supportedValuesOf('currency').filter(code =>
  new Intl.NumberFormat('en', { style: 'currency', currency: code }).resolvedOptions().maximumFractionDigits === 2);
/**
 * Stress test F15: the browser's list still carries codes no distributor invoices in. Left out: currencies withdrawn
 * from circulation (HRK became EUR, CUC was withdrawn, SLL became SLE, ZWL became ZWG, ANG became XCG) and the
 * "X" units that are not cash (XDR, XSU, XUA, the precious metals and the test codes). The cash "X" currencies stay.
 */
const WITHDRAWN = new Set(['HRK', 'CUC', 'SLL', 'ZWL', 'ANG']);
const CASH_X = new Set(['XAF', 'XCD', 'XCG', 'XOF', 'XPF']);
/** Currencies offered in pickers and accepted for a new choice (a workspace currency, a file's source currency). */
export const CURRENCIES = CENT_CODES.filter(code => !WITHDRAWN.has(code) && (!code.startsWith('X') || CASH_X.has(code)));
/** Every cent currency the engine can store: a workspace set to a code later withdrawn keeps working. */
export const STORED_CURRENCIES = CENT_CODES;
export function currencyCode(code: string, list: readonly string[] = CURRENCIES) {
  if (!list.includes(code)) throw new VaultError('CURRENCY', msg('fx.invalidCurrency'));
  return code;
}
export function rateParts(rate: string) {
  if (typeof rate !== 'string' || !/^(0|[1-9]\d{0,5})(\.\d{1,12})?$/.test(rate)) throw new VaultError('CURRENCY', msg('fx.invalidRate'));
  const [whole, fraction = ''] = rate.split('.'), numerator = BigInt(whole + fraction), denominator = BigInt(10) ** BigInt(fraction.length);
  if (numerator <= BigInt(0)) throw new VaultError('CURRENCY', msg('fx.invalidRate'));
  return { numerator, denominator, rate: whole + (fraction.replace(/0+$/, '') ? '.' + fraction.replace(/0+$/, '') : '') };
}
export function batchFx(source: string, workspace: string, rate: string) {
  currencyCode(workspace, STORED_CURRENCIES); currencyCode(source, source === workspace ? STORED_CURRENCIES : CURRENCIES);
  const parts = rateParts(rate);
  if (source === workspace && parts.numerator !== parts.denominator) throw new VaultError('CURRENCY', msg('fx.sameRate'));
  return { sourceCurrency: source, workspaceCurrency: workspace, fxRate: parts.rate };
}
export const convertCents = (cents: bigint, rate: string) => { const p = rateParts(rate); return rha(cents * p.numerator, p.denominator); };
export const convertCentsSql = (cents: string, rate: string) => { const p = rateParts(rate); return `CAST(${rhaSql(`CAST(${cents} AS HUGEINT)*${p.numerator}`, `CAST(${p.denominator} AS HUGEINT)`)} AS BIGINT)`; };
/** Decimal source amount (up to six places) -> workspace cents, one final rounding. */
/** Text to DECIMAL(20,6). QA 30 Nov 2026 (speed): DuckDB-Wasm parses text into a 128-bit decimal about 25 times slower
 * than into a 64-bit one, and this ran several times per amount of every imported row (66 s of a 1M-line import). The
 * 64-bit DECIMAL(18,6) is tried first; a value it cannot hold (13 or more whole digits) falls back to the 128-bit parse.
 * Both widths parse and round alike, so the value is the same (tests/studio-amounts.test.ts). */
export const amountDecimalSql = (amount: string) => `coalesce(try_cast(${amount} AS DECIMAL(18,6)), try_cast(${amount} AS DECIMAL(20,6)))`;
/** The conversion in two steps, so a query can parse the text once (micro: millionths times the rate's numerator, at
 * most about 1e38, inside HUGEINT for every DECIMAL(20,6)) and round that column (cents). */
export const convertAmountParts = (amount: string, rate: string) => { const p = rateParts(rate);
  return { micro: `CAST(${amountDecimalSql(amount)}*1000000 AS HUGEINT)*${p.numerator}`, cents: (micro: string) => `TRY_CAST(${rhaSql(micro, `CAST(${p.denominator * BigInt(10000)} AS HUGEINT)`)} AS BIGINT)` }; };
export const convertAmountSql = (amount: string, rate: string) => { const p = convertAmountParts(amount, rate); return p.cents(p.micro); };
export async function workspaceCurrency(e: Engine): Promise<string> {
  return String((await e.conn.query('SELECT currency FROM vault_meta WHERE id=1')).toArray()[0]?.currency ?? 'USD');
}
export async function sourceFx(e: Engine, source: string) {
  const r = (await e.conn.query(`SELECT source_currency,workspace_currency,fx_rate FROM import_batches WHERE source_id=${Q(source)} ORDER BY imported_at LIMIT 1`)).toArray()[0];
  return batchFx(String(r?.source_currency ?? 'USD'), String(r?.workspace_currency ?? 'USD'), String(r?.fx_rate ?? '1'));
}
// Even non-monetary imported data blocks a change. Deleting one file cannot relabel
// quotes, guardrails, receipts or relay objects that were derived from that data.
/**
 * A vault that has joined sharing (or has a key publication of its own waiting) holds shared amounts in its currency.
 * Simple sharing, part 2b: a device registers its sharing key when the vault opens, so a relay state with only an
 * identity is no data and must not block choosing the currency of a new vault. Unreadable state counts as data.
 */
async function relayJoined(e: Engine) {
  const row = (await e.conn.query("SELECT payload FROM relay_state WHERE id=1")).toArray()[0] as { payload?: unknown } | undefined;
  if (!row) return false;
  try { const v = JSON.parse(String(row.payload)) as { epochs?: unknown[]; pendingEpoch?: unknown }; return !!v.epochs?.length || !!v.pendingEpoch; }
  catch { return true; }
}
export async function currencyChangeSql(e: Engine, code: string) {
  currencyCode(code);
  if (code === await workspaceCurrency(e)) return '';
  const tables = ['source_files','import_batches','products','customers','sales_lines','vendor_costs','price_matrix','price_guardrails','rules','rule_runs','price_versions','roi_ledger','quotes','quote_lines','competitor_prices','price_export_receipts'];
  if(await hasRebates(e))tables.push('rebate_programs','rebate_tiers','rebate_accruals');
  if(await hasSupplier(e))tables.push('supplier_claims','purchases');
  const r = (await e.conn.query(`SELECT (${tables.map(t => `(SELECT count(*) FROM ${t})`).join('+')})::VARCHAR AS n`)).toArray()[0];
  if (BigInt(r.n) > BigInt(0) || await relayJoined(e)) throw new VaultError('CURRENCY', msg('fx.changeBlocked'));
  return `UPDATE vault_meta SET currency=${Q(code)} WHERE id=1`;
}
/** Picker options: the offered list, plus a stored code that is no longer offered so the current value still shows. */
export const currencyChoices = (current?: string | null) => !current || CURRENCIES.includes(current) || !STORED_CURRENCIES.includes(current) ? CURRENCIES : [current, ...CURRENCIES];
