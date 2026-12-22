// Supabase sends a sign-in link to the Site URL when the callback address is not on its allow list, and an expired
// or reused link comes back with error parameters. Any page that can receive those forwards them to /auth/callback.
const KEEP = ["code", "token_hash", "type", "error", "error_code", "error_description", "invite", "next"];
export function forwardAuthParams(params: Record<string, string | string[] | undefined>): string | null {
  const q = new URLSearchParams();
  for (const k of KEEP) { const v = params[k]; if (typeof v === "string" && v) q.set(k, v); }
  return q.has("code") || q.has("token_hash") || q.has("error_code") ? "/auth/callback?" + q.toString() : null;
}
/**
 * Pre-pilot plan 4 (6 Dec 2026): the token-hash email template carries the sign-in's redirect address as `next`
 * (`{{ .RedirectTo }}`), which holds `?invite=` when the sign-in started from an invitation. Only the invitation token is
 * read from it, never used as a redirect, so an invitation opened on another device still joins the workspace.
 */
export function inviteFromNext(next: string | null | undefined): string | null {
  if (!next || next.length > 1024) return null;
  try {
    const url = new URL(next, "https://placeholder.invalid");
    const invite = url.pathname.endsWith("/auth/callback") ? url.searchParams.get("invite") : null;
    return invite && /^[A-Za-z0-9_-]{20,128}$/.test(invite) ? invite : null;
  } catch { return null; }
}
/**
 * Stress test S24 (17 Dec 2026): accept_tenant_invite refuses an invitation that is used, expired, cancelled or for another
 * address with SQLSTATE 42501 (insufficient_privilege). Such a refusal keeps the sign-in; any other error does not.
 */
export function inviteRefused(error: unknown) { return !!error && typeof error === "object" && (error as { code?: unknown }).code === "42501"; }
/** Sharing programme PR 2.1: the database refuses a second live workspace for one account (migration 20261224120000) with its own SQLSTATE. */
export function inAnotherWorkspace(error: unknown) { return !!error && typeof error === "object" && (error as { code?: unknown }).code === "RB001"; }
