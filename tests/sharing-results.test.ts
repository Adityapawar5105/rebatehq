// Sharing programme 6.1: a shared copy of the leak and margin results says exactly what the importer's own screens say, holds nothing else, and
// is refused when it does not add up. Run on the Playground's 120,000 lines and their real leak finder and waterfall.
import test from 'node:test';
import assert from 'node:assert/strict';
import { playgroundSales, csv } from './helpers/playground-sales';
import { REBUILD_SQL } from '../lib/margin/aggregate';
import { findLeaks } from '../lib/margin/leaks';
import { waterfall } from '../lib/margin/views';
import { monitoringWindow } from '../lib/margin/monitor';
import { buildResults, checkResults, resultsText, sameResults, type SharedResults } from '../lib/sharing/results';
import { COST_PACKS, packsFor, RECOMMENDED, VAULT_ROLES } from '../lib/sharing/catalog';
import { say, isRef } from '../lib/i18n/core';

const by = { userId: '11111111-1111-4111-8111-111111111111', deviceId: '33333333-3333-4333-8333-333333333333', name: 'Adi Owner' }, at = '2026-12-25T01:00:00.000Z';
const ready = (async () => {
  const { c, e, file } = await playgroundSales(); c.query(REBUILD_SQL);
  const lastDay = String(c.query("SELECT max(sale_date)::VARCHAR AS d FROM sales_lines").toArray()[0].d);
  const window = monitoringWindow(lastDay), all = await findLeaks(e), recent = await findLeaks(e, true, window), margin = await waterfall(e);
  const x = { by, at, currency: 'USD', sample: true, rejected: 36, skipped: 0, recent: { leaks: recent, range: { from: window.from, to: window.to } }, all: { leaks: all, range: { from: '2024-01-01', to: '2025-12-31' } }, margin };
  return { x, all, recent, margin, copy: buildResults(x), file };
})();
const altered = (r: SharedResults, change: (x: any) => void) => { const x = structuredClone(r); change(x); return x; };
const refused = (v: unknown, why: string) => assert.throws(() => checkResults(v), { code: 'SHARE' }, why);

test('6.1: the copy has the totals and findings of the importer\'s screens, to the cent', async () => {
  const { copy, all, recent, margin } = await ready;
  for (const [l, own] of [[copy.all, all], [copy.recent, recent]] as const) {
    assert.deepEqual([l.totalCents, l.overlapCents, l.dedupedCents, l.affectedLines], [own.totalCents, own.overlapCents, own.dedupedCents, own.affectedLines]);
    assert.deepEqual(l.findings.map(f => [f.id, f.lines, f.cents]), own.findings.map(f => [f.id, f.lines, f.cents]));
  }
  assert.ok(copy.all.findings.length > 5 && BigInt(copy.recent.totalCents) > BigInt(0) && copy.recent.totalCents !== copy.all.totalCents, 'the two totals must be real and different');
  assert.deepEqual([copy.margin.netPocket, copy.margin.cost, copy.margin.margin, copy.margin.rate], [margin.netPocket, margin.cost, margin.margin, margin.rate]);
});
test('6.1: it carries no invoice, line, source file or duration', async () => {
  const { copy, file } = await ready, text = resultsText(copy), keys = new Set<string>();
  JSON.parse(text, (k, v) => { if (k && !/^\d+$/.test(k)) keys.add(k); return v; });
  for (const k of ['invoice_id', 'invoiceId', 'line_id', 'lineId', 'source_id', 'sourceId', 'sources', 'evidence', 'ms', 'rows']) assert.ok(!keys.has(k), k);
  const invoices = new Set(csv(file('sales history')).map(r => r[1])); assert.ok(invoices.size > 1000);
  const words = new Set(text.split(/[^A-Za-z0-9-]+/)); assert.equal([...invoices].filter(i => words.has(i)).length, 0, 'an invoice number is in the copy');
});
test('6.1: every reader gets the findings in their own language', async () => {
  const { copy } = await ready, f = copy.all.findings[0];
  for (const t of [f.label, f.title, f.formula]) assert.ok(isRef(t), t);
  assert.notEqual(say('es', f.title), say('en', f.title));
});
test('6.1: the same content is the same, whoever looked and when, and one cent is a difference', async () => {
  const { copy, x } = await ready, slow = structuredClone(x); slow.all.leaks.ms = 99_999; slow.margin.ms = 99_999;
  assert.ok(sameResults(copy, buildResults({ ...slow, at: '2026-12-26T09:00:00.000Z', by: { userId: '22222222-2222-4222-8222-222222222222', deviceId: '33333333-3333-4333-8333-333333333333', name: 'Someone else' } })));
  const mixed = Object.fromEntries(Object.entries(copy).reverse()); assert.equal(resultsText(checkResults(mixed)), resultsText(copy), 'the order of the fields must not matter');
  const cent = altered(copy, r => { r.all.findings[0].cents = String(BigInt(r.all.findings[0].cents) + BigInt(1)); r.all.totalCents = String(BigInt(r.all.totalCents) + BigInt(1)); r.all.dedupedCents = String(BigInt(r.all.dedupedCents) + BigInt(1)); });
  assert.equal(sameResults(copy, cent), false);
});
test('6.1: a copy that does not add up, or holds anything more, is refused', async () => {
  const { copy } = await ready;
  refused(altered(copy, r => { r.all.totalCents = String(BigInt(r.all.totalCents) + BigInt(1)); }), 'a total that is not the sum of its findings');
  refused(altered(copy, r => { r.recent.findings.pop(); }), 'a finding taken out');
  refused(altered(copy, r => { r.all.findings.push(r.all.findings[0]); }), 'a finding twice');
  refused(altered(copy, r => { r.margin.margin = '1'; }), 'a margin that is not pocket less cost');
  refused(altered(copy, r => { r.margin.steps.at(-1).cents = '1'; }), 'a chart that differs from the figures');
  refused(altered(copy, r => { r.margin.costedLines = '0'; }), 'lines that do not add up');
  refused(altered(copy, r => { r.all.findings[0].invoice_id = 'INV-1'; }), 'an extra field in a finding');
  refused(altered(copy, r => { r.sources = ['sales.csv']; }), 'an extra field');
  refused(altered(copy, r => { r.all.findings[0].cents = '1.5'; }), 'money that is not whole cents');
  refused(altered(copy, r => { r.v = '2'; }), 'a format this version does not know');
  for (const d of ['2026-02-31', '2026-13-01', '0000-01-01', '9999-12-31', '2026-1-1', 'x']) { refused(altered(copy, r => { r.recent.to = d; }), 'a day that does not exist: ' + d); refused(altered(copy, r => { r.all.from = d; }), d); }
  refused(altered(copy, r => { r.margin.rate = 'abc'; }), 'a rate that is no number');
  for (const v of [null, undefined, [], 'x', {}, 5]) refused(v, 'not a copy at all');
});
test('6.1: a filtered margin is never shared as the whole', async () => {
  const { x } = await ready; assert.throws(() => buildResults({ ...x, margin: { ...x.margin, filters: { by: [{ dim: 'branch', value: 'North' }] } } as typeof x.margin }), { code: 'INPUT' });
});
test('6.1: results are locked like cost: no role without cost can be given them', () => {
  assert.ok(COST_PACKS.includes('results'));
  for (const role of VAULT_ROLES) assert.equal(packsFor(role, false, { [role]: ['results'] }, ['results']).includes('results'), !['sales_rep', 'admin'].includes(role), role);
  for (const role of ['accountant', 'sales_manager'] as const) assert.ok(RECOMMENDED[role].includes('results'), role);
});
