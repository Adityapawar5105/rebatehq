# Inbox section and team conversation (verification)

8 December 2026. Built by Claude Code at the owner's request: the shared inbox looked cramped inside a dialog on Home. The owner wanted:
- a separate page;
- mentioning anyone with @;
- the person mentioned seeing it on their dashboard.

Blueprint section 22, item 43. No server change, migration or vault schema change.

## What changed

**Inbox** is a sidebar section, after Home and the role's main section. It is shown only where Discuss works: sharing on (or the lab), the `collaborate` capability, and Professional or Scale. Anywhere else `#inbox` falls back to Home, and with sharing off the section is absent.

| Page | What it holds |
|---|---|
| **For you** (`#inbox-for-you`) | Mentions, replies and tasks as a message feed, newest first. Unread items are marked "New". Each item has **Open** (the thread, inline) and **View the record**, which goes to the page where that kind of record lives. Open tasks and the activity feed follow. **Check for new messages** syncs at once. |
| **Team** (`#inbox-team`) | A conversation about no record. Typing `@` lists teammates (arrow keys, Enter or Tab, Escape). Picking one writes "@Name" and mentions them, if the name is still in the text when it is sent. Posts show newest activity first, each with its replies. |
| **Sharing** (`#inbox-sharing`) | The workspace sharing card (device keys, approvals, shared references), moved off Home. The Home set-up card's **Start** opens this page on the device-key step. |

**Notifications**
- The Inbox link in the sidebar shows the unread count (`nav-badge`, with a spoken label).
- Home shows a card with the newest unread items (`home-inbox`) until they are read.
- Both refresh when the worker reports a relay change: the doorbell, the minute poll or a send. That happens only while the app is open; email notices stay off.

**The team conversation's key**
- It is thread target `team`, with the pseudo-pack `team` (`TEAM_PACK` in `lib/sharing/threads.ts`).
- Its body is sealed under the epoch's workspace key, with its own HKDF info, because the sharing grid guarantees no pack to every member.
- Fold rule: the sender's device and everyone mentioned must be members of that epoch.
- Every member reads it, Sales Reps included. The page says not to post costs or margins there; cost stays in Discuss on records (SECURITY_REVIEW.md R28).
- The relay schema accepts `pack: "team"` in a thread event (`lib/relay/protocol.ts`).

## Limits

- **Late joiners:** someone who joins under a later epoch cannot open earlier team posts. The same holds for every thread.
- **Older open tabs:** a tab still running the earlier build quarantines a team event and counts it as rejected until it is reloaded. After a reload the entries are read again (`RelaySession.sync`).
- **The 200 newest:** `threadList` returns the 200 most recent threads. Each team post is one thread, so older posts drop off the page after 200.
- **Discuss dialogs:** they keep their tick-box mentions. Typing @ is in the team conversation only.
- **Not built:** "Last active", which the owner set aside.

## Checks

**Unit tests**
- `tests/relay-threads.test.ts`, "Inbox team conversation", through real relay sessions:
  - a rep's team post opens on the Owner's, manager's and rep's devices;
  - the mentioned manager has it under For you, and a rep can be mentioned in a reply;
  - mentioning someone outside the epoch is refused, and no team event is rejected;
  - the words never reach the server's `relay_event` rows.
- `tests/roles.test.ts` lists Inbox in a Sales Rep's sections, and not in Admin / IT's, which has no `collaborate` capability.
- **CI #362 on `main` (`0ac7561`) failed:** `tests/relay-privacy.test.js` still expected the relay gate's 18 checks, and the roles test expected Inbox for Admin / IT. Both expectations were corrected; the code was right.
- **CI #363 on PR #84 failed** at the dependency audit, before any test. A high advisory published on 8 Dec 2026, [GHSA-2756-j7rr-9464](https://github.com/advisories/GHSA-2756-j7rr-9464) (unzipper Zip Slip, versions up to 0.12.3), reached us through exceljs 4.4.0, the latest exceljs, which pins unzipper `^0.10.11`.
  - **Fix:** an override in `pnpm-workspace.yaml` moves unzipper to 0.12.5, and the lockfile was updated by hand with the registry's integrity hashes (there is no pnpm on the authoring machine; CI's `pnpm install --frozen-lockfile` checks it).
  - **What the lockfile lost:** unzipper 0.10's chain (`binary`, `chainsaw`, `traverse` 0.3.10 and the es-abstract family it pulled in, `fstream`, `rimraf` 2, `mkdirp` 0.5). Nothing else reached it. Every other lockfile entry is byte-identical.
  - **Exposure:** RebateHQ reads workbooks with `xlsx.load` (JSZip), not exceljs's streaming reader, the only user of unzipper.
  - **Advisories:** npm's bulk advisory endpoint now reports 1 low and 3 moderate advisories for the lockfile, and no high or critical one.
- **CI #365 on `main` (`bed9cbf`) failed** in the Firefox lab gate, while the same code had passed it in CI #364. The step that failed filters the customer grid by note (`pickOnly`).
  - **What the diagnostics showed:** the filter panel was still open, with the search typed, "1 matching value" and "Apply (1 match)". Apply had not run.
  - **Cause (inferred from the diagnostics, not reproduced locally):** the panel waits 200 ms after typing before it asks for the matching values. Until they arrive, it showed the previous list with Apply enabled. The test's wait passed on that old list. The new list was one row shorter, so Apply moved up while the click was landing, and the click hit the panel instead.
  - **The same flaw was a product bug:** Enter pressed within those 200 ms applied the old list's values, not the matches.
  - **Fix (`components/ui/DataGrid.tsx`, every grid):**
    - The panel records which search its list belongs to.
    - Apply stays off until this search's list arrives.
    - Enter pressed earlier applies as soon as it does.
    - The "N matching values" line appears only then.
    - The list is marked `aria-busy` while it is stale.
  - The gate's `pickOnly` now waits for that line before it ticks a value.
  - **Local runs (8 Dec 2026), against a lab production build with the fix:**
    - the vault gate passed in Firefox with 72 check groups and in Chrome with 73;
    - `tsc --noEmit` passed.
- `tests/subtabs.test.ts` checks the three Inbox pages.

**Relay gate (`scripts/test-relay-browser.mjs`, 19 checks)**
- `open()` goes to Inbox › Sharing first.
- New `inboxTeamUi`:
  - the Owner types `@` and the first letters of the rep, picks them from the list, and sends;
  - the rep checks for new messages and finds "Mentioned you" under For you, with the sidebar badge;
  - the Home card shows the post, and its **Open inbox** link opens For you;
  - the rep replies in Team, and **Mark all as read** removes the badge;
  - the Owner sees the reply.

**Vault gate:** the relay-off pass asserts there is no Inbox link.

**Local runs (8 Dec 2026)**
- All unit tests and `next build --webpack`.
- The relay gate in the lab (local PGlite transport) passed with 19 checks.
- The vault gate against a local production build with `VAULT_LAB_ENABLED`: Chrome passed with 73 check groups and Firefox with 72. The worker check `tests/browser/vault-worker.ts` now lists Inbox among a Sales Rep's sections.
- `RELAY_SCREENSHOTS=<folder>` makes the relay gate save the Team and For you pages (synthetic data), for review.
