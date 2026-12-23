// Operator-only clean-up (sharing programme PR 4.1, 23 Dec 2026). A person's own computer deletes the pieces of vault copies that were
// replaced. What it cannot delete stays, unreadable: the pieces of a person who left the workspace (their rows and their share are gone at
// once) and of a computer that never came back to tidy up. This deletes them through the Storage API: every piece in the vault-sync bucket,
// older than an hour, whose copy has no row, or was replaced and started more than seven days ago. A copy that is kept is never selected.
// Workspaces deleted by their Owner are left to scripts/purge-deleted-tenants.ts.
//
//   Dry run (default):  pnpm tsx scripts/purge-vault-sync-chunks.ts
//   Apply:              CONFIRM_VAULT_COPY_PURGE=YES pnpm tsx scripts/purge-vault-sync-chunks.ts --apply
//
// Needs SEED_DATABASE_URL (the migration administrator), NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SECRET_KEY. These stay on
// the operator's machine and are never deployed. Nothing secret is printed.
import { readFileSync, existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import pg from "pg";
import { batches, deleteRequest } from "./purge-deleted-tenants";
import { BUCKET } from "../lib/vault-sync/limits";

const PIECE = /^([0-9a-f-]{36})\/[0-9a-f-]{36}\/[0-9a-f-]{36}\/(0|[1-9][0-9]{0,2})$/;
/** Piece names grouped by workspace; a name that is not a piece of a vault copy is never selected. */
export function byWorkspace(names: readonly string[]): Map<string, string[]> {
  const out = new Map<string, string[]>();
  for (const n of names) { const m = PIECE.exec(n); if (!m) continue; (out.get(m[1]) ?? out.set(m[1], []).get(m[1])!).push(n); }
  return out;
}
export const ORPHANS_SQL = `SELECT o.name FROM storage.objects o
 WHERE o.bucket_id=$1 AND o.created_at < now() - interval '1 hour'
   AND split_part(o.name,'/',3) ~ '^[0-9a-f-]{36}$'
   AND EXISTS(SELECT 1 FROM public.tenant t WHERE t.tenant_id::text=split_part(o.name,'/',1) AND t.deleted_at IS NULL)
   AND NOT EXISTS(SELECT 1 FROM public.vault_sync_version v WHERE v.tenant_id::text=split_part(o.name,'/',1) AND v.user_id::text=split_part(o.name,'/',2)
     AND v.id::text=split_part(o.name,'/',3) AND (v.state<>'dropped' OR v.started_at > now() - interval '7 days'))
 ORDER BY o.name`;

async function main() {
  const apply = process.argv.includes("--apply");
  const dbUrl = process.env.SEED_DATABASE_URL, base = process.env.NEXT_PUBLIC_SUPABASE_URL ?? process.env.SUPABASE_URL, key = process.env.SUPABASE_SECRET_KEY ?? "";
  if (!dbUrl) throw new Error("SEED_DATABASE_URL (the migration administrator) is required.");
  if (!base) throw new Error("NEXT_PUBLIC_SUPABASE_URL is required.");
  if (apply && process.env.CONFIRM_VAULT_COPY_PURGE !== "YES") throw new Error("Set CONFIRM_VAULT_COPY_PURGE=YES after reviewing the dry run.");
  const local = /(localhost|127\.0\.0\.1)/i.test(dbUrl);
  const caFile = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "certs", "supabase-root-ca.crt");
  const db = new pg.Client({ connectionString: dbUrl, application_name: "rebatehq-vault-copy-cleanup",
    ssl: local ? false : { rejectUnauthorized: true, ...(existsSync(caFile) ? { ca: readFileSync(caFile, "utf8") } : {}) } });
  await db.connect();
  try {
    const groups = byWorkspace((await db.query<{ name: string }>(ORPHANS_SQL, [BUCKET])).rows.map(r => r.name));
    const summary = [...groups].map(([tenant, names]) => ({ tenant, pieces: names.length }));
    if (!apply || !groups.size) { process.stdout.write(JSON.stringify({ dryRun: !apply, leftOver: summary }, null, 2) + "\n"); return; }
    for (const [tenant, names] of groups) for (const part of batches(names)) {
      const { url, init } = deleteRequest(base, key, tenant, part, BUCKET);
      const res = await fetch(url, { ...init, signal: AbortSignal.timeout(60_000) });
      if (!res.ok) throw new Error(`Storage refused the delete for ${tenant} (status ${res.status}).`);
    }
    process.stdout.write(JSON.stringify({ deleted: summary }, null, 2) + "\n");
  } finally { await db.end(); }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch(error => { console.error(JSON.stringify({ event: "vault_copy_cleanup.failed", message: error instanceof Error ? error.message : "unknown" })); process.exit(1); });
}
