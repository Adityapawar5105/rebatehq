// The data sets that show cost, for the checks that a Sales Rep's computer holds no key to any of them: taken from the one list the app uses
// (lib/sharing/catalog.ts, which imports nothing), so a new one is covered from its first day. Two names written by hand missed `results`.
import { COST_PACKS } from '../lib/sharing/catalog.ts';
if (COST_PACKS.length < 6 || !COST_PACKS.includes('cost')) throw new Error('The list of data sets that show cost was not read.');
/** For SQL: pack IN (…). */
export const COST_SQL = `(${COST_PACKS.map(p => { if (!/^[a-z_]+$/.test(p)) throw new Error('A data set has an unexpected name.'); return `'${p}'`; }).join(',')})`;
export { COST_PACKS };
