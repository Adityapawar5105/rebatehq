"use client";
import { useState } from "react";
import { t, msg, useLocale, say } from "@/lib/i18n";
import type { MessageKey } from "@/lib/i18n";
import { ROLE_LABEL } from "@/lib/roles/access";
import { ACCESS_FOR, INVITE_ROLES, isInviteRole, rememberInviteRole, type InviteRole } from "@/lib/invite-roles";

const ACCESS_LABEL: Record<string, MessageKey> = { manager: "users.manager", analyst: "users.analyst", rep: "users.rep" };

/** Invite a person with a RebateHQ role (10 Dec 2026). The server stores the workspace access that role needs and the role
 *  as a label (PR 1.2), which the Owner's device gives the person when their computer joins (lib/invite-roles.ts). */
export function InviteForm({ tenantId }: { tenantId: string }) {
  useLocale();
  const [email, setEmail] = useState(""), [role, setRole] = useState<InviteRole>("sales_rep"), [message, setMessage] = useState("");
  const [inviteUrl, setInviteUrl] = useState(""), [error, setError] = useState(false), [busy, setBusy] = useState(false);
  async function submit(e: React.FormEvent) {
    e.preventDefault(); setBusy(true); setMessage(""); setInviteUrl(""); setError(false);
    try {
      const r = await fetch("/api/invites", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email, role: ACCESS_FOR[role], rebatehqRole: role }) });
      const x = await r.json();
      if (!r.ok) throw new Error(x.error || msg("invite.invitationCouldNotBe2"));
      if (!x.roleStored) rememberInviteRole(window.localStorage, tenantId, email, role);
      setInviteUrl(x.inviteUrl || ""); setMessage(x.developmentOnly ? t("invite.invitationCreatedCopyThis") : t("invite.invitationSentToIt", { email })); setEmail("");
    } catch (e) { setError(true); setMessage(e instanceof Error ? e.message : t("invite.invitationCouldNotBe")); }
    finally { setBusy(false); }
  }
  return <form className="app-form" onSubmit={submit}>
    <div className="field"><label htmlFor="invite-email">{t("invite.emailAddress")}</label><input className="input" id="invite-email" required type="email" value={email} onChange={e => setEmail(e.target.value)} /></div>
    <div className="field"><label htmlFor="invite-role">{t("invite.role")}</label>
      <select className="input" id="invite-role" value={role} aria-describedby="invite-role-help" onChange={e => { if (isInviteRole(e.target.value)) setRole(e.target.value); }}>
        {INVITE_ROLES.map(r => <option key={r} value={r}>{say(ROLE_LABEL[r])}</option>)}
      </select>
      <p id="invite-role-help" className="muted" data-testid="invite-role-help">{t("invite.roleHelp", { access: t(ACCESS_LABEL[ACCESS_FOR[role]]) })}</p></div>
    <button className="primary" disabled={busy}>{busy ? t("invite.sending") : t("invite.inviteUser")}</button>
    {message && <p role="status" className={`form-message ${error ? "error" : "success"}`}>{say(message)}</p>}
    {inviteUrl && <div className="field"><label htmlFor="dev-invite">{t("invite.developmentInviteLink")}</label><input className="input" id="dev-invite" readOnly value={inviteUrl} onFocus={e => e.target.select()} /></div>}
  </form>;
}
