# Sharing and sync programme: progress ledger

The 21 December 2026 programme, Phases 1 to 8 (40 work items). Claude Code took over from Codex on 22 December 2026 at `e95489f`.
This file is the resume point: **start from the first row that is not Verified.** It holds no customer data, addresses or secrets.

"Verified" means: merged from the exact head whose checks passed, then `main` CI, the deployment smoke test and both Vercel statuses passed on the merged revision.

## Work items

| Item | Branch / PR | Head | PR checks | Merge | `main` CI and smoke | State |
|---|---|---|---|---|---|---|
| 1.1 Settings never ask for the passphrase; idle lock setting | [PR #183](https://github.com/Adityapawar5105/rebatehq/pull/183) | `f9b9b9d` | CI #609, Sharing baseline #8, both Vercel: passed | `22f4358` (a merge commit, not a squash; same content as the checked head) | CI #610, smoke #124, both Vercel: passed | Verified |
| 1.2 Invite carries the role; one confirm for role changes | [PR #184](https://github.com/Adityapawar5105/rebatehq/pull/184) | `d7e2b97` | CI, Sharing baseline, both Vercel: passed. Sharing baseline #9 on the first head failed: the test looked for a page Admin / IT may not open | `d595ebe` (squash) | CI #613, Sharing baseline #11, smoke #125, both Vercel: passed | Verified |
| 1.3 Preview every role; role matrix from code | `claude/1-3-role-matrix` | | | | | In progress |
| 1.4 Edits send on their own; no Publish buttons | | | | | | |
| 1.5 Invite, vault, Approve, data, end to end | | | | | | |
| 2.1 One account per email, one workspace per account | | | | | | |
| 2.2 Sign-in code; sign out of all devices | | | | | | |
| 2.3 Recovery code at vault set-up | | | | | | |
| 2.4 Workspace recovery and passkey unlock (optional) | | | | | | Deferred: needs owner decisions D1 and D4 (defaults: off) |
| 3.1 to 3.4 Live screens | | | | | | |
| 4.1 to 4.9 Whole-vault sync to a person's own devices | | | | | | |
| 5.1 to 5.4 Team and sharing page; who sees what | | | | | | |
| 6.1 to 6.4 Results, supplier terms, documents, Close month | | | | | | |
| 7.1 to 7.4 Professional reports and exports log | | | | | | |
| 8.1 to 8.6 Remaining items rated 7 or lower | | | | | | |

## Measured history

| Date | Commit | Steps (Owner / member / key and Publish) | Approve → member sees data | Save → member sees, median | Publish buttons found | Roles correct (of 6) | Prompts |
|---|---|---|---|---|---|---|---|
| 2026-12-21 UTC | 12dbf9b | 55 logged join operations including 26 polling navigations; human counts pending | 64.037 s | 358.809 s automatic, with recheck | Yes | Rep matched, four stale, one blocked | Owner unlocked again |
| 2026-12-22 | d7e2b97 | Not counted | 61 s after the vault was ready | 358.808 s automatic; 31.108 s with Publish now, with recheck | Yes (removed in 1.4) | 6 of 6, each in 1.7 to 9.4 s after one confirm | None in Settings (PR 1.1) |

## Defaults in use until the owner decides

D1 workspace recovery off. D2 code check off, a second device still needs one Approve. D3 plus and dot addresses are separate accounts. D4 passkey unlock off. D5 idle lock 30 minutes. D6 Spanish and French hidden until reviewed. D7 vault sync off until rehearsed, three versions, Professional and Scale. D8 error tracking waits for the owner.

## Waiting on the owner

| What | Blocks |
|---|---|
| A Restore Drill run, then approval to apply it to staging and production, for each new Supabase migration (now: `20261222120000_member_labels.sql`) | Work that reads the new columns |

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
