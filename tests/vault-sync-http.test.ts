// Sharing programme PR 4.3: what the worker asks for its cloud copy, where, and what it makes of the answers.
import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { syncHttp } from "../lib/vault-sync/http";
import { MAX_PIECES, piecePath } from "../lib/vault-sync/limits";
import { SyncError } from "../lib/vault-sync/upload";

const device = randomUUID(), path = piecePath(randomUUID(), randomUUID(), randomUUID(), 0), is = (code: string) => (e: unknown) => e instanceof SyncError && e.code === code;
type Seen = { url: string; init: RequestInit };
/** `answer` stands in for the network. The token route answers by itself. */
async function using(answer: (s: Seen, n: number) => Response | Promise<Response>, work: (t: ReturnType<typeof syncHttp>, seen: Seen[], stop: AbortController) => Promise<void>, life = 3600_000) {
  const seen: Seen[] = [], real = globalThis.fetch, stop = new AbortController(); let n = 0, tokens = 0;
  globalThis.fetch = (async (url: string, init: RequestInit) => { seen.push({ url, init }); if (url.startsWith("/api/vault-sync/token")) return Response.json({ url: "https://store.test/", apikey: "public", token: "token-" + ++tokens, expiresAt: new Date(Date.now() + life).toISOString() }); return answer({ url, init }, ++n); }) as never;
  try { await work(syncHttp(device, stop.signal), seen, stop); } finally { globalThis.fetch = real; }
}

test("numbers go to the app, pieces go straight to Storage with the person's own token, and nowhere else", async () => {
  const version = randomUUID();
  await using(({ url }) => url.includes("/head") ? Response.json({ ready: true, sequence: 0, copies: [], replaced: [] }) : url.includes("/begin") ? Response.json({ version }) : url.includes("/advance") ? Response.json({ sequence: 1 }) : url.includes("/tidy") ? Response.json({ left: 0 }) : url.includes("/share") ? Response.json({ share: Buffer.alloc(32, 7).toString("base64") }) : new Response(new Uint8Array([1, 2, 3])), async (t, seen) => {
    await t.head(); assert.equal(await t.begin(0, 1, 128), version); assert.deepEqual([...await t.share(version)], Array(32).fill(7)); await t.put(path, new Uint8Array([1, 2, 3])); assert.deepEqual([...await t.get(path)], [1, 2, 3]); assert.equal(await t.advance(version, 0, "a".repeat(64)), 1); await t.remove([path]); await t.remove([]); assert.equal(await t.tidy(), 0);
    assert.deepEqual(seen.map(s => (s.init.method ?? "GET") + " " + s.url.split("?")[0]), ["GET /api/vault-sync/head", "POST /api/vault-sync/begin", "GET /api/vault-sync/share", "GET /api/vault-sync/token", "POST https://store.test/storage/v1/object/vault-sync/" + path, "GET https://store.test/storage/v1/object/authenticated/vault-sync/" + path, "POST /api/vault-sync/advance", "DELETE https://store.test/storage/v1/object/vault-sync", "POST /api/vault-sync/tidy"]);
    for (const s of seen) { const h = s.init.headers as Record<string, string>, store = s.url.startsWith("https"); assert.equal(s.init.redirect, "error"); assert.equal(s.init.cache, "no-store"); assert.equal(s.init.credentials, store ? "omit" : "same-origin"); assert.equal(h.Authorization, store ? "Bearer token-1" : undefined); }
    assert.equal((seen[4].init.headers as Record<string, string>)["x-upsert"], "false"); assert.deepEqual(JSON.parse(seen[7].init.body as string), { prefixes: [path] });
    for (const wrong of ["../relay-packs/x", path + "/1", path.replace(/0$/, String(MAX_PIECES)), path.replace(/0$/, "00"), path.toUpperCase()]) { await assert.rejects(t.put(wrong, new Uint8Array(1)), is("ACCESS")); await assert.rejects(t.get(wrong), is("ACCESS")); await assert.rejects(t.remove([path, wrong]), is("ACCESS")); } assert.equal(seen.length, 9);
  });
  assert.throws(() => syncHttp("not-a-device", new AbortController().signal), is("ACCESS"));
});

test("what the app's refusals mean", async () => {
  for (const [status, code, want] of [[409, "CONFLICT", "CONFLICT"], [409, "INCOMPLETE", "INCOMPLETE"], [409, "FULL", "FULL"], [403, "SIGNIN", "SIGNIN"], [403, "ACCESS", "ACCESS"], [404, undefined, "OFF"], [401, undefined, "SIGNIN"], [429, undefined, "LIMIT"], [429, "LIMIT", "LIMIT"], [500, undefined, "NETWORK"], [403, "constructor", "NETWORK"]] as const)
    await using(() => Response.json({ error: "x", code }, { status }), t => assert.rejects(t.head(), is(want)));
  await using(() => new Response("<html>a sign-in page of a café"), t => assert.rejects(t.head(), is("NETWORK"))); await using(() => Response.json({ ready: true }), t => assert.rejects(t.head(), is("NETWORK"))); await using(() => { throw new TypeError("offline"); }, t => assert.rejects(t.head(), is("NETWORK")));
});

test("what Storage's refusals mean, with the real status in the body or not", async () => {
  const storage = (status: number, statusCode?: string, error = "x") => () => Response.json({ statusCode, error, message: "m" }, { status });
  for (const [answer, want] of [[storage(409), "EXISTS"], [storage(400, "409", "Duplicate"), "EXISTS"], [storage(400, "404", "not_found"), "MISSING"], [storage(404), "MISSING"], [storage(500), "NETWORK"], [storage(400, "413"), "NETWORK"], [storage(400, "403", "Unauthorized"), "ACCESS"]] as const) await using(answer, t => assert.rejects(t.put(path, new Uint8Array(1)), is(want)));
  await using(() => new Response(new Uint8Array(1024 * 1024 + 29)), t => assert.rejects(t.get(path), is("MISSING"), "larger than any piece"));
  // A token used before that ran out: one new one. A new one that is refused is a refusal.
  await using((_, n) => n === 2 ? Response.json({ statusCode: "403", message: "jwt expired" }, { status: 400 }) : new Response(), async (t, seen) => { await t.put(path, new Uint8Array(1)); await t.put(path, new Uint8Array(1)); assert.equal(seen.filter(s => s.url.includes("/token")).length, 2); assert.equal((seen.at(-1)!.init.headers as Record<string, string>).Authorization, "Bearer token-2"); });
  await using(storage(400, "403"), async (t, seen) => { await assert.rejects(t.put(path, new Uint8Array(1)), is("ACCESS")); assert.equal(seen.length, 2, "a new token was not asked for twice"); });
  await using(() => new Response(), async (t, seen) => { await t.put(path, new Uint8Array(1)); await t.put(path, new Uint8Array(1)); assert.equal(seen.filter(s => s.url.includes("/token")).length, 2, "one that is about to run out is not used"); }, 30_000);
});

test("stopping ends everything but the last step, whose answer has to be known", async () => {
  const hang = ({ init }: Seen) => new Promise<Response>((_, no) => init.signal!.addEventListener("abort", () => no(new DOMException("x", "AbortError"))));
  await using(hang, async (t, _, stop) => { const put = t.put(path, new Uint8Array(1)); await new Promise(r => setTimeout(r, 5)); stop.abort(); await assert.rejects(put, is("NETWORK")); });
  await using(({ init }) => new Promise(r => setTimeout(() => r(init.signal!.aborted ? new Response(null, { status: 500 }) : Response.json({ sequence: 4 })), 20)), async (t, _, stop) => { const last = t.advance(randomUUID(), 3, "a".repeat(64)); stop.abort(); assert.equal(await last, 4); });
});
