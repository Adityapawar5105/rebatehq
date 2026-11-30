# PDF document format, part 2: the quote, the rebate agreement and the negotiation sheet (30 Nov 2026)

Part 1 (PR #65) built the shared format in `lib/pdf/document.ts` and moved the Leak Report onto it. Part 2 moves the
three documents that are prepared for a meeting or sent outside.

## Who each document is for

| Document | Kind | Header | Footer |
|---|---|---|---|
| Customer quote | external | The company's letterhead: logo, name, address | Quote number, Page X of Y |
| Rebate agreement | external | The company's letterhead | "Draft rebate agreement {reference}", Page X of Y |
| Negotiation sheet | internal | The company's name | RebateHQ mark, "Confidential: for internal use", Page X of Y |

The negotiation sheet was planned as an outside document. It lists other vendors' prices and our negotiating points,
so it is internal: the buyer prepares with it and does not hand it to the vendor.

## Changes

- **Shared format:**
  - An external document opens with a letterhead (`start(subtitle, { address })`).
  - New pieces: a details panel (`details`), side-by-side signature blocks (`signatures`), and fill-in lines (`blank`).
- **Quote:**
  - "Prepared for" and the customer on the left, with a details panel (number, issued, valid until, revises) on
    the right.
  - A line table whose heading repeats on each page, with the total kept with the last line.
  - Terms, then an acceptance block (signature, name and title, date, purchase order number) kept whole.
  - Prices only, as before: the quote view is built without cost, and the tests scan for cost, floor, target and
    margin.
- **Rebate agreement:**
  - Numbered clauses (1. Parties to 6. Signatures) and the tier table.
  - The supplier is the company from the branding, or a line to fill in.
  - Signature blocks sit side by side. The settlement clause keeps with them, so a signature block never stands on
    a page by itself.
- **Negotiation sheet:**
  - Four headline figures: purchases, items with a cost rise and their yearly cost, items cheaper elsewhere, and
    the saving if matched.
  - Talking points worked out from the sheet's own figures and ranked by value:
    - each cost rise with its old and new cost, the change, the date and its yearly cost at last year's quantity;
    - each item another vendor quotes for less, with the saving;
    - last year's volume, then the closing point.
  - The items table has a total row.
- **Branding:** quote branding is now "Document branding" in every language, since every PDF uses it.
  `documentBrand` returns the company, the logo (only if it is a valid JPEG) and the address lines.

## Evidence (local)

- `tests/quote-desk.test.ts`:
  - letterhead, details, acceptance block, page numbers and PDF author;
  - no RebateHQ mark or RebateHQ footer on the customer quote;
  - a 60-line quote repeats its table heading on every page and keeps the total with the last line;
  - every earlier check that the quote shows prices only still passes.
- `tests/winloss.test.ts`:
  - the talking points, with exact amounts, in order of value;
  - the internal footer and the mark on the sheet;
  - the agreement's numbered clauses, branded supplier, letterhead and no RebateHQ mark;
  - the settlement clause on the same page as the signatures.
- Rendered with pdf.js and reviewed: the quote in en, es and fr-CA; the negotiation sheet; the agreement in en and es.
- Full unit suites: 80/80 JS and 443/443 TS. `tsc --noEmit` passes.
- The browser gate's branding step waits for the new "Document branding saved." message.

## Not covered here

- Spanish and French wording is machine-assisted and needs native review.
- Part 3: the Review Pack, the weekly digest and the audit pack cover.
