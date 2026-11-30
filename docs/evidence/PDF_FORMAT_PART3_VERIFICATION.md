# PDF document format, part 3: the Review Pack, the weekly digest and the audit pack cover (30 Nov 2026)

Part 1 (PR #65) built the shared format and the Leak Report; part 2 (PR #66) moved the quote, the rebate agreement and
the negotiation sheet. Part 3 moves the last three PDFs, so every PDF the app makes now uses `lib/pdf/document.ts`.

## Monthly Pricing Review Pack and weekly digest (`lib/reports/pdf.ts`)

Internal reports: the company's name in the header, the RebateHQ mark in the footer, a contents list with page links and
viewer bookmarks, and "Page X of Y" on every page. The "checks run only while this app is open" notice sits under the title.

- **Summary:**
  - four headline figures: deduplicated leakage; margin change (monthly) or customers flagged (weekly); exception
    price gap; prices expiring within 90 days;
  - plain sentences on the leakage, the margin bridge, the exceptions and the programs near their next tier;
  - a warning panel when customer rebate accruals do not reconcile.
- **Recommended actions** replace the generic agenda and the generic "next actions" sentence. They are worked out
  from the pack's own figures, ranked by money at stake, and each names where in RebateHQ to act:
  - the largest leak findings;
  - the largest price exceptions (item, customer, gap);
  - supplier programs near a tier (buy more to claim more);
  - customer programs near a tier (plan for the extra rebate owed);
  - unpaid supplier claims;
  - customers to call (weekly health alerts);
  - expiring prices to renew;
  - rebate accruals that do not reconcile (listed first).
- **One table per section:** leaks with the deduplicated total; the margin bridge with its total; price exceptions;
  expiring prices; rebates and claims; programs near the next tier; customer health with margin before and after;
  recovery and rule activity.
- **Notes** in two columns. The notice already shown on page 1 is not repeated.

## Audit pack cover (`lib/reports/auditpack.ts`)

- The verification result in a coloured panel: teal when the chain verifies, red when it does not.
- A facts panel: entries checked, first and last entry, schema version.
- The full hash of the latest entry on its own line.
- The files in the pack, and how to check the chain independently, with what it proves and what it does not.

## Shared format

`columns` keeps a long first note in the left column. It used to put every note in the right column.

## Evidence (local)

- `tests/reports.test.ts` checks:
  - the summary figures and sentences;
  - specific actions with exact amounts, ranked by money at stake (the CA$30.00 exception before the CA$20.00 leak);
  - where to act, page numbers on every page, and bookmarks;
  - that the generic agenda is gone;
  - the weekly digest naming the customer to call.
- Every earlier localized-PDF check (en, es, fr; CAD money; no notes; the near-tier section) still passes.
- `tests/winloss.test.ts` checks the audit cover's panel, facts, full hash, file list, page number and footer.
  The earlier French and "NOT verified" checks still pass.
- Rendered with pdf.js and reviewed: the monthly pack in en, es and fr, the weekly digest, and the audit cover.
- Full unit suites: 80/80 JS and 444/444 TS. `tsc --noEmit` passes.
- New strings in en, es and fr; 10 strings the old layouts used are removed.

## Not covered here

- Spanish and French wording is machine-assisted and needs native review.
- With little data, a section that does not fit starts a new page. In the test data the weekly digest's notes open
  page 3, after a full page 2.
