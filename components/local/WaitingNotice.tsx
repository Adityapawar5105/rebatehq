"use client";
// PR 1.2: an Owner's confirmed role change or sharing choice is in force only once it has gone out. Team and roles and Who
// receives what show this until then, with the reason, so nobody believes access was removed when it was not yet.
import type { SharingWait } from "@/lib/vault/protocol";
import { Notice } from "@/components/ui/ui";
import { t, type MessageKey } from "@/lib/i18n";

const REASON: Record<SharingWait["reason"], MessageKey> = { sending: "people.waiting.sending", device: "people.waiting.device", lost: "people.waiting.lost", access: "people.waiting.access", offline: "people.waiting.offline" };
export function WaitingNotice({ waiting }: { waiting: SharingWait | null }) {
  return waiting && <Notice tone={waiting.reason === "sending" ? "info" : "warn"} role="status" data-testid="sharing-waiting" data-reason={waiting.reason}>{t(REASON[waiting.reason], { count: waiting.count })}</Notice>;
}
