# Logo no longer locks the vault, and role drafts say where to publish (10 Dec 2026)

Built by Claude Code after the owner's first two-person staging test (batch A of the five-point plan). **CI passed** in [run 48610036664](https://github.com/Adityapawar5105/rebatehq/actions/runs/48610036664) on `19afc72` (PR #94, merged 11 Dec 2026).

## What the owner saw

1. Clicking the RebateHQ logo asked for the vault passphrase again.
2. Changing a person's role to Owner showed no change, even after a refresh.

## Causes found in the code

- **Logo.** In the vault shell the logo was `<a href="/home">`, a full-page load. The vault key lives only in the page's memory (and `pagehide` locks on purpose), so a reload locks. Every other sidebar link, Home included, is a `#` link and stays in the app. The Settings entries under "Account" (Users, Licence, Workspace, Audit) are separate server pages and still lock on purpose; they are marked with the leave arrow already. Bringing them inside the shell is batch C.
- **Role change.** With sharing on, an Owner's role change is saved as a **draft** and reaches other people only when new keys are published (Inbox › Sharing › Open shared inbox › Device keys, after confirming each device's code). Four messages still sent people to "Home › Shared inbox", which moved to Inbox › Sharing on 8 Dec 2026, and the draft note disappeared after an 8-second toast. The cause of the owner's exact case is **not proven**: a draft not yet published is the likely one. The Owner role also needs Owner workspace access (set in Account › Users); that refusal was already shown in the dialog.

## Changes

- The logo is `<a href="#home">` with the shell's own navigation (`data-testid="brand-home"`).
- People shows a persistent warning, "A role change is waiting to be published", with a **Publish new keys** button to `#inbox-sharing`, for as long as a draft is waiting. The sharing grid's draft notice gets the same button.
- Four messages (en, es, fr) now name Inbox › Sharing; two new keys, `people.draftPending` and `people.publishKeys`.
- No schema, migration, worker command or licence change.

## Checks run locally

- `tests/nav-and-roles.test.ts` (3 tests), `tests/i18n.test.ts`, `tests/theme.test.ts`, `tests/brand-name.test.js`: pass; `tsc --noEmit`: exit 0.
- The authenticated Chromium gate gained a step in `phase8Ui`: open Data Hub, click the logo, expect `#home` and the sidebar still present (`logoStaysUnlocked`). **Not run locally; CI runs it.**

## Not verified

- The logo fix in a real browser (CI gate only).
- The owner's exact role-change case on staging with two people; whether publishing then updates the other device was not re-run here (covered by the existing relay gate, not by this change).
- Native review of the new es and fr wording.
- Batches B (invite roles, restore in Settings) and C (Settings layout, account pages inside the shell) are not built.
