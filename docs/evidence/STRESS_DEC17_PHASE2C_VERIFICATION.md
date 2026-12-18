# Stress test of 17 Dec 2026, Phase 2c: keyboard and layout (S27, S28)

Built by Claude Code on 18 Dec 2026, from the 17 Dec 2026 stress test plan. No vault schema, migration, worker command or
blueprint change.

## S27: accessibility

- **Skip link:**
  - The app routes on the `#` part of the address, so following "Skip to content" (`#local-content`) replaced the page's
    address and left the page.
  - The link (`skip-link` in `components/local/VaultApp.tsx`) now moves focus to the content and scrolls it into view
    without changing the address.
- **Focus after actions:**
  - A button disabled while its action runs loses focus, and the browser leaves focus on the page body.
  - `keepFocus` (in `VaultApp.tsx`) runs after every `operation()`. If focus is on the body, it goes back to the element
    that had it when that element is still on the page and enabled; otherwise it goes to the content.
  - Errors shown beside their button (`useNearError`) still take focus themselves.
- **Customer PDF confirm:**
  - A quote with no expiry date asked with the browser's own `window.confirm` box.
  - It now asks in the page (`quote-pdf-confirm` in `components/local/QuotesView.tsx`), with "Download without a date"
    and "Cancel" (`qdoc.confirmOpenYes`, `qdoc.confirmOpenNo` in en, es and fr).

## S28: layout

- **Quantity labels about 13px high:**
  - `Field` labels took the global `label` margin (`:where(.shell) :where(label)` in `vault.module.css`), while a
    `Lookup` label in the same row did not.
  - `.fieldLabel` now sets `margin:0` (`components/ui/ui.module.css`).
- **Negotiation button 16px off:** the vendor row (`components/local/Templates.tsx`) uses the new `rowEnd`, which lines
  the button up with the bottom of its select.
- **Whale chart at 55% width:**
  - The drawing was 560 units wide and stopped at the chart's 720px limit.
  - It is now 760 units wide with `ui.chartWide` (no width limit, height up to 360px), so it fills its card.
- **6px scrollbar jump:** `html{scrollbar-gutter:stable}` in `app/globals.css` keeps the scrollbar's space, so a page
  that gets long enough to scroll no longer moves sideways.
- **Drill grid shifts:**
  - Opening Margin › Waterfall drew the drill-down card at 202px while it calculated, then 836px. The cards below jumped
    about 650px (a layout shift score of 0.15 measured in Chromium).
  - Each part now keeps about its loaded size while it calculates:
    - the stat tiles show "…" placeholders, with the leak tile's hint (`kpisPending`);
    - the waterfall table area has a minimum height (`reserveWaterfall`);
    - the drill-down shows a skeleton the height of a tall grid (`reserveGrid`).
  - Measured at 1,365px, the content moves by 0.052, all from the page header changing on navigation. At 1,024px and
    768px, cards still move 18 to 51px, where text wraps differently from the placeholders.

## Tests

- **Playground gate `keyboard`:**
  - The skip link keeps `#quotes-check` and focuses `local-content`.
  - After Check price is run from the keyboard, focus is not on the body.
- **Playground gate `layout`:**
  - The Price Check labels are within 2px of each other.
  - The negotiation button's bottom is within 3px of its select's.
  - The whale chart is at least 90% of its card's inner width.
  - Content shifts inside `#local-content` add up to under 0.1 while the margin page opens. This is Chromium only:
    Firefox does not report layout shifts.
- **Vault gate:** the quote PDF step presses Cancel and then "Download without a date" in the page, and fails on any
  browser dialog.

## Checks run here

- `pnpm typecheck`: passes.
- `pnpm test`: 93 JavaScript and 638 TypeScript tests pass.
- The Playground gate in Chromium: 29 check groups pass (`keyboard`, and `layout` with `marginShift` 0.052 and
  `whaleWidth` 100).
- Not run here:
  - the Playground gate in Firefox (no Firefox on this machine);
  - the vault gate (it needs the local Supabase stack).
  - CI runs both.

## Not verified

- The screens at all five widths of the stress test were not compared by eye. Only the widths above were measured.
- The scrollbar jump cannot be measured in headless Chromium, which draws no scrollbar. The fix is a standard CSS
  property, read but not seen.
- A screen reader was not used.

## Follow-up: an older action's focus restore (18 Dec 2026, CI on PR #159)

- **What failed:**
  - On PR #159 (a docs-only change) the Firefox lab gate timed out twice in `reportsUi`. After "Submit quote", the
    quote never showed as submitted.
  - The same app code passed that gate on PR #158 and on `main` (CI #553).
- **Likely cause:**
  1. Firefox drops focus to the body when the focused button is disabled, which Chromium does not.
  2. The test adds a line with Enter in the type-ahead, then presses Submit as soon as the total updates.
  3. If Submit was pressed within 60 ms of the line being added, that earlier action's `keepFocus` timer found focus on
     the body. It then moved focus back into the Add line type-ahead while Submit's action ran.
  - This was not reproduced here: there is no Firefox on this machine.
- **Fix:**
  - `keepFocus` moved to `components/local/focus.ts`.
  - Each action takes a turn (`nextFocusTurn`), and a focus restore for an earlier action is dropped once a newer one
    has started.
- **Checks:**
  - `tests/focus-turn.test.ts` (3 tests): focus goes back after an action; a newer action cancels an older restore;
    focus the action moved on purpose is left alone.
  - `pnpm test`: 93 JavaScript and 647 TypeScript tests pass.
  - The Playground gate passes in Chromium (30 groups, `keyboard` included).
  - The Firefox gate itself runs only in CI.
