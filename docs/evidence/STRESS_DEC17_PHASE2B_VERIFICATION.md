# Stress test of 17 Dec 2026, Phase 2b: verification

Built by Claude Code on the owner's instruction of 18 Dec 2026: carry on with all remaining phases, and merge each one
once its CI passes. Items S24 (the rest) and S25 of the full stress test of 17 Dec 2026. No vault schema, migration,
worker command or blueprint change.

## S24: a used invitation link, and 60 pending devices in 10 minutes

The first part of S24, "Licence limit reached" shown for a non-member, was fixed in Phase 1a (`api.licenceAdmin.notAMember`).

### A used invitation link

- **Found:** an invitation link that had already been used (or had expired, been cancelled, or was sent to another
  address) still showed the sign-in form. After the emailed link, `accept_tenant_invite` refused it (SQLSTATE 42501).
  `finish()` in `app/auth/callback/route.ts` then sent the person to `/login?error=invite`, although the sign-in itself
  had worked.
- **Fix:**
  - A refusal with that code (`inviteRefused` in `lib/auth-forward.ts`) keeps the sign-in.
  - A person who is already an active member goes to `/home`, the usual case for someone opening their own used link
    again.
  - Anyone else goes to `/setup?invite=unused`, which says the invitation could not be used and why it might be, that
    they are signed in, and to ask the Owner for a new one (`page.setup.inviteUnused`).
  - Any other database error still ends on `/login?error=invite`.

### Pending devices

- **Found:** the licence route's rate limit (60 calls in 10 minutes per person) was the only bound. Each call with a new
  device ID registered a new pending device, so one person could put 60 devices on the Owner's approval list in 10
  minutes.
- **Fix:**
  - `workspaceAssertion` in `lib/licence-server.ts` registers a new device only while the person has fewer than
    `MAX_PENDING_DEVICES` (5) waiting.
  - The sixth is not stored. Its licence is read-only with the reason `tooManyPending`: "You already have 5 devices
    waiting for your Owner's approval, so this one was not added. Ask them to approve or remove the others…"
    (`licence.reason.tooManyPending`).
  - Devices already waiting still check in as waiting. Once the Owner approves or removes one, a new device can
    register.
- **Limit:** two first calls from two new devices at the same moment can both pass the count. The rate limit still
  bounds this.

en/es/fr.

## S25: signed-out /home, /setup and /account answered 200, then refreshed

- **Cause:**
  - These pages redirect a signed-out person to `/login` from inside the page (`requireAppPageContext`, `getAuthState`).
  - Because `app/loading.tsx` exists, the response had already started as 200 with the loading screen. The redirect
    then arrived as a client-side refresh.
- **Fix:**
  - The proxy already reads the session (`getClaims`). When it finds no session at all (no claims and no error), a
    request for `/home`, `/setup` or `/account…` (`signedInPage` in `proxy.ts`) gets a 307 to `/login` with `no-store`,
    before anything renders.
  - The address is built from the request's own URL. Next.js reads a middleware `Location` as a URL, so the first
    version's bare `/login` answered 500 in the vault gate (CI on `fa4ae5b`). With the request's own host, Next.js
    sends it on as a relative `Location: /login`, so the platform host concern in `lib/see-other.ts` still holds.
  - An error reading the session is left to the page, so a network failure never signs anyone out.
  - The page-level redirects stay as a second line.

## Tests

- **`tests/stress-dec17-phase2b.test.ts`** (4 tests):
  - On PGlite, an Owner's first device is active, the next five wait, and the sixth is refused with `tooManyPending`
    and not stored. A waiting device still checks in, and after one is removed a new device registers again.
  - The new reason's text, and `inviteRefused` telling 42501 apart from other errors.
  - The pages `signedInPage` covers, and those it leaves alone.
  - The proxy called directly with no session: `/home`, `/setup` and `/account/users` answer 307 to `/login` with
    `no-store`; `/login`, `/walkthrough` and `/invite/…` keep their security headers and are not redirected.
- **Vault gate `signedOutRedirect`** (CI, against the real app and local Supabase): `fetch` with no cookie for `/home`,
  `/setup`, `/account/users` and `/account/licence` answers 307 with `Location: /login`, and `/login` answers 200.

## Checks run here

- `pnpm typecheck`: passes.
- `pnpm test`: 93 JavaScript and 638 TypeScript tests pass.
- A production build (`pnpm build`, then `pnpm start`) with no session: `/home`, `/setup` and `/account/users` answer 307
  with `location: /login`, and `/login` answers 200.
- Not run here: the vault gate (it needs the local Supabase stack), the invitation gate, Firefox and the database steps.
  CI runs them.

## Not verified

- **The used-invitation path end to end:** opening a used link and following a fresh emailed link was not run in a
  browser. The local stack allows 8 auth emails an hour, and the gates already use them. The callback change is covered
  by reading and the helper's unit test only.
- S27 to S32 follow in later parts.
