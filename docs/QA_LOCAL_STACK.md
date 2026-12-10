# Running the control plane locally for QA

The independent QA pass of 10 December 2026 could not start Supabase (no Docker or Podman), so sign-in, seats,
devices, invitations and sharing between people were reported as blocked. CI runs all of them against a real local
Supabase stack. This page is how to run the same stack on a QA machine. Everything here is taken from
`.github/workflows/ci.yml` and `README.md`.

**Status of this page.** It was written from the CI workflow and has **not** been run on a Windows QA machine yet:
there was no Docker there either. Treat the first run as a check of this page, and correct it where it differs.

## What you need

- Windows 11 with **Docker Desktop** (WSL 2 backend) running, or any machine with Docker or Podman.
- Node.js 24.22.1 and pnpm 10, as the repository pins them.
- A WSL 2 shell (Ubuntu) is the easiest place to run the commands below: CI runs them in bash.
- Several GB of free memory for the stack, and the local Supabase ports (54320 to 54327) free.

## 1. Start the stack and apply the migrations

```bash
pnpm install --frozen-lockfile
pnpm exec supabase start -x studio,edge-runtime,imgproxy,logflare,vector
pnpm exec supabase db reset
pnpm exec supabase status --output env > supabase-status.env
```

`db reset` applies every migration to a clean database. The status file holds the local API URL, the publishable
key, the database URL and the mail viewer URL. Keep it out of git.

## 2. Keys and the restricted database login

```bash
# A throw-away key set (signing keys for licences and actor context). Never reuse production keys.
# This writes a new .env.local: copy any settings you need from an existing one first.
node --input-type=module -e "import {generateKeys} from './scripts/control-plane-keys.mjs'; import {writeFileSync} from 'node:fs'; writeFileSync('.env.local', Object.entries(generateKeys()).map(([k,v])=>k+'='+v).join('\n')+'\n')"
export SEED_DATABASE_URL="$(sed -n 's/^DB_URL=//p' supabase-status.env | head -1 | tr -d '"')"
export TEST_DATABASE_URL="$SEED_DATABASE_URL"
node scripts/control-plane-keys.mjs --install      # installs the audit signer key in the database
pnpm setup:test-db-role                            # the restricted login the app uses (not a superuser)
pnpm check:db-role
```

Load the keys into the shell before the next steps (`set -a; . ./.env.local; set +a`), because the worker build and
the server read them from the environment.

## 3. Database tests

```bash
pnpm test:db:repeat      # RLS, tenant isolation, roles, append-only tables; runs twice
```

## 4. The app and the three browser gates

Export the local settings the gates read:

```bash
export NEXT_PUBLIC_SUPABASE_URL="$(sed -n 's/^API_URL=//p' supabase-status.env | tr -d '"')"
export NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY="$(sed -n 's/^PUBLISHABLE_KEY=//p' supabase-status.env | tr -d '"')"
export VAULT_MAIL_URL="$(sed -n 's/^MAILPIT_URL=//p' supabase-status.env | tr -d '"')"
export VAULT_TEST_URL=http://localhost:3000 APP_BASE_URL=http://localhost:3000
export RELAY_ENABLED=true BENCHMARKS_ENABLED=true
```

(If the status file names the key `ANON_KEY` instead of `PUBLISHABLE_KEY`, use that.) Then:

```bash
pnpm build
pnpm start --hostname 0.0.0.0 --port 3000 &
pnpm test:vault:privacy --browser=chromium                  # sign-in, vault, seats, roles, privacy scans
node scripts/test-relay-browser.mjs --auth --browser=chromium   # approvals, sharing, packs, threads (three devices)
```

The invitation gate (`scripts/test-invite-browser.mjs`) also needs a Redis behind an Upstash-compatible endpoint and
a Resend stand-in; CI starts those with Docker. Copy its setup from the "Required authenticated local-vault privacy
gate" step of `ci.yml`.

## What each gate proves

| QA item that was blocked | Covered by |
|---|---|
| Real sign-in, magic link from the mail viewer, vault with a licence | `pnpm test:vault:privacy` (`signInLocal`) |
| Seats, locations, devices, role checks, removing a sharing participant's seat | `tests/licence-api.test.ts`, `supabase/tests/chunk5b_control.sql`, the account pages visited by the invitation gate |
| Invitation email, accept, device approval | `scripts/test-invite-browser.mjs` |
| Two-level approval in order, no self-approval, one-level boundary | `scripts/test-relay-browser.mjs` (`twoLevelApproval`, `orderedLevels`, `noSelfApproval`, `oneLevelBoundary`) |
| Sharing between people: pack keys by role, packs sent and received, read-only seats, live updates, threads, team inbox | the same relay gate |
| Cost hidden from a rep device | the relay gate (`packKeysByRole`, `sharedSeatsReadOnlyUi`) |

## If Docker is not an option

Ask the owner for a QA workspace on **staging** (`https://staging.rebatehq.app`, Supabase `rebatehq-staging`). It is a
real stack, so sign-in by email, seats and devices can be exercised by hand. Sharing is off there
(`RELAY_ENABLED=false`), so two-person approvals and packs still need the local stack or production. The owner issues
the licence with `scripts/issue-licence.ts` using the staging keys; QA must not hold those keys.

## Stop

```bash
pnpm exec supabase stop --no-backup
```
