// Sharing programme PR 4.2: /api/vault-sync through its real handler and the real SQL (every migration, PGlite), as the signed-in person.
import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { testDatabase } from "./helpers/database";
import { asRelay, relayFixture } from "./helpers/relay-fixtures";
import { signIns } from "./helpers/vault-device";
import { PER_MINUTE, vaultSyncGet, vaultSyncPost, type SyncDeps } from "../lib/vault-sync/api";
import { HeadSchema } from "../lib/vault-sync/protocol";
import { BUCKET, PIECE_BYTES, PIECE_STORED, piecePath, piecesOf } from "../lib/vault-sync/limits";

type Actor = { tenantId: string; userId: string; deviceId: string };
const HASH = "5a".repeat(32), SIZE = piecesOf(PIECE_BYTES + 9), TOKEN = { url: "https://x.invalid", apikey: "public", token: "the-session-token", expiresAt: "2026-12-23T12:00:00.000Z" };
async function open(without: string[] = []) {
  const db: any = await testDatabase(new Set(), without), { actors } = await relayFixture(db), [owner, manager, rep] = actors.map(a => a.actor) as Actor[], signs = signIns(db), tables = !without.length;
  if (tables) for (const a of [owner, manager, rep]) await signs.on(a);
  const seen = { context: 0, limits: [] as string[], database: 0 }, set = { on: true, who: owner as Actor | null, impersonated: false, allow: true, token: true, session: null as string | null };
  const deps: SyncDeps = { enabled: () => set.on, context: async () => { seen.context++; return set.who && { tenantId: set.who.tenantId, userId: set.who.userId, impersonated: set.impersonated, sessionId: set.session ?? signs.byUser(set.who.userId) }; },
    database: async (_, work) => { seen.database++; return asRelay(db, set.who!, () => work(db)); }, limit: async (_, kind, user) => { seen.limits.push(kind + ":" + user); return set.allow; }, token: async user => set.token && user === set.who?.userId ? TOKEN : null };
  const answers: string[] = [];
  const done = async (r: Response) => { assert.equal(r.headers.get("cache-control"), "no-store", "nothing is ever stored"); const text = await r.text(); answers.push(text); return { status: r.status, body: JSON.parse(text) }; };
  const get = async (action: string, query: Record<string, string>, headers: Record<string, string> = {}) => done(await vaultSyncGet(new Request(`https://app.example/api/vault-sync/${action}?${new URLSearchParams(query)}`, { headers }), action, deps));
  const post = async (action: string, body: unknown, headers: Record<string, string> = {}) => done(await vaultSyncPost(new Request("https://app.example/api/vault-sync/" + action, { method: "POST", headers, body: typeof body === "string" ? body : JSON.stringify(body) }), action, deps));
  const fill = async (a: Actor, version: string) => { for (let n = 0; n < SIZE.chunks; n++) await db.query("INSERT INTO storage.objects(bucket_id,name,metadata) VALUES($1,$2,$3::jsonb)", [BUCKET, piecePath(a.tenantId, a.userId, version, n), JSON.stringify({ size: n < SIZE.chunks - 1 ? PIECE_STORED : SIZE.stored - (SIZE.chunks - 1) * PIECE_STORED })]); };
  const begin = (expected: number, deviceId = set.who!.deviceId) => post("begin", { deviceId, expected, chunks: SIZE.chunks, bytes: SIZE.stored });
  const save = async (expected: number) => { const v = (await begin(expected)).body.version as string; await fill(set.who!, v); const r = await post("advance", { deviceId: set.who!.deviceId, version: v, expected, manifestHash: HASH }); assert.deepEqual(r, { status: 200, body: { sequence: expected + 1 } }); return v; };
  return { db, signs, owner, manager, rep, seen, set, get, post, fill, begin, save, answers };
}
/** Every question the route answers, asked by one computer about one copy. */
const all = (w: Awaited<ReturnType<typeof open>>, deviceId: string, version: string): [string, () => Promise<{ status: number; body: any }>][] => [
  ["head", () => w.get("head", { device: deviceId })], ["share", () => w.get("share", { device: deviceId, version })], ["token", () => w.get("token", { device: deviceId })], ["begin", () => w.begin(1, deviceId)],
  ["advance", () => w.post("advance", { deviceId, version, expected: 1, manifestHash: HASH })], ["drop", () => w.post("drop", { deviceId, all: true })]];

test("switched off, or on a database without the tables, there is nothing here", async () => {
  const w = await open();
  try { w.set.on = false; for (const [name, ask] of all(w, w.owner.deviceId, randomUUID())) { const r = await ask(); assert.deepEqual([r.status, r.body.code], [404, "OFF"], name); } assert.deepEqual([w.seen.context, w.seen.database], [0, 0], "nobody is looked up"); } finally { await w.db.close(); }
  const old = await open(["20261226120000"]);
  try { for (const [name, ask] of all(old, old.owner.deviceId, randomUUID())) { const r = await ask(); assert.deepEqual([r.status, r.body.code], [404, "OFF"], name); } } finally { await old.db.close(); }
});

test("signed in as oneself, from this site, and not too often", async () => {
  const w = await open();
  try {
    const every = async (status: number) => { for (const [name, ask] of all(w, w.owner.deviceId, randomUUID())) assert.equal((await ask()).status, status, name); assert.equal(w.seen.database, 0, "the database is not asked"); };
    w.set.who = null; await every(401); w.set.who = w.owner; w.set.impersonated = true; await every(403); w.set.impersonated = false; w.set.allow = false; await every(429); w.set.allow = true;
    for (const site of ["cross-site", "same-site", "none"]) { assert.equal((await w.get("share", { device: w.owner.deviceId, version: randomUUID() }, { "sec-fetch-site": site })).status, 403); assert.equal((await w.post("drop", { deviceId: w.owner.deviceId, all: true }, { "sec-fetch-site": site })).status, 403); } assert.equal(w.seen.database, 0);
    assert.ok(w.seen.limits.includes("share:" + w.owner.userId) && w.seen.limits.includes("read:" + w.owner.userId) && w.seen.limits.includes("write:" + w.owner.userId), "each person has their own limits"); assert.ok(PER_MINUTE.share < PER_MINUTE.read);
    w.set.token = false; assert.equal((await w.get("token", { device: w.owner.deviceId })).status, 401, "a session that is not theirs gives no token");
  } finally { await w.db.close(); }
});

test("a copy is saved and opened again; the key half is in its own answer and nowhere else", async () => {
  const w = await open(), logged: string[] = [], real = console.error; console.error = (...x) => { logged.push(x.join(" ")); };
  try {
    assert.deepEqual((await w.get("head", { device: w.owner.deviceId })).body, { ready: true, sequence: 0, copies: [], replaced: [] });
    const v = await w.save(0), share = await w.get("share", { device: w.owner.deviceId, version: v }); assert.equal(share.status, 200); assert.deepEqual(Object.keys(share.body), ["share"]); assert.equal(Buffer.from(share.body.share, "base64").length, 32);
    const head = HeadSchema.parse((await w.get("head", { device: w.owner.deviceId })).body); assert.deepEqual(head.copies.map(c => ({ ...c, savedAt: "" })), [{ version: v, sequence: 1, chunks: SIZE.chunks, bytes: SIZE.stored, manifestHash: HASH, deviceId: w.owner.deviceId, savedAt: "" }]);
    assert.deepEqual((await w.get("token", { device: w.owner.deviceId })).body, TOKEN);
    const older = [v]; for (let i = 1; i < 4; i++) older.push(await w.save(i)); const later = (await w.get("head", { device: w.owner.deviceId })).body; assert.deepEqual(later.copies.map((c: any) => c.sequence), [4, 3, 2]); assert.deepEqual(later.replaced, [{ version: v, chunks: SIZE.chunks }]);
    assert.deepEqual((await w.post("tidy", { deviceId: w.owner.deviceId })).body, { left: 1 }); await w.db.query("DELETE FROM storage.objects WHERE name LIKE '%'||$1||'%'", [v]); assert.deepEqual((await w.post("tidy", { deviceId: w.owner.deviceId })).body, { left: 0 });
    // A colleague is told nothing about it, not even the workspace's Owner about someone else's.
    w.set.who = { ...w.manager }; assert.equal((await w.get("head", { device: w.manager.deviceId })).body.copies.length, 0); assert.equal((await w.get("share", { device: w.manager.deviceId, version: older[3] })).status, 403);
    assert.equal(w.answers.filter(a => a.includes(share.body.share)).length, 1); assert.deepEqual(logged, []);
  } finally { console.error = real; await w.db.close(); }
});

test("a computer that is not approved is refused everything, and so is someone else's", async () => {
  const w = await open(), waiting = randomUUID();
  try {
    const v = await w.save(0); await w.db.query("INSERT INTO public.licence_device(id,tenant_id,user_id,status) VALUES($1::uuid,$2::uuid,$3::uuid,'pending')", [waiting, w.owner.tenantId, w.owner.userId]); await w.signs.on({ ...w.owner, deviceId: waiting }); w.set.session = w.signs.id({ deviceId: waiting });
    const refused = async (device: string, why: string) => { for (const [name, ask] of all(w, device, v)) { const r = await ask(); assert.deepEqual([r.status, r.body.code], [403, "ACCESS"], `${why}: ${name}`); } };
    await refused(waiting, "waiting"); await refused(w.manager.deviceId, "someone else's"); await refused(randomUUID(), "unknown");
    await w.db.query("UPDATE public.licence_device SET status='active' WHERE id=$1::uuid", [waiting]); assert.equal((await w.get("share", { device: waiting, version: v })).status, 200, "approved, it opens the copy"); await w.db.query("UPDATE public.licence_device SET status='revoked' WHERE id=$1::uuid", [waiting]); await refused(waiting, "removed"); w.set.session = w.signs.id(w.owner);
    assert.equal((await w.get("head", { device: w.owner.deviceId })).body.copies.length, 1, "nothing was deleted");
  } finally { await w.db.close(); }
});

test("a computer that waits or was removed gains nothing by naming the approved one", async () => {
  const w = await open(), other = { ...w.owner, deviceId: randomUUID() };
  try {
    const v = await w.save(0); await w.db.query("INSERT INTO public.licence_device(id,tenant_id,user_id,status) VALUES($1::uuid,$2::uuid,$3::uuid,'pending')", [other.deviceId, w.owner.tenantId, w.owner.userId]); await w.signs.on(other); w.set.session = w.signs.id(other);
    const nothing = async (why: string) => { for (const [name, ask] of all(w, w.owner.deviceId, v)) { const r = await ask(); assert.deepEqual([r.status, r.body.code], [403, name === "head" ? "SIGNIN" : "ACCESS"], `${why}: ${name}`); } };
    await nothing("waiting"); for (const status of ["active", "revoked"]) await w.db.query("UPDATE public.licence_device SET status=$2 WHERE id=$1::uuid", [other.deviceId, status]); await nothing("removed");
    w.set.session = randomUUID(); await nothing("a sign-in that was never tied"); w.set.session = w.signs.id(w.owner); assert.equal((await w.get("head", { device: w.owner.deviceId })).body.copies.length, 1, "nothing was deleted");
  } finally { await w.db.close(); }
});

test("without a paid licence or the Owner's yes nothing is saved or opened, but one's own copy can be seen and deleted", async () => {
  const w = await open();
  try {
    const v = await w.save(0); await w.db.query("UPDATE public.workspace_licence SET valid_until=now()-interval '1 minute'");
    const head = (await w.get("head", { device: w.owner.deviceId })).body; assert.equal(head.ready, false); assert.equal(head.copies.length, 1);
    for (const [name, ask] of all(w, w.owner.deviceId, v)) if (!["head", "drop", "token"].includes(name)) assert.equal((await ask()).status, 403, name);
    // PR 4.6: the token is needed to delete the pieces. It saves and opens nothing: no upload can begin and no key half is given (above), and the Storage rule lets only pieces of dropped copies go.
    assert.equal((await w.get("token", { device: w.owner.deviceId })).status, 200);
    assert.deepEqual((await w.post("drop", { deviceId: w.owner.deviceId, all: true })).body, { dropped: 1 }); assert.deepEqual((await w.get("head", { device: w.owner.deviceId })).body, { ready: false, sequence: 1, copies: [], replaced: [{ version: v, chunks: SIZE.chunks }] });
    await w.db.query("UPDATE public.workspace_licence SET valid_until=now()+interval '9 days'"); w.set.who = w.rep; assert.equal((await w.get("head", { device: w.rep.deviceId })).body.ready, false, "the Owner has not allowed it"); assert.equal((await w.begin(0)).status, 403);
  } finally { await w.db.close(); }
});

test("two computers, a copy that is not complete, no room, and a request that makes no sense each get their own answer", async () => {
  const w = await open(), d = w.owner.deviceId;
  try {
    const v = (await w.begin(0)).body.version, advance = (expected: number, version = v) => w.post("advance", { deviceId: d, version, expected, manifestHash: HASH }), code = (r: { status: number; body: any }) => [r.status, r.body.code];
    assert.deepEqual(code(await advance(0)), [409, "INCOMPLETE"]); await w.fill(w.owner, v); assert.equal((await advance(0)).status, 200); assert.deepEqual((await advance(0)).body, { sequence: 1 }, "asked again, the same answer");
    assert.deepEqual(code(await w.begin(0)), [409, "CONFLICT"]); assert.deepEqual(code(await w.begin(7)), [409, "CONFLICT"]); assert.deepEqual(code(await advance(0, randomUUID())), [403, "ACCESS"]);
    await w.db.query("INSERT INTO public.vault_sync_version(tenant_id,user_id,device_id,generation,state,chunks,bytes) SELECT $1::uuid,$2::uuid,$3::uuid,1,'dropped',1,100 FROM generate_series(1,200)", [w.owner.tenantId, w.owner.userId, d]); assert.deepEqual(code(await w.begin(1)), [413, "FULL"]);
    for (const [action, body] of [["begin", { deviceId: d, expected: 1, chunks: 514, bytes: 100 }], ["begin", { deviceId: d, expected: -1, chunks: 1, bytes: 100 }], ["begin", { deviceId: d, expected: 1.5, chunks: 1, bytes: 100 }], ["begin", { deviceId: d, expected: 1, chunks: 1, bytes: 100, price: "12.50" }], ["advance", { deviceId: d, version: v, expected: 1, manifestHash: "x" }], ["drop", { deviceId: d }], ["tidy", { deviceId: "1' OR 1=1" }], ["tidy", "not json"], ["tidy", null]] as const) assert.equal((await w.post(action, body)).status, 400, action + JSON.stringify(body));
    assert.equal((await w.post("tidy", { deviceId: d, more: "x".repeat(5000) })).status, 413); for (const a of ["share", "constructor", "__proto__", "publish"]) assert.equal((await w.post(a, { deviceId: d })).status, 404, a); assert.equal((await w.get("begin", { device: d })).status, 404);
    for (const q of [{}, { device: "x" }, { device: d, version: v }, { device: d, user: w.rep.userId }] as Record<string, string>[]) assert.equal((await w.get("head", q)).status, 400, JSON.stringify(q)); assert.equal((await w.get("share", { device: d })).status, 400);
  } finally { await w.db.close(); }
});

test("the computer's secret: only one that came back from the browser counts, and it goes nowhere else", async () => {
  const { DEVICE_COOKIE, bindDevice, deviceCookie, newSecret, presented, secretHash } = await import("../lib/vault-sync/device"), a = newSecret();
  assert.equal(Buffer.from(a, "base64url").length, 32); assert.notEqual(a, newSecret()); assert.equal(presented(a), a); for (const bad of [undefined, "", "x", a + "x", a.slice(1) + ";", " " + a.slice(1)]) assert.equal(presented(bad), null);
  assert.equal(deviceCookie(a, true), `${DEVICE_COOKIE}=${a}; Path=/; Max-Age=34560000; HttpOnly; SameSite=Lax; Secure`); const t = randomUUID(), u = randomUUID(), d = randomUUID(), h = secretHash(a, t, u, d); assert.equal(h.length, 32);
  for (const other of [secretHash(a, u, t, d), secretHash(a, t, u, randomUUID()), secretHash(newSecret(), t, u, d)]) assert.ok(!h.equals(other)); assert.ok(h.equals(secretHash(a, t, u, d.toUpperCase())));
  const old = await open(["20261226120000"]); try { assert.equal(await asRelay(old.db, old.owner, () => bindDevice(old.db, { ...old.owner, sessionId: randomUUID() }, a)), false, "without the tables the licence check goes on"); } finally { await old.db.close(); }
  const route = readFileSync("app/api/licence/route.ts", "utf8"), proxy = readFileSync("proxy.ts", "utf8");
  assert.match(route, /process\.env\.VAULT_SYNC_ENABLED === 'true' && !ctx\.impersonated \? await sessionId\(ctx\.userId\) : null, secret = session \? presented\(/); assert.match(route, /if \(session && secret\) try \{ await withDatabase\([\s\S]{0,60}db => bindDevice\([\s\S]{0,120}\} catch \{/); assert.match(route, /session\?\{'Set-Cookie':deviceCookie\(secret\?\?newSecret\(\)\)\}:\{\}/);
  assert.match(proxy, /data\?\.claims&&process\.env\.VAULT_SYNC_ENABLED==="true"&&request\.method==="GET"&&signedInPage\(request\.nextUrl\.pathname\)&&!presented\(/);
});

test("the route itself: off unless the setting says true, the person and the sign-in from the verified session, their own token only", () => {
  const route = readFileSync("app/api/vault-sync/[action]/route.ts", "utf8"), token = readFileSync("lib/supabase/storage-token.ts", "utf8"), relay = readFileSync("app/api/relay/route.ts", "utf8"), session = readFileSync("lib/supabase/session-id.ts", "utf8");
  assert.match(route, /process\.env\.VAULT_SYNC_ENABLED === "true"/); assert.match(route, /getAppContext\(request\.headers\)/); assert.match(route, /sessionId: ctx\.impersonated \? null : await sessionId\(ctx\.userId\)/); assert.match(route, /withDatabase\(databaseContext\(ctx!, request\.headers\), work\)/); assert.match(route, /token: storageToken/);
  assert.match(session, /auth\.getClaims\(\)/); assert.match(session, /claims\?\.sub === userId/);
  assert.match(token, /if \(!s \|\| s\.user\.id !== userId\) return null;/); assert.match(relay, /const token=await storageToken\(ctx\.userId\);if\(!token\)throw new HttpError\(401/); assert.match(readFileSync(".env.example", "utf8"), /^VAULT_SYNC_ENABLED=false$/m);
});
