"use client";
import { useState } from "react";
import { clearOfflineCopy } from "@/components/local/OfflineMode";
import sh from "@/components/local/shell.module.css";
import { Button } from "@/components/ui/ui";
import { t } from "@/lib/i18n";
import { forgetInviteRoles } from "@/lib/invite-roles";

/** Sign out of this browser; or, asked for on purpose and confirmed, of every device (PR 2.2). Either way this browser forgets its
 *  offline copy first. Vaults stay on their devices, encrypted. */
export function SignOut({ everywhere = false, only = false, ask }: { everywhere?: boolean; /** The team page (PR 5.1b): only the sign-out of every device. */ only?: boolean;
  /** PR 4.7: a vault is kept on this computer, so signing out first asks what becomes of it. True when it asks. */ ask?: () => boolean | Promise<boolean> }) {
  const [asking, setAsking] = useState(false);
  const form = (all: boolean, button: React.ReactNode) => <form className={sh.signout} method="post" action="/api/auth/logout" onSubmit={async e => { const self = e.currentTarget; e.preventDefault(); if (!all && ask && await ask()) return; try { forgetInviteRoles(localStorage); } catch { /* storage blocked */ } void clearOfflineCopy().finally(() => self.submit()); }}>{all && <input type="hidden" name="everywhere" value="yes"/>}{button}</form>;
  const here = form(false, <Button type="submit" variant="ghost" size="sm" icon="logout" data-testid="sign-out">{t("shell.signOut")}</Button>);
  if (!everywhere && !only) return here;
  return <>{!only && here}{asking
    ? <div role="group" aria-labelledby="sign-out-all-note" className={sh.signoutAll} onKeyDown={e => { if (e.key === "Escape") { e.stopPropagation(); setAsking(false); } }}>
        <p id="sign-out-all-note">{t("shell.signOutAllNote")}</p>
        {form(true, <Button type="submit" variant="danger" size="sm" autoFocus data-testid="sign-out-all-yes">{t("shell.signOutAllYes")}</Button>)}
        <Button variant="ghost" size="sm" onClick={() => setAsking(false)}>{t("people.dialog.cancel")}</Button>
      </div>
    : <div className={sh.signout}><Button variant="ghost" size="sm" icon="logout" onClick={() => setAsking(true)} data-testid="sign-out-all">{t("shell.signOutAll")}</Button></div>}</>;
}
