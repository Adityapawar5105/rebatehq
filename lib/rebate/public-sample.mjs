// Synthetic, public input only. Values are integer USD cents.
export const sample = {
  supplier: "Harborline Electrical Supply (fictional)",
  period: "2026-Q3",
  ratePct: 4,
  purchases: [
    { receipt: "PO-1042 / 1", date: "2026-07-08", cents: 1250000 },
    { receipt: "PO-1083 / 2", date: "2026-08-14", cents: 875000 },
    { receipt: "PO-1159 / 1", date: "2026-09-25", cents: 1125000 },
  ],
  credits: [{ reference: "CM-3098", date: "2026-10-09", cents: 95000 }],
};
export const spend = sample.purchases.reduce((sum, row) => sum + row.cents, 0);
export const expected = Math.round(spend * sample.ratePct / 100);
export const credited = sample.credits.reduce((sum, row) => sum + row.cents, 0);
export const gap = expected - credited;
