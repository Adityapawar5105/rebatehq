import { resendEmailsUrl } from "@/lib/email-endpoint";
import { parsePilotForm, pilotEmail, PILOT_MAX_BYTES, type PilotState } from "@/lib/pilot-request";
import { rateLimit } from "@/lib/rate-limit";
import { readTextLimited } from "@/lib/request";
import { seeOther } from "@/lib/see-other";

export const dynamic = "force-dynamic";

/** Where the form's answer lands: the walkthrough, at the form, with the outcome in the address (the page works without script). */
const back = (state: PilotState) => seeOther(`/walkthrough?pilot=${state}#pilot-request`);

/**
 * Pre-pilot readiness, phase 1: the public "Request a pilot" form. It is open to anyone, so it is limited by the proxy's
 * origin check, a hidden field, field limits, a request-size cap and a rate limit that fails closed in production. It sends one
 * email to the support address and stores nothing.
 */
export async function POST(request: Request) {
  try {
    const type = (request.headers.get("content-type") ?? "").split(";")[0].trim().toLowerCase();
    if (type !== "application/x-www-form-urlencoded") return back("invalid");
    // Limit first, so a flood is refused before any of it is read.
    const rate = await rateLimit(request, "pilot-request", 5, 60 * 60_000);
    if (!rate.ok) return back("busy");
    const parsed = parsePilotForm(new URLSearchParams(await readTextLimited(request, PILOT_MAX_BYTES)));
    if (!parsed.ok) return back(parsed.reason === "bot" ? "sent" : "invalid");
    const to = process.env.PILOT_REQUEST_TO || "support@rebatehq.app";
    if (!process.env.RESEND_API_KEY || !process.env.EMAIL_FROM) return back("unavailable");
    const response = await fetch(resendEmailsUrl(), {
      method: "POST",
      headers: { Authorization: `Bearer ${process.env.RESEND_API_KEY}`, "Content-Type": "application/json" },
      body: JSON.stringify(pilotEmail(parsed.request, process.env.EMAIL_FROM, to, parsed.ref)),
      signal: AbortSignal.timeout(10_000),
    });
    return back(response.ok ? "sent" : "unavailable");
  } catch {
    // Nothing the visitor typed is logged. A limiter that is not configured, a timeout and an oversized body all end here.
    return back("unavailable");
  }
}
