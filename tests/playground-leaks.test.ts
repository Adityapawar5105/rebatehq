// 11 Dec 2026: the leak finder, run in Node on the Playground's generated files, finds each planted leak exactly as the
// committed manifest states it. The browser gates check the same through the real import path; this catches a generator
// change in seconds.
import test from 'node:test';
import assert from 'node:assert/strict';
import { csv, playgroundSales } from './helpers/playground-sales';
import { findLeaks } from '../lib/margin/leaks';
import { PLAYGROUND_REFERENCE_DATE, generatePlayground, playgroundRebateFile } from '../lib/studio/playground';

test('Playground: the leak finder finds every planted leak with the manifest\'s lines and cents', async () => {
  const { e, manifest, file } = await playgroundSales();
  // The 36 lines after the 120,000 wait in Fix Later (returns and impossible dates); the import never loads them.
  const extra = csv(file('sales history')).filter(r => Number(r[0]) > manifest.lines);
  assert.equal(extra.length, 36); assert.equal(extra.filter(r => r[5].startsWith('-') && r[6].startsWith('-')).length, 30); assert.equal(extra.filter(r => r[4].endsWith('-31')).length, 6);
  const found = (await findLeaks(e)).findings as unknown as { type: string; lines: string; cents: string }[];
  for (const l of manifest.leaks) assert.equal(found.filter(f => f.type === l.type && f.lines === String(l.lines) && f.cents === l.cents).length, 1, `planted leak ${l.id} (${l.type}) was not found as the manifest states`);
});
test('Playground: customer rebate programs go to customers who never buy the cost-rise SKUs, so L4 stays as stated', () => {
  // The programs are "additional", so they add to rebate_cents in rebate_sales, which the leak finder reads. A program
  // customer buying one of the 20 risen Valves SKUs would change planted leak L4 in the browser (not in the test above).
  const { files } = generatePlayground(PLAYGROUND_REFERENCE_DATE), file = (p: string) => files.find(f => f.name.includes(p))!.text;
  const seen = new Map<string, number>(); for (const r of csv(file('vendor costs'))) seen.set(r[1], (seen.get(r[1]) ?? 0) + 1);
  const risen = new Set([...seen].filter(([, n]) => n > 1).map(([id]) => id));
  assert.equal(risen.size, 20);
  const parties = new Set(csv(playgroundRebateFile(PLAYGROUND_REFERENCE_DATE).text).map(r => r[1]));
  assert.deepEqual([...parties].sort(), ['C-0013', 'C-0045', 'C-0064']);
  assert.equal(csv(file('sales history')).filter(r => parties.has(r[3]) && risen.has(r[2])).length, 0);
});
