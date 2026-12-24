# Pilot rehearsals (stress test plan F11)

15 Dec 2026, the fifth added on 24 Dec 2026. Five checks the stress test and fix plan puts before a pilot. Each needs something CI cannot provide: a real inbox, a second physical laptop, a 16 GB laptop, or a person with a screen reader. Run each once on production (app.rebatehq.app; the fifth on staging) with fictional data only, and record the result in the table at the end. Nothing here has been run yet. They are part of the list of tests to do after Phase 8 ([TESTS_AFTER_PHASE_8.md](TESTS_AFTER_PHASE_8.md)).

## 1. A real invitation email

Proves: the production Resend sender, the email template and link, and acceptance on another person's machine. CI proves the same flow against a local mail receiver (invitation gate, steps 1 to 8).

1. Sign in as the Owner of a test workspace with a Professional or Scale pilot licence.
2. Settings › Team and sharing › Invite person: invite a mailbox you control on a different provider from your own (for example a Gmail address if you use Outlook), as Sales Rep.
3. Record: the time sent, the time it arrived, whether it landed in the inbox or spam, the sender address shown, and that the link opens app.rebatehq.app.
4. On a different browser or machine, open the link, request the sign-in link, sign in. Record that the workspace opens as a Sales Rep with a seat.
5. As the Owner, open Home and choose Approve under Needs you. Record that the colleague's vault opens with an active licence.
6. Then remove the colleague (Settings › Team and sharing › Remove) and record that their next page load no longer opens the workspace. Cancel a second invitation and record that its link says the invitation is not valid.

## 2. Restore on a second laptop

Proves: an encrypted backup made on one device opens on another, with the same counts.

1. On laptop A, load the Playground (Data Hub › Import › Try the Playground) and note the line, product and customer counts from the top bar.
2. Settings › Encrypted backup and restore: download an encrypted backup. Note its file size.
3. Copy the file to laptop B (a different machine, not another browser profile). Sign in as the same person; approve laptop B as a device.
4. On laptop B, create a vault, then restore the backup with its passphrase (type REPLACE when asked).
5. Record: the counts before and after on laptop B, that they match laptop A, how long the restore took, and the browser and operating system of each laptop.

## 3. Two million lines on a 16 GB laptop

Scale permits up to 1,000,000 detail rows per batch and 2,000,000 stored lines. Dates selected inside the app do not reduce the input count. Split upstream by invoice date and keep each invoice together.

1. Record computer model, RAM, free storage and Chrome or Edge version. Use a disposable test workspace.
2. On the 16 GB test laptop run `node scripts/pilot-lab.mjs --scale` in the prepared developer environment. Keep both JSON reports. This uses two distinct million-line batches, refuses an additional stored row and restores a backup. One run includes 50,000 returns.
3. For buyer acceptance repeat with two approved non-overlapping exports in Data Hub. Measure review, save, reopen, memory peak, waterfall, drill-down and Leak Report after each batch. Check totals against source controls. Never truncate a file to pass the limit.
4. Time recovery from file selection through verification separately from engine restore. Record device, file size, totals and audit status. Keep a verified backup on a different device.
5. Run `node scripts/test-playground-browser.mjs --browser=chrome --import-boundary` after building the local playground with the documented test origin. Confirm the eligible replacement file can be selected after refusal.

## 4. A screen reader pass

Proves: the accessibility work in PR 117 (Margin controls and the tour) and the stress test plan's F5 focus change with a real screen reader. Automated checks cover labels and contrast, not the spoken experience.

1. Use NVDA with Chrome on Windows, or VoiceOver with Safari or Chrome on macOS. Record which.
2. Without a mouse, sign in, unlock the vault, load the Playground, and reach Margin. Record anything that is not announced, announced twice, or cannot be reached by keyboard.
3. In the open Playground (try.rebatehq.app), check a file with a bad row. Record that the refusal is read out when it appears beside the Check button.
4. Open the command palette (Ctrl+K) and run one command. Record whether results are announced.

## 5. New laptop via vault sync

Proves: a person's whole vault comes to a second physical laptop from their cloud copy, with the same counts, and nothing has to be carried over. CI proves it with two browsers on one machine (`scripts/test-cloud-copy-auth.mjs`), and the times below have no internet line in them.

Before: cloud copies are off everywhere. Switch them on for **staging only** (`VAULT_SYNC_ENABLED=true` on the staging project, then redeploy; the operator does this) and use a test workspace on Professional or Scale there. Switch them off again afterwards unless decided otherwise.

1. On laptop A, sign in at staging.rebatehq.app, create a vault, keep the recovery code, and load a synthetic file of 1,000,000 lines. Note the line, product and customer counts, and the upload speed of the connection.
2. If the workspace shares with a team, the Owner allows copies under Settings › Cloud copy. Then turn the copy on for this computer. Record the size shown and the time until it says that the vault is saved.
3. Change one thing (for example the idle lock), wait until it is saved again, and lock the vault.
4. On laptop B (another machine, not another browser profile), sign in as the same person. Record that it waits for approval and offers no empty vault as the first choice.
5. Approve laptop B as the Owner. On B choose Download your vault. Close the lid or switch the Wi-Fi off once during the download, and record that it goes on where it stopped.
6. Enter the passphrase. Record the time for the download and for the opening, that all counts match laptop A, and that the change of step 3 is there.
7. On B change something and wait until it is saved. On A, record that it says another computer has a newer copy, takes no changes, and has the change after the download.
8. On B sign out with "Also remove this vault from this computer". Record that the box was ticked by itself, that signing in again offers the download without a new approval, and that the counts match.
9. With a second test person, forget the passphrase on purpose and open the copy on B with the recovery code.

Measured without a line, on GitHub's machines ([evidence](evidence/cloud-copy-sizes-2026-12-24.json)): 1,000,000 lines are 139 MB, uploaded in 5 s, downloaded in 3 s and opened in 10 s; 2,000,000 lines are 322 MB, 16 s, 8 s and 23 s. At 20 Mbit/s, 139 MB alone take about 55 s.

## Results

| Rehearsal | Date | Who | Devices and browser | Result | Notes |
| --- | --- | --- | --- | --- | --- |
| 1. Real invitation email | | | | Not run | |
| 2. Restore on a second laptop | | | | Not run | |
| 3. Two million lines, 16 GB laptop | | | | Not run | |
| 4. Screen reader pass | | | | Not run | |
| 5. New laptop via vault sync | | | | Not run | |

## Automated supplemental checks

Run `node scripts/pilot-lab.mjs --erp-shapes` in the local test checkout. Three separate Scale vaults exercise one million input lines with 200,000 separate order headers, 100,000 invalid costs, or 24 additional columns. The tests reopen each vault and check totals and audit history. An invoice stays in a single freight allocation group. Highly concentrated inputs such as one invoice with hundreds of thousands of lines may need more memory.

For the two-person rehearsal, verify an approved device can receive a new update, remove the member and check the removed device cannot receive a subsequent update. Already downloaded copies remain with the recipient. Check whether the seat was released or retained due to a registered sharing key. Record the outcome without copying identifiers or access credentials into this document.

## Sharing baseline · 2026-12-21 UTC

[Raw evidence](evidence/sharing-baseline-2026-12-21.json) from [main 12dbf9b, run 50916017318](https://github.com/Adityapawar5105/rebatehq/actions/runs/50916017318). Chromium, isolated synthetic Owner and member, local Supabase, Redis and test mail. This is a measurement run. The customer journey still fails.

### First shared price

Invite response to first displayed price took 66.424 seconds (1.11 minutes), including 64.037 seconds after device approval. The local invitation was already in the receiver when checked. These numbers exclude real inbox delivery. The Owner had to unlock again and start sharing.

Of 249 logged operations across setup, join, trials and role checks, 55 occurred during invite and join. Excluding 26 automated Home/Sharing polling navigations leaves 29 operations including device switches, email opens, field selections and checking the first price. This is a script count, not a human usability estimate.

### Price changes

Five replacements of the same price book per mode. The harness sampled the relay version about once per second. After observing publication it waited up to 30 seconds for the open result to change, then ran Check price again. All ten needed that extra action. Screen times include the imposed wait and are upper bounds on when a fresh query could return the value.

| Mode | Median publication | Max publication | Median confirmed on screen | Max confirmed on screen |
| --- | ---: | ---: | ---: | ---: |
| Automatic | 328.753 s | 328.763 s | 358.809 s | 358.822 s |
| Publish now | 1.072 s | 1.087 s | 31.120 s | 31.136 s |

### Role changes before publishing new keys

The initial Sales Rep held the expected five packs. Ten seconds after each saved change, the receiving device still showed the original keys. Sales Manager and Pricing Manager lacked cost and cost floors. Accountant lacked cost and retained guardrails. Admin/IT retained customers, contracts and guardrails. Neither restricted role showed cost keys. Pricing Owner assignment was blocked because the invited workspace member needs manager access. Screen observations describe the unchanged receiving seat, so they cannot certify the intended roles. The privacy scan passed within its fixture coverage.

### Measurement history

| Revision | Evidence | Next acceptance check |
| --- | --- | --- |
| 12dbf9b | [Phase 0](evidence/sharing-baseline-2026-12-21.json) | Repeat after automatic joining, role propagation and live price refresh. Verify Pricing Owner with manager membership. |
