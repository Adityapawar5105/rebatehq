import { createSupabaseServerClient } from "./server";
/** The person's own short-lived session token, with which their worker talks to Storage. Null when the session is not theirs. Never stored. */
export async function storageToken(userId: string) {
  const { data } = await (await createSupabaseServerClient()).auth.getSession(), s = data.session;
  if (!s || s.user.id !== userId) return null;
  return { url: process.env.NEXT_PUBLIC_SUPABASE_URL!, apikey: process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!, token: s.access_token, expiresAt: new Date((s.expires_at ?? 0) * 1000).toISOString() };
}
