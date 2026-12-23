import { createSupabaseServerClient } from "./server";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
/** The id of this sign-in, from the token's own claims once Supabase Auth has verified it. It stays the same until the person signs out. */
export async function sessionId(userId: string): Promise<string | null> {
  const { data, error } = await (await createSupabaseServerClient()).auth.getClaims(), claims = data?.claims;
  return !error && claims?.sub === userId && typeof claims.session_id === "string" && UUID.test(claims.session_id) ? claims.session_id : null;
}
