# Stress test of 17 Dec 2026, Phase 1d: verification

Built by Claude Code on the owner's instruction ("Start Phase 1d"), after Phase 1c. Items S15 and S19 of the full stress
test of 17 Dec 2026. No vault schema, migration, worker, licence or blueprint change.

## Before this phase: Phase 1c on main

- PR #145 passed all eight checks. The owner merged it as `d6562db`.
- Vercel's production deployments of `d6562db` (in both projects) existed before the working branch was moved to the
  merge commit.
- On `main`, CI #523 and deploy smoke test #86 passed. Production's `/api/health` reports `d6562db60748`.

## S15: pages opened mid-page

- **Reproduced** in a local Playground build (Chromium, 1280 x 900). Home was scrolled 800 px down, then a sidebar link
  was clicked. Margin › Waterfall, Customer rebates and Pricing each opened 800 px down; Supplier claims and Data Hub
  opened at their bottom (498 and 27 px, their full height).
- **Cause:** the app is one browser page, and the sidebar changes only the address's `#` part. The window kept the
  previous page's scroll position, and nothing scrolled it back.
- **Fix:**
  - When the page changes (section or sub-page), the shell calls `openAtTop` (`components/local/scroll.ts`), which scrolls
    the window to the top.
  - A link to a section of the new page registers itself first (`expectAnchor`), with a way to bring its target into
    view. This covers `scrollToHeading` (the Home leak button, the command palette, Home work rows, Fix Later) and the
    Playground tour. On a page change in time (3.5 s; 5.5 s for the tour):
    - if the target is mounted, it is brought into view;
    - if it has not landed yet, the top scroll is skipped and the link's own retry lands it;
    - once the link has landed, the next page change opens at the top.
- **The first version was wrong**, and the gate caught it. It held the top scroll for 3.5 s after any section link, so
  opening Home straight after the leak button left Home 1,096 px down.
- **Tests:**
  - `tests/stress-dec17-phase1d.test.ts`: the top scroll; a link not yet landed; a target already mounted; the next page
    after a link landed.
  - Playground gate `openAtTop`: Home scrolled to its bottom, then Margin › Waterfall, Customer rebates and Pricing each
    open at 0. The leak button still brings the findings into view, and Home opens at 0 straight after it.

## S19: the Create new menu was cut off at 500 px

- **Reproduced** at 500, 375 and 320 px. The page header wraps, and the button sits at the left edge (x 16 to 144). The
  menu, aligned to the button's right edge, ran from x −76 to 144, so 76 px was off the screen. At 1280 px it was inside
  (1028 to 1248).
- **Fix:** `CreateNew` (`components/local/HomeView.tsx`) measures on opening. When the button's right edge minus the
  menu's width leaves less than 8 px, the menu opens to the right of the button (`data-align="start"`). It is also never
  wider than the screen less its margins.
- **After:** at 500, 375 and 320 px the menu runs from x 16 to 236, and at 1280 px it is unchanged (1028 to 1248).
- **Test:** Playground gate `createMenuInView`. At 500, 320 and 1280 px the opened menu is inside the screen, and Escape
  closes it.

## Checks run here

- `pnpm typecheck`: passes.
- `pnpm test`: 92 JavaScript and 621 TypeScript tests pass.
- The Playground gate in Chromium, on a local build (`PLAYGROUND_EXTRA_ORIGINS=http://try.localhost:3200`): 23 check
  groups pass, including `openAtTop` and `createMenuInView`.
- Not run here: Firefox (not installed in this container), the vault and relay gates, and the database steps. CI runs
  them.

## Not verified

- The browser's Back and Forward buttons now open the earlier page at the top, not at the place it was left.
- Pages that open their own panel on arrival (a quote opened from Home) were not checked one by one. The sidebar pages
  and the section links above were.
- A real phone. The widths were emulated in Chromium.
- S16 to S18 and Phase 2: later parts.
