import Papa from "papaparse";

// Only compare against an export generated in this session. Keep supplier names,
// identifiers and period strings exact, including leading zeroes and whitespace.
import { RECEIPT_FIELDS } from "./settlement";
const money = new Set([...RECEIPT_FIELDS,"accrued","booked","adjustment","liability","claimed","paid","written_off","outstanding"]);
export const MAX_COMPARE_BYTES = 5 * 1024 * 1024;

function table(csv: string) {
  if (csv.includes("\ufffd")) return null;
  const {data, errors} = Papa.parse<string[]>(csv, {delimiter:",", skipEmptyLines:true, dynamicTyping:false});
  const headers = data.shift();
  if (errors.length || !headers || !headers.includes("record_type") || !headers.includes("currency") ||
      new Set(headers).size !== headers.length || !data.length || data.some(row => row.length !== headers.length)) return null;
  return {headers, data};
}

function normalize(key: string, value: string) {
  if (!money.has(key) || !/^-?\d+(?:\.\d{1,2})?$/.test(value)) return value;
  const [integer, fraction = ""] = value.split(".");
  return integer + "." + fraction.padEnd(2,"0");
}

// Multiset comparison catches duplicates even when the row count and amount totals agree.
export function compareFinanceReturn(original: string, returned: string) {
  const a = table(original), b = table(returned);
  if (!a || !b) return null;
  const keys = a.headers.filter(k => k !== "exported_at");
  if (keys.some(k => !b.headers.includes(k)) || b.headers.some(k => k !== "exported_at" && !keys.includes(k))) return null;
  const counts = new Map<string,number>();
  for (const t of [a,b]) {
    const indices = keys.map(k => t.headers.indexOf(k));
    for (const row of t.data) {
      const key = JSON.stringify(indices.map((i,j) => normalize(keys[j],row[i])));
      counts.set(key,(counts.get(key) ?? 0) + (t === a ? 1 : -1));
    }
  }
  let missing = 0, extra = 0;
  for (const n of counts.values()) if (n > 0) missing += n; else extra -= n;
  return {matched: a.data.length - missing, missing, extra};
}
