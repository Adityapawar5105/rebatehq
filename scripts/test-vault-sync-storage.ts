// Sharing programme PR 4.1 (23 Dec 2026): vault copies through the real Supabase Storage service, as the app will use it: a person signed in
// by the code from the email, and nothing but their own token. The rules are tested in SQL elsewhere; this shows that Storage applies them,
// that it records the size of a piece (vault_sync_advance counts on it), and that a person's own computer can delete a replaced copy.
// Only against the disposable local stack (CI, after the pgTAP suite). No admin key is used, and no token or code is printed.
import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import pg from "pg";
import { setRequestIdentity } from "../lib/request-identity";
import { bindDevice, newSecret } from "../lib/vault-sync/device";
import { BUCKET, KEPT_COPIES, PIECE_BYTES, PIECE_STORED, piecePath, piecesOf } from "../lib/vault-sync/limits";
import { createPrivacyWorkspace, emailCode, localDatabaseUrl, localUrl, seedPrivacyLicence } from "./vault-test-auth.mjs";

const need = (name: string) => { const v = process.env[name]; assert.ok(v, `${name} is required`); return v; };
const base = localUrl(need("NEXT_PUBLIC_SUPABASE_URL"), "Supabase"), mail = localUrl(need("VAULT_MAIL_URL"), "Mail"), key = need("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY");
for (const name of ["APP_DATABASE_URL", "SEED_DATABASE_URL"]) localDatabaseUrl(need(name), name);
type Person = { user: string; token: string; tenant: string; device: string; session: string };
const SIZE = piecesOf(PIECE_BYTES + 5);

async function main() {
  const app = new pg.Client({ connectionString: process.env.APP_DATABASE_URL }), admin = new pg.Client({ connectionString: process.env.SEED_DATABASE_URL });
  await app.connect(); await admin.connect();
  const json = async (path: string, body: unknown) => { const r = await fetch(new URL(path, base), { method: "POST", headers: { apikey: key, "content-type": "application/json" }, body: JSON.stringify(body), signal: AbortSignal.timeout(20_000) }); assert.ok(r.ok, `${path} answered ${r.status}`); return r.json(); };
  const signIn = async (tenant?: string): Promise<Person> => {
    const email = `vault-copy-${randomUUID()}@example.test`, device = randomUUID(); await json("/auth/v1/otp", { email, create_user: true });
    const session = await json("/auth/v1/verify", { type: "email", email, token: await emailCode(mail, email, base) }); assert.ok(session.access_token && session.user?.id, "no session");
    const id = tenant ?? await createPrivacyWorkspace(app, session.user.id); await seedPrivacyLicence(admin, id, session.user.id, email, { deviceId: device, ...(tenant ? { tenantId: tenant, role: "owner" } : {}) });
    // The session's own id, as the server and Storage read it from the signed token.
    const p: Person = { user: session.user.id, token: session.access_token, tenant: id, device, session: JSON.parse(Buffer.from(session.access_token.split(".")[1], "base64url").toString()).session_id };
    assert.equal(await tie(p, newSecret()), true, "the sign-in is tied to its computer"); return p;
  };
  const identity = async (p: Person) => { await app.query("SET LOCAL ROLE rebatehq_app"); await app.query("SELECT set_config('request.jwt.claim.sub',$1::text,true),set_config('request.jwt.claims',$2::text,true)", [p.user, JSON.stringify({ sub: p.user, role: "authenticated" })]); await setRequestIdentity(app, p.user, p.user); };
  const sql = async (p: Person, text: string, args: unknown[]) => {
    await app.query("BEGIN");
    try { await identity(p); const v = (await app.query(text, args)).rows[0].v; await app.query("COMMIT"); return v; }
    catch (e) { await app.query("ROLLBACK"); throw e; }
  };
  const tie = async (p: Person, secret: string) => { await app.query("BEGIN"); try { await identity(p); const ok = await bindDevice(app as never, { tenantId: p.tenant, userId: p.user, deviceId: p.device, sessionId: p.session }, secret); await app.query("COMMIT"); return ok; } catch (e) { await app.query("ROLLBACK"); throw e; } };
  const begin = (p: Person, expected: number) => sql(p, "SELECT public.vault_sync_begin($1::uuid,$2::uuid,$3::uuid,$4::bigint,$5::int,$6::bigint) AS v", [p.tenant, p.device, p.session, expected, SIZE.chunks, SIZE.stored]) as Promise<string>;
  const advance = async (p: Person, upload: string, expected: number) => Number(await sql(p, "SELECT public.vault_sync_advance($1::uuid,$2::uuid,$3::uuid,$4::uuid,$5::bigint,$6::bytea) AS v", [p.tenant, p.device, p.session, upload, expected, randomBytes(32)]));
  const tidy = async (p: Person) => Number(await sql(p, "SELECT public.vault_sync_tidy($1::uuid,$2::uuid,$3::uuid) AS v", [p.tenant, p.device, p.session]));
  const call = (p: Person | null, method: string, path: string, body?: BodyInit, extra: Record<string, string> = {}) => fetch(new URL("/storage/v1/object/" + path, base), { method, body, headers: { apikey: key, ...(p ? { authorization: "Bearer " + p.token } : {}), ...extra }, signal: AbortSignal.timeout(30_000) });
  const put = async (p: Person, name: string, bytes: Uint8Array<ArrayBuffer>, extra: Record<string, string> = {}) => { const r = await call(p, "POST", `${BUCKET}/${name}`, new Blob([bytes]), { "content-type": "application/octet-stream", ...extra }); await r.arrayBuffer(); return r.ok; };
  const get = async (p: Person | null, name: string) => { const r = await call(p, "GET", `${p ? "authenticated" : "public"}/${BUCKET}/${name}`), b = Buffer.from(await r.arrayBuffer()); return r.ok ? b : null; };
  const remove = async (p: Person, names: string[]) => { const r = await call(p, "DELETE", BUCKET, JSON.stringify({ prefixes: names }), { "content-type": "application/json" }); const gone = await r.json(); return r.ok && Array.isArray(gone) ? gone.length : 0; };
  const stored = async (upload: string) => Number((await admin.query("SELECT count(*) AS n FROM storage.objects WHERE bucket_id=$1 AND split_part(name,'/',3)=$2", [BUCKET, upload])).rows[0].n);
  const bytes = (n: number) => new Uint8Array(randomBytes(n)), pieces = [bytes(PIECE_STORED), bytes(SIZE.stored - PIECE_STORED)];
  const names = (p: Person, upload: string) => pieces.map((_, n) => piecePath(p.tenant, p.user, upload, n));
  try {
    const me = await signIn(), colleague = await signIn(me.tenant);
    const first = await begin(me, 0), mine = names(me, first);
    assert.equal(await put(me, piecePath(me.tenant, me.user, randomUUID(), 0), pieces[1]), false, "a piece without an upload"); assert.equal(await put(me, piecePath(me.tenant, me.user, first, 2), pieces[1]), false, "more pieces than announced");
    assert.equal(await put(colleague, mine[0], pieces[0]), false, "a piece in a colleague's copy"); assert.equal(await put(me, mine[0], bytes(PIECE_STORED + 1)), false, "a piece over the limit"); assert.equal(await put(me, mine[0], pieces[0], { "content-type": "text/html" }), false, "another kind of file");
    assert.equal(await stored(first), 0, "nothing refused was stored");
    assert.equal(await put(me, mine[0], pieces[0]), true); await assert.rejects(advance(me, first, 0), (e: { code?: string }) => e.code === "55000", "a copy with a piece missing");
    assert.equal(await put(me, mine[1], pieces[1]), true); assert.equal(await put(me, mine[0], pieces[0]), false, "a piece twice"); assert.equal(await put(me, mine[0], bytes(PIECE_STORED), { "x-upsert": "true" }), false, "a piece replaced");
    assert.equal(await advance(me, first, 0), 1, "Storage recorded the size of every piece");
    for (let n = 0; n < pieces.length; n++) assert.ok(Buffer.from(pieces[n]).equals((await get(me, mine[n]))!), "a piece came back changed");
    assert.equal(await get(colleague, mine[0]), null, "a colleague reads the copy"); assert.equal(await get(null, mine[0]), null, "anyone reads the copy");
    process.stdout.write("PASS a copy is uploaded, saved and read back through Storage; every refused piece stayed out.\n");

    // A copy that is kept cannot be deleted by hand; one that was replaced can, by its owner only.
    assert.equal(await remove(me, mine), 0); assert.equal(await stored(first), pieces.length, "a kept copy lost a piece");
    for (let i = 1; i <= KEPT_COPIES; i++) { const u = await begin(me, i); for (const [n, name] of names(me, u).entries()) assert.equal(await put(me, name, pieces[n]), true); assert.equal(await advance(me, u, i), i + 1); }
    assert.equal(await tidy(me), 1, "the pieces of the first copy are still there"); assert.equal(await remove(colleague, mine), 0); assert.equal(await stored(first), pieces.length);
    assert.equal(await remove(me, mine), pieces.length); assert.equal(await stored(first), 0); assert.equal(await tidy(me), 0);
    process.stdout.write("PASS a replaced copy is deleted by its owner's computer, and only that one.\n");

    // The same person with the same valid token: only the computer changed. Storage serves neither a sign-in that is tied to no computer nor one of a removed computer.
    const open = await begin(me, 4), kept = (await sql(me, "SELECT version_id::text AS v FROM public.vault_sync_head", [])) as string, newest = names(me, kept); assert.ok(await get(me, newest[0]));
    const row = (await admin.query("DELETE FROM vault_sync_session WHERE session_id=$1 RETURNING tenant_id,session_id,user_id,device_id", [me.session])).rows[0]; assert.ok(row); assert.equal(await get(me, newest[0]), null, "a sign-in without a computer reads"); assert.equal(await put(me, names(me, open)[0], pieces[0]), false, "and writes");
    await admin.query("INSERT INTO vault_sync_session(tenant_id,session_id,user_id,device_id) VALUES($1,$2,$3,$4)", [row.tenant_id, row.session_id, row.user_id, row.device_id]); assert.ok(await get(me, newest[0]));
    await admin.query("UPDATE licence_device SET status='revoked' WHERE id=$1", [me.device]); assert.equal(await get(me, newest[0]), null, "a removed computer reads"); assert.equal(await put(me, names(me, open)[0], pieces[0]), false, "and writes"); assert.equal(await stored(kept), pieces.length);
    process.stdout.write("PASS the same token gets nothing once its computer is removed or it is tied to none.\n");
  } finally { await app.end(); await admin.end(); }
}
main().catch(error => { process.stderr.write(`FAIL: ${error instanceof Error ? error.message : String(error)}\n`); process.exitCode = 1; });
