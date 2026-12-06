# UI component recipes

UI audit L02 (30 Nov 2026), written on 4 Dec 2026. These are the patterns new screens use. Each names the shared component, when to use it, and what the browser gate or a manual check covers. Colours come only from `app/theme.css` tokens (`tests/theme.test.ts`), and every visible string is a message key in each language (`tests/i18n.test.ts`).

## Page frame

- **Page header** (`PageHeader` in `components/ui/ui.tsx`). Every page has one H1. It is the same as the page's sidebar label. A short description under it says what the page is for. In Settings, the description says what a change there applies to: this browser, this vault or the whole workspace (`PAGE_DESC` in `components/local/VaultApp.tsx`).
- **Sidebar pages** (`components/local/subtabs.ts`). A new page is one registry entry with a `hash`. Its sidebar link gets a test id. If a page moves to another section, add its old hash to `MOVED` so old links still open it. `tests/subtabs.test.ts` checks every hash, label and move.
- **Sidebar groups.** Set `group` on the first page of a run, for example Vendors' "Supplier cost" and "Inventory".
- **Top bar.** It holds only:
  - search;
  - the vault line count;
  - the licence line;
  - the devices-waiting badge;
  - Lock vault;
  - the workspace menu (`components/local/AccountMenu.tsx`).

  Display preferences belong in Settings › General, not here.

## Actions

- **Buttons** (`Button`, `ButtonLink`). There are four variants:
  - `primary`: one per card, for the main action;
  - `secondary`;
  - `ghost`: for links that look like buttons;
  - `danger`: for actions that cannot be undone.

  Buttons are 40 px high, 44 px on touch screens. Icon-only buttons need an `aria-label` and a `title`.
- **Verbs.** "Check now" runs an analysis. "Prepare" makes a file. "Download …" saves it. A prepared file shows a status line ("ready", then "downloaded") beside a link that works on the first click (UI audit S02).
- **Action bar.** Put a card's actions in its `actions` slot or in one row at the end of the card. Do not scatter them between paragraphs.
- **Card titles.** Do not repeat the page title as the first card's heading. Name the card's task instead, for example "Claims and balances" on Supplier claims, or "Look up a price" on Price Check.

## Forms and validation

- **Fields** (`Field`). Every field has one visible label. Hints and errors are separate elements tied to the control with `aria-describedby`. An error sets `aria-invalid` and is announced once.
- **Passphrases** (`PassphraseInput`). Pasting and password managers stay allowed, and there is a Show button. A new passphrase is asked for twice.
- **Money** (`MoneyInput` with `priceToCents` from `lib/money-text.ts`). People type amounts in the workspace currency, such as 90.00 or 90,00, never cents. Convert to cents only when saving, and show the formatted amount beside the Save button when it matters (the guardrail floor).
- **Long forms.** Open them from a button (for example **Add claim**) instead of leaving them open under the work people come for. Put the confirm box and Save in `uiStyles.stickyActions`, so Save stays in view at 320 px.
- **Choosing a person.** Pick from a list of members by email, with their role and current state (for example "Has a seat"). Never ask for a user ID.
- **Before an irreversible step**, say what it changes, for example "Simulating changes nothing. Approving changes the book prices in RebateHQ".

## Status and feedback

- **One pattern per outcome:**
  - a page-level notice for a state that lasts (sample data, an unsaved vault, read-only seats);
  - a `role="status"` line for the result of the last action;
  - `role="alert"` only for failures;
  - toasts only for changes that can be undone.
- **Long operations** show named stages and real progress, and offer Cancel while that is still safe.
- A failed action's notice belongs to its page, and changing page clears it.

## Tables and lists

- **Data grids** (`components/ui/DataGrid.tsx`). Use these for any list someone sorts, filters or selects from. They provide:
  - sort and filter on every column;
  - "N of M rows";
  - filter chips that remove themselves;
  - one Tab stop for the row checkboxes, with the arrow keys moving between rows;
  - row labels named by the identifier;
  - selection totals computed in the worker;
  - compact or comfortable rows.
- **Display tables** are for short fixed lists, such as a comparison. They have a caption and header cells.
- **On phones**, the first column stays in view and the rest scrolls sideways. A table never widens the page; the browser gate checks for horizontal overflow at 375 px.

## Dialogs and menus

- **Dialogs** move focus in when they open, keep it inside while open, close on Escape and return focus to what opened them.
- **The workspace menu** is a disclosure, not an ARIA menu. Tab moves through its links, Escape closes it and returns focus to its button, and clicking outside closes it.
- **The phone navigation drawer** is modal: it has a Close button, and the page behind it cannot be reached (UI audit I01).

## Regression coverage

The browser gate (`scripts/test-vault-browser.mjs`) runs in Chrome and Firefox. It covers:

- **Layout:** no horizontal overflow at 1366 and 375 px, in light and dark, on every sidebar page.
- **Themes and language:** the high-contrast theme, and the pseudo-locale for untranslated strings.
- **Focus:** the phone drawer, jumps to section headings, and the grid keyboard path.

## Manual screen-reader checks (not automated)

Run these before a release that changes a shared component.

- **Screen readers:** NVDA with Firefox or Chrome on Windows, and VoiceOver with Safari on a Mac.
- **What to check on each workflow:**
  - every control is announced with a short, stable name;
  - a status change is announced once;
  - focus never lands behind an open dialog or drawer.
- **Workflows:**
  1. Unlock the vault, then go to Reports › Leak Report and download the PDF.
  2. In Price Check, look up an item, then start a quote from the result.
  3. Filter a data grid, select a range of rows and read the selection total.
  4. Open the workspace menu, go to Theme and language, and switch theme.
  5. Pricing: save a guardrail, simulate a rule, approve it and export the file.

These checks have not been run yet.
