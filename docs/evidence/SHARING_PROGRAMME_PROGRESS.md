# Sharing and sync programme: progress ledger

The 21 December 2026 programme, Phases 1 to 8 (40 work items). Claude Code took over from Codex on 22 December 2026 at `e95489f`.
This file is the resume point: **start from the first row that is not Verified.** It holds no customer data, addresses or secrets.

"Verified" means: merged from the exact head whose checks passed, then `main` CI, the deployment smoke test and both Vercel statuses passed on the merged revision.

## Work items

| Item | Branch / PR | Head | PR checks | Merge | `main` CI and smoke | State |
|---|---|---|---|---|---|---|
| 1.1 Settings never ask for the passphrase; idle lock setting | [PR #183](https://github.com/Adityapawar5105/rebatehq/pull/183) | `f9b9b9d` | CI #609, Sharing baseline #8, both Vercel: passed | `22f4358` (a merge commit, not a squash; same content as the checked head) | CI #610, smoke #124, both Vercel: passed | Verified |
| 1.2 Invite carries the role; one confirm for role changes | [PR #184](https://github.com/Adityapawar5105/rebatehq/pull/184) | `d7e2b97` | CI, Sharing baseline, both Vercel: passed. Sharing baseline #9 on the first head failed: the test looked for a page Admin / IT may not open | `d595ebe` (squash) | CI #613, Sharing baseline #11, smoke #125, both Vercel: passed | Verified |
| 1.3 Preview every role; role matrix from code | [PR #185](https://github.com/Adityapawar5105/rebatehq/pull/185) | `f125c8d` | CI, Sharing baseline #12, both Vercel: passed | `e4255b9` (squash) | CI, smoke, both Vercel: passed | Verified |
| 1.4 Edits send on their own; no Publish buttons | [PR #186](https://github.com/Adityapawar5105/rebatehq/pull/186) | `7c42a70` | CI, two-account test, both Vercel: passed | `defaa33` (squash) | CI, two-account test, smoke, both Vercel: passed | Verified |
| 1.5 Invite, vault, Approve, data, end to end | [PR #187](https://github.com/Adityapawar5105/rebatehq/pull/187) | `9266cf3` | CI, two-account test, both Vercel: passed (two earlier heads failed on a test count and on a runner port) | `836f200` (squash) | CI, two-account test, smoke, both Vercel: passed | Verified; both migrations of Phase 1 locked after Restore Drill #32 |
| 2.1 One account per email, one workspace per account | [PR #189](https://github.com/Adityapawar5105/rebatehq/pull/189) | `75ebf9c` | CI, two-account test, both Vercel: passed | `d8d87ac` (squash) | CI, two-account test, smoke, both Vercel: passed | Verified; migration `20261224120000` locked after Restore Drill #33, applied to staging and production |
| 2.2 Sign-in code; sign out of all devices | [PR #190](https://github.com/Adityapawar5105/rebatehq/pull/190) | `775e935` | CI, two-account test, both Vercel: passed (the first head failed: no "Sign out of all devices" on the unlock screen) | `92d4cdd` (squash) | CI, two-account test, smoke, both Vercel: passed | Verified; the email template and the 6-digit length applied to staging and production first; the owner received a real production email and signed in with its code on 22 Dec 2026 |
| 2.3 Recovery code at vault set-up; forgotten passphrase | [PR #191](https://github.com/Adityapawar5105/rebatehq/pull/191) | `b4f863f` | CI, two-account test, both Vercel: passed | `7eb6c00` (squash) | CI, two-account test, smoke, both Vercel, production health: passed | Verified |
| 2.4 Workspace recovery and passkey unlock (optional) | | | | | | Deferred: needs owner decisions D1 and D4 (defaults: off) |
| 3.1 Open screens update in place | [PR #192](https://github.com/Adityapawar5105/rebatehq/pull/192) | `4a1e0fe` | CI, two-account test, both Vercel: passed | `5f682cf` (squash) | CI, two-account test, smoke, both Vercel, production health: passed | Verified |
| 3.2 Open quote safety when prices change | [PR #193](https://github.com/Adityapawar5105/rebatehq/pull/193) | `c454269` | CI, two-account test, both Vercel: passed | `2bf16bc` (squash) | CI, smoke, both Vercel, production health: passed | Verified |
| 3.2b A rep's good price needs no approval (owner's decision, 22 Dec 2026) | [PR #194](https://github.com/Adityapawar5105/rebatehq/pull/194) | `a084186` | CI, two-account test, both Vercel: passed | `933d2cb` (squash) | CI, smoke, both Vercel, production health: passed | Verified |
| 3.3 Sharing status and timings | [PR #195](https://github.com/Adityapawar5105/rebatehq/pull/195) | `cd5808a` | CI, two-account test, both Vercel: passed | `c28e005` (squash) | CI (one job re-run, see PR 3.4 notes), two-account test, smoke, both Vercel, production health: passed | Verified |
| 3.4 When nobody who sends has RebateHQ open | [PR #196](https://github.com/Adityapawar5105/rebatehq/pull/196) | `47137aa` | CI, two-account test, both Vercel: passed (three earlier heads failed, see PR 3.4 notes) | `5ead31f` (squash) | CI #644, smoke #137, both Vercel, production health: passed | Verified |
| 3.5 Two price editors never overwrite each other (owner's request, 23 Dec 2026; not in the handoff) | [PR #197](https://github.com/Adityapawar5105/rebatehq/pull/197) | `07a91e1` | CI, two-account test with a third person, both Vercel: passed (three earlier heads failed, see PR 3.5 notes) | `810d9e2` (squash) | CI #649, two-account test #44, smoke #138, both Vercel, production health: passed | Verified |
| End of Phase 3: measured; a sender syncs once for a whole send | [PR #198](https://github.com/Adityapawar5105/rebatehq/pull/198) | `92efb99` | CI, two-account test #45, both Vercel: passed | `a300592` (squash) | CI #651, smoke #139, both Vercel, production health: passed | Verified |
| 4.1 Vault copies: tables, bucket and rules (nothing uses them yet) | [PR #199](https://github.com/Adityapawar5105/rebatehq/pull/199) | `620983b` | CI #652, two-account test #46, both Vercel: passed | `6ebca67` (squash) | CI #653, smoke #140, both Vercel, production health: passed | Verified; its migration was changed by PR 4.2 and locked after that (Restore Drill #35) |
| 4.2 Routes for vault copies (off) | [PR #200](https://github.com/Adityapawar5105/rebatehq/pull/200) | `ac47650` | CI #656, two-account test #48, both Vercel: passed (two earlier heads were replaced: `93b034d` trusted a named computer, `92a10d2` had a wrong import in a new CI script) | `ba1ece4` (squash) | CI #657, smoke #141, both Vercel, staging and production health: passed | Verified; migration `20261226120000` locked after Restore Drill #35, applied to staging and production on 24 Dec 2026 |
| 4.3 The worker sends the vault by itself (off) | [PR #201](https://github.com/Adityapawar5105/rebatehq/pull/201) | `59815a3` | CI #658, two-account test #49, both Vercel: passed; security review: nothing found | `4548f3b` (squash) | CI #659, smoke #142, both Vercel, staging and production health: passed | Verified |
| 4.4a An Owner's backup works as a recovery kit on a new computer (found while preparing 4.4) | [PR #202](https://github.com/Adityapawar5105/rebatehq/pull/202) | `cf017d3` | CI #660, two-account test #50, both Vercel: passed; security review: nothing found | `6853b6c` (squash) | CI #661, smoke #143, both Vercel, staging and production health: passed | Verified |
| 4.4 A new computer opens the person's cloud copy (off) | [PR #203](https://github.com/Adityapawar5105/rebatehq/pull/203) | `610bec5` | CI #664, two-account test #53, both Vercel: passed; security review: nothing found. CI #662 and #663 failed on earlier heads (see the notes) | `2699afb` (squash) | CI #665, smoke #144, both Vercel, staging and production health: passed | Verified |
| 4.5 One computer writes at a time (off) | [PR #204](https://github.com/Adityapawar5105/rebatehq/pull/204) | `fa8780b` | CI #667, two-account test #55, both Vercel: passed; security review: nothing open. CI #666 failed on Node 22 only (see the notes) | `8ed15e1` (squash) | CI #668 failed in the sharing gate: a race in the test (see the notes); smoke #145, both Vercel, staging and production health: passed. The gate was fixed in [PR #205](https://github.com/Adityapawar5105/rebatehq/pull/205) (`b886779`, CI #669, two-account test #56; merged as `038fd08`): CI #670, smoke #146, both Vercel, staging and production health: passed | Verified |
| 4.6 Settings for the cloud copy, and the Owner's yes (off) | [PR #206](https://github.com/Adityapawar5105/rebatehq/pull/206) | `72f01a3` | CI #671 (the signed-in test with the Owner's yes and a delete from real Storage), two-account test #57, both Vercel: passed; security review: two findings, fixed | `5c35638` (squash) | CI #672, smoke #147, both Vercel, staging and production health: passed | Verified |
| 4.7a Someone who starts again on the same computer can get back into the team (found while preparing 4.7) | [PR #207](https://github.com/Adityapawar5105/rebatehq/pull/207) | `70433f1` | CI #673, two-account test #58, both Vercel: passed; security review: nothing found | `2eeb399` (squash) | CI #674, smoke #148, both Vercel, staging and production health: passed | Verified |
| 4.7 Signing out can remove the vault from this computer | [PR #208](https://github.com/Adityapawar5105/rebatehq/pull/208) | `0567c78` | CI #675, two-account test #59, both Vercel: passed; security review: three findings, fixed | `fcdc0dc` (squash) | CI #676, smoke #149, both Vercel, staging and production health: passed | Verified |
| 4.8 Nothing readable on the server, and times for large vaults | [PR #209](https://github.com/Adityapawar5105/rebatehq/pull/209) | `f151b16` | CI #682, two-account test #67, both Vercel: passed; security review: one finding, fixed | `73c91ba` (squash) | CI #683 failed twice: a race in the new test, and figures that moved on the margin page (both fixed with 4.9, CI #686 passed); smoke #150, both Vercel, staging and production health: passed | Merged; verified with 4.9 |
| 4.9 Documents: whitepaper, vault recovery, the new-laptop rehearsal; margin figures that stay in place | [PR #210](https://github.com/Adityapawar5105/rebatehq/pull/210) | `4f75351` | CI #685, two-account test #70, both Vercel: passed; security review: nothing found | `189b7f2` (squash) | CI #686, smoke #151, both Vercel, staging and production health: passed | Verified; the rehearsal on two laptops is the owner's |
| 5.1a Invite, send again, cancel and remove inside People | [PR #211](https://github.com/Adityapawar5105/rebatehq/pull/211) | `a5d2e73` | CI #687, two-account test #71 (one page load from the vault to the removal, real sign-in, email and Storage), both Vercel: passed; security review: nothing found | `9802957` (squash) | CI #688, smoke #152, two-account test #72, both Vercel, staging and production health on `9802957eba1c`, sync 404, relay 401 | Verified |
| 5.1b One Team and sharing page; closing records of Phases 2 and 4 | [PR #212](https://github.com/Adityapawar5105/rebatehq/pull/212) | `9bf88e0` | CI #690, two-account test #74, both Vercel: passed; security review: four findings while building, fixed. CI #689 failed on an earlier head (see the notes) | `cc6b992` (squash) | CI #691, smoke #153, two-account test #75, both Vercel, staging and production health on `cc6b9923d233`, sync 404, relay 401 | Verified |
| 5.2 Who sees what, with a printable PDF | [PR #213](https://github.com/Adityapawar5105/rebatehq/pull/213) | `b151389` | CI #692, two-account test #78 (started by hand), both Vercel: passed; security review: nothing found | `884d27e` (squash) | CI #693, smoke #154, both Vercel, staging and production health on `884d27e4f5b0`, relay 401, sync 404 on production and 401 on staging, where it is on now | Verified |
| 5.3 Plain words | [PR #215](https://github.com/Adityapawar5105/rebatehq/pull/215) | `a78be1b` | CI #696, sharing run #84 (two-account test and team simulation, started by hand), both Vercel: passed; security review: nothing found | `2391c11` (squash) | CI #697, smoke #156, both Vercel, staging and production health on `2391c11d0e3a`, relay 401, sync 404 on production and 401 on staging | Verified |
| 5.4 When prices last changed, on Pricing and Quotes | [PR #216](https://github.com/Adityapawar5105/rebatehq/pull/216) | `f38d4d4` | CI #701, sharing run #88 (two-account test and team simulation), both Vercel: passed; security review: nothing found. Runs #85 to #87 failed on the new check itself (see End of Phase 5) | `fe9e900` (squash) | CI #702, smoke #157, sharing run #90, both Vercel, staging and production health on `fe9e9003ac89`, relay 401, sync 404 on production and 401 on staging | Verified |
| 5.5 The file on the team page; closing records of Phase 5 | [PR #217](https://github.com/Adityapawar5105/rebatehq/pull/217) | `4f68f36` | CI #703, sharing run #91 (two-account test and team simulation, started by hand), both Vercel: passed; security review: nothing found | `91235c1` (squash) | CI #704, smoke #158, both Vercel, staging and production health on `91235c18e6e2`, relay 401, sync 404 on production and 401 on staging | Verified |
| 6.1 Leak and margin results of the team | [PR #218](https://github.com/Adityapawar5105/rebatehq/pull/218) | `a84f8d6` | CI #705, sharing run #93 (two-account test with a sales file, and team simulation), both Vercel: passed; security review: three findings while building, fixed | `c8f3c8d` (squash) | CI #706, smoke #159, sharing run #95, both Vercel, staging and production health on `c8f3c8d613fe`, relay 401, sync 404 on production and 401 on staging | Verified |
| 6.2 Supplier claims and rebate agreements of the team, to read | [PR #219](https://github.com/Adityapawar5105/rebatehq/pull/219) | `2e5921f` | CI #707, sharing run #96 (two-account test with a claim, and team simulation), both Vercel: passed; security review: nothing found | `76e26cf` (squash) | CI #708, smoke #160, sharing run #97, both Vercel, staging and production health on `76e26cf76886`, relay 401, sync 404 on production and 401 on staging | Verified |
| 6.3 Shared documents | [PR #220](https://github.com/Adityapawar5105/rebatehq/pull/220) | `8359342` | CI #712, sharing run #102 (two-account test with the shared PDFs for six roles, and team simulation), both Vercel: passed; security review: eleven findings while building, ten fixed, one shown on the page. CI #710 and #711 failed on earlier heads (see the notes) | `06e5d18` (squash) | CI #713, smoke #161, sharing run #103, both Vercel, staging and production health on `06e5d1832819`, relay and vault-copy answers signed out: passed | Verified |
| 6.4 Close month | [PR #221](https://github.com/Adityapawar5105/rebatehq/pull/221) | `7f24022` | CI #716, sharing run #106 (two-account test: the same code and totals for the Owner, the Sales Manager and the Accountant; and team simulation), both Vercel: passed; security review: three findings, a second review: two, all fixed. Sharing run #104 failed on an earlier head (see the notes) | `b84d8b3` (squash) | CI #717, smoke #162, sharing run #108, both Vercel, staging and production health on `b84d8b35c706`; `/api/relay` 401 on both, `/api/vault-sync/head` 404 on production and 401 on staging | Verified |
| 7.1 to 7.4 Professional reports and exports log | | | | | | |
| 8.1 to 8.6 Remaining items rated 7 or lower | | | | | | |

## Measured history

| Date | Commit | Steps (Owner / member / key and Publish) | Approve → member sees data | Save → member sees, median | Publish buttons found | Roles correct (of 6) | Prompts |
|---|---|---|---|---|---|---|---|
| 2026-12-21 UTC | 12dbf9b | 55 logged join operations including 26 polling navigations; human counts pending | 64.037 s | 358.809 s automatic, with recheck | Yes | Rep matched, four stale, one blocked | Owner unlocked again |
| 2026-12-22 | d7e2b97 | Not counted | 61 s after the vault was ready | 358.808 s automatic; 31.108 s with Publish now, with recheck | Yes (removed in 1.4) | 6 of 6, each in 1.7 to 9.4 s after one confirm | None in Settings (PR 1.1) |
| 2026-12-22 | 7c42a70 | Not counted | 60 s after the vault was ready | 7.383 s median, 7.387 s max; straight after another edit 14.449 s max; edit then lock 2.374 s | No | 6 of 6, each in 1.7 to 7.4 s after one confirm | None in Settings (PR 1.1) |
| 2026-12-22 | 20b754a | 5 / 5 / 0 | 6.445 s from the click on Approve to a readable shared price | 7.158 s median, 7.176 s max; straight after another edit 13.961 s max; edit then lock 2.401 s | No | 6 of 6, each in 1.7 to 8.5 s after one confirm | None in Settings (PR 1.1) |
| 2026-12-22 | 9266cf3 (end of Phase 1, `sharing-phase1-2026-12-22.json`) | 5 / 5 / 0 | 6.947 s from the click on Approve to a readable shared price | 7.131 s median, 7.144 s max; straight after another edit 13.945 s max; edit then lock 2.363 s | No | 6 of 6, each in 1.7 to 8.5 s after one confirm | None in Settings (PR 1.1) |
| 2026-12-22 | b4f863f (end of Phase 2, `sharing-phase2-2026-12-22.json`) | Not counted | 4.687 s from the click on Approve to a readable shared price | 7.364 s median, 7.399 s max; straight after another edit 14.656 s max; edit then lock 2.384 s | No | 6 of 6, each in 1.7 to 7.4 s after one confirm | None in Settings (PR 1.1) |
| 2026-12-23 | 07a91e1 (end of Phase 3, `sharing-phase3-2026-12-23.json`) | 5 / 5 / 0 | 4.910 s from the click on Approve to a readable shared price | 6.750 s median, 6.882 s max; straight after another edit 14.467 s max; edit then lock 2.153 s; a second price editor's change 7.313 s | No | 6 of 6, each in 1.7 to 7.3 s after one confirm | None in Settings (PR 1.1) |
| 2026-12-24 | 4f75351 (end of Phase 4, `sharing-phase4-2026-12-24.json`) | Not counted | 4.446 s from the click on Approve to a readable shared price | 6.724 s median, 6.834 s max; straight after another edit 14.017 s max; edit then lock 2.141 s; a second price editor's change 7.302 s | No | 6 of 6, each in 1.7 to 7.4 s after one confirm | None in Settings (PR 1.1) |
| 2026-12-25 | f38d4d4 (end of Phase 5, `sharing-phase5-2026-12-25.json`) | Not counted | 6.438 s from the click on Approve to a readable shared price | 7.109 s median, 7.117 s max; straight after another edit 13.895 s max; edit then lock 2.370 s; a second price editor's change 7.312 s | No | 6 of 6, each in 1.8 to 9.1 s after one confirm | None in Settings (PR 1.1) |
| 2026-12-25 | 7f24022 (end of Phase 6, `sharing-phase6-2026-12-25.json`) | Not counted | 4.258 s from the click on Approve to a readable shared price | 6.708 s median, 6.720 s max; straight after another edit 14.000 s max; edit then lock 2.129 s; a second price editor's change 6.795 s; a supplier payment 7.300 s | No | 6 of 6 for ten data sets, each in 1.7 to 9.1 s after one confirm | None in Settings (PR 1.1) |

## Defaults in use until the owner decides

D1 workspace recovery off. D2 code check off, a second device still needs one Approve. D3 plus and dot addresses are separate accounts. D4 passkey unlock off. D5 idle lock 30 minutes. D6 Spanish and French hidden until reviewed. D7 vault sync off until rehearsed, three versions, Professional and Scale. D8 error tracking waits for the owner.

## Waiting on the owner

| What | Blocks |
|---|---|
| Whether an Accountant should receive shared documents by default (6.3, 6.4). The plan's table says no; without the tick they miss the documents of a closed month | Nothing; the Owner of a workspace can tick it |
| Whether an Accountant may record a supplier payment for the whole team (6.2 shares claims to read; today they tell the person who keeps the claims) | Nothing; a later PR if wanted |
| Approval to apply each new Supabase migration to staging and production, after its Restore Drill (none waits now) | Work that reads the new tables |
| The tests in `docs/TESTS_AFTER_PHASE_8.md`. **Owner's decision, 24 December 2026:** the two-laptop test of Phase 4 and everything like it is done after Phase 8. **Later the same day:** the cloud copy is switched on for staging, and what can be tested with made-up accounts is simulated (`scripts/test-team-simulation.mjs`). Production stays off. Every phase adds its own tests to that list when it closes | Full closing of Phase 4, and switching the cloud copy on in production |
| A schedule for `scripts/purge-compacted-pack-chunks.ts` (PR 1.4 makes about ten times more versions) | Nothing yet; Storage grows until it runs |

## PR 1.1 notes

Local checks on the PR's head (22 December 2026, Windows, Chrome and Firefox): the new Settings navigation gate in the lab, first failing on `e95489f` and then passing with every fix, ten round trips; the full lab vault gate; the relay gate, 18 checks; all unit suites, types, migration lock, schema and service-role checks; the dependency audit. One relay run beside two full browser gates ended with the browser out of storage for the test vault; alone, the same build passed. The real account pages run only in CI (`--auth`), because this computer has no local Supabase.

Three separate causes, each reproduced on `e95489f` in the lab before any fix:

1. The workspace menu used plain links to the account pages, so each one reloaded the page and locked the vault.
2. Browser Back onto one of the vault's `#page` addresses carries no router state. Next.js ignores it: the address changed and the account page stayed on screen. Reloading then locked the vault.
3. Activity on an account page never reached the worker, so the idle lock could run out under someone working there.

- **Kept as pages.** The handoff suggested moving the four account pages into the vault app as the likely fix. The causes were narrower, so they stay separate server pages for now; PR 5.1 replaces them with one page inside the vault.
- **Remaining risk until 5.1.** The first move to an account page after a new deployment, or while the network is down, can still be a full page load, because the client router falls back to one. That locks the vault.
- Neither shell has a clickable breadcrumb. The "breadcrumb" path is tested through the logo and the Settings parent link.

## PR 1.2 notes

- **Changed from the handoff, on purpose:** the handoff has the Owner's device sign the invited role when a person joins. The role is a label from the server, so for a role with cost that would let the server hand out cost. Such a person now joins as a Sales Rep and the Owner confirms with one click. PR 1.5's Approve shows the role and makes both one click, which restores the handoff's flow.
- **Handoff and code disagree:** it says a Pricing Owner may change non-owner roles. The signed-grid rules and the server let only an Owner change roles. Left as it is.
- **Found and fixed on the way:** a sharing session that went on saving after a key publication put the draft just signed back, marked as out of date; naming a Pricing Owner on a shared workspace was undone by the next sync; workspace access lowered on the Users page made every later key renewal fail.
- **Received cost on a lowered seat:** the items whose cost came from the team are known from the kept copy. A seat lowered before this version has no such list, so all its item costs are cleared. A publisher whose role is lowered keeps the cost they imported themselves; the role hides it.
- **Until the migration is applied** the invited role is not stored, and people join as Sales Reps with a notice.

## PR 1.3 notes

- The expected table in the handoff (section 5.4) and the code agree for every data area and role.
- Cells the handoff left to check, as the code has them: a Pricing Owner and an Admin / IT may change roles inside a vault, but once team sharing is on only an Owner's change is signed; the finance package is open to every role with cost, Sales Manager included; Audit is open to Owner, Pricing Owner, Pricing Manager, Accountant and Admin / IT. Nothing was changed; the owner may want to look at the finance package for Sales Managers.

## PR 1.4 notes

- **The timings alone would not have worked:** a waiting send was looked at only once a minute. The worker now sets a timer for it.
- **What the 15 seconds covers:** the target is measured with edits more than 15 seconds apart. An edit made straight after a send waits for the 15-second gap first, so back-to-back edits can take longer; the two-account test records them separately and does not hold them to the target.
- **The real guarantee is the next unlock.** Sending while a tab closes is best effort, because the browser may end the worker at once. What did not get out is found by comparing with what this device last sent.
- **Storage is not flat by itself, which the handoff assumed.** After a full copy the older versions leave the database, but their encrypted chunks stay in Storage until an operator runs `scripts/purge-compacted-pack-chunks.ts`. With about ten times more versions this needs a schedule; it is on the owner's list.
- **Still calling `relayRotate` from the screen until PR 1.5:** starting sharing, and letting in a new device when the Owner checks device codes. Without the second one, workspaces with the code check could not add anyone.
- **Old open tabs:** a tab opened before this version shows a request for a fresh copy as one operation it could not read, until it is reloaded.
- Local timing: 500 small updates to a 100,000-row price book apply in about a quarter of a second.

## PR 1.5 notes

- **Measured locally** (22 December 2026, real screens and worker on the production SQL in PGlite, no sign-in or email): 5 actions for the Owner (invite form 4, Approve 1) and 5 for the new person (link, name, passphrase twice, create; the handoff allows 6 with the recovery-code step of PR 2.3); data on the new screen 5.2 to 6.7 s after Approve in Chrome and Firefox (final version).
- **Interrupted at every step:** the tests stop the app before and after each server call. This found one real fault: a start of sharing that was cut off would have left the Owner unable to approve anyone.
- **"Your data is here" waits for the data.** Keys arrive a second or two before the data; the first version said it too early.
- **Deviations from the handoff:** (1) only Owners can approve, because only an Owner may sign a new person into the team list; (2) with the code check on, the full code is typed on both sides instead of comparing six characters on the card, so that check is not weaker than before; (3) Account › Licence keeps its Approve button for an Owner's own new computer, for Starter and while sharing is off.
- **A review before the push found four gaps the tests could not see:** with the code check on and the migration not yet applied nobody could be approved; a declined person kept their seat and their screen kept waiting; approving before the person set up their vault was untested; and the 10-second measurement had become easier than the handoff's (it now runs from the click on Approve until a shared price is readable).
- **CI on `01d4d51`:** every job passed except the Firefox one, whose local mail service could not take port 54324 in three attempts, so no test ran. Nothing was listening on the port, which leaves an outgoing connection of the runner: Linux gives those ports 32768 to 60999. The local Supabase ports moved below that range (25320 to 25327); `tests/local-ports.test.js` keeps them there.
- **A gap of PR 1.2 closed here:** a role confirmed for someone who was on the server's list but not yet in the signed team list was dropped as already done.

## PR 3.4 notes

- **Why the relay gate failed once on `main` after PR 3.3 ("Sharing is unavailable"), and again here:** the Owner made 245 reads in a minute and the server allows 240. The report this PR added to the gate showed it (CI, 23 December 2026). Every sync read the member list twice and asked for each of up to seven data lists separately. The member list is now read again only when the sync brought new keys, and one read (`mode=heads`) says which data lists have news. The limit is unchanged, and the gate now fails on any refused request.
- **Room left under the limit:** the relay gate on GitHub, which clicks much faster than a person, reached 194 reads in the Owner's busiest minute on the merged head.
- **Timings on the merged head (two-account run, five edits each):** separate edits 6.6 to 7.2 s, in quick succession 13.9 to 14.5 s, Approve to data 5.3 s.
- **A change could arrive up to ten minutes late.** A version is announced before its data is uploaded. A device that looked too early found nothing and, with the doorbell open, did not look again until its slow check. It now looks again after 2 seconds, then 4, 8 and so on up to a minute.
- **The first CI run here failed on something else:** on a quote, suggestions that loaded after a line was added pushed Submit 129 px down, so a click did nothing. The fault was there before; Submit no longer moves, and the vault gate checks it.

## PR 3.5 notes

- **Both faults were seen on `main` at `933d2cb` before the fix** (23 December 2026; the real vault service and relay store, `tests/two-publishers.test.ts`). Case 1, wipe: expected 5 prices and 1 floor on the rep's computer, got 0 prices and 1 floor. Case 2, undo: expected 9900, got 10500.
- **The owner replaced the first version of the plan on 23 December 2026:** the last edit wins and a history shows it; there is no "use mine or theirs" question.
- **Timings before** (five two-account runs on GitHub, PRs 3.1 to 3.3, five separate edits each): slowest separate edit 7.24 s, slowest in quick succession 14.56 s, against 15 s.
- **Differences from the plan, and why.** (1) What is sent is the agreed copy with noted edits, not the vault's merged rows, so rule 7's case cannot be sent at all; rows missing without a deletion stop the pack and ask. (2) A guardrail's floor based on cost travels apart from its target. If one person lowers the target below a colleague's cost floor, the vault shows the target as the floor, which is stricter, instead of taking the later edit's whole row. (3) Restore needs the right of the ordinary edit it stands for: importing data for prices, items, customers and costs (an Owner who is not the Pricing Owner already changes prices by importing a price list), pricing for guardrails.
- **A lowered Pricing Owner** loses every cost that is in the team's copy, their own rows included. The server keeps that copy and every Owner's vault now receives it. Cost that was never shared stays and the role hides it.
- **Found by the full local run (23 December 2026).** Looking at every list before each send took the busiest sender to 227 of the 240 reads the server allows in a minute; PR 3.4's single read (`mode=heads`) now answers for all lists. A vault that starts again from an older full copy (the app closed at the wrong moment, or its base was lost) took newer history lines for deleted ones and called the copy damaged. Lines that a later step of the same walk brings back no longer count as gone.
- **Found by the reviews before the push (23 December 2026).** A vault put back from a backup, whose connection then failed for a moment, took its own newer sends for broken ones and sent its old copy over them (seen in a failing test first). It now goes over a send only when Storage says its data was never stored or is unusable. A failed request is tried again within seconds instead of at the next slow check, as PR 3.4 does for data that is not there yet.
- **Found by the two-account workflow's new third person (23 December 2026, first run on `66bcf29`).** An import refused every price, item, customer and vendor cost that came from the team as "already imported from another file", so a colleague could not import an updated price list, and an Owner could not replace their own file after a colleague changed one of its prices. An import now updates the team's row in place. A blank or missing column leaves the team's value (an item list without a cost column would otherwise have erased the team's costs), and removing the file later does not delete the team's rows. `tests/two-publishers-import.test.ts` (6 tests, all failing first).
- **Found on its second run (`c7e1110`).** Team and roles showed a colleague who had just joined by email instead of the name they gave, because the Owner's vault stores the email until someone types a name. The name they gave is shown now (`shownName` in `lib/team.ts`).
- **Its third run (`e29ebca`) never ended.** The workflow's privacy scan waited for the full headers of requests that were open when the Owner's page was left, which the browser never reports. What was sent is now scanned at once, a request the old page left open is not waited for, and a scan that does not end within 30 seconds fails by name (`tests/sharing-privacy.test.js`).
- **Limits:** 1,000 history lines for each pack; a command that changes more than 100 rows is one line with a count; deletions are remembered for a year.
- **Timings after** (the merged head's two-account run): slowest separate edit 6.88 s, slowest in quick succession 14.47 s, the second editor's own change 7.31 s. Not slower than before.
- **Old open tabs** are kept out by the server (`format=2`): they keep their last good copy and unsent edits until they are reloaded. They cannot be told why: an old tab shows its general message ("Sharing is unavailable. Your encrypted local save is safe."), so everyone has to be asked to reload open tabs on the day of the release.
- **Known risk:** if a sender's newest copy is damaged and that computer never comes back, nobody can send that list until an Owner renews the keys and sends it again.

## End of Phase 3 (23 December 2026)

- **Exit rule met:** five separate edits each reached the other person's open screen in 6.7 to 6.9 s, with no button and no reload. The target is 15 s for 95 of 100; five runs cannot show a percentile, so the slowest of the five is what is held to it.
- **Room under the read limit.** The relay gate on GitHub reached 218 of the 240 reads a minute for the Owner on PR 3.5's head. A sender synced again before each list it sent. It now syncs once for the whole send; the server refuses a version under old keys, and then the round is repeated (`tests/sharing-sender-reads.test.ts`).
- **Handoff section 6:** R8 (role changes) and R11 (speed of a price change) are done. R5 (approving a computer) is done but for the page of its own in PR 5.1. R10 (passphrase in Settings) is done, with the one remaining case in the PR 1.1 notes. R13 is done for the recovery code; the second computer is Phase 4.
- **Not verified:** two real people on two real computers in production (handoff section 5.2).

## End of Phase 4 (closed on paper 24 December 2026; one step is open)

Written after Phase 5 had begun. The closing steps of the handoff's section 8 (the measured run saved, a history row, the statuses of section 6) were skipped when PR 4.9 merged. The run itself had passed on that head.

- **Built and off:** a person's whole vault goes to an encrypted cloud copy, a new computer opens it, one computer writes at a time, and signing out can remove the vault. `VAULT_SYNC_ENABLED` was not set on staging or production; the routes answered 404. Staging has it since later that day (checked signed out: staging 401, production 404).
- **Sharing is as fast as before:** a single price edit reached the other person's open screen in 6.7 to 6.8 s (target 15 s).
- **Sizes** (`cloud-copy-sizes-2026-12-24.json`; browser, app and Storage on one GitHub machine, no internet line between them): download and open took 4.1 s for 100,000 lines (27 MB), 12.7 s for 1 million (139 MB) and 31.8 s for 2 million (322 MB). Worked out, not measured, a 50 Mbps line adds about 4, 22 and 52 s. The handoff's targets are 60 s and 3 minutes for the first two.
- **Nothing readable on the server:** checked in Storage, every table, the logs and the browsers' traffic (PR 4.8).
- **Forgotten passphrase on a new computer:** a browser opens the cloud copy with the recovery code and sets a new passphrase (`scripts/test-cloud-copy.mjs`, Chrome and Firefox). This is in the lab test, not in the two-account test the handoff names.
- **Handoff section 6:** R3 (a new laptop starts empty) and the second half of R13 (a laptop dies) are built, and stay open until the rehearsal, because customers do not have them yet.
- **Open, so the phase's exit rule is not met:** on a second real laptop, sign in, approve, unlock and find the same counts for a vault of 1 million lines. This needs the owner, who set it after Phase 8 (24 December 2026): item B1 of `docs/TESTS_AFTER_PHASE_8.md`.

- **Simulated with sharing and copies both on** (24 December 2026, `team-simulation-2026-12-24.json`): an Owner, a Sales Rep and a Pricing Owner. The rep's second computer opened their vault, was let into the team by the Owner's computer and held no key to cost. A price changed on the Owner's second computer reached everyone, and did not go back when the first computer returned. Two people changed one price each in the same list at the same moment, and both changes stayed. Signing out with the vault and coming back, a removal, an invitation back as an Accountant, and the Owner taking the permission away did what they should. The vault was small, and everything ran on one machine. Runs #76, #79 and #80 failed on the test itself: it took an empty folder for a vault, looked for a button on another page, and opened Price Check as an Accountant, who has none. Run #81 passed.

## End of Phase 6 (25 December 2026)

- **6.1:** the Accountant and the Sales Manager, who imported nothing, see the importer's leak and margin totals to the cent, without an invoice number.
- **6.2:** the Accountant finds a supplier claim, what is still owed and who recorded the payments, with no file of their own. A payment stood on their open screen after 7.3 s.
- **6.3:** a leak report, review pack, digest or quote is shared as a PDF. A Sales Rep receives quotes only and does not learn that a document with cost is there (two-account test, relay gate, and tests on real vaults).
- **6.4:** a closed month has the same figures and the same check code on every computer that receives the results, and a later import does not change it.
- **For each new data set** the privacy checks, the limits of the server (`tests/relay-quota.test.ts`) and the two-account test were extended. No Supabase migration in this phase.
- **Sharing is as fast as before** with ten data sets instead of seven: a price edit reached the other person's open screen in 6.7 s (target 15 s).
- **Handoff section 6:** R2 (finance results do not share) is done. R12 (the team on the same numbers) is done for results, supplier claims, documents and closed months; quotes are still each person's own, apart from approvals and the PDF somebody shares. L15 (closed months can change) is half done: closed figures no longer change, and imports and edits of a closed month are blocked in PR 8.4.
- **Older faults fixed on the way:** access that was lost after Approve waited five minutes (6.3); four in sharing (6.4, in its notes).
- **Not explained:** Approve took more than a minute in one run (#711). It has not happened again; the test records the page now.
- **Not verified:** two real people on two real computers (session E of `docs/TESTS_AFTER_PHASE_8.md`), the Spanish and French texts by a native speaker, and an open tab from before 6.4 being told to reload on the live site.

## End of Phase 5 (25 December 2026)

- **One page:** on Settings › Team and sharing an Owner invites, sends an invitation again, approves a computer, changes a role, sees who receives what, and removes a person, without loading a page again (two-account test, 24 December 2026 and run #88).
- **Who sees what** in plain words with a PDF, worked out from the enforced rules. **Plain words** on every normal screen in three languages, held by a test. **Pricing and Quotes** say when somebody last changed a price, and who. Sharing with a file is a closed part of the same page.
- **Sharing is as fast as before:** a price edit reached the other person's open screen in 7.1 s (target 15 s). Removing a person took 2.3 s.
- **Handoff section 6:** R1 (sharing spread over six places), R5 (approving a computer), R6 (who receives what), R7 (the file) and L28 (Settings) are done. L9 (the users table at 1024 px) is done by its replacement. L2 (navigation) is partly done: an Owner has 10 Settings pages in the menu where there were 16; the rest is PR 8.1.
- **Not built as the handoff lists it:** "last synced" for each person in the People table. The server does not keep it, so it needs a migration and the owner's yes.
- **How PR 5.4 got through its checks:** the two-account test stopped three times (runs #85, #86 and #87), each time on the new check itself: it expected an email where the label has a name, took a test address for a sign-in ID, and looked for the label on the import page. Run #88 passed. The local gates cannot run that test, because it needs real sign-in.
- **Not verified:** the Spanish and French texts by a native speaker, the PDF on paper (D2 of `docs/TESTS_AFTER_PHASE_8.md`), and two real people on two real computers (session A there).

## End of Phase 2 (record added 24 December 2026)

Phase 2 also had no closing record. The two-account test had passed on its last head (`b4f863f`, run #28); its measurements are now in the history above. Section 6: R13 done for the recovery code. PR 2.4 is deferred until decisions D1 and D4.

## PR 4.1 notes

- **Built from the live-sync plan's PR 2.1** (the owner's file of 23 December 2026), checked against current `main`. The app does not use any of it yet, and it changes nothing for people.
- **Differences from the plan, and why.** (1) A copy's pieces are under the id of the upload, not its sequence number. A piece is never overwritten, so an upload that broke off could otherwise never be repeated, and two computers could mix their pieces in one copy. (2) An upload is reserved first; without that nobody can put a byte in the bucket. (3) A copy counts only when Storage has every announced piece with its size. (4) The server's key half has generations: a computer that is removed, or goes with a released seat, never learns the half of a later copy. The plan had one half for good. (5) The Owner's yes is read from the signed team list (`vaultCopies`), so the server cannot switch copies on by itself; a workspace that never started sharing allows only its Owner.
- **Found by the reviews before the push (23 December 2026), each fixed.** A person removed while saving could have made the Owner's "Remove" fail, or left a key half behind. A computer that was removed but still signed in could have deleted the person's whole cloud copy. A seat that is released deletes its computers instead of revoking them, which did not give a new key half (seen in a failing test first).
- **Not run locally:** requests at the same moment and the real Storage service need Docker, which this computer does not have. Both run in the database CI job (`scripts/test-vault-sync-race.ts`, `scripts/test-vault-sync-storage.ts`) and passed on their first run there (CI #652): 20 of 20 rounds of two first copies kept exactly one; 25 copies saved from two computers, each number once; 20 of 20 rounds after a lost computer used a new key half; 40 of 40 removals during a save succeeded and left nothing.
- **For PR 4.6:** a member without a seat has no approved computer, so they cannot delete their cloud copy themselves. It goes when they leave the workspace or the workspace is deleted.

## PR 4.2 notes

- **What the handoff names** (`GET share`, `GET head`, `POST advance`) and what the design of PR 4.1 needs beside it: `begin` (an upload is reserved first), `token` (the person's own session token for Storage, as team sharing has), `drop` and `tidy` (delete my cloud copy, forget replaced ones). They have no screen yet.
- **An unapproved computer is refused everything**, `head` and `drop` included, by the database and not only by the route. **The first version of this PR (`93b034d`) only believed what the request said:** a removed computer that was still signed in, or a new one, could name the approved computer, get the key half and delete the copies (seen in a failing test, 200 and 200). Found by the automated security check of the push. Now each browser proves itself with a secret, a sign-in is tied to its computer once, and Storage checks the same sign-in. PR 4.1's migration was still pending and on no hosted database, so it was changed instead of adding a second one.
- **Why not a signature with the computer's sharing key**, which was considered: that key lies inside the vault, so a cloud copy would carry it to the person's other computers, a removed one included; a new computer has no vault yet; and Storage cannot check it.
- **For PR 4.4 and 4.6:** `SIGNIN` means signing in again on this computer helps. If it does not (the browser's cookies were deleted but not its storage), the computer has to register as a new one and be approved again; that needs a button. The same button is for a computer that was approved before the server setting went on: it has no secret, and the Owner's approval has to cover the secret, so it registers again and is approved once. A computer gets its secret within ten minutes of registering or not at all. (Automated checks found two easier rules too weak: any fresh sign-in, and any computer that still waits.) Computers that register while the setting is on need nothing. `SIGNIN` is what both cases answer today; the app has to tell them apart.
- **One's own copy can always be seen and deleted** from an approved computer, also with an expired licence, a smaller plan or the Owner's setting off.
- **Found by an existing check:** the file with the sizes imported the browser's vault code, so a server route would have reached the vault's schema. It imports nothing now, and a test compares its numbers with the vault's.
- **Checked in CI on the real app:** `scripts/test-vault-sync-routes.mjs` (one person, two browsers). No page calls the routes until PR 4.3.

## PR 4.4a notes (24 December 2026)

- **What was wrong:** Settings › Sharing tells an Owner with one computer to keep an encrypted backup, in case that computer is lost. On a new computer the backup gave the data back but not the team: the new computer signed the next keys itself, and every key publication has to come from a computer that already had the ones before. The server refused it (seen in a test; nothing wrong was ever published), and once the new computer was approved the team's changes were refused as well, until another Owner's computer renewed the keys.
- **Now:** the old computer's key, which comes with the vault, reads the keys made in between and signs one publication, the one that lets the new computer in. After that it is deleted from the vault. With the code check on this needs no code for the new computer itself, whose own key is compared with the listed one; every other new computer still needs its code.
- **What the old computer had waiting** (a send, a key publication, confirmed role changes, approved codes) stays with it (`movedRelay`).
- **The lost computer was removed first** (the natural reaction): keys made in between are for neither computer, and the new one stopped at them for good, also for people who are not Owners. It now checks the chain through them and starts again from the newest keys once those are for it (`startAgain`). Approval requests shared before that are not on this computer any more; prices come from the newest full copy.
- **It happens by itself:** the background check sets a moved vault up for this computer and sends its key again when the first try failed. An edit that was unsent in the backup loses against a later one (`tests/recovery-kit-vault.test.ts`, on real vault services).
- **In a real browser:** the signed-in test of PR 4.4 (`scripts/test-cloud-copy-auth.mjs`) opens an Owner's vault on a second computer and waits until that computer is in the team's newest keys, with nobody pressing anything.
- **Still open:** when the lost computer is removed in Licence before the new one was let in, and no other Owner's computer is in the team, nobody can sign any more. The screen now says in which order to do it; undoing it needs a change on the server.

## PR 4.7a (24 December 2026)

- **The fault, in the app as it is now:** "Start again" on the unlock screen (forgotten passphrase) deletes the vault, and with it this computer's private sharing key. The computer keeps its id, and the server still lists the old key under it. The new vault makes a new key, which the server refuses ("This device has different sharing keys. Enrol a new approved device instead."), and no screen offers to do that. The person cannot get back into the team on that computer. Reproduced with the production relay store: `register` answers `DEVICE`.
- **The rule on the server is right:** a second key for a known computer must not be accepted on its word.
- **It was silent after the first time:** `registered` compared the computer's id only, not its key. So the second try registered nothing, failed at nothing, and the person simply never got the team's data. It compares the key now.
- **Fix:** where the refusal comes back, the page says that this computer has to be approved again, with one button: it registers as a new one (`newDevice`, as in PR 4.4). That covers people who are in this state already. Nothing is asked at "Start again" itself: someone who then restores a backup of this same computer has its key back and needs no approval, and without sharing nothing changes at all.
- **A computer that waits with data in its vault** shows its licence line again; it was hidden for every waiting computer, also where the waiting card is not shown.
- **Checked:** `tests/start-again.test.ts` on the real relay store (refused each time; as a new computer today's prices and no cost), and the browser flow (`scripts/test-invite-flow.mjs`): delete the vault, make a new one, ask, one Approve, prices there.
- **Not solved:** a sole Owner who starts again. Nobody else can sign keys for their new computer; that needs a change on the server (the known gap for sole Owners).
- **One run of the browser flow ended with a crashed page** while four vaults were open on this 7 GB machine; with two of them closed it passed twice. The cause of the crash was not looked into further.

## PR 5.1a notes (24 December 2026)

- **The list needed no new route:** `GET /api/users` and `GET /api/invites` were there. `VaultApp` keeps the list and asks for it again when the Team page opens, every minute while it is open, after each action and after an Approve.
- **A removal** is the server's DELETE and then the worker command `memberLeft`. If the second part is refused (a read-only licence) the person is out all the same, and the page says what is left to do.
- **Found by the review and by the tests:** with the code check on, a new computer whose code was not typed holds back every new key, so "in a few seconds" would have been untrue (`keysWait`); a renewal that failed once waited five minutes and then longer, also for a removal; a removal on the account page could wait just as long. A computer that is out of the workspace now never waits for a later turn.
- **Not in it:** "last synced" per person. The server has no such time; it needs a migration, which is the owner's to allow.

## Design of PR 6.3: shared documents (25 December 2026, before any code)

**Goal** (handoff): review packs, leak reports and quote PDFs reach the team, encrypted and with a size limit. A document that shows cost is tagged so and follows the cost lock: a Sales Rep never receives one.

**The hard part.** A Sales Rep receives the data set `documents`, so their computer holds its key. A cost document under that key alone would be readable there, and a tag with a filter on the page is no lock.

**Cost documents are locked a second time, inside the copy,** with a key made from the `cost` key of the same keys' generation, under a label of its own. Opening one takes both keys, which is the rule of the handoff. All of them stand in one closed field, so that a Sales Rep's computer learns neither a title nor how many there are, and that field is dropped before anything is saved on a computer without cost. What is left, for SECURITY_REVIEW.md: such a computer can fetch the closed bytes and cannot open them. No Supabase migration. A thirteenth data set was not chosen: the server's rules list twelve names, and an app that asked for one more before its migration could not renew anybody's keys.

**Checked first, read-only:**
- The **Leak Report prints invoice numbers, source file names and the largest lines behind each finding.** Decision D17 says they are never shared, so the report that is shared is built without its evidence pages and file names, and says so. The review pack and the weekly digest hold none.
- A quote PDF is the customer's own document. A test reads its text for cost, floor and margin.

**Rules:**
1. What shows cost is decided by the kind of document, in one table: leak report, review pack and digest do, a quote does not, and a kind nobody listed does. The person never chooses. It is checked when sending and when receiving.
2. Documents of several people stand side by side, so the rule of 6.1 and 6.2 on whose copy goes out does not fit. What waits here is "share this" and "take this back"; it is applied to the team's newest copy. A list made from "my documents" would let a person's second computer delete them.
3. The code of a document is the SHA-256 of its bytes. The same document shared twice is one document, and PR 6.4 names a closed month’s review pack by this code.
4. Two copies are compared by what is in them once opened. The second lock gives other bytes each time, and compared closed they would be sent for ever.
5. At most 2 MB for a document, 10 MB and 60 documents in all, said before sharing. Every change sends the whole set, and every save of a vault carries it.
6. Nothing is shared by itself: a button says who will receive it. Only a person who sends has the button, because only they can sign.
7. The bytes stand in a table of their own (local vault v31), not in the text that is read at every look.
8. Whoever made it, or an Owner, can take a document back. It then goes from everyone's vault; a file somebody saved outside RebateHQ stays, and the button says so.

**Tests that would be easy to miss:** a Sales Manager who becomes a Sales Rep keeps the quotes and loses the rest; a real Sales Rep session cannot open the closed field, and their vault holds no trace of it; two people share at the same moment and both documents stay; a document taken back does not return after another person sends or after access is renewed.

**For the owner, does not hold this up:** the Accountant does not receive documents unless the Owner ticks it (handoff, table 5.4), so they would not get the documents of a closed month (PR 6.4) either.

## Design of PR 6.4: close a month (25 December 2026, before any code)

**Goal** (handoff): the results and documents of a month are frozen with a hash, so that everyone sees the same closed numbers. Signed by a person who sends; to read for everyone; the hash is shown on every receiver's copy. The action is called **Close month**; there is no Publish button. The lock on imports and edits of a closed month is PR 8.4.

**Closed months travel in the data set `results`.** The Accountant is their main reader and receives results, but shared documents only when the Owner ticks them. An event in the relay's log was not chosen: a person who joins later never sees the old ones. No Supabase migration. The figures are not those of the live results (6.1), which cover the last 90 days and everything that was imported: a month has its own.

**What a closed month holds:** the month, its number of revision, the currency, who closed it and when, whether it is sample data, the leak totals by rule (so that they add up), the margin waterfall and the ten largest findings, whether open differences were acknowledged, and the code of that month's review pack. No invoice, no claim, no rebate agreement and no single price exception, as in 6.3.

**The check code** is the SHA-256 of that content in one fixed form. Every receiver works it out again and shows it; a copy whose code does not fit is refused.

**The list only grows.** Most of the review rounds of 6.3 came from lists that can shrink.
- A receiver never drops a closed month because a newer copy lacks it. A person who sends and holds one that is missing adds it again.
- A correction is a second revision that names the code of the first. Nothing is deleted, and both stay visible.
- The same month and revision with another code: **changed while building.** The plan was to keep the one held here and not to send it again. Two computers would then show different closings for ever, and a newcomer a third thing. Now both stand in every list, marked "Closed twice", until somebody closes the month again. All computers join lists the same way, so they end with the same one and sending stops.
- It has a table of its own (local vault v32), apart from the live results: "use mine", sales that were removed or an Owner who starts again must not take closed months along.

**Who and when:** a person who sends and whose results the team sees now, for a finished month with sales, after the monthly check on Review packs. Open differences need the acknowledgement that the review pack asks for already. The page says "closed" only when the server has it; if a colleague was first, the one that waited here is dropped and the page says who closed it.

**The review pack of the month is shared with it** (6.3), and a document that a closed month names cannot be taken back.

**The two date filters differ:** the leak window ends before its last date, while the waterfall takes whole calendar months, the last one included. November is therefore 1 November to 1 December for the leaks and `2026-11` to `2026-11` for the waterfall, never `2026-12`. A test has a sale on the last day and one on the 1st. `SHARED_FORMAT` is raised, because the format of the results is strict, and the new version still reads a copy of 6.1 that lies on the server.

**Tests that decide it:** close November, import another November sale: the live figures change, the closed ones and their code do not, on both computers. The closed leak total is the one of the review pack, to the cent. Closed months survive renewed access, another person's results, removed sales and a restarted Owner. Somebody who joins later sees the same code. Two people close the same month at once: one stands, and sending stops. A Sales Rep has no trace; a role that loses results loses them. The two-account test compares code and totals of the Owner and the Accountant.

## PR 6.4 notes (25 December 2026)

- **Close month** stands beside the finished monthly check on Review packs; the closed months stand below it, for everyone who receives the results. The code is worked out by each computer from the figures it shows.
- **A closed month is refused when one figure differs from its code or a sum does not add up.** Who closed it is the person whose signature was checked; when somebody passed it on, the page says so, as for the results (6.1).
- **Changed from the design:** two closings of one month that both reached the team stand side by side (above). The review pack of a month's newest closing (24 newest months) can be taken back only by an Owner, who is told what it is; the figures and the code stay. The design had said nobody can, but then a person who sends could make any document of the Owner's stay by naming it.
- **Three faults found while building, older than this change, all fixed with a test that fails without the fix** (`tests/sharing-results-restart.test.ts`):
  - An Owner on a new, empty computer could never send results again (live since 6.1): every try was refused as a conflict, and nobody was asked for the team's copy. Now a colleague who sends is asked first, as for documents; with nobody to ask, or without an answer for a day, the new computer begins again.
  - Only the computer that had sent the last copy answered such a request. When that was the lost one, nobody answered for a day although a colleague had the copy (documents as well, 6.3). Now a colleague who holds exactly that version answers after two minutes, or at once when the other computer has left the team.
  - An edit found after an unlock was left unsaved, and everything the team sent was refused until something else was saved.
- **An old tab is told to reload.** `SHARED_FORMAT` is 3. Until now a tab with an older number would have got an error it could not explain.
- **Second review and the automated security review** (five points, all fixed with tests): somebody who sends could close a month in the Owner's name, and the Owner's own computer would have made it genuine by sending the list on, so a month travels with the word of whom it came from unless its own person signed it; a month could name any document and keep it; a list of made-up months could have pushed real ones out; the review pack of a closing that was not used stayed with the team; and a window that was already open said that the pack was not there although it had just arrived.
- **Sharing run #104 failed on the new step of the two-account test.** It imported the sales and looked for Close a few seconds later, for 45 seconds. Results go to the team after a pause and the next one-minute round; until then the page says that they are not there yet. The test waits as a person would now, checks that the page says why, and records the time. Run #106 showed that the wait was the reason: the button came by itself after 62 seconds.
- **A fourth older fault, found with the test for this order:** the team's role list, when it was copied into a vault, counted as a change of the vault's own data. A finished monthly check was thrown away, and an import that had just been reviewed was refused (`tests/sharing-not-a-data-change.test.ts`).
- **Left:** somebody who sends and does not run the real app can add a month of their own making; it carries their name. A closed month that only people who do not send still hold (every sender started again on an empty computer) stays on their screens and does not reach newcomers. Imports and edits of a closed month are not blocked until PR 8.4: the closed figures stay, the live ones move.

## PR 6.3 notes (25 December 2026)

- **Built as designed above, with a wider second lock.** The automated security review of the first commit found that a review pack also shows supplier claims, which a Sales Manager does not receive by default. The shared pack leaves them out, and opening a report takes the keys for cost, results and contract prices together, so what an Owner does not tick does not arrive inside a report.
- **Two more findings of that review, fixed:** a person raised from Sales Rep to Pricing Owner held a list without the reports and could have sent it on (the test fails without the fix); and the maker a document names was shown as if it were checked. Now the page says who passed it on when the signature is another person’s.
- **Nobody’s documents are lost when a sender starts again** (found in a review before the pull request). An Owner on a new, empty computer who shared something while a colleague was away would have replaced the list, and the colleague’s documents would have gone at their return. Now the new computer asks and waits up to a day, a restarted list has another name, and the colleague adds theirs to it. Left: a document of their own that an Owner took back while they were away can return in that one case.
- **Shared reports have their own footer.** The usual one says that nothing was uploaded, which is not true of a shared copy.
- The closed field is padded to steps of 64 KB, so that its size does not tell one short report from none.
- **The page Reports › Shared documents is there for every role while sharing is on.** A role that receives none is told that an Owner can turn it on.
- **"Who sees what" has a row of its own** for shared documents, which says that those with cost go only to roles that see cost.
- **Tests:** `tests/sharing-documents.test.ts` (the second lock), `tests/sharing-documents-vaults.test.ts` and `tests/sharing-documents-senders.test.ts` (three real vaults: a role that loses cost, two people at once, taking back, the limit, a damaged copy, the quote and the Leak Report through the real builders; a new, a restarted and a former sender), the limit of sends, the relay gate and the two-account test.
- **Left:** the shared documents are sent whole at each change (at most 10 MB); a price list file is not among the kinds yet.

- **CI #710 and #711 failed in the authenticated gate for two reasons.** #710 was cut off by the step's 30 minutes with every check passed; `main` already needed 29. The step has 40 now. #711: Approve did not activate the computer within a minute, and the gate kept nothing of what the page said. Not explained; the gate records the page now.
- **A fault found while looking for it, older than this change:** on a deliberately overloaded computer the join flow failed twice. The person was approved and their access was not sent, because one failed try made the Owner's computer wait five minutes, while the page said that it goes out at once. It tries again after ten seconds now, then 30, 90 and so on (`tests/device-approve-renewal.test.ts`, which fails with the old wait).

## PR 6.2 notes (25 December 2026)

- **Built as designed below.** The code of 6.1 knows a data set by its name now.
- **Seen on the screenshots, and changed:** the window of a claim cut off the rate and the payment amounts, which are what one quotes to a supplier; and under the team's list stood an empty card inviting a reader to keep claims nobody else would see. Someone who only reads sees the team's list alone.
- **When a computer locks,** a payment that has not gone out yet is sent first, as a price is.
- **Found by the team simulation (run #92), and older than this change:** whatever sharing saved for itself in the background counted as a change of the vault. A person who had just reviewed an import was told to review it again, and finished leak results were thrown away. Such saves are marked now (`write(…, false)`), and only data that really changes counts (`tests/sharing-not-a-data-change.test.ts`, which failed before). The run kept no picture, so that this was its cause is the likely reading and not proven; the simulation prints what the page says from now on.
- **The two-account test stopped once on its own new check** (run #92): it looked for a typed name where the app shows the one from the team list.
- **Measured** (run #94, real sign-in and Storage): a payment the Owner recorded was on the Accountant's open screen after 7.3 s; the limit in the test is 15 s. A send of the claims stands under the 120 a minute of a computer (`tests/relay-quota.test.ts`).
- **Left:** "Export for finance" further down the page still works on the reader's own data, so for someone without imports it is an empty file. That was so before; a finance file of the shared claims was not asked for.
- **Not verified:** claims in another currency than the reader's vault, a list of thousands of claims, and the Spanish and French texts.

## Design of PR 6.2: supplier terms and claims (25 December 2026, before any code)

**Goal** (handoff): the Accountant can chase a supplier claim without importing a file.

**It is a copy to read, not a list that everybody edits.** Decision D5 (SHARING_DESIGN.md) gives the Accountant supplier terms to read, and the handoff's table 5.4 says the same. Two reasons besides:
- Only a role that sends can sign a version of a data set, and the Accountant's does not.
- The rules that stop a remittance from being recorded twice, or a claim from being overpaid, look into one vault. Two vaults could each allow a payment, and joined they would hold a claim that is overpaid.

An Accountant who hears of a payment tells the person who keeps the claims; the page names them. Letting the Accountant record it for the team is a decision for the owner, listed under "Waiting on the owner". It does not hold up 6.2.

**Checked first, read-only:** the server's tables, Storage rule and live signal already accept `supplier`, and every team's keys cover it. No Supabase migration.

**What travels** (one whole copy, like the results):
- Claims: reference, supplier, programme, kind, period, due date, status, terms and tiers, items in and out, authorization reference, amount claimed.
- Payments, write-offs and voids: date, amount, reference, method, reason code, who.
- For a draft, and for progress toward a tier: the amounts as the sender's vault worked them out, because the reader has no purchases.
- Customer rebate agreements with their tiers: the design lists them beside the supplier terms.

**What never travels:** purchase lines, receipt numbers, file names, the frozen evidence of a claim, and the free-text notes on payments and voids.

**Rules:**
1. The copy must add up: for each claim, claimed = received + written off + open, worked out again from the payment rows by the one balance formula. A copy that does not is refused whole.
2. Days past due are worked out on the reader's day. A number that was sent would be wrong the next morning.
3. A recorded payment goes out like a price does, within seconds, and not with the results after a pause. Otherwise the Accountant chases a claim that is paid.
4. The author is the person who signed the copy, and names come from the team list.
5. The same rule as for the results decides whose copy the team has: a second person with claims of their own does not replace the first one's without choosing to.
6. The copy stands apart from the reader's own claims and never enters their exceptions, finance exports or review packs.
7. A claim of the Playground is marked as sample data wherever it is shown.
8. Whoever loses this data set, or cost, loses the copy on their computer. The Owner can take away this data set alone.
9. Receiving a copy is not the reader's own change.

**The code of 6.1 is made general first:** sealing, sending, receiving, asking again and the rule on whose copy goes out know a data set by its name and its own check.

**Done when:** in the two-account test the Owner records a part payment, and the Accountant, who has imported nothing, sees the new open amount without loading the page again. A Sales Rep and Admin / IT hold no key to it, and neither does a Sales Manager until the Owner ticks it.

## PR 6.1 notes (25 December 2026)

- **Built as designed below,** with one addition: someone who removes all their sales sends an empty copy over their own, or the team would go on reading results of data that is gone.
- **When it is sent:** the worker compares a short fingerprint of everything the results rest on, once a minute and only after a change in the vault. A scan starts only when nobody has used the app for 20 seconds, or not at all when the pages have just worked the figures out.
- **The automated security review found three faults, all fixed with a test:** the name shown came from inside the copy, so a sender could put a colleague's name on their own figures; a false copy would have become genuine when that colleague renewed access; a day that does not exist would have stopped the page of everyone who received it.
- **Left:** whoever may send can share false figures under their own name, and a copy that is passed on carries the signature of the one who passed it on, not of the author. The page then says so.
- **Found on the way:** three browser checks that a Sales Rep's computer holds no key to cost knew two of the six data sets with cost. They read the app's own list now (`scripts/cost-packs.mjs`).
- **The unit suite found** that the pages would have loaded the validation library through a one-line list. The list is in `catalog.ts` now, which imports nothing.
- **Local gates, all passed:** relay (27 checks), join flow in Chrome and Firefox, Playground in Chrome and Firefox, vault gate in Chrome. The two-account test passed on the branch before its pull request (run #89): the Sales Manager had the importer's totals 57 s after their role was changed, the Accountant at once.
- **Limits and privacy, as the handoff asks for each data set:** a send of the results is one version and stands under the 120 a minute of a computer; one over it leaves the team's copy as it was (`tests/relay-quota.test.ts`). The two-account test looks in all traffic and in the server's tables for a customer that is inside the results, and for an invoice number that must not be.
- **Not verified:** a workspace whose results are in another currency than the reader's vault, results of 2 million lines (the size of the copy and the pause of the scan), and the Spanish and French texts.

## Design of PR 6.1: shared results (25 December 2026, before any code)

**Goal** (handoff): the Accountant and the Sales Manager see the same leak total as the person who imported the sales, to the cent. Decision D17 is option 2: results are shared, invoice lines never.

**Checked first, read-only:**
- The server already accepts the data set `results` in its tables, the Storage rule and the live signal, so there is no Supabase migration.
- The keys of existing teams already cover it (`packWraps` runs over `ALL_PACKS`). Nobody has to renew access.
- A tab from before this version goes over its own list of data sets and never asks for this one.
- A finding holds counts, amounts, customer IDs and categories. It has no invoice or line number, and its texts are message keys, so each reader gets their own language.

**It is a whole snapshot and not rows that are merged.** The way prices travel since PR 3.5 joins the rows of two senders. Joined findings would add up to a total that nobody calculated. So `results` uses the same keys, signed versions, pieces and checksum, and none of the edit times, history or merging. 6.3 and 6.4 need the same kind, so it is built once.

**Rules:**
1. The numbers are sent as the importer's screen shows them (`leakFor`) and are never worked out again on the other side.
2. Both totals travel: the 90 days of Home and the whole history, each with its dates. Uncosted lines, rejected rows and "sample data" travel too.
3. How long a scan took is left out, or every look would be a change.
4. Sending never starts a scan (10 s at 2 million lines). The last finished result goes; a new one is worked out when the app is idle after sales, prices or costs changed.
5. A sender without sales never sends an empty result. When access is renewed they pass the team's copy on unchanged, with the first person's name and time in it.
6. A second importer never replaces the first one's results without choosing to.
7. The received copy has a table of its own (vault v30) and never mixes with the person's own findings, recovery, checks or reports. Someone with sales of their own sees both, named.
8. What needs invoice lines (evidence, filters, going deeper) is not offered on a received result.
9. Working out or receiving a result is not the person's own change, or two computers with cloud copies would overtake each other.
10. "Share with a file" does not get it.

**Cost:** the data set is locked like cost. The tests that a Sales Rep's computer holds no key to cost name two data sets by hand (two-account test, team simulation, join flow) and would miss this one: they go over `COST_PACKS` instead. Losing cost deletes the received results.

**Done when:** the two-account test imports a sales file, and the total on the Owner's screen equals the one on the Accountant's and the Sales Manager's.

## PR 5.5 notes (24 and 25 December 2026)

- **The handoff asked in PR 5.1 that the encrypted file move under Safety** (section 6, R7). It was found missing when Phase 5 was closed. It is a closed part after Safety, not inside it, because a Pricing Manager and an Accountant have the page and no Safety card.
- **A slow disk makes an approval slow.** The local join test in Firefox failed once on its 10 s limit (17.5 s). It was repeated 18 times: 16 took 5 to 9 s, two took about 25 s. In a slow run the Owner's page sent nothing while the vault was being saved. The disk had a queue of 4 to 9 for 18 s, the processor was at 2 to 10% and memory was as free as in the fast runs. A save is waited for on purpose. Not proven: why it was seen in Firefox only.

## PR 5.4 notes (24 December 2026)

- **From the change history, not from the last copy.** The time a copy was sent would say "just now" after every renewal of access, when no price had changed. The test renews access and expects the label to stay.
- **Also for the person who changes prices** ("by you"), and with two people who send, each name on every computer.

## PR 5.3 notes (24 December 2026)

- **A false sentence found on the way.** The card "Turn on sharing for your team" still said "Prices, costs and invoices are never sent". It was true for quote approvals only, before prices could be shared. It now says what is sent and that invoice lines are not part of sharing (a test compares this with the data sets).
- **More promises that were too wide,** found by searching for them after a review: Canadian French had its own copy of the false sentence, and four texts said that files or notes are never uploaded or never leave the device. With sharing or a cloud copy that is not so. A test now refuses such promises in every language (owner's decision D11).
- **The test for French words did not work at first:** in JavaScript é does not count as a letter, so "clé" was never found. The words are now found by the letters around them, and the test proves that on an example.
- **A gate that would have gone blind:** the relay gate looks for the names of cost data sets on a Sales Rep's page. One name changed, and the gate with it.

## PR 5.2 notes (24 December 2026)

- **The table follows the workspace, not only the defaults.** The handoff's rehearsal compares it with what a colleague really sees, so it uses the ticks in force. A computer that holds no signed list shows the standard settings and says so; it does not say that nobody shares, because it cannot know that.
- **A fifth word, "Off".** The handoff names four (yes, read only, never, not shared yet). Customers for Admin / IT is none of them: it is not received, and an Owner can turn it on.
- **Differs from the matrix on purpose:** supplier terms for a Sales Manager is "off" in `packCell`, but this release cannot send it, so the table says "Not shared yet".
- **A Pricing Manager reads "Read only"** for shared data. The role may edit a vault of its own, but on a computer that receives the team's data the worker refuses it.
- **Reports** means the margin reports. A Sales Rep has the Reports section for the scorecard only, and Admin / IT for the audit only; a tick there would have said too much.

## PR 5.1b notes (24 December 2026)

- **Several parts now edit one signed list on one page.** Saving the table as it was shown would have taken back a role given above it a moment before. Each part saves only its own choice onto the newest list; the browser test ticks, changes a role, then saves, and both stand.
- **Found by the automated security review:** a draft that an earlier version left can hold role changes, and the first version of that rule dropped them without a word. A draft is saved whole, and the code check waits until it was looked at.
- **A check that would have become empty:** the vault gate looked for the old name of the page to prove that a Sales Rep does not have it.
- **A role can change while the page is open.** A manager who joined a team while on this page landed on General, because their new role has no team page. The address now leads such a person to their Sharing page (`withoutTeam`). Found by the relay gate.
- **Second review:** closing the table lost ticks that were not saved; the stale-data banner named a button that had moved; Admin / IT read "Sharing is off"; the buttons of the list could lie out of view; a draft was compared with the wrong list and could take back a role change on its way; names people gave themselves stood alone in a table that hands out access.
- **Differs from the handoff:** sending an invitation again is in the People list, not under Needs you.
- **CI #689 failed in the Playground gate (Firefox).** The page had imported two small functions from the relay's protocol file, and with them the validation library, which tries to compile code; the page's security policy blocks that. The functions have a file of their own now (`lib/relay/grid-fields.ts`), and `tests/page-imports.test.ts` follows the imports of every page. The local runs before the push had left out the Playground gate; it belongs in them whenever a page changes.
- **For 5.3 (plain words):** "Back to the signed grid", "What changes when this is signed", "This device holds keys for".

## PR 5.1 design (24 December 2026; built)

**Goal:** an Owner invites, approves a computer, changes a role and checks who receives what without leaving one page of the vault. No new server route, no migration, no new worker command unless noted.

**The page:** Settings › Team and sharing, address `#settings-team` (kept). From top to bottom:

1. **One line:** people, computers, and the state of sharing (`shareHealth`, `deviceList`, the members the page has). With sharing off: what it is and "Start sharing" (`relayRotate` as today, inside `RelayPanel`).
2. **Needs you:** the waiting computers (`NeedsYou`, also on Home) and open invitations with Send again and Cancel (`POST /api/invites`, `DELETE /api/invites/:id`, both exist).
3. **People:** `PeopleView` with Invite as a dialog in the page (email and one of the six roles; the access is set from the role, `accessFor`), Change role (exists), Remove from the workspace (`DELETE /api/users/:id`, after a confirm that says what happens), the number of computers and when they last synced where known, and what each person receives. "Workspace access" moves under Details: one vocabulary, the seven roles.
4. **Who receives what:** `ShareGrid`, closed at first.
5. **Safety:** device code check (now inside the grid screen), idle lock (`IdleLock`, also stays on Passphrase), sign out all devices (link to the workspace menu's action).
6. **Details for support**, closed: codes, technical details, the last update, the setting-up steps of this computer (`RelayPanel`'s lower half).

**Addresses:** `#settings-sharing` and `#settings-grid` open the same page at their part (`MOVED` and an anchor). People who do not manage the workspace keep Settings › Sharing as it is, because they have no team page. `#settings-handoff` stays a page of its own.

**Account pages:** Users and Licence stay for what the vault page cannot do (seats by hand, the audit, a locked vault), but nothing in the flow above needs them.

**The list after an invitation:** members and invitations come from the server page as props. `router.refresh()` asks for them again and leaves the vault and its worker as they are; the vault gate's list of allowed requests gets exactly this one.

**After the review (these replace what is said above):**

- **Two pull requests.** 5.1a: Invite, Send again, Cancel and Remove inside People, with a list that is asked for again; addresses stay. 5.1b: the one page, the redirects and the support fold.
- **No `router.refresh()`:** the vault's pages change through `location.hash`, which Next's router does not know, so it could put an old address back; and the lab has no server page to ask. One read-only GET with the fields of `teamDirectory` instead, the page's props are its first value, and the gates allow exactly that method and path. The list is kept in `VaultApp`, or a removed person comes back with the next visit of the page.
- **Someone who was just approved** is in the old list still an invitation, and in the vault a row without a membership. `setAccess` returns without a word then, so the signed list would change and the server's access would not. The list is asked for again after every Approve and whenever the waiting computers change, and a row without its membership offers no Change role.
- **One Remove.** Today's takes only the role away, which is the same as Sales Rep; it goes. The one that stays removes from the workspace: the server first (DELETE), then the worker renews the keys at once, `WaitingNotice` until that is done, no Undo.
- **Missing above:** `ChangeHistory` and `MissingRows` (on Sharing) and "Preview as" (on Team) need a place.
- **`MOVED` for `#settings-sharing` depends on the person:** whoever has no team page keeps the Sharing page.
- People and the grid stand on one page, so a change in one reloads the other. Sign out of all devices is the real button and says that it is about one's own. Each action follows its own right (`canInvite`, `approvesHere`, `canManage`, `canSign`); Starter, sharing off, Admin/IT and Pricing Owner are looked at one by one. Invite sends what the account page sends, with the role label. The blueprint notes that this replaces "one card per page" of 11 Dec for Team.
- **"Last synced":** only if the server has such a time already; otherwise left out and said so, because a new one needs a migration.
- **The test that decides:** signed in, in one go: invite, approve, change that person's role to one with another workspace access, look at what they receive, remove them. The path stays `/home`, no passphrase, one worker; the server's access and the newest signed list are checked after the change and after the removal. The same in the lab in both browsers.

## PR 4.8 notes (24 December 2026)

- **Nothing readable.** `scripts/marked-data.mjs` puts data into a vault that exists nowhere else (files, a file name, prices, a note); `planted` shows that it reached the second computer, so it was in the copy. `scripts/readable-scan.mjs` then searches for it as text, UTF-16, hex, percent-encoded and base64 at every offset.
- **Where:** the signed-in test (`scripts/test-cloud-copy-auth.mjs`, in CI) searches every object in Storage with the person's own token, every row of every table as the database's administrator, the logs of the app and of every Supabase service, and what the browsers sent, were answered and wrote to their console. It also looks for the server's half of the key in the logs. The local tests (`test-cloud-copy.mjs`, `test-cloud-turns.mjs`) do the same without Storage and logs.
- **A search must show that it looked:** the person's email has to be found in the database, a known event in the app's log, the workspace in a service's log, and an upload the browser does not hand over fails the test. What is stored also has to look encrypted, because a packed file hides its text.
- **Found by the first run on real Storage:** pieces of shared data that a fresh full copy replaced stay in Storage until the operator's clean-up runs, and no token reads them any more. That is as designed (they are encrypted, and `scripts/purge-compacted-pack-chunks.ts` deletes them), but a search with the person's token misses them. So the test also reads every file on Storage's disk.
- **Found by the second run:** without a route the browser reports an upload without its contents, so the earlier signed-in test looked at an empty text and passed. The signed-in relay gate and the two-account test had the same gap for shared data. In all three the uploads now go through the test, one that cannot be looked into fails, and in the cloud copy test each stored piece has to be an upload of the same size that was looked into.
- **Main CI #683 failed once in this test, not in the app:** the shared data is sent anew just after the second computer joins, and a piece that was listed a moment before was off the list when the test came to read it. Then the test begins again with a new list, until nothing is replaced while it reads. Only a piece whose version is really gone is let through, and the disk is searched in any case.
- **Main CI #683 also failed in the Firefox gate, and this was the app:** on the margin page the leaks come after the other figures. Their tile kept room for the sample data's long text, so with a company's own data the waterfall moved up by 19 pixels when they came, after its figures could already be pressed. The click of the gate got no answer, most likely because it landed beside the figure; that was not seen directly. The tile now keeps the room of the text it will really have (`leakHint` in `MarginView.tsx`). The reports part of the vault gate holds the leaks back for a second and measures, at 1280 and 375 pixels: it fails on the old page (647 and 628) and passes on the new one in both browsers.
- **Limit:** the browser does not report the live connection of a worker. What goes through it is written to `realtime.messages`, which is searched with the other tables.
- **Found by the automated security review:** the watcher was attached after the first page was opened and so never saw its live messages.
- **Found by CI #679 in Firefox, a fault of the app and not of this change:** a quote’s Submit button moved when the suggested price came, because its label wrapped to more lines than the row had kept free. It happened every time for a customer with earlier prices when the suggestion was slow (42 px, both browsers, three languages). The labels are short now, the row always keeps the place of the largest, and the gate slows the suggestion down, so this no longer depends on timing. The first version of that check measured the whole row and passed on the old page too, because another cell was as tall already; it measures the suggestion’s own cell now, fails on the old page in both browsers (91 to 132 px) and passes on the new one. `--reports-only` runs that part in half a minute.
- **Times:** `scripts/time-cloud-copy.mjs`, started by hand with the sharing workflow's option "sizes". All on one machine, so the line is not in the times and the bytes are recorded.

| Lines | Size | Upload | Download | Opening |
|---|---|---|---|---|
| 100,000 | 27 MB, 26 pieces | 3.1 s | 0.8 s | 3.3 s |
| 1,000,000 | 139 MB, 133 pieces | 5.1 s | 2.8 s | 9.9 s |
| 2,000,000 | 322 MB, 308 pieces | 15.6 s | 8.3 s | 23.5 s |

One run each, on GitHub's machines (the last one on another processor than the first two), with the same counts on the second computer: `cloud-copy-sizes-2026-12-24.json`. On a real line the size decides: at 20 Mbit/s, 139 MB take about 55 seconds and 322 MB about 130 (calculated, not measured). Three kept copies of these vaults fit the plan's room: 416 MB of 1 GiB on Professional, 967 MB of 2 GiB on Scale. No time target was given, so none is claimed.

## PR 4.7 notes (24 December 2026)

- **Built as designed below, with the review's corrections.** One of them was wrong in the design and is not built: "being behind with nothing unsent is no loss". A newer copy of the other computer need not hold what is here, because that computer may have gone on with its own vault over a damaged copy. Found by the automated security review; a newer copy elsewhere now keeps the vault, too.
- **Also found by that review:** the check for changes that wait for the team said "none" without looking when the licence was not active.
- **Found by a test:** after a successful send before a lock, the worker still thought that something was waiting.
- **Not behind the server's switch:** the dialog is there for everybody who has a vault on the computer, also with cloud copies off. Then it always asks for the workspace name.
- **Found by the review before the push, each fixed with a test:** a refused removal had already locked the vault, so "Try again" could send nothing; a role change was never signed, although the dialog said that it would be sent; a safe removal took the computer's approval along, which would have shut a rep out at every sign-out (the id stays now, its key is in the copy); and the removal without a cloud copy, the only one people have today, had no whole browser test.
- **Found by the full run in Firefox:** "Stop" pressed before the upload had begun was ignored, and the whole vault went up; the message afterwards blamed the connection. Chrome was slow enough to hide it. Three causes: the removal looked at Stop too late; a Stop in the short reads between that look and the start of the upload found nothing to end (`complete` in `lib/vault-sync/saver.ts` asks again right before it starts); and a Stop that arrived while the removal still waited behind a quick read was lost, because the removal was not on the list of jobs that can be stopped (`lib/vault/jobs.ts`).
- **`leaveRemove` runs without an active licence,** as "Start again" does: someone whose plan has ended must be able to take their vault from a computer. The guard in `tests/roles.test.ts` stopped the full run until that was decided; its list has two commands now. With a lapsed licence nothing is sent for it, and the vault goes only with the workspace name typed (`tests/leave.test.ts`).
- **Found by the automated security review of the second commit:** on a shared browser the clean-up also matched the workspace alone, and would have deleted a colleague's saved computer id.
- **The Spanish and French texts of PR 4.6** called the Settings section by another name than the menu; corrected here.
- **It is a dialog, not part of the menu:** removing the vault locks it, and the menu closes with the open screen.
- **Not verified:** the short dialog of an account page that was opened by itself (`LeaveElsewhere`) in a browser; that somebody in a sharing team is still in it after a safe removal and a return (the copy carries the key; the parts are tested, not the whole way); a borrowed computer in real life; the Spanish and French texts.

## PR 4.7 design (24 December 2026, reviewed; the corrections come first)

**Corrections from the review**

- **"It costs nothing" needs all of these, or the only good vault can be deleted:** the switch is on (with it off, changes are not noted as unsent); the server says `ready` (without a licence or the Owner's yes the copy is there but cannot be opened); the newest copy is the agreed one and nothing is unsent; and the saved vault on disk is the very one that was sent (`sent.snapshot` equals the pointer; a save goes on when its note fails). If only the last is missing, it is sent once more first.
- **Locking alone leaves a gap:** it gives up the lease, and another tab could unlock and save. So reading the pointer and the record again, asking the server, comparing and deleting happen inside one lease and `withoutUpload`.
- **If removing fails, nobody is signed out:** the panel stays with the reason, "Try again" and "Sign out and keep the vault". The same with another tab open, and as the way out of a long upload, which shows its progress.
- **The sharing key goes with the vault** (PR 4.7a), so this computer has to be approved again afterwards; the panel says so. That also suits a borrowed computer. The server keeps listing the old one until an Owner removes it.
- **What waits for the team** (confirmed role changes, shared edits) is lost too: an open vault sends it first; a locked one cannot say, so the person is asked to unlock.
- **Account pages cannot run the vault** when loaded directly: their Content-Security-Policy allows no worker and no WebAssembly, on purpose (`proxy.ts`). There the panel says that this computer has a vault and links to the vault page, where the question is asked. A page reached from inside the app still has its worker.
- **A new worker has no licence yet;** until it has, the answer is `unknown`.
- **The panel** opens at once with the box unticked; an answer that comes after the person touched it changes nothing. It asks for the workspace name, as "Start again" does, not for a word. Being behind with nothing unsent is no loss. It says that downloaded backups and exports stay on the computer. Only this person's folder handles go, and the older `margindesk-backup-handles` with them.
- **The lab shows no sign-out;** it has to, with the request answered by the test. `tests/sign-in-code.test.ts` pins that line and changes on purpose. Both commands join the Playground's block list and the tables; malformed input never removes anything.

**The design**


- **What:** Sign out asks "Also remove this vault from this computer". It is ticked by itself only when it costs nothing.
- **When it costs nothing:** the server has just confirmed that the newest cloud copy is the one this vault agrees with, and nothing is unsent. "The copy is on" is not enough: it may have stopped, be days old, or have been deleted elsewhere. In every other case it is not ticked.
- **When it would cost something** (no cloud copy, or changes that are in no copy), ticking it says what is lost, and needs the typed word of "Delete this device's vault". Unsent changes are offered to be sent first, or saved as a file.
- **Offline:** nothing can be confirmed, so it is not ticked.
- **Order:** lock (which saves and sends what is waiting for the team), send the copy if one is due, ask the server, remove, and only then end the session: without the session nothing can be sent or confirmed any more. If a step fails, the vault stays and the person hears it.
- **Removing** is `vaultReset`: snapshots, pointer, cloud record and a half-fetched download. It needs the vault locked and not open in another tab; with another tab open it says so and signs out without removing.
- **"Sign out of every device" never removes vaults** on the other computers, and does not claim to.
- **The approved computer stays approved.** Somebody who signs in there again downloads the vault again. Removing the computer itself is on the Licence page.
- **Where it is asked:** `components/SignOut.tsx`, used by the workspace menu and the account pages. A press on Sign out opens a small panel with the box if this computer has a vault of the person in this workspace; without one it signs out at once, as today. An account page that was loaded directly has no worker, so the panel starts one for the signed-in person and workspace (`acquireVaultClient`), which does not need the passphrase. If that fails, signing out still works, without the box.
- **Two worker commands,** both also with the vault locked, and with a read-only licence (like `vaultReset`): `leaveCheck` says whether a vault is here and whether removing it is free (`safe`, `unsent`, `noCopy`, `unknown`), from the record and a fresh answer of the server, at most ten seconds; `leaveRemove` saves, sends the copy if one is due and waits for it, sends the team's part, locks, asks the server once more and removes. Without a free removal it refuses unless the typed word came with it, and the vault stays.
- **What goes with the vault:** the vault's folder (snapshots, pointer, cloud record, half-fetched download), the saved licence, the remembered backup and import folders (their names are the person's), the list of seen changes and the recent searches. **What stays:** this computer's id and its proof cookie, so it is still the approved one; language, theme and layout. The offline copy already goes at every sign-out.
- **A change made while it waits:** the vault is locked before the last question to the server, so nothing can be added between the answer and the removal.
- **Where cloud copies are off** (everywhere now), the box is there too, never ticked: somebody at a borrowed computer needs it just as much.
- **Tests:** OPFS is empty afterwards (Chrome and Firefox); not ticked with an unsent change, offline, with a stopped or deleted copy; a second tab; the session ends in every case; the next sign-in on that computer is offered the cloud copy, with the same counts.

## PR 4.6 notes (24 December 2026)

- **Built as designed below**, with these differences: the Start sharing card does not ask about copies; the notice "Your cloud copy has stopped" appears after sharing starts and has a button for the Owner. "Opened on a new computer" and "replaced by a newer copy" have the audit lines a restore has, no names of their own.
- **Found by the automated security review, both fixed with a test:** a computer without a team list counted as allowed whoever used it; a second tab with a locked vault went on sending after the Owner took the yes back.
- **Found by the review before the push, each fixed:** the page called a copy "saved by this computer" when it was only opened here, and then advised to delete it: that would have been the other computer's live copy. After a delete on another computer the page said that everything is saved. A slow licence answer looked like a missing plan. After a new passphrase the message now says that a cloud copy still opens with the earlier one, and the new copy goes up at once.
- **Found while writing the records:** the privacy note said "The server never receives vault files", and two import texts "only in this browser". That would be untrue with a copy on. The note has a second text where the server keeps copies; the import texts are right either way.
- **The server's token rule changed** (no migration): an approved computer gets its Storage token also without a paid plan or the Owner's yes, or nobody could delete the pieces then. What the token may do is up to the Storage rule.
- **The browser tests use the real switches now;** nothing writes to the record or the signed list from outside any more.
- **Not verified:** two physical computers and hosted Storage; the texts in Spanish and French by a native speaker; how it feels with a very large vault (PR 4.8).

## PR 4.6 design (24 December 2026, reviewed and built)

- **Three switches:** `VAULT_SYNC_ENABLED` (off everywhere; only the owner of RebateHQ decides), the workspace Owner's yes, and the person's own switch. Each alone turns it off.
- **The Owner's yes** is `vaultCopies: true` in the signed team list, present only when on. **The worker checks it in its own verified list before it sends**, because `vault_sync_ready` reads the raw JSON on the server; the answer is remembered at unlock, since an upload can run while the vault is locked. Find out whether the server takes a list from a Pricing Owner with a changed field. **Carry the field through every place that makes a list** (`applyChanges`, `autoGridFor`, `rebaseDraft`, the first start; look for `idleField` and `codeCheckField`), or the next key renewal takes the yes back in silence. A workspace that shares nothing has no list; there only an Owner may keep a copy.
- **Tabs from before this version** refuse a list with the field until they are reloaded. So this version is live everywhere before the server's switch is turned on.
- **The person's switch belongs to a computer** (it is in this computer's record), and the page says "on this computer". If the person has a copy from another computer and this one is off, the page says so; otherwise two vaults drift apart unnoticed.
- **Turning on** sends at once. After a delete, `head.sequence` is above zero with no copy, and the uploader stops with `deleted`: turning on has to say "start again after this one" (kept in the record), or nobody could ever turn it on again. Only the person's click does that, never a computer by itself. If another computer has a copy, this one is behind (PR 4.5).
- **Off and Delete always work:** also with a read-only licence, while behind, on Starter, and after the Owner took the yes back. So they are not ordinary write commands; the audit line is written when the vault is writable. Delete turns the switch off and ends the uploads of all tabs first, then `drop` (the server forgets its half of the key), then the pieces and `tidy`; what a broken connection leaves is noted in the record and tried again, also with the switch off.
- **A new passphrase or recovery code** could be undone by the other computer: it has a newer copy under the old one, and taking that brings the old one back. So with copies on, `head` is asked first and the change refused while behind; offline the page says that it has not reached the cloud copy yet. `purge` is noted in the same update as `edit`, before the vault is saved. The older copies are dropped only when the newest is the one this computer just sent. The same after `cloudOpen` with a recovery code. The text `cloud.newPassphrase` must not say who changed it: the copy opens with a different passphrase.
- **A copy that has stopped says so,** not only in Settings: not allowed, sign in again, no room, deleted. An Owner who keeps a copy and then starts sharing loses the permission at that moment (CI #663 showed it): the Start sharing card asks, or a notice with one button allows it.
- **The page:** Settings, for every role, in `subtabs.ts` (so the test that opens every page covers it): on or off on this computer, when it was last saved and how large (from `head`), what is happening, "Save now" (its own method: `soon` does nothing when nothing is due; with nothing unsent it says that everything is saved, and team data alone is no reason to send), and "Delete my cloud copy" with a typed word.
- **Audit log:** turned on, turned off, opened on a new computer, replaced by a newer copy, deleted.
- **Known gap:** a member without a seat has no approved computer and cannot delete their copy themselves; it goes when they leave the workspace.
- **Order:** the signed yes and the worker's check; start again, off and delete; passphrase and purge; the page and the notices; then the real switches in place of the stand-ins in `scripts/test-cloud-copy-auth.mjs` and `scripts/cloud-copy-browser.mjs`.
- **Tests first:** each switch alone off; the yes is still there after a role change and after a new person came in; a raw `vaultCopies` that no Owner signed sends nothing; delete, turn on again, and the second computer is then behind; a connection that breaks after `drop`; the key half of a dropped copy is refused after a new passphrase; a passphrase change while the other computer is ahead; off and delete with a read-only licence; a Sales Rep finds the page. New vault-sync tests also run without `navigator.locks` before a push (Node 22).

## PR 4.5 design (24 December 2026, reviewed; built)

**Notes on what was built**

- **Found by the tests, each fixed:** (1) the record is read while the download writes it; that read can fail, and "knows nothing" would have let a computer that is behind take a change. It is read again under the lock. (2) "Go on" right after "Stop" met the file still in use; a download now waits for the one before. (3) The connection was prepared for people who keep no copy.
- **Found by the review before the push, each fixed with a test:** (1) with cloud copies switched off on the server, a computer that was behind would have stayed read-only with nothing on the screen; the check runs there too now, and the real 404 lets it go. (2) "Go on with this computer's vault" could have gone over a good copy that arrived after the damaged one; the damaged copy is named now. A fetched copy that is no longer the newest is not taken either. (3) The check held the worker's queue, so a slow line would have held up Unlock. (4) After a cold start the lock screen asked only five minutes later.
- **CI #668 (main, `8ed15e1`) failed in the sharing gate, with the code that had passed in CI #667.** The page a person signed in on asks once whether there is a cloud copy, and so does the page that makes the vault. The gate allows one question per person; this time the first page asked so late that both were counted. Reproduced locally by loading a page first. The gate now closes the sign-in page before it counts; its rule is as strict as before. No app code changed.
- **CI #666 failed on Node 22 only:** it has no `navigator.locks` (Node 24 and every supported browser do), and two test files reach the record's lock. They import a small stand-in now (`tests/helpers/locks.ts`). No app code changed.
- **Found by the automated security review:** `cloudFile` gave everyone a backup file; it works only while a newer copy would replace changes that are in no copy, and has its own audit line.
- **Found on the screenshots:** the message was at the bottom of Home; it is the first notice now.
- **No page changes the vault by opening it:** 52 pages, checked in the browser test (moved here from PR 4.6).
- **Not built:** the message does not name the computer (the server keeps no names). "Shared edits first go to the team" uses the send that a lock uses; what does not get through is in the file.

**The design**

**The rule:** one computer writes at a time. A computer whose agreed copy is not the newest one is behind: it opens, shows everything, and refuses the person's own changes until it has the newer copy. What the team sends may still arrive.

- **Finding out:** only where this person keeps a cloud copy (`record.on`). `head` is asked on the locked screen (it needs no key, and someone who types right after unlocking would otherwise make unsent changes at almost every switch), after an unlock, when the page is shown again, every five minutes while open, and when an upload answers `behind`.
- **The state is kept in the record.** Known to be behind, a computer stays read-only offline too, and says why. One that does not know works as before.
- **The way out is never missing.** "Behind" is lifted when the server answers off, no copy or deleted. When the newest copy is damaged and the other computer is gone, and only then: "Go on with this computer's vault", with a typed confirmation, which makes it the newest copy.
- **Refused in one place** (`dispatch`, for the commands `isOwnChange` names), and in the scheduled folder pickup, which calls `studioCommit` directly: its files wait for review.
- **No page may write when it opens** (moved here from PR 4.6): open every page and expect `record.edit` unchanged. Check `benchWithdrawn` and `reportCheck`.
- **The download while a vault is open** is not `cloudFetch` as it is: that one gives up the vault's lease at the end (another tab could then open the same vault) and holds the worker's queue. Release only a lease the call took itself, and run beside the queue like `CloudSaver`. `dropDownload` after an unlock only when this computer is not behind, or a half-fetched newer copy could never go on.
- **Replacing is a command of its own, in `NOT_OWN`** (`backupReplace` is an own change: every switch would send a copy and put the other computer behind). Afterwards `edit`, `pending` and `fetching` are cleared, `agreed` and `sent` set, `cloudOwed` cleared. It compares `record.edit`, not the generation, which the team's data keeps raising.
- **Only the sharing key is this computer's own.** The rest of `relay_state` (`packApplied`, `packHeads`, `epochs`, `head`, `entries`) describes the tables of the same vault. So: the downloaded state, cleaned by `movedRelay`, with this computer's `identity`, `gridChanges` and `confirmed` (read before the old engine is closed) and `retired` empty. Without a key of its own: the way of PR 4.4a. Done inside `backupReplaceNow`, so another computer's backup file is covered too. **The deciding test:** the team publishes while B is behind, B receives it, B then takes A's older copy: B shows the newest price and can still send.
- **Changes that were not sent** are never merged and never lost. Shared edits first go to the team, where they do merge. The rest is saved as an encrypted backup file, and the person confirms that it is saved before anything is replaced: `backupExport` hands out the snapshot on disk, which the replacement deletes, so the two are never chained. If the passphrase was changed on the other computer, say that this file opens with the old one.
- **Opening** with the key in memory when the file's salt and slots are the current ones, and keeping the slots from the file; otherwise the new passphrase is asked for.
- **Order:** the key swap and its tests; the record and the rules for "behind"; the download beside the queue; replacing; the banner last. The browser test gets its own CI step.
- **Tests:** two browsers, one person: an edit on the first, the second shows the banner, refuses an edit, downloads and has the same counts and the edit; the other way round; both changed (the file is saved, opens, holds the change); offline on both; a new passphrase on the other one; one team key per computer after several switches; a third computer; copies switched off while behind; the newest copy damaged.

## PR 4.4 notes (24 December 2026)

- **CI #662 failed in the sharing gate, rightly:** its server has cloud copies on, so each browser without a vault asked `GET /api/vault-sync/head`, which that gate did not allow (the vault gate did). No private content was in it. Reproduced locally by switching cloud copies on in the gate; it now allows exactly that request, once per person and only before the vault exists, names a refused request, and checks early. The signed-in second-computer test comes after that gate and did not run in CI #662.
- **CI #663:** that gate passed; the signed-in test ran for the first time and stopped at "no copy was saved". The server was right: once a team shares, copies need the Owner's yes in the signed team list, which the app can only give from PR 4.6 on. The test now shows that rule (allowed before sharing, refused after), sets the yes in its own local database and takes it back before the second computer reads the list. It also moved before the long gate, so that a failure shows early.

Built as designed below: `lib/vault-sync/download.ts` (the download), `part.ts` (the file on disk), the worker commands `cloudLook`, `cloudFetch` and `cloudOpen`, and `components/local/CloudCopy.tsx` on the locked screen.

- **Where it differs from the handoff:** the offer says "saved 14:02 on another computer", not "from Adi's laptop", because the server keeps no name for a computer. A name needs a column, and a person to type it.
- **The recovery code** needs a sign-in from the last minutes, as it does for a backup file.
- **An old approval:** a computer approved before cloud copies cannot prove which one it is (PR 4.2). The screen says to sign in again and, under a fresh sign-in, offers to ask for approval as a new computer.
- **With the code check on**, a colleague's other computer can be approved before it has a vault, also when their lost computer was removed first (the server knows that one of theirs held the team's keys). It gets no team keys by that: they wait for its code.
- **Tests:** `tests/vault-sync-download.test.ts`, two cases in `tests/device-approve-refusals.test.ts`, the `cloud` check of the vault gate, and `scripts/test-cloud-copy.mjs` (a second, a third and a fourth browser).

## PR 4.4 design (24 December 2026)

- **Only where the server has it on.** The home page passes `VAULT_SYNC_ENABLED` as it passes `relayEnabled`. Off: no request and no new words on the screen.
- **Three worker commands that run while the vault is locked.** `cloudLook` (is there a copy, how large, when saved, from which computer; or: sign in again, not reachable), `cloudFetch` (the download; it can be cancelled and takes no passphrase) and `cloudOpen` (a passphrase, or a recovery code with a new passphrase). None returns the server's half of the key. All only while no vault exists here. `cloudOpen` is not an own change (`NOT_OWN`); with a recovery code the vault is sent afterwards.
- **Download to disk, not to memory.** `lib/vault-sync/download.ts` fetches the pieces in order, opens the second layer and writes the slice into `cloud-download.part` beside the vault, with a sync access handle (written in place, flushed, then noted in the record; `createWritable` would lose everything at a reload). The vault lease is held for the whole download, and free space for about twice the copy is checked first. A broken connection resumes: what is on disk is hashed again, never trusted. The manifest hash has to match before anything is opened. If a newer copy appears meanwhile, start with that one.
- **Then the restore that exists** (`backupRestore`: scope, audit chain, migration, save), with passphrase or recovery code. A wrong passphrase keeps the download, so the next try does not fetch it again. The part file goes after success, on "start again", and when another copy is opened.
- **Afterwards this computer agrees with that copy** (`agreed`, `sent` = the snapshot just saved, `on`), written only after the save: earlier, a crash could let an empty vault made next replace the copy.
- **The other computer's sharing key** arrives inside the vault: PR 4.4a.
- **A computer that still waits for approval** cannot see a copy. The screen says: if you already use RebateHQ on another computer, wait for approval, your vault then opens here; making a new vault stays possible, one step away. When approval arrives it looks by itself.
- **`SIGNIN`:** first sign out and in again and look once more. Only when it still says so, a new computer id is made at once under that fresh sign-in, and the Owner approves it; under an old sign-in the new id could not be tied either.
- **Approval without a vault:** Approve works for a computer that has no vault yet (`next: setup`). With the code check on it is refused today, because there is no key to compare: for a person who is known, approve the computer and let its sharing key wait for its code. A sole Owner approves their own new computer in Account › Licence, and the screen has to point there.
- **Tests first:** a second browser profile opens the same counts, with the passphrase and with the code; a wrong passphrase; a connection lost at piece n and a reload; a changed piece; a missing piece; a newer copy during the download; no room on disk; a waiting and a removed computer; the setting off; the next edit goes up as the next copy and the first computer is then behind.

## PR 4.3 notes (23 December 2026)

Built as designed below. `lib/vault-sync/`: `pieces` (the second layer), `record` (what this computer knows, `cloud.json` beside the pointer), `upload` (one upload), `saver` (when), `http` (the routes and Storage), `own` (which commands count as the person's change).

- **No screen, no command and no request yet.** The person's switch lies in the record and is off; only a test can turn it on (`CloudSaver.turn`). PR 4.6 adds the control.
- **When:** two quiet minutes after the last change, ten minutes at most, at once on a lock or a hidden page. After an upload at least four times as long as it took passes before the next one starts by itself; a lock does not wait for that.
- **Two faults an automated check of the first version found, both shown in the browser test first:** a save without room deleted the snapshot that was being sent, which is often the only saved vault (now `VaultStorage.discard` refuses whatever a pointer names, and the save fails with its usual message); and a tab whose vault is locked could finish sending the vault under the old passphrase after another tab had changed it (now `CloudSaver.without` stops every tab and holds the upload lock until the change is done).
- **Found in review, each shown in a test first:** a vault that opened from its older save (the newest was damaged) would have sent the damaged file, and could have taken a later change for one already sent; a change saved with Retry Save, or by the lock, was never sent; a licence that arrived late lost the resume.
- **The last step of an upload is never cut off** when it is stopped, because whoever stops it has to know whether it became the newest copy.
- **For PR 4.4:** the pieces, the key and the manifest are in `pieces`; a downloaded vault carries the other computer's `relay_state`, which must be replaced before it syncs with the team.
- **For PR 4.5:** `saver.last` says `behind` and names the newer copy. A computer whose record is gone is behind too: it never sends over a copy it does not know. A backup restored over an unlocked vault is the person's own change (typed confirmation), so it becomes the newest copy; the two before it are kept.
- **Before PR 4.6:** no page may call a write command by itself when it opens, or two computers with RebateHQ just open would keep overtaking each other. Check `benchWithdrawn` and `reportCheck`; a good gate opens every page and expects `record.edit` unchanged.
- **For PR 4.6:** after a new passphrase the older copies still open with the old one; drop them once the new copy has arrived.

## PR 4.3 design (agreed 23 December 2026)

- **What is sent:** the encrypted snapshot file already on disk, read slice by slice, outside the worker's request queue (the queue only picks the snapshot), so work never waits and the upload can go on after a lock. It has a browser lock of its own, because locking the vault gives up the vault's.
- **The snapshot being sent is kept** (`publish` keeps its file). A save that runs out of room gives it up and tries again. A passphrase change, a recovery, "start again" or a restored backup ends the upload before it can become the newest copy.
- **The record is a file beside the vault's pointer**, not in the vault, where noting "sent" would itself be a change: the last agreed version and sequence, the unfinished upload with its confirmed pieces, and whether there are edits since. Never the key half. No record while a cloud copy exists means "behind".
- **Only the person's own writes and folder imports start the 2-minute wait.** Team data that arrives also saves the vault; if that counted, two idle computers would keep putting each other behind. The edit is noted before the snapshot is published.
- **`head` first, then decide.** The newest version is our own unfinished one: the answer to `advance` was lost, take it. Behind only when the server says `CONFLICT` and the newest version is someone else's. After a refused piece ask `head`; if `ready`, begin again, a limited number of times.
- **Pieces:** key from HKDF(share, version id and scope), a random nonce, bound to version, number and count. The manifest is a hash over the hashes of the slices of the encrypted snapshot, so it can be made again after a restart.
- **Resuming** uses the saved version id and skips only pieces whose upload was seen to succeed. A piece that is "already there" is fetched, opened and compared with the slice: the same means done, anything else means a new upload. Since PR 4.2 only the computer that opened an upload can add to it, so this is a second safeguard.
- **Clean-up is part of it:** after `advance`, delete the pieces of replaced copies and call `tidy`; when there is no room, do that once and try again. A minimum gap that grows with the time an upload took.
- **Off is silent:** with the setting off the worker makes no request. A personal switch, off, that only the lab can turn on until PR 4.6.
- **Tests first:** a stalled piece while a page command completes; several saves during one upload; a lost answer to a piece and to `advance`, each followed by a restart; a planted wrong piece; a passphrase change in the middle; a team update on two idle computers causes no upload; another computer saving first; a lock that returns promptly during a large upload.
- **For PR 4.6:** the signed team list is checked strictly, so tabs from before it will refuse a list with `vaultCopies`. Plan that step.
