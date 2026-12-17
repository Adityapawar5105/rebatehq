# Stress test of 17 Dec 2026, Phase 1a: verification

Built by Claude Code on the owner's instruction to start the next phase once PR #142 (Phase 0b) had merged and passed.
Items S8, S23, S9, S10, S22 and S26 of the full stress test of 17 Dec 2026 (part of S24 too). No vault schema, migration,
licence format or blueprint change.

## Before this phase: Phase 0b on main

- PR #142 passed all eight checks in CI run 50005595771. The owner merged it as `7e6c512`.
- On `main`, CI #517 and deploy smoke test #83 passed on `7e6c512`. Production (`app.rebatehq.app`) and staging both
  served `7e6c512`. The working branch was pushed only after Vercel's `main` deployments of `7e6c512` existed.

## S8, S23: bad input answered with a server error

- **`errorResponse` (`lib/authz.ts`)**, used by every route that does not catch on its own:
  - a failed input check (a `ZodError`), a value Postgres cannot read (`22P02`, `22003`, `22001`, `22007`, `22008`,
    `22023`), a missing value (`23502`) or another check refusal (`23514`) is **400** (`api.request.invalid`);
  - a duplicate (`23505`) is **409** (`api.request.duplicate`), a row still in use (`23503`) **409**
    (`api.request.inUse`), and a deadlock, serialisation failure or lock refusal (`40P01`, `40001`, `55P03`) **409**
    (`api.request.conflict`, "Reload the page and try again");
  - the licence-limit and sign-in limit mappings are unchanged, and anything else is still 500.
- **Licence seats, locations and devices (`lib/licence-admin-api.ts`):**
  - a body that fails the check is 400 (it used `parse`, which threw a 500);
  - a seat twice or a location name twice is 409 "already exists";
  - a seat for someone who is not an active member is 409 `api.licenceAdmin.notAMember`. It said "Licence limit reached"
    before, which is also stress test S24's "misleading licence limit for a non-member" (the other S24 parts are Phase 2);
  - an unknown device is **404** (`api.licenceAdmin.noSuchDevice`); it answered 200 and changed nothing before;
  - approving a removed device again is 409 `api.licenceAdmin.revokedStays`; it was a 500;
  - removing the seat of a sharing participant is still 409 `api.licenceAdmin.seatInSharing` (review R1).
- **Sign-in and create workspace** (`app/api/auth/login/route.ts`, `app/api/tenants/route.ts`) catch their own errors and
  answered 500 for everything. A request the reader refuses (`HttpError` from `readJsonLimited`: malformed JSON 400, a
  body over 64 KB 413) now keeps its status and message.
- **The losing side of a removal race:** since Phase 0a it gets 409 `api.users.noLongerOwner`, and a deadlock or
  serialisation failure would now be 409 too.
- en/es/fr for every new message.
- **Tests:** `tests/stress-dec17-phase1a.test.ts`:
  - every `errorResponse` mapping;
  - the licence routes against the real schema (PGlite with signed RLS): five bad bodies 400, duplicate seat and location
    409, non-member seat, unknown device 404, revoked device back 409;
  - the sign-in and workspace routes, transpiled with stubs: malformed body 400, oversized 413.

## S9: a Sales Rep could be named Pricing Owner and then saw cost

- **`pricingOwner` (`lib/vault/service.ts`)** refuses a person whose vault role is Sales Rep, or who has no role row (they
  count as a Sales Rep): `vault.pricingOwnerIsRep`, "{name} is a Sales Rep, who never sees cost. Give them another role
  in Team and roles first…". `roleOf` in `lib/roles/store.ts` reads the role.
- **Defence in depth, decision 16:**
  - `capsFor` (`lib/roles/access.ts`) no longer adds the Pricing Owner's rights to a named Sales Rep, so a vault named
    before this change, or a role table mirrored from a grid, gives the rep nothing;
  - `publisherRole` (`lib/sharing/catalog.ts`): a named Sales Rep is not a publisher and receives only the Sales Rep's
    packs, never a cost pack;
  - `checkGrid` (`lib/relay/crypto.ts`) refuses a signed grid whose named Pricing Owner is a Sales Rep, when it is built
    and when any device verifies it.
- **Repair path:** only the named Pricing Owner hands the role on, so a named Sales Rep (who now has no `roles` right)
  would lock it. A vault Owner may rename the Pricing Owner when the one named is a Sales Rep.
- **Tests:** the S9 test in `tests/stress-dec17-phase1a.test.ts` (refusals for a rep and for a person with no role; a
  vault with a rep already named: no cost for the rep, and the Owner names someone else; the Owner cannot take over from a
  proper Pricing Owner). Changed on purpose: `tests/subtabs.test.ts` asserted "a rep named Pricing Owner works like a
  Pricing Owner" and now asserts the opposite; `tests/relay-sharing.test.ts` asserted that a named rep receives every pack
  and now asserts that a named Sales Manager does and a named rep receives what a rep receives; its S2 grid test accepts
  the refusal at signing as well as at verification.
- **Not changed:** a grid that already names a Sales Rep (only possible through the bug) now fails verification on every
  device, so sharing stops until the Owner names another Pricing Owner and new keys are published. That is deliberate:
  it fails closed. No such workspace is known.

## S10: raw licence codes on screen

- The licence server signs full sentences and the device maps each one to its own message, so no screen path showed the
  codes in a normal setup. They appeared when a licence's `reason` was the code itself (`deviceRevoked`, `noSeat`,
  `renew`), as in a test-signed licence: the device found no sentence and showed the reason word for word.
- `licenceReasonCode` (`lib/licence-reasons.ts`) now also reads the code names, and `readonlyText` (`lib/vault/licence.ts`)
  never shows a bare identifier: an unknown reason with no spaces shows "Your licence is unavailable…" instead.
- **Tests:** `tests/licence-diagnosis.test.ts`, all five codes and an unknown identifier.
- S14 (raw TypeErrors from 22 actions) is a later Phase 1 part.

## S22: the rate-limit address and the cross-site check

- **Hosting:** production runs on Vercel (`VERCEL_DEPLOYMENT.md`). On Vercel the address is unchanged: `x-real-ip`, then
  `x-vercel-forwarded-for`, both set by Vercel.
- **Off Vercel**, `clientIp` (`lib/db.ts`) no longer reads `x-real-ip`, which nothing guarantees the platform set: Netlify's
  own `x-nf-client-connection-ip`, then the last `x-forwarded-for` hop. On a server with no proxy in front every header is
  the caller's, and the comment says the limiter is then only a best effort.
- **Scheme:** `originVerdict` (`proxy.ts`) compares the Origin's scheme with the one the platform saw
  (`X-Forwarded-Proto`, else the server's own), so an `http://` page on the same host cannot post to the `https://` app.
  A matching host with another scheme is "cross" and refused with 403.
- **Tests:** `tests/resilience.test.ts` (x-real-ip ignored off Vercel), `tests/proxy-origin.test.ts` (four scheme
  cases), `tests/pilot-request.test.ts` (its rate-limit buckets now use `x-forwarded-for`).

## S26: fast-xml-parser

- 5.11.2 → **5.12.1**, with its new minimums `fast-xml-builder` 1.3.2 and `is-unsafe` 2.0.3. The local pnpm (10.28.0)
  rewrote unrelated lock fields, so `pnpm-lock.yaml` was edited by hand for those three packages with the registry's
  integrity hashes, as for earlier updates. A frozen install of the edited lockfile in a clean copy succeeded and installed
  5.12.1; CI's `pnpm install --frozen-lockfile` checks it again.
- `pnpm audit --prod` no longer lists fast-xml-parser. It lists three moderate advisories in dependencies of
  dependencies: `uuid` and `glob` (under exceljs) and `semver` (under sharp, from Next.js). None is high or critical, so the
  CI audit gate is unaffected; none has a fix inside the versions those packages allow.

## Checks run here

- `pnpm typecheck`: passes.
- `pnpm test`: 92 JavaScript and 601 TypeScript tests pass.
- Not run here: the browser gates, the database steps and the hosted checks; CI runs them.

## Not verified

- The scheme check on a live deployment. Vercel sends `X-Forwarded-Proto: https`, so a POST from the app's own pages
  matches, but the deploy smoke test sends no POST: a sign-in on production after the merge is the first real check.
- S24's used-invite landing and pending-device limits, S11 to S19 and Phase 2: later parts.
