# Simple sharing plan (15 Dec 2026)

The owner approved this on 15 Dec 2026, after team chat was retired (blueprint item 45). Sharing means one thing: the
Pricing Owner's price book reaches everyone else's vault, and below-floor quotes reach an approver on another device.
Everything else in the old shared inbox goes. Blueprint item 46 records it.

## What stays the same

- The encryption: per-device keys, the Owner-signed grid, one key per data pack, cost locked for roles without cost,
  encrypted chunks in the private `relay-packs` bucket, the Realtime doorbell and the one-minute safety poll.
- Read-only copies on receiving seats, data already shared, and the server. No migration and no vault schema change.
- The hand-off file stays as a backup tool at Settings › Team › Send a one-off copy (`#settings-handoff`), where it
  already is.

## PR 1: screens

1. **Approvals live in Quotes.**
   - The rep sends a submitted below-floor quote for approval from the quote itself. `quoteShare` now takes the
     approvers: one Pricing Owner, plus a second-level manager when the amount needs two levels. It shares the
     reference and requests the approval in one step.
   - The approver sees it in Quotes › Approval inbox under "Sent to you for approval", from the new read `quoteRelayInbox`,
     which lists shared quote references whose next approver is this person. They decide with the new `quoteRelayDecide`
     (approve or reject).
   - The rep's "Check decision" (`quoteRelaySync`) is unchanged and applies the decision to the local quote.
   - The shared subject is still the quote number and the price total, never cost. Both new commands are in the
     decision 16 lists.
2. **Settings › Team › Sharing** (`#settings-sharing`) replaces the shared inbox dialog. It is one card showing:
   - the status and last sync;
   - "Set up this device" and joining with the administrator's code;
   - the device codes and key renewal;
   - notices for a pending send, a conflict and the recovery kit;
   - the packs this device holds.

   Until PR 2 these are still the only way a device joins, so they move and are not removed. The Home set-up card
   opens this page.
3. **Removed:** the Inbox section, "Share a reference", and the comments and mentions on shared references.
   - The worker no longer offers `relayComment`.
   - `relayShare` stays inside the worker, because `quoteShare` uses it, but the screen no longer calls it directly.
   - Comment events and non-quote references (`price_change`, `rebate`) already in relay logs still parse and fold. They
     are never counted as rejected. Old non-quote references simply no longer show anywhere.
   - `#inbox`, `#inbox-sharing`, `#inbox-team` and `#inbox-for-you` all go straight to `#settings-sharing`.

## PR 2: automatic joining and publishing

Split in two (15 Dec 2026): **2a, automatic publishing** (item 3 below, blueprint item 47) goes first because it changes no
trust rule and no grid format; **2b** (items 1 and 2) follows.

1. **Joining:** the Owner's one Approve on a device in Account › Users is the only step. The next time an Owner or
   Pricing Owner device is open and unlocked, it renews the keys for the approved devices and publishes the packs, with
   no button.
2. **Optional code check:** "Require a device code check" is an Owner setting carried **inside the signed grid**, so the
   server cannot turn it off. It is off by default; when it is on, a new device gets keys only after its code is
   confirmed. Turning the default off reverses Review R2 flaw 3.2 (required own-code confirmation), so PR 2 adds a
   SECURITY_REVIEW.md register entry. Before adding the field, check how the grid verifiers treat an unknown field.
3. **Automatic publishing:** after an import or a change to shared data on a publisher's device, the packs are published
   about a minute later, with quick edits grouped. Publish now stays.
