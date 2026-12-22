// Stress test of 17 Dec 2026, Phase 2b: S24 (a used invitation link ended on a login error, and one person could register
// 60 pending devices in 10 minutes) and S25 (signed-out /home, /setup and /account answered 200, then refreshed to /login).
// The CI vault gate checks the real redirect against the running app (signedOutRedirect).
import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { NextRequest } from "next/server";
import { testDatabase } from "./helpers/database";
import { testIdentity } from "./helpers/signed-context";
import { workspaceAssertion } from "../lib/licence-server";
import { generateKeys } from "../scripts/control-plane-keys.mjs";
import { LICENCE_REASONS, MAX_PENDING_DEVICES, licenceReasonCode } from "../lib/licence-reasons";
import { inviteRefused } from "../lib/auth-forward";
import { proxy, signedInPage } from "../proxy";
import { msg, plainText } from "../lib/i18n/core";

test("S24: a person may have at most five new devices waiting; the sixth is not registered and says why", async () => {
  const db = await testDatabase(), keys = generateKeys(), prior = process.env.LICENCE_SIGNING_KEY;
  process.env.LICENCE_SIGNING_KEY = keys.LICENCE_SIGNING_KEY;
  try {
    const u = randomUUID(), t = randomUUID();
    await db.exec("BEGIN");
    await db.query("INSERT INTO auth.users(id,email) VALUES($1,$2)", [u, u + "@example.test"]);
    await db.query("INSERT INTO tenant(tenant_id,name) VALUES($1,'pending devices')", [t]);
    await db.query("INSERT INTO membership(tenant_id,user_id,email,role) VALUES($1,$2,$3,'owner')", [t, u, u + "@example.test"]);
    await db.query("INSERT INTO workspace_licence(tenant_id,tier,valid_until) VALUES($1,'professional',now()+interval '2 days')", [t]);
    await db.query("INSERT INTO licence_seat(tenant_id,user_id) VALUES($1,$2)", [t, u]);
    await db.exec("SET LOCAL ROLE rebatehq_app"); await testIdentity(db, u);
    const ctx = { userId: u, tenantId: t } as never, claim = async (device: string) => JSON.parse((await workspaceAssertion(db, ctx, device)).payload);
    const first = randomUUID();
    assert.equal((await claim(first)).state, "active", "the Owner's first device is approved by itself");
    const waiting = Array.from({ length: MAX_PENDING_DEVICES }, () => randomUUID());
    for (const device of waiting) {
      const c = await claim(device);
      assert.equal(c.state, "readonly"); assert.equal(licenceReasonCode(c.reason), "devicePending");
    }
    const count = async () => Number((await db.query("SELECT count(*)::int AS n FROM licence_device WHERE tenant_id=$1 AND status='pending'", [t])).rows[0].n);
    assert.equal(await count(), MAX_PENDING_DEVICES);
    const sixth = randomUUID(), refused = await claim(sixth);
    assert.equal(refused.state, "readonly");
    assert.equal(refused.reason, LICENCE_REASONS.tooManyPending);
    assert.equal(licenceReasonCode(refused.reason), "tooManyPending");
    assert.equal((await db.query("SELECT 1 FROM licence_device WHERE id=$1", [sixth])).rowCount, 0, "the sixth device was registered");
    // A device already waiting still checks in as waiting, and the approved one stays active.
    assert.equal(licenceReasonCode((await claim(waiting[0])).reason), "devicePending");
    assert.equal((await claim(first)).state, "active");
    // Once the Owner removes one, a new device can register again.
    await db.query("UPDATE licence_device SET status='revoked' WHERE id=$1::uuid", [waiting[0]]);
    assert.equal(licenceReasonCode((await claim(sixth)).reason), "devicePending");
    assert.equal(await count(), MAX_PENDING_DEVICES);
    await db.exec("ROLLBACK");
  } finally { if (prior === undefined) delete process.env.LICENCE_SIGNING_KEY; else process.env.LICENCE_SIGNING_KEY = prior; await db.close(); }
});

test("S24: the too-many-devices reason is shown in each language, and a refused invitation is told apart from other errors", () => {
  assert.match(plainText(msg("licence.reason.tooManyPending")), /already have 5 devices waiting/);
  assert.ok(inviteRefused({ code: "42501", message: "invalid invitation" }));
  for (const other of [{ code: "23505" }, new Error("timeout"), null, undefined, "42501"]) assert.equal(inviteRefused(other), false);
});

test("S25: the pages that need a signed-in person", () => {
  for (const p of ["/home", "/setup", "/invite/other-workspace", "/account", "/account/users", "/account/licence"]) assert.ok(signedInPage(p), p);
  for (const p of ["/", "/login", "/walkthrough", "/invite/abc", "/auth/callback", "/api/health", "/homework", "/accounting", "/lab/vault"]) assert.equal(signedInPage(p), false, p);
});

test("S25: with no session the proxy redirects an app page to /login with a 307 and leaves other pages alone", async () => {
  const saved = { url: process.env.NEXT_PUBLIC_SUPABASE_URL, key: process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY };
  // An address that is never contacted: with no auth cookie the session is read as absent without a request.
  process.env.NEXT_PUBLIC_SUPABASE_URL = "http://127.0.0.1:9"; process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY = "sb_publishable_test";
  try {
    for (const p of ["/home", "/setup", "/account/users"]) {
      const res = await proxy(new NextRequest("https://app.example" + p));
      assert.equal(res.status, 307, p);
      assert.equal(new URL(res.headers.get("location") ?? "", "http://x.test").pathname, "/login", p);
      assert.equal(res.headers.get("cache-control"), "no-store");
    }
    for (const p of ["/login", "/walkthrough", "/invite/abc"]) {
      const res = await proxy(new NextRequest("https://app.example" + p));
      assert.notEqual(res.status, 307, p);
      assert.ok(res.headers.get("content-security-policy"), `${p} lost its security headers`);
    }
  } finally {
    if (saved.url === undefined) delete process.env.NEXT_PUBLIC_SUPABASE_URL; else process.env.NEXT_PUBLIC_SUPABASE_URL = saved.url;
    if (saved.key === undefined) delete process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY; else process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY = saved.key;
  }
});
