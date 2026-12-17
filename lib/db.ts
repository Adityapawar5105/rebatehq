import { setRequestIdentity } from "./request-identity";
import { Pool, type PoolClient } from "pg";
import { isIP } from "node:net";

export type DbContext = {
  userId?: string;
  actorId?: string;
  realActorId?: string;
  headers?: Headers;
};

type GlobalPool = typeof globalThis & { __rebatehqPool?: Pool };
const globalPool = globalThis as GlobalPool;

function getPool(): Pool {
  const connectionString = process.env.APP_DATABASE_URL;
  if (!connectionString) throw new Error("Database is not configured. Set APP_DATABASE_URL to the dedicated NOBYPASSRLS app login.");
  if (!globalPool.__rebatehqPool) {
    const local = /(?:localhost|127\.0\.0\.1)/i.test(connectionString);
    globalPool.__rebatehqPool = new Pool({
      connectionString,
      max: Number(process.env.PG_POOL_MAX || 4),
      idleTimeoutMillis: 10_000,
      connectionTimeoutMillis: 5_000,
      ssl: local ? false : { rejectUnauthorized: true },
      application_name: "rebatehq-web"
    });
    globalPool.__rebatehqPool.on("error", (error) => console.error(JSON.stringify({ event: "database.pool_error", name: error.name })));
  }
  return globalPool.__rebatehqPool;
}

export async function withDatabase<T>(context: DbContext, operation: (db: PoolClient) => Promise<T>): Promise<T> {
  const db = await getPool().connect();
  try {
    await db.query("BEGIN");
    const login = await db.query<{ rolsuper: boolean; rolbypassrls: boolean; app_member: boolean }>(
      `SELECT r.rolsuper,r.rolbypassrls,pg_has_role(session_user,'rebatehq_app','member') AS app_member
       FROM pg_roles r WHERE r.rolname=session_user`
    );
    const loginRole = login.rows[0];
    if (!loginRole || loginRole.rolsuper || loginRole.rolbypassrls || !loginRole.app_member) {
      throw new Error("APP_DATABASE_URL must use a NOSUPERUSER NOBYPASSRLS login that is a member of rebatehq_app.");
    }
    await db.query("SET LOCAL ROLE rebatehq_app");
    const subject = context.userId || "";
    await db.query("SELECT set_config('request.jwt.claim.sub',$1::text,true), set_config('request.jwt.claim.role','authenticated',true), set_config('request.jwt.claims',$2::text,true)", [subject, JSON.stringify({ sub: subject || null, role: "authenticated" })]);
    await setRequestIdentity(db,subject,context.realActorId || context.actorId || subject);
    await db.query("SELECT set_config('app.client_ip',$1::text,true),set_config('app.user_agent',$2::text,true)",[clientIp(context.headers),(context.headers?.get('user-agent')||'').slice(0,1000)]);
    await db.query("SET LOCAL statement_timeout='8s'");
    const value = await operation(db);
    await db.query("COMMIT");
    return value;
  } catch (error) {
    await db.query("ROLLBACK").catch(() => undefined);
    throw error;
  } finally {
    db.release();
  }
}

export async function closeDatabasePool(): Promise<void> {
  if (globalPool.__rebatehqPool) {
    await globalPool.__rebatehqPool.end();
    delete globalPool.__rebatehqPool;
  }
}

/**
 * The visitor's address as the hosting platform saw it (audit B-9, roadmap 3.7 and 13.11; 21 Nov 2026; 27 Nov 2026).
 * Only headers the platform the app runs on sets itself are trusted, because a caller can send any other header
 * and pick their own rate-limit key:
 * - Vercel (`VERCEL=1`, which Vercel sets at run time): `x-real-ip`, then `x-vercel-forwarded-for`, both set by
 *   Vercel; never the Netlify header, which on Vercel would come from the caller.
 * - Otherwise (Netlify, local, CI; Netlify documents `NETLIFY=true` for builds only): Netlify's own
 *   `x-nf-client-connection-ip`, then the last `x-forwarded-for` hop. Stress test S22 (17 Dec 2026): `x-real-ip` is
 *   no longer read off Vercel, where nothing guarantees the platform set it. Production runs on Vercel (VERCEL_DEPLOYMENT.md);
 *   on a server with no proxy in front, every header is the caller's and the limiter is only a best effort.
 * For `x-forwarded-for` the LAST entry is used: a proxy appends the address it saw, so only earlier entries can be
 * supplied by the caller. Neither platform's behaviour was observed on a live site yet.
 */
export function clientIp(headers?: Headers, env: Record<string, string | undefined> = process.env): string {
  const get = (name: string) => headers?.get(name)?.trim();
  const forwarded = headers?.get("x-forwarded-for")?.split(",").map(part => part.trim()).filter(Boolean) ?? [];
  const order = env.VERCEL === "1" ? [get("x-real-ip"), get("x-vercel-forwarded-for")]
    : [get("x-nf-client-connection-ip"), forwarded.at(-1)];
  for (const value of order) if (value && isIP(value)) return value;
  return "";
}
