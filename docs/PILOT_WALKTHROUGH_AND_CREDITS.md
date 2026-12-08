# Pilot walkthrough and supplier credit reconciliation

## Walkthrough
- The signed-out app root and `/walkthrough` explain one closed supplier period, with three expandable evidence steps and no sign-in requirement. Existing auth callbacks still forward; signed-in users visiting the app root still land in their workspace or setup. Sign-in links back to the walkthrough.
- The downloadable Excel file contains fictional terms, purchase receipts, a credit statement and the resulting $350 to investigate. It is not a customer outcome. Run `node scripts/build-public-sample.mjs` to rebuild it.
- After a tested release, send prospects to `https://app.rebatehq.app/walkthrough`. The separate apex and www domain forwarding previously took visitors to `/login`. Update that forwarding rule to `https://app.rebatehq.app/walkthrough` after release if the root marketing domains should land there. Do not change the authentication callback or the app domain.

## Statement reconciliation
1. Open **Rebates & Contracts > Supplier claims > Reconcile supplier credits**. A claim must already be submitted or approved with an open balance.
2. Download the CSV template. Use its six columns (common spellings such as Vendor, Credit memo, Date and Claim ref are read, in any order, and the preview shows how each heading was read; a heading it does not recognise is refused by name), one supplier as named on the claims, workspace currency, positive decimal amounts, and ISO dates (YYYY-MM-DD). CSV must be UTF-8; XLSX must use one sheet, no formulas, and text references. The pilot limit is 200 rows and a 256 KB file. If a credit line covers several claims or includes a reversal, handle it outside this pilot format; never split a reference into artificial credits to bypass duplicate checks.
3. Preview. An explicit claim reference takes precedence. Without one, the queue suggests a match only when the amount equals one open balance, the credit date is within 30 days of its due date, and the credit is not before the claim period. A plausible match is not proof. To resolve ambiguity, verify the claim and enter its exact reference in the file, then reimport.
4. Review and confirm individual credits. Every confirmation checks the current open balance and payment history again; repeats in the file and already seen references (even voided) are blocked. Corrections to an intentionally voided credit use the existing manual payment screen. Partial credits leave the rest open. Accepted credits use the existing payment history and finance export; the audit log stores the statement fingerprint and source row. The original statement and unresolved queue are not stored. No supplier submission, FX conversion or ERP writeback.

## Local verification
- `node scripts/test-public-walkthrough.mjs` against the local app tests anonymous desktop and mobile review and opens the downloaded workbook.
- `tsx --test tests/supplier-statement.test.ts` covers CSV/XLSX parsing and claim matching in DuckDB. The existing supplier browser gate also previews and records credits with its synthetic data.
- No new database migration or dependencies. Real supplier exports and hosted configuration still need verification before treating this as a supported general import format.
