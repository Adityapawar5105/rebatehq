# Stress test of 17 Dec 2026, Phase 2d: copy, Playground, engine and site fixes (S29 to S32)

Built by Claude Code on 18 Dec 2026, from the 17 Dec 2026 stress test plan. This is the last part of that plan. No
vault schema, migration, worker command or blueprint change.

## S29: copy

- **"Revision 0.0" and raw timestamps:**
  - The supplier finance receipt showed the screen's own refresh counter as "Revision 0.0", and the file's time as a
    raw ISO timestamp.
  - It now reads "USD · Claims 1,200 · Made {local date and time}" (`finance.receipt`, `components/local/RebateFinance.tsx`).
- **US$ not normalised:**
  - In an amount, only the "$" of "US$1,234.00" was removed, and "US1234.00" was then refused as not a number.
  - A dollar sign with its country letters (US$, CA$, C$, AU$, A$, NZ$, HK$, S$, MX$) is now removed whole (`CURRENCY` in
    `lib/studio/clean.ts`), and such an amount counts as a number cell (`NUMBER_CELL`).
  - A currency cell of "US$", "C$", "€" or "£" reads as its ISO code (`currencyCode` in `lib/studio/studio.ts`). A bare
    "$" names no currency and is left as written.
  - An amount with another country's dollar is named as that currency.
- **Vendor previous cost "unknown":** in the vendor review grid, an item with no earlier price from that vendor shows
  "None on file" (`vendor.noPreviousCost`).
- **Quantity 0 called "non-negative":**
  - `issueMessage` found a field by name across every file type, so a sales `quantity` got the purchases rule ("Use a
    non-negative number"), although a sales quantity must be above zero.
  - It now takes the file's role. Studio, Fix Later and credits all pass it.
- **No thousands separators:** the Playground's refusal now writes "1,001 valid, 1 rejected" (`own.rejected` with
  `fmt.int`).

## S30: Playground

- **"Nothing is saved" while exports work:** the sample bar now says "Nothing is sent, and nothing is kept in this
  browser: files you export go only to your downloads. Closing this tab clears everything." (`demo.bar.clears`, in en,
  es and fr).
- **Enter doesn't apply a price:** Enter in a quote line's price or quantity applies the typed lines, as Update prices
  does (`applyOnEnter` in `components/local/QuotesView.tsx`). Enter is ignored during IME composition and while busy.
- The stale Price Check result was fixed in Phase 0b.

## S31: engine

- **Health score shows 100 when a part scores 99:**
  - Each part already stopped at 99 short of the whole, but the mean of the parts still rounded up (four at 100 and
    one at 99 make 99.8, shown as 100).
  - `overallScore` in `lib/studio/health.ts` applies the same rule to the mean.
- **Two plan runs at once would clear staging:**
  - `Studio.plan` now refuses a second check while one is running (`import.planRunning`), and allows a new one once it
    ends.
  - The app's worker already ran one request at a time.

## S32: site

- On the public walkthrough (served at `/` and `/walkthrough`), the logo now links to `/`.
- `/walkthrough` names `/` as its canonical address when `APP_BASE_URL` is set.
- Both addresses still work, because links such as the Playground's "Request a pilot" (`/walkthrough#pilot-request`)
  point at `/walkthrough`.
- The separate marketing site (`rebatehq-site`) is not in this repository and was not changed.

## Tests

- **`tests/stress-dec17-phase2d.test.ts`** (6 tests):
  - quantity messages by role;
  - US$ and other dollar signs in amounts and currency cells;
  - the receipt and vendor copy;
  - the sample bar;
  - `overallScore`;
  - a second concurrent `plan` refused, then allowed.
- **`tests/stress-phase1.test.ts`** changed on purpose: its unreadable-currency example was "US$", which now reads as
  USD. It now uses "XX$", and checks that "US$" is named as USD.
- **Playground gate:**
  - `copyFixes`: a sales file with a quantity of 0, "US$" in an amount and a currency cell, and 1,001 valid rows is
    refused with "1,001 valid, 1 rejected", "Use a quantity above zero", and no US$ refusal.
  - `errorsInView.enterApplies`: Enter in a quote price applies it.
- **Walkthrough gate:** the logo's address is `/`.

## Checks run here

- `pnpm typecheck`: passes.
- `pnpm test`: 93 JavaScript and 644 TypeScript tests pass.
- The Playground gate in Chromium: 30 check groups pass.
- The walkthrough gate on a local production build (`pnpm build`, `pnpm start`), with `/` for the phone width:
  passes.
- Not run here: Firefox, and the vault gate. CI runs them.

## Not verified

- The canonical tag was not seen on a deployed page (no `APP_BASE_URL` here).
- The vendor "None on file" cell and the finance receipt were checked by reading and by their message tests, not in a
  browser.
- The stress test's original screens were not available. Each S29 item was found by reproducing it in the Playground
  or by reading the code.
