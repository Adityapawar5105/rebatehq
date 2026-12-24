// Sharing programme PR 4.2: /api/vault-sync. GET head, share, token; POST begin, advance, drop, tidy. Off (404) unless VAULT_SYNC_ENABLED is "true",
// and also on a database that does not have the tables yet. No answer is ever stored, and nothing about a request is logged.
import type { PoolClient } from "pg";
import type { AppContext } from "../context";
import { HttpError, errorResponse } from "../authz";
import { crossSiteFetch, readJsonLimited } from "../request";
import { msg } from "../i18n/core";
import { WRITES, type SyncErrorCode, type Write, type WriteAction } from "./protocol";
import { SignInAgain, requireHere, vaultHead, vaultShare, vaultWrite, type SyncActor } from "./store";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** A save asks for each of these once or twice. The key half is asked for once for each copy that is saved or opened. */
export const PER_MINUTE = { read: 60, share: 12, write: 60 } as const;
export type SyncDeps = {
  enabled: () => boolean;
  context: (request: Request) => Promise<Pick<AppContext, "tenantId" | "userId" | "impersonated"> & { sessionId: string | null } | null>;
  database: <T>(request: Request, work: (db: PoolClient) => Promise<T>) => Promise<T>;
  limit: (request: Request, kind: keyof typeof PER_MINUTE, userId: string) => Promise<boolean>;
  /** The person's own short-lived session token for Storage, or null when the session is someone else's. */
  token: (userId: string) => Promise<{ url: string; apikey: string; token: string; expiresAt: string } | null>;
};
const HEADERS = { "Cache-Control": "no-store" };
const json = (body: unknown) => Response.json(body, { headers: HEADERS });
const refuse = (code: SyncErrorCode, status: number, error: string) => Response.json({ code, error }, { status, headers: { ...HEADERS, ...(status === 429 ? { "Retry-After": "60" } : {}) } });
const off = () => refuse("OFF", 404, msg("api.vaultSync.off"));

function failure(e: unknown): Response {
  if (e instanceof SignInAgain) return refuse("SIGNIN", 403, msg("api.vaultSync.signInAgain"));
  const { code, message } = (e ?? {}) as { code?: string; message?: string };
  if (code === "42P01" || code === "42883") return off();
  if (code === "42501") return refuse("ACCESS", 403, msg("api.vaultSync.notAllowed"));
  if (code === "40001") return refuse("CONFLICT", 409, msg("api.vaultSync.newerCopy"));
  if (code === "55000") return refuse("INCOMPLETE", 409, msg("api.vaultSync.incomplete"));
  if (code === "23514" && /quota exceeded/.test(String(message))) return refuse("FULL", 413, msg("api.vaultSync.full"));
  const r = errorResponse(e); r.headers.set("Cache-Control", "no-store"); return r;
}

/** Everything both methods check before the database is asked: switched on, this site only, signed in as oneself, not too often. */
async function person(request: Request, kind: keyof typeof PER_MINUTE, deps: SyncDeps): Promise<Omit<SyncActor, "deviceId"> | Response> {
  if (!deps.enabled()) return off();
  if (crossSiteFetch(request.headers)) throw new HttpError(403, msg("api.request.invalid"));
  const ctx = await deps.context(request); if (!ctx) throw new HttpError(401, msg("api.vaultSync.signIn"));
  if (ctx.impersonated) return refuse("ACCESS", 403, msg("api.vaultSync.notAllowed"));
  if (!await deps.limit(request, kind, ctx.userId)) return refuse("LIMIT", 429, msg("api.vaultSync.tooMany"));
  if (!ctx.sessionId) throw new HttpError(401, msg("api.vaultSync.signIn"));
  return { tenantId: ctx.tenantId, userId: ctx.userId, sessionId: ctx.sessionId };
}

export async function vaultSyncGet(request: Request, action: string, deps: SyncDeps): Promise<Response> {
  try {
    const who = await person(request, action === "share" ? "share" : "read", deps); if (who instanceof Response) return who;
    const q = new URL(request.url).searchParams, wanted = action === "share" ? ["device", "version"] : ["device"], keys = [...q.keys()];
    if (!["head", "share", "token"].includes(action)) throw new HttpError(404, msg("api.vaultSync.off"));
    if (keys.length !== wanted.length || wanted.some(k => !UUID.test(q.get(k) ?? ""))) throw new HttpError(400, msg("api.request.invalid"));
    const actor: SyncActor = { ...who, deviceId: q.get("device")! };
    if (action === "head") return json(await deps.database(request, db => vaultHead(db, actor)));
    if (action === "share") return json(await deps.database(request, db => vaultShare(db, actor, q.get("version")!)));
    // PR 4.6: also when copies are no longer allowed, so that a person can always delete theirs. What the token may do is decided by the Storage rule.
    await deps.database(request, db => requireHere(db, actor));
    const token = await deps.token(who.userId); if (!token) throw new HttpError(401, msg("api.vaultSync.signIn")); return json(token);
  } catch (e) { return failure(e); }
}

export async function vaultSyncPost(request: Request, action: string, deps: SyncDeps): Promise<Response> {
  try {
    const who = await person(request, "write", deps); if (who instanceof Response) return who;
    if (!Object.hasOwn(WRITES, action)) throw new HttpError(404, msg("api.vaultSync.off"));
    const parsed = WRITES[action as WriteAction].safeParse(await readJsonLimited(request, 4096)); if (!parsed.success) throw new HttpError(400, msg("api.request.invalid"));
    return json(await deps.database(request, db => vaultWrite(db, { ...who, deviceId: parsed.data.deviceId }, { action, input: parsed.data } as Write)));
  } catch (e) { return failure(e); }
}
