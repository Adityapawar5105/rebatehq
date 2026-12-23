// Sharing programme PR 4.2 (23 Dec 2026): the vault copy routes in the real app, signed in through the real local Supabase stack. One person, two
// browsers. The first is their approved computer. The second is where they have just signed in as well, and it names the approved computer in
// every request, which is all a changed app could do. CI runs this against a server with VAULT_SYNC_ENABLED=true. No secret is printed.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { chromium } from "@playwright/test";
import { createServerClient } from "@supabase/ssr";
import { emailLink, localUrl, openEmailLink, signInLocal } from "./vault-test-auth.mjs";

const base = localUrl(process.env.VAULT_TEST_URL ?? "http://localhost:3000", "App").origin, authUrl = localUrl(process.env.NEXT_PUBLIC_SUPABASE_URL, "Supabase"), mailUrl = localUrl(process.env.VAULT_MAIL_URL, "Mail"), COOKIE = "rebatehq-device";
const browser = await chromium.launch({ headless: true });
try {
  const mine = await browser.newContext(), page = await mine.newPage(), device = randomUUID(), me = await signInLocal(mine, page, base, { deviceId: device });
  const cookie = async context => (await context.cookies(base)).find(c => c.name === COOKIE), ask = async (context, path, data) => { const r = data ? await context.request.post(base + "/api/vault-sync/" + path, { data }) : await context.request.get(base + "/api/vault-sync/" + path); return { status: r.status(), body: await r.json(), stored: r.headers()["cache-control"] }; };
  const secret = await cookie(mine); assert.ok(secret?.httpOnly && secret.sameSite === "Lax" && /^[\w-]{43}$/.test(secret.value), "the page gave this browser its secret"); assert.ok(!(await page.evaluate(() => document.cookie)).includes(COOKIE), "a script can read it");
  const licence = context => context.request.get(`${base}/api/licence?device=${device}`); assert.equal((await licence(mine)).status(), 200);
  const head = await ask(mine, "head?device=" + device); assert.deepEqual(head, { status: 200, body: { ready: true, sequence: 0, copies: [], replaced: [] }, stored: "no-store" });
  const begun = await ask(mine, "begin", { deviceId: device, expected: 0, chunks: 1, bytes: 100 }); assert.equal(begun.status, 200); const share = await ask(mine, `share?device=${device}&version=${begun.body.version}`); assert.equal(Buffer.from(share.body.share ?? "", "base64").length, 32); assert.equal((await ask(mine, "token?device=" + device)).status, 200);
  assert.equal((await cookie(mine)).value, secret.value, "the licence check keeps the secret"); process.stdout.write("PASS the approved computer proves itself with its next licence check and may use its copies.\n");

  const theirs = await browser.newContext(), other = await theirs.newPage(), supabase = createServerClient(authUrl.href, process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY, { cookies: {
    getAll: async () => (await theirs.cookies(base)).map(({ name, value }) => ({ name, value })),
    setAll: async values => { await theirs.addCookies(values.map(({ name, value, options }) => ({ name, value, url: base, httpOnly: Boolean(options.httpOnly), secure: Boolean(options.secure), sameSite: "Lax" }))); } } });
  const first = await emailLink(mailUrl, me.email, authUrl), request = () => supabase.auth.signInWithOtp({ email: me.email, options: { emailRedirectTo: base + "/auth/callback", shouldCreateUser: false } });
  let sent = await request(); if (sent.error?.status === 429) { await new Promise(r => setTimeout(r, 61_000)); sent = await request(); } assert.ok(!sent.error, "no second email");
  await openEmailLink(other, await emailLink(mailUrl, me.email, authUrl, first), base); await other.waitForURL(url => url.pathname === "/home"); assert.notEqual((await cookie(theirs))?.value, secret.value);
  assert.equal((await licence(theirs)).status(), 200); assert.equal((await ask(theirs, "head?device=" + device)).body.code, "SIGNIN");
  for (const [path, data] of [[`share?device=${device}&version=${begun.body.version}`], ["token?device=" + device], ["begin", { deviceId: device, expected: 0, chunks: 1, bytes: 100 }], ["drop", { deviceId: device, all: true }]]) { const r = await ask(theirs, path, data); assert.deepEqual([r.status, r.body.code], [403, "ACCESS"], path.split("?")[0]); }
  assert.equal((await ask(mine, `share?device=${device}&version=${begun.body.version}`)).body.share, share.body.share, "nothing was deleted"); process.stdout.write("PASS the same person on another computer gains nothing by naming the approved one.\n");
} finally { await browser.close(); }
