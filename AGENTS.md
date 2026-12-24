# RebateHQ project direction

## Governing blueprint

Read `BLUEPRINT.md` before planning or implementing RebateHQ work. The user-approved **Blueprint v2.6** governs (v2.6, 10 Nov 2026: B2B buyer gap registry, section 22 item 28; two pre-8A fixes; item 29 records the 8R retirement; item 30 the 14 Nov 2026 user feedback pass: checklist off Home, Scale 2M lines, Leak Report redesign; item 31 the operator subscriptions view, migration locked after CI #160 and Restore Drill #22; item 32 the 15 Nov 2026 Home greeting and work tabs and the trimmed command palette; item 33 the 16 Nov 2026 interface polish: checkbox size, spacing, lock screen, sub-tab search, page-scoped errors; item 34 the 21 Nov 2026 Quote Desk completion, vault v22; item 35 the 22 Nov 2026 Phase 15 pull-forward, vault v23; item 36 the 23 Nov 2026 sidebar and shell redesign; item 38 the 24 Nov 2026 team sharing decisions and design, `SHARING_DESIGN.md`; item 39 the 26 Nov 2026 near-miss rebate tiers; item 37 the 22 Nov 2026 list prices of $499 / $999 / $1,999 a month, billed annually; item 45 the 14 Dec 2026 retirement of team chat; item 46 the 15 Dec 2026 simple sharing, part 1; item 47 automatic publishing, part 2a; item 48 joining with one Approve, part 2b; item 49 the 15 Dec 2026 stress test plan, Phase 0: automatic joining opt-in, remove member and cancel invite, import errors in view, the Playground keeps its sample; item 50 Phase 1: the Playground checks valid rows, currency refusals name what they found, the spreadsheet library vendored, unreviewed languages labelled; item 51 Phase 2: compaction of shared data packs (pending migration), import polish, behaviour tests, README and a pull request template; item 52 the 16 Dec 2026 QA retest, Phase 2: rows in another currency left out, range warnings, money columns only, short line headings; item 53 the 17 Dec 2026 stress test, Phase 0b: below-cost quote lines need approval, errors beside their button, the mapping check left to the person). Section 22 records its approved changes. v2.3 UX/quoting/pricing, v2.4 multi-currency/Firefox, and v2.5 selection aggregates/row notes/grid filter-sort work have been implemented only as the verified chunks below state; other roadmap items remain future work. Later explicit user instructions take precedence. Any blueprint edit must add a section 22 entry and be reported to the user.

`BLUEPRINT_EXECUTION_PLAN.md` sequences the work into repo chunks (4.0, 4A-4E,
5A-5B, 6A, 6R, 6B, 7A, 7U, 7B, 7V (7V-1, 7V-2, 7V-3), 7C (7C-1, 7C-2, 7C-3), 7D (7D-1, 7D-2), 7E-7F, 8A-8D, 8R, 9A) with a standard preamble and "Done when" criteria.
`ARCHITECTURE_TRANSITION.md` classifies every existing route, module and table
as control plane, logic to port to the browser, server path to retire, or legacy.

Key decisions:

- Target wholesale distributors with 50–300 employees.
- Use a hybrid local-first architecture: pricing, costs, invoices, rules,
  simulations and margin data stay on the user's device. The target engine is
  DuckDB-Wasm in a Web Worker, with encrypted OPFS persistence.
- Keep the cloud control plane limited to identity, licences/seats, public index
  data, app updates and a ciphertext-only collaboration relay. Supabase is not
  the target store for customer pricing data.
- Support Chrome and Edge as primary targets and Firefox (CI #108), persistent-storage requests, folder auto-backups where the native picker exists and
  an encrypted export fallback. Use decimal/integer money, streaming imports,
  versioned vault migrations and the blueprint's capacity/memory guardrails.
- Launch with local multi-file conversion/import and ERP-ready file exports.
  CRM connectors are deferred until pilots request them. Preview corrections and
  preserve issue/source tracking; never evaluate workbook formulas or macros.
- Require a named Pricing Owner and cap approvals at two levels (single-level
  Pricing Owner approval in Phase 1).
- No "data never leaves your device" claim until the CI privacy gate passes.
- Follow the exact tier limits, feature placement, roadmap and evidence rules in
  the full blueprint. Capacity/performance numbers and marketing promises are
  targets, not verified product capabilities.

## Product name

The product was renamed from MarginDesk to **RebateHQ** on 4 Nov 2026 (blueprint
section 22, items 13-14) because margindesk.ai already trades under that name.
The old name intentionally remains only in applied migrations (which still create
`margindesk_app`; migration `20261104120000_rename_app_role_to_rebatehq.sql`
renames it to `rebatehq_app`; locked in `migrations.lock` after CI #58 and Restore
Drill #14 passed on `251efef`), `schema.sql`, and past CI/restore
evidence lines. The GitHub repo is now `rebatehq`. Browser storage keys were renamed
with a carry-forward from the legacy keys; vaults saved before the rename stay in
the legacy OPFS folder `margindesk-vaults` (Chromium cannot rename OPFS directories)
and are opened in place. Do not edit applied migrations. `tests/brand-name.test.js`
fails if the old name appears outside those legacy bridges and past-evidence
records; add a file to its `LEGACY_FILES` only for a deliberate bridge.

## Existing implementation and task scope

The completed repository Phases 0–3 are the earlier backend foundation. The
blueprint's product-roadmap phases are a separate sequence; do not rename past
verification evidence or assume planned features already exist. The server's
business tables were dropped in 6R and 8R and the retired business routes answer
410, but team sharing stores encrypted copies of shared data in Supabase Storage
and the privacy gates do not yet read WebSocket frames: do not describe the
product as having achieved a "data never leaves your device" boundary (the
owner's decision D11).

### Current state (26 November 2026)

This section supersedes the dated orders in the chunk history below, such as "Do not start 7D", "Next chunk: …" and "Only 9A remains". Those orders are history.
- **Merged on `main`:** every chunk through 8R; roadmap phases 1 to 16 apart from the owner's items; team sharing S1 to S5b; near-miss tiers (blueprint item 39). The sidebar redesign (PR #24) merged on 23 Nov 2026.
- **Numbers:** local vault v30 / 72 tables (v30 on 25 Dec 2026: `shared_results`; v29 on 23 Dec 2026: `shared_edits`; v27 on 22 Dec 2026: `workspace_prefs`; v28 the same day: `products.cost_on_file`). Supabase has 25 locked migrations, 0 pending (the last one is `20261226120000_vault_sync.sql`, PR 4.1 and 4.2, locked on 23 Dec 2026 after Restore Drill #35 with `1..189`, applied to staging and production on 24 Dec 2026; before it `20261224120000_one_workspace.sql`, PR 2.1, locked on 22 Dec 2026 after Restore Drill #33 with `1..183` and applied to staging and production the same day) (`20261222120000_member_labels.sql` and `20261223120000_waiting_devices.sql`, PRs 1.2 and 1.5 of the sharing programme, locked on 22 Dec 2026 after Restore Drill #32 with `1..179`; applied to staging and production the same day) (the stress test F10 compaction migration locked on 16 Dec 2026 after CI #493 and #494 and Restore Drill #31; applied to staging and production on 16 Dec 2026), and 20 control-plane tables. pgTAP plans 186 fresh and 189 restore checks. Staging `rebatehq-staging` has 23 (the F10 compaction migration applied on 16 Dec 2026 through the Supabase connector, after a rolled-back dry run), with `RELAY_ENABLED` false.
- **Excluded by the owner:** payments (Phase 12) and the mobile app (9A / 15.5).
- **The open work list:** the 26 Nov full project review, kept in the owner's private notes and not in this public repo. R1 fixes are in progress.
- Work follows the owner's explicit instruction for each step.

Keep all applied migrations and their locked hashes unchanged. Follow
`MIGRATION_RULES.md`, preserve validated margin-engine golden cases and security
gates, and distinguish local checks from passing CI/restore evidence.

Do only the chunk the user's current prompt names; never start the next chunk on
your own. Chunks 4.0, 4A, 4B and 4C-1 are done and CI-verified (4C-1: CI #48,
`ea4e5b6`). 4C-2 (ERP mapper, resilient parser, Fix Later, health score,
Playground) is done and CI-verified (CI #51, `a9ca8f7`). 4D (decimal
pocket-margin engine, reconciliation, show-the-math, leak finder, Leak Report,
ROI v1, credits; vault schema v5) is done and CI-verified (CI #53, `6d21cf0`);
its leak finder reproduces `tests/fixtures/playground-manifest.json` exactly.
4E (guardrails, versioned rules, preview, owner approval, ERP export, encrypted backup/restore; vault v6) is done and CI-verified in [CI #55](https://github.com/Adityapawar5105/rebatehq/actions/runs/41814159704), commit `7fe3db8` (163 unit tests, 25 named authenticated privacy checks). Local timings and real ERP/picker limits are in `docs/evidence/CHUNK_4E_VERIFICATION.md`. 5A (item master cleanup with undo, cost basis comparison, 7-day setup checklist, ROI v1 on Home, seven local roles with worker-enforced cost hiding, named Pricing Owner at setup; vault v7) is CI-verified: **5A CI-verified** in [RebateHQ CI #59](https://github.com/Adityapawar5105/rebatehq/actions/runs/41854329390) on `632b24f`, [CI #60](https://github.com/Adityapawar5105/rebatehq/actions/runs/41855953059) on `7ec683e` (real-export evidence), and [CI #61](https://github.com/Adityapawar5105/rebatehq/actions/runs/41858525178) on `2fbb283` (merge-all and batch undo), 4 November 2026. Local-only measurements and unverified limits are in `docs/evidence/CHUNK_5A_VERIFICATION.md`. 5B (signed licences and tier caps, device revocation, legacy server business-data routes default-off, signed actor context, failed-login limits, private issuer key) is CI-verified in [RebateHQ CI #65](https://github.com/Adityapawar5105/rebatehq/actions/runs/41883249192) on `38911ee` with [Restore Drill #16](https://github.com/Adityapawar5105/rebatehq/actions/runs/41886437905) (local target), 4 November 2026; its migration `20261104160022_chunk5b_control_plane.sql` is locked. See `docs/evidence/CHUNK_5B_VERIFICATION.md`. `RETIREMENT_PROPOSAL.md` was approved with revisions on 5 November 2026 (blueprint section 22, item 15): wave 1 (21 tables) is chunk 6R after 6A, and wave 2 (12 tables) is chunk 8R after 8B. Drop tables only inside those chunks. 6A (pilot hardening with real files, 5 Nov 2026) is **CI-verified** in [CI #68](https://github.com/Adityapawar5105/rebatehq/actions/runs/41905416129) on `50263a5`; its follow-up (order-header joins, item-list cost, streamed XLSX sheets, localized headers, near-quota check; blueprint section 22, item 17) passed [CI #69](https://github.com/Adityapawar5105/rebatehq/actions/runs/41960988113) on `549b7fa`, and the 8 GB rerun's 1M memory fix passed [CI #70](https://github.com/Adityapawar5105/rebatehq/actions/runs/41965284570) on `ce9ada6`. 6A is complete; benchmark timings are local only. Details are in `PILOT_FILES.md` and `docs/evidence/CHUNK_6A_VERIFICATION.md`; the local vault schema is v8 and no Supabase migration was added. Pilot files stay in git-ignored `test-results/real/`. 6R (wave 1: 22 server tables dropped; 20 remain) is **CI-verified** in [CI #73](https://github.com/Adityapawar5105/rebatehq/actions/runs/41977200715) and [Restore Drill #18](https://github.com/Adityapawar5105/rebatehq/actions/runs/41979671868) on `8a34e06`; its migration `20261105120000_chunk6r_retire_wave1.sql` is locked in `migrations.lock`. See `docs/evidence/CHUNK_6R_VERIFICATION.md`. 6B (security review and whitepaper: STRIDE review, SECURITY_WHITEPAPER.md, SECURITY_REVIEW.md risk register, EXTERNAL_SECURITY_REVIEW.md, engine asset integrity pins, allow-listed auth logging, high/critical dependency audit gate in CI) is **CI-verified** in [CI #75](https://github.com/Adityapawar5105/rebatehq/actions/runs/41989796464) on `ade310e` and [CI #77](https://github.com/Adityapawar5105/rebatehq/actions/runs/41992372460) on `0aae4aa`; no migration or blueprint change. See `docs/evidence/CHUNK_6B_VERIFICATION.md`. This completes the plan's sellable-v1 milestone. 7A (ciphertext-only collaboration relay: device keys, wrapped workspace keys, signed events, one- or two-level approvals, comments and @mentions; four relay tables; local vault v9; behind `RELAY_ENABLED`, default off) is **CI-verified** in [CI #82](https://github.com/Adityapawar5105/rebatehq/actions/runs/42034048481) on `a65c395` and [Restore Drill #19](https://github.com/Adityapawar5105/rebatehq/actions/runs/42043079490) on `7652013`; its migration `20261105130000_chunk7a_ciphertext_relay.sql` is locked (11 applied). See `docs/evidence/CHUNK_7A_VERIFICATION.md` and `RELAY_DESIGN.md`. 7U (UX foundations: message-key i18n with en/es/fr/fr-CA catalogs in `lib/i18n`, theme tokens in `app/theme.css`, command palette, finance glossary, accessibility pass; no migration, no vault schema change) is **CI-verified** in [CI #86](https://github.com/Adityapawar5105/rebatehq/actions/runs/42061581577) on `b2d273a` (authenticated privacy gate with the i18n checks, and the real-Supabase relay gate). See `docs/evidence/CHUNK_7U_VERIFICATION.md`. From 7U on, every user-facing string is a message key in every shipped language (`tests/i18n.test.ts`) and colours come only from theme tokens (`tests/theme.test.ts`). 7B (Quote Desk, Price Check, AR aging credit signal, rep cost toggle removed, decision 16 payload test, `quote`/`quoteApprove` capabilities; local vault v10; no migration) is **CI-verified** in [CI #89](https://github.com/Adityapawar5105/rebatehq/actions/runs/42101094326) on `f344009` (authenticated privacy gate with `quotesUi`, relay gate 11 checks); follow-ups with security-review fixes for relay decisions and CI time limits (CI #87 hung 6 h in apt) passed [CI #90](https://github.com/Adityapawar5105/rebatehq/actions/runs/42250541945) on `c56ac52` and [CI #91](https://github.com/Adityapawar5105/rebatehq/actions/runs/42251110870) on `f9494e4`. See `docs/evidence/CHUNK_7B_VERIFICATION.md`. Blueprint section 22 items 21-22 cover the toggle removal. 7V-1 (UI redesign part 1: design scale, `components/ui`, new app shell, unlock screen and Home; no feature, schema or migration change) is **CI-verified** in [CI #95](https://github.com/Adityapawar5105/rebatehq/actions/runs/42264359487) on `108d427` and was approved by the user. 7V-2 (Margin charts and tiles, Data Hub and Settings jump bars, Pricing and Quotes layout, legacy classes restyled to the tokens, account pages aligned) is **CI-verified** in [CI #96](https://github.com/Adityapawar5105/rebatehq/actions/runs/42269867429) on `9063e73`. 7V is complete; see `docs/evidence/CHUNK_7V_VERIFICATION.md` (blueprint section 22, item 23). **7C-1 is CI-verified; 7C-2 is CI-verified in [CI #104](https://github.com/Adityapawar5105/rebatehq/actions/runs/42406059786) on `05ff468`. Do not start 7D.** Ready-to-paste prompts for 7V and every later chunk except 9A, with the shared context and known pitfalls, are in `CODEX_HANDOFF.md`. Real-export files stay
in git-ignored `test-results/real/` and are never committed.


7C-1 (pricing-operation items 1–5: margin bridge, reversal drafts, exceptions,
segment planner and localized letter, contract expiry) is CI-verified in [CI #100](https://github.com/Adityapawar5105/rebatehq/actions/runs/42284900986) on `aecfa32`; its customer-contract export-scope fix passed [CI #102](https://github.com/Adityapawar5105/rebatehq/actions/runs/42397030001) on `155f149` (7 November 2026;
239 unit tests, 41 authenticated vault checks and 11 authenticated relay checks). Local vault v11 has 37 tables, with no Supabase migration or locked hash
change. See docs/evidence/CHUNK_7C_VERIFICATION.md. 7C-2 evidence is recorded in docs/evidence/CHUNK_7C2_VERIFICATION.md. Do not start 7D.

7C-2 (items 6–10: competitor log, guarded Basic/full grid, worker sliders,
cost-to-serve loss findings and immutable export-receipt landed checks) is
**CI-verified** in [CI #104](https://github.com/Adityapawar5105/rebatehq/actions/runs/42406059786)
on `05ff468`, 8 November 2026 (Asia/Kolkata): 249 unit tests, 43 authenticated
vault checks and 11 real-authenticated local-Supabase relay checks. Local v12,
42 tables; no Supabase, dependency or locked-hash change. Blueprint unchanged.
See docs/evidence/CHUNK_7C2_VERIFICATION.md. Do not start 7D without a new user task. **Next chunk: 7D**, only on explicit instruction (7C-3a and 7C-3b are verified below). Prompts are in `CODEX_HANDOFF.md`.

Scope note: 7C-2 verification covers the original v2.3 items 6–10. The separate
blueprint v2.4 commit 51001c0 was preserved after the code was committed; its requirements are not covered by 7C-2 alone. 7C-3a covers currencies and Firefox; 7C-3b now covers health alerts, competitor alternatives, relay sync status and the cash-leak hero. See ASSUMPTIONS.md for the boundary.
Do not automatically expand 7C or start 7D from this documentation close-out.

**7C-3a is CI-verified** in [CI #108](https://github.com/Adityapawar5105/rebatehq/actions/runs/42444422694) on `155188f`, 8 November 2026: 256 unit tests (78 JS + 178 TS), **46 authenticated Chromium vault checks**, **44 Firefox lab checks**, and **11 real-authenticated local-Supabase relay checks**. Both required browser steps ran and passed, with nonzero check counts. The fresh 152-check pgTAP suite ran twice with unchanged tenant row counts. Local vault **v13 / 42 tables**; 24 public tenant tables, 11 locked migrations, zero pending. No restore drill was required or run because no Supabase migration/inventory changed.
See docs/evidence/CHUNK_7C3_VERIFICATION.md for every command and remaining unverified limits. Next prompt: 7C-3b. Do not start it or 7D automatically. Blueprint unchanged.


**7C-3b is CI-verified** in [CI #111](https://github.com/Adityapawar5105/rebatehq/actions/runs/42449524974) on `fa93eab`, 8 November 2026: 260 unit tests (78 JS + 182 TS), **48 authenticated Chromium vault checks**, **46 Firefox lab checks**, and **12 real-authenticated local-Supabase relay checks**. Both required browser steps ran and passed with nonzero check counts. The fresh 152-check pgTAP suite ran twice with unchanged tenant row counts. Local vault **v13 / 42 tables**; 24 public tenant tables, 11 locked migrations, zero pending. No restore drill was needed or run: no Supabase migration or inventory changed.
See docs/evidence/CHUNK_7C3_VERIFICATION.md part b. Cost-derived monitoring is worker-gated; no new rep command. Hosted auth/restore, headed/manual and physical recovery, native-language review and new large-vault monitoring performance remain unverified. Blueprint unchanged. **Next prompt: 7D**, only on explicit instruction.


**7D-1 is CI-verified** in [CI #114](https://github.com/Adityapawar5105/rebatehq/actions/runs/42470690491) on `585ccf8`, 8 November 2026: 269 unit tests (78 JS + 191 TS), **50 authenticated Chromium vault checks**, **48 Firefox lab checks**, **12 real-authenticated local-Supabase relay checks**, and the fresh 152-check pgTAP suite twice with unchanged tenant row counts. Both required browser gates ran and passed with nonzero counts. Local vault **v14 / 45 tables**; 24 public tenant tables, 11 locked migrations, zero pending. No restore drill needed or run: no Supabase schema/inventory change.
See docs/evidence/CHUNK_7D_VERIFICATION.md part 1. Customer agreement loading, exact tier accruals, progress/reminders and source-linked waterfall reconciliation are local-only. rebateProgress is the only new rep projection and is exhaustively classified/scanned; full evidence and writes are worker-gated. **7D-2 remains unstarted.** The v2.5 additions were not covered by this v2.4-scoped task; blueprint section 22 item 27 places them in chunk 7V-3, before 7D-2. Blueprint unchanged by this chunk.

7V-3a (grid standard: sort and multi-value filter on every column header, "N of M rows", selection totals computed in the worker; shared `components/ui/DataGrid.tsx` and `lib/grid`; 29 data grids; new read-only `gridTotals` command) was built by Claude Code. **7V-3a is CI-verified** in [CI #118](https://github.com/Adityapawar5105/rebatehq/actions/runs/42480527882) on `027a14d`, 8 November 2026: 278 unit tests (78 JS + 200 TS), **51 authenticated Chromium vault checks** (including `gridsUi`), **49 Firefox lab checks**, **12 real-authenticated local-Supabase relay checks**, and the fresh 152-check pgTAP suite twice. Local vault v14 / 45 tables, 11 locked migrations, zero pending; no restore drill needed (no Supabase change). See docs/evidence/CHUNK_7V3_VERIFICATION.md part a. From now on every new data grid must meet the grid standard. Blueprint unchanged by this part.

7V-3b (freeform row notes on customers and products, schema v15; Data Hub Customers and Item master worker grids with inline notes; notes kept through re-import, removal warning and merge/undo; `data`-only visibility and palette search) was built by Claude Code. **7V-3b is CI-verified** in [CI #120](https://github.com/Adityapawar5105/rebatehq/actions/runs/42487588209) on `7ef16fc`, 8 November 2026: 286 unit tests (78 JS + 208 TS), **52 authenticated Chromium vault checks** (including `notesUi` and `gridsUi`), **50 Firefox lab checks**, **12 real-authenticated local-Supabase relay checks**, and the fresh 152-check pgTAP suite twice. Local vault **v15 / 45 tables**; 11 locked migrations, zero pending; no restore drill needed (no Supabase change). See docs/evidence/CHUNK_7V3_VERIFICATION.md part b. 7V-3 is complete. **Next prompt: 7D-2** (supplier claims, Purchases import, rebate progress, claim generator; its new grids meet the grid standard and its schema bump is v16), only on explicit instruction. Blueprint unchanged.

**7D-2 is CI-verified** in [CI #123](https://github.com/Adityapawar5105/rebatehq/actions/runs/42606577225) on `2b1481d`, 9 November 2026: 296 unit tests (78 JS + 218 TS), 54 authenticated Chromium vault checks, 52 required Firefox lab checks, 12 real-authenticated local-Supabase relay checks, and the fresh 152-check pgTAP suite twice with unchanged tenant row counts. Both required browser gates ran with nonzero counts and include suppliers/suppliersUi. Local vault **v16 / 47 tables**, 24 public tenant tables; 11 locked migrations, zero pending, unchanged. No restore drill needed or run. Purchases import/Fix Later/source tracking, exact supplier tiers, frozen claim lifecycle and formula-safe local CSV/XLSX are implemented; all supplier reads require cost and writes require rebateManage. No new rep projection. See docs/evidence/CHUNK_7D_VERIFICATION.md part 2 for the one CI download fix and remaining limits. Blueprint unchanged. 7E is next (see below).

7E-1 (vendor price review of a supplier cost sheet and purchase price variance; new Vendors section for `cost` roles, Professional and Scale checked in the worker; five read-only worker-grid commands; no schema change) was built by Claude Code. **7E-1 is CI-verified** in [CI #126](https://github.com/Adityapawar5105/rebatehq/actions/runs/42616397012) on `2cee899`, 9 November 2026: 301 unit tests (78 JS + 223 TS), **55 authenticated Chromium vault checks** (including `vendorsUi`), **53 Firefox lab checks**, **12 real-authenticated local-Supabase relay checks**, and the fresh 152-check pgTAP suite twice. Local vault v16 / 47 tables (unchanged); 11 locked migrations, zero pending; no restore drill needed (no Supabase change). See docs/evidence/CHUNK_7E_VERIFICATION.md part 1. 7E-2 is next (see below). Blueprint unchanged.

7E-2 (Scale-only historical scenario simulator: whole months of sales and credit lines replayed with price and cost changes through the line waterfall, month by month in the worker with progress and cancel, into a temporary table only; third Vendors tab for `pricing` roles; Scale licence checked in the worker; three read-only commands; no schema change) was built by Claude Code. **7E-2 is CI-verified** in [CI #128](https://github.com/Adityapawar5105/rebatehq/actions/runs/42640305379) on `b24f6c8`, 9 November 2026: 306 unit tests (78 JS + 228 TS), **56 authenticated Chromium vault checks** (including `simUi`), **54 Firefox lab checks**, **12 real-authenticated local-Supabase relay checks**, and the fresh 152-check pgTAP suite twice. Local vault v16 / 47 tables (unchanged); 11 locked migrations, zero pending; no restore drill needed (no Supabase change). See docs/evidence/CHUNK_7E_VERIFICATION.md part 2. **7E is complete.** 7F-1 followed (see below). Blueprint unchanged.

7F-1 (monthly Pricing Review Pack and weekly digest PDFs in the user's language, built in the worker, with "checks only run while the app is open" and a persisted last-checked time; ROI v2 with operator-attested recovery linked to a real finding and an exported rule run, exact void; rep compliance scorecard with floor/target compliance and points only, team view by default and self view by opt-in, decision 16 classified and scanned; local vault v17 adds `roi_recoveries`, `scorecard_consent`, `report_checks`) was built by Codex and finished by Claude Code (Recovery tracker tab-switch crash, scorecard opt-in, report-check cancel label, self-contained browser checks). **7F-1 is CI-verified** in [CI #130](https://github.com/Adityapawar5105/rebatehq/actions/runs/42674285171) on `1903986`, 10 November 2026 (Asia/Kolkata): 314 unit tests (78 JS + 236 TS), **59 authenticated Chromium vault checks** (including `reports`, `reportsUi` and `roiUi`), **57 Firefox lab checks**, **12 real-authenticated local-Supabase relay checks**, and the fresh 152-check pgTAP suite twice. Local vault **v17 / 50 tables**; 11 locked migrations, zero pending; no restore drill needed (no Supabase change). See docs/evidence/CHUNK_7F_VERIFICATION.md part 1. 7F-2 followed (see below). Blueprint unchanged.

7F-2 (folder re-import of saved converter recipes from a remembered folder, permission asked each session; Phase 2 converters in Import Studio: fixed-width print reports with a column-boundary detector, ruler and manual adjustment, text-based PDF tables through pdf.js 6.4.299 bundled as an on-demand vault-worker chunk with no OCR, and Parquet through DuckDB with its signed Parquet extension vendored, pinned and served from this origin; repeated page headers and split footers skipped for every format; no schema change) was built by Claude Code. **7F-2 is CI-verified** in [CI #132](https://github.com/Adityapawar5105/rebatehq/actions/runs/42687463097) on `799c2f9`, 10 November 2026 (Asia/Kolkata): 320 unit tests (78 JS + 242 TS), **61 authenticated Chromium vault checks** (including `converters` and `convertersUi`), **59 Firefox lab checks** (including both), **12 real-authenticated local-Supabase relay checks**, the high/critical dependency audit, and the fresh 152-check pgTAP suite twice. Local vault v17 / 50 tables (unchanged); 11 locked migrations, zero pending; no restore drill needed (no Supabase change). See docs/evidence/CHUNK_7F_VERIFICATION.md part 2. **7F is complete; blueprint Phase 2 is complete except mobile (9A, on hold).** 8A followed (see below). Blueprint unchanged.

8A (blueprint Phase 3, opened by the v2.6 pre-8A fixes: a partly scanned PDF names the pages left out and a scanned one names the alternatives; a relay set-up card shown where the server enables the relay and this device has no key, decided locally by the new read-only `relayLocal`; explainable deal guidance per quote line from customer history, similar customers, the guardrail target or the book price, held at target after a recent supplier cost rise (flag only) and kept between floor and start; cross-sell by basket co-occurrence, confidence and lift; `quoteGuidance` and `quoteCrossSell` rep-safe and in the decision 16 scan; no schema change) was built by Claude Code. **8A is CI-verified** in [CI #135](https://github.com/Adityapawar5105/rebatehq/actions/runs/42786807751) on `666608f`, 10 November 2026 (Asia/Kolkata): 327 unit tests (78 JS + 249 TS), **62 authenticated Chromium vault checks** (including `guidanceUi`), **60 Firefox lab checks** (including `guidanceUi`), **12 real-authenticated local-Supabase relay checks**, the high/critical dependency audit, and the fresh 152-check pgTAP suite twice. Local vault v17 / 50 tables (unchanged); 11 locked migrations, zero pending; no restore drill needed (no Supabase change). See docs/evidence/CHUNK_8A_VERIFICATION.md. 8B followed (see below). Blueprint unchanged by this chunk.

8B (blueprint Phase 3, closing blueprint v2.6 gap 1; built by Claude Code in two parts) adds **Margin Drain agents**: six local rules (leaks over a threshold, book prices below the floor, expiring contracts, supplier cost rises, the 7C-3b customer health alerts, fired cost index triggers) checked by the vault worker on a saved schedule only while the app is open, with an inbox, run log and Home card. It also adds **cost index triggers**: user-uploaded index files, the import-cost currency buffer with typed rates, and expected cost per SKU. Part 2 is the **dead-stock clearance optimiser**: stock-on-hand import; capital tied up and carrying cost from the user's cost of capital and storage; a clearance price floored at replacement cost and kept at the guardrail floor; substitute SKUs; drafts through the normal changeset, Pricing Owner approval and export. All of it is Professional/Scale, cost to read and pricing to change, with no Sales Rep projection. The optional public index feed was not built, so there is no Supabase migration. **8B is CI-verified:** 8B-1 in [CI #137](https://github.com/Adityapawar5105/rebatehq/actions/runs/42847127386) on `509a0f8` (local vault v18 / 55 tables) and 8B-2 in [CI #138](https://github.com/Adityapawar5105/rebatehq/actions/runs/42853411139) on `e23f5f7`, 10 November 2026 (Asia/Kolkata): 340 unit tests (78 JS + 262 TS), **64 authenticated Chromium vault checks** (including `agentsUi` and `deadStockUi`), **62 Firefox lab checks** (including both), **12 real-authenticated local-Supabase relay checks**, the high/critical dependency audit, and the fresh 152-check pgTAP suite twice. Local vault **v19 / 57 tables**; 11 locked migrations, zero pending; no restore drill needed (no Supabase change). See docs/evidence/CHUNK_8B_VERIFICATION.md. 8C followed (see below). Blueprint unchanged by this chunk.

8C (blueprint Phase 3; built by Claude Code in two parts) adds a **win/loss log** on quotes. An outcome, reason code, competitor and local-only note is recorded on a sent quote; a report groups outcomes by reason, customer or rep, with margin only for cost roles. Reps see only their own quotes, and both commands are in the decision 16 scan. Local vault **v20** adds `quote_outcomes`.

It also adds an **audit and compliance pack** for every tier with the `audit` capability. It is a ZIP holding the hash-chained log re-verified at export, `verification.json`, approvals, exports, receipts and role changes (codes and IDs only), with a cover PDF in the user's language.

Two **local templates** are generated as PDFs: a vendor negotiation sheet and a rebate agreement.

**Offline mode** for the desktop app comes from a service worker in `public/sw.js`, which stores only the app shell and never `/api/` or business data. It is network-first for the page and engine files. Settings shows its state and has "Remove offline copy", and signing out deletes the copy. The browser gate cuts the network for real and scans the cache.

The Safari desktop spike stays in 8D, where blueprint v2.6 gap 5 puts it.

**8C is CI-verified:** 8C-1 in [CI #140](https://github.com/Adityapawar5105/rebatehq/actions/runs/42896532114) on `efe4291` and 8C-2 in [CI #142](https://github.com/Adityapawar5105/rebatehq/actions/runs/43028662048) on `16622a9`, 11 November 2026 (Asia/Kolkata): 349 unit tests (78 JS + 271 TS), **66 authenticated Chromium vault checks** (including `winLossUi` and `offlineUi`), **63 Firefox lab checks** (including `winLossUi`; `offlineUi` runs in Chrome and Edge only), **12 real-authenticated local-Supabase relay checks**, the high/critical dependency audit, and the fresh 152-check pgTAP suite twice. Local vault **v20 / 58 tables**; 11 locked migrations, zero pending; no restore drill needed (no Supabase change). See docs/evidence/CHUNK_8C_VERIFICATION.md.

The "data never leaves your device" claim (v2.6 gap 3) has new evidence from the offline gate, but using it remains the product owner's decision. **Next prompt: 8D** (opt-in anonymous benchmarks with a consent design first; the Safari desktop spike), only on explicit instruction. Blueprint unchanged by this chunk.

8D (blueprint Phase 3; built by Claude Code on BENCHMARKS_DESIGN.md, which the user approved on 11 November 2026, with 5-point publishing ranges) adds **opt-in anonymous benchmarks**:
- an Owner-only consent;
- whole-point bands per standard family, computed on the device, with family minimums;
- an exact payload, sent only on explicit Owner clicks;
- pseudonymous server storage in reviewed `rebatehq_private` tables;
- an operator-only k = 10 noisy release;
- give to get, and withdrawal.

It adds local vault **v21** (61 tables) and server migration `20261111120000_chunk8d_benchmarks.sql`. **8D passed CI** in [CI #146](https://github.com/Adityapawar5105/rebatehq/actions/runs/43059749723) on `63ba49c`: 357 unit tests, the 169-check pgTAP suite twice, 67 authenticated Chromium checks (`benchUi` against the real API), 64 Firefox and 12 relay checks. Because the package mirror stalled in [CI #145](https://github.com/Adityapawar5105/rebatehq/actions/runs/43045581322), browser installs now go through `scripts/ci-install-browser.sh`. The user-run [Restore Drill #20](https://github.com/Adityapawar5105/rebatehq/actions/runs/43070833569) (local target) on `e7cb5fc` passed, including the 8D benchmark-row comparison. **8D is complete**, and the migration is locked: 12 applied, 0 pending.

The Safari desktop spike ran only as a WebKit pre-check, which was inconclusive (SAFARI_SPIKE.md). Safari stays unclaimed. See docs/evidence/CHUNK_8D_VERIFICATION.md.

**Next prompt: 8R** (wave-2 legacy table retirement), only on explicit instruction. Blueprint unchanged by this chunk.

8R (wave 2 of the legacy table retirement; built by Claude Code, 13 November 2026) drops the last 12 server business tables (quote, quote_line, quote_share_link, approval, approval_rule, rebate_agreement, rebate_progress, rebate_tier, rebate_entry, supplier_credit, alert, fx_rate) in `20261113120000_chunk8r_retire_wave2.sql`, with no CASCADE. `fx_rate` goes because the vault has kept exchange rates since 7C-3a. `lib/rebates.ts` is removed and `/legacy/rebates` is a fixed not-found. The server keeps 13 control-plane tables. pgTAP plans **136** fresh and **139** restore checks, the tenant-table minimum is **13**, and the restore sentinel is a licence location. Blueprint section 22, item 29 records it. **8R passed CI** in [CI #150](https://github.com/Adityapawar5105/rebatehq/actions/runs/43453893489) on `436459c` (361 unit tests, 136-check pgTAP twice, 67 Chromium, 64 Firefox, 12 relay checks). The user-run [Restore Drill #21](https://github.com/Adityapawar5105/rebatehq/actions/runs/43467938552) (local target) on `7683d7b` passed (139 restore-mode checks, licence/relay/benchmark hashes, 13 tenant tables). **8R is complete**, and the migration is locked: 13 applied, 0 pending; the locked state passed [CI #152](https://github.com/Adityapawar5105/rebatehq/actions/runs/43469014775) on `db03d4d`. See docs/evidence/CHUNK_8R_VERIFICATION.md. **Only 9A (mobile field-rep PWA) remains, and it waits for the user's explicit prompt.**

**Staging (14 November 2026):** https://rebatehq.netlify.app on Netlify (the site was renamed from `rebatehq-aditya`; the old address returns 404) (production deploys from `main`; previews behind Netlify team login) with Supabase project `rebatehq-staging` (`cgwbedmswfvbslvuihqy`, us-east-1; 14 locked migrations then, 17 since 25 Nov 2026). The hosted pgTAP suite passed 136/136 twice, and a real sign-in, workspace, Scale pilot licence and encrypted vault worked end to end. Operator secrets live only in the git-ignored `.env.staging.local`; the app login is `rebatehq_netlify_login`. See NETLIFY_DEPLOYMENT.md. Staging is not production: a customer launch needs separate production services (OPERATIONS.md).

**Quote flow fix (20 November 2026, after the 16–17 November product review; built by Claude Code).** A below-floor quote could get stuck in `pending` (no edit, no withdraw, no approver while sharing is off), and a price typed into a quote line was dropped if Submit was pressed before "Update prices". Now:
- quote status moves live in one table (`TRANSITIONS`, `assertMove` in `lib/quotes/quotes.ts`);
- the new `quoteWithdraw` command (author only) takes a pending quote back to draft and drops any relay link;
- `QuoteView.allowedNext` drives the buttons, and Submit saves typed lines first;
- `won` needs a submitted or approved quote;
- Price Check, New quote and Add line use the type-ahead; Home lists the author's pending quote; a rep's palette pick opens Price Check filled in.

**It passed CI** in [CI #172](https://github.com/Adityapawar5105/rebatehq/actions/runs/44783777109) on `39ef75c`: 377 unit tests (78 JS + 299 TS), the 139-check pgTAP plan twice, **68 authenticated Chromium vault checks** and **65 Firefox lab checks** (both including `quoteFlowUi`), and 12 relay checks. Vault v21 / 61 tables and 14 locked migrations are unchanged; no blueprint change. See QUOTE_FLOW_VERIFICATION.md. Work after this follows the user's explicit instruction for each step.

**First-run activation (20 November 2026; built by Claude Code).** `VaultStatus.sample` (`empty`, `only`, `mixed`, `none`, counted from file names) drives:
- a Home start card on an empty vault, where "Try the Playground" fills the 90-day cash leak in one click;
- a sample-data banner on every section;
- a "Sample data" badge on the cash-leak card.

Home lists only rows the role can open, and they land on the exact heading. Both Home figures carry the "checked when you open the app" line. Import Studio shows how many required columns matched, and after an import leads to the cash leak.

**It passed CI** in [CI #175](https://github.com/Adityapawar5105/rebatehq/actions/runs/44793874491) on `c1a2744`: 379 unit tests (78 JS + 301 TS), the 139-check pgTAP plan twice, **69 authenticated Chromium vault checks** and **66 Firefox lab checks** (both including `activationUi`), and 12 relay checks. Vault v21 / 61 tables and 14 locked migrations are unchanged; no blueprint change. See ACTIVATION_VERIFICATION.md.

**Licence and vault resilience (20 November 2026; built by Claude Code).**
- A server error, rate limit or timeout on the licence route keeps the saved licence inside its offline allowance; only a refusal or a bad signature clears it.
- Read-only commands no longer write while the licence is read-only.
- An engine failure on unlock has its own message, and a dead worker shows a Reload card.
- Auto-lock counts scrolling, warns a minute ahead and never cancels a running request.
- The used invite cookie is deleted.
- The sign-in rate-limit header (audit B-9) is unchanged pending a safe check.

**It passed CI** in [CI #178](https://github.com/Adityapawar5105/rebatehq/actions/runs/44801085014) on `ec651af`: 387 unit tests (78 JS + 309 TS), the 139-check pgTAP plan twice, **70 authenticated Chromium vault checks** and **67 Firefox lab checks** (both including `licenceOutageUi`), and 12 relay checks. No schema, migration or blueprint change. See RESILIENCE_VERIFICATION.md.

**Roadmap phases 4, 5, 7, 8a and 9a (20–21 November 2026; built by Claude Code).**
- **Dates in local time (PR #9).** Decision D4 is the device time zone; price runs use the local business date.
- **Recovery and onboarding.**
  - "Forgot your passphrase?" starts again on this device.
  - "Change passphrase" removes older snapshots.
  - The device list is readable, and the Owner gets a "devices waiting" badge.
  - "Disable workspace" moved to Account › Workspace.
- **Grid and Leak Report trust.** Steady table, compact totals, selection kept on sort, live report scope.
- **Consistency fixes.**
- **Progress kinds.** The Cancel button no longer reads English text.
- **Import plan re-check.** Import refuses a plan reviewed before another change to the vault.

Phases 5 to 9a merged as PR #10. Both privacy gates allow one more request: `GET /api/licence/devices`, with no query and no body.

**They passed CI:** [CI #180](https://github.com/Adityapawar5105/rebatehq/actions/runs/44813741319) on `6c45c9b` (390 unit tests, 70 Chromium and 67 Firefox checks), and [CI #185](https://github.com/Adityapawar5105/rebatehq/actions/runs/44825994318) on `bdf14b8` (397 unit tests, 72 Chromium and 69 Firefox checks including `passphraseUi` and `gridTrustUi`, 12 relay checks, the 139-check pgTAP plan twice). No schema, migration or blueprint change. See ROADMAP_PHASES_VERIFICATION.md.

**Roadmap phases 8 and 9 (rest) and 10.1 (21 November 2026; built by Claude Code).**
- **Phase 8 (PR #13):**
  - a shared `Tabs` component;
  - Quote Desk, Pricing, Cleanup, the relay panel and Import Studio moved to the shared components;
  - relay status in the card header;
  - the set-up card under the Home tabs;
  - a scanned PDF reported beside the drop zone;
  - the rep Quote Desk answer, thermometer and credit chip;
  - shorter es/fr labels and account pages in the vault frame;
  - the Home health error, scorecard opt-in, storage tiles and sticky grid headers.
- **Phase 9 (PR #14):**
  - `VaultStatus.phase`;
  - read or write marked beside each command's capability (`ACTIONS` in `lib/roles/access.ts`);
  - `Engine.warm`;
  - `useVaultQuery`;
  - benchmark withdrawal reconciled on load.
- **10.1 (PR #15):** `SHARING_DESIGN.md`, a design only.

**They passed CI:** [CI #191](https://github.com/Adityapawar5105/rebatehq/actions/runs/44884770133) on `8baa2e8`, [CI #195](https://github.com/Adityapawar5105/rebatehq/actions/runs/44886940643) on `0fc0de8` and [CI #193](https://github.com/Adityapawar5105/rebatehq/actions/runs/44886079314) on `5c59a90`. No schema, migration or blueprint change. See PHASES_8_9_VERIFICATION.md.

The pushes to main after those merges failed for causes outside the app code, fixed in PR #16:
- Node 24.22.3 crashed at test exit;
- runner Docker networking failed;
- the gate hung after its deliberate tab crash.

PR #16 passed [CI #198](https://github.com/Adityapawar5105/rebatehq/actions/runs/44906135199), and `main` after it passed [CI #200](https://github.com/Adityapawar5105/rebatehq/actions/runs/44931126427).

**Roadmap phases 11, 13 and 14 (21 November 2026; built by Claude Code).**
- **Phase 11 (PR #17):** Quote Desk completion: copy and revise, validity date, branded customer PDF, price list and mailing list, barcode lookup. Local vault **v22 / 62 tables**; blueprint section 22, item 34. Its first run (CI #199) failed because the Account device table overflowed a phone screen; the table now scrolls in its own box.
- **Phase 13 (PR #18):**
  - removed the prototype, the legacy business pages and the spike lab (D15, D12, D13);
  - rewrote `OPERATIONS.md`;
  - added dated notes on stale statements;
  - moved the chunk evidence files to `docs/evidence/`;
  - added formatter settings (D14);
  - the rate limiter now keys on the platform's client address (audit B-9);
  - CI now runs as three parallel jobs, and `verify` passes only when all three pass.
- **13.10:** Actions on their first Node 24 majors.
- **Phase 14:** Home reuses saved leak results per window, rebates are rebuilt once per import, the user is looked up once per page, the offline copy prunes old build files, and Reconciliation writes only on change. 14.6 is a measured study with no code change.

PR #18 passed [CI #202](https://github.com/Adityapawar5105/rebatehq/actions/runs/44931718412), the first run of the parallel jobs. Local 1M-line measurements, the 14.6 study and the other CI runs are in `docs/evidence/ROADMAP_PHASES_11_13_14_VERIFICATION.md`.

Phase 12 (payments) and the mobile app (15.5) are excluded by the user's instruction.

**Roadmap Phase 15 pull-forward (22 November 2026; built by Claude Code after the user confirmed "Yes, build them"; blueprint section 22, item 35).**
- **15.1:** scheduled pickup from the remembered import folder. It runs only while the app is open, with permission granted in the session; a clean batch can be imported automatically, and everything else waits for review.
- **15.3:** claim payment tracking, and the rebate accrual export for finance.
- **15.6:** custom ERP export layouts, with a column editor.
- **15.7:** saved simulator runs, compared side by side.

Local vault **v23 / 65 tables** (`claim_payments`, `export_layouts`, `sim_runs`); no Supabase migration. See `docs/evidence/ROADMAP_PHASE_15_VERIFICATION.md`. Not built: 15.2 and 15.8 need a design first, and 15.4 needs the operator's OAuth credentials.

**Roadmap Phase 16: the second audit pass (22 November 2026; built by Claude Code).**
- **Areas read:** the areas the first audit left out (leak rules, cleanup and undo, vendor review and the simulator, the PDF and report builders, converters, relay crypto, screen states, catalogs, scripts).
- **Fixed, each with a test:**
  - an item merge lost duplicates' barcodes, and undo could not restore them;
  - removing an item file left its barcodes;
  - the simulator's actual figures left out customer rebate programmes;
  - a workbook could declare smaller sizes in its central directory than in its local headers;
  - the cost-index SKU grid had no error handling.
- **Corrected:** the documentation that called the suspended tenant purge active. The purge itself was not switched back on.

See `docs/evidence/SECOND_AUDIT_PASS.md`. The independent security review (R02, D16) is still owed before card payments.

**Sidebar and shell redesign (23 Nov 2026; built by Claude Code from the user's choices on a published proposal; blueprint section 22, item 36).**
- **N1:** each section's sub-pages are links under it in the sidebar (`components/local/SideNav.tsx`), read from the palette's registry `components/local/subtabs.ts`; the views no longer draw tab rows. Hashes and the `ops-tab-*`, `vendor-tab-*`, `supplier-tab-*` test ids are kept; Quotes gained `quotes-tab-*`.
- **D1, D2, A1:** Data Hub is four pages and Settings three; the account pages sit under Settings in one sidebar, from the server role (`lib/account-nav.ts`).
- **V1–V4, V6–V9:** breadcrumb header, line count and licence line in the top bar, sentence-case labels, Net pocket names its lines, 34/30 px rows, one notice group, weights 400/500/600, short transitions.
- Not built (the user's "maybe"): N2, N3, R1, V5. No schema, migration or worker change.
- **It passed CI** in [CI #219](https://github.com/Adityapawar5105/rebatehq/actions/runs/45226298972) on `588abb6` (PR #24): unit tests, audit and build, the authenticated Chromium privacy and relay gates, the Firefox lab gate and `verify`. The first run, CI #218, failed because the gate still looked for the removed "Account" navigation on the account pages. It merged on 23 Nov 2026 (merge `7dbd22c`) after the owner's review. See docs/evidence/SIDEBAR_REDESIGN_VERIFICATION.md.


**Team sharing S1: the encrypted hand-off file (24 Nov 2026; built by Claude Code; blueprint section 22, item 38).**
- Owners and Pricing Owners export a pack selection for a colleague in a chosen role. The packs are items, customers, book prices, contract prices, guardrails, cost and floors based on cost.
- The file is encrypted with a one-time code of six groups. Cost packs are locked for roles without `cost` (D18).
- Anyone on Professional or Scale imports it into the governed tables, tagged `shared:<pack>`. Same-key rows are replaced and local notes are kept.
- Guardrails gain `floor_from_cost`: such a floor travels only in the cost pack.
- Local vault **v24 / 67 tables**; no Supabase migration. See docs/evidence/SHARING_S1_VERIFICATION.md.
- S1 merged as PR #26 after CI on `7462849`.

**Team sharing S2a: pack keys, the signed grid and the sharing migration (24 Nov 2026; built by Claude Code).**
- Epoch format 2 carries the Owner-signed grid (one role table plus pack ticks) and one wrapped key per data pack. Verifiers refuse cost for a role without cost, wraps that do not match the grid, non-publisher signers, grid edits by non-Owners, roles that do not match membership, and downgrades.
- Pack versions are a signed chain per pack. Only a person whose device holds the pack can select its rows.
- Migration `20261125120000_sharing_s2_packs.sql` is **pending** until CI and a **user-run Restore Drill** pass. pgTAP plans 149 checks fresh and 152 in restore mode.
- Not reachable from the app until S2b. See docs/evidence/SHARING_S2A_VERIFICATION.md.

**Team sharing S2b: the worker signs and reads the grid (25 Nov 2026; built by Claude Code).**
- Starting or rotating sharing signs a format 2 epoch built from Team and roles (unassigned people are Sales Reps; Recommended ticks).
- Each device stores only its pack keys.
- A receiving vault mirrors the signed role table, so a rep who created their own vault loses cost once they join.
- Owners with one device see a recovery-kit prompt.
- The relay gate proves that the rep device holds no cost pack key.
- No migration. See docs/evidence/SHARING_S2B_VERIFICATION.md.

**Team sharing S3a: the signed grid as the source, and the Sharing grid screen (25 Nov 2026; built by Claude Code).**
- Rotations sign the last signed grid plus this device's Owner draft (new people join as Sales Reps), so a second Owner device no longer demotes everyone.
- With no draft pending, every vault, an Owner's included, mirrors the signed role table.
- Settings › Team and roles › Who receives what: pack-by-role ticks with cost locks, presets, per-person extras, Preview as, and what changes.
- No migration. See docs/evidence/SHARING_S3A_VERIFICATION.md.

**The team sharing S2 migration is locked (25 Nov 2026).** It passed CI #229 and the user-run Restore Drills #23 and #24 (152 restore-mode checks). 15 migrations are applied and 0 are pending.

**Team sharing S3b: packs published and received through Supabase Storage (25 Nov 2026; built by Claude Code).**
- A publisher's device publishes every pack it holds after each rotation, or on **Publish now**: gzipped chunks, sealed per chunk with AES-GCM, in the private `relay-packs` bucket, listed in the signed, encrypted manifest of the pack version.
- Receiving seats apply newer packs on sync and join. A pack that fails its checks is skipped, and the rest apply.
- The worker calls Storage directly with the person's own session token (`/api/relay?mode=token`).
- The Storage rule `rebatehq_storage.relay_storage_allowed` lets a holder of the pack read and the signer write. A rep device can never fetch a cost chunk.
- Migration `20261126120000_sharing_s3_storage.sql` is **locked** (25 Nov 2026) after CI #241 and #242 and the user-run Restore Drill #25 (155 restore-mode checks); 16 migrations are applied and 0 are pending. The drill re-applies the bucket and policies with `scripts/restore-storage-objects.sql`. pgTAP plans 152 fresh and 155 restore checks.
- Relay gate: 15 checks. See docs/evidence/SHARING_S3_VERIFICATION.md.

**Settings › Team and roles › People (25 Nov 2026; built by Claude Code from a reference design the user supplied).**
- One list of people joins the vault roles, the workspace members and invitations, and what each person receives under the sharing grid.
  - Members and invitations are passed as props from `app/home/page.tsx` (`lib/team.ts`), so the vault page makes no new request.
- Edit/Assign role opens a dialog; a toast with Undo confirms changes. Role pairs the S2 grid verifier refuses are caught at edit time (`roleConflict`).
- With sharing on, a grid Owner's edits are labelled drafts and others cannot edit.
- Workspace access, invitations and suspension stay on `/account/users`, restyled to match; its role select now uses the role id.
- No schema, migration or privacy-gate change. See docs/evidence/TEAM_PEOPLE_VERIFICATION.md.

**Team sharing S3c: read-only receiving seats (25 Nov 2026; built by Claude Code).**
- On a device that receives relay packs and is not a publisher, the worker refuses writes to shared tables (`sharedGuard` in dispatch; every write command is classified in `lib/sharing/governed.ts`, enforced by a test).
- Pricing, Data Hub and Rebates & Contracts show "Shared by {name}" with versions, received date and a What changed link.
- Staleness for relay copies is measured from the last sync. Roll back is the audited price roll back plus Publish now.
- No schema or migration change. Relay gate: 16 checks. See docs/evidence/SHARING_S3C_VERIFICATION.md.

**Team sharing S4a: live updates (25 Nov 2026; built by Claude Code).**
- A joined device syncs on the worker's 60-second tick while the app is open and unlocked: this is the path that guarantees delivery, quiet, in the worker's one queue.
- The Realtime doorbell makes it sync at once: one private channel per held pack, version number only, the person's own token.
- A chunk still uploading counts as not ready for 15 minutes.
- Migration `20261127120000_sharing_s4_doorbell.sql` is **locked** (25 Nov 2026) after CI #257 and #258, a rolled-back hosted dry run and the user-run Restore Drill #27 (158 restore-mode checks). 17 migrations are applied and 0 are pending.
- Relay gate: 17 checks (liveUpdate). See docs/evidence/SHARING_S4A_VERIFICATION.md.

**Staging up to date (25 Nov 2026).** `rebatehq-staging` now has all 17 migrations (team sharing S2, S3 and S4 applied with `supabase db push`); `RELAY_ENABLED` stays false there. See NETLIFY_DEPLOYMENT.md.

**Team sharing S4b: small deltas (25 Nov 2026; built by Claude Code).**
- After the first publish only packs that changed are sent: whole rows changed plus keys removed, with the digest of the full pack after it. A cost-only change reaches no device without cost.
- Each publish records its epoch; a version from an earlier epoch is never a delta base. Row identities are the pack key plus an ordinal, because pack keys can repeat.
- A snapshot goes after a rotation, with no earlier publish, after 7 days or 50 deltas, above 25% changed, or when another publisher went in between. Publish now with nothing changed sends a fresh full copy (recovery).
- The receiver rebuilds the pack from its relay copy, checks the digest and applies it like a snapshot; a missing or mismatched base starts again from the newest snapshot (`packReset`).
- Local vault **v25 / 69 tables** (`shared_pack_rows`, `shared_published`); no Supabase migration. Compaction is not built.
- **It passed** [CI #261](https://github.com/Adityapawar5105/rebatehq/actions/runs/45683555982) on `61f2390` and merged as PR #39. See docs/evidence/SHARING_S4B_VERIFICATION.md.

**Team sharing S5a: threads, tasks, inbox and activity in the worker (26 Nov 2026; built by Claude Code).**
- Thread and task events ride the 7A relay with no server change. The body is sealed under the pack key of its object (`TARGET_PACK` in `lib/sharing/threads.ts`), so a rep device cannot read a cost thread.
- Fold rules: the sender, mentions and assignees must hold the pack. Worker reads (`threadList`, `inboxState`, `activityFeed`) are local; writes are `relayThread*` and `inboxSeen`, all classified for decision 16 and not governed.
- No migration and no vault schema change. Email notices and "who's viewing" are not built.
- **It passed** [CI #263](https://github.com/Adityapawar5105/rebatehq/actions/runs/45687045923) on `3f0cbe2` and merged as PR #40. See docs/evidence/SHARING_S5A_VERIFICATION.md.

**Team sharing S5b: threads and tasks on screen (26 Nov 2026; built by Claude Code).**
- **Discuss** (`components/local/Threads.tsx`) is on Data Hub customers and items, quotes, leak findings and supplier claims; mentions and assignees are limited to people who receive the pack.
- The shared inbox has a **Threads and tasks** tab: for you, open tasks and activity, as shared grids, with an unread badge. Relay gate: 18 checks (`threadsUi`).
- **Relay head fix (PR #41):** `relayHead` and `packHead` sorted a text alias, so "9" came after "10" and syncs failed past nine events. Fixed, with `tests/relay-head-order.test.ts`. It passed [CI #264](https://github.com/Adityapawar5105/rebatehq/actions/runs/45689910186) on `1ecafdf` and merged.
- No migration and no schema change.
- **It passed** [CI #267](https://github.com/Adityapawar5105/rebatehq/actions/runs/45693771972) on `d53d3e2` and merged as PR #42. See docs/evidence/SHARING_S5B_VERIFICATION.md.

**Cloudflare Workers trial (26 Nov 2026; a desk study by Claude Code).** `CLOUDFLARE_TRIAL.md`.
- Nothing was installed or deployed: there is no package manager here, and an account and deployment need the owner.
- Blockers: OpenNext does not run the Node.js `proxy.ts`; the `pg` pool on `globalThis` needs per-request clients or Hyperdrive; the CA file cannot be read at run time; the `/spike/*` headers would need to move.
- Recommendation: stay on Netlify for now. If a move is wanted, try vinext on a throwaway branch first, then OpenNext with `middleware.ts`; Vercel runs `proxy.ts` natively.

**Next.js 16.4.3 to 16.4.6 (26 Nov 2026; built by Claude Code on the owner's yes).**
- Seven moderate advisories, all fixed in 16.4.6. They cover `'use cache'` leaks and poisoning, an SVG bypass in image optimisation, HttpOnly cookies on Edge routes, and responses injected across clients.
- It is a same-major patch with identical dependencies. With no pnpm on the authoring machine, `package.json` and `pnpm-lock.yaml` were edited by hand with the registry's integrity hashes, and CI's `pnpm install --frozen-lockfile` checks them.
- `experimental.agentUpgrade` was not set.
- **It passed** [CI #271](https://github.com/Adityapawar5105/rebatehq/actions/runs/45740078152) on `911a0e0` and merged as PR #44.

**Near-miss rebate tiers (26 Nov 2026; built by Claude Code; blueprint section 22, item 39).**
- `lib/rebate/nearmiss.ts` adds three columns to customer and supplier rebate progress:
  - the extra rebate if the next tier is reached;
  - the days left in the period;
  - an outlook (on pace, within reach, far, top tier reached, not started, closed, not tiered) and the amount still needed per day.
- A line above each grid gives the count and value of the near rows, with "Show them".
- The monthly and weekly report PDFs list the ten nearest programmes.
- Spend and tiers only: `rebateProgress` stays in the decision 16 payload scan, and supplier progress still needs `cost`.
- No new command, schema change or migration.
- **It passed** [CI #273](https://github.com/Adityapawar5105/rebatehq/actions/runs/45746538213) on `dbac074` and merged as PR #45. See docs/evidence/NEAR_MISS_VERIFICATION.md.

**Review R1 (26 Nov 2026; built by Claude Code).**
- **Fixed:**
  - the `/dashboard` dead links, with a test;
  - the read-only seat gaps in folder pickup and Fix Later recheck;
  - removing a sharing participant's seat now answers 409;
  - vault creation: licensed capacity by default, and a repeat-passphrase field;
  - screen copy;
  - the vault gate's required sections;
  - Node pinned for Netlify and the Restore Drill;
  - the tenant-table floor raised to 15;
  - a docs pass.
- **It passed** [CI #277](https://github.com/Adityapawar5105/rebatehq/actions/runs/45830750129) on `ae41d86` and merged as PR #47.

**Review R2: team sharing made safe to turn on (26 Nov 2026; built by Claude Code).**
- **Relay log checkpoint:** the 10,000-event ceiling is gone (`RELAY_TAIL`, `FoldBase`).
- **Joining:** a device can join after a Pricing Owner rotation.
- **Rotation:** a new device must be confirmed by its own code.
- **Saves and caps:** quiet syncs stop saving every minute; shared items count against capacity.
- **Rate limits:** on relay and licence.
- **Privacy gates:** they scan WebSocket frames.
- **Screens and records:** plain-language sharing screens, and register entries R18 to R27.
- Migration `20261128120000_review_r2_deleted_workspaces.sql` is **locked** (26 Nov 2026) after CI #279 on `56f4fac`, CI #280 on `main` at `aed1b13`, and the user-run Restore Drill #28 (159 restore-mode checks, twice). 18 migrations are applied and 0 are pending. pgTAP plans 156 fresh and 159 restore checks.
- **It passed** [CI #279](https://github.com/Adityapawar5105/rebatehq/actions/runs/45844379547) and merged as PR #48.
- See docs/evidence/REVIEW_R2_VERIFICATION.md.

**Review R2, the rest (27 Nov 2026; built by Claude Code).**
- **Event quota:** a device whose person does not publish under the signed grid may send 20 relay events a minute and 2,000 a day (publishers keep 60 a minute). A refused send answers 429 `LIMIT`, not a rotation request.
- **R25:** keys of revoked devices no longer count toward the 1,000 device-key limit; the sharing panel warns from 50 of the 60 devices.
- **R24:** Supabase session cookies are HttpOnly, Secure in production and live 30 days (`lib/supabase/cookies.ts`).
- **R26 (mitigated):** chunk uploads are retried, a failed publish is retried by the background tick (not yet covered by a test), and the not-ready window uses the server's receive time.
- **R27:** a CI pass with `RELAY_ENABLED` off (`--relay-off-only`).
- **R23:** accepted and documented; no change.
- Migration `20261129120000_review_r2_relay_quotas.sql` is **locked** (28 Nov 2026) after CI #291 on `78b75e5`, CI #292 on `main` at `31987d4` and the user-run Restore Drill #29 (163 restore-mode checks). 19 migrations are applied and 0 are pending. Applied to staging on 28 Nov 2026.
- It merged as PR #53 (`31987d4`); CI #289 and #290 failed first on the new relay-off step itself (the old server kept port 3000; an import waited for an acknowledgement box).
- The independent security review (B5) is still the owner's to commission. See docs/evidence/REVIEW_R2_VERIFICATION.md.

**Production switched on (29 Nov 2026).** app.rebatehq.app serves Supabase `rebatehq-production` from its own Vercel project, `rebatehq-production` (17 secrets, builds production only), with its own Upstash limiter ($20 cap) and sign-in and invite email through Resend from `mail.rebatehq.app`. Staging moved to https://staging.rebatehq.app (the `rebatehq` project and Supabase `rebatehq-staging`). The owner's first production workspace has a Scale pilot licence until 28 Feb 2027. See PRODUCTION_SETUP.md.

**app.rebatehq.app on Vercel (28 Nov 2026).** The Cloudflare `app` CNAME points to Vercel; `APP_BASE_URL` is `https://app.rebatehq.app`. The Netlify site stays as a rollback for a week. 16 variables added by a Supabase integration (including the service-role key and database password) were removed from the Vercel project; the app reads none of them. See VERCEL_DEPLOYMENT.md.

**Review R3 (28 Nov 2026; built by Claude Code).**
- **Monitoring and contact:** an uptime workflow checks `/api/health` and `/login` twice an hour and opens an `uptime` issue on failure (PR #56); `security.txt`, and support@ and security@rebatehq.app forward to the owner.
- **Invite gate (B4, PR #57):** a CI pass sends a real invite through a local Resend receiver, accepts it and approves the device, with a Redis-backed rate limiter.
- **Production control plane:** Supabase `rebatehq-production` (`aabbpshdxwzexnqaoagi`, us-east-1, Free plan) has all 20 migrations, its own keys (git-ignored `.env.production.local`), the restricted `rebatehq_runtime_login` through the `aws-2` pooler, and Auth URLs for `https://app.rebatehq.app` only. The hosted pgTAP suite passed 164/164 twice. The app still serves staging; see PRODUCTION_SETUP.md.
- **Pre-pilot fixes (28 Nov 2026):** the Playground's 24 months end last month (`playgroundMonths`; the committed manifest is the output for `PLAYGROUND_REFERENCE_DATE`), so the 90-day cash leak never runs dry. Review flaws 10 to 16: Cancel stops only page jobs (`lib/vault/jobs.ts`); a size warning from 85% of the 512 MiB vault limit and its own over-limit message; a failed schema upgrade rolls back with its own message; the audit pack states what an unkeyed chain cannot prove; removing an Owner follows the editing rule; role-checked commands are refused while locked (only `backupStatus` passes, `LOCKED_ACTIONS`); rule approval rebuilds totals in one transaction, a failed rebuild after import is retried and then redone with the next change, and reconciliation writes an audit row. A deploy smoke test (`smoke.yml`) runs after each production deploy.
- **30-day tenant purge:** migration `20261130120000_r3_tenant_purge.sql` (**locked** 28 Nov 2026 after CI #304 on `532cd0b`, CI #305 on `main` at `db1a1d6` and the user-run Restore Drill #30 with `1..167`; 20 applied, 0 pending; applied to staging) adds `rebatehq_private.purge_deleted_tenant`; `scripts/purge-deleted-tenants.ts` is no longer suspended. It is a dry run by default; with `--apply` and `CONFIRM_TENANT_PURGE=YES` it deletes the workspace's encrypted `relay-packs` chunks through the Storage API, then its rows in 14 tables, keeping the audit log. See MIGRATION_RULES.md.

**Show the math on large workspaces (30 Nov 2026; built by Claude Code after the 29 Nov synthetic QA report).**
- Branch-level Show the math ran out of the 512 MB limit at 1M and 2M lines: its source-row page carried five per-row subqueries. `math()` in `lib/margin/views.ts` now picks the page from the grid's own columns and reads currency, quantity and the imported rebate for the 25 page rows only (`pageDetails`).
- `tests/margin-math-memory.test.ts` runs 200k lines under 128 MB (the old query fails it). The browser margin benchmark asserts that the branch rows agree with the branch margin and accepts 1M lines.
- Local Chrome benchmark: 2M lines pass (Show the math median 866 ms), 1M lines pass (460 ms). No schema, migration or blueprint change. See docs/evidence/QA_MATH_MEMORY_VERIFICATION.md.

**PDF document format, part 1 (30 Nov 2026; built by Claude Code on the owner's choices).**
- Every PDF is to use the shared format in `lib/pdf/document.ts`: title block, running header, "Page X of Y" footer, contents with page links and viewer bookmarks, keep-together blocks, and tables whose heading row repeats.
- Logos: internal reports show the workspace's company name and logo (the quote branding) in the header and the RebateHQ mark in the footer; documents for customers or vendors carry only the company's own name and logo.
- The Leak Report is the first on it: specific next steps (who acts, where in RebateHQ, a link to the evidence page), two-column method notes, and one page when there are no findings (the 29 Nov QA finding).
- Part 2 (quote, rebate agreement, negotiation sheet) and part 3 (Review Pack, weekly digest, audit cover) follow. No schema or migration change. See docs/evidence/PDF_FORMAT_PART1_VERIFICATION.md.
- Part 1 merged as PR #65 (CI on `2addf62`; the first run failed because a table cut "$108,243.79", and right-aligned cells are now never cut).

**PDF document format, part 2 (30 Nov 2026; built by Claude Code).**
- The customer quote and the rebate agreement are external: the company's letterhead only. The quote has a details panel, a repeating line table, terms and an acceptance block. The agreement has numbered clauses, and its settlement clause keeps with the side-by-side signatures.
- The negotiation sheet is internal (other vendors' prices, our tactics): headline figures and talking points worked out from its own figures, ranked by value.
- Quote branding is now "Document branding". No schema or migration change. See docs/evidence/PDF_FORMAT_PART2_VERIFICATION.md.
- Part 2 merged as PR #66 (CI on `521dd96`).

**PDF document format, part 3 (30 Nov 2026; built by Claude Code).** Every PDF now uses the shared format.
- The Review Pack and weekly digest open with a summary (headline figures, plain sentences) and recommended actions worked out from the pack's own figures, ranked by money at stake, each saying where in RebateHQ to act. One table per section follows.
- The audit pack cover shows the verification result in a coloured panel, the facts an auditor checks, the full latest hash and the files in the pack.
- No schema or migration change. See docs/evidence/PDF_FORMAT_PART3_VERIFICATION.md.
- Part 3 merged as PR #67 (CI on `1428ad9`). Every PDF now uses the shared format.

**Wide grids keep their first column in view (30 Nov 2026; built by Claude Code after the 29 Nov QA report).** `DataGrid` fixes the selection column and the first column on the left while the rest scrolls sideways (`stickyFirst`, default on; not on phones). The selection column's width is fixed in CSS (`--sel-w`). The browser gate's `gridsUi` checks it on the price grid. See docs/evidence/GRID_FIRST_COLUMN_VERIFICATION.md.

**Speed at the Scale tier after the 30 Nov QA retest (30 Nov 2026; built by Claude Code).** Worker and engine only; one line in `VaultApp.tsx`. Local timings on the QA laptop and fixtures, before → after:
- **1M-line CSV import:** amounts were parsed as 128-bit decimals six times per row; now 64-bit first, once (`amountDecimalSql`, `convertAmountParts`). Before the commit 63.9 s → 17.5 s; total 76.5 s → 29.3 s.
- **First report after unlock:** the copy for the first change waits for a quiet moment (`WARM_QUIET_MS`, `warmNow`), its INSERTs run as pending queries, and the engine starts during decryption; unlock shows three stages. First waterfall 6.3 s / 10.4 s (QA) → about 0.1 s at 1M and 2M. A read landing on the copy's final COMMIT still waits (3.6 s at 1M, 7 s at 2M).
- **Leak scan:** the discount rules read the lines three times instead of seven (`lf_rates`, `lf_cc`); cost-to-serve groups on key columns; the scan shows progress and can be cancelled (`progressEnd` event). 2M fresh 19.6 s → about 10 s.
- **Category within branch:** grouped once for page and counts (`gridPageGrouped`, drill-downs only). 2M 574 ms → about 310 ms; 1M under 300 ms.
- Tests: `leak-passes`, `studio-amounts`, `grid-grouped`, pinned to `7a733c4` output; the Chrome gate passed (73 groups). No schema or migration change. See docs/evidence/QA_SCALE_SPEED_VERIFICATION.md.
- **It passed** [CI #331](https://github.com/Adityapawar5105/rebatehq/actions/runs/46472777801) on `fe651f9` and merged as PR #70; `main` at `3a8193d` passed [CI #332](https://github.com/Adityapawar5105/rebatehq/actions/runs/46475698346) and the [deploy smoke test #11](https://github.com/Adityapawar5105/rebatehq/actions/runs/46475697963).

**UI audit S01, S06, S08, L01–L03 and the visual pass (4 Dec 2026; built by Claude Code; blueprint section 22, item 41).**
- **Reports:** one sidebar page each for Review packs, Leak Report, Recovery tracker, Team compliance, Audit and Benchmarks.
- **Top bar:** theme and language are out of it. They live in Settings › General and in the new workspace menu (`components/local/AccountMenu.tsx`), which every role gets.
- **Simulator:** it is `#pricing-simulator`, and `MOVED` in `subtabs.ts` redirects `#vendors-sim`.
- **Vendors:** labelled "Vendors & inventory", with sidebar groups.
- **Sidebar order:** `primarySection` puts a role's main section after Home.
- **Onboarding:** three steps on the create-vault screen, and a recovery check on Home.
- **Look:** Inter through next/font.
- **Docs:** `docs/UI_COMPONENT_RECIPES.md` and `docs/UI_TASK_TESTS.md`.
- No schema or migration change. See docs/evidence/UI_AUDIT_STRUCTURE_VERIFICATION.md.

**Team sharing switched on in production (4 Dec 2026, the owner's instruction for a test with a colleague).** `RELAY_ENABLED=true` on the Vercel project `rebatehq-production` (Production and Preview), redeployed. `/api/relay` now answers 401 to a signed-out request instead of 404. Set it back to `false` and redeploy to turn sharing off.

**Supplier claims settle by evidence (5 Dec 2026; built by Claude Code after the pre-pilot QA audit; blueprint section 22, item 42).** Audit blockers B1 (one remittance recorded twice closed a claim) and B2 ("Mark paid" cleared an unpaid balance) are fixed. One balance formula (`lib/rebate/settlement.ts`) feeds the review, the claims grid, statement matching and the finance CSV/XLSX (new `written_off` column). Mark paid is gone: payments, or an explicit "Settle the rest" write-off with a reason code, close a claim. The same reference twice on one claim is refused; on another claim of the same supplier it is a confirmed split. Retries reuse a request id. Voids show what they reverse and need a reason. Claims already closed are never rewritten: Settlement exceptions lists them and an audited Reopen corrects them. New commands `supplierPaymentCheck`, `supplierClaimAdjust`, `supplierClaimReopen`, `supplierSettlementExceptions`. Local vault **v26** adds columns to `claim_payments` only; no Supabase migration. See docs/evidence/SETTLEMENT_VERIFICATION.md.

**Pre-pilot screens (5 Dec 2026; built by Claude Code after the pre-pilot QA audit).** Settlement fixes merged as PR #79 (`main` at `cfa69a4` passed CI #351 and deploy smoke test #20); its last commit, the Review Pack claim totals on the settlement balance (`claimTotals`), was pushed after the merge and is carried in this branch.
- **Supplier claims:** the claims card ("Claims and balances") comes first with **Add claim**; the terms form opens only from Add claim or Edit draft, under the claims, with confirm, Save and Cancel in `uiStyles.stickyActions` so Save stays in view at 320 px.
- **Money:** guardrails take decimal amounts in the workspace currency and show the formatted floor beside Save; Quotes and guardrails share `MoneyInput` and `lib/money-text.ts`. Amounts are still stored in cents.
- **Seats:** Account › Licence picks a member by email with role and seat state; the server page passes members and seats, so no new request.
- **Headings:** Price Check's card is "Look up a price".
- **Full-capacity run:** `--full` measures 1M and 2M lines in a browser profile of its own, so the main vault's later checks finish.
- No schema, migration or worker command change. See docs/evidence/PREPILOT_SCREENS_VERIFICATION.md.

**Pre-pilot demo (6 Dec 2026; built by Claude Code, phase 3 of the pre-pilot fix plan).** Pre-pilot screens merged as PR #80 (`main` at `e2737dc` passed CI #356 and deploy smoke test #21).
- **Playground supplier case:** on Professional and Scale the Playground also loads the public walkthrough's fictional supplier (Harborline): a purchases file and two submitted claims, HAR-2026-Q3 ($1,300 with credit memo CM-3098 of $950 recorded, $350 owed) and HAR-2026-Q2 ($1,100, nothing received, past due). `lib/studio/playground-supplier.ts` reads `lib/rebate/public-sample.mjs`; claim ids start with `playground-` (`saveSql` takes an id for a new claim) so Remove sample data deletes them. Starter is unchanged.
- **Walkthrough:** a "Try this example in RebateHQ" section with "Supplier claims are in the Professional and Scale plans." and a link to `/home#rebates-claims`.
- Not built: the "Ask about a pilot" page, which waits for the owner's written terms. No schema, migration or worker command change. See docs/evidence/PREPILOT_DEMO_VERIFICATION.md.

**Licence diagnosis and token-hash links (6 Dec 2026; built by Claude Code, phase 4 prerequisites of the pre-pilot fix plan).** Pre-pilot demo merged as PR #81 (`main` at `754530f` passed CI #358 and deploy smoke test #22).
- **Why read-only:** "Reconnect to verify your licence" covered six failures. `VaultStatus.licence.problem` (`noReply`, `refused`, `unsupported`, `signature`, `scope`, `clock`, `expired`, `readonly`) gives each its own message, with `data-problem` and **Check again** on the top-bar line. `LicenceCheckError` carries the verifier's code; "unsupported" only when the browser cannot import a known Ed25519 key.
- **Clock:** a freshly received licence is checked on the server clock, measured from its signed issue time (`VaultLicence.now()`, up to 24 h); a saved one tolerates 5 minutes behind (`CLOCK_TOLERANCE_MS`, was 60 s).
- **Kept, not dropped:** an older licence from another tab is ignored, and a tab never saves an older one over a newer one. A refusal, a bad signature, or no reply with nothing saved still clears it. The worker keeps the vault's saved capacity (`vaultTier`), so capacity comes back with a late licence instead of staying at Starter.
- **Retries:** after a missed reply with nothing saved, 10, 30, 60 and 120 s (`LICENCE_RETRY_S`), and on tab focus or network return at most once a minute; same allowed request.
- **Token-hash links:** `/auth/callback` reads an invitation from the template's `next` (`inviteFromNext`, token only). Switching the production Magic link and Confirm signup templates waits for the owner's OK (PRODUCTION_SETUP.md).
- Production check: kevin's workspace is active on the server, and the live worker has the production verify key. The cause on that device is still unproven; the new line names it. No schema, migration or new request. See docs/evidence/LICENCE_DIAGNOSIS_VERIFICATION.md.

**Inbox section and team conversation (8 Dec 2026; built by Claude Code at the owner's request; blueprint section 22, item 43).** Licence diagnosis merged as PR #82 (`main` at `edd0bb0` passed CI #360 and deploy smoke test #23).
- **Inbox** is a sidebar section where Discuss works (sharing on or the lab, `collaborate`, Professional or Scale): **For you** (a message feed with "View the record"), **Team** (a conversation about no record; typing @ picks a teammate, `MentionComposer` in `components/local/InboxView.tsx`) and **Sharing** (the RelayPanel card, moved off Home).
- **Notifications:** the unread count on the Inbox link (`nav-badge`) and a Home card (`home-inbox`) until read, while the app is open.
- **Team key:** thread target `team`, pseudo-pack `TEAM_PACK`, sealed under the epoch's workspace key; every member reads it, Sales Reps included (SECURITY_REVIEW.md R28). The relay schema accepts `pack: "team"`.
- Relay gate: 19 checks (`inboxTeamUi`); its `open()` goes to `#inbox-sharing` first. No server change, migration or vault schema change. See docs/evidence/INBOX_VERIFICATION.md.

**Pilot request form (8 Dec 2026; built by Claude Code, phase 1 of the pre-pilot readiness plan).** The public `/walkthrough` has a "Request a pilot" form instead of a `mailto:` link: `POST /api/pilot-request` sends one email to support through the invitation email's Resend settings and **stores nothing** (no table, no migration). It is limited by the proxy's origin check, a hidden field, field and size limits and a rate limit that fails closed in production (5 an hour per address); `lib/pilot-request.ts` holds the validation and the email. A Playground link remains for workspaces that already have a Professional or Scale pilot: a new sign-up gets Starter, and pilot licences are operator-issued. Local checks only so far (10 unit tests, i18n/theme/brand tests, typecheck, build, the walkthrough gate in Chrome); a real email from production is not yet verified. See docs/evidence/PILOT_REQUEST_VERIFICATION.md.

**Guided first session (8 Dec 2026; built by Claude Code, phase 2 of the pre-pilot readiness plan).** After the Playground loads on a role and plan that can open Supplier claims, Home shows a "see the unpaid supplier credit" card, and Supplier claims shows a dismissible three-step guide while the Playground's `playground-` claims are in the list (`components/local/SupplierGuide.tsx`, `lib/rebate/sample-guide.ts`). The guide's figures are the public walkthrough's ($1,300 claimed, $950 received, $350 owed). Hiding it is remembered in `localStorage` only. A card, not a deep link, because the `#` part of a link does not survive the emailed sign-in. No schema, worker, licence or server change. Local checks only (4 new unit tests, i18n and theme tests, typecheck, the activation scenario of the lab gate through the new `--activation-only` flag, `guideUi`); it then passed all five checks in [CI run 48071026386](https://github.com/Adityapawar5105/rebatehq/actions/runs/48071026386) on `75a7083` and merged as PR #87. See docs/evidence/GUIDED_FIRST_SESSION_VERIFICATION.md.

**Statement header spellings (8 Dec 2026; built by Claude Code, phase 3 of the pre-pilot readiness plan; follows Guided first session, PR #87 on `main` at `075c46c`, CI green).** Reconcile supplier credits reads the six statement columns by heading, in any order, with a fixed list of common spellings (Vendor, Credit memo #, Date, Credit amount, Curr, Claim ref and similar), and shows "How RebateHQ read your columns" before any credit is recorded. A refusal names the column count, the unrecognised heading and its column number, two columns that read as one field, the 200-row limit, an empty statement, or the two suppliers found. Every other rule is unchanged (one supplier, one sheet, no formulas, 200 rows, 256 KB, workspace currency, no fuzzy supplier matching). No schema, migration, command or licence change. Local checks only so far (typecheck, `tests/supplier-statement.test.ts`, i18n); CI and the browser gates have not run. See docs/evidence/STATEMENT_HEADERS_VERIFICATION.md.

**Import at the plan limits (10 Dec 2026; built by Claude Code after the independent QA report of that date; QA items RHQ-02 and RHQ-05).** A single sales file at the advertised capacity (Professional 1,000,000 lines, Scale 2,000,000) was accepted in review and then ran out of DuckDB's 512 MB (Professional failed at commit, Scale in review; 999,999 and 1,999,999 too). Reproduced on unpatched `main`, then fixed: a sales file with no header-joined fields is typed straight from its converted CSV with raw cells kept only for rejected rows, IDs are deduplicated before the vault check, and lines are inserted in slices of 50,000 inside one transaction. The core of it is QA's local patch, reviewed; added here are `tests/import-memory.test.ts` (300,000 lines under 176 MB, with the old path proven to fail), `scripts/test-capacity-boundary.mjs` (the boundary check through the real Import Studio, with a browser restart) and a specific out-of-memory message in en/es/fr. Six boundary cases pass in Chrome (Professional 999,999 / 1,000,000 / 1,000,001 and Scale 1,999,999 / 2,000,000 / 2,000,001). No schema, migration or blueprint change. It then passed all five checks in [CI run 48499626525](https://github.com/Adityapawar5105/rebatehq/actions/runs/48499626525) (including the Chromium and Firefox gates) and merged as PR #89 on 10 Dec 2026. Header-joined files at the cap, heavily rejected files, multi-file batches and report timings after the sliced insert are not verified, and the capacity figures stay targets until they are. See docs/evidence/QA_IMPORT_CAPACITY_VERIFICATION.md.

**QA small fixes (10 Dec 2026; built by Claude Code, phase 2 of the plan from the independent QA report; QA items RHQ-01 and RHQ-04).** RHQ-01: the worker build (`scripts/build-spike.mjs`, run by `pnpm dev` and `pnpm build` before Next.js reads `.env.local`) embedded an empty licence key when `NEXT_PUBLIC_LICENCE_VERIFY_KEY` lived only in `.env.local`, so the lab refused its own licence. It now takes the key from the shell, then `.env.local`, then `.env` (`scripts/lab-env.mjs`), and a lab build with no key stops with a message; other builds are unchanged. README step 2 says so. RHQ-04: Starter saw "Customer rebates require Professional or Scale." on Review packs and on Team compliance; each page now names itself (`cadence.reviewNeedsPro`, `cadence.scoreNeedsPro`, en/es/fr). The gating itself was right (blueprint section 14). No schema, migration, command or licence change. Local checks (typecheck, `tests/lab-env.test.js`, `tests/tier-notices.test.ts`, i18n and theme tests, and a worker build with the key only in `.env.local`); it then passed all five checks in [CI run 48508131089](https://github.com/Adityapawar5105/rebatehq/actions/runs/48508131089) and merged as PR #90 on 10 Dec 2026. See docs/evidence/QA_SMALL_FIXES_VERIFICATION.md.

**Failed saves keep their cause (10 Dec 2026; built by Claude Code, phase 3 of the plan from the independent QA report; QA item RHQ-03).** The QA report saw "The change is in memory but could not be saved. Free disk space and retry Save" with 204 GiB free, during long journeys with other browsers open. `save()` threw the cause away. `lib/vault/save-errors.ts` now reads the browser's error name only (never its message): quota, busy (another window or a busy profile), blocked, or other, each with its own message in en/es/fr that still says the change could not be saved, and a "busy" or "other" failure is retried twice (300 ms, 1.2 s) before the person is told; a full store or a refusal is not retried. "Save the pending change first" now says to use Retry Save. The failure itself was not reproduced: QA's 21-step journey passed alone on this build. One measured candidate: a non-persistent Chrome context reports a 10,240 MiB quota but failed a single OPFS write at 480 MiB, so the quota the app can read can overstate what a private window accepts. No schema, migration, command or licence change. Local checks (5 new tests; 83 JS and 496 TS tests pass; typecheck; the journey); it then passed all five checks in [CI run 48516303678](https://github.com/Adityapawar5105/rebatehq/actions/runs/48516303678) and merged as PR #91 on 10 Dec 2026. See docs/evidence/QA_SAVE_FAILURES_VERIFICATION.md.

**QA control-plane gap (10 Dec 2026; built by Claude Code, phase 4 of the plan from the independent QA report).** The QA pass had no Docker, so sign-in, seats, devices, invitations and sharing between people were reported blocked. CI exercises each of them against a real local Supabase stack (authenticated vault gate, invitation gate, relay gate with three device keys, pgTAP, `tests/licence-api.test.ts`); what only the hosted app can show (production email template and delivery, a link opened on a second device, a real invitation, two people over the production relay, the offline allowance on a real device) stays with the owner's hosted rehearsal, which needs the owner's OK for each production step. `docs/QA_LOCAL_STACK.md` is how to run the same stack on a QA machine, written from `ci.yml` and not yet run on Windows (this machine has no Docker either). Production was serving `e50ed17afc19` (the merge of PR #91) on 10 Dec 2026, `/api/health` 200 and `/api/relay` 401 signed out. Documentation only: no code, schema, migration or licence change.

**Logo and role drafts (10 Dec 2026; built by Claude Code after the owner's first two-person staging test, batch A).** The vault shell's logo was a full-page link to `/home`, which reloaded the app and locked the vault; it is now an in-app `#home` link (the Settings account pages stay separate server pages and still lock, marked by the leave arrow; bringing them inside the shell is batch C). With sharing on, a role change is a draft until new keys are published; People and the sharing grid now keep a warning with a Publish new keys button to `#inbox-sharing`, and four messages that still said Home › Shared inbox now say Inbox › Sharing. The owner's exact "role did not change" case is not proven (a draft not yet published is the likely cause). Batch B (invites with all in-app roles, restore in Settings) and batch C (the Settings layout and the account pages) followed below. No schema, migration, worker command or licence change. **It passed CI** in [run 48610036664](https://github.com/Adityapawar5105/rebatehq/actions/runs/48610036664) on `19afc72` (PR #94, merged 11 Dec 2026), including the new `logoStaysUnlocked` gate step. See docs/evidence/NAV_AND_ROLES_VERIFICATION.md.

**Invitations with every RebateHQ role, and restore from Settings (11 Dec 2026; built by Claude Code after the owner's first two-person staging test, batch B).** The invite form (Account › Users and invitations) lists the six RebateHQ roles other than Owner and sends the workspace access each needs (`lib/invite-roles.ts`: Pricing Owner, Sales Manager and Admin to Manager; Pricing Manager and Accountant to Analyst; Sales Rep to Rep). The server still stores only owner, manager, analyst or rep; the chosen role is remembered in the Owner's browser and People suggests it once the person joins. No migration, and the vault page makes no new request. Settings › Security › Encrypted backup and restore can restore a backup into an unlocked vault (new worker command `backupReplace`, capability `backup`, classified `any` in `lib/sharing/governed.ts` so a receiving seat is refused): a safety copy is downloaded first, the backup's passphrase is required and the word REPLACE (REEMPLAZAR, REMPLACER) is typed. The backup is authenticated and checked before anything is replaced, an unusable backup leaves the vault unchanged, and the page shows counts before and after. No schema or Supabase change. Local checks: 504 TypeScript and 83 JavaScript unit tests, typecheck, and the Chromium lab gate on a local production build (75 checks including `settingsRestore`). **It passed CI** in [run 48631731624](https://github.com/Adityapawar5105/rebatehq/actions/runs/48631731624) on `44e7851` (PR #95, merged 11 Dec 2026); its first run failed in the invitation gate (the role select now lists RebateHQ roles; the gate was corrected). See docs/evidence/INVITE_ROLES_AND_RESTORE_VERIFICATION.md.

**Settings one card per page; the vault stays unlocked across app pages (11 Dec 2026; built by Claude Code after the owner's first two-person staging test, batch C, stacked on batch B).** Settings is eleven pages in three sidebar groups (General, Security and storage, Team), one card each; `#settings-general` and `#settings-team` keep their meaning and `#settings-security` redirects to `#settings-backup` (`MOVED`). Opening an account page (Users, Licence, Workspace, Audit) from the vault and coming back no longer asks for the passphrase: `lib/vault/shared-client.ts` keeps one vault worker for the life of the browser page, the vault view hands it on (`detach`) and the returning view takes it over (`rebind`), and `components/ui/AppLink.tsx` moves with the client router only while a vault is running (an ordinary page load otherwise, so each page keeps its own Content-Security-Policy). The page-hide lock is registered with the worker, so it holds while the view is detached (found by an automated security review). Nothing is stored; a reload or sign-out still ends the worker. A lab-only second page, `/lab/elsewhere`, lets the gate prove it. No schema or Supabase change. **It passed CI** in [run 48635831264](https://github.com/Adityapawar5105/rebatehq/actions/runs/48635831264) on `df83b6b` (PR #96, merged 11 Dec 2026), including the first authenticated run of the leave-and-return step. See docs/evidence/SETTINGS_AND_SHELL_VERIFICATION.md.

**Sign in / Create account tabs (10 Dec 2026; built by Claude Code after the owner's staging test).** `/login` has two tabs with their own heading, intro, button and "check your inbox" text (en/es/fr); `?mode=create` opens the second. Both send the same emailed-link request and the mode is not sent, so the page still cannot reveal whether an address has an account. An invitation link keeps its single path. No password sign-in was added (it would need a blueprint change and a design: reset flow, strength rules, MFA, and a second secret beside the vault passphrase). Supabase's hourly email limit that blocked the staging test is the built-in sender's (2 an hour per project); staging needs custom SMTP like production. Local checks only (typecheck, 18 focused tests, browser look at desktop and phone); It then passed all five checks in [CI run 48548415946](https://github.com/Adityapawar5105/rebatehq/actions/runs/48548415946) on `151555e` (11 Dec 2026, before a rebase onto the new `main`). See docs/evidence/LOGIN_TABS_VERIFICATION.md.


**Open Playground, Phase 0 and Phase 1 (11 Dec 2026; built by Claude Code on the owner's approved plan, options P1–P9; blueprint section 22, item 44).** https://try.rebatehq.app opens RebateHQ on the fictional sample distributor with no sign-in, licence or passphrase. Nothing is saved or sent.
- **Worker** (`lib/vault/demo.ts`, `demoStart`): an in-memory demo vault, only on build-time allow-listed origins (never `app.`). It has a built-in Scale entitlement that no signed licence can replace. `DEMO_BLOCKED` (40 commands, refused before any role check) covers saved-vault, backup, folder, ERP export, sharing, relay, benchmark and licence commands. Save and background jobs are no-ops. PDFs are watermarked "SAMPLE".
- **Page:** demo mode in `VaultApp`, with a sample bar showing the Scale list price and Request a pilot, a five-step tour and plan badges (`planOfPage`). `DEMO_HIDDEN` pages are left out.
- **Static build:** `PLAYGROUND_BUILD=1` builds only `*.try.tsx` routes. `scripts/build-playground.mjs` adds the gzipped engine (Cloudflare Pages' 25 MiB file limit; the pin is checked after unzipping) and `_headers` (a CSP limited to its own origin, inline scripts by hash, `Cache-Control: no-transform` so the zone's Web Analytics beacon is not injected).
- **Hosting:** Cloudflare Pages project `rebatehq-try` builds `main`, with custom domain `try.rebatehq.app`.
- **Gate `tryUi`:** CI job "Playground static build and tryUi gate", needed by `verify`, in Chromium and Firefox. It checks that the page talks only to its own origin with no cookies, that the planted leaks match the manifest, 16 refused commands, HAR-2026-Q3 with $350.00 owed, nothing left in storage after the tab closes, and refusal off the allow-list.
- **Status:** PRs #98–#101 merged after CI #396, #397, #399 and #403. No vault schema or Supabase change. The public walkthrough links to the Playground. Phases 2–4 (the owner's own export, pilot hand-off, hardening) and the website button (`rebatehq-site`) are not done. See docs/evidence/OPEN_PLAYGROUND_VERIFICATION.md.

**Team chat retired (14 Dec 2026; built by Claude Code at the owner's request; blueprint section 22, item 45).** Companies use their own chat tools, and chat's encryption and key handling made sharing too complicated.
- **Removed:** Inbox › Team and Inbox › For you, the Discuss buttons and threads on records, tasks, mentions in the team conversation, profile photos, the unread badge, the Home inbox card and the Playground's sample team; the worker commands `threadList`, `inboxState`, `inboxSeen`, `activityFeed`, `relayThread*` and `relayProfile`; `lib/sharing/threads.ts`, `components/local/Threads.tsx`, `components/local/InboxView.tsx`, `lib/ui/demo-team.ts`.
- **Kept:** Quotes › Approval inbox, and Inbox › Sharing (device keys, shared references, approval requests, decisions and their comments, data pack publishing). Inbox is hidden in the open Playground; `#inbox-team` and `#inbox-for-you` redirect to `#inbox-sharing`.
- **Older logs:** thread events already in a relay log still parse, are skipped by the fold and never count as rejected (`tests/relay-chat-retired.test.ts`).
- No server change, migration or vault schema change. SECURITY_REVIEW.md R28 is closed. Relay gate: 18 checks (`chatRetiredUi`).

**Team chat retired, merged (14 Dec 2026).** PR #123 merged (`8737c9a`) after CI #478; `main` passed CI #479 and deploy smoke test #64.

**Simple sharing, part 1 (15 Dec 2026; built by Claude Code on the owner's approved plan, `docs/SIMPLE_SHARING_PLAN.md`; blueprint section 22, item 46).**
- **Approvals in Quotes:** a pending quote is sent for approval from the quote (`quoteShare` takes the approvers and requests the approval in the same step); the approver decides in Quotes › Approval inbox › "Sent to you from other devices" (`quoteRelayInbox`, rep-safe; `quoteRelayDecide`, needs `quoteApprove`). A device that has not joined gets an empty answer with no server call.
- **Settings › Sharing** (`#settings-sharing`) replaces Inbox › Sharing, as a card on the page. Settings now opens for the `collaborate` capability while sharing is on; people who do not manage the workspace see only General and Sharing.
- **Removed:** the Inbox section, "Share a reference", comments and mentions on shared references, the worker command `relayComment`. Old events still fold. Old Inbox addresses open Settings › Sharing.
- No server change, migration or vault schema change. Relay gate: 18 checks, approvals through real quotes on the Playground's C-0001 and P-00001 with a T08/Valves floor; the manager is a Sales Manager under the grid. Part 2 (automatic joining, the optional code check in the signed grid, automatic publishing) is not built. See docs/evidence/SIMPLE_SHARING_VERIFICATION.md.

**Simple sharing, part 1 merged (15 Dec 2026).** PR #124 merged (`7efcf01`) after all five checks passed, including `verify`.

**Simple sharing, part 2a: automatic publishing (15 Dec 2026; built by Claude Code; blueprint section 22, item 47).** On a publisher's device, a governed write (dispatch, and the folder pickup's import) calls `sharedChanged`, which schedules a publish about a minute after the last change and at least five minutes after the previous one (`AUTO_PUBLISH_QUIET_MS`, `AUTO_PUBLISH_GAP_MS`). The worker's 60-second tick runs it even when the doorbell's slow poll would skip; `publishAll(…, auto)` sends nothing when nothing changed. Kept in memory only. No server change, migration or schema change. See docs/evidence/SIMPLE_SHARING_VERIFICATION.md part 2a. Part 2b (automatic joining, the code-check setting) is next.

**Simple sharing, part 2a merged (15 Dec 2026).** PR #125 merged (`b179b72`) after all five checks passed, including `verify`.

**Simple sharing, part 2b: joining with one Approve (15 Dec 2026; built by Claude Code; blueprint section 22, item 48; SECURITY_REVIEW.md R29).**
- `relayAuto` (page → worker, only while the server has sharing on; the lab only with the `rebatehq.lab.relayAuto` flag the relay gate sets): registers this device's key if the directory lacks it and joins when keys are waiting (`RelaySession.autoJoin`, trusting a server-listed Owner key). The background tick repeats it while not joined (every minute; every five minutes while registration is refused).
- A grid Owner's device polls every minute and runs `RelaySession.autoRotate` with `autoGridFor` (last signed grid, newcomers as Sales Reps; draft untouched, then `rebaseDraft`), at least five minutes apart with back-off; it drops its own stale pending epoch first.
- `Grid.requireCode` (optional, in `gridBody` only when true): off by default; when on, only removals renew keys by themselves and joiners type the Owner's code. Set on the Start card (`relayRotate` `requireCode`) or in Who receives what.
- The vault gate allows exactly the registration requests (POST action `register`, GET `mode=directory`). No server change, migration or schema change. See docs/evidence/SIMPLE_SHARING_VERIFICATION.md part 2b.

**Stress test plan, Phase 0 (15 Dec 2026; built by Claude Code on the owner's instruction to follow the 15 Dec stress test and fix plan phase by phase; blueprint section 22, item 49).**
- **F3, automatic joining opt-in:** the signed grid carries `autoJoin` or `requireCode` (never both). A grid with neither keeps the device code check, so no existing workspace switched to automatic joining without its Owner; `autoJoinOn` and `codeCheckField` in `lib/relay/protocol.ts`. Settings › Sharing shows an Owner the mode (`relay-join-mode`). SECURITY_REVIEW.md R29 updated.
- **F2, remove member and cancel invite:** `lib/team-admin.ts` (`removeMember`, `restoreMember`, `cancelInvite`), `DELETE /api/users/[userId]`, `PATCH` with `{status:"active"}`, `DELETE /api/invites/[inviteId]`; Account › Users and invitations has Remove (with a confirm step), Restore access and Cancel invitation. Removal suspends the membership, revokes devices and releases the seat unless a sharing device key holds it. Audited. No migration.
- **F5, F6:** `components/local/useNearError.tsx` shows a refused Review, Import or Playground check beside its button with focus; `FileView.noData` flags a header-only file at mapping and review.
- **F7:** worker command `demoRestore` (demo only) puts the Playground sample back after a refused own-file check; `Studio.hold()` keeps the staged file.
- **F1 (part):** the pilot form links the privacy notice and pilot terms (`lib/legal.ts`). The legal text itself is the owner's to publish on rebatehq-site.
- Tests: `tests/team-admin.test.ts`, `tests/import-no-data.test.ts`, `tests/relay-auto-join.test.ts`; invitation gate steps 7 and 8 (remove, cancel), Playground gate `refusalInView` and `headerOnly`, walkthrough gate legal links. See docs/evidence/STRESS_PHASE0_VERIFICATION.md.
- **Merged:** PR #128 passed CI #489 on `e90d141`; the owner merged it (`feae1a5`), and `main` passed CI #490 and deploy smoke test #69.

**Stress test plan, Phase 1 (15 Dec 2026; built by Claude Code; the owner asked for each phase to be merged once its CI passes; blueprint section 22, item 50).**
- **F4:** the open Playground offers "Check the N valid rows and leave the M others out" after a refusal for bad rows (`studioCommit` with `acknowledge`); the result shows the counts (`own-left-out`) and the left-out rows' download.
- **F8:** currency refusals name the row, the value and the column (`own.currencyMismatch`, `own.currencyBlank`, `own.currencyUnsupported` in `lib/studio/studio.ts`); the mapping screens show the currency column (`own-currency-column`, `studio-currency-column`).
- **F9:** `xlsx` installs from `vendor/npm/xlsx-0.20.3.tgz` (same sha512 as the CDN copy); the lockfile was edited by hand for that entry only.
- **F11:** `docs/PILOT_REHEARSALS.md`, the owner's rehearsal sheet; nothing in it has been run.
- **F12:** `UNREVIEWED` and draft labels in `LOCALE_NAMES` (`lib/i18n/core.ts`); `prefs.unreviewed` note.
- **F19:** `relay-onboarding-state` marker; the vault gate waits on it instead of sleeping.
- Tests: `tests/stress-phase1.test.ts`; Playground gate `validRowsChecked` and `currencyNamed`. See docs/evidence/STRESS_PHASE1_VERIFICATION.md.
- **Merged:** PR #129 passed CI #491 on `683cdff`; merged at the owner's instruction (`7003046`), and `main` passed CI #492 and deploy smoke test #70.

**Stress test plan, Phase 2 (15 Dec 2026; built by Claude Code; blueprint section 22, item 51).**
- **F10, compaction of shared data:** after a snapshot, the publisher's device calls the relay action `compact` (`RelaySession.packCompact`, `VaultService.compactPack`), which runs `public.relay_pack_compact` (new migration `20261216120000_stress_f10_pack_compaction.sql`, **locked** 16 Dec 2026 after CI #493, CI #494 on `main` and Restore Drill #31 with `1..170`; 21 applied, 0 pending; applied to staging and production on 16 Dec 2026): publisher-only, keeps a snapshot of the latest epoch, removes the pack's older versions, one audit row. A missing function answers "nothing removed". `packReceive` re-anchors at the snapshot after a gap and refuses a delta after one. `scripts/purge-compacted-pack-chunks.ts` (operator, dry run by default) deletes the chunks of removed versions through the Storage API. pgTAP plans 167 fresh and 170 restore checks (`supabase/tests/sharing_compact.sql`).
- **F13 to F17, import polish:** `binaryFormat` in `lib/studio/text.ts` refuses non-text files renamed as text; `numericColumns` limits derived mapping options; `CURRENCIES` leaves out withdrawn and non-cash codes (`STORED_CURRENCIES`, `currencyChoices` keep a stored one working); new header aliases in `lib/studio/mapper.ts`; `components/ui/readable.ts` renders worker messages in `Notice` and field errors.
- **F18, F20:** behaviour tests replace two money-path source matches; time limits on the two mocked quote tests; README on Vercel; `.github/pull_request_template.md` and `tests/pr-template.test.js`.
- Tests: `tests/stress-phase2-import.test.ts`, `tests/sharing-compaction.test.ts`. See docs/evidence/STRESS_PHASE2_VERIFICATION.md.
- **Merged:** PR #130 passed CI #493 on `d52ffd7`; merged at the owner's instruction (`49bea6f`), and `main` passed CI #494 and deploy smoke test #71. The records PR #131 was merged by the owner.

**QA retest, Phase 1: a test file can no longer stall a run (16 Dec 2026; built by Claude Code on the owner's instruction after the QA retest of that date, items F18 and N9).**
- **Cause of the missed limit:** the unit tests run DuckDB-Wasm's blocking build, so a query that never returns holds the thread and a test's own `timeout` cannot fire. The runner's `--test-timeout` stops such a file on Node 22.23.5 but not on Node 24.22.1 (measured).
- **Watchdog:** `tests/helpers/watchdog.mjs`, loaded with `--import` by `pnpm test` and `pnpm test:unit`, stops a test file still running after `TEST_FILE_LIMIT_MS` (180 s) from a worker thread and names it. `TEST_TRACE=1` prints each command and query in `tests/quotes.test.ts`.
- **Node 22 in CI:** the `unit-node22` job (Node 22.23.5, QA's version) runs `pnpm test`, and `verify` needs it.
- **Guard:** `tests/test-runner-limit.test.js` with `tests/fixtures/blocking-test.fixture.mjs`. The QA hang itself is not reproduced (Node 22 and 24, four time zones, the full suite); its cause is not known. No app code, schema, migration or blueprint change. See docs/evidence/RETEST_PHASE1_VERIFICATION.md.

**QA retest, Phase 2: import fixes (16 Dec 2026; built by Claude Code; blueprint section 22, item 52; QA items F8, N8, N2, N6).**
- **F8:** a row whose currency column is blank, unsupported or another currency is left out with its reason (`Normalizer.rejectRow`, `issue.row.currency*`) and goes to Fix Later; the other rows load and the Playground offers "Check the N valid rows". A file with no row in its chosen currency is still refused whole (`own.currency*`).
- **N8:** `unlikelyValues` in `lib/studio/studio.ts` warns (`import.datesOutOfRange`, `import.amountsOutOfRange`) about valid sales rows dated before 1 January 20 years back or over a year ahead, and lines of 100 million or more (`UNLIKELY_LINE_CENTS`). They load; `cleanForAuto` keeps such a pickup for review. The Playground shows the warnings (`own-warnings`).
- **N2:** `FileView.moneyColumns` (was `numericColumns`) leaves out number columns whose heading is an identifier (`identifierHeader` in `lib/studio/mapper.ts`).
- **N6:** Ln, Ln no, Line nbr, Seq no and similar are line-number aliases.
- Tests: `tests/retest-phase2-import.test.ts`; Playground gate `currencyNamed` (rewritten) and `rangeWarnings`. No schema, migration or licence change. See docs/evidence/RETEST_PHASE2_VERIFICATION.md.

**QA retest, Phase 3: copy and polish (16 Dec 2026; built by Claude Code; QA items N3, N4, N5, N7).**
- **N3:** the Playground points to Back to the sample instead of "Reload the page" (`own.replaces`, `own.home.role`).
- **N4:** a file refused as it is read names itself ("report.csv is not a CSV or text file…", code `NOT_TEXT`, no repeated prefix) and shows under the drop zone with focus (`own-pick-error`; `studio-add-error` in the full Import Studio).
- **N5:** the column help and `issue.useANonNegative` say currency signs, codes and thousands separators are removed, as `cleanNumber` does.
- **N7:** `own.loadValid` is plural ("leave out the one row that failed"); picking an own file closes the Playground tour for the tab (`closeTour`), so a refused check that puts the sample back does not reopen it.
- F12 unchanged (es and fr stay labelled drafts). Tests: `tests/retest-phase3-copy.test.ts`; Playground gate `tourStaysClosed`, `pdfRefusalInView`. No schema, migration, command, licence or blueprint change. See docs/evidence/RETEST_PHASE3_VERIFICATION.md.

**CI #506, Node 24's native exit crash (16 Dec 2026; built by Claude Code at the owner's request).** `main` after PR #136 failed because the known V8 abort while a WebAssembly test process exits ("jit_page_->allocations_.erase", since CI #194) hit the unit run and its one full rerun; no test failed. A first guess (the watchdog's worker thread) was disproved by the same crash without it and undone. Both unit steps now run `scripts/ci-unit-tests.mjs`: `pnpm test`, the CPU model and whether it has memory protection keys (`pku`), and, when the only failures are whole files that crashed with that signature (`classify`, `tests/ci-unit-tests.test.js`), a rerun of just those files at most twice (plus the TypeScript suite if a JavaScript file crashed). A test failure is never rerun. The V8 cause is not fixed. See docs/evidence/RETEST_PHASE1_VERIFICATION.md.

**Stress test of 17 Dec 2026, Phase 0a (17 Dec 2026; built by Claude Code on the owner's instruction; items S1, S3, S4, S5).**
- **S3, the Quote Desk test hang (the QA retest N9 cause):** the test helper let DuckDB download its ICU extension for `current_date`, which never returns without network access. `tests/helpers/duckdb-node.ts` turns extension autoload off as `lib/vault/engine.ts` does, and the test works out dates in JavaScript. Reproduced with no cache and no network, then fixed (13 of 13 in 4.9 s); guard `tests/duckdb-helper.test.ts`.
- **S1, two Owners demoting each other:** `lockOwners` in `lib/team-admin.ts` locks every active Owner row in one order before a role change (`changeRole`, moved from the route) or a removal; the person acting must still be an Owner once the lock is granted (`api.users.noLongerOwner`). `scripts/test-owner-race.ts` fires the changes at once on a real Postgres; CI runs it in the database job.
- **S4:** `hasLiveWorkspace` ignores deleted workspaces, so an Owner who deleted their only workspace can create a new one.
- **S5:** the vault checks a fresh licence against the reply's `Date` header (`serverTime`), not the licence's own issue time; without one, the device clock.
- No migration, schema, blueprint or vault change. See docs/evidence/STRESS_DEC17_PHASE0A_VERIFICATION.md.

**Stress test of 17 Dec 2026, Phase 0a merged; the smoke test (17 Dec 2026).** PR #140 merged as `d8cd15b`; CI #515 passed. Deploy smoke test #81 failed `not-deployed`: Vercel built `d8cd15b` only under the working branch, pushed at the merge commit about 15 s after the merge, so production stayed on `de60e6e`. With the owner's permission `main` at `d8cd15b` was deployed to production, and smoke test #82 passed (issue #141 closed). The working branch is no longer pushed at a merge commit before Vercel's `main` deployment of it exists.

**Stress test of 17 Dec 2026, Phase 0b (17 Dec 2026; built by Claude Code; items S2, S6, S7; blueprint section 22, item 53).**
- **S2:** `needsApproval` in `lib/quotes/quotes.ts`: for a person who sees cost, a line below cost is red (reason and approval on submit) with or without a guardrail; a Sales Rep is never judged on cost (decision 16), and their line with no guardrail is red below the book price or with no book price. "Red: needs approval" where no floor is crossed.
- **S6:** `useNearError` on Pricing guardrails, Price Check (a new check clears the old result), quote line changes, Submit and decisions; supplier payment and write-off errors in their own form, with focus.
- **S7:** "Check my file" no longer ticks "I checked this mapping" (`own.confirmFirst`).
- Playground gate `mappingLeftToYou` and `errorsInView`. No vault schema, migration or licence change. See docs/evidence/STRESS_DEC17_PHASE0B_VERIFICATION.md.

**Stress test of 17 Dec 2026, Phase 0b merged (17 Dec 2026).** PR #142 merged as `7e6c512`; CI #517 and deploy smoke test #83 passed, and production and staging serve `7e6c512`.

**Stress test of 17 Dec 2026, Phase 1a (17 Dec 2026; built by Claude Code; items S8, S23, S9, S10, S22, S26).**
- **S8, S23:** `errorResponse` answers a failed input check or an unreadable value with 400 and a duplicate, a row in use or a simultaneous change with 409 (`api.request.*`); the licence routes use `safeParse`, answer an unknown device with 404, a removed device approved again and a seat for a non-member with 409 (`api.licenceAdmin.revokedStays`, `notAMember`); sign-in and create workspace keep the request reader's 400 and 413.
- **S9:** `pricingOwner` refuses a Sales Rep or a person with no role (`vault.pricingOwnerIsRep`); `capsFor`, `publisherRole` and `checkGrid` never give a named Sales Rep the Pricing Owner's rights, publishing or cost (decision 16); a vault Owner may rename a Pricing Owner who is a Sales Rep.
- **S10:** a licence reason that is a code is read as that code, and a bare identifier is never shown.
- **S22:** off Vercel `clientIp` no longer reads `x-real-ip`; `originVerdict` compares the scheme too (`X-Forwarded-Proto`, else the server's).
- **S26:** fast-xml-parser 5.12.1 (lockfile edited by hand for it, `fast-xml-builder` 1.3.2 and `is-unsafe` 2.0.3).
- Tests: `tests/stress-dec17-phase1a.test.ts`; `tests/subtabs.test.ts` and `tests/relay-sharing.test.ts` changed on purpose for S9. No vault schema, migration or blueprint change. See docs/evidence/STRESS_DEC17_PHASE1A_VERIFICATION.md.

**Stress test of 17 Dec 2026, Phase 1a merged (17 Dec 2026).** PR #143 merged as `f505918`; CI #519 and deploy smoke test #84 passed, and production serves `f505918`.

**Stress test of 17 Dec 2026, Phase 1b (17 Dec 2026; built by Claude Code; items S14 and S11).**
- **S14:** `tests/worker-fuzz.test.ts` sends eight malformed shapes to every worker command; refusals must be our own errors. Fixed: `sqlText` refuses non-text (`vault.badInput`), grid paging falls back on a non-number (`whole` in `lib/grid/sql.ts`), `competitorAdd`, `marginBridge` and `pricePlan` check their `input` after the plan check (`inputObject`), `benchShared` refuses a malformed payload plainly. Five commands that need browser storage are not fuzzed.
- **S11:** quantities up to 999,999,999.9999, typed (quotes, Price Check) or imported (`MAX_QUANTITY_DIGITS`); a quote line under a trillion (`MAX_LINE_CENTS`, `quote.lineTooLarge`); report SQL widens quantities to `DECIMAL(38,4)` before scaling, so older vaults still total.
- Tests: `tests/worker-fuzz.test.ts`, `tests/stress-dec17-phase1b.test.ts`. No vault schema, migration or blueprint change. See docs/evidence/STRESS_DEC17_PHASE1B_VERIFICATION.md.

**Stress test of 17 Dec 2026, Phase 1b merged (17 Dec 2026).** PR #144 merged as `d508b75`; CI #521 and deploy smoke test #85 passed, and production serves `d508b75`.

**Stress test of 17 Dec 2026, Phase 1c (17 Dec 2026; built by Claude Code; items S12 and S13).**
- **S12:** `sheetList` in `lib/studio/sheets.ts` finds the sheets Excel hides; Import Studio opens the first visible sheet, names the hidden ones (`sheet.hiddenSkipped`, `sheet.hiddenChosen`) and labels them in the sheet picker.
- **S13:** a percent-formatted Excel cell is read as shown (`isPercentFormat`, `percentText`, in `sheetGrid` and the streamed reader); `cleanPercent` reads "5%" in the rebate rate and in a discount mapped as a percent or a fraction of list; a "%" discount column of 0-1 shares is suggested as a fraction.
- Tests: `tests/stress-dec17-phase1c.test.ts`. No vault schema, migration or blueprint change. See docs/evidence/STRESS_DEC17_PHASE1C_VERIFICATION.md.

**Stress test of 17 Dec 2026, Phase 1c merged (17 Dec 2026).** PR #145 merged as `d6562db`; CI #523 and deploy smoke test #86 passed, and production serves `d6562db`.

**Stress test of 17 Dec 2026, Phase 1d (17 Dec 2026; built by Claude Code; items S15 and S19).**
- **S15:** another page opens at the top (`openAtTop` in `components/local/scroll.ts`, called by the shell on a page change). A section link (`scrollToHeading`, the Playground tour) registers with `expectAnchor`, so it still lands on its section; once it has landed, the next page opens at the top.
- **S19:** the Create new menu opens to the right of its button when there is no room on the left (`data-align`), and is never wider than the screen.
- Tests: `tests/stress-dec17-phase1d.test.ts`; Playground gate `openAtTop` and `createMenuInView`. No vault schema, migration, worker or blueprint change. See docs/evidence/STRESS_DEC17_PHASE1D_VERIFICATION.md.

**Stress test of 17 Dec 2026, Phase 1d merged (17 Dec 2026).** PR #146 merged as `7c85951`; CI #525 and deploy smoke test #87 passed, and production serves `7c85951`.

**Stress test of 17 Dec 2026, Phase 1e (17 Dec 2026; built by Claude Code; items S16 and S17).**
- **S16:** the supplier claims grid has a sortable Days past due column, with a warning badge on an overdue claim (`days_past_due` in `claims`, `lib/rebate/supplier.ts`) when money is still owed after the due date, counted from the business date as the finance exports do.
- **S17:** the Review pack's "Exception lines" is now "Lines below floor or contract price"; the leakage has its own "Lines with leakage" tile (`affectedLines` in `LeakResult`) and a note says the two are different checks, on screen and in the PDF.
- Tests: `tests/stress-dec17-phase1e.test.ts`, `tests/leak-passes.test.ts`; Playground gate `overdueFlagged` and `leakLinesShown`; the vault gate's supplier and review pack steps. No vault schema, migration or blueprint change. See docs/evidence/STRESS_DEC17_PHASE1E_VERIFICATION.md.

**Stress test of 17 Dec 2026, Phase 1e merged (17 Dec 2026).** PR #147 merged as `8af6aa7`; CI #528 and deploy smoke test #88 passed, and production serves `8af6aa7`.

**Stress test of 17 Dec 2026, Phase 1f (17 Dec 2026; built by Claude Code; item S18).**
- **S18:** the Playground's sample bar has **View as** (`demo-view-as`): Full view and the six other roles. It calls the existing `rolePreview` (a preview only removes capabilities and ends on lock), so a buyer sees what a Sales Rep sees: no Margin, Vendors, Data Hub or cash leak (decision 16).
- During a preview Home's intro names the role (`demo.home.preview`), the tour is hidden, and "Check your own file" ends the preview before opening the check.
- Tests: `tests/stress-dec17-phase1f.test.ts`; Playground gate `rolePreview`. No vault schema, migration, worker command or blueprint change. See docs/evidence/STRESS_DEC17_PHASE1F_VERIFICATION.md.

**Stress test of 17 Dec 2026, Phase 1f merged (17 Dec 2026).** PR #148 merged as `9b8799c`; deploy smoke test #89 passed. `main`'s CI #530 failed when a JavaScript test process ended at teardown with no test failing; PR #149 (18 Dec 2026) made the WebAssembly test teardown stable. The owner then merged PRs #150 to #155 from a separate QA pass (currency codes, partial imports in the Leak Report, quote sharing labels, import and start-up speed, report notes, reconnect and recovery). `main` at `e36e67a` passed CI #545 and deploy smoke test #96.

**Stress test of 17 Dec 2026, Phase 2a (18 Dec 2026; built by Claude Code; items S20 and S21).**
- **S20:** the file view warns about dates that fit only one order each in both orders (`mixed` from `detectDateFormat`, `import.datesMixed`), a heading used twice (`duplicateHeadings`, `import.duplicateHeading`, naming the column matched) and a delimited file wider than 256 columns (`widestRow`, `import.tooManyColumns`); such a row is rejected for its width (`issue.row.tooManyColumns`, `RowSink`'s `wide`). The Playground shows the file's notices before its check (`own-notices`).
- **S21:** `cleanId` removes zero-width, byte-order and text-direction characters from IDs (`HIDDEN_CHARS` in `lib/studio/clean.ts`) and reports it (`cleaned.removedHiddenCharacters`).
- Tests: `tests/stress-dec17-phase2a.test.ts`; Playground gate `importNotices`. No vault schema, migration, worker command or blueprint change. See docs/evidence/STRESS_DEC17_PHASE2A_VERIFICATION.md.

**Stress test of 17 Dec 2026, Phase 2a merged (18 Dec 2026).** PR #156 passed all eight checks and was merged by Claude Code at the owner's instruction (18 Dec 2026: "continue with all the remaining phases ... merge pull and push do it all") as `243533a`.

**Stress test of 17 Dec 2026, Phase 2b (18 Dec 2026; built by Claude Code; items S24 and S25).**
- **S24:** a used, expired, cancelled or wrongly addressed invitation (`accept_tenant_invite` refuses with 42501, `inviteRefused` in `lib/auth-forward.ts`) keeps the sign-in: a member goes to `/home`, anyone else to `/setup?invite=unused` with a notice (`page.setup.inviteUnused`), not `/login?error=invite`. A person may have at most 5 new devices waiting (`MAX_PENDING_DEVICES` in `lib/licence-reasons.ts`); `workspaceAssertion` does not store the sixth and answers read-only with `tooManyPending`.
- **S25:** the proxy answers a signed-out request for `/home`, `/setup` or `/account…` (`signedInPage` in `proxy.ts`) with a 307 to `/login` (built from the request's own URL, which Next.js sends on as a relative `/login`; `no-store`) when the session read finds no session and no error; before, the page's own redirect came after the loading screen's 200.
- Tests: `tests/stress-dec17-phase2b.test.ts`; vault gate `signedOutRedirect`. No vault schema, migration, worker command or blueprint change. See docs/evidence/STRESS_DEC17_PHASE2B_VERIFICATION.md.

**Stress test of 17 Dec 2026, Phase 2b merged (18 Dec 2026).** PR #157 passed all eight checks and was merged by Claude Code at the owner's instruction as `ad1eac8`. Its first CI run failed in the vault gate: a bare `/login` in a middleware `Location` header answers 500 in Next.js; the redirect is now built from the request URL (`b0bb826`).

**Stress test of 17 Dec 2026, Phase 2c (18 Dec 2026; built by Claude Code; items S27 and S28).**
- **S27:** the skip link focuses `#local-content` without changing the address (`skip-link`); `keepFocus` puts focus back after an `operation()` that left it on the body; a quote PDF with no expiry date is confirmed in the page (`quote-pdf-confirm`), not with `window.confirm`.
- **S28:** `.fieldLabel{margin:0}` lines Field labels up with Lookup labels; `rowEnd` lines the negotiation button up with its select; the whale chart fills its card (`ui.chartWide`); `html{scrollbar-gutter:stable}`; the margin page keeps each part's loaded size while it calculates (`kpisPending`, `reserveWaterfall`, `reserveGrid`; shift 0.15 → 0.052 at 1,365px).
- Tests: Playground gate `keyboard` and `layout`; the vault gate's quote PDF step fails on any browser dialog. No vault schema, migration, worker command or blueprint change. See docs/evidence/STRESS_DEC17_PHASE2C_VERIFICATION.md.

**Stress test of 17 Dec 2026, Phase 2d (18 Dec 2026; built by Claude Code; items S29 to S32, the last part of the plan).**
- **S29:** the finance receipt drops the refresh counter ("Revision 0.0") and formats its time; US$, CA$, AU$ and other country dollars are read in amounts (`CURRENCY` in `lib/studio/clean.ts`) and currency cells (`currencyCode`); the vendor grid shows "None on file" for no earlier cost; `issueMessage` takes the file's role, so a sales quantity of 0 is told "above zero" instead of the purchases rule; the Playground refusal counts have thousands separators.
- **S30:** the Playground bar says exported files go only to downloads (`demo.bar.clears`); Enter in a quote price or quantity applies the lines (`applyOnEnter`).
- **S31:** `overallScore` shows 100 only when every part is 100; `Studio.plan` refuses a second check while one runs (`import.planRunning`).
- **S32:** the walkthrough logo links to `/`, and `/walkthrough` names `/` as canonical when `APP_BASE_URL` is set. The separate marketing site was not changed.
- Tests: `tests/stress-dec17-phase2d.test.ts`; `tests/stress-phase1.test.ts` changed on purpose for US$; Playground gate `copyFixes` and `errorsInView.enterApplies`; walkthrough gate logo address. No vault schema, migration, worker command or blueprint change. See docs/evidence/STRESS_DEC17_PHASE2D_VERIFICATION.md.

**Stress test of 17 Dec 2026, Phases 2c and 2d merged (18 Dec 2026).** Both went in PR #158 (2d was pushed to the same branch, the only one this session may push to). It passed all eight checks and was merged by Claude Code at the owner's instruction as `d3d41b7`. With it every item of the 17 Dec 2026 stress test plan (S1 to S32) is built; the legal pages (F1/N1) wait for the marketing site, and the separate marketing site's logo was not changed.

**Focus restore follow-up (18 Dec 2026; built by Claude Code).** The records PR #159 failed the Firefox lab gate twice in `reportsUi`: a quote's Submit did not land. The likely cause is Phase 2c's `keepFocus`. In Firefox a disabled button drops focus to the body, and an earlier action's 60 ms restore could then pull focus into the Add line type-ahead while Submit ran. `keepFocus` moved to `components/local/focus.ts`, and a restore is dropped once a newer action starts (`nextFocusTurn`); `tests/focus-turn.test.ts`. Not reproduced locally (no Firefox here). See docs/evidence/STRESS_DEC17_PHASE2C_VERIFICATION.md.

**Sharing and sync programme (from 22 Dec 2026; built by Claude Code from the owner's handoff of 21 Dec 2026).** Phases 1 to 8, one PR at a time. `docs/evidence/SHARING_PROGRAMME_PROGRESS.md` is the ledger and resume point.
- **PR 1.1, no passphrase prompts in Settings (blueprint section 22, item 54; SECURITY_REVIEW.md R31):** account links in the workspace menu use `AppLink`; `components/HistoryBridge.tsx` handles Back onto a `#page` address the Next.js router ignores; activity reaches the worker from every page (`lib/vault/shared-client.ts`). The Owner sets the idle lock (5, 10, 30 or 60 minutes, standard 30) with the worker command `idleSet`; it is stored in `workspace_prefs` (local vault v27) and carried in the signed grid as `idleMinutes`. Gate: `scripts/test-settings-navigation.mjs` (lab, or `--auth` on the real account pages; CI runs it in Chromium and Firefox). No server migration.
- **PR 1.2, one confirm for a role change (blueprint section 22, item 55; SECURITY_REVIEW.md R32):** confirmed changes are single edits in `relay_state.gridChanges`, applied to the newest signed grid by `lib/relay/grid-changes.ts` and signed by `renewKeys` in the vault service seconds later (`gridDraft` is only read, to offer an old draft for review). `WaitingNotice` shows a change that is not in force yet and why. The invited role is a server label (`lib/member-labels.ts`, migration `20261222120000_member_labels.sql`; the app works without it); a role with cost is never signed from the label, only from the Owner's own change. A seat that loses a cost pack deletes the cost it received (`clearReceivedCost`). pgTAP plans 172 fresh and 175 restore checks.
- **PR 1.3, role matrix (blueprint section 22, item 56):** `lib/roles/matrix.ts` derives every role's packs, sections and actions from the enforced rules; `tests/role-matrix.test.ts` holds the hand-written expectation, so a changed right or a new page changes both. `rolePreview` needs an Owner (leaving a preview does not); `RoleList.canPreview`.
- **PR 1.4, edits send themselves (blueprint section 22, item 57; SECURITY_REVIEW.md R33):** `AUTO_PUBLISH_QUIET_MS` 5 s, `AUTO_PUBLISH_GAP_MS` 15 s; the worker arms a timer (`onPublishDue`), and the 60-second tick is the fallback. `sendBeforeLock`, `flushSoon` (command `shareFlush`, on a hidden page) and `findUnsent` (after unlock; never for a pack this device has not sent, so a second publisher's empty vault cannot replace the team's data). `withOneSave` writes the vault once for a whole send or receive. Damaged packs: `RelaySession.requestResend`, `answerResends`, content kind `resend`. No UI calls `sharePublish`; `relayRotate` is called only to start sharing and to let in a device with the code check on (until PR 1.5). `tests/auto-send.test.ts` also refuses publish and key wording in every catalog. Relay gate: 20 checks.
- **PR 1.5, joining in one step (blueprint section 22, item 58; SECURITY_REVIEW.md R34):** a waiting device (`VaultLicence.awaiting`: a signed `devicePending` answer) may run only `create` and `deviceWait`. Owner commands `deviceList`, `deviceApprove` and `deviceDecline` in the vault service; Approve order: start sharing if needed, `gridChange` with the role, store the approved key (`relay_state.confirmed`), `POST /api/licence/devices`, `renewKeys`. Relay reads `mode=device` and `mode=waiting`; `POST /api/profile` stores the person's name; `lib/waiting-email.ts` tells the Owners. Screens: `components/local/TeamAccess.tsx` (`NeedsYou`, `Waiting`). Migration `20261223120000_waiting_devices.sql`. Gate: `scripts/test-invite-flow.mjs` (Chrome or Firefox, `--code-check`), run in the Firefox CI job; the invitation gate and the two-account test follow the same flow, and the latter fails if the data takes more than 10 seconds after Approve.
- **PR 2.1, one workspace per account (blueprint section 22, item 59):** two triggers (migration `20261224120000_one_workspace.sql`) refuse a second live workspace with SQLSTATE `RB001`; `inAnotherWorkspace` in `lib/auth-forward.ts` recognises it, `errorResponse` and `POST /api/tenants` answer 409, and the sign-in callback sends an invited person to `/invite/other-workspace`. Restore access sends an invitation (`mayInviteAgain` in `lib/team-admin.ts`; `restoreMember` is gone), so an Owner can neither keep a former member out of another workspace nor learn that they are in one. `scripts/test-one-workspace.ts` races real connections in the database CI job. pgTAP plans 180 fresh and 183 restore checks.
- **PR 2.2, sign-in across devices (blueprint section 22, item 60; SECURITY_REVIEW.md R35):** `POST /api/auth/code` (`lib/sign-in-code.ts`) verifies the 6-digit code; `lib/auth-finish.ts` is what follows a sign-in by link or code. The email text is `supabase/templates/sign-in.html`, used by the local stack and CI and pasted into hosted Supabase by the owner (PRODUCTION_SETUP.md) **before** the release. `components/SignOut.tsx`: this browser, or every device. `AUTH_SESSION_DAYS`. The gates follow either link shape with `openEmailLink`, and the invitation gate signs in with a code. No migration.
- **PR 2.3, recovery code at set-up (blueprint section 22, item 61):** the worker command `create` needs `recovery` (`lib/recovery-code.ts`); `createNow` seals the first save with both slots and reads it back with both. Screens: `RecoveryCode`, `RecoveryNeeded` in `components/local/Recovery.tsx`. A passphrase change or a recovery still retires the code. Every gate that makes a vault calls `keepRecoveryCode` (`scripts/recovery-step.mjs`). No migration and no vault schema change.
- **PR 3.1, live screens (blueprint section 22, item 62):** a view takes `version` and calls `useLiveReload(version, busy, quietLoad)`; the quiet load shows no busy state and no error. `components/local/LiveUpdate.tsx` compares `shareState` books with what the page last saw (`lib/sharing/live.ts`). The two-account test fails if a spaced edit takes more than 15 s to reach the other person's open screen with nobody pressing anything. Relay gate: 21 checks. No migration and no worker command.
- **PR 3.2, open quotes (blueprint section 22, item 63):** `QuoteView.changes` (author of a draft or rejected quote only) compares each saved line with today (`lineChanges` in `lib/quotes/quotes.ts`); `quoteLines` takes `choice` (`update` or `keep`) and, like `quoteSubmit`, is refused with `quote.pricesChanged` while an answer is missing. A save that only removes lines keeps the other lines' saved rows. The page calls `recheck()` on a live change and never replaces typed values. Relay gate: 22 checks. No migration, vault schema or command change.
- **PR 3.2b, approval on a rep's computer (blueprint section 22, item 64; SECURITY_REVIEW.md R36):** the `items` pack carries `cost_on_file` (type `flag`: only `true` or `false`), read as `current_cost IS NOT NULL` and kept in `products.cost_on_file` (local vault **v28**, one column). `needsApproval(…, onFile)` and `noCost(withCost)` in `lib/quotes/quotes.ts` use it only for a person without cost. `Part.before` lets a copy from the version before still be read; a tab opened before this version cannot read the new item list until it is reloaded. No Supabase migration.
- **PR 3.3, sharing status (blueprint section 22, item 65):** the read command `shareHealth` (`mode` off, live or checking; `last`; `sent` and `applied` times from `lib/sharing/timing.ts`, in memory only). A change that was waiting when the vault opened, a resend and anything over ten minutes (a sleeping computer) are not timed. `supportStatus` is schema 2 with `updates`; it copies only the mode and whole numbers. Relay gate: 23 checks. No migration and no vault schema change.
- **PR 3.4, sender closed (blueprint section 22, item 66; SECURITY_REVIEW.md R37):** `GET /api/relay?mode=sender` (`open=1` from a publisher's background tick) and `lib/sender-open.ts` (Upstash, or memory without it; `null` means not known). The worker command `senderState` asks at most every 50 seconds and only on a receiving vault; `SharedBanner` shows `shared-banner-closed`. `GET /api/relay?mode=heads` (`RelaySession.packHeadsNow`) names the newest version of every pack the device may read; a receive reads only the packs with news. Relay gate: 24 checks. No migration and no vault schema change.
- **PR 3.5, two price editors (blueprint section 22, item 67; SECURITY_REVIEW.md R38):** `lib/sharing/merge.ts` (pure: `withEdits`, `changes`, `credible`), `lib/sharing/history.ts`, `lib/vault/team-copy.ts` (the agreed copy and `shared_edits`, local vault **v29 / 71 tables**). In the service: `noteEdits` (inside the save of a command in `EDITS`, `lib/sharing/governed.ts`), `bring` and `takeIn` (a sender receives), `publishAllOnce` (sends the agreed copy with the noted edits, never `readPack`, except the first version of a pack). A new command that edits shared data must be in `EDITS`, or its deletions stop the pack (`shareMissing`). Commands `shareHistory`, `shareRestore` (needs the right of the edit it stands for), `shareMissing`. `SHARED_FORMAT` in `lib/relay/protocol.ts` keeps out older tabs: raise it whenever the pack format changes. No Supabase migration.
- **End of Phase 3 (23 Dec 2026):** `docs/evidence/sharing-phase3-2026-12-23.json`. `packPublish` does not sync again within 5 seconds of a sync (`SYNC_FRESH_MS`): a refusal under old keys becomes `CONFLICT` and the round is repeated. An import updates rows that came from the team (`TEAM` in `lib/studio/load.ts`), keeps the team's value where the file has none, and leaves them the team's rows.
- **PR 4.1, vault copies on the server (blueprint section 22, item 68; SECURITY_REVIEW.md R39):** migration `20261226120000_vault_sync.sql` (locked), sizes and paths in `lib/vault-sync/limits.ts`. Nothing uses it yet; owner decision D7 keeps it off. Order of a save: `vault_sync_begin` (reserves an upload), `vault_sync_share_for` (the key half of that version), the pieces to Storage at `<tenant>/<user>/<version id>/<n>`, `vault_sync_advance` (compare and swap; `40001` means another computer saved first). `vaultCopies: true` in the signed grid is the Owner's yes (PR 4.6); a workspace without a grid allows only its Owner. 20 tenant tables; pgTAP plans 186 fresh and 189 restore checks. The app must work on a database without this migration.
- **PR 5.5, the file on the team page (blueprint section 22, item 80):** "Share with a file" (`ShareHandoff`, `team-file`) is a closed part after Safety on Settings › Team and sharing. `#settings-handoff` opens it there (`teamRoute`), also for a Pricing Manager and an Accountant, who have no Safety card. It is the older way, for someone who is not on live sharing.
- **PR 6.1, leak and margin results (blueprint section 22, item 81; SECURITY_REVIEW.md R45):** the data set `results` travels as one whole copy (`WHOLE_IDS`, `lib/sharing/results.ts`: closed fields, must add up; `sealWhole`, `wholePublish`, `wholeReceive`), never as rows that are merged. `lib/vault/team-results.ts` holds the rules on whose copy goes out (`owed`) and whose name stands on it (`vouchedBy`); local vault **v30 / 72 tables** (`shared_results`: `team`, `own`). In the service: `workOutResults` (background tick, after 20 idle seconds, only when `fingerprint` changed), `resultsTurn` after every sync. **A new table or column the leak rules or the waterfall read must be in `fingerprint`,** or the team keeps old totals. Never sign a copy again that carries this person’s name with someone else’s signature. Commands `resultsState`, `resultsFindings`, `resultsUse`; screens `components/local/TeamResults.tsx`. Checks for “no key to cost” use `scripts/cost-packs.mjs`. Relay gate: 27 checks.
- **PR 5.4, when prices last changed (blueprint section 22, item 79):** `components/local/PriceLabel.tsx` on Pricing and Quotes reads `shareState.prices`: the newest line of the change history of the price data sets (`latest`, `PRICE_PACKS` in `lib/sharing/history.ts`), never the time a copy was sent, because renewing access sends every price again. `fmt.ago` says how long ago, up to a week.
- **PR 5.3, plain words (blueprint section 22, item 78):** `tests/plain-words.test.ts` keeps pack, publish, rotate, fingerprint, epoch, relay, key, signed grid and administrator out of every text on a normal screen, in en, es and fr. Say "data set", "the team's data", "access", "code". Texts for support stand inside the closed technical details and are listed in the test by name.
- **PR 5.2, who sees what (blueprint section 22, item 77):** `lib/roles/who-sees.ts` works out the plain table from the enforced rules and the ticks **in force** (`signed`, never a list with changes on their way; the standard ticks when sharing has not started). Shared data is "Yes" only for a role that publishes: everyone else's computer refuses the edit. A data set that is not built is "Not shared yet" even when ticked. `tests/who-sees.test.ts` holds the table written by hand and fails when a new data set is built without a row. `components/local/WhoSees.tsx` shows it on the team page; the worker command `whoSeesPdf` builds the PDF from the settings the vault holds; the page sends only the language and people's labels (`labelsFor`). `Doc.table` has `wrapHead` for many narrow columns.
- **PR 5.1b, one Team and sharing page (blueprint section 22, item 76):** `components/local/TeamSharing.tsx` at `#settings-team`: how the team stands, who waits, the people, who receives what (closed), sharing on this computer, safety, change history (closed). `teamRoute` in `subtabs.ts` opens `#settings-sharing`, `#settings-sharing-history` and `#settings-grid` there for whoever has the page; a Sales Rep and a Sales Manager keep `#settings-sharing`. **Several parts edit one signed list:** a part saves only its own choice onto the newest list (`ontoNewest`, or a fresh `shareGrid` read), never the copy it showed, or it takes back what another part changed. An old draft is saved whole. Codes and technical details stand in `relay-support`, closed; a new computer's code to type does not.
- **PR 5.1a, inviting and removing on the People page (blueprint section 22, item 75):** Settings › Team and roles invites, sends an invitation again (cancel, then a new one), cancels, changes a role and removes. The list lives in `VaultApp` (`directory`, `readTeam`: `GET /api/users` and `/api/invites`, both allowed by name in the gates); the page's props are only its first value. The page sends the server's DELETE, then the worker command `memberLeft` makes new keys at once and forgets decisions about the person. `RoleSharing.keysWait` says why keys could not go out: a page must not promise that something finishes by itself when it waits for a code. A row without its membership (someone just let in) offers no role change. The deciding test is `scripts/test-two-account-sharing.mjs`, one page load from the vault's creation to the removal; in the lab `scripts/test-invite-flow.mjs`, with the flag `rebatehq.lab.team`.
- **PR 4.8, nothing readable on the server, and times:** `scripts/readable-scan.mjs` (search in every simple encoding; each place has to show something that is certainly there) and `scripts/marked-data.mjs` (`plant`, `planted`). `scripts/test-cloud-copy-auth.mjs` searches Storage, every table as the administrator, all logs and the browsers' traffic in CI. A new place where the server keeps or logs something is covered only if that test reaches it. Times: `scripts/time-cloud-copy.mjs`, by hand with the sharing workflow's option `sizes` (`docs/evidence/cloud-copy-sizes-2026-12-24.json`).
- **PR 4.7, the vault at sign-out (blueprint section 22, item 74; SECURITY_REVIEW.md R44):** `components/local/LeaveDialog.tsx`, asked by `SignOut` (`ask`) in the vault view and `AccountShell`, on the worker commands `leaveCheck` and `leaveRemove`. `copyHolds` says `safe` only for the very copy this vault agrees with, whose `sent.snapshot` is the saved vault; never infer it from a sequence number. `forgetPerson` keeps the computer's id only after a safe removal, and must never match on the workspace alone. A test that presses Sign out where a vault is kept meets the dialog.
- **PR 4.7a, starting again on a known computer:** a vault made again on the same computer has a new sharing key, and the server refuses a second key under a known id (`DEVICE`). `RelayView.registered` therefore compares the key, not only the id. The page (`key-lost` in `VaultApp`) lets the person register the computer as a new one. Never loosen the server's rule.
- **PR 4.6, settings for the cloud copy (blueprint section 22, item 73):** `components/local/CloudSettings.tsx` (Settings › Cloud copy, for every role; `CloudStopped` on every page) on the commands `cloudState`, `cloudSet`, `cloudAllow` (Owner), `cloudSend`, `cloudDelete`. All but `cloudAllow` are read commands on purpose: off and delete must work with a read-only licence and while behind. The Owner's yes is `vaultCopies` in the signed grid (`copiesOn`, `copiesField`, the `copies` grid change); `ownersYes` reads it from the verified list and `noteCopies` writes it to the record as `yes`, which every tab reads before it sends. **A new place that builds a grid must carry the field.** Record fields: `restart` (a new copy after a delete), `purge` (copies from before a new passphrase; `purgeOlder`), `cleanup` (pieces a lost connection left). A text that says data stays only in this browser is wrong once copies are on.
- **PR 4.5, one computer writes at a time (blueprint section 22, item 72):** `lib/vault-sync/behind.ts` compares the newest copy with the one this vault agrees with and keeps the answer in the record (`behind`). `behindGuard` in dispatch refuses every command of `isOwnChange`; the folder pickup asks `cloudBehind` too. **A page must not call a write command when it opens**, or two idle computers overtake each other: `scripts/test-cloud-turns.mjs` opens every page of `subtabs.ts` and expects `edit` unchanged. `cloudNewer` (`check`, `start`, `stop`) reports and starts the download, which runs beside the worker's queue and ends with a lock; `cloudTake` replaces (`backupReplaceNow` with the open vault's key when `opensWith`), `cloudKeep` goes on over a damaged copy, `cloudFile` is a backup file for a role without backups in that one case. `takenOver` in `lib/relay/session.ts` keeps this computer's sharing key. A record that fails to read is read again under its lock, never taken for an empty one. Screen: `components/local/NewerCopy.tsx`. Harness for browsers of one person: `scripts/cloud-copy-browser.mjs`.
- **PR 4.4, a new computer opens the cloud copy (blueprint section 22, item 71):** `cloudLook`, `cloudFetch` (resumes; no passphrase) and `cloudOpen` (passphrase, or recovery code and a new one) run only while no vault exists here; `cloudOpen` is `backupRestore` on `cloud-download.part`. The record says `agreed` and `on` only after the vault is saved here, never before. `cloudCopies` on `VaultApp` is `VAULT_SYNC_ENABLED`; the lab has the flag `rebatehq.lab.cloudCopies`. Gate: `scripts/test-cloud-copy.mjs`.
- **PR 4.4a, the recovery kit works (blueprint section 22, item 70):** a vault opened on another computer than the one it was saved on keeps that computer's sharing key in `relay_state.retired` until a key publication includes this computer; `RelaySession.signer` picks who signs the next keys, and `sync` empties `retired`. `movedRelay` (in `backupRestore`, `backupReplace`) drops what the other computer had waiting. `startAgain` goes on from the newest keys when those in between were for neither computer. Never let a computer sign keys that is not in the newest epoch: everyone refuses them. Tests: `tests/relay-recovery-kit.test.ts`, `tests/recovery-kit-vault.test.ts`.
- **PR 4.3, the worker sends the vault by itself (blueprint section 22, item 69):** `lib/vault-sync/`: `upload.ts` sends one saved snapshot, `saver.ts` decides when, `record.ts` is `cloud.json` beside the vault's pointer (never in the vault), `http.ts` the routes and Storage, `own.ts` the commands that are not the person's own change. Off: `on` in the record, which no screen sets before PR 4.6; off means no request. It runs outside the worker's queue and goes on after a lock. A new write command that takes in the team's data belongs in `NOT_OWN`. Whatever makes an earlier saved vault wrong (passphrase, recovery, restore, reset) runs inside `withoutUpload`. A snapshot that a pointer names is never deleted to make room (`VaultStorage.discard`). Gate: `cloud` in `tests/browser/vault-worker.ts` (`--cloud-only`).
- **PR 4.2, the routes for vault copies:** `/api/vault-sync/[action]` (GET `head`, `share`, `token`; POST `begin`, `advance`, `drop`, `tidy`), 404 unless `VAULT_SYNC_ENABLED=true` and on a database without the tables. `lib/vault-sync/api.ts` is the handler with its session, database and limiter passed in, so `tests/vault-sync-api.test.ts` runs it on the real SQL; `store.ts` only calls the database's functions; `protocol.ts` holds the shapes. `lib/vault-sync/limits.ts` imports nothing: a server route must not reach the vault's code (`tests/http-boundary.test.js`). `storageToken` (`lib/supabase/storage-token.ts`) is shared with the relay. No page calls these routes yet. **A device id is not a credential:** a person can list their own. `lib/vault-sync/device.ts` gives each browser a secret (HttpOnly cookie, set by `proxy.ts` on the page and renewed by the licence route), and `vault_sync_bind` ties the Supabase session to the computer when the secret fits its hash. A computer gets its first secret within ten minutes of registering, or it registers again. Every function takes the session id from the verified token, and the Storage rule reads the same claim. A new route that trusts "this computer" must go through `vault_sync_here`.
