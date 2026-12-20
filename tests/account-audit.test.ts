import test from "node:test";
import assert from "node:assert/strict";
import { PGlite } from "@electric-sql/pglite";
import { accountAuditQuery } from "../lib/account-audit";

test("Account audit filters before limiting and never joins another workspace", async () => {
  const db = new PGlite();
  try {
    await db.exec(`
      CREATE TABLE membership(tenant_id text,user_id text,email text);
      CREATE TABLE audit_log(id int, tenant_id text,actor_id text,action text,entity_type text,entity_id text,created_at timestamptz);
      INSERT INTO membership VALUES ('a','u','local@example.test'),('b','u','other@example.test');
      INSERT INTO audit_log VALUES
        (1,'a','u','membership.removed','membership','1','2026-12-01 23:59:59+00'),
        (2,'a','u','membership.removed','membership','2','2026-12-02 00:00:00+00'),
        (3,'b','u','membership.removed','membership','3','2026-12-01 23:59:59+00'),
        (4,'a','u','membershipXremoved','membership','4','2026-12-01 23:59:59+00'),
        (5,'a','v','membership.removed','membership','5','2026-12-01 23:59:59+00'),
        (6,'a','u','membership.added','membership','6','2026-12-01 23:59:59+00');
    `);
    const args = ["a","u","REMOVE","2026-12-01","2026-12-01",1];
    const {rows} = await db.query<{id:number;actor_email:string | null}>(accountAuditQuery(true),args);
    assert.deepEqual(rows.map(r => [r.id,r.actor_email]), [[1,"local@example.test"]]);
    const limited = await db.query<{id:number}>(accountAuditQuery(false),args);
    assert.equal(limited.rows[0].id,1);
    assert.ok(!("actor_email" in limited.rows[0]));
  } finally { await db.close(); }
});
