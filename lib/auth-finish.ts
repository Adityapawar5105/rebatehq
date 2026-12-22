import { cookies } from "next/headers";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { withDatabase } from "@/lib/db";
import { appendAudit } from "@/lib/audit";
import { logSecurityEvent } from "@/lib/secure-logger";
import { inAnotherWorkspace, inviteRefused } from "@/lib/auth-forward";

/** What follows a verified sign-in, by link (app/auth/callback) or by code (app/api/auth/code): accept the invitation the person came
 *  with, write the audit entry, and say where to go. The answer is always a path of this app. */
export async function finishSignIn(request: Request, inviteParam: string | null, method: "magic_link" | "email_code"): Promise<string> {
  const cookieStore = await cookies(), invite = inviteParam || cookieStore.get("md-invite")?.value || null; let inviteUnused = false, otherWorkspace = false;
  const supabase = await createSupabaseServerClient();
  const { data: { user } } = await supabase.auth.getUser(); if (!user?.email) return "/login?error=link";
  try {
    if (invite) {
      // Stress test S24 (17 Dec 2026): the sign-in itself worked; an invitation that is already used, expired, cancelled or for another
      // address is refused by accept_tenant_invite (SQLSTATE 42501). The person stays signed in and is told so, instead of landing on a
      // login error: a member goes home, anyone else to /setup with a notice. Any other failure still ends on /login.
      const tenantId = await withDatabase({ userId: user.id, headers: request.headers }, async db => (await db.query<{ tenant_id: string }>("SELECT public.accept_tenant_invite($1) AS tenant_id", [invite])).rows[0]?.tenant_id).catch(error => { if (inviteRefused(error)) return null; if (inAnotherWorkspace(error)) { otherWorkspace = true; return null; } throw error; });
      if (tenantId) cookieStore.set("md-tenant", tenantId, { httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "lax", path: "/", maxAge: 60 * 60 * 24 * 365 });
      else inviteUnused = true;
    }
    await withDatabase({ userId: user.id, headers: request.headers }, async db => { const memberships = await db.query<{ tenant_id: string }>("SELECT tenant_id FROM membership WHERE user_id=$1 AND status='active'", [user.id]); for (const item of memberships.rows) await appendAudit(db, { tenantId: item.tenant_id, actorId: user.id, action: "auth.login_succeeded", entityType: "auth_user", entityId: user.id, after: { method } }); });
  } catch (error) { logSecurityEvent("auth.callback_membership_error", { reason: error instanceof Error ? error.name : "unknown" }); return "/login?error=invite"; }
  // Delete on the path it was set on (app/api/auth/login), or the used invite survives and breaks the next sign-in (audit B-10).
  if (invite) cookieStore.delete({ name: "md-invite", path: "/auth/callback" });
  const state = await withDatabase({ userId: user.id, headers: request.headers }, db => db.query("SELECT 1 FROM membership WHERE user_id=$1 AND status='active' LIMIT 1", [user.id]));
  // PR 2.1: the invitation stays open; the person reads why it could not be used and goes on to the workspace they have.
  if (otherWorkspace) return "/invite/other-workspace";
  return state.rowCount ? "/home" : inviteUnused ? "/setup?invite=unused" : "/setup";
}
