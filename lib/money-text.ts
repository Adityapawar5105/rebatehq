// Money typed by people (pre-pilot audit, 5 Dec 2026): forms take decimal amounts in the workspace currency ("90.00" or
// "90,00") and the vault keeps whole cents, so stored data does not change. Quotes and price guardrails share these.

/** A typed amount ("12.34", "12,34", "12" or "12.5") to whole cents, or null when it is not a valid non-negative
 * amount with at most two decimals. */
export function priceToCents(text: string): string | null {
  const v = text.trim().replace(/,(\d{1,2})$/, ".$1");
  const m = /^(0|[1-9]\d{0,11})(?:\.(\d{1,2}))?$/.exec(v);
  return m ? (BigInt(m[1]) * BigInt(100) + BigInt((m[2] || "").padEnd(2, "0"))).toString() : null;
}

/** Whole cents as the plain amount a form shows ("9000" is "90.00"). */
export function centsToPrice(cents: string | bigint): string {
  const n = BigInt(cents), sign = n < BigInt(0) ? "-" : "", a = n < BigInt(0) ? -n : n;
  return `${sign}${a / BigInt(100)}.${(a % BigInt(100)).toString().padStart(2, "0")}`;
}
