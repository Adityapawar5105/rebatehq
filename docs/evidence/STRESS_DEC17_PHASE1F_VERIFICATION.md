# Stress test of 17 Dec 2026, Phase 1f: verification

Built by Claude Code on the owner's instruction ("Start Phase 1f"), after Phase 1e. Item S18 of the full stress test of
17 Dec 2026, the last item of Phase 1. No vault schema, migration, worker command, licence or blueprint change.

## Before this phase: Phase 1e on main

- PR #147 passed all eight checks on `a43801d` (its first run failed on the first version of S16; see
  STRESS_DEC17_PHASE1E_VERIFICATION.md). The owner merged it as `8af6aa7`.
- Vercel's production deployments of `8af6aa7` existed before the working branch was moved to the merge commit.
- On `main`, CI #528 and deploy smoke test #88 passed. Production's `/api/health` reports `8af6aa79896d`.

## S18: the Playground could not show another role's view

- **Found:** the open Playground runs as the sample's Owner, who is also its named Pricing Owner. A buyer could not see
  what a Sales Rep sees, which is the view that matters most for decision 16 (no cost, ever).
- **Already there:** the worker's `rolePreview` command (7B). A preview only ever removes capabilities from the
  person's own (`accessFor` intersects them with the previewed role's), it ends when the vault locks, and the app shows
  a "Previewing the … view" banner with "Return to my own view". Only Settings › Team and roles offered it, and the
  Playground hides that page. `rolePreview` is not in `DEMO_BLOCKED`.
- **Fix:**
  - **The sample bar** (`DemoBar` in `components/local/Playground.tsx`) has a **View as** select (`demo-view-as`):
    "Full view" and the six other roles, by their labels. Choosing one calls `rolePreview` and refreshes the status;
    choosing "Full view" ends the preview, as the banner's button does.
  - **Home's intro** follows the preview: "You're looking around with the Sales Rep view: only what that role sees."
    instead of "as its Pricing Owner" (`demo.home.preview`).
  - **The tour** is hidden during a preview: its steps are about the full view.
  - **"Check your own file"** needs Data Hub, which several roles do not have. Under a preview it ends the preview
    first, so the link opens the check instead of falling back to Home.
  - en/es/fr (`demo.bar.viewAs`, `demo.bar.viewOwner`, `demo.home.preview`).
- **What a Sales Rep preview shows** (sample data, the gate's run): Home, Quotes, Pricing, Rebates & Contracts and
  Reports in the sidebar; no Margin, Vendors or Data Hub; no cash leak on Home. An address of a page the role cannot
  open (`#margin-waterfall`) shows Home.
- **Tests:**
  - `tests/stress-dec17-phase1f.test.ts`: `rolePreview` is not refused in a demo worker and needs only `view`; the
    Sales Rep capabilities have no cost, data or pricing, and their sections leave out Margin, Vendors and Data Hub.
    That a preview only removes capabilities was already pinned in `tests/roles.test.ts`.
  - Playground gate `rolePreview`: seven choices; Sales Rep gives the banner, the new intro, no cost sections, no cash
    leak, no tour, and Home for a Margin address; "Check your own file" ends the preview and opens the check; the
    banner's button brings back Margin, the tour and the Pricing Owner intro.

## Checks run here

- `pnpm typecheck`: passes.
- `pnpm test`: 92 JavaScript and 626 TypeScript tests pass.
- The Playground gate in Chromium, on a local build: 26 check groups pass, including `rolePreview`.
- A look at the sample bar during a Sales Rep preview at 1280 and 390 px: no sideways scroll; at 390 px the bar wraps.
- Not run here: Firefox, the vault gate, the relay gate and the database steps. CI runs them.

## Not verified

- Previews of the other five roles were not each walked through in the browser; their capabilities come from the same
  `capsFor` table the signed-in app uses.
- Phase 2 (S20, S21, S24 rest, S25, S27, S28, S29 to S32) waits for the owner's instruction.
