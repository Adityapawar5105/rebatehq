# Settings one card per page, and the vault stays unlocked across app pages (11 Dec 2026)

Built by Claude Code after the owner's first two-person staging test (batch C of the five-point plan; batch A was PR #94, batch B is `claude/invite-roles-restore`). This branch is stacked on batch B.

## What the owner saw

1. Settings was "way too cluttered".
2. After opening some Settings options and going back to Home, the vault asked for the passphrase again.

## Settings

- The three long pages (General, Security and storage, Team and roles) are now eleven pages with one card each, in three sidebar groups:
  - **General:** Language and appearance, Workspace currency, Document branding (Professional and Scale with quotes), Glossary of terms.
  - **Security and storage:** Change passphrase, Encrypted backup and restore (roles with backup rights), Storage and security, Offline use.
  - **Team:** Team and roles, Share with a colleague (Professional and Scale), Who receives what (sharing rights).
- `#settings-general` and `#settings-team` keep their old meaning; `#settings-security` is redirected to `#settings-backup` (`MOVED`). Each group starts with a page every role can see, so its label is never lost (`tests/subtabs.test.ts`). The account pages still follow under their own group.
- The browser gates were updated to open each card's own page (`settings-currency`, `settings-passphrase`, `settings-backup`, `settings-storage`, `settings-offline`, `settings-handoff`, `settings-grid`).

## The vault staying unlocked

- **Cause.** The vault page closed its worker when it unmounted, and the account pages (Users, Licence, Workspace, Audit) and the logo were full page loads, so the key in memory was lost. (The logo was fixed in batch A; the account pages are fixed here.)
- **Fix.** `lib/vault/shared-client.ts` keeps one worker for the life of the browser page. The vault view hands the worker on when it unmounts (`detach`) and the returning view takes it over (`rebind`); a different person or workspace, or a worker that stopped, gets a new one. A returning view reads the worker's current status, so an unlocked vault is shown unlocked. Nothing is stored anywhere; a real page load, a reload or a sign-out still ends the worker, the worker's own idle timer still locks it while another page is open, and `pagehide` still locks on a real unload or a back-forward freeze. The page-hide lock is registered with the worker in `shared-client.ts`, not by the view, so it stays in force while the view is detached (an automated security review of the first commit found that the view's own listener was removed on detach; fixed and tested).
- **Links.** `AppLink` (`components/ui/AppLink.tsx`) moves with the client router while a vault is running and is an ordinary page load otherwise, so a page opened directly keeps its own Content-Security-Policy (the proxy sets it per page load: the vault pages allow WebAssembly). Modified clicks are never hijacked. It is used for the sidebar, the account shell's logo, `ButtonLink`, and the top-bar licence and device links.
- A lab-only second page (`/lab/elsewhere`, 404 unless `VAULT_LAB_ENABLED`) exists so the gate can prove it without a sign-in.

## Checks run locally

- Unit tests: `tests/settings-and-shell.test.ts` (4: the shared client handing the same worker back and following the newest view, a replaced client for another person or a stopped worker, the link rules, the view's wiring, the lab page) and the updated `tests/subtabs.test.ts`; typecheck clean.
- **In a real browser** (a dev build in the built-in browser, lab mode): created a vault, opened Settings (grouped sidebar, one card per page), opened Storage, followed the lab link to the second page and came back. `window` state survived (no reload), the sidebar and Home came back unlocked, no passphrase field appeared. The restore section shows on the Backup page.
- **Chromium lab gate run locally on a production build of this branch (11 Dec 2026): passed** (`vaultStaysUnlockedAcrossPages`, `settingsRestore` and the rest of the 75 checks). The first run failed on one gate step that still looked for "Use licensed capacity" on the Backup page; that button is on the Storage page now, and the gate was corrected (a test-script mistake, not an app fault).
- Browser gate steps: `vaultStaysUnlockedAcrossPages` (lab: the lab link round trip; authenticated: top-bar Licence link to `/account/licence` and back through the logo) and the earlier `logoStaysUnlocked`, `settingsRestore`.

## Not verified

- **CI (11 Dec 2026): passed** in [run 48635831264](https://github.com/Adityapawar5105/rebatehq/actions/runs/48635831264) on `df83b6b` (PR #96): the Firefox lab gate, the authenticated Chromium gate (including the first run of the leave-and-return step through the real account pages) and the relay gate (which now opens `#settings-grid`).
- The round trip was checked by hand in a real browser only in lab mode; the authenticated variant is covered by CI only, not by a person on staging.
- Starting directly on an account page and then following a link to the vault page is an ordinary page load by design (the vault is locked on a fresh page anyway).
- Phone-size layout of the longer Settings sidebar; native review of the two new group labels.
