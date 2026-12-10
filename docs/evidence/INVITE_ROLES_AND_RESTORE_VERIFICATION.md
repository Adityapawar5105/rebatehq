# Invitations with every RebateHQ role, and restore from Settings (11 Dec 2026)

Built by Claude Code after the owner's first two-person staging test (batch B of the five-point plan; batch A was PR #94).

## What the owner asked for

1. The invite form offered three roles (Manager, Analyst, Sales rep) while RebateHQ has seven.
2. Restoring a backup was possible only on first setup. It should be a Settings action anyone with backup rights can use at any time.

## Invitations

- The form (Account › Users and invitations) now lists the six RebateHQ roles other than Owner: Pricing Owner, Pricing Manager, Sales Manager, Sales Rep, Accountant, Admin. Owner stays a promotion after joining, because it needs Owner workspace access.
- The server still stores only the workspace access level (the `invite` table's check constraint allows owner, manager, analyst, rep), so each role maps to the level it needs (`lib/invite-roles.ts`): Pricing Owner, Sales Manager and Admin to Manager; Pricing Manager and Accountant to Analyst; Sales Rep to Rep. Every mapping passes the signed-grid rule in `roleConflict`.
- The role the Owner chose is remembered in this browser (`localStorage`, per workspace and email) and People shows it as "from the invitation" and pre-selects it in the assign dialog once the person joins. It is a suggestion only: assigning still goes through People, and with sharing on it takes effect when new keys are published.
- **No migration and no new request from the vault page.** The invite form stays on the account page, so the vault page's request allow-list is unchanged. A suggestion is not shared between the Owner's devices.

## Restore from Settings

- Settings › Security › Encrypted backup and restore has a new section, **Restore from a backup file**, for an unlocked vault. Guards: a safety copy of the current vault is downloaded first, the backup's own passphrase is entered, and the word REPLACE (REEMPLAZAR, REMPLACER) is typed.
- New worker command `backupReplace` (capability `backup`, a write, so Owner and Admin; refused while the licence is read-only). Order: the backup is authenticated first (a wrong passphrase or another workspace's file changes nothing), the current vault is saved and closed, the backup is opened and its metadata and audit chain checked while this device's snapshots are still on disk, and only then is it saved under its own key and the older snapshots removed (as in a passphrase change). An unusable backup leaves the vault locked and unchanged. The result carries sales lines, items and customers before and after, shown on the page.
- On a receiving seat (shared data read-only) it is refused: `backupReplace` is classified `any` in `lib/sharing/governed.ts`. A publishing device may restore and then publish again.
- The first-setup restore card is unchanged.

## Checks run locally

- 504 TypeScript and 83 JavaScript unit tests pass, `tsc --noEmit` exit 0. New: `tests/invite-roles-and-restore.test.ts` (5 tests: role mapping against the server schema and the grid rule, remembered suggestions, the people list and form, the ordering of the restore steps in the service, the guards and words in en, es and fr).
- `tests/i18n.test.ts` found three keys left unused (`invite.manager`, `invite.analyst`, `invite.salesRep`) and they were removed.
- **Chromium lab gate run locally on a production build of this branch (lab mode, `scripts/test-vault-browser.mjs --browser=chromium`, 11 Dec 2026): passed**, 75 named checks, including `settingsRestore` and `phase8Ui` (which holds `logoStaysUnlocked`). Built with webpack (`next build --webpack`) because Turbopack could not resolve `next` in this worktree.
- Browser gate steps added: `settingsRestore` (a real restore of the downloaded backup into the unlocked vault, expecting the same line count and the vault still unlocked) and, from batch A, `logoStaysUnlocked`.

## Not verified

- **CI (11 Dec 2026): passed** in [run 48631731624](https://github.com/Adityapawar5105/rebatehq/actions/runs/48631731624) on `44e7851` (PR #95), including the Firefox lab gate, the authenticated Chromium gate and the relay gate. The first run failed in the invitation gate (`scripts/test-invite-browser.mjs` selected the old role value); the gate now picks Sales Rep and checks the access help line.
- The invitation flow end to end (account page, email, accepting, the suggestion appearing in People) and a restore of a backup from another device on staging.
- A backup from an older schema version restored through Settings (the first-setup path migrates the same way).
- Native review of the new es and fr wording.
