# Wide grids keep their first column in view (30 Nov 2026)

The synthetic QA report of 29 November 2026 scored usability 7.8 / 10, partly because "some wide grids require
horizontal scrolling on desktop". Scrolling remains, but the columns that say what a row is no longer scroll away.

## Change

- `components/ui/DataGrid.tsx` gains `stickyFirst`, on by default. All 29 data grids get it, with no change at the call
  sites.
- The selection column and the first column use `position: sticky` on the left, in `components/ui/ui.module.css`:
  - The selection column has a fixed width: `--sel-w`, the two `--space-4` paddings plus the 20 px checkbox. The first
    column sits at that offset, so nothing is measured in JavaScript. A first version measured the column and could
    read it before layout finished; the browser gate caught that.
  - Fixed cells have a solid background that follows the row's hover and selection.
  - Once the grid has been scrolled sideways (`data-scrolled` on its box), the first column casts a soft edge, using
    the theme's shadow token.
  - The header row sits above the fixed body cells, and the header's own first cells above both.
- At 600 px wide and below (phones), nothing is fixed, so a wide name column cannot cover the screen.
- The selection column keeps its width of 52 px, so nothing shifts.

## Evidence (local)

- Checked in the running app (lab vault, Playground data):
  - On "Margin by customer" (1,577 px wide in an 886 px box), the checkbox and Customer columns stay put while Net
    pocket, Cost and Margin scroll past.
  - A selected row's highlight runs through the fixed cells.
  - At 375 px the columns are not fixed.
- Browser gate (`gridsUi`, new `stickyFirstColumn` check):
  - The price grid's box is narrowed until it overflows, leaving room for the two fixed columns.
  - It is scrolled to its right end, and the first column must stay where it was.
  - Local Chrome run passed (73 checks).
- Unit suites: 80/80 JS and 444/444 TS. `tsc --noEmit` passes, and the theme test (colours from tokens only) passes.

## Not covered here

- When the box is narrower than the two fixed columns (a very long first column on a tablet), the browser stops
  holding them in place, as it must.
