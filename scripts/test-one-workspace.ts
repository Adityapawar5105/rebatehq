// Sharing programme PR 2.1 (22 Dec 2026): one live workspace per account, with requests at the same moment. PGlite runs one
// connection, so this needs a real Postgres with every migration applied (TEST_DATABASE_URL; CI runs it after the pgTAP suite).
// Each request does what POST /api/tenants or the sign-in callback does: one transaction, the app role, the signed actor.
//   1. Ordered: a second request waits for the first one's transaction, then is refused.
//   2. Twenty requests for one person start together, 10 rounds: exactly one workspace each time.
//   3. Creating a workspace against accepting an invitation, 25 rounds: exactly one of the two.
import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { Client } from "pg";
import { setRequestIdentity } from "../lib/request-identity";
import { hasLiveWorkspace } from "../lib/team-admin";
import { inAnotherWorkspace } from "../lib/auth-forward";

const url = process.env.TEST_DATABASE_URL;
if (!url) throw new Error("Set TEST_DATABASE_URL to a Postgres database with every migration applied.");
type Work = (db: Client, person: string) => Promise<unknown>;
const create: Work = async (db, person) => { if (await hasLiveWorkspace(db as never, person)) return "refused"; await db.query("SELECT public.create_tenant_with_owner('One workspace race')"); };
const accept = (token: string): Work => db => db.query("SELECT public.accept_tenant_invite($1)", [token]);

async function begin(db: Client, person: string) {
  await db.query("BEGIN"); await db.query("SET LOCAL ROLE rebatehq_app");
  await db.query("SELECT set_config('request.jwt.claim.sub',$1::text,true),set_config('request.jwt.claims',$2::text,true)", [person, JSON.stringify({ sub: person, role: "authenticated" })]);
  await setRequestIdentity(db, person, person);
}
async function request(db: Client, person: string, work: Work): Promise<"done" | "refused"> {
  await begin(db, person);
  try { const early = await work(db, person) === "refused"; await db.query("COMMIT"); return early ? "refused" : "done"; }
  catch (e) { await db.query("ROLLBACK"); if (inAnotherWorkspace(e)) return "refused"; throw e; }
}
async function person(admin: Client) { const id = randomUUID(); await admin.query("INSERT INTO auth.users(id,email,email_confirmed_at) VALUES($1,$2,now())", [id, id + "@race.test"]); return id; }
const live = async (admin: Client, id: string) => Number((await admin.query("SELECT count(*)::int AS n FROM membership m JOIN tenant t USING(tenant_id) WHERE m.user_id=$1 AND m.status='active' AND t.deleted_at IS NULL", [id])).rows[0].n);
async function invited(admin: Client, id: string) {
  const owner = await person(admin), tenant = randomUUID(), token = randomUUID();
  await admin.query("INSERT INTO tenant(tenant_id,name) VALUES($1,'Inviting workspace')", [tenant]); await admin.query("INSERT INTO membership(tenant_id,user_id,email,role) VALUES($1,$2,$3,'owner')", [tenant, owner, owner + "@race.test"]);
  await admin.query("INSERT INTO workspace_licence(tenant_id,tier,valid_until) VALUES($1,'professional',now()+interval '1 day')", [tenant]);
  await admin.query("INSERT INTO invite(tenant_id,email,role,token_hash,invited_by,expires_at) VALUES($1,$2,'rep',$3,$4,now()+interval '1 day')", [tenant, id + "@race.test", createHash("sha256").update(token).digest("hex"), owner]);
  return token;
}

async function main() {
  const clients = await Promise.all(Array.from({ length: 21 }, async () => { const c = new Client({ connectionString: url }); await c.connect(); return c; })), [admin, ...many] = clients;
  try {
    const one = await person(admin); await begin(many[0], one); await create(many[0], one); let settled = false;
    const second = request(many[1], one, create).finally(() => { settled = true; }); await new Promise(r => setTimeout(r, 400)); assert.equal(settled, false, "the second request must wait for the first");
    await many[0].query("COMMIT"); assert.equal(await second, "refused"); assert.equal(await live(admin, one), 1);
    process.stdout.write("PASS ordered: the second request waited, then was refused.\n");
    for (let round = 1; round <= 10; round++) {
      const who = await person(admin), results = await Promise.all(many.map(db => request(db, who, create)));
      assert.equal(results.filter(r => r === "done").length, 1, `round ${round}: exactly one request succeeds`); assert.equal(await live(admin, who), 1, `round ${round}: exactly one workspace`);
    }
    process.stdout.write("PASS twenty at once: 10 of 10 rounds ended with exactly one workspace.\n");
    for (let round = 1; round <= 25; round++) {
      const who = await person(admin), token = await invited(admin, who), results = await Promise.all([request(many[0], who, create), request(many[1], who, accept(token))]);
      assert.deepEqual([...results].sort(), ["done", "refused"], `round ${round}: one of the two succeeds`); assert.equal(await live(admin, who), 1, `round ${round}: one workspace`);
    }
    process.stdout.write("PASS create against accept: 25 of 25 rounds ended with exactly one workspace.\n");
  } finally { await Promise.all(clients.map(c => c.end())); }
}
main().catch(error => { process.stderr.write(`FAIL: ${error instanceof Error ? error.message : String(error)}\n`); process.exitCode = 1; });
