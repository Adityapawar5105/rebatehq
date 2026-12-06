# Pre-pilot audit: the demo continues the public example (verification)

6 December 2026. Built by Claude Code after the pre-pilot QA audit of release `1b6b5d9`, phase 3 of the fix plan. It follows the settlement fixes (PR #79) and the screens pass (PR #80). No schema, migration or worker command change.

## What the audit found and what changed

| Audit item | Before | After |
|---|---|---|
| **Empty supplier area in the Playground** (high) | The Playground loaded sales, items, customers, costs and prices only. Supplier claims stayed empty, so a demo could not show the product's main job. | On Professional and Scale, the Playground also loads the walkthrough's fictional supplier, Harborline Electrical Supply: six purchase receipts and two submitted claims. **HAR-2026-Q3** is $1,300.00 (4% of $32,500.00 of Q3 receipts), with credit memo CM-3098 of $950.00 recorded, so $350.00 is still owed: the same figures the public walkthrough shows. **HAR-2026-Q2** is $1,100.00 with nothing received and is past due. |
| **Required tier not shown on the demo** (high) | The walkthrough never said which plans include supplier claims. | A "Try this example in RebateHQ" section says "Supplier claims are in the Professional and Scale plans." and links to the Playground (`/home#rebates-claims`), in English, Spanish and French. |

## How the supplier case is built

- `lib/studio/playground-supplier.ts` reads the walkthrough's own sample (`lib/rebate/public-sample.mjs`), so the two cannot drift apart.
- The purchases file ("Playground - Harborline purchases 2026.csv") joins the Playground's normal import batch.
- The claims go through the steps a person takes: save, export (which freezes the amount), submit, then record the credit memo as a payment. One transaction, audited once as `playground.supplier_case` with claim ids only.
- Claim ids start with `playground-` (`saveSql` now takes an id for a new claim), so **Remove sample data** deletes the claims and their payments along with the purchases file.
- On Starter, where supplier claims do not exist, the Playground is unchanged (five files).

## Checks

- **Unit test** (`tests/playground-supplier.test.ts`, real DuckDB):
  - The Q3 receipts add up to the walkthrough's $32,500.00.
  - Both claims are submitted. The Q3 claim's claimed, paid and owed amounts equal the walkthrough's expected, credited and difference.
  - The Q2 claim has received nothing and is past due.
  - There are no settlement exceptions, and the case is audited once.
  - Removing it leaves no claims or payments.
- **Browser worker** (`tests/browser/vault-worker.ts`, `playground`):
  - A Professional vault loads six files, with HAR-2026-Q2 at 110000/0 and HAR-2026-Q3 at 130000/95000, and $350.00 owed.
  - Remove sample data removes six files and leaves no claims, payments or purchases. The audit chain stays valid.
  - The Starter checks are unchanged.
- **Public walkthrough** (`scripts/test-public-walkthrough.mjs`): the tier line, "$350.00 still owed" in the new section, and the link to `/home#rebates-claims`.
- The existing leak figures are unchanged: the supplier case touches no sales lines, and `tests/fixtures/playground-manifest.json` still matches.

**Local runs (6 Dec 2026):**
- 544 unit tests (80 JS + 464 TS) and `next build --webpack`.
- The public walkthrough check.
- The vault gate against a local production build with `VAULT_LAB_ENABLED`: Chrome passed with 73 check groups, and Firefox with 72. Both include the worker's `playground` check.

## Not done here

- **"Ask about a pilot" page** (plan 3.3): it waits for the owner's written pilot terms (tier, seats, line cap, end date, access afterwards, backup and export rights, and who handles plan changes). The walkthrough's "Ask about a pilot" link still opens an email to support.
- Signing in always lands on Home, so the link from the walkthrough opens Supplier claims directly only for someone already signed in. Others sign in, then choose Try the Playground.
