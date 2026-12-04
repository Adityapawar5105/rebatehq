# UI audit: structure, onboarding and visual pass (4 Dec 2026)

Built by Claude Code at the owner's instruction: "complete these first, do the UI changes properly, it should look like a professional senior UI/UX designer". The items are S01, S06, S08 and L01–L03 from the UI/UX audit of 30 Nov 2026, plus a visual pass. Blueprint section 22, item 41.

## Earlier batches

UI audit batches 3–6 merged as PR #77 (merge `3b57055`):
- sign-in;
- focus and status;
- Price Check to quote;
- grids;
- the pricing flow.

CI #345 on `015710c` failed in the Chromium gate's `suppliersUi` with `download.path: canceled`. The cause: marking a prepared claim file as downloaded replaced the state object, and the cleanup effect keyed on that object revoked the blob URL at the moment of the click. The revoke now runs only when the URL changes, in supplier claims and the Review Pack. All checks then passed on `8516ae5`.

## What changed

| Item | Change | Where |
|------|--------|-------|
| S01 | Reports has six sidebar pages: Review packs, Leak Report, Recovery tracker, Team compliance, Audit and Benchmarks. | `components/local/subtabs.ts`, `ReportsView.tsx`, `VaultApp.tsx` |
| S06 | Theme and language left the top bar. Settings › General and the new workspace menu hold them; the menu is the only place for roles without Settings. Lock vault is an icon button. Each Settings page says whether its changes apply to this browser, this vault or the workspace. | `components/local/AccountMenu.tsx`, `VaultApp.tsx` (`PAGE_DESC`), `components/AppFrame.tsx` |
| S08 | The simulator is `#pricing-simulator`, and `MOVED` redirects `#vendors-sim`. Vendor review links to it. Vendors is "Vendors & inventory", with Supplier cost and Inventory groups. | `subtabs.ts`, `SideNav.tsx`, `VendorsView.tsx` |
| L01 | `primarySection` puts Quotes (Sales Rep, Sales Manager) or Rebates & Contracts (Accountant) right after Home. | `subtabs.ts`, `docs/UI_TASK_TESTS.md` |
| L02 | Component recipes and a manual screen-reader checklist. | `docs/UI_COMPONENT_RECIPES.md` |
| L03 | The create-vault screen names the sign-in email, the vault passphrase and an encrypted backup as three steps. Home's recovery check asks for a first backup, and a downloaded backup now counts (`backupExport` records `last`). | `components/local/Onboarding.tsx`, `lib/vault/service.ts` |
| Look | See the list below. | `app/theme.css`, `app/layout.tsx`, `shell.module.css`, `ui.module.css` |

The look changes:
- Inter, served from this origin by next/font, so no font request leaves the app at run time;
- cooler neutrals in the light theme;
- the sidebar and top bar on the page tint, with raised active rows;
- a top bar on one row;
- buttons 40 px high on desktop and 44 px on touch screens;
- tiles without shadows.

No schema, migration or capability change. The worker change is the backup timestamp only.

## Checks run locally

- **Type check:** `tsc --noEmit` passed.
- **TypeScript tests:** 456 pass. The Leak Report test now expects "Vendors & inventory › Vendor price review" as the place to act.
- **JavaScript tests:** 80 pass.
- **New registry tests** in `tests/subtabs.test.ts`:
  - the six Reports pages, with Starter getting no Benchmarks;
  - the simulator on Pricing, needing the pricing capability;
  - `MOVED` targets exist;
  - the Vendors groups;
  - `primarySection` for each role.
- **Chrome browser gate** (lab, production build): **passed**, 73 check groups, with `import100kMs` 4,705. It needed two fixes to the gate itself on the way: the audit check and the Review Pack language loop now reach the moved pages and the workspace menu. The gate:
  - opens the Audit, Benchmarks and Leak Report pages;
  - reaches the simulator from Vendor review's link and through the old `#vendors-sim` address;
  - checks that an Accountant gets neither;
  - checks that a Sales Rep finds theme and language in the workspace menu with no Settings links;
  - picks the theme and language through the menu (`setPref`);
  - sweeps the new pages for overflow at 1366 and 375 px.
- **By hand in the lab vault:** Home, Leak Report, the simulator (also through `#vendors-sim`), Vendor review with its groups and link, and Audit at 375 px in dark. The workspace menu opens, and Escape returns focus to its button.

## Not verified

- **Firefox, authenticated, relay and invite gates:** these run only in CI.
- **L01 and L03 task tests:** not run. See `docs/UI_TASK_TESTS.md`.
- **L02 screen-reader checks** with NVDA and VoiceOver: not run.
- **The create-vault onboarding steps** were not seen on screen in the lab, because the lab vault already exists.
