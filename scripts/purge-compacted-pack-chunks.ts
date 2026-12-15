// Operator-only clean-up (stress test plan F10, 15 Dec 2026). Compaction (public.relay_pack_compact) removes old pack
// versions from the database; their encrypted chunks stay in Supabase Storage, unreadable, because the Storage read rule
// needs the version row. This deletes those chunks through the Storage API (the only supported way): every object in the
// relay-packs bucket whose version id has no row, older than an hour (chunks are uploaded after their row, never before).
// Workspaces deleted by their Owner are left to scripts/purge-deleted-tenants.ts.
//
//   Dry run (default):  pnpm tsx scripts/purge-compacted-pack-chunks.ts
//   Apply:              CONFIRM_CHUNK_PURGE=YES pnpm tsx scripts/purge-compacted-pack-chunks.ts --apply
//
// Needs SEED_DATABASE_URL (the migration administrator), NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SECRET_KEY. These stay on
// the operator's machine and are never deployed. Nothing secret is printed.
import { readFileSync, existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import pg from "pg";
import { BUCKET, batches, deleteRequest } from "./purge-deleted-tenants";

const CHUNK = /^([0-9a-f-]{36})\/([a-z_]{1,20})\/([0-9a-f-]{36})\/(0|[1-9][0-9]?|1[01][0-9]|12[0-7])$/;
/** Chunk names grouped by workspace; a name that is not a pack chunk path is never selected. */
export function byWorkspace(names: readonly string[]): Map<string, string[]> {
  const out = new Map<string, string[]>();
  for (const n of names) { const m = CHUNK.exec(n); if (!m) continue; (out.get(m[1]) ?? out.set(m[1], []).get(m[1])!).push(n); }
  return out;
}
export const ORPHANS_SQL = `SELECT o.name FROM storage.objects o
 WHERE o.bucket_id=$1 AND o.created_at < now() - interval '1 hour'
   AND split_part(o.name,'/',3) ~ '^[0-9a-f-]{36}$'
   AND EXISTS(SELECT 1 FROM public.tenant t WHERE t.tenant_id::text=split_part(o.name,'/',1) AND t.deleted_at IS NULL)
   AND NOT EXISTS(SELECT 1 FROM public.relay_pack_version v WHERE v.tenant_id::text=split_part(o.name,'/',1) AND v.id::text=split_part(o.name,'/',3))
 ORDER BY o.name`;

async function main() {
  const apply = process.argv.includes("--apply");
  const dbUrl = process.env.SEED_DATABASE_URL, base = process.env.NEXT_PUBLIC_SUPABASE_URL ?? process.env.SUPABASE_URL, key = process.env.SUPABASE_SECRET_KEY ?? "";
  if (!dbUrl) throw new Error("SEED_DATABASE_URL (the migration administrator) is required.");
  if (!base) throw new Error("NEXT_PUBLIC_SUPABASE_URL is required.");
  if (apply && process.env.CONFIRM_CHUNK_PURGE !== "YES") throw new Error("Set CONFIRM_CHUNK_PURGE=YES after reviewing the dry run.");
  const local = /(localhost|127\.0\.0\.1)/i.test(dbUrl);
  const caFile = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "certs", "supabase-root-ca.crt");
  const db = new pg.Client({ connectionString: dbUrl, application_name: "rebatehq-chunk-cleanup",
    ssl: local ? false : { rejectUnauthorized: true, ...(existsSync(caFile) ? { ca: readFileSync(caFile, "utf8") } : {}) } });
  await db.connect();
  try {
    const groups = byWorkspace((await db.query<{ name: string }>(ORPHANS_SQL, [BUCKET])).rows.map(r => r.name));
    const summary = [...groups].map(([tenant, names]) => ({ tenant, chunks: names.length }));
    if (!apply || !groups.size) { process.stdout.write(JSON.stringify({ dryRun: !apply, compactedChunks: summary }, null, 2) + "\n"); return; }
    for (const [tenant, names] of groups) for (const part of batches(names)) {
      const { url, init } = deleteRequest(base, key, tenant, part);
      const res = await fetch(url, { ...init, signal: AbortSignal.timeout(60_000) });
      if (!res.ok) throw new Error(`Storage refused the delete for ${tenant} (status ${res.status}).`);
    }
    process.stdout.write(JSON.stringify({ deleted: summary }, null, 2) + "\n");
  } finally { await db.end(); }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch(error => { console.error(JSON.stringify({ event: "chunk_cleanup.failed", message: error instanceof Error ? error.message : "unknown" })); process.exit(1); });
}
