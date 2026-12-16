# Stress test plan, Phase 2: verification

15 Dec 2026. Built by Claude Code after Phase 1 merged (PR #129, `main` green in CI #492 and deploy smoke test #70). The owner asked for each phase to be merged once its CI passes. Blueprint section 22, item 51.

## What Phase 2 covers

| Item | Change | Where |
| --- | --- | --- |
| F10 | After a snapshot, the publisher's device removes the pack's older versions on the server; a device whose last applied version was removed starts again from the snapshot; an operator script deletes the removed versions' chunks | `supabase/migrations/20261216120000_stress_f10_pack_compaction.sql` (pending), `lib/relay/store.ts`, `lib/relay/protocol.ts`, `lib/relay/session.ts`, `lib/vault/service.ts`, `scripts/purge-compacted-pack-chunks.ts` |
| F13 | A PDF, workbook, archive or image renamed to .csv or .txt is refused by its format; other binary data is refused as binary | `lib/studio/text.ts` (`binaryFormat`), `lib/studio/studio.ts` |
| F14 | "× quantity", "% of list" and "share of list" are offered only for number columns (at least 90% of the filled sample cells are numbers), plus the column already chosen | `lib/studio/studio.ts` (`numericColumns`), `components/local/ImportStudio.tsx` |
| F15 | Withdrawn currencies (HRK, CUC, SLL, ZWL, ANG) and the non-cash "X" units are not offered; a workspace already set to one keeps importing in it and still sees it in the picker | `lib/vault/currency.ts` (`CURRENCIES`, `STORED_CURRENCIES`, `currencyChoices`) |
| F16 | Inv #, Inv Dt, Ext Amt, Disc, Frt and similar abbreviations map without manual choices | `lib/studio/mapper.ts` |
| F17 | `Notice` and field errors render worker messages, so their hidden key characters never reach the screen or the clipboard | `components/ui/readable.ts`, `components/ui/ui.tsx` |
| F18 | Two money-path tests that matched source text now test behaviour; the two quote tests that mock `crypto.randomUUID` have a time limit | `tests/currency.test.ts`, `tests/spike.test.ts`, `tests/quotes.test.ts` |
| F20 | The README names Vercel and the current addresses; a pull request template and a test that keeps it | `README.md`, `.github/pull_request_template.md`, `tests/pr-template.test.js` |

## Decisions and limits

- **F10: what the limit counted.** The quota in `relay_check_insert` counts rows of `relay_pack_version`: 200,000 versions and 256 MB of encrypted manifests per workspace. Nothing ever deleted those rows, so both were lifetime limits. Compaction deletes rows, so the same trigger now counts what is left. The trigger itself is unchanged.
- **F10: when it runs.** Every snapshot is followed by a compaction of that pack: after a key rotation, the first publish, a week, 50 deltas, a change to more than a quarter of the pack, or Publish now with nothing changed. A failed compaction does not fail the publish; the next snapshot tries again.
- **F10: what is kept.** The kept version must be a snapshot signed under the latest epoch, so every device that holds the pack now can open it. Versions after it, and the head's hash chain, are untouched.
- **F10: receivers.** A device that last applied version 3 and finds version 7 next (a snapshot) starts again from it, as a new device would. A delta after a gap is refused, never applied to the wrong base. A gap never moves a device backwards: the page only returns versions after what it applied.
- **F10: older tabs.** A tab still running the build from before this change refuses the gap and stops syncing that pack until it reloads. The service worker is network-first for the page, so a reload picks up the new build.
- **F10: Storage.** Chunks cannot be deleted from SQL, and the app's own token has no delete right on the bucket. The chunks of removed versions stay encrypted and unreadable, because the read rule needs the version row. The operator deletes them with `scripts/purge-compacted-pack-chunks.ts`: dry run by default, and only chunks over an hour old in workspaces that are not deleted (deleted workspaces are the tenant purge's job).
- **F10: the migration is pending.** Staging and production compact nothing until the owner applies it (`supabase db push`). The relay answers a compaction on an unmigrated database with "nothing removed" (`to_regprocedure` check), so the app works before and after. Locking needs green CI and a user-run Restore Drill.
- **F15: stored codes.** The engine still accepts any two-decimal code as a workspace currency already stored (`STORED_CURRENCIES`). Only new choices use the trimmed list. Zero- and three-decimal currencies stay in Phase 3.
- **F17: the cause.** Worker messages carry their key and parameters as invisible Unicode tag characters until `say()` renders them. Many screens put a caught error straight into a notice. Rendering every string child of `Notice` and of a field error through `say()` fixes all of them at once; text without a message reference is unchanged.
- **F18: what stays as source checks.** The remaining tests that read source files are deliberate static guards that a behaviour test cannot prove: no network calls, logging or float parsing in the margin engine and Import Studio; no `fmt.money(`; UI wiring the browser gates also exercise. The quote test hang was not reproduced here: 5 runs on Node 22.23.5 and 3 on Node 24.22.1 (the version CI pins) all passed in about 7 seconds. The time limit turns any future hang into a named failure.

## Local checks (this machine)

- `pnpm typecheck`: passed.
- `tests/stress-phase2-import.test.ts`: 6 passed (F13 to F17).
- `tests/sharing-compaction.test.ts`: 4 passed. These use real relay sessions on the migrated schema in PGlite: a seat behind the snapshot and a new seat both start from it; refusals for a Sales Rep, another person's device, a delta, a missing version and an unmigrated database; a delta after a gap is refused; the operator query selects only the removed versions' chunks.
- `tests/pr-template.test.js`: 2 passed.
- Full `pnpm test`: 85 of 85 JavaScript and 580 of 580 TypeScript tests passed.
- `node scripts/check-migrations-lock.mjs`: 20 applied and 1 pending migration match the lock.
- Not run here: the pgTAP suite (three new checks in `supabase/tests/sharing_compact.sql`) needs CI's local Supabase stack; this machine has no Docker.

## CI

- PR #130 on `d52ffd7`: all five checks passed in [CI #493](https://github.com/Adityapawar5105/rebatehq/actions/runs/49626133792), including `verify`. The pgTAP suite applied the pending migration and ran `1..167` twice with the three F10 checks (165 to 167) passing; the relay gate passed 18 checks and the invitation gate 9.
- Merged at the owner's instruction to merge each green phase (`49bea6f`). `main` then passed [CI #494](https://github.com/Adityapawar5105/rebatehq/actions/runs/49630377378) and [deploy smoke test #71](https://github.com/Adityapawar5105/rebatehq/actions/runs/49630377468).
- [Restore Drill #31](https://github.com/Adityapawar5105/rebatehq/actions/runs/49749737877) (local target, started at the owner's request on 16 Dec 2026) passed on `main` at `0803bbf`: `1..170` restore-mode checks twice (the F10 checks are 168 to 170), with application and per-tenant row counts and the sentinel matching the source. The migration was then locked (21 applied, 0 pending).
- Staging: applied on 16 Dec 2026 through the Supabase connector (a rolled-back dry run first; 21 migrations recorded; function body md5 equal to the locked file's; EXECUTE for `rebatehq_app` only; security advisor nothing new).
- Production: applied on 16 Dec 2026 through the Supabase connector at the owner's instruction (read-only checks, a rolled-back dry run, then the apply; 21 migrations recorded; function body md5 equal to the locked file's; EXECUTE for `rebatehq_app` only; the 36 stored pack versions untouched; security advisor nothing new; `/api/health` 200).

## Phase 3: what each item needs before it can start

The plan's gate for Phase 3 is "a pilot runs 30 days of weekly imports without a support message", which has not happened. Each item also needs a decision or access that only the owner has:

| Item | Needs from the owner |
| --- | --- |
| First live connector (NetSuite or Prophet 21) | Which ERP the first pilot runs; a sandbox account and API credentials (NetSuite token-based auth or Prophet 21 API access); whether the connector runs in the browser (data stays local) or through a server (a change to blueprint decision D11 and the privacy gates). Blueprint section 22 defers connectors until a pilot asks. |
| Zero- and three-decimal currencies | Which currencies pilots need (JPY, KRW, KWD, BHD...). The engine stores cents everywhere, so this is a vault schema migration to a per-currency scale with golden-case re-validation, best done as its own planned chunk. |
| Single sign-on and a written security policy | Which identity providers (Google Workspace, Microsoft Entra, Okta); Supabase SSO needs a paid plan; the policy text is the owner's (`SECURITY_WHITEPAPER.md` and `SECURITY_REVIEW.md` are inputs, not a policy). The independent security review (R02, D16) is still owed. |
| Supplier claim submission and tracking | How claims are sent: email with the claim PDF and CSV attached, a supplier portal upload, or EDI; whether sending goes through RebateHQ's server (it would carry claim data) or stays a download the user sends. Tracking already exists (payments, settlement, exceptions). |
