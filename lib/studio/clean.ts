// Resilient parser: turn messy export values into canonical text before exact SQL
// validation. Anything that cannot be cleaned unambiguously is returned unchanged,
// so the import rejects it with a location instead of guessing. Pure functions.
import { isoDate, type DateFormat } from "./formats";
import { msg } from "../i18n/core";
export type CleanNote = "symbols" | "grouping" | "placeholder" | "negative" | "time" | "short_year" | "month_name" | "id_decimal" | "apostrophe" | "spaces" | "rounded" | "percent" | "hidden";
export const NOTE_TEXT: Record<CleanNote, string> = {
  rounded: msg("cleaned.roundedAmountsWithMore"), percent: msg("cleaned.readPercentSigns"),
  symbols: msg("cleaned.removedCurrencySymbolsOr"), grouping: msg("cleaned.removedThousandsSeparators"), placeholder: msg("cleaned.treatedPlaceholdersTbdCall"),
  negative: msg("cleaned.readParenthesesOrA"), time: msg("cleaned.droppedTheTimeOf"), short_year: msg("cleaned.expandedTwoDigitYears"),
  month_name: msg("cleaned.readMonthNames"), id_decimal: msg("cleaned.removedASpreadsheet0"), apostrophe: msg("cleaned.removedALeadingText"), spaces: msg("cleaned.collapsedRepeatedSpaces"),
  hidden: msg("cleaned.removedHiddenCharacters"),
};
const PLACEHOLDER = /^(tbd|tba|call|call for price|n\/?a|na|null|none|nil|pending|see note|\?+|-+|–|—|#n\/a|#value!|#ref!)$/i;
// Stress test S29 (17 Dec 2026): a dollar sign with its country letters (US$, CA$, C$, AU$, A$, NZ$, HK$, S$, MX$) is
// removed whole; before, only the "$" went and "US1234.00" was then refused as not a number.
const CURRENCY = /^(usd|cad|aud|eur|gbp|inr|mxn)\s*|\s*(usd|cad|aud|eur|gbp|inr|mxn)$|(?:us|ca|au|nz|hk|mx|c|a|s)\$|[$£€¥₹]/gi;
type Out = { value: string; notes: CleanNote[] };
/** Numbers become a plain canonical decimal ("-1234.5"); signs survive so negatives can be reported. */
export function cleanNumber(raw: string, decimal: "dot" | "comma"): Out {
  const notes: CleanNote[] = [];
  let v = raw.replace(/[  ]/g, " ").trim();
  if (!v) return { value: "", notes };
  if (PLACEHOLDER.test(v)) return { value: "", notes: ["placeholder"] };
  let negative = false;
  if (/^\(.*\)$/.test(v)) { negative = true; v = v.slice(1, -1).trim(); notes.push("negative"); }
  if (/-$/.test(v) && !/^-/.test(v)) { negative = true; v = v.slice(0, -1).trim(); notes.push("negative"); }
  const stripped = v.replace(CURRENCY, "").trim();
  if (stripped !== v) { notes.push("symbols"); v = stripped; }
  if (v.startsWith("-")) { negative = !negative; v = v.slice(1).trim(); }
  else if (v.startsWith("+")) v = v.slice(1).trim();
  // SQL Server and some ERPs write ".9999" without the leading zero (6A, AdventureWorks).
  if (/^[.,]\d+$/.test(v) && (v[0] === "." ? decimal === "dot" : decimal === "comma")) v = "0" + v;
  const group = decimal === "dot" ? /^\d{1,3}([, '’]\d{3})+(\.\d+)?$/ : /^\d{1,3}([. '’]\d{3})+(,\d+)?$/;
  if (group.test(v)) { v = v.replace(decimal === "dot" ? /[, '’]/g : /[. '’]/g, ""); notes.push("grouping"); }
  if (decimal === "comma") v = v.replace(",", ".");
  const m = /^(\d+)(?:\.(\d+))?$/.exec(v);
  if (!m) return { value: raw.trim(), notes: [] }; // unchanged: the import reports it
  const int = m[1].replace(/^0+(?=\d)/, ""), frac = m[2] ?? "";
  const zero = /^0+$/.test(int + frac);
  return { value: (negative && !zero ? "-" : "") + int + (frac ? "." + frac : ""), notes };
}
/**
 * Stress test S13 (17 Dec 2026): a percent as people write it. A trailing "%" is read ("5%" is 5, in percent), and the
 * caller learns that the sign was there, so a column mapped as a 0-1 fraction still reads "5%" as five percent.
 */
export function cleanPercent(raw: string, decimal: "dot" | "comma"): Out & { sign: boolean } {
  const m = /^(.*?)\s*%$/.exec(raw.replace(/[\u00a0\u202f]/g, " ").trim());
  if (!m) return { ...cleanNumber(raw, decimal), sign: false };
  const r = cleanNumber(m[1], decimal);
  return /^-?\d+(\.\d+)?$/.test(r.value) ? { value: r.value, notes: [...r.notes, "percent"], sign: true } : { value: raw.trim(), notes: [], sign: false };
}
/** A spreadsheet number format shows a percent: a "%" outside quoted text and not escaped (built-in 9 "0%", 10 "0.00%"). */
export function isPercentFormat(code: string | number | undefined) { return typeof code === "number" ? code === 9 || code === 10 : !!code && /%/.test(code.replace(/"[^"]*"/g, "").replace(/\\./g, "")); }
/** The text a percent-formatted cell shows: the stored fraction times 100, exactly ("0.05" -> "5%", "0.125" -> "12.5%"). */
export function percentText(stored: string) {
  const m = /^(-?)(\d+)(?:\.(\d+))?$/.exec(stored);
  if (!m) return stored;
  const frac = (m[3] ?? "").padEnd(2, "0"), int = (m[2] + frac.slice(0, 2)).replace(/^0+(?=\d)/, ""), rest = frac.slice(2).replace(/0+$/, "");
  return `${m[1]}${int}${rest ? "." + rest : ""}%`;
}
const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const month = (s: string) => { const i = MONTHS.indexOf(s.slice(0, 3).toLowerCase()); return i < 0 ? 0 : i + 1; };
const pad = (x: number) => String(x).padStart(2, "0");
/** Dates become ISO when they parse unambiguously in the chosen format (time dropped, 2-digit years expanded). */
export function cleanDate(raw: string, format: DateFormat): Out {
  const notes: CleanNote[] = [];
  let v = raw.trim();
  if (!v) return { value: "", notes };
  if (PLACEHOLDER.test(v)) return { value: "", notes: ["placeholder"] };
  const timeless = v.replace(/[ T]\d{1,2}:\d{2}(:\d{2}(\.\d+)?)?\s*(am|pm)?\s*(z|[+-]\d{2}:?\d{2})?$/i, "");
  if (timeless !== v) { notes.push("time"); v = timeless.trim(); }
  let m = /^(\d{1,2})[ -]([a-z]{3,9})\.?[ ,-]+(\d{2}|\d{4})$/i.exec(v) || null;
  if (m && month(m[2])) { notes.push("month_name"); return { value: iso(Number(year(m[3], notes)), month(m[2]), Number(m[1]), v), notes }; }
  m = /^([a-z]{3,9})\.? (\d{1,2}),? (\d{4})$/i.exec(v);
  if (m && month(m[1])) { notes.push("month_name"); return { value: iso(Number(m[3]), month(m[1]), Number(m[2]), v), notes }; }
  const short = /^(\d{1,2})([/.-])(\d{1,2})\2(\d{2})$/.exec(v);
  if (short && format !== "YYYY-MM-DD") { v = `${short[1]}${short[2]}${short[3]}${short[2]}${year(short[4], notes)}`; }
  const out = isoDate(v, format);
  return out ? { value: out, notes } : { value: raw.trim(), notes: [] };
}
function year(y: string, notes: CleanNote[]) { if (y.length === 4) return y; notes.push("short_year"); const n = Number(y); return String(n < 70 ? 2000 + n : 1900 + n); }
function iso(y: number, mo: number, d: number, fallback: string) {
  const t = new Date(Date.UTC(y, mo - 1, d));
  return y >= 1900 && y <= 2100 && t.getUTCMonth() === mo - 1 && t.getUTCDate() === d ? `${y}-${pad(mo)}-${pad(d)}` : fallback;
}
/**
 * Stress test S21 (17 Dec 2026): characters that show nothing but change the text: zero-width spaces and joiners, the
 * byte-order mark, the soft hyphen and the marks that set text direction (RLM, LRM, embeddings, overrides, isolates).
 * "C\u200B1" or "P\u202E1" look like "C1" and "P1" on screen but would be different customers and products.
 */
export const HIDDEN_CHARS = /[\u00AD\u061C\u180E\u200B-\u200F\u202A-\u202E\u2060-\u2064\u2066-\u2069\uFEFF]/g;
/** IDs: drop hidden characters, trim, drop Excel's leading apostrophe and a float ".0" on numeric IDs, collapse spaces. */
export function cleanId(raw: string): Out {
  const notes: CleanNote[] = [];
  let v = raw.replace(HIDDEN_CHARS, "");
  if (v.length !== raw.length) notes.push("hidden");
  v = v.trim();
  if (PLACEHOLDER.test(v)) return { value: "", notes: ["placeholder"] };
  if (v.startsWith("'")) { v = v.slice(1).trim(); notes.push("apostrophe"); }
  if (/^\d+\.0+$/.test(v)) { v = v.replace(/\.0+$/, ""); notes.push("id_decimal"); }
  if (/\s{2,}/.test(v)) { v = v.replace(/\s{2,}/g, " "); notes.push("spaces"); }
  return { value: v, notes };
}
/**
 * A canonical amount with more than two decimals ("2024.9940") rounded to the cent, half
 * away from zero ("2024.99"). Returns the value unchanged when it has two decimals or fewer,
 * and null when it is not a canonical number (the import then reports it).
 */
export function toCents(value: string) {
  const m = /^(-?)(\d+)(?:\.(\d+))?$/.exec(value);
  if (!m) return null;
  const frac = m[3] ?? "";
  if (frac.length <= 2) return value;
  // Half away from zero, decided by the third decimal (0.1250 -> 0.13, 0.1249 -> 0.12).
  const whole = BigInt(m[2] + frac.slice(0, 2)) + (Number(frac[2]) >= 5 ? BigInt(1) : BigInt(0));
  const neg = m[1] === "-" && whole !== BigInt(0);
  return (neg ? "-" : "") + (whole / BigInt(100)).toString() + "." + (whole % BigInt(100)).toString().padStart(2, "0");
}
/**
 * Exact share of a list amount in cents, rounded half away from zero: rate is a percent
 * (scale 100, "30.00" = 30%) or a fraction (scale 1, "0.05" = 5%). null when either is not
 * a canonical number. A negative list (a credit line) gives a negative discount.
 */
export function shareOf(list: string, rate: string, scale: 1 | 100) {
  const parse = (s: string) => { const m = /^(-?)(\d+)(?:\.(\d{1,6}))?$/.exec(s); if (!m) return null; return { neg: m[1] === "-", n: BigInt(m[2] + (m[3] ?? "").padEnd(6, "0")) }; };
  const l = parse(list), r = parse(rate);
  if (!l || !r) return null;
  const divisor = BigInt(10) ** BigInt(10) * BigInt(scale), cents = (l.n * r.n + divisor / BigInt(2)) / divisor, neg = l.neg !== r.neg && cents !== BigInt(0);
  return (neg ? "-" : "") + (cents / BigInt(100)).toString() + "." + (cents % BigInt(100)).toString().padStart(2, "0");
}
/** Exact unit x quantity in cents, rounded half away from zero. null when either is not a canonical number. */
export function lineTotal(unit: string, qty: string) {
  const parse = (s: string) => { const m = /^(-?)(\d+)(?:\.(\d{1,6}))?$/.exec(s); if (!m) return null; return { neg: m[1] === "-", n: BigInt(m[2] + (m[3] ?? "").padEnd(6, "0")) }; };
  const u = parse(unit), q = parse(qty);
  if (!u || !q) return null;
  const product = u.n * q.n, scale = BigInt(10) ** BigInt(10); // 1e6 * 1e6 -> cents needs /1e10
  const cents = (product + scale / BigInt(2)) / scale, neg = u.neg !== q.neg && cents !== BigInt(0);
  return (neg ? "-" : "") + (cents / BigInt(100)).toString() + "." + (cents % BigInt(100)).toString().padStart(2, "0");
}
