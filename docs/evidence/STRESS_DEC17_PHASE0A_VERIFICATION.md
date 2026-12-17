# Stress test of 17 Dec 2026, Phase 0a: verification

Built by Claude Code on the owner's instruction ("Start Phase 0a"), from the full stress test of 17 Dec 2026 (items S1,
S3, S4 and S5). Phase 0b (S2 below-cost quote, S6 errors beside the field, S7 the mapping check) follows separately. No
migration, schema, blueprint or vault change.

## S3: the Quote Desk test hang (the cause of QA retest F18/N9)

- **Cause, reproduced:** `tests/quotes.test.ts` inserted vendor costs dated `current_date - 200`. In DuckDB-Wasm 1.32.0
  `current_date` lives in the ICU extension. The vault engine turns extension autoload off (`lib/vault/engine.ts`), but
  the test helper `tests/helpers/duckdb-node.ts` did not, so DuckDB fetched ICU from extensions.duckdb.org through the
  blocking build. Without network access that request never returns and holds the test thread.
- **Why it never failed here before:** this machine had downloaded ICU on 15 Dec into `~/.duckdb/extensions`, so it loaded
  from disk. With that cache moved away and the network cut (`unshare -n`), the old code hung: the watchdog stopped the
  file after 30 s (`TEST_FILE_LIMIT_MS=30000`) with `[watchdog] tests/quotes.test.ts was still running…`, exit 1.
- **Fix:** the helper sets `autoinstall_known_extensions=false` and `autoload_known_extensions=false`, as the engine does,
  and the test works out its dates in JavaScript (`addDays(businessToday(), -200)`, `lib/vault/today.ts`) as the app does.
  No app code used `current_date`.
- **After:** same conditions (no cache, no network): 13 of 13 in 4.9 s. The whole unit suite with no cache and no network
  (`unshare -n`, loopback only): 92 of 92 JavaScript and 591 of 591 TypeScript tests passed, so no other test relied on a
  download.
- **The per-file limit fails the run:** the watchdog stopped the hung file and the run exited 1 (above). QA's run kept
  hanging, most likely because the file was started without `--import ./tests/helpers/watchdog.mjs`; `pnpm test` and
  `pnpm test:unit` load it, and `tests/test-runner-limit.test.js` checks they do.
- **Guard:** `tests/duckdb-helper.test.ts` checks both settings are off in the helper and that a query needing ICU fails
  at once with a named error.

## S1: two Owners demoting or removing each other

- **Cause:** a role change or removal locked only the person being changed, then counted the active Owners. Two Owners
  changing each other at the same moment each locked the other's row, each counted two Owners, and both went through.
- **Fix:** `lockOwners` in `lib/team-admin.ts` locks every active Owner row of the workspace, ordered by user ID, before
  anything else (`SELECT … ORDER BY user_id FOR UPDATE`). The second change waits for the first to commit; when its lock
  is granted, a row the first one demoted or removed no longer matches, so it counts what remains. One order for every
  caller, so no deadlock. The role change moved from the route into `changeRole` beside `removeMember`.
- **The person acting must still be an Owner** once the lock is granted: the route checked their permission before the
  wait, and if another Owner demoted or removed them meanwhile they are refused with 409 and a plain message
  (`api.users.noLongerOwner`, en/es/fr). Without it, row-level security hid the rows and the answer was a misleading 404.
- **Concurrency test on a real Postgres:** `scripts/test-owner-race.ts` (PGlite runs one connection). Each request runs
  as the app does: a transaction, `SET LOCAL ROLE rebatehq_app`, the signed actor context. For demote/demote,
  remove/remove, demote/remove and remove/demote: (1) ordered: the first change holds its transaction open, the second
  must still be waiting after 400 ms, and after the commit it is refused with 409; (2) free running: both start together,
  25 rounds each, every round exactly one success and one 409, no other error, one active Owner left.
  - Local: Postgres 16.15 with the storage stub and all 21 migrations: all 8 checks passed (4 ordered, 100 rounds).
  - With the lock removed (`FOR UPDATE` taken out of `lockOwners`), the first ordered check fails: the second change does
    not wait.
  - CI: a new step, "Owner changes under concurrency (stress test S1)", runs it in the database job against the local
    Supabase database after the pgTAP suite.
- **Unit tests** (`tests/team-admin.test.ts`, PGlite with the app role): the last Owner cannot be demoted, an Owner
  cannot demote themselves, a person who is no longer an Owner is refused on both paths.

## S4: an Owner who deleted their only workspace

- **Cause:** deleting a workspace sets `tenant.deleted_at` (it is purged after 30 days) and leaves the membership active.
  "Create workspace" counted any active membership and answered 409. Sign-in already ignores deleted workspaces
  (`lib/context.ts`).
- **Fix:** `hasLiveWorkspace` (`lib/team-admin.ts`) counts only memberships of workspaces not deleted; `POST /api/tenants`
  uses it.
- **Test:** delete the workspace as `POST /api/tenant/delete` does, then `create_tenant_with_owner` as the same person
  succeeds with them as Owner, and the new workspace counts again.

## S5: an expired licence stayed writable online

- **Cause:** the vault measured the server's clock from the licence's own signed issue time. A licence issued two hours
  ago that ran out an hour ago, handed over as a fresh reply, moved the device's clock back two hours, so it was still
  inside its hour (up to 24 hours back, `MAX_CLOCK_SKEW_MS`). In normal use the server signs a new licence for each
  request, so the case needs an old licence replayed.
- **Fix:** `refreshLicence` reads the reply's `Date` header (`serverTime`), which `licenceSet` passes to
  `VaultLicence.set`. The clock correction is now server time minus device time from that header. Without a header the
  device's own clock is used. A licence's own dates can no longer make it current.
- **Kept:** pre-pilot plan 4's correction for a device whose clock is hours off still works: the tests now pass the server
  time as the real reply does. More than a day off is still a clock problem.
- **Tests:** `tests/licence-diagnosis.test.ts` (QA's case is read-only and `expired` with and without a server time; the
  last seconds of an hour still writable, one second past not), `tests/resilience.test.ts` (the Date header is read).
- **Limit:** the Date header is not signed. Someone who controls the connection on their own machine can replay an old
  licence with a matching header, as they could already change the device clock for the 24-hour offline allowance.

## Local checks

- `pnpm typecheck`; `pnpm test`: 92 of 92 JavaScript and 596 of 596 TypeScript tests.
- `scripts/test-owner-race.ts` on local Postgres 16.15 (above).

## Not verified

- The CI run of the new database step and of the browser gates, until this pull request's CI.
- A real `Date` header from Vercel on `/api/licence` (standard for every response, not checked on the hosted app here).
- QA's exact runner command for the S3 hang.
