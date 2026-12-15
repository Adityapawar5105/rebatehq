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

## Part 1 in CI

PR #124 passed all five checks, including `verify`: unit tests, audit and build; database tests and the Chromium privacy
and relay gates; the Firefox lab gate; the Playground static build and `tryUi`. It merged on 14 Dec 2026 (UTC) as `7efcf01`.

# Part 2a: automatic publishing (15 Dec 2026)

Blueprint section 22, item 47.

## What changed

- `VaultService.sharedChanged()` runs after every governed write. Dispatch wraps every command; the folder pickup calls
  it after its own import. On a publisher's device under the signed grid, with sharing started, it schedules a publish
  for whichever is later: one minute after this change, or five minutes after the last automatic publish. On any other
  device it does nothing.
- `relayBackground` runs a due publish on the next 60-second tick, even when the doorbell is open and the safety poll
  would otherwise wait about ten minutes. It calls `publishAll(session, false, true)`, which sends nothing when nothing
  changed. Publish now keeps sending a fresh full copy in that case.
- A failed automatic publish falls back to the existing retry with back-off (review R2, R26).
- Settings › Team › Who receives what explains this beside Publish now (en, es, fr).

## Why five minutes

Each workspace may publish 256 MB of data over its whole life (`20261129120000_review_r2_relay_quotas.sql`), and old
versions are never compacted. Every 50 deltas, or a change to more than a quarter of a pack, sends a full snapshot. Five
minutes between automatic publishes keeps a busy day of edits to a few snapshots of the packs that changed. Compaction
would remove this limit; it is not built.

## Local results (15 Dec 2026)

- `tests/sharing-delta.test.ts`: 11 pass, including three new tests:
  - an automatic publish sends only the changed pack, and nothing when nothing changed;
  - only a publisher schedules, about a minute after the change and five minutes apart, and nothing before sharing
    starts;
  - dispatch and the folder pickup both call the hook.
- Relay browser gate, lab mode in Chrome: **18 checks passed.**
  - The live-update step saves one guardrail and presses nothing. The Owner's device uploaded the guards pack by itself,
    and the rep received it 9 s later (lab poll).
  - Only the guards pack was published or fetched.
  - Publish now is checked on its own: with nothing changed, it sent a fresh full copy.
- TypeScript tests: 547 pass, 0 fail. JS tests: 83 pass. `tsc --noEmit`: pass.
- Vault browser gate, lab mode in Chrome: passed, 78 check groups. Dispatch now wraps every command.
- Not run locally: the signed-in relay gate (Realtime doorbell), Firefox, the Playground gate. CI is the record.

## Part 2a in CI

PR #125 passed all five checks, including `verify`, and merged as `b179b72`.

# Part 2b: joining with one Approve (15 Dec 2026)

Blueprint section 22, item 48. SECURITY_REVIEW.md R29.

## What changed

- **Set-up and joining.**
  - The page calls the new worker command `relayAuto` when a vault unlocks with sharing on. In the lab it runs only
    with a flag the relay gate sets.
  - `relayAuto` registers this device's key if the server's directory does not list it. Then it joins with
    `RelaySession.autoJoin`, once the latest key publication carries this device and its grid does not require a code.
  - Joining trusts the key of an Owner the server lists, and walks the signed chain from that Owner's newest root.
  - While the device is not joined, the background tick repeats this: every minute, or every five minutes while
    registration is refused.
- **Key renewal.**
  - A grid Owner's device checks the roster every minute, even with the doorbell open. When the roster changed, it
    runs `RelaySession.autoRotate`.
  - It first drops any key publication of its own that never reached the server. It then refuses if the setting is on
    and a listed device has never held keys.
  - It signs `autoGridFor`: the last signed grid, with newcomers as Sales Reps. It then republishes every pack and moves
    the Owner's draft onto the new grid (`rebaseDraft`).
  - Renewals are at least five minutes apart, with back-off after a failure.
  - Only a grid Owner may add people to a grid, so a Pricing Owner's device never renews keys by itself.
- **The setting.**
  - `Grid.requireCode` is an optional field. `gridBody` includes it only when it is on, so every existing signature still
    verifies.
  - On the Start card, unticked (the default) means no codes are typed. In Who receives what, a change is saved as a draft
    and goes out with Publish new keys.
  - Settings › Sharing shows the device list instead of code fields when the setting is off. A joiner waiting for keys
    sees "joins by itself", with "Verify the Owner's device code instead" folded underneath.
- **Vault gate.** It allows exactly the registration requests: a POST whose action is `register`, and directory GETs.

## Local results (15 Dec 2026)

- `tests/relay-auto-join.test.ts`, 5 new tests:
  - joining with no code, then a second device of the rep keyed by the Owner's device on its own;
  - with the setting on, nothing joins or gets keys by itself, the setting survives rotations, and a removal still
    renews keys;
  - a Pricing Owner's attempt to drop the setting is refused, and a grid without it has the same signed body as before;
  - a stale pending publication is dropped;
  - the automatic grid keeps the signed grid, adds newcomers as Sales Reps, keeps the setting and is refused to a
    non-Owner.
- Relay, sharing and quote tests: 74 pass, 0 fail.
- Relay browser gate, lab mode in Chrome: **18 checks passed.**
  - Owner and manager vaults set up their keys by themselves. The Owner started sharing with no code field shown, and
    the manager joined by itself.
  - The rep's vault was created after sharing started. The Owner's device published new keys, and the rep joined, with
    nobody pressing anything.
  - Later, the Owner ticked the code check, saved the draft and published new keys. Every device already held keys, so
    no code was asked for, and the grid kept the setting.
- TypeScript tests: 552 pass, 0 fail. JS tests: 83 pass. `tsc --noEmit`: pass.
- Vault browser gate, lab mode in Chrome: passed, 78 check groups. The lab turns on no automatic set-up there.
- Not run locally:
  - the signed-in relay gate, where the manager's and rep's devices register against real Supabase;
  - the signed-in vault gate's new registration allowance;
  - Firefox and the Playground gate.

  CI is the record for these.

## Review fixes before the PR (15 Dec 2026)

- **Automation could switch off.** One failed `relayAuto` call (a network blip, a 429) left automation off until reload,
  because `relayOn` was set only after a successful call. It is now set before anything can fail. Test: a `relayAuto`
  whose session throws still leaves `relayOn` set.
- **A pending role edit could be lost.** After an automatic renewal, `mirrorGrid` ran while the Owner's draft still
  counted as stale, which would overwrite a pending role edit in Team and roles. `rebaseDraft` now runs first. Test: the
  edit survives in Team and roles and in the draft, the draft gains the newcomer, and its base is the new grid.
- **The removal test.** It now always asserts: the server stops listing a revoked device, the automatic renewal runs,
  and the new keys leave the revoked laptop out. `relay_directory` lists only devices whose approval is active, of
  active members with a seat.
- **Typed-code path in the browser.**
  - With the check ticked before Start, the manager's device needs its code, which the Owner does not see, and Start
    stays disabled until it is typed.
  - Unticked again, sharing starts with no code.
- **Wording.** The Home set-up card's steps now read "Your Owner approves this device · It joins by itself · Shared prices
  and approvals arrive".
- **Older tabs.** R29 notes that a tab or offline copy still on an older build refuses a grid carrying the setting, until
  it reloads.
- **No early requests.** A device with no packs makes no doorbell or token request, so the vault gate sees only
  registration.

After the fixes:
- TypeScript tests: 554 pass. JS tests: 83 pass (one run started while the local server was shutting down had 8
  failures; a clean rerun passed).
- Relay gate, lab mode in Chrome: 18 checks passed.
- The vault gate ran on the build before these fixes (78 groups). The fixes touch the relay path only, which the lab
  vault gate does not reach.

## CI #484 failure and fix (15 Dec 2026)

**What failed.** The signed-in vault gate (job "database tests and Chromium privacy and relay gates") failed in
`monitorUi`. Setting a new vault's currency to CAD was refused: "Currency cannot change after data exists."

**Why.** CI runs that gate with sharing on, so the vault now registers its sharing key the moment it unlocks
(`relayAuto`). That registration writes a `relay_state` row, and `currencyChangeSql` counted any `relay_state` row as
data. The lab gates never register, which is why the local runs passed.

**Fix.** `relay_state` blocks a currency change only once the device has joined: it holds an epoch or has a key
publication of its own waiting. State that can't be read still blocks.

**Tests.** A new test in `tests/currency.test.ts` covers four cases: registered only (CAD allowed), a pending key
publication (refused), joined (refused) and unreadable state (refused). TypeScript tests: 555 pass.

## CI #486 failure and fix (15 Dec 2026)

**What failed.** The PR's own run on `f3b6fd5` passed every check. After the merge, CI #486 on `main` (`ee8a806`) failed the
signed-in vault gate at its last check: "Vault flow made an unexpected external or API request", twice.

**Why.** The gate's offline check opens the vault through a TCP relay: the same app server on another port
(`relayOrigin`). With sharing on, the worker registers the device key and reads the sharing directory by itself. When
its background tick fires during that check, those two requests go to the relay address, and part 2b's allowance
accepted them only on the main address. Whether the tick fires during that check depends on timing, so the PR run
passed.

**Fix (gate only, no app change).** The same two set-up requests are allowed on either address. `relayOrigin` is now
declared at the top of the script, because the request handler reads it on every request. A flagged request now names
its method, which address it used and its path (withheld if it contains a fixture marker).

**Checks.** Syntax check, and the focused offline check (`--offline-ui-only`) passed in Chrome on a local lab build.
Automatic sharing is off in the lab, so only CI exercises the fix itself.
