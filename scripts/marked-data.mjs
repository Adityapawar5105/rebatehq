// Sharing programme PR 4.8: business data that exists nowhere else, put into a vault the way a person does it (files, a note), so that a search of the
// server for it means something. `planted` shows that it came along to another computer: what is not in the copy cannot be missed there.
import assert from 'node:assert/strict';
import { randomBytes, randomInt } from 'node:crypto';

export function markedData() {
  // Amounts too are drawn anew: a number like 987654321 may stand in the data of another test.
  const id = randomBytes(5).toString('hex').toUpperCase(), amount = (from, to) => `${randomInt(from, to)}.${randomInt(11, 99)}`;
  return { customer: 'MARK-CUST-' + id, sku: 'MARK-SKU-' + id, description: 'Marked relief valve ' + id, vendor: 'Marked Mills ' + id, note: 'Marked note, call before noon ' + id, file: 'marked-sales-' + id + '.csv', price: amount(7_000_001, 9_999_999), cost: amount(3_000_001, 6_999_999) };
}
/** The same amounts also as the app stores and shows them. */
export const markedValues = d => [d.customer, d.sku, d.description, d.vendor, d.note, d.file, ...[d.price, d.cost].flatMap(x => [x, x.replace('.', ''), Number(x).toLocaleString('en-US', { minimumFractionDigits: 2 })])];
const page$ = (p, hash) => p.evaluate(h => { location.hash = h; }, hash);

async function customerRow(p, d) {
  await page$(p, 'data-hub-records'); const grid = p.getByTestId('customer-grid'); await grid.waitFor({ timeout: 60000 });
  await grid.getByTestId('grid-filter-customer_id').click(); const panel = p.getByRole('dialog', { name: /^Filter / }), box = panel.getByRole('checkbox', { name: new RegExp('^' + d.customer + '\\b') }).first();
  await panel.getByTestId('grid-filter-search').fill(d.customer); await box.waitFor(); await panel.getByRole('button', { name: 'Select none', exact: true }).click(); await box.check(); await panel.getByTestId('grid-filter-apply').click(); await grid.getByTestId('grid-count').filter({ hasText: /^1 of / }).waitFor(); return grid;
}
export async function plant(p, d) {
  await page$(p, 'data-hub-import'); await p.getByTestId('studio-headroom').waitFor(); const csv = (name, ...rows) => ({ name, mimeType: 'text/csv', buffer: Buffer.from(rows.join('\n') + '\n') });
  await p.getByTestId('studio-files').setInputFiles([csv('marked-items.csv', 'product_id,description,category,uom,current_cost,list_price', `${d.sku},${d.description},Valves,EA,${d.cost},${d.price}`),
    csv(d.file, 'line_id,product_id,customer_id,sale_date,quantity,list_amount,discount_amount,freight_amount,rebate_amount,cost_amount', `900000001,${d.sku},${d.customer},2026-03-01,1,${d.price},0,0,0,${d.cost}`),
    csv('marked-costs.csv', 'vendor,product_id,cost,effective_date', `${d.vendor},${d.sku},${d.cost},2026-01-01`)]);
  await p.getByRole('button', { name: 'Review import' }).click(); const report = p.getByRole('heading', { name: 'Batch report' }); await report.waitFor({ timeout: 120000 }); await p.getByRole('button', { name: 'Confirm and import locally', exact: true }).click(); await report.waitFor({ state: 'detached', timeout: 120000 });
  const grid = await customerRow(p, d); await grid.getByTestId('note-edit').click(); await grid.getByTestId('note-input').fill(d.note); await grid.getByTestId('note-save').click(); await grid.getByTestId('note-text').filter({ hasText: d.note }).waitFor(); await page$(p, 'home');
}
export async function planted(p, d) {
  const grid = await customerRow(p, d); assert.ok((await grid.getByTestId('note-text').innerText()).includes(d.note), 'the marked note did not come along'); await page$(p, 'home');
}
