"use client";
import { useState } from "react";
import { t, msg, useLocale, say, fmt } from "@/lib/i18n";
import type { MessageKey } from "@/lib/i18n";
type Invite = { id: string; email: string; role: string; expires_at: string; created_at: string };
const ROLE: Record<string, MessageKey> = { owner: "users.owner", manager: "users.manager", analyst: "users.analyst", rep: "users.rep" };
/** Account › Users and invitations › Pending invitations. Stress test plan F2 (15 Dec 2026): an Owner cancels one; its
 *  link stops working at once and it no longer holds a seat. */
export function InvitesPanel({ invites, canCancel }: { invites: Invite[]; canCancel: boolean }) {
  useLocale();
  const [rows, setRows] = useState(invites), [busy, setBusy] = useState(""), [message, setMessage] = useState("");
  async function cancel(invite: Invite) {
    setBusy(invite.id); setMessage("");
    try {
      const response = await fetch(`/api/invites/${invite.id}`, { method: "DELETE" }), result = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(result.error || msg("users.cancelInviteFailed"));
      setRows(current => current.filter(row => row.id !== invite.id));
      setMessage(msg("users.inviteCancelled", { email: invite.email }));
    } catch (error) { setMessage(error instanceof Error ? error.message : msg("users.cancelInviteFailed")); } finally { setBusy(""); }
  }
  return <>
    {message && <p role="status" className="form-message" data-testid="invites-message">{say(message)}</p>}
    {!rows.length ? <p className="muted">{t("page.users.noPendingInvitations")}</p> : <div className="data-table"><table>
      <thead><tr><th scope="col">{t("page.users.email")}</th><th scope="col">{t("page.users.role")}</th><th scope="col">{t("page.users.expires")}</th><th scope="col">{t("page.users.sent")}</th>{canCancel && <th scope="col">{t("users.access")}</th>}</tr></thead>
      <tbody>{rows.map(invite => <tr key={invite.id} data-testid="invite-row" data-email={invite.email}>
        <td>{invite.email}</td>
        <td>{t(ROLE[invite.role] ?? "users.rep")}</td>
        <td>{fmt.date(invite.expires_at)}{new Date(invite.expires_at).getTime() < Date.now() && <><br/><span className="muted" data-testid="invite-expired">{t("page.users.expired")}</span></>}</td>
        <td>{fmt.date(invite.created_at)}</td>
        {canCancel && <td><button type="button" data-testid="invite-cancel" aria-label={t("users.cancelInviteFor", { email: invite.email })} disabled={!!busy} onClick={() => void cancel(invite)}>{t("users.cancelInvite")}</button></td>}
      </tr>)}</tbody>
    </table></div>}
  </>;
}
