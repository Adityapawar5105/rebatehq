// Sharing programme PR 4.2: how a computer proves that it is the one it says it is. Its id is in the browser's storage and in the Owner's list, so
// it proves nothing. Each browser therefore holds a random secret in a cookie that no script can read; the database holds only a hash of it, and
// ties the person's sign-in to the computer when the two agree (vault_sync_bind). The page that opens the vault sets the cookie (proxy.ts), and
// the licence check, which every open vault makes, presents it. Only a secret that came back from the browser is ever fixed in the database, so
// an answer that got lost does no harm. Two tabs opened at once can leave the browser with the other tab's secret: the sign-in that is already
// tied then replaces the hash at its next check. The cookie stays after a sign-out, as the computer's id does.
import { createHash, randomBytes } from "node:crypto";
import type { PoolClient } from "pg";
export const DEVICE_COOKIE = "rebatehq-device";
/** Browsers keep a cookie for 400 days at most; every licence check renews it. */
const DAYS = 400;
export const newSecret = () => randomBytes(32).toString("base64url");
/** The secret the browser presented, or null when there is none (or something else is in its place). */
export const presented = (cookie: string | undefined): string | null => cookie && /^[A-Za-z0-9_-]{43}$/.test(cookie) ? cookie : null;
export const deviceCookie = (secret: string, production = process.env.NODE_ENV === "production") =>
  `${DEVICE_COOKIE}=${secret}; Path=/; Max-Age=${DAYS * 86_400}; HttpOnly; SameSite=Lax${production ? "; Secure" : ""}`;
/** The workspace, person and computer are part of the hash, so rows of one browser cannot be linked with each other. */
export const secretHash = (secret: string, tenantId: string, userId: string, deviceId: string) => createHash("sha256").update(["rebatehq.device.v1", tenantId, userId, deviceId.toLowerCase(), secret].join("|")).digest();
/** Ties this sign-in to this computer. False when it is another one's, or on a database without the tables. */
export async function bindDevice(db: Pick<PoolClient, "query">, a: { tenantId: string; userId: string; deviceId: string; sessionId: string }, secret: string): Promise<boolean> {
  if ((await db.query("SELECT to_regprocedure('public.vault_sync_bind(uuid,uuid,uuid,bytea)') IS NOT NULL AS there")).rows[0].there !== true) return false;
  return (await db.query("SELECT public.vault_sync_bind($1::uuid,$2::uuid,$3::uuid,$4::bytea) AS ok", [a.tenantId, a.deviceId, a.sessionId, secretHash(secret, a.tenantId, a.userId, a.deviceId)])).rows[0].ok === true;
}
