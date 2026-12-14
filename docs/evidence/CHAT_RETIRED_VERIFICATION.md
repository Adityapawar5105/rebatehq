# Team chat retired: verification (14 Dec 2026)

Built by Claude Code at the owner's request: "complete remove the chat features ... quote approvals and approval inbox keep
them for now ... remove it properly so it doesnt causes any problems in other already exisisting features". Blueprint
section 22, item 45. No server change, migration or vault schema change.

## What was removed

| Area | Removed |
|---|---|
| Screens | Inbox › Team (team conversation, @mentions, tasks, profile photos), Inbox › For you, the Discuss buttons on Data Hub customers and items, quotes, leak findings and supplier claims, the Threads and tasks tab in the shared inbox, the unread badge on the Inbox link, the Home inbox card, the Playground's sample team |
| Worker commands | `threadList`, `inboxState`, `inboxSeen`, `activityFeed`, `relayThreadOpen`, `relayThreadReply`, `relayThreadStatus`, `relayThreadTask`, `relayProfile` (removed together from `Commands`, `Results`, `ACTIONS`, `governed.ts`, `dispatch.ts`, the Playground block list and the decision 16 list) |
| Code | `lib/sharing/threads.ts`, `components/local/Threads.tsx`, `components/local/InboxView.tsx`, `lib/ui/demo-team.ts`, the thread sealing in `lib/relay/crypto.ts`, the thread methods and thread checkpoint in `lib/relay/session.ts`, the chat CSS, 121 chat-only strings in each of en, es and fr (2 in fr-CA) |
| Tests | `tests/relay-threads.test.ts` |

## What was kept

- Quotes › Approval inbox (`quoteApprove`), unchanged.
- Inbox › Sharing: device keys, shared references, approval requests and decisions, and the comments on a shared reference
  (part of its approval, 7A, `relayComment`); data pack publishing and receiving; the hand-off file.
- Inbox now holds only Sharing. It shows where it did before (sharing on or the lab, `collaborate`, Professional or Scale)
  and is hidden in the open Playground. `#inbox-team` and `#inbox-for-you` redirect to `#inbox-sharing` (`MOVED`).

## Older relay logs

Production and staging logs may already hold thread events (content `{kind:'thread', ...}`). The content schema still
accepts that kind, the fold skips it, and it is never counted as rejected, so those workspaces sync with no conflict. A
vault saved by the older app (a thread checkpoint, opened thread bodies, an inbox position) still loads; the next
compaction writes a checkpoint without the thread fields.

`tests/relay-chat-retired.test.ts` (PGlite with the real server trigger, through the worker's session code):

1. Thread events written as the retired app wrote them, between a share, a request and a decision: every device syncs
   `synced`, nothing is rejected, the events stay as known content, and the approval folds as approved.
2. A saved vault with the retired fields loads, syncs `synced` and compacts to a checkpoint with only
   `hash`, `objects`, `rejected`, `sequence`.

`tests/relay-checkpoint.test.ts` and `tests/relay-quota.test.ts` now use approval comments where they used thread replies;
the compaction, budget and 20-a-minute quota checks are otherwise the same.

## Gates

- Relay gate: 18 checks. `chatRetiredUi` (the old Inbox hashes open Inbox › Sharing, no team chat, no unread badge, no
  Threads tab) replaces `threadsUi` and `inboxTeamUi`; `tests/relay-privacy.test.js` pins 18.
- Playground gate: the `teamChat` check becomes `settings` (`noTeamChat`, `accent`); `#inbox`, `#inbox-team` and
  `#inbox-for-you` must not be in the Playground sidebar.

## Local results (14 Dec 2026)

See the pull request for the commands and results. CI is the record.

## First CI run (RebateHQ CI #477, 14 Dec 2026)

The Chromium relay gate failed in `chatRetiredUi`: its alert check found one alert, "Inbox · RebateHQ". That alert was
Next.js's hidden route announcer, which reads the page title out to screen readers after the `#inbox-team` redirect's
`history.replaceState`. It was not an app error. The gate's `settled()` now leaves out `#__next-route-announcer__` and
still fails on any other non-empty alert, which was checked locally against a page with both. The unit tests, the Firefox
lab gate and the Playground gate passed in that run.
