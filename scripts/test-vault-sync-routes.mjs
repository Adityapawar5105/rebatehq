// Sharing programme PR 4.2 (23 Dec 2026): the vault copy routes in the real app, signed in through the real local Supabase stack. One person, two
// browsers. The first is their approved computer. The second is where they have just signed in as well, and it names the approved computer in
// every request, which is all a changed app could do. CI runs this against a server with VAULT_SYNC_ENABLED=true. No secret is printed.
import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { build } from "esbuild";
import { chromium } from "@playwright/test";
import { createServerClient } from "@supabase/ssr";
import { emailLink, localUrl, openEmailLink, signInLocal } from "./vault-test-auth.mjs";

const base = localUrl(process.env.VAULT_TEST_URL ?? "http://localhost:3000", "App").origin, authUrl = localUrl(process.env.NEXT_PUBLIC_SUPABASE_URL, "Supabase"), mailUrl = localUrl(process.env.VAULT_MAIL_URL, "Mail"), COOKIE = "rebatehq-device";
const browser = await chromium.launch({ headless: true });
try {
  // The worker may reach Storage and a page may not; this check runs the worker's code in a page.
  const mine = await browser.newContext({ bypassCSP: true }), page = await mine.newPage(), device = randomUUID(), me = await signInLocal(mine, page, base, { deviceId: device });
  const cookie = async context => (await context.cookies(base)).find(c => c.name === COOKIE), ask = async (context, path, data) => { const r = data ? await context.request.post(base + "/api/vault-sync/" + path, { data }) : await context.request.get(base + "/api/vault-sync/" + path); return { status: r.status(), body: await r.json(), stored: r.headers()["cache-control"] }; };
  const secret = await cookie(mine); assert.ok(secret?.httpOnly && secret.sameSite === "Lax" && /^[\w-]{43}$/.test(secret.value), "the page gave this browser its secret"); assert.ok(!(await page.evaluate(() => document.cookie)).includes(COOKIE), "a script can read it");
  const licence = context => context.request.get(`${base}/api/licence?device=${device}`); assert.equal((await licence(mine)).status(), 200);
  const head = await ask(mine, "head?device=" + device); assert.deepEqual(head, { status: 200, body: { ready: true, sequence: 0, copies: [], replaced: [] }, stored: "no-store" });
  const begun = await ask(mine, "begin", { deviceId: device, expected: 0, chunks: 1, bytes: 100 }); assert.equal(begun.status, 200); const share = await ask(mine, `share?device=${device}&version=${begun.body.version}`); assert.equal(Buffer.from(share.body.share ?? "", "base64").length, 32); assert.equal((await ask(mine, "token?device=" + device)).status, 200);
  assert.equal((await cookie(mine)).value, secret.value, "the licence check keeps the secret"); process.stdout.write("PASS the approved computer proves itself with its next licence check and may use its copies.\n");

  // PR 4.3: the vault worker's own upload code, through the real routes and the real Storage service: sent, opened again, replaced, and resumed after a break.
  const { outputFiles } = await build({ stdin: { contents: 'export { syncHttp } from "./lib/vault-sync/http"; export { upload, SyncError } from "./lib/vault-sync/upload"; export { EMPTY_RECORD } from "./lib/vault-sync/record"; export { copyKey, openPiece } from "./lib/vault-sync/pieces"; export { piecePath, PIECE_BYTES } from "./lib/vault-sync/limits";', resolveDir: process.cwd() }, bundle: true, write: false, format: "iife", globalName: "cloud", platform: "browser" });
  await page.addScriptTag({ content: outputFiles[0].text });
  const ran = await page.evaluate(async ({ device, tenantId, userId, seed }) => {
    const c = globalThis.cloud, t = c.syncHttp(device, new AbortController().signal); let record = structuredClone(c.EMPTY_RECORD), breaks = 0;
    const store = { read: async () => record, update: async change => (record = change(record)) }, vault = (n, size) => { const b = new Uint8Array(size); for (let i = 0; i < size; i++) b[i] = (seed[i % seed.length] * (n + 3) + (i >> 8)) & 255; return { name: "snapshot-" + n, generation: String(n), file: new Blob([b]), bytes: b }; };
    const send = (s, transport = t) => c.upload(s, { transport, record: store, scope: "scope", tenantId, userId, signal: new AbortController().signal, wait: async () => undefined });
    const same = async s => { const copy = (await t.head()).copies[0], key = await c.copyKey(await t.share(copy.version), copy.version, "scope"); for (let n = 0; n < copy.chunks; n++) { const p = await c.openPiece(key, { version: copy.version, count: copy.chunks }, n, await t.get(c.piecePath(tenantId, userId, copy.version, n))), want = s.bytes.slice(n * c.PIECE_BYTES, (n + 1) * c.PIECE_BYTES); if (!p || p.length !== want.length || p.some((b, i) => b !== want[i])) return false; } return true; };
    const out = []; const first = vault(1, 2 * c.PIECE_BYTES + 77); out.push((await send(first)).state);
    const second = vault(2, 6 * c.PIECE_BYTES + 5), broken = { ...t, put: async (p, b) => { if (++breaks > 4) throw new c.SyncError("NETWORK"); return t.put(p, b); } }; out.push((await send(second, broken)).state, record.pending.done, (await send(second)).state, await same(second));
    for (let n = 3; n <= 5; n++) out.push((await send(vault(n, 500))).state); const head = await t.head(); out.push(head.copies.length, head.replaced.length); return out;
  }, { device, tenantId: me.tenantId, userId: me.userId, seed: [...randomBytes(64)] });
  assert.deepEqual(ran, ["sent", "later", 4, "sent", true, "sent", "sent", "sent", 3, 0]); process.stdout.write("PASS the worker's upload goes through the real app and Storage, resumes after a break, and replaced copies are cleaned up.\n");
  const newest = (await ask(mine, "head?device=" + device)).body.copies[0].version, key = (await ask(mine, `share?device=${device}&version=${newest}`)).body.share; assert.equal(key, share.body.share);

  const theirs = await browser.newContext(), other = await theirs.newPage(), supabase = createServerClient(authUrl.href, process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY, { cookies: {
    getAll: async () => (await theirs.cookies(base)).map(({ name, value }) => ({ name, value })),
    setAll: async values => { await theirs.addCookies(values.map(({ name, value, options }) => ({ name, value, url: base, httpOnly: Boolean(options.httpOnly), secure: Boolean(options.secure), sameSite: "Lax" }))); } } });
  const first = await emailLink(mailUrl, me.email, authUrl), request = () => supabase.auth.signInWithOtp({ email: me.email, options: { emailRedirectTo: base + "/auth/callback", shouldCreateUser: false } });
  let sent = await request(); if (sent.error?.status === 429) { await new Promise(r => setTimeout(r, 61_000)); sent = await request(); } assert.ok(!sent.error, "no second email");
  await openEmailLink(other, await emailLink(mailUrl, me.email, authUrl, first), base); await other.waitForURL(url => url.pathname === "/home"); assert.notEqual((await cookie(theirs))?.value, secret.value);
  assert.equal((await licence(theirs)).status(), 200); assert.equal((await ask(theirs, "head?device=" + device)).body.code, "SIGNIN");
  for (const [path, data] of [[`share?device=${device}&version=${newest}`], ["token?device=" + device], ["begin", { deviceId: device, expected: 0, chunks: 1, bytes: 100 }], ["drop", { deviceId: device, all: true }]]) { const r = await ask(theirs, path, data); assert.deepEqual([r.status, r.body.code], [403, "ACCESS"], path.split("?")[0]); }
  assert.equal((await ask(mine, "head?device=" + device)).body.copies[0].version, newest, "nothing was deleted"); process.stdout.write("PASS the same person on another computer gains nothing by naming the approved one.\n");
} finally { await browser.close(); }
