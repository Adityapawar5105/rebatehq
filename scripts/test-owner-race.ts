// Stress test S1 (17 Dec 2026): two Owners demoting or removing each other at the same moment left the workspace with no
// Owner (3 of 5 runs). PGlite runs one connection, so this check needs a real Postgres with every migration applied: CI's
// local Supabase database (TEST_DATABASE_URL, after the pgTAP suite) or any Postgres 16 with the same migrations.
// Each request runs as the app does (lib/db.ts): one transaction, the restricted app role, the signed actor context.
//   1. Ordered: the first change holds its transaction open; the second must wait for it, then be refused with 409.
//   2. Free running: both changes start together, 25 times each for demote/demote, remove/remove and demote/remove;
//      every round must end with exactly one success, one 409, no other error, and one active Owner left.
// Fixture rows go in a tenant of their own; the audit log is append-only, so its rows stay.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { Client } from "pg";
import { setRequestIdentity } from "../lib/request-identity";
import { changeRole, removeMember, type AdminContext } from "../lib/team-admin";
import { HttpError } from "../lib/authz";

const url = process.env.TEST_DATABASE_URL;
if (!url) throw new Error("Set TEST_DATABASE_URL to a Postgres database with every migration applied.");
type Change = (db: Client, ctx: AdminContext, target: string) => Promise<unknown>;
const demote: Change = (db, ctx, target) => changeRole(db, ctx, target, "manager");
const remove: Change = (db, ctx, target) => removeMember(db, ctx, target);

async function connect() { const c = new Client({ connectionString: url }); await c.connect(); return c; }
async function workspace(admin: Client) {
  const tenantId = randomUUID(), a = randomUUID(), b = randomUUID();
  await admin.query("BEGIN");
  for (const id of [a, b]) await admin.query("INSERT INTO auth.users(id,email) VALUES($1,$2)", [id, id + "@race.test"]);
  await admin.query("INSERT INTO tenant(tenant_id,name) VALUES($1,'Owner race')", [tenantId]);
  for (const id of [a, b]) await admin.query("INSERT INTO membership(tenant_id,user_id,email,role) VALUES($1,$2,$3,'owner')", [tenantId, id, id + "@race.test"]);
  await admin.query("INSERT INTO workspace_licence(tenant_id,tier,valid_until) VALUES($1,'professional',now()+interval '1 day')", [tenantId]);
  await admin.query("COMMIT");
  return { tenantId, a, b };
}
async function begin(db: Client, tenantId: string, actor: string): Promise<AdminContext> {
  await db.query("BEGIN"); await db.query("SET LOCAL ROLE rebatehq_app");
  await db.query("SELECT set_config('request.jwt.claim.sub',$1::text,true),set_config('request.jwt.claims',$2::text,true)", [actor, JSON.stringify({ sub: actor, role: "authenticated" })]);
  await setRequestIdentity(db, actor, actor);
  return { tenantId, userId: actor, actorId: actor };
}
/** One request as the route runs it: commit on success, roll back and report the HTTP status on a refusal. */
async function request(db: Client, tenantId: string, actor: string, target: string, change: Change): Promise<number> {
  const ctx = await begin(db, tenantId, actor);
  try { await change(db, ctx, target); await db.query("COMMIT"); return 200; }
  catch (e) { await db.query("ROLLBACK"); if (e instanceof HttpError) return e.status; throw e; }
}
const owners = async (admin: Client, tenantId: string) => Number((await admin.query("SELECT count(*)::int AS n FROM membership WHERE tenant_id=$1 AND role='owner' AND status='active'", [tenantId])).rows[0].n);

async function ordered(admin: Client, one: Client, two: Client, first: Change, second: Change, name: string) {
  const w = await workspace(admin);
  const ctx = await begin(one, w.tenantId, w.a);
  await first(one, ctx, w.b); // A's change is made and its transaction left open
  let settled = false;
  const pending = request(two, w.tenantId, w.b, w.a, second).finally(() => { settled = true; });
  await new Promise(r => setTimeout(r, 400));
  assert.equal(settled, false, `${name}: the second change must wait for the first one's lock`);
  await one.query("COMMIT");
  assert.equal(await pending, 409, `${name}: the second change must be refused once the first has committed`);
  assert.equal(await owners(admin, w.tenantId), 1, `${name}: one active Owner must remain`);
  process.stdout.write(`PASS ordered ${name}: the second change waited, then was refused with 409; one Owner remains.\n`);
}

async function free(admin: Client, one: Client, two: Client, first: Change, second: Change, name: string, rounds = 25) {
  for (let i = 0; i < rounds; i++) {
    const w = await workspace(admin);
    const results = await Promise.all([request(one, w.tenantId, w.a, w.b, first), request(two, w.tenantId, w.b, w.a, second)]);
    assert.deepEqual([...results].sort(), [200, 409], `${name} round ${i + 1}: exactly one change succeeds and the other is refused (got ${results.join(", ")})`);
    assert.equal(await owners(admin, w.tenantId), 1, `${name} round ${i + 1}: one active Owner must remain`);
  }
  process.stdout.write(`PASS free running ${name}: ${rounds} of ${rounds} rounds ended with one success, one 409 and one Owner.\n`);
}

async function main() {
  const [admin, one, two] = await Promise.all([connect(), connect(), connect()]);
  try {
    for (const [first, second, name] of [[demote, demote, "demote/demote"], [remove, remove, "remove/remove"], [demote, remove, "demote/remove"], [remove, demote, "remove/demote"]] as const) {
      await ordered(admin, one, two, first, second, name);
      await free(admin, one, two, first, second, name);
    }
  } finally { await Promise.all([admin.end(), one.end(), two.end()]); }
}
main().catch(error => { process.stderr.write(`FAIL: ${error instanceof Error ? error.message : String(error)}\n`); process.exitCode = 1; });
