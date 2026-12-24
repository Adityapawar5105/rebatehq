// Sharing programme 6.1 and 6.2: the data sets that travel as one whole copy, each with its own check. Everything that seals, sends, receives or
// keeps such a copy goes through here, so a new one needs a name in WHOLE_IDS (catalog.ts) and a line in this table. No page imports this file:
// the checks bring the validation library (tests/page-imports.test.ts).
import type { WholeId } from "./catalog";
import { checkResults, type SharedResults } from "./results";
import { checkTerms, type SharedTerms } from "./terms";

export type WholeData = { results: SharedResults; supplier: SharedTerms };
type Kind<T> = { check: (value: unknown) => T; rows: (value: T) => number };
const KINDS: { [K in WholeId]: Kind<WholeData[K]> } = {
  results: { check: checkResults, rows: r => r.recent.findings.length + r.all.findings.length },
  supplier: { check: checkTerms, rows: t => t.claims.length + t.programs.length },
};
export const checkWhole = <K extends WholeId>(pack: K, value: unknown): WholeData[K] => KINDS[pack].check(value);
export const wholeRows = <K extends WholeId>(pack: K, value: WholeData[K]): number => KINDS[pack].rows(value);
/** One text for one content, whatever order the fields came in. */
export const wholeText = <K extends WholeId>(pack: K, value: WholeData[K]) => JSON.stringify(checkWhole(pack, value));
/** Whether two copies say the same, whoever made them and when. */
export const sameWhole = <K extends WholeId>(pack: K, a: WholeData[K], b: WholeData[K]) => wholeText(pack, a) === wholeText(pack, { ...b, by: a.by, at: a.at });
