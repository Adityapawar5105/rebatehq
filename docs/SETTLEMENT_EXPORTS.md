# Supplier settlement export mapping

For each supplier claim, reconcile claimed = paid + written_off + outstanding. The controller workbook calls paid “received”. It includes credit memos and deductions. Never book cash from the claim status alone.

The original finance column positions remain unchanged. Five appended columns break down paid by method. Use received_transfer, received_cheque, received_credit_memo, received_deduction and received_other as a breakdown only. Adding those amounts to paid would count them twice. Reconcile transfers and cheques against bank evidence before posting. Review other receipts manually.

Both status columns distinguish settled_with_write_off, written_off and partial_write_off. A legacy paid claim with a balance is exported as balance_review_required. Extend any status allow-list and test the receiving system before posting.

The appended writeoff_reasons field lists distinct active codes separated by a vertical bar. The controller Differences sheet contains the individual dates, reasons, source references and void flags. Exclude voided rows from active totals. Historical downloads retain their original labels. Regenerate reports before use.
