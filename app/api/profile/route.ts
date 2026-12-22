// Sharing programme PR 1.5 (22 Dec 2026): the name a person's team sees instead of their email. The person sets only their own, through
// set_own_display_name (migration 20261222120000_member_labels.sql); until that migration is applied the answer says it was not stored.
import { z } from "zod";
import { databaseContext, getAppContext } from "@/lib/context";
import { withDatabase } from "@/lib/db";
import { errorResponse, HttpError } from "@/lib/authz";
import { readJsonLimited } from "@/lib/request";
import { rateLimit } from "@/lib/rate-limit";
import { labelsReady } from "@/lib/member-labels";
import { msg } from "@/lib/i18n/core";

export const runtime = "nodejs";
const Body = z.object({ name: z.string().trim().min(1).max(120) }).strict();
export async function POST(request: Request) {
  try {
    const ctx = await getAppContext(request.headers); if (!ctx) throw new HttpError(401, msg("api.relay.signInToYour"));
    if (!(await rateLimit(request, "profile", 20, 600_000, { subject: ctx.userId, memoryFallback: true })).ok) return Response.json({ error: msg("api.relay.tooManyRequests") }, { status: 429, headers: { "Cache-Control": "no-store", "Retry-After": "60" } });
    const parsed = Body.safeParse(await readJsonLimited(request)); if (!parsed.success) throw new HttpError(400, msg("api.request.invalid"));
    const stored = await withDatabase(databaseContext(ctx, request.headers), async db => {
      if (!await labelsReady(db)) return false;
      await db.query("SELECT public.set_own_display_name($1::uuid,$2::text)", [ctx.tenantId, parsed.data.name]); return true;
    });
    return Response.json({ ok: true, stored }, { headers: { "Cache-Control": "no-store" } });
  } catch (e) { return errorResponse(e); }
}
