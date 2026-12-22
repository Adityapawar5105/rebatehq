import { can, type Permission } from "@/lib/permissions";
import type { AppContext } from "@/lib/context";
import { msg } from "./i18n/core";
import { ZodError } from "zod";

export class HttpError extends Error {
  constructor(public status: number, message: string) { super(message); }
}
export function assertPermission(context: AppContext | null, permission: Permission): asserts context is AppContext {
  if (!context) throw new HttpError(401, msg("api.authz.pleaseSignInTo"));
  if (!can(context.role, permission)) throw new HttpError(403, msg("api.authz.youDonTHave"));
}
export function errorResponse(error: unknown): Response {
  if (error instanceof HttpError) return Response.json({ error: error.message }, { status: error.status });
  const code = typeof error === "object" && error !== null && "code" in error ? String((error as {code?:unknown}).code || "") : "";
  const message = error instanceof Error ? error.message : "";
  if (code === "23514" && /licence|seat limit|Location\/ERP/i.test(message)) return Response.json({error:msg("api.authz.licenceLimitReachedAsk")},{status:409});
  if (code === "54000" && message === "failed-login database rate limit") return Response.json({error:msg("api.authz.tooManySignIn")},{status:429});
  // Stress test S8, S23 (17 Dec 2026): what the person sent, not a fault on the server, is a 4xx with a plain message.
  // A failed input check, a value the database cannot read (a malformed ID, a number out of range, text too long) or a
  // missing value is 400; a duplicate, a row still in use or two changes at the same moment is 409. Only the rest is 500.
  if (error instanceof ZodError) return Response.json({ error: msg("api.request.invalid") }, { status: 400 });
  if (/^(22P02|22003|22001|22007|22008|22023|23502|23514)$/.test(code)) return Response.json({ error: msg("api.request.invalid") }, { status: 400 });
  if (code === "RB001") return Response.json({ error: msg("api.request.oneWorkspace") }, { status: 409 }); // PR 2.1
  if (code === "23505") return Response.json({ error: msg("api.request.duplicate") }, { status: 409 });
  if (code === "23503") return Response.json({ error: msg("api.request.inUse") }, { status: 409 });
  if (/^(40001|40P01|55P03)$/.test(code)) return Response.json({ error: msg("api.request.conflict") }, { status: 409 });
  console.error(JSON.stringify({ event: "request.error", name: error instanceof Error ? error.name : "Unknown", code: code.slice(0, 30) }));
  return Response.json({ error: msg("api.authz.weCouldnTComplete") }, { status: 500 });
}
