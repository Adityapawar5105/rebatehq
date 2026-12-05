# Supplier claims settle by evidence: verification

5 December 2026. Built by Claude Code after the pre-pilot QA audit of release `1b6b5d9`. Blueprint section 22, item 42.

## What the audit found

| Audit item | Before | After |
|---|---|---|
| **B1** One remittance recorded twice | Two active rows; the claim showed $10.60 paid and $0.00 owed. | The same reference on the same claim is refused, and the message shows the earlier entry. The balance does not move. |
| **B2** Mark paid with no payment | The claim showed $0.00 owed, and the finance CSV said paid 0.00 and outstanding 0.00. | There is no Mark paid. A claim is paid only when payments, or payments plus a write-off with a reason, cover it. |
| Balances differ by view | Three separate formulas; a paid claim always showed 0 owed. | One formula in `lib/rebate/settlement.ts`: claimed = paid + written off + still owed, for every status with a frozen amount. |
| Retries | A retried request added a row. | The form sends one request id per payment; a repeat records nothing. |
| Void | Took effect at once, with no reason. | Shows the entry, the amount and the new open balance; needs a reason code. |
| Claims already closed | Not reviewable. | Listed under Settlement exceptions; an audited Reopen with a reason returns them to approved. Never rewritten automatically. |

## Rules chosen

- **Same claim, same reference** (ignoring case and surrounding spaces), active rows only: refused. Correct it by voiding the earlier entry with a reason, then record it again.
- **Another claim of the same supplier, same reference**: allowed as a split remittance after the person confirms it. Statement import keeps refusing a reference already recorded for that supplier.
- **Write-off reasons**: short payment accepted, supplier deduction, dispute written off, rounding difference, other (a note is required).
- **Void reasons**: recorded twice, wrong amount, wrong claim, payment returned, other (note required).
- **Reopen reasons**: no payment received, wrong amount, closed in error, other. Reopen is offered only for a paid claim that the evidence does not cover; a covered claim is reopened by voiding the payment that should not be there.
- Audit log entries carry IDs and reason codes. Notes stay in the payment row.

## Data

- Local vault **v26**: `claim_payments` gains `kind` (payment or adjustment), `reason`, `note`, `void_reason` and `void_note`. Existing rows become payments. The claim index is rebuilt under a new name, because DuckDB will not alter a table that has an index.
- No new table (69 tables), no Supabase migration, no Restore Drill needed.
- The finance export gains a `written_off` column after `paid`.

## Checks

**Unit tests** (`tests/rebate-finance.test.ts`):
- The audit's reconciliation. A $10.60 claim; $5.30 recorded leaves $5.30 owed. The same $5.30 again is refused and $5.30 stays owed. The same request retried records nothing. A distinct $5.30 closes the claim. The finance export agrees at each step.
- A split remittance across two claims of one supplier: refused until it is confirmed, then allowed.
- Mark paid is refused. A write-off needs a reason (and a note for "other") and cannot exceed the open balance. Paid, written off and owed add up in the export. Voiding the write-off reopens the claim.
- Claims from before v26:
  - A paid claim with nothing received is listed, still shows $10.60 owed, and can be reopened with a reason.
  - A remittance recorded twice is listed and corrected by a void.
  - CSV and Excel agree, and every row adds up.
- The v26 upgrade keeps v25 payments as payments.

**Browser worker** (`tests/browser/vault-worker.ts`): a repeated remittance is refused, a retried request records once, a void keeps its reason, and Mark paid is refused. A Sales Rep is refused all four new commands.

**Browser gate** (`scripts/test-vault-browser.mjs`, `suppliersUi`, check `settlementByEvidence`):
- No Mark paid button.
- The void dialog shows "The open balance becomes CA$390.00" and stays disabled until a reason is chosen.
- A manual REM-1048 entered again as "rem-1048 " is refused, and the balance does not move.
- Settle the rest starts at the open CA$290.00. After the write-off: paid 300.00, written off 290.00, owed 0, and the claim is Paid with no exception listed.

CI results are recorded in the pull request.
