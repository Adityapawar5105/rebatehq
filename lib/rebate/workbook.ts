import JSZip from "jszip";
import * as XLSX from "xlsx";
import { csvSafeCell } from "../csv";
import { msg } from "../i18n/core";

// Only schema-declared measures are numbers. Identifiers such as "0009" stay text.
import { RECEIPT_FIELDS } from "./settlement";
const moneyColumns = new Set([...RECEIPT_FIELDS,"accrued", "booked", "adjustment", "liability", "claimed", "paid",
  "written_off", "outstanding", "qualifying_purchase_total", "amount_claimed", "tier_from",
  "tier_to_exclusive", "purchase_amount_abs", "signed_purchase_amount", "unit_price"]);
const days = new Set(["due_date", "period_start", "period_end", "receipt_date", "effective_date"]);

export function decimalCell(value: string, format: string): XLSX.CellObject {
  // Excel retains 15 significant digits. Never quietly round a large money value.
  if (!/^-?\d+(\.\d+)?$/.test(value) || value.replace(/[-.]/g, "").replace(/^0+|0+$/g, "").length > 15 || !Number.isFinite(Number(value)))
    throw new Error(msg("finance.excelPrecision"));
  return { t: "n", v: Number(value), z: format };
}

export function reportCell(key: string, value: string): XLSX.CellObject {
  if (value !== "") {
    if (moneyColumns.has(key)) return decimalCell(value, "0.00");
    if (key === "days_past_due" || key === "source_row") return decimalCell(value, "0");
    if (key === "quantity_abs" || key === "rate_percent") return decimalCell(value, "0.0#####");
    if (days.has(key) && /^\d{4}-\d{2}-\d{2}$/.test(value) && value >= "1900-03-01")
      return { t: "n", v: Date.parse(value + "T00:00:00Z") / 86400000 + 25569, z: "yyyy-mm-dd" };
  }
  return { t: "s", v: csvSafeCell(value) };
}

export function reportSheet(table: string[][]): XLSX.WorkSheet {
  const header = table[0], widths = header.map(h => Math.max(14, h.length + 5));
  const ws = XLSX.utils.aoa_to_sheet([header]);
  for (let start = 1; start < table.length; start += 1000) {
    const batch = table.slice(start, start + 1000).map(row => row.map((value, i) => {
      widths[i] = Math.max(widths[i], Math.min(68, value.length + 3));
      return reportCell(header[i], value);
    }));
    XLSX.utils.sheet_add_aoa(ws, batch, { origin: start });
  }
  ws["!cols"] = widths.map(wch => ({ wch }));
  ws["!autofilter"] = { ref: ws["!ref"]! };
  return ws;
}

/** SheetJS does not emit frozen panes. Only process our own output. Bound the XML
 * copied for this presentation step so large exports can still be downloaded. */
export async function freezeHeaders<T extends { name: string; blob: Blob }>(file: T): Promise<T> {
  if (!file.name.endsWith(".xlsx") || file.blob.size > 12 * 1024 * 1024) return file;
  const zip = await JSZip.loadAsync(await file.blob.arrayBuffer());
  for (const part of zip.file(/^xl\/worksheets\/sheet\d+\.xml$/)) {
    const xml = await part.async("string");
    if (!xml.includes("<autoFilter ")) continue;
    zip.file(part.name, xml.replace(/<sheetView ([^>]*)\/>/,
      '<sheetView $1><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView>'));
  }
  const bytes = await zip.generateAsync({ type: "arraybuffer", compression: "DEFLATE" });
  return { ...file, blob: new Blob([bytes], { type: file.blob.type }) };
}
