"use client";
// PR 1.1 (22 Dec 2026): how long the vault may sit unused before it locks itself. The workspace Owner chooses; everyone else
// sees the time in use. The worker checks both the role and the value (lib/vault/idle.ts).
import { useEffect, useState } from "react";
import { t, msg, useLocale } from "@/lib/i18n";
import { DEFAULT_IDLE_MINUTES, IDLE_CHOICES } from "@/lib/vault/idle";
import type { VaultClient } from "@/lib/vault/client";
import type { VaultStatus } from "@/lib/vault/protocol";
import { Button, Card, Field } from "@/components/ui/ui";

/** `bare`: a part of the team page's Safety card instead of a card of its own (PR 5.1b). */
export function IdleLock({ bare = false, client, status, busy, operation, onStatus, setMessage }: { bare?: boolean; client: VaultClient; status: VaultStatus; busy: boolean; operation: (work: () => Promise<void>) => Promise<void>; onStatus: (status: VaultStatus) => void; setMessage: (message: string) => void }) {
  useLocale();
  const [minutes, setMinutes] = useState(status.idleMinutes);
  useEffect(() => setMinutes(status.idleMinutes), [status.idleMinutes]);
  const owner = status.access?.role === "owner" && !status.access.viewAs;
  const body = <>
    <p data-testid="idle-current" data-minutes={status.idleMinutes}>{t("idle.current", { minutes: status.idleMinutes })}{!owner && <> {t("idle.ownerChooses")}</>}</p>
    {owner && <form onSubmit={e => { e.preventDefault(); void operation(async () => { onStatus(await client.call("idleSet", { minutes })); setMessage(msg("idle.saved", { minutes })); }); }}>
      <Field label={t("idle.label")} hint={t("idle.hint")}><select data-testid="idle-minutes" value={minutes} disabled={busy} onChange={e => setMinutes(Number(e.target.value))}>
        {IDLE_CHOICES.map(n => <option key={n} value={n}>{t(n === DEFAULT_IDLE_MINUTES ? "idle.choiceDefault" : "idle.choice", { minutes: n })}</option>)}
      </select></Field>
      <Button type="submit" data-testid="idle-save" disabled={busy || minutes === status.idleMinutes}>{t("idle.save")}</Button>
    </form>}
  </>;
  return bare ? <section aria-labelledby="idle-heading" data-testid="idle-card"><h3 id="idle-heading">{t("idle.heading")}</h3><p>{t("idle.body")}</p>{body}</section>
    : <Card headingId="idle-heading" title={t("idle.heading")} description={t("idle.body")} data-testid="idle-card">{body}</Card>;
}
