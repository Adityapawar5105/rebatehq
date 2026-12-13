# RebateHQ hosted pilot rehearsal

Use this checklist for one approved workspace and two test seats. A passing [local stack](QA_LOCAL_STACK.md) run covers the product logic. It cannot establish mailbox delivery, customer ERP compatibility or successful recovery on the pilot devices.

## Before starting

Record the release commit from the app health page and confirm it matches the reviewed release. Record the workspace alias, plan, browser versions, test devices, time zone and participants’ roles. Agree on the test window and the scope of changes with the owner. Use a separate, empty restore profile and synthetic invoices. Keep signed links, email addresses, passphrases, customer rows and backup files out of Git and CI.

For an ERP rehearsal, use an approved sandbox and a single disposable pricing scope. Save the original price, currency, effective period and quantity break. Agree who will restore it. If only files are approved, the customer performs the sandbox import and supplies the next independent extract. Do not write to a live price book during this rehearsal.

## Record what actually happened

Mark each line **Pass**, **Fail** or **Pending**. Include a timestamp, environment, role and a redacted evidence reference. Keep local automation and hosted results separate.

| Check | Expected result | Hosted evidence |
|---|---|---|
| Identity and delivery | Sign in as Owner on device A. Invite the test rep. Verify delivery in the intended mailbox and open the link on device B. Confirm the correct workspace and role. | Pending |
| Second seat and approval | Check the seat count and pending device before approval. Approve only the test device. Confirm the rep can enter the assigned workspace. | Pending |
| Visibility | Publish an approved synthetic price pack. Rep can read the permitted price. Rep cannot view restricted cost data, edit the shared price or approve their own change. | Pending |
| Backup | Record row counts and totals by currency, including open supplier balances. Download an encrypted backup and confirm it only after the file exists. | Pending |
| Restore | Restore into an empty separate profile. Verify wrong-passphrase refusal, then unlock correctly. Compare counts, totals and open claims. Lock and reopen once more. | Pending |
| ERP return | Approve a scoped test change. Match the price file SHA-256, row count, owner and run against the log. Compare an independent returned extract using Price-change landed check. Verify the expected price, date, currency, customer, item, tier and quantity break. Reconcile discrepancies. | Pending |
| Revocation | Suspend the test rep or revoke the test device, then rotate sharing keys where required. Reconnect and check that new shared changes cannot be received or published. Record any read-only recovery access and offline grace period separately. Previously received data can remain on a device. | Pending |
| Cleanup and sign-off | Have the sandbox operator restore the initial price, verify the return extract and confirm the intended final seats and devices. Record unresolved differences and the pilot owner’s decision. | Pending |

## Automated evidence to compare

- The invitation test captures outbound mail locally, follows the invitation and verifies owner approval of the second device.
- The relay test exercises three device keys, role-specific access, sharing and approval order.
- The authenticated vault test compares encrypted backup totals after a fresh-profile restore and checks read-only recovery after device revocation.
- The price test parses the CSV and its companion log independently. It validates the file hash and run metadata, then compares reordered extracts with an extra column. A one-cent difference must produce zero matches. The corrected extract must produce one match.

Leave the hosted decision pending if any required check lacks evidence. Record blocker, responsible role and next check in the private pilot record.
