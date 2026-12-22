import { NextResponse } from "next/server";
import { finishSignIn } from "@/lib/auth-finish";
import { HttpError, errorResponse } from "@/lib/authz";
import { clientIp, withDatabase } from "@/lib/db";
import { msg } from "@/lib/i18n/core";
import { rateLimit } from "@/lib/rate-limit";
import { readJsonLimited } from "@/lib/request";
import { logSecurityEvent } from "@/lib/secure-logger";
import { signInWithCode } from "@/lib/sign-in-code";
import { createSupabaseServerClient } from "@/lib/supabase/server";
export const runtime = "nodejs";
/** PR 2.2: the page sends the address and the 6-digit code; the session cookies come back with where to go. The proxy checks the Origin. */
export async function POST(request: Request) {
  try {
    const answer = await signInWithCode(await readJsonLimited(request), {
      limit: (action, limit, windowMs, subject) => rateLimit(request, action, limit, windowMs, { subject }),
      verify: async (email, token) => (await createSupabaseServerClient()).auth.verifyOtp({ email, token, type: "email" }),
      failed: async (email, reason) => {
        logSecurityEvent("auth.code_failed", { email, ip: clientIp(request.headers), reason });
        await withDatabase({ headers: request.headers }, db => db.query("SELECT public.record_failed_login($1,$2,$3)", [email, clientIp(request.headers), request.headers.get("user-agent") || ""])).catch(() => undefined);
      },
      finish: invite => finishSignIn(request, invite, "email_code"),
    });
    return NextResponse.json(answer.body, { status: answer.status, headers: { "cache-control": "no-store" } });
  } catch (error) {
    if (error instanceof HttpError) return errorResponse(error);
    if (error instanceof Error && error.message.includes("rate limiter")) return NextResponse.json({ error: msg("api.login.signInIsTemporarily") }, { status: 503 });
    console.error(JSON.stringify({ event: "auth.code_error", name: error instanceof Error ? error.name : "unknown" }));
    return NextResponse.json({ error: msg("api.login.codeUnavailable") }, { status: 500 });
  }
}
