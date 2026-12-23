import { databaseContext, getAppContext, type AppContext } from "@/lib/context";
import { withDatabase } from "@/lib/db";
import { rateLimit } from "@/lib/rate-limit";
import { sessionId } from "@/lib/supabase/session-id";
import { storageToken } from "@/lib/supabase/storage-token";
import { PER_MINUTE, vaultSyncGet, vaultSyncPost, type SyncDeps } from "@/lib/vault-sync/api";
export const runtime = "nodejs";

/** Sharing programme PR 4.2. The rules are in lib/vault-sync/api.ts; here they meet the session, the database and the limiter. */
function deps(): SyncDeps {
  let ctx: AppContext | null = null;
  return {
    enabled: () => process.env.VAULT_SYNC_ENABLED === "true",
    context: async request => { ctx = await getAppContext(request.headers); return ctx && { ...ctx, sessionId: ctx.impersonated ? null : await sessionId(ctx.userId) }; },
    database: (request, work) => withDatabase(databaseContext(ctx!, request.headers), work),
    limit: async (request, kind, subject) => (await rateLimit(request, "vault-sync-" + kind, PER_MINUTE[kind], 60_000, { subject, memoryFallback: true })).ok,
    token: storageToken,
  };
}
type Params = { params: Promise<{ action: string }> };
export async function GET(request: Request, { params }: Params) { return vaultSyncGet(request, (await params).action, deps()); }
export async function POST(request: Request, { params }: Params) { return vaultSyncPost(request, (await params).action, deps()); }
