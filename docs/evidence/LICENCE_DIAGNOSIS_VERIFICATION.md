# Pre-pilot audit phase 4: the licence says why it is read-only, and token-hash sign-in links (verification)

6 December 2026. Built by Claude Code, after the pre-pilot fixes in PR #79, #80 and #81. These are the code prerequisites of the hosted rehearsal. No schema, migration or new request.

## The problem

A pilot workspace ("kevin") showed "Read-only · Reconnect to verify your licence" on production.

**On the server**, production shows that workspace with:
- a Scale licence, active until 28 Feb 2027;
- one seat;
- one approved device;
- a single membership.

The server therefore signs an **active** licence, and the rejection happens in the browser. The live worker at app.rebatehq.app carries exactly the public key derived from the production signing key. That comparison printed only true/false values, so a key mismatch is ruled out.

**In the browser**, the same sentence was shown for six different failures:
- no reply and no saved licence (the network, the 8-second timeout, a 5xx or a 429 on a device that has never saved one);
- a 4xx refusal;
- a page-side check failure, where one `catch` covered four cases:
  - no Ed25519 support in the browser;
  - a bad key or signature;
  - a licence for another user, workspace or device;
  - impossible dates;
- an older licence from a second tab, which the worker treated as an error and which cleared the good licence;
- a device clock more than 60 seconds behind;
- a device clock an hour or more ahead.

**The cause on that device is not proven.** It cannot be seen from here, and Vercel Hobby keeps logs for one hour. This change makes the device name the cause.

## What changed

**The device names the cause.** `VaultStatus.licence.problem` is one of:
- `noReply`
- `refused`
- `unsupported`
- `signature`
- `scope`
- `clock`
- `expired`
- `readonly`

Each has its own message in English, Spanish and French. The top-bar line has `data-problem` and a **Check again** button. `readonly` keeps the server's own reason.

**How each check reports:**
- **`lib/licence-verify.ts`:** throws `LicenceCheckError` with a code. "Unsupported" is reported only when the browser cannot import a known Ed25519 test key (RFC 8032), so a bad key is never blamed on the browser.
- **`lib/licence-cache.ts`:** `refreshLicence` returns `problem`.

**The server's clock decides.**
- On each freshly received licence, the worker measures server time minus device time from the signed issue time and checks against the corrected time (`VaultLicence.now()`), up to 24 hours. A device minutes or hours off, for example a manual clock with the wrong time zone, stays writable.
- Beyond 24 hours, the device is told to fix its clock.
- A saved licence read after a reload has no measurement. It now tolerates a clock 5 minutes behind; the limit was 60 seconds (`CLOCK_TOLERANCE_MS`).

**A good licence is kept.**
- An older licence (from another tab) is ignored instead of clearing the newer one.
- A tab never overwrites a newer saved licence with an older one.
- A refusal or a bad signature still clears it, as before. A missed reply with nothing saved also clears it: the saved copy is only removed by a refusal or a failed check, here or in another tab, so keeping the session's copy would keep a tab writable after a known refusal.
- **The vault's own capacity comes back with the licence.** `licenceSet` used to lower the working tier and never raise it, so a vault unlocked before its licence arrived stayed at Starter capacity until the next unlock. The worker now keeps the saved capacity (`vaultTier`) apart and caps it by each licence.

**Quick retries.**
- After a missed reply with nothing saved, the client tries again after 10, 30, 60 and 120 seconds (`LICENCE_RETRY_S`). Before, it waited for the next 5-minute check.
- It also checks again, at most once a minute, when the tab comes back into view or the network returns.
- It uses the same `GET /api/licence` request the privacy gates already allow.

**Invitations from token-hash links.** The template carries the sign-in's redirect address as `next`. `inviteFromNext` in `lib/auth-forward.ts` reads only the invitation token from it, never a redirect, so an invitation opened on another device still joins its workspace. The production template change itself waits for the owner's OK; PRODUCTION_SETUP.md has the exact template and the check.

## Checks

**Unit tests**
- `tests/licence-diagnosis.test.ts`:
  - the 5-minute tolerance;
  - a fresh licence on a device 3 hours behind and on one 2 hours ahead stays writable;
  - the same licence read from the saved copy is a `clock` problem;
  - a device 30 hours off is not corrected;
  - each cause gives its code and message;
  - an older licence keeps the good one, and a missed reply with nothing saved or a refusal clears it;
  - a bad key is `signature`, not `unsupported`.
- `tests/resilience.test.ts` (B-2) asserts the problem codes, including `noReply` with nothing saved.
- `tests/auth-forward.test.ts`: the invitation is read from `next` only from a callback address, with a valid token.

**Browser gate (`licenceOutageUi`)**
- After the existing 503 check, the saved licence is removed and the licence route fails.
- The line shows `data-problem="noReply"` with its message and Check again. Pressing it sends a new licence request.
- Once the route answers, the vault is writable again (from the button or the automatic retries), Check again is gone, and the vault's capacity (`data-capacity` on the line count) is what it was before the outage.

**Local runs (6 Dec 2026)**
- 550 unit tests (80 JS + 470 TS), the type check and `next build --webpack`.
- The vault gate against a local production build with `VAULT_LAB_ENABLED`: Chrome passed with 73 check groups and Firefox with 72, both with the new `licenceOutageUi` step.
- A one-off layout probe of the read-only line: at 320 px in English and in the pseudo-locale, and at 1365 px in the pseudo-locale, the line, its link and Check again stay inside the screen.
  - The same probe found Home's start card on an empty vault 31 px wider than a 320 px screen in the pseudo-locale (a secondary button). That predates this change and is left for a UI pass.
- The relay and invite gates need local Supabase and run only in CI.

## Not done here

- **The production sign-in template:** waits for the owner's OK (PRODUCTION_SETUP.md, "Sign-in link template").
- **The hosted rehearsal:** a real invitation, backup and restore in a clean profile, seat reassignment and member removal. Each step that sends email or changes production needs the owner's OK at the time.
- **Kevin's device:** after this deploys, open the app there. If it is still read-only, the line and `data-problem` name the cause.
