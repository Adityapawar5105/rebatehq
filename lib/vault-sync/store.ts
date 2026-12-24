// Sharing programme PR 4.2: the server's side of a person's own vault copies. Every rule is in the database (20261226120000_vault_sync.sql); this
// calls it as the signed-in person. The only secret here is the server's half of the key, which goes to the caller and nowhere else.
import type { PoolClient } from "pg";
import type { VaultHead, Write } from "./protocol";
type Db = Pick<PoolClient, "query">;
/** `deviceId` is what the request says; `sessionId` comes from the verified sign-in. The database takes them only together (vault_sync_here). */
export type SyncActor = { tenantId: string; userId: string; deviceId: string; sessionId: string };
const denied = () => Object.assign(new Error("an approved computer is required"), { code: "42501" });
/** The computer is approved, but this sign-in was never tied to it. Signing in again on it does that. */
export class SignInAgain extends Error {}

/** The person's copies, newest first. Only for an approved computer of theirs; also when copies are not allowed, so that they can delete them. */
export async function vaultHead(db: Db, a: SyncActor): Promise<VaultHead> {
  const { rows: [r] } = await db.query(`SELECT EXISTS(SELECT 1 FROM public.licence_device d WHERE d.tenant_id=$1::uuid AND d.id=$3::uuid AND d.user_id=$2::uuid AND d.status='active') AS approved,
   public.vault_sync_here($1::uuid,$3::uuid,$4::uuid) AS here,public.vault_sync_ready($1::uuid,$3::uuid,$4::uuid) AS ready,(SELECT h.sequence::text FROM public.vault_sync_head h WHERE h.tenant_id=$1::uuid AND h.user_id=$2::uuid) AS sequence`, [a.tenantId, a.userId, a.deviceId, a.sessionId]);
  if (!r.approved) throw denied(); if (!r.here) throw new SignInAgain();
  const { rows } = await db.query(`SELECT id::text,state,sequence::text,chunks,bytes::text,encode(manifest_hash,'hex') AS hash,device_id::text,saved_at FROM public.vault_sync_version
   WHERE tenant_id=$1::uuid AND user_id=$2::uuid AND state<>'open' ORDER BY sequence DESC NULLS LAST,started_at DESC`, [a.tenantId, a.userId]);
  return { ready: r.ready === true, sequence: Number(r.sequence ?? 0),
    copies: rows.filter(v => v.state === "saved").map(v => ({ version: v.id, sequence: Number(v.sequence), chunks: v.chunks, bytes: Number(v.bytes), manifestHash: v.hash, deviceId: v.device_id, savedAt: new Date(v.saved_at).toISOString() })),
    replaced: rows.filter(v => v.state === "dropped").map(v => ({ version: v.id, chunks: v.chunks })) };
}

/** May this computer talk to Storage now? Its own token says who the person is, not which computer asks. */
export async function requireHere(db: Db, a: SyncActor): Promise<void> {
  if ((await db.query("SELECT public.control_member($1::uuid,false) AND public.vault_sync_here($1::uuid,$2::uuid,$3::uuid) AS ok", [a.tenantId, a.deviceId, a.sessionId])).rows[0].ok !== true) throw denied();
}

export async function vaultShare(db: Db, a: SyncActor, version: string): Promise<{ share: string }> {
  const { rows: [r] } = await db.query("SELECT encode(public.vault_sync_share_for($1::uuid,$2::uuid,$3::uuid,$4::uuid),'base64') AS share", [a.tenantId, a.deviceId, a.sessionId, version]);
  return { share: String(r.share).replace(/\s/g, "") };
}

export async function vaultWrite(db: Db, a: SyncActor, w: Write): Promise<{ version: string } | { sequence: number } | { dropped: number } | { left: number }> {
  const one = async (sql: string, args: unknown[]) => (await db.query(sql, args)).rows[0].v;
  switch (w.action) {
    case "begin": return { version: String(await one("SELECT public.vault_sync_begin($1::uuid,$2::uuid,$3::uuid,$4::bigint,$5::integer,$6::bigint)::text AS v", [a.tenantId, a.deviceId, a.sessionId, w.input.expected, w.input.chunks, w.input.bytes])) };
    case "advance": return { sequence: Number(await one("SELECT public.vault_sync_advance($1::uuid,$2::uuid,$3::uuid,$4::uuid,$5::bigint,decode($6::text,'hex'))::text AS v", [a.tenantId, a.deviceId, a.sessionId, w.input.version, w.input.expected, w.input.manifestHash])) };
    case "drop": return { dropped: Number(await one("SELECT public.vault_sync_drop($1::uuid,$2::uuid,$3::uuid,$4::boolean) AS v", [a.tenantId, a.deviceId, a.sessionId, w.input.all])) };
    case "tidy": return { left: Number(await one("SELECT public.vault_sync_tidy($1::uuid,$2::uuid,$3::uuid) AS v", [a.tenantId, a.deviceId, a.sessionId])) };
  }
}
