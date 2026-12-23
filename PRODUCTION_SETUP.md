# Production control plane

Set up on 28 November 2026 by Claude Code (review R3), at the owner's "Yes, set it up". This records what exists and what was checked. None of it is CI evidence: these are direct checks of the hosted database from the operator's machine.

## What exists

- **Supabase project `rebatehq-production`** (ref `aabbpshdxwzexnqaoagi`, us-east-1, the region of the Vercel functions in iad1), Free plan. Nothing in it is shared with `rebatehq-staging`.
- **Web address:** `https://app.rebatehq.app` (the owner's choice, decision D3). It has served this project since 29 November 2026 (below).
- **Operator file:** the git-ignored `.env.production.local` in the main checkout. It holds production's own actor signing secret, benchmark pseudonym key, licence signing and verify key pair, the runtime login's password and the database password, which the owner set in the dashboard (Database › Settings › Reset database password). Never deploy `SUPABASE_DB_PASSWORD` or an admin URL to the app.

## What was done

- **Migrations:** the first 20 pushed with `supabase db push` (a dry run first, listing exactly the 20) and recorded under their file versions. The 21st, `20261216120000_stress_f10_pack_compaction.sql`, was applied on 16 Dec 2026 through the Supabase connector after a dry run that rolled itself back, and recorded under its file version (see MIGRATION_RULES.md). The next four were applied the same way on 22 and 24 Dec 2026; the latest is `20261226120000` (25 recorded).
- **Runtime login `rebatehq_runtime_login`:** LOGIN, NOINHERIT, NOSUPERUSER, NOBYPASSRLS, NOCREATEDB, NOCREATEROLE, NOREPLICATION, with one membership, `rebatehq_app` (INHERIT FALSE, SET TRUE, no ADMIN). Supabase's `postgres` can create this role but not alter it afterwards, so a password change means dropping and recreating it.
- **Actor key:** `actor-v1` installed in `rebatehq_private.actor_key`; it matches `ACTOR_SIGNING_SECRET` in the operator file.
- **Auth URLs:** site URL `https://app.rebatehq.app`; one redirect, `https://app.rebatehq.app/auth/callback**`. Unlike staging, no Vercel preview or Netlify addresses are allowed.

## Checks (28 November 2026)

- The runtime login connected through the **transaction pooler `aws-2-us-east-1.pooler.supabase.com:6543`** (not staging's `aws-1`; the other hosts answer "tenant not found") with the server certificate checked against `certs/supabase-root-ca.crt`. After `SET LOCAL ROLE rebatehq_app` it saw 0 workspaces.
- 15 tenant tables, all empty. The purge function `rebatehq_private.purge_deleted_tenant` is SECURITY INVOKER and no app or API role may execute it.
- **The full pgTAP suite passed on the hosted database: 164 of 164, run twice.** Users, workspaces, audit rows and the extension list were identical before and after (the suite is one transaction that rolls back). As on staging, `postgres` got SET on `rebatehq_app` for the runs only; the grant was revoked, leaving Supabase's original membership (ADMIN, no SET).
- Security advisor: the same notes as staging and nothing new: five INFO for the `rebatehq_private` tables without policies (they deny every app and platform role by design) and one WARN for `prevent_audit_mutation()` without a fixed `search_path`.

## The app switched to production (29 November 2026)

Done by Claude Code at the owner's "Yes, switch now". Secrets went from the operator file into a git-ignored import file, built by a script that printed only names and lengths. The owner pasted in the two new secrets and imported the file, and the file was then deleted.

- **Vercel project `rebatehq-production`** (same repository, production branch `main`), separate from the staging project `rebatehq`. It has 17 Secret variables:
  - `APP_BASE_URL=https://app.rebatehq.app` and the three `NEXT_PUBLIC_*` values;
  - `APP_DATABASE_URL`: `rebatehq_runtime_login` through `aws-2`, `sslmode=verify-full` with the bundled CA;
  - `ACTOR_SIGNING_SECRET`, `LICENCE_SIGNING_KEY`, the Upstash URL and token, `RESEND_API_KEY`, `EMAIL_FROM`, `PG_POOL_MAX=4`;
  - `RELAY_ENABLED`, `BENCHMARKS_ENABLED`, `LEGACY_BUSINESS_ENABLED`, `VAULT_LAB_ENABLED` and `DEV_IMPERSONATION_ENABLED`, all `false`.
  - No admin URL, database password, service-role key or benchmark key. No Vercel integration was added.
  - The import scoped the variables to Production and Preview, so the project's Ignored Build Step is **Only build production**: it never builds pull-request previews.
- **Checks before import:** the licence private key derives the public verify key; the actor secret is 64 hex; the exact `APP_DATABASE_URL` connected with the certificate checked, and `SET LOCAL ROLE rebatehq_app` saw 0 workspaces; the Upstash token answered `PONG`; the Resend key has the `re_` form.
- **Checks on `rebatehq-production.vercel.app` (commit `fffaa73`):**
  - `/api/health` ok with the commit;
  - `/login` sends the nonce CSP, COOP, COEP and HSTS, and its `connect-src` names only `aabbpshdxwzexnqaoagi`;
  - the worker and DuckDB files load, `/api/quotes` answers 410 and a missing page 404;
  - a sign-in request with a bad email passed the Upstash limiter and answered 400.
- **Rate limiter:** Upstash `rebatehq-production-rate-limit` (us-east-1, pay as you go, $20 monthly budget cap). At the cap Upstash stops the database, and sign-in, invite and workspace routes fail closed. Staging's `rebatehq-staging-rate-limit` moved to pay as you go with the same cap when the owner added a card.
- **Email:**
  - Resend sending domain `mail.rebatehq.app` (us-east-1, open and click tracking off), verified. Its DKIM, SPF and report-only DMARC records were added by hand in Cloudflare.
  - Supabase Auth sends through custom SMTP `smtp.resend.com:465`, user `resend`, sender `RebateHQ <invites@mail.rebatehq.app>`. The Auth email limit is 30 an hour.
  - Invitations use the same key and sender.
- **The switch:** `app.rebatehq.app` was removed from the staging project and added to `rebatehq-production`. The Cloudflare CNAME (`f31ad4a210a5e679.vercel-dns-017.com`, DNS only) did not change. Within a minute `/login` named only the production project, and the manual smoke run (#3) passed against it.
- **First real sign-up:**
  - The owner signed in by magic link and created a workspace; production showed 1 user and 1 workspace.
  - A **Scale pilot licence until 28 February 2027** and the Owner's seat were issued with the SQL of `scripts/issue-licence.ts`, as the administrator. Both are audited (`workspace_licence.insert`, `licence_seat.insert`); no payment was taken.
  - The owner then created an encrypted vault, and the device registered (`licence_device.insert`).
- **Rollback:**
  1. Remove `app.rebatehq.app` from `rebatehq-production` and add it back to `rebatehq`.
  2. Set staging's `APP_BASE_URL` back and redeploy.
  3. Restore staging Supabase's Site URL and callback.

  Workspaces created in production stay there.

## Team sharing switched on (4 December 2026)

- **What changed:** `RELAY_ENABLED` is now `true` on `rebatehq-production` (Production and Preview), at the owner's instruction, for a sharing test with a colleague. The other switches stay `false`.
- **How it was done:** `vercel env update`, then a production redeploy.
- **Check:** `/api/relay` answers 401 to a signed-out request; with the switch off it answers 404.
- **To turn sharing off:** set the variable back to `false` and redeploy.

## Sign-in email template (applied 22 Dec 2026, with a 6-digit code)

**Applied on 22 Dec 2026 to `rebatehq-production` and `rebatehq-staging`, with the owner's OK, just before PR 2.2 was merged:** both templates, the subject, and a code length of 6 (it was 8). Read back after saving. Token verifications were already 30 per 5 minutes, and both Site URLs were right. The owner received a real production email the same day and signed in with its code.

Until then production used Supabase's default sign-in email. Its PKCE link works only in the browser that asked for it, so a link opened on a phone or another computer fails, and the login page says so. The app already accepts the device-independent `token_hash` link (`app/auth/callback/route.ts`): a GET only shows `/auth/callback`'s confirm page, and only its same-origin POST signs in, so mail scanners cannot use up the link. Since the pre-pilot phase 4 change, the callback also reads an invitation from the link's `next` value, so an invitation opened on another device still joins the workspace.

**The change, in Supabase `rebatehq-production` → Authentication → Emails → Templates**, for both **Magic link** and **Confirm signup** (custom SMTP is on, so both can be edited):

```html
<h2>Sign in to RebateHQ</h2>
<p>Your sign-in code is <strong style="font-size:1.4em;letter-spacing:0.12em">{{ .Token }}</strong></p>
<p>Type it on the page where you asked to sign in. Or use this link on the device you want to sign in on:</p>
<p><a href="{{ .SiteURL }}/auth/callback?token_hash={{ .TokenHash }}&type=email&next={{ .RedirectTo }}">Sign in to RebateHQ</a></p>
<p>The code and the link work once and expire in an hour. Nobody at RebateHQ will ever ask you for the code.</p>
<p>If you did not ask to sign in, you can ignore this email.</p>
```

Subject for both: "Your RebateHQ sign-in code". Also set Authentication → Providers → Email → **Email OTP length** to 6 (expiry stays 3600 seconds), and check Authentication → Rate Limits → **Token verifications**: keep it at 30 per 5 minutes for each IP address, or lower (SECURITY_REVIEW.md R35). The Site URL must stay `https://app.rebatehq.app`. Apply this **before** the release with PR 2.2: today's app already accepts the link, and the new sign-in page asks for the code. The same text is `supabase/templates/sign-in.html`, which the local stack and CI use. **Check after the change:** sign in on one device with the code read on another; request a link, open it on a second device, choose the confirm button and land on Home; then do the same from an invitation (pre-pilot phase 4, the hosted rehearsal). To roll back, choose "Reset to default" on both templates and set the code length to 8.

**Staging (`rebatehq-staging`) serves the same pages, so it needs the same change**, with its Site URL kept at `https://staging.rebatehq.app`. If the project does not allow template edits (Supabase asks for custom SMTP), its email keeps the default link, which works in the browser that asked for it, and has no code: a known gap for staging only.

## Not done yet

- **Backups and pausing:** the Free plan has no managed backups or point-in-time recovery and pauses a project after a week without activity. Move to Pro before the first pilot customer.
- **Hosted Restore Drill:** it needs a disposable hosted source and a fresh hosted target. The Free plan allows two projects, both now in use (staging and production), and production must not be used as either. It stays unrun.
- **Pro plans:** Vercel Pro (Hobby is for non-commercial use) and Supabase Pro, before the first pilot customer.
