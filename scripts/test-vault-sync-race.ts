// Sharing programme PR 4.1 (23 Dec 2026): one person's vault saved from two computers at the same moment. PGlite runs one connection, so
// this needs a real Postgres with every migration applied (TEST_DATABASE_URL; CI runs it after the pgTAP suite). Each request is what the
// app's routes will do: one transaction, the app role, the signed actor. Pieces are rows in storage.objects, made by the operator.
//   1. Two first copies at once, 20 rounds: exactly one becomes copy 1, and the other computer is told that a newer copy exists.
//   2. A long run of both computers saving whenever they can: every number is used once, and three copies are left.
//   3. A computer loses its approval while the other one saves, 20 rounds: the next copy never uses a share the lost computer knew.
//   4. The person is removed while one computer finishes a copy and the other starts one, 40 rounds (a first copy and a later one): the
//      removal always succeeds, and nothing of the person is left.
import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { bindDevice, newSecret } from "../lib/vault-sync/device";
import { Client } from "pg";
import { setRequestIdentity } from "../lib/request-identity";
import { BUCKET, KEPT_COPIES, piecePath } from "../lib/vault-sync/limits";

const url = process.env.TEST_DATABASE_URL;
if (!url) throw new Error("Set TEST_DATABASE_URL to a Postgres database with every migration applied.");
type Answer<T> = T | "moved" | "refused";
type Computer = { db: Client; tenant: string; user: string; device: string; session: string };

async function as<T>(c: Computer, sql: string, args: unknown[]): Promise<Answer<T>> {
  await c.db.query("BEGIN");
  try {
    await c.db.query("SET LOCAL ROLE rebatehq_app");
    await c.db.query("SELECT set_config('request.jwt.claim.sub',$1::text,true),set_config('request.jwt.claims',$2::text,true)", [c.user, JSON.stringify({ sub: c.user, role: "authenticated" })]);
    await setRequestIdentity(c.db, c.user, c.user);
    const v = (await c.db.query(sql, args)).rows[0].v as T; await c.db.query("COMMIT"); return v;
  } catch (e) { await c.db.query("ROLLBACK"); const code = (e as { code?: string }).code; if (code === "40001") return "moved"; if (code === "42501") return "refused"; throw e; }
}
const begin = (c: Computer, expected: number) => as<string>(c, "SELECT public.vault_sync_begin($1::uuid,$2::uuid,$3::uuid,$4::bigint,1,100) AS v", [c.tenant, c.device, c.session, expected]);
const advance = async (c: Computer, upload: string, expected: number) => { const v = await as<string>(c, "SELECT public.vault_sync_advance($1::uuid,$2::uuid,$3::uuid,$4::uuid,$5::bigint,$6::bytea)::text AS v", [c.tenant, c.device, c.session, upload, expected, randomBytes(32)]); return v === "moved" || v === "refused" ? v : Number(v); };
const head = async (c: Computer) => Number((await as<string | null>(c, "SELECT max(sequence)::text AS v FROM public.vault_sync_head", [])) ?? 0);
const share = (c: Computer, version: string) => as<Buffer>(c, "SELECT public.vault_sync_share_for($1::uuid,$2::uuid,$3::uuid,$4::uuid) AS v", [c.tenant, c.device, c.session, version]);

async function main() {
  const clients = await Promise.all(Array.from({ length: 3 }, async () => { const c = new Client({ connectionString: url }); await c.connect(); return c; })), [admin, one, two] = clients;
  const piece = (c: Computer, upload: string) => admin.query("INSERT INTO storage.objects(bucket_id,name,metadata) VALUES($1,$2,'{\"size\":100}'::jsonb)", [BUCKET, piecePath(c.tenant, c.user, upload, 0)]);
  const approve = async (tenant: string, user: string) => { const id = randomUUID(); await admin.query("INSERT INTO licence_device(id,tenant_id,user_id,status) VALUES($1,$2,$3,'pending')", [id, tenant, user]); await admin.query("UPDATE licence_device SET status='active' WHERE id=$1", [id]); return id; };
  const person = async (): Promise<[Computer, Computer]> => {
    const user = randomUUID(), tenant = randomUUID();
    await admin.query("INSERT INTO auth.users(id,email,email_confirmed_at) VALUES($1,$2,now())", [user, user + "@race.test"]); await admin.query("INSERT INTO tenant(tenant_id,name) VALUES($1,'Vault copy race')", [tenant]);
    await admin.query("INSERT INTO membership(tenant_id,user_id,email,role) VALUES($1,$2,$3,'owner')", [tenant, user, user + "@race.test"]); await admin.query("INSERT INTO workspace_licence(tenant_id,tier,valid_until) VALUES($1,'professional',now()+interval '1 day')", [tenant]);
    await admin.query("INSERT INTO licence_seat(tenant_id,user_id) VALUES($1,$2)", [tenant, user]);
    const computers = [{ db: one, tenant, user, device: await approve(tenant, user), session: randomUUID() }, { db: two, tenant, user, device: await approve(tenant, user), session: randomUUID() }] as [Computer, Computer];
    for (const c of computers) {
      await admin.query("INSERT INTO auth.sessions(id,user_id,created_at,updated_at) VALUES($1,$2,now(),now())", [c.session, user]); await c.db.query("BEGIN"); await c.db.query("SET LOCAL ROLE rebatehq_app");
      await c.db.query("SELECT set_config('request.jwt.claim.sub',$1::text,true),set_config('request.jwt.claims',$2::text,true)", [user, JSON.stringify({ sub: user, role: "authenticated" })]); await setRequestIdentity(c.db, user, user);
      assert.equal(await bindDevice(c.db as never, { tenantId: tenant, userId: user, deviceId: c.device, sessionId: c.session }, newSecret()), true, "a sign-in tied to its computer"); await c.db.query("COMMIT");
    }
    return computers;
  };
  try {
    for (let round = 1; round <= 20; round++) {
      const pair = await person(), uploads = await Promise.all(pair.map(c => begin(c, 0))); assert.ok(uploads.every(u => /^[0-9a-f-]{36}$/.test(u)), String(uploads)); await Promise.all(pair.map((c, i) => piece(c, uploads[i])));
      const results = await Promise.all(pair.map((c, i) => advance(c, uploads[i], 0))); assert.deepEqual([...results].map(String).sort(), ["1", "moved"], `round ${round}`);
    }
    process.stdout.write("PASS two first copies at once: 20 of 20 rounds kept exactly one.\n");

    const pair = await person(), numbers: number[] = [];
    await Promise.all(pair.map(async c => { for (let i = 0; i < 25; i++) { const seen = await head(c), u = await begin(c, seen); if (u === "moved") continue; assert.notEqual(u, "refused"); await piece(c, u); const n = await advance(c, u, seen); if (n !== "moved") { assert.notEqual(n, "refused"); numbers.push(n as number); } } }));
    numbers.sort((a, b) => a - b); assert.ok(numbers.length >= 25, String(numbers.length)); assert.deepEqual(numbers, numbers.map((_, i) => i + 1), "every number once, with no gap"); assert.equal(await head(pair[0]), numbers.length);
    const kept = (await admin.query("SELECT sequence::int AS n FROM vault_sync_version WHERE user_id=$1 AND state='saved' ORDER BY sequence", [pair[0].user])).rows.map(r => r.n); assert.deepEqual(kept, numbers.slice(-KEPT_COPIES));
    process.stdout.write(`PASS both computers saving: ${numbers.length} copies, each number once, the newest ${KEPT_COPIES} kept.\n`);

    for (let round = 1; round <= 20; round++) {
      const [mine, lost] = await person(), first = await begin(lost, 0) as string; await piece(lost, first); assert.equal(await advance(lost, first, 0), 1); const known = (await share(lost, first)) as Buffer;
      const [, u] = await Promise.all([admin.query("UPDATE licence_device SET status='revoked' WHERE id=$1", [lost.device]), begin(mine, 1)]);
      // Whichever came first, a copy that is saved after the computer was lost has a share it never had.
      let saved: Answer<number> = "moved", version = u as string; await piece(mine, version); saved = await advance(mine, version, 1);
      if (saved === "moved") { version = await begin(mine, 1) as string; await piece(mine, version); saved = await advance(mine, version, 1); }
      assert.equal(saved, 2, `round ${round}`); assert.notDeepEqual(await share(mine, version), known, `round ${round}: the lost computer knows the share of the new copy`);
      assert.equal(await share(lost, version), "refused");
    }
    process.stdout.write("PASS a computer lost while the other one saves: 20 of 20 rounds used a new share.\n");

    let savedFirst = 0, refusedFirst = 0;
    for (let round = 0; round < 40; round++) {
      const [mine, other] = await person(), later = round % 2 === 1, wait = (ms: number) => new Promise(r => setTimeout(r, ms));
      // The last Owner cannot be removed, so there is a second one.
      const second = randomUUID(); await admin.query("INSERT INTO auth.users(id,email,email_confirmed_at) VALUES($1,$2,now())", [second, second + "@race.test"]); await admin.query("INSERT INTO membership(tenant_id,user_id,email,role) VALUES($1,$2,$3,'owner')", [mine.tenant, second, second + "@race.test"]);
      if (later) { const u = await begin(mine, 0) as string; await piece(mine, u); assert.equal(await advance(mine, u, 0), 1); }
      const seen = later ? 1 : 0, u = await begin(mine, seen) as string; await piece(mine, u);
      const [, finished, started] = await Promise.all([wait(round % 4).then(() => admin.query("UPDATE membership SET status='suspended' WHERE tenant_id=$1 AND user_id=$2", [mine.tenant, mine.user])), advance(mine, u, seen), wait(round % 3).then(() => begin(other, seen))]);
      assert.ok(finished === seen + 1 || finished === "refused", `round ${round}: ${finished}`); assert.ok(started === "refused" || started === "moved" || /^[0-9a-f-]{36}$/.test(started), `round ${round}: ${started}`); if (finished === "refused") refusedFirst++; else savedFirst++;
      const left = (await admin.query("SELECT (SELECT count(*) FROM vault_sync_share WHERE user_id=$1)::int AS share,(SELECT count(*) FROM vault_sync_head WHERE user_id=$1)::int AS head,(SELECT count(*) FROM vault_sync_version WHERE user_id=$1)::int AS version,(SELECT count(*) FROM vault_sync_session WHERE user_id=$1)::int AS session", [mine.user])).rows[0];
      assert.deepEqual(left, { share: 0, head: 0, version: 0, session: 0 }, `round ${round}: something of a removed person is left`);
    }
    process.stdout.write(`PASS a person removed while saving: 40 of 40 removals succeeded and left nothing (${savedFirst} after the copy was saved, ${refusedFirst} before).\n`);
  } finally { await Promise.all(clients.map(c => c.end())); }
}
main().catch(error => { process.stderr.write(`FAIL: ${error instanceof Error ? error.message : String(error)}\n`); process.exitCode = 1; });
