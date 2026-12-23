# Migration rules

Applied migrations are immutable. The passing Phase 1 baseline is recorded in [`migrations.lock`](./migrations.lock) from [MarginDesk CI #14](https://github.com/Adityapawar5105/rebatehq/actions/runs/40137557258) on 2026-10-24. Add schema changes in a new, timestamped SQL migration. Never edit a locked migration. When a new migration has passed CI and the user-run Restore Drill, add its SHA-256 to `migrations.lock` and advance `appliedThrough` in a follow-up change.

Every new application table must:

- include `tenant_id uuid` (nullable only when its data model requires it);
- enable and force row-level security, with policies scoped to the intended roles and tenant;
- be included in the explicit table list used for RLS and audit triggers;
- receive the `audit_row_change` trigger unless it is the append-only `audit_log` table itself;
- have a valid tenant fixture in `supabase/tests/phase1_rls.sql`. The pgTAP harness enumerates every application table in `public`, fails if a fixture is missing, and runs own-tenant positive controls and cross-tenant isolation checks against that set.

Every new function must be created with a pinned `search_path` if it is `SECURITY DEFINER`, followed by an explicit `REVOKE ALL ON FUNCTION ... FROM PUBLIC`. Add only the required role grants with an explicit grantee list; never grant EXECUTE to `PUBLIC`. In the same change, update the single checked-in registry [`config/function-acl-allowlist.sql`](./config/function-acl-allowlist.sql) with its schema-qualified signature (argument types, not argument names) and exact EXECUTE grantees. `$owner` resolves to the catalog owner; it does not hardcode the CI login. The registry covers every public function, including SECURITY INVOKER and trigger functions. The existing pgTAP checks consume this registry and reject unknown or missing functions, unexpected owners, extra or missing grantees, and non-owner EXECUTE grant options. Do not add a second function allowlist to a restore script or test. Keep function default EXECUTE privileges restricted.

Never replay historical migrations over a restored schema. The schema dump already contains the complete migrated definition and intended grants; an old migration's grant list cannot account for functions added later. Use only the restore procedure's platform-grant cleanup, which revokes platform access and preserves the dump's application grants. Source and restored function ACLs must remain exactly equal.

Never GRANT or REVOKE privileges on Supabase-managed `auth`, `storage`, or `extensions` objects. Use a narrowly scoped function in an application-owned schema when the product needs a privileged operation.

Every pull request runs these gates:

- `pnpm check:migrations-lock` checks the SHA-256 of each applied migration;
- `pnpm check:schema` checks duplicate objects, tenant columns, RLS, audit coverage, and the owner/manager-only audit read policy;
- `pnpm test` checks service-role usage and migration/test structure;
- CI applies all migrations with warning capture and fails on ineffective GRANT/REVOKE warnings;
- `pnpm test:db` runs the full pgTAP tenant-isolation, role, audit, and append-only suite against every application table.

Keep every database assertion non-vacuous: provide valid positive fixtures and assert expected RLS failures are policy violations rather than missing table privileges. Do not delete or relax checks to obtain a passing run.

## 5B global security metadata exception

The explicitly reviewed owner-only table rebatehq_private.actor_key has a nullable tenant_id constrained to NULL (global issuer material), forced RLS, zero app/platform privileges, and redacted operation-only audit coverage. No new private/global table is accepted by the schema lint without a new review. The private login_budget sequence has no app privileges and deliberately survives rollback. Include both in restore scope/inventory and compare key fingerprints (never values), counter state, owner, RLS and full ACLs. The public tenant-table minimum is now 42. Neither object stores customer business data. Public functions still require the single exact function ACL registry. Legitimate CREATE OR REPLACE across different NEW migrations is allowed; duplicate definitions within a migration and non-replacement duplicates still fail.


## Current inventory after 7A (pending evidence)

> **21 Nov 2026 (roadmap 13.6):** historical heading. The 7A migration has been locked since 5 November 2026 (CI #82, Restore Drill #19), and later migrations up to 8R and the operator subscriptions view are locked too: 14 applied, 0 pending. The "must not be locked until" paragraph below describes the state before that evidence.

The public tenant-table minimum is **24**, superseding the historical 42/20
counts above. The four append-only relay tables have explicit dependency-ordered
fixtures in `supabase/tests/chunk7a_relay.sql`, included by the shared SQL loader;
152 fresh / 155 restore-mode checks are required, with planned == ran. They have
positive SELECT/INSERT controls, real cross-tenant RLS denials, exact ACLs,
platform-role denials, no-context isolation and metadata-only audit checks.
No app UPDATE/DELETE/TRUNCATE is permitted on them. Every new helper remains in
the one function ACL registry. The pending migration must not be locked until
both green CI and a **user-run** Restore Drill pass. Only pending lock entries
may change in this chunk; all ten applied SQL hashes remain frozen.

## 8D benchmark exception and inventory (locked 11 November 2026)

`20261111120000_chunk8d_benchmarks.sql` is **locked**. It passed [CI #146](https://github.com/Adityapawar5105/rebatehq/actions/runs/43059749723) on `63ba49c` and the user-run [Restore Drill #20](https://github.com/Adityapawar5105/rebatehq/actions/runs/43070833569) on `e7cb5fc`; 12 migrations are applied and 0 are pending.

**Tenant inventory.** The public tenant-table minimum is now **25**: `bench_consent` joins the 24. It is tested in `supabase/tests/chunk8d_bench.sql`, loaded by the shared SQL loader, which has its own fixtures and is excluded from the generic fixture graph like the licence and relay tables. Fresh runs plan **169** checks; restore runs plan **172**.

**Reviewed private exception.** The schema lint accepts exactly four new private tables, as listed in `scripts/check-schema.mjs` (`BENCH_PRIVATE`). Each must have:
- `tenant_id uuid CHECK(tenant_id IS NULL)`;
- RLS enabled and forced;
- `REVOKE ALL … FROM PUBLIC,anon,authenticated,service_role,rebatehq_app`;
- no grant and no trigger.

A row audit is deliberately absent: it would link a pseudonymous contribution to its sender.

**Functions.** The new functions are in the one function ACL registry. `bench_publish` is owner-only (no app grant).

## 8R inventory (locked 13 November 2026)

`20261113120000_chunk8r_retire_wave2.sql` is **locked**. It passed [CI #150](https://github.com/Adityapawar5105/rebatehq/actions/runs/43453893489) on `436459c` and the user-run [Restore Drill #21](https://github.com/Adityapawar5105/rebatehq/actions/runs/43467938552) on `7683d7b`; 13 migrations are applied and 0 are pending.

**Tenant inventory.** The public tenant-table minimum is now **13**, superseding the 25 above. The 5B check counts exactly 13 and asserts that `quote` and `fx_rate` are gone. The restore tooling and the repeatability check use the same minimum:
- `verify-restore-equivalence.mjs`;
- `inspect-restore-dump.mjs`;
- `test-db-repeatability.ts`;
- `tests/helpers/database.ts`.

**pgTAP.** Fresh runs plan **136** checks; restore runs plan **139**. The 33 removed checks tested only the dropped tables:
- ACLs, positive controls and constraint checks for `fx_rate`, `rebate_tier`, `rebate_entry`, `quote_share_link` and `approval_rule`;
- the server self-approval check on `approval`.

Two checks were rewritten for tables that remain:
- the no-context check now covers every readable public tenant table;
- the manager-governance check now covers `invite`.

**Fixture graph.** The generic graph keeps four tables: `tenant`, `membership`, `invite` and `audit_log`. The licence, relay and benchmark-consent tables keep their own fixtures in the 5B, 7A and 8D include files.

## Operator subscriptions (locked, 15 November 2026)

`20261114120000_operator_subscriptions.sql` adds `workspace_licence.plan_type` (`pilot`/`paid`, default `pilot`), the read-only view `rebatehq_private.subscriptions` and the SECURITY INVOKER function `rebatehq_private.set_subscription(text,text,text,timestamptz)`. No table is added, so the tenant-table minimum stays **13**. The view and function are revoked from `PUBLIC, anon, authenticated, service_role, rebatehq_app`, and the private schema's USAGE was already revoked from those roles; the public function ACL registry does not cover the private schema. pgTAP now plans **139** fresh and **142** restore checks (three new checks in `chunk5b_control.sql`: the pilot default, the closed ACLs, and a real `set_subscription` call that is then undone). The restore licence hash includes `plan_type`. A rolled-back dry run on `rebatehq-staging` succeeded on 14 November 2026. After [CI #158](https://github.com/Adityapawar5105/rebatehq/actions) passed on PR #1, the migration was applied to `rebatehq-staging` the same day, recorded as version `20261114120000` (14 migrations there); the view and function were checked closed to every API role. It is now **locked**: [CI #160](https://github.com/Adityapawar5105/rebatehq/actions/runs/43623569198) and [Restore Drill #22](https://github.com/Adityapawar5105/rebatehq/actions/runs/43623613500) (local target, started at the user's request) passed on `ceea3af`, and [CI #161](https://github.com/Adityapawar5105/rebatehq/actions/runs/43623806190) passed on `4ad0960`; 14 migrations are applied and 0 are pending.

## Team sharing S2 inventory (locked 25 November 2026)

`20261125120000_sharing_s2_packs.sql` is **locked**: 15 applied, 0 pending.
- **CI:** it passed [CI #229](https://github.com/Adityapawar5105/rebatehq/actions/runs/45457625300) on `05dd35e`.
- **Restore Drills:** the user-run [Restore Drill #23](https://github.com/Adityapawar5105/rebatehq/actions/runs/45539740448) and [#24](https://github.com/Adityapawar5105/rebatehq/actions/runs/45539767088) (local target) passed on `075ded4`. Both ran 152 restore-mode checks, and the relay content hashes matched, including `relay_pack_wrap` (12 rows) and `relay_pack_version` (1 row).

- **New tenant tables:** `relay_pack_wrap` and `relay_pack_version` take the public tenant tables to 15.
  - Like the 7A relay tables, they are excluded from the generic fixture graph.
  - They are tested in `supabase/tests/sharing_s2.sql`.
- **pgTAP:** fresh runs plan **149** checks and restore runs plan **152**.
- **New function:** `relay_pack_reader(uuid,text)`, SECURITY DEFINER, executable by `rebatehq_app` only, is in the ACL registry.
- **Replaced functions:** `relay_check_insert()` and `audit_row_change()` are replaced in full. The two new tables are audited as metadata only.
- **Restore Drill:** the seed writes a format 2 epoch, pack wraps and a pack version, and equivalence now compares six relay tables.

## Team sharing S3 storage (locked 25 November 2026)

`20261126120000_sharing_s3_storage.sql` is **locked**: 16 applied, 0 pending.
- **CI:** it passed [CI #241](https://github.com/Adityapawar5105/rebatehq/actions/runs/45552277036) on `3208d65` and [CI #242](https://github.com/Adityapawar5105/rebatehq/actions/runs/45555188761) on `c36bda4`, including the authenticated relay gate against real Supabase Storage.
- **Restore Drill:** the user-run [Restore Drill #25](https://github.com/Adityapawar5105/rebatehq/actions/runs/45557077582) (local target) passed on `c36bda4`.
  - It dumped `public,rebatehq_private,rebatehq_storage`, re-applied the bucket and policies with `scripts/restore-storage-objects.sql`, and matched the ACLs of 25 functions.
  - It ran the 155-check restore plan twice with unchanged row counts; S3 checks 153 to 155 passed in restore mode.

- **New schema `rebatehq_storage`.** It holds one function, `relay_storage_allowed(text,boolean)`: SECURITY DEFINER, `search_path=public, pg_temp`, with USAGE and EXECUTE for `authenticated` only.
  - It is outside the public function ACL registry on purpose: that registry forbids `authenticated` grants, and the Data API does not expose this schema.
  - pgTAP S3 check 1 proves it is the only object there, with those ACLs.
- **Storage.** The private `relay-packs` bucket and two `storage.objects` policies (read, insert). No GRANT or REVOKE is made on the managed `storage` schema.
- **No new tenant table.** The minimum stays **15**.
- **pgTAP.** Fresh runs plan **152** checks and restore runs plan **155** (`supabase/tests/sharing_s3.sql`).
- **Restore.**
  - The dump allowlist is `public,rebatehq_private,rebatehq_storage`.
  - Equivalence compares three schema ACLs and the `rebatehq_storage` function ACLs.
  - The drill re-applies the bucket and policies with `scripts/restore-storage-objects.sql` before pgTAP.
- **CI and the drill start `storage-api`.**

## Team sharing S4 doorbell (locked 25 November 2026)

`20261127120000_sharing_s4_doorbell.sql` is **locked**: 17 applied, 0 pending.
- **CI:** [CI #257](https://github.com/Adityapawar5105/rebatehq/actions/runs/45646205080) passed on `3a3364d`, where the authenticated relay gate proved a Realtime ring against real Supabase (11 s, 5 rings). [CI #258](https://github.com/Adityapawar5105/rebatehq/actions/runs/45649270101) passed on `main` at `853628d`.
- **Hosted dry run:** S2, S3 and S4 together, rolled back by a final raised error, succeeded on `rebatehq-staging` and left it unchanged.
- **Restore Drill:** the user-run [Restore Drill #27](https://github.com/Adityapawar5105/rebatehq/actions/runs/45652954657) (local target) passed on `853628d`. It re-applied the Realtime policy and ran the 158-check restore plan twice; S4 checks 156 to 158 passed in restore mode.
- **`public.relay_pack_doorbell()`.** An AFTER INSERT trigger on `relay_pack_version`: SECURITY DEFINER, executable by its owner only (ACL registry). It swallows every error.
- **`rebatehq_storage.relay_channel_allowed(text)`.** Executable by `authenticated` only, beside the Storage rule. S3 pgTAP check 1 now expects both functions.
- **Policy.** One SELECT policy on `realtime.messages`, created only where that table exists. No GRANT or REVOKE is made on the managed `realtime` schema.
- **pgTAP.** Fresh runs plan **155** checks and restore runs plan **158** (`supabase/tests/sharing_s4.sql`).
- **Restore.** `scripts/restore-storage-objects.sql` re-applies the Realtime policy.

## Review R2 relay quotas (locked 28 November 2026)

`20261129120000_review_r2_relay_quotas.sql` is **locked**: 19 applied, 0 pending.
- **CI:** [CI #291](https://github.com/Adityapawar5105/rebatehq/actions/runs/46054705568) passed on `78b75e5` (PR #53) with four new pgTAP checks (160 fresh) and the relay-off pass; [CI #292](https://github.com/Adityapawar5105/rebatehq/actions/runs/46059293393) passed on `main` at `31987d4`.
- **Restore Drill:** the user-run [Restore Drill #29](https://github.com/Adityapawar5105/rebatehq/actions/runs/46061068895) (local target) passed on `31987d4` with `1..163` restore-mode checks.
- **What it changes:** `public.relay_check_insert()` only, from the S2 body. A device that does not publish under the signed grid may send 20 events a minute and 2,000 a day (publishers 60 a minute); the 1,000 device-key limit counts only keys of active devices, with a lifetime bound of 10,000. Same SECURITY DEFINER, `search_path` and grants.
- **Staging:** applied on 28 Nov 2026 with `supabase db push` after a dry run. Read-only checks found both changes in the function, SECURITY DEFINER with `search_path=public, pg_temp`, no EXECUTE for anon, authenticated, service_role or rebatehq_app, and its 6 triggers. The security advisor showed nothing new.

## Review R3 tenant purge (locked 28 November 2026)

`20261130120000_r3_tenant_purge.sql` is **locked**: 20 applied, 0 pending.
- **CI:** [CI #304](https://github.com/Adityapawar5105/rebatehq/actions/runs/46150659264) passed on `532cd0b` (PR #58) with the four new pgTAP checks (164 fresh); [CI #305](https://github.com/Adityapawar5105/rebatehq/actions/runs/46155910493) passed on `main` at `db1a1d6`.
- **Restore Drill:** the user-run [Restore Drill #30](https://github.com/Adityapawar5105/rebatehq/actions/runs/46158386268) (local target) passed on `db1a1d6` with `1..167` restore-mode checks twice, as role `postgres` without SUPERUSER and with BYPASSRLS (the hosted shape).
- **Staging:** applied on 28 Nov 2026 with `supabase db push` after a dry run listing only it. Read-only checks: SECURITY INVOKER, `search_path=public, pg_temp`, no EXECUTE for anon, authenticated, service_role or rebatehq_app; no workspace is due. The security advisor showed nothing new.
- **What it adds:** `rebatehq_private.purge_deleted_tenant(uuid, interval DEFAULT '30 days')`, SECURITY INVOKER with `search_path = public, pg_temp`. It refuses a caller without SUPERUSER or BYPASSRLS, a window under 30 days, and a workspace that is live or was deleted less than the window ago. It deletes the workspace's rows from the 13 child tables, children first, then the tenant row, and returns the count per table. The audit log keeps its rows.
- **Grants:** revoked from `PUBLIC, anon, authenticated, service_role, rebatehq_app`; the private schema's USAGE was already closed to them. No table, policy or public function changes, so the tenant-table minimum stays 15.
- **pgTAP:** four checks at the end of `supabase/tests/sharing_s4.sql` (closed ACL; the three refusals; a real purge of relay tenant B leaving zero rows in 14 tables with its audit rows kept; tenant A unchanged). Plans: **164** fresh, **167** restore.
- **Storage:** chunks cannot be deleted from SQL. `scripts/purge-deleted-tenants.ts` deletes the workspace's `relay-packs/<tenant>/` objects through the Storage API first, and calls the function only once none are left.

## Stress test F10 pack compaction (locked 16 December 2026)

`20261216120000_stress_f10_pack_compaction.sql` is **locked**: 21 applied, 0 pending.
- **CI:** [CI #493](https://github.com/Adityapawar5105/rebatehq/actions/runs/49626133792) passed on `d52ffd7` (PR #130) with the three new pgTAP checks (167 fresh, twice); [CI #494](https://github.com/Adityapawar5105/rebatehq/actions/runs/49630377378) passed on `main` at `49bea6f`.
- **Restore Drill:** [Restore Drill #31](https://github.com/Adityapawar5105/rebatehq/actions/runs/49749737877) (local target, started at the owner's request on 16 Dec 2026) passed on `main` at `0803bbf` with `1..170` restore-mode checks twice; application and per-tenant row counts (15 tenant tables) and the restore sentinel matched the source.
- **Staging:** applied on 16 Dec 2026 through the Supabase connector (no CLI or admin URL in that session): a dry run that rolled itself back, then the locked file's text in one transaction that also recorded version `20261216120000` in `supabase_migrations.schema_migrations`. Read-only checks: 21 migrations recorded; the function body's md5 equals the locked file's; SECURITY DEFINER with `search_path=public, pg_temp`, owner `postgres`; EXECUTE for `rebatehq_app` only (not anon, authenticated or service_role); the security advisor showed nothing new.
- **Production:** applied on 16 Dec 2026 the same way, at the owner's instruction: read-only checks first (20 migrations through `20261130120000`, no compaction function), a dry run that rolled itself back (function body md5 equal to the locked file's), then the apply. Read-only checks: 21 migrations recorded; the function body's md5 equals the locked file's; SECURITY DEFINER with `search_path=public, pg_temp`, owner `postgres`; EXECUTE for `rebatehq_app` only; the 36 stored pack versions untouched; the security advisor showed nothing new; `/api/health` 200 and `/api/relay` 401 signed out. Sharing is on in production, so a publisher's device now compacts after each snapshot; the chunks of removed versions stay in Storage until the operator runs `scripts/purge-compacted-pack-chunks.ts` (a dry run by default).
- **What it adds:** `public.relay_pack_compact(uuid, uuid, text, bigint)`, SECURITY DEFINER with `search_path = public, pg_temp`, EXECUTE for `rebatehq_app` only (listed in `config/function-acl-allowlist.sql`). The caller must pass `relay_allowed`, be a publisher under the latest signed grid (Owner, Pricing Owner or the named Pricing Owner) and name their own active device holding the pack in the latest epoch. The kept version must be a snapshot signed under the latest epoch. It deletes that pack's versions below the kept one, under the same advisory lock as `relay_check_insert`, and writes one audit row through `append_control_audit` (`relay_pack_version.compact`: pack, kept version, rows removed).
- **No table, policy or table grant changes.** The quota trigger is unchanged: its counts now cover only the versions that remain.
- **pgTAP:** three checks in `supabase/tests/sharing_compact.sql` (pinned definer and closed ACL; a Sales Rep, another person's device, a delta, a missing version and another workspace refused with nothing removed; the grid Owner keeps only the newest book snapshot, cost untouched, one audit row). Plans: **167** fresh, **170** restore.
- **Storage:** the chunks of removed versions stay in `relay-packs`, unreadable because the read rule needs the version row. `scripts/purge-compacted-pack-chunks.ts` (operator, dry run by default, `CONFIRM_CHUNK_PURGE=YES` with `--apply`) deletes them through the Storage API.
- **Before the migration is applied** (on a database that does not have it, such as a fresh local stack before `supabase db reset`), the relay answers a compaction with "nothing removed" and the app keeps working as before.

## Sharing programme PR 1.2 member labels (locked 22 December 2026)

`20261222120000_member_labels.sql` is **locked**, together with the PR 1.5 migration below: 23 applied, 0 pending.
- **CI:** the full run on `9266cf3` (PR #187) and [the run on `main`](https://github.com/Adityapawar5105/rebatehq/actions/runs/51039621723) at `836f200` passed with 176 fresh pgTAP checks, twice.
- **Restore Drill:** the user-run [Restore Drill #32](https://github.com/Adityapawar5105/rebatehq/actions/runs/51057508080) (local target) passed on `836f200` with `1..179` restore-mode checks twice; application and per-tenant row counts (15 tenant tables) and the restore sentinel matched the source.
- **Staging:** both applied on 22 Dec 2026 through the Supabase connector at the owner's instruction: read-only checks (21 migrations), a dry run that rolled itself back, then one transaction that also recorded both versions. `relay_check_insert` was made from the function already there with its single condition changed; the transaction would have failed unless all six function bodies had the md5 of the locked files. Read-only checks after it: 23 migrations recorded; owner `postgres`; EXECUTE for `rebatehq_app` only (none for the trigger function); row counts unchanged; no account in two live workspaces; the security advisor showed nothing about the new parts.
- **Production:** both applied on 22 Dec 2026 the same way at the owner's instruction, after the same dry run. Read-only checks: 23 migrations recorded; the six functions, their owner and their EXECUTE rights as on staging; row counts unchanged (8 key versions, 7 events, 7 pack versions); the security advisor showed nothing about the new parts; `/api/health` 200, `/api/relay` 401 signed out.
- **What it adds:** `invite.rebatehq_role` and `membership.rebatehq_role_hint` (a role name, six values, never Owner) and `membership.display_name` (trimmed, 1 to 120 characters, for PR 1.5, in the same migration so one Restore Drill covers both). `accept_tenant_invite` is replaced with the 5B body plus the label. New `public.set_own_display_name(uuid, text)`: SECURITY DEFINER with `search_path = public, pg_temp`, EXECUTE for `rebatehq_app` only, writes the caller's own active row.
- **No table or policy changes.** A member reads only their own membership row, an Owner reads the workspace's, and only an Owner updates one, so a label is readable and changeable by the same people as the workspace access beside it.
- **pgTAP:** five checks in `supabase/tests/member_labels.sql` (pinned definers and closed ACL; refused values; a member's own row and name only; the Owner's reads and changes, own workspace only; the label copied on acceptance, new and existing row). Plans: **172** fresh, **175** restore.
- **Before it is applied** the app works without the columns (`lib/member-labels.ts` asks first): invitations store no role, the inviting browser remembers it as before, and people join as Sales Reps. Once it is applied everywhere, the browser memory in `lib/invite-roles.ts` can be removed.

## Sharing programme PR 1.5 waiting devices (locked 22 December 2026)

`20261223120000_waiting_devices.sql` is **locked** on the evidence of the section above.
- **What it changes:** the insert policy of `relay_device_key` accepts the caller's own device while it is `pending`, and `relay_check_insert` treats that device like an approved one, so the workspace lock, the receive time and every quota apply. The function is the one from `20261129120000` with that single condition changed. Epochs, events and packs still need an approved device, and `relay_directory` still lists approved devices only.
- **What it adds:** `public.workspace_owner_names(uuid)` (a member reads the names of their own workspace's Owners) and `public.waiting_device_notice(uuid, uuid)` (who to email when the caller's own device has just started to wait; at most one answer a day for each person). `public.forget_unused_device_keys(uuid, uuid)` deletes the sharing keys of a removed person's computers that no signed team list names (Owner only, never for an active member, under the workspace lock), so that declining someone frees their seat. All three are SECURITY DEFINER with `search_path = public, pg_temp`, EXECUTE for `rebatehq_app` only.
- **pgTAP:** four checks in `supabase/tests/waiting_devices.sql`. Plans: **176** fresh, **179** restore.
- **Before it is applied** the app works (`tests/device-approve-window.test.ts` runs it without this migration and without both): a waiting computer registers its key right after the approval; with the device code check on, the Owner approves on Home and then types the code in Settings › Sharing; no Owner name is shown, no email is sent, and a declined person who set up a vault keeps their seat.

## Sharing programme PR 2.1 one workspace per account (locked 22 December 2026)

`20261224120000_one_workspace.sql` is **locked**: 24 applied, 0 pending.
- **CI:** the full run on `75ebf9c` (PR #189) and [the run on `main`](https://github.com/Adityapawar5105/rebatehq/actions/runs/51082620013) at `d8d87ac` passed with 180 fresh pgTAP checks, twice, and the race on a real Postgres.
- **Restore Drill:** [Restore Drill #33](https://github.com/Adityapawar5105/rebatehq/actions/runs/51107884742) (local target; since 22 Dec 2026 the owner lets Claude Code dispatch local drills) passed on `92d4cdd` with `1..183` restore-mode checks twice; application and per-tenant row counts (15 tenant tables) and the restore sentinel matched the source.
- **Staging and production:** applied on 22 Dec 2026 through the Supabase connector at the owner's instruction, staging first. On each: read-only checks (23 migrations, the same `accept_tenant_invite`), a dry run that undid itself and in which a second live workspace was refused with `RB001`, then one transaction that would have failed unless the three function bodies had the md5 of the locked file. Read-only checks: 24 migrations recorded; EXECUTE on `accept_tenant_invite` only for `rebatehq_app` and on the two trigger functions for their owner only; row counts unchanged; the security advisor showed nothing new; `/api/health` 200, `/api/relay` 401 signed out. The production account in two live workspaces keeps both.
- **What it adds:** two triggers and their functions. `membership_one_live_workspace` (AFTER INSERT or UPDATE of status, person or workspace, for an active row) and `tenant_one_live_workspace` (AFTER a deleted workspace is brought back) take a per-person advisory lock and refuse a second active membership in a live workspace with SQLSTATE `RB001`. Both functions are SECURITY DEFINER with `search_path = public, pg_temp`, EXECUTE for their owner only. The triggers are AFTER, so row-level security answers first.
- **What it changes:** `accept_tenant_invite`, only for a person the workspace already knows (found by account, not by email): an active member is refused; so is an invitation sent before their last removal (the `membership.removed` audit row); any computer that a removal under an expired licence left approved is revoked; and a seat they still hold, because a computer of theirs shared data, is kept instead of failing.
- **Existing rows** are neither checked nor changed. Production had one account in two live workspaces on 22 Dec 2026. Before applying it to a hosted database, count the accounts in more than one live workspace: `SELECT count(*) FROM (SELECT m.user_id FROM public.membership m JOIN public.tenant t USING(tenant_id) WHERE m.status='active' AND t.deleted_at IS NULL GROUP BY 1 HAVING count(*)>1) x`. Such an account keeps both; it only cannot gain a third.
- **No table, policy or grant changes.**
- **pgTAP:** four checks in `supabase/tests/one_workspace.sql`. Plans: **180** fresh, **183** restore. Requests at the same moment need several connections: `scripts/test-one-workspace.ts`, in the database CI job.
- **Before it is applied** the app works: "Create workspace" checks first, without the guarantee, and a removed person who still holds a seat cannot be invited again yet (they are told to wait).

## Sharing programme PR 4.1 vault copies (locked 23 December 2026)

`20261226120000_vault_sync.sql` is **locked**: 25 applied, 0 pending. It was merged with PR #199 and changed by PR #200 while it was still pending and on no hosted database (a request could pass for the person's approved computer by naming it). The routes that read it are off, and no page calls them. A local stack that applied the first version needs `supabase db reset`.
- **CI:** the full run on `ac47650` (PR #200) and [the run on `main`](https://github.com/Adityapawar5105/rebatehq/actions/runs/51375776929) at `ba1ece4` passed with 186 fresh pgTAP checks, twice, the race on a real Postgres, the round trip through the real Storage service and the check of the routes with two browsers.
- **Restore Drill:** [Restore Drill #35](https://github.com/Adityapawar5105/rebatehq/actions/runs/51376127251) (local target, dispatched by Claude Code) passed on `ba1ece4` with `1..189` restore-mode checks twice; application and per-tenant row counts (20 tenant tables), the vault copy hashes and the restore sentinel matched the source. Drill #34 covered the version before.
- **Staging and production:** applied on 24 Dec 2026 (India time) through the Supabase connector at the owner's instruction, staging first. On each: read-only checks (24 migrations, the two functions to replace as expected), then one transaction. In it the database compared the SHA-256 of the text it received with the locked hash, ran it once and undid that, ran it again, and would have failed unless the 14 functions and the audit trigger's function had the md5 of the locked file and no existing row count had changed; it also recorded version `20261226120000`. The statement was rehearsed on a local database first, where one changed word was refused. Read-only checks after: 25 migrations; row security forced on the five tables; the app role reads only versions and heads; no new function is open to `anon` or `service_role`; the private bucket with its size limit, 5 policies, 8 triggers; `/api/health` 200, `/api/vault-sync/head` 404 (still off). The security advisor lists the three tables without a policy, which is intended: no role may read them.
- **Which computer asks (PR 4.2):** `vault_sync_device` holds a hash of the secret each browser keeps in a cookie, and `vault_sync_session` the computer each Supabase sign-in was made on. `vault_sync_bind` writes both, `vault_sync_here` asks. They read `auth.sessions`, so a sign-in that ended counts for nothing.
- **New tenant tables:** `vault_sync_version` (one row for each upload or saved copy: size, order, a hash, which key half), `vault_sync_head` (the newest copy) and `vault_sync_share` (the server's half of the key), with the two above. They take the public tenant tables to **20**. Forced RLS; the app role may only read a person's own versions and head; no role may touch the other three. All five are in the audit function's list of tables logged by id only.
- **New functions** (SECURITY DEFINER, `search_path = public, pg_temp`), EXECUTE for `rebatehq_app` only: `vault_sync_bind`, `vault_sync_here`, `vault_sync_ready`, `vault_sync_begin`, `vault_sync_advance`, `vault_sync_share_for`, `vault_sync_drop`, `vault_sync_tidy`. For their owner only: `vault_sync_lock`, `vault_sync_new_share` and the trigger functions `vault_sync_device_lost` and `vault_sync_member_left`. For `authenticated` only: `rebatehq_storage.vault_sync_allowed`.
- **New triggers on existing tables:** on `licence_device` (a computer that was approved is revoked or deleted: a new key half) and on `membership` (a person is no longer active: all their rows here are deleted).
- **Changed functions:** `audit_row_change` and `rebatehq_private.purge_deleted_tenant`, each only by the five new tables in its list.
- **Storage:** the private `vault-sync` bucket (1,048,604 bytes for each piece, octet-stream only) and three policies on `storage.objects` (read, insert, delete; none for update). No GRANT or REVOKE on the managed `storage` schema. `scripts/restore-storage-objects.sql` puts them back after a restore.
- **pgTAP:** six checks in `supabase/tests/vault_sync.sql`. Plans: **186** fresh, **189** restore. The database CI job also runs `scripts/test-vault-sync-race.ts` and, through the real Storage service, `scripts/test-vault-sync-storage.ts`.
- **Clean-up:** a person's own computer deletes the pieces of replaced copies. `scripts/purge-vault-sync-chunks.ts` (operator, dry run by default, `CONFIRM_VAULT_COPY_PURGE=YES` with `--apply`) deletes what no computer can: the pieces of people who left and of copies replaced more than a week ago. `scripts/purge-deleted-tenants.ts` covers both buckets.
