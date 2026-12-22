import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { extractCode, extractMagicLink, localDatabaseUrl, localUrl, onBase } from "../scripts/vault-test-auth.mjs";
test("local Auth mail parsing accepts both loopback aliases and rejects external verify links", () => {
  const auth = new URL("http://127.0.0.1:54321");
  assert.equal(extractMagicLink({ HTML: '<a href="http://localhost:54321/auth/v1/verify?token=synthetic&amp;type=magiclink">Continue</a>' }, auth), "http://localhost:54321/auth/v1/verify?token=synthetic&type=magiclink");
  assert.equal(extractMagicLink({ Text: "https://example.test/auth/v1/verify?token=synthetic" }, auth), null);
  assert.equal(extractMagicLink({ HTML: '<a href="http://localhost:3000/auth/callback?token_hash=synthetic&amp;type=email&amp;next=http://localhost:3000/auth/callback?invite=x">Sign in</a>' }, auth), "http://localhost:3000/auth/callback?token_hash=synthetic&type=email&next=http://localhost:3000/auth/callback?invite=x");
  assert.equal(extractMagicLink({ Text: "https://evil.example/auth/callback?token_hash=synthetic" }, auth), null);
  assert.equal(extractMagicLink({ Text: "http://localhost:9999/auth/v1/verify?token=synthetic" }, auth), null);
  assert.throws(() => localUrl("https://example.test", "App"));
});
test("local database URLs accept loopback Postgres and reject web or external hosts (CI #79 regression)", () => {
  // The authenticated relay gate passed the postgresql:// seed URL to the web-only localUrl check.
  assert.equal(localDatabaseUrl("postgresql://postgres:postgres@127.0.0.1:54322/postgres", "DB").port, "54322");
  assert.equal(localDatabaseUrl("postgres://u:p@localhost:5432/db", "DB").hostname, "localhost");
  assert.throws(() => localDatabaseUrl("postgresql://postgres:postgres@db.example.test:5432/postgres", "DB"), /disposable local stack/);
  assert.throws(() => localDatabaseUrl("http://127.0.0.1:54322", "DB"), /Postgres connection string/);
  assert.throws(() => localDatabaseUrl(undefined, "DB"), /required/);
  assert.throws(() => localUrl("postgresql://postgres:postgres@127.0.0.1:54322/postgres", "App"), "web URLs stay http/https only");
});
test('CI Auth workspace bootstrap uses the production signed context on PGlite twice',async()=>{
 const {testDatabase}=await import('./helpers/database');const {installTestIdentityKey}=await import('./helpers/signed-context');
 const {createPrivacyWorkspace}=await import('../scripts/vault-test-auth.mjs');const db=await testDatabase();const prior=process.env.ACTOR_SIGNING_SECRET;
 try{process.env.ACTOR_SIGNING_SECRET=await installTestIdentityKey(db);
 for(let i=0;i<2;i++){const id=randomUUID();await db.query('INSERT INTO auth.users VALUES($1,$2,now())',[id,id+'@example.test']);const tenant=await createPrivacyWorkspace(db,id);assert.ok(tenant);assert.equal((await db.query("SELECT to_regclass('public.quote') IS NULL AND to_regclass('public.rebate_agreement') IS NULL AND to_regclass('public.alert') IS NULL AS gone")).rows[0].gone,true,'8R: no server business table remains for a new workspace to fill');}
 }finally{if(prior===undefined)delete process.env.ACTOR_SIGNING_SECRET;else process.env.ACTOR_SIGNING_SECRET=prior;await db.close();}
});

test("the gate reads the code from the email's HTML or from a mail server's own text, and opens the link on its own address", () => {
  const html = readFileSync("supabase/templates/sign-in.html", "utf8").replace("{{ .Token }}", "012345");
  assert.equal(extractCode({ HTML: html, Text: "" }), "012345"); assert.equal(extractCode({ body: { html } }), "012345");
  assert.equal(extractCode({ Text: "Your sign-in code is *012345*\n\nType it" }), "012345"); assert.equal(extractCode({ body: { text: "Your sign-in code is 012345" } }), "012345");
  assert.equal(extractCode({ Text: "Your sign-in code is 0123456" }), null); assert.equal(extractCode({ HTML: "<p>Hello</p>" }), null);
  assert.equal(onBase("http://localhost:3000/auth/callback?token_hash=x&type=email", "http://127.0.0.1:3001"), "http://127.0.0.1:3001/auth/callback?token_hash=x&type=email");
  assert.equal(onBase("http://localhost:54321/auth/v1/verify?token=x", "http://127.0.0.1:3001"), "http://localhost:54321/auth/v1/verify?token=x");
});
