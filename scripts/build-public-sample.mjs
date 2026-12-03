import ExcelJS from "exceljs";
import { sample, spend, expected, credited, gap } from "../lib/rebate/public-sample.mjs";

const book = new ExcelJS.Workbook();
book.creator = "RebateHQ";
function sheet(name, headers, rows, moneyColumns = []) {
  const out = book.addWorksheet(name, { views: [{ state: "frozen", ySplit: 1 }] });
  out.addRow(headers);
  out.addRows(rows);
  out.columns.forEach((col, i) => { col.width = i === 0 ? 35 : i === 1 && name === "Review" ? 102 : 23; });
  out.getRow(1).font = { bold: true, color: { argb: "FFFFFFFF" } };
  out.getRow(1).fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF075E6D" } };
  for (const col of moneyColumns) out.getColumn(col).numFmt = '"$"#,##0.00;[Red]("$"#,##0.00)';
  return out;
}

const review = sheet("Review", ["Metric", "Source or action", "Amount (USD)"], [
  ["Illustrative data only", "Fictional Q3 2026 electrical wholesale example. Not a real recovery or a claim to submit."],
  ["Eligible purchases", "Three receipts in the Purchases sheet.", spend / 100],
  ["Expected rebate", "Eligible purchases × 4% (see Terms).", expected / 100],
  ["Credit received", "Supplier credit CM-3098 (see Credits).", credited / 100],
  ["Difference to review", "Expected rebate less credit received. Confirm exclusions and timing before following up.", gap / 100],
], [3]);
review.getRow(6).font = { bold: true };
sheet("Terms", ["Supplier", "Claim period", "Rate"], [[sample.supplier, sample.period, sample.ratePct / 100]]).getColumn(3).numFmt = "0%";
sheet("Purchases", ["Receipt / line", "Receipt date", "Eligible spend (USD)"], sample.purchases.map(r => [r.receipt, r.date, r.cents / 100]), [3]);
sheet("Credits", ["Credit reference", "Credit date", "Credit (USD)"], sample.credits.map(r => [r.reference, r.date, r.cents / 100]), [3]);
await book.xlsx.writeFile("public/samples/rebatehq-sample-review.xlsx");
