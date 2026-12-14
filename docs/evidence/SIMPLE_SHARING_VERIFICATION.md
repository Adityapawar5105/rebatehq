# Simple sharing, part 1: verification (15 Dec 2026)

Blueprint section 22, item 46. Plan: `docs/SIMPLE_SHARING_PLAN.md`, approved by the owner on 15 Dec 2026. Part 2
(automatic joining, the optional device code check in the signed grid, automatic publishing) is not built yet.

## What changed

- **Approvals in Quotes.**
  - `quoteShare` now takes the approvers. It checks that their number fits the levels the total needs
    (`levelsFor`), that they are different people, and that the author is not one of them. It then shares the reference
    and requests the approval in the same step. If the reference went out but the request did not, sending again
    requests it on the same reference.
  - New `quoteRelayInbox` (capability `quote`, classified "relay state", in the decision 16 list) returns:
    - the people the rep can send to: Owners and managers in the sharing roster, each once, never the asker;
    - the shared quotes whose next approver is this person.

    A device with no sharing key gets an empty answer, without calling the server.
  - New `quoteRelayDecide` (capability `quoteApprove`) decides only a quote whose next approver is this person.
  - Quotes shows "Send for approval" on a pending quote, with one or two approver pickers. The Approval inbox gains
    "Sent to you from other devices", a grid to the grid standard with Approve and Reject on each row.
- **Settings › Sharing** (`#settings-sharing`) is the old shared inbox's set-up, keys and status, as a card on the page.
  - Settings opens for the `collaborate` capability while sharing is on (or in the lab).
  - People who do not manage the workspace (no `roles`, `backup` or `audit`) see only General and Sharing there.
  - A group label in the sidebar is kept only on the first shown page that carries it, so Sharing heads the Team group
    for a Sales Rep.
- **Removed.**
  - The Inbox section.
  - "Share a reference", and comments and mentions on shared references, including the worker command
    `relayComment` and 45 unused messages per language.
  - The relay protocol keeps comments, so older logs fold. The relay tests still use them as small signed events.
  - Old Inbox addresses (`#inbox`, `#inbox-sharing`, `#inbox-team`, `#inbox-for-you`) open Settings › Sharing.
  - Every message that named Inbox › Sharing or the shared inbox now names Settings › Sharing.
    `tests/nav-and-roles.test.ts` fails if one comes back.
- **Lab:** Quotes treats the lab as sharing-on, as Settings › Sharing already did.

## Local results (15 Dec 2026)

- `tsc --noEmit`: pass.
- JS tests: 83 pass, 0 fail.
- TypeScript tests: 544 pass, 0 fail. Two older tests were updated: the sharing panel no longer has tabs, and the
  missing-keys message names the single page Settings › Sharing.
- Vault browser gate, lab mode in Chrome: **passed, 78 check groups.** Three of its checks were updated:
  - the worker's Sales Rep section list now ends with Settings;
  - the Sales Rep preview may show Settings, but not Team and roles, backups or the workspace currency;
  - a Sales Rep's Settings links are only General and Sharing.
- Relay browser gate, lab mode in Chrome: **18 checks passed.**
  - Approvals now go through real quotes. The Owner loads the Playground, sets a T08/Valves floor of 80.00 and makes
    the manager a Sales Manager before sharing starts.
  - The rep's 10,123.61 exception (C-0001, P-00001, 203 at 49.87) is approved at level 1 by the Owner and at level 2 by
    the manager. The manager cannot decide before the Owner. The rep's "Check for a decision" marks the quote approved.
  - The manager's 5,000.00 exception needs one level.
  - The exception reason and the total are privacy markers: neither reached a request, the console or the relay tables in
    plain text.
- Not run locally:
  - the signed-in relay gate, where the manager's role is assigned through the People dialog;
  - the Firefox lab gate;
  - the Playground gate;
  - the relay-off pass.

  CI is the record for these.

## Notes

- The manager device is now a Sales Manager under the grid, so it receives cost. The gate's check that the second device
  fetches no cost chunk was removed; the rep device keeps the check, in the browser and in `relay_pack_wrap`.
- Building locally with webpack (a worktree's linked `node_modules` stops Turbopack) fails on the bare `:global(...)`
  selectors already on `main` in `vault.module.css`. The local build patched them for the build only. CI builds with
  Turbopack and is unaffected.
