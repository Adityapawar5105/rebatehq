import type { MessageKey } from "@/lib/i18n";
import type { ClaimStatus } from "@/lib/rebate/supplier";
/** How the status of a supplier claim is written, on this person's own list and on the one a colleague shares. */
export const CLAIM_STATUS: Record<ClaimStatus, MessageKey> = { draft: "supplier.draft", prepared: "supplier.prepared", submitted: "supplier.submitted", approved: "supplier.approved", rejected: "supplier.rejected", paid: "supplier.paid", cancelled: "supplier.cancelled" };
