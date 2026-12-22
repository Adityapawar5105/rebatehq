import { redirect } from "next/navigation";
import { getAuthState } from "@/lib/context";
import { serverT } from "@/lib/i18n/server";
export const dynamic = "force-dynamic";
/** Sharing programme PR 2.1: an invitation to an address that already belongs to another live workspace. Shown only after sign-in, to
 *  the person who owns the address, so nobody can use invitations to find out who uses RebateHQ. */
export default async function OtherWorkspace() {
  const t = await serverT(), state = await getAuthState(); if (!state) redirect("/login");
  return <main className="app-content"><section className="app-card" style={{ maxWidth: 650, margin: "8vh auto" }} data-testid="invite-other-workspace">
    <span className="status-chip">{t("page.invite.workspaceInvitation")}</span><h1>{t("page.invite.otherTitle")}</h1>
    <p>{t("page.invite.otherBody", { email: state.user.email ?? "" })}</p><p className="muted">{t("page.invite.otherNext")}</p>
    <a className="button-primary" href="/home">{t("page.invite.otherOpen")}</a>
  </section></main>;
}
