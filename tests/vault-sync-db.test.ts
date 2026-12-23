// Sharing programme PR 4.1: the database side of a person's own vault on their own computers, on the real SQL (every migration, PGlite).
// What needs two connections at the same moment is in scripts/test-vault-sync-race.ts; the role and policy lists are in pgTAP.
import test from "node:test";
import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { testDatabase } from "./helpers/database";
import { byWorkspace, ORPHANS_SQL } from "../scripts/purge-vault-sync-chunks";
import { BUCKETS, deleteRequest } from "../scripts/purge-deleted-tenants";
import { asRelay, relayFixture } from "./helpers/relay-fixtures";
import { signIns } from "./helpers/vault-device";
import { unbase64 } from "../lib/relay/crypto";
import { CHUNK_BYTES, MAX_VAULT_BYTES } from "../lib/vault/crypto";
import { BUCKET, COPY_CAP, GRID_SETTING, KEPT_COPIES, MAX_COPY_BYTES, MAX_PIECES, PIECE_BYTES, PIECE_STORED, piecePath, piecesOf } from "../lib/vault-sync/limits";

const MiB = 1024 * 1024, HASH = Buffer.alloc(32, 7), SMALL = piecesOf(3 * MiB + 5);
type Actor = { tenantId: string; userId: string; deviceId: string };
async function open() {
  const db: any = await testDatabase(), { tenantId, actors } = await relayFixture(db), [owner, manager, rep] = actors.map(a => a.actor) as Actor[];
  const signs = signIns(db); for (const a of [owner, manager, rep]) await signs.on(a);
  const one = async (sql: string, args: unknown[] = []) => (await db.query(sql, args)).rows[0], as = (a: Actor, sql: string, args: unknown[] = []) => asRelay(db, a, () => one(sql, args)) as Promise<any>;
  const begin = async (a: Actor, expected: number, size = SMALL) => (await as(a, "SELECT public.vault_sync_begin($1::uuid,$2::uuid,$3::uuid,$4::bigint,$5::int,$6::bigint) AS v", [a.tenantId, a.deviceId, signs.id(a), expected, size.chunks, size.stored])).v as string;
  const advance = async (a: Actor, upload: string, expected: number, hash = HASH) => Number((await as(a, "SELECT public.vault_sync_advance($1::uuid,$2::uuid,$3::uuid,$4::uuid,$5::bigint,$6::bytea) AS v", [a.tenantId, a.deviceId, signs.id(a), upload, expected, hash])).v);
  const shareOf = async (a: Actor, version: string) => Buffer.from((await as(a, "SELECT public.vault_sync_share_for($1::uuid,$2::uuid,$3::uuid,$4::uuid) AS s", [a.tenantId, a.deviceId, signs.id(a), version])).s).toString("hex");
  /** The share a new upload of this person gets. */
  const share = async (a: Actor) => { const h = Number((await one("SELECT max(sequence) AS n FROM public.vault_sync_head WHERE user_id=$1::uuid", [a.userId])).n ?? 0); return shareOf(a, await begin(a, h)); };
  /** As Supabase Storage does it: the role `authenticated`, with the claims of the person's token (their newest sign-in unless another is named). */
  const storage = async (user: string, sql: string, args: unknown[], session: string | null = signs.byUser(user)) => { await db.exec("BEGIN"); try { await db.query("SELECT set_config('request.jwt.claim.sub',$1::text,true),set_config('request.jwt.claims',$2::text,true)", [user, JSON.stringify({ sub: user, role: "authenticated", ...(session ? { session_id: session } : {}) })]); await db.exec("SET LOCAL ROLE authenticated"); const r = await db.query(sql, args); await db.exec("COMMIT"); return r; } catch (e) { await db.exec("ROLLBACK"); throw e; } };
  const put = (a: Actor, upload: string, n: number, bytes = 1000, by = a.userId) => storage(by, "INSERT INTO storage.objects(bucket_id,name,metadata) VALUES($1,$2,$3::jsonb)", [BUCKET, piecePath(a.tenantId, a.userId, upload, n), JSON.stringify({ size: bytes })], by === a.userId ? signs.id(a) : undefined);
  const fill = async (a: Actor, upload: string, size = SMALL) => { for (let n = 0; n < size.chunks; n++) await put(a, upload, n, n < size.chunks - 1 ? PIECE_STORED : size.stored - (size.chunks - 1) * PIECE_STORED); };
  const save = async (a: Actor, expected: number, size = SMALL) => { const u = await begin(a, expected, size); await fill(a, u, size); await advance(a, u, expected); return u; };
  const key = actors[0].identity.device;
  await db.query("INSERT INTO public.relay_device_key(id,tenant_id,user_id,agreement_public,signing_public,possession_proof,signed_at) VALUES($1::uuid,$2::uuid,$3::uuid,$4::bytea,$5::bytea,$6::bytea,$7::timestamptz)", [owner.deviceId, tenantId, owner.userId, unbase64(key.ecdh), unbase64(key.signing), unbase64(key.signature), key.createdAt]);
  const allow = async (value: unknown) => { await db.query("DELETE FROM public.relay_epoch WHERE tenant_id=$1::uuid", [tenantId]); if (value === undefined) return;
    await db.query(`INSERT INTO public.relay_epoch(id,tenant_id,epoch_number,previous_hash,base_sequence,base_hash,signer_user,signer_device,device_ids,member_roles,signature,content_hash,signed_at,format,grid)
     VALUES($1::uuid,$2::uuid,1,decode(repeat('00',32),'hex'),0,decode(repeat('00',32),'hex'),$3::uuid,$4::uuid,ARRAY[$4::uuid],ARRAY['owner'],decode(repeat('01',64),'hex'),decode(repeat('02',32),'hex'),now(),2,$5::jsonb)`, [randomUUID(), tenantId, owner.userId, owner.deviceId, JSON.stringify({ v: "1", people: [], ticks: [], ...(value === null ? {} : { [GRID_SETTING]: value }) })]); };
  const states = async (a: Actor) => (await db.query("SELECT state||coalesce(':'||sequence,'') AS s FROM public.vault_sync_version WHERE user_id=$1::uuid ORDER BY started_at,sequence", [a.userId])).rows.map((r: any) => r.s);
  return { db, signs, tenantId, owner, manager, rep, one, as, begin, advance, share, shareOf, storage, put, fill, save, allow, states };
}
const refused = (code: string) => (e: any) => { assert.equal(e.code, code, e.message); return true; };

test("the sizes in the database are the ones the app uses, and the largest vault fits", async () => {
  const w = await open();
  try {
    const sql = readFileSync("supabase/migrations/20261226120000_vault_sync.sql", "utf8");
    assert.equal(PIECE_BYTES, CHUNK_BYTES); assert.equal(MAX_COPY_BYTES, 12 + 4096 + MAX_VAULT_BYTES + 16 * (MAX_VAULT_BYTES / CHUNK_BYTES)); assert.equal(MAX_PIECES, 513); assert.ok(sql.includes(`BETWEEN 1 AND ${MAX_PIECES}`)); assert.ok(sql.includes(`k.n>${KEPT_COPIES}`)); assert.ok(sql.includes(`grid->'${GRID_SETTING}'`));
    assert.equal(sql.split(`WHEN 'scale' THEN ${COPY_CAP.scale} ELSE ${COPY_CAP.professional} END`).length, 3);
    assert.deepEqual(await w.one("SELECT public,file_size_limit::int AS l FROM storage.buckets WHERE id=$1", [BUCKET]), { public: false, l: PIECE_STORED });
    const largest = piecesOf(MAX_COPY_BYTES); assert.equal(largest.chunks, MAX_PIECES); assert.ok(largest.stored <= COPY_CAP.professional);
    assert.ok(await w.begin(w.owner, 0, largest)); assert.ok(await w.begin(w.owner, 0, piecesOf(1)));
    for (const bad of [{ chunks: 514, stored: 514 * PIECE_STORED }, { chunks: 2, stored: PIECE_STORED }, { chunks: 1, stored: PIECE_STORED + 1 }, { chunks: 1, stored: 28 }]) await assert.rejects(w.begin(w.owner, 0, bad), refused("23514"));
  } finally { await w.db.close(); }
});

test("only an approved computer of a member with a paid plan, in a live workspace, with the Owner's yes", async () => {
  const w = await open();
  try {
    // No sharing yet: the Owner decides for themself, nobody else.
    assert.equal((await w.share(w.owner)).length, 64); await assert.rejects(w.share(w.manager), refused("42501")); await assert.rejects(w.begin(w.manager, 0), refused("42501"));
    // A grid that does not say yes means no, for the Owner too.
    for (const no of [null, false, "true", 1]) { await w.allow(no); for (const a of [w.owner, w.manager]) await assert.rejects(w.share(a), refused("42501"), String(no)); }
    await w.allow(true); for (const a of [w.owner, w.manager, w.rep]) assert.equal((await w.share(a)).length, 64);
    const set = async (sql: string, back: string, who = w.rep) => { await w.db.query(sql); await assert.rejects(w.share(who), refused("42501"), sql); await assert.rejects(w.begin(who, 0), refused("42501"), sql); await w.db.query(back); assert.equal((await w.share(who)).length, 64); };
    await set(`UPDATE public.licence_device SET status='pending' WHERE id='${w.rep.deviceId}'`, `UPDATE public.licence_device SET status='active' WHERE id='${w.rep.deviceId}'`);
    await set("UPDATE public.workspace_licence SET tier='starter'", "UPDATE public.workspace_licence SET tier='professional'");
    await set("UPDATE public.workspace_licence SET valid_until=now()-interval '1 minute'", "UPDATE public.workspace_licence SET valid_until=now()+interval '9 days'");
    await set("UPDATE public.tenant SET deleted_at=now()", "UPDATE public.tenant SET deleted_at=NULL");
    // Someone else's computer, though approved, and another workspace.
    await assert.rejects(w.share({ ...w.rep, deviceId: w.owner.deviceId }), refused("42501"));
    const other = await relayFixture(w.db); await assert.rejects(w.share({ ...w.rep, tenantId: other.tenantId }), refused("42501"));
  } finally { await w.db.close(); }
});

test("the share is one for each person, stays the same, and is in no table, answer or audit row anyone else can see", async () => {
  const w = await open();
  try {
    await w.allow(true); const s = await w.share(w.rep); assert.equal(await w.share(w.rep), s); assert.notEqual(await w.share(w.owner), s);
    for (const a of [w.owner, w.rep]) await assert.rejects(w.as(a, "SELECT * FROM public.vault_sync_share"), refused("42501"));
    for (const sql of ["INSERT INTO public.vault_sync_head(tenant_id,user_id,sequence) VALUES($1::uuid,$2::uuid,9)", "UPDATE public.vault_sync_version SET state='saved' WHERE tenant_id=$1::uuid AND user_id=$2::uuid", "DELETE FROM public.vault_sync_head WHERE tenant_id=$1::uuid AND user_id=$2::uuid"]) await assert.rejects(w.as(w.rep, sql, [w.tenantId, w.rep.userId]), refused("42501"));
    await w.save(w.rep, 0); const log = JSON.stringify((await w.db.query("SELECT to_jsonb(a) AS r FROM public.audit_log a WHERE entity_type LIKE 'vault_sync_%'")).rows), b64 = Buffer.from(s, "hex").toString("base64");
    assert.match(log, /vault_sync_share\.insert/); assert.match(log, /vault_sync_version\.update/); assert.ok(!log.includes(s) && !log.includes(b64) && !/"share"|manifest_hash|bytes/.test(log), "the audit log holds ids only");
    // A person sees their own copy; the Owner does not see it, nor does anyone without a workspace context.
    assert.ok(Number((await w.as(w.rep, "SELECT count(*) AS n FROM public.vault_sync_version")).n) > 0); assert.equal(Number((await w.as(w.rep, "SELECT sequence AS n FROM public.vault_sync_head")).n), 1);
    for (const t of ["version", "head"]) assert.equal(Number((await w.as(w.owner, `SELECT count(*) AS n FROM public.vault_sync_${t} WHERE user_id=$1::uuid`, [w.rep.userId])).n), 0);
  } finally { await w.db.close(); }
});

test("a copy becomes the newest only when nobody saved one in between and every piece arrived", async () => {
  const w = await open(), laptop = { ...w.owner, deviceId: randomUUID() };
  try {
    await w.db.query("INSERT INTO public.licence_device(id,tenant_id,user_id,status) VALUES($1::uuid,$2::uuid,$3::uuid,'pending')", [laptop.deviceId, w.tenantId, w.owner.userId]); await w.db.query("UPDATE public.licence_device SET status='active' WHERE id=$1::uuid", [laptop.deviceId]); await w.signs.on(laptop);
    const first = await w.begin(w.owner, 0), second = await w.begin(laptop, 0);
    await assert.rejects(w.advance(w.owner, first, 0), refused("55000"), "nothing arrived"); await w.put(w.owner, first, 0, PIECE_STORED); await w.put(w.owner, first, 1, PIECE_STORED); await w.put(w.owner, first, 2, PIECE_STORED);
    await assert.rejects(w.advance(w.owner, first, 0), refused("55000"), "one piece is missing"); await w.put(w.owner, first, 3, 5);
    await assert.rejects(w.advance(w.owner, first, 0), refused("55000"), "a piece has the wrong size"); await w.db.query("UPDATE storage.objects SET metadata=NULL WHERE name LIKE '%/3'"); await assert.rejects(w.advance(w.owner, first, 0), refused("55000"), "Storage does not say how large a piece is"); await w.db.query("UPDATE storage.objects SET metadata=NULL"); await assert.rejects(w.advance(w.owner, first, 0), refused("55000"), "nor any of them");
    await w.db.query("UPDATE storage.objects SET metadata=jsonb_build_object('size',CASE WHEN name LIKE '%/3' THEN $1::bigint ELSE $2::bigint END)", [SMALL.stored - 3 * PIECE_STORED, PIECE_STORED]);
    await assert.rejects(w.advance(laptop, first, 0), refused("42501"), "another computer's upload"); assert.equal(await w.advance(w.owner, first, 0), 1);
    assert.equal(await w.advance(w.owner, first, 0), 1, "the answer was lost and it is asked again"); await assert.rejects(w.advance(w.owner, first, 0, Buffer.alloc(32, 8)), refused("40001"));
    // The laptop started from the copy before: its upload is over, in Storage too, and it must look first.
    await assert.rejects(w.put(laptop, second, 0), refused("42501")); await assert.rejects(w.advance(laptop, second, 0), refused("40001")); await assert.rejects(w.begin(laptop, 0), refused("40001")); await assert.rejects(w.begin(laptop, 2), refused("40001"));
    await w.save(laptop, 1); await assert.rejects(w.begin(w.owner, 1), refused("40001")); assert.equal(Number((await w.as(w.owner, "SELECT sequence AS n FROM public.vault_sync_head")).n), 2);
  } finally { await w.db.close(); }
});

test("Storage takes a piece only for an open upload of that person, never twice, and gives or deletes only what it should", async () => {
  const w = await open();
  try {
    await w.allow(true); const u = await w.begin(w.rep, 0), read = async (user: string) => (await w.storage(user, "SELECT name FROM storage.objects WHERE bucket_id=$1", [BUCKET])).rows.length;
    await assert.rejects(w.put(w.rep, randomUUID(), 0), refused("42501"), "no such upload"); await assert.rejects(w.put(w.rep, u, SMALL.chunks), refused("42501"), "more pieces than announced"); await assert.rejects(w.put(w.rep, u, 0, 9, w.owner.userId), refused("42501"), "the Owner in a rep's copy");
    for (const name of [`${w.tenantId}/${w.rep.userId}/${u}/00`, `${w.tenantId}/${w.rep.userId}/${u}/-1`, `${w.tenantId}/${w.rep.userId}/${u}`, `${w.tenantId}/${w.rep.userId}/${u}/0/0`, `../${w.rep.userId}/${u}/0`, `${randomUUID()}/${w.rep.userId}/${u}/0`]) await assert.rejects(w.storage(w.rep.userId, "INSERT INTO storage.objects(bucket_id,name) VALUES($1,$2)", [BUCKET, name]), refused("42501"), name);
    await w.fill(w.rep, u); await assert.rejects(w.storage(w.rep.userId, "UPDATE storage.objects SET name=name||'x'", []), refused("42501")); await w.advance(w.rep, u, 0);
    assert.equal(await read(w.rep.userId), SMALL.chunks); assert.equal(await read(w.owner.userId), 0); await assert.rejects(w.put(w.rep, u, 0), refused("42501"), "a saved copy takes nothing more");
    const gone = async (user: string) => (await w.storage(user, "DELETE FROM storage.objects WHERE bucket_id=$1 RETURNING name", [BUCKET])).rows.length;
    assert.equal(await gone(w.rep.userId), 0, "a copy that is kept cannot be deleted by hand"); assert.equal(await gone(w.owner.userId), 0);
    // An upload that is two days old, a plan that ended, a computer that was revoked: no more pieces.
    const v = await w.begin(w.rep, 1); await w.put(w.rep, v, 0); await w.db.query("UPDATE public.vault_sync_version SET started_at=now()-interval '49 hours' WHERE id=$1::uuid", [v]); await assert.rejects(w.put(w.rep, v, 1), refused("42501"));
    const x = await w.begin(w.rep, 1); await w.db.query("UPDATE public.licence_device SET status='revoked' WHERE id=$1::uuid", [w.rep.deviceId]); await assert.rejects(w.put(w.rep, x, 0), refused("42501")); assert.equal(await read(w.rep.userId), 0, "nor can it read any more");
  } finally { await w.db.close(); }
});

test("three copies are kept, fewer when they are large, and replaced ones are deleted by the person's own computer", async () => {
  const w = await open();
  try {
    for (let i = 0; i < 5; i++) await w.save(w.owner, i); assert.deepEqual(await w.states(w.owner), ["dropped:1", "dropped:2", "saved:3", "saved:4", "saved:5"]);
    const tidy = async () => Number((await w.as(w.owner, "SELECT public.vault_sync_tidy($1::uuid,$2::uuid,$3::uuid) AS n", [w.tenantId, w.owner.deviceId, w.signs.id(w.owner)])).n); assert.equal(await tidy(), 2, "their pieces are still there");
    assert.equal((await w.storage(w.owner.userId, "DELETE FROM storage.objects WHERE bucket_id=$1 RETURNING name", [BUCKET])).rows.length, 2 * SMALL.chunks); assert.equal(await tidy(), 0); assert.deepEqual(await w.states(w.owner), ["saved:3", "saved:4", "saved:5"]);
    // Large copies: Professional has room for one of 600 MiB and none beside it. The pieces themselves are not made here.
    const big = piecesOf(500 * MiB), saveBig = async (expected: number) => { const u = await w.begin(w.owner, expected, big); await w.db.query("INSERT INTO storage.objects(bucket_id,name,metadata) SELECT $1,$2||n,jsonb_build_object('size',CASE WHEN n<$3::int-1 THEN $4::bigint ELSE $5::bigint-($3::int-1)*$4::bigint END) FROM generate_series(0,$3::int-1) n", [BUCKET, `${w.tenantId}/${w.owner.userId}/${u}/`, big.chunks, PIECE_STORED, big.stored]); return w.advance(w.owner, u, expected); };
    assert.equal(await saveBig(5), 6); assert.deepEqual((await w.states(w.owner)).filter((s: string) => s.startsWith("saved")), ["saved:4", "saved:5", "saved:6"]); assert.equal(await saveBig(6), 7);
    assert.deepEqual((await w.states(w.owner)).filter((s: string) => s.startsWith("saved")), ["saved:5", "saved:6", "saved:7"]); assert.equal(await saveBig(7), 8); assert.deepEqual((await w.states(w.owner)).filter((s: string) => s.startsWith("saved")), ["saved:7", "saved:8"], "two of 500 MiB fit in 1 GiB, three do not");
    // Replaced copies that were not deleted count, so a computer that never tidies cannot fill Storage.
    await saveBig(8); await assert.rejects((async () => { for (let i = 9; i < 14; i++) await saveBig(i); })(), refused("23514"));
  } finally { await w.db.close(); }
});

test("a person can always delete their cloud copy, and drop the older ones; the numbering goes on", async () => {
  const w = await open(), drop = async (a: Actor, all: boolean) => Number((await w.as(a, "SELECT public.vault_sync_drop($1::uuid,$2::uuid,$3::uuid,$4) AS n", [a.tenantId, a.deviceId, w.signs.id(a), all])).n);
  try {
    for (let i = 0; i < 3; i++) await w.save(w.owner, i); const open3 = await w.begin(w.owner, 3), before = await w.shareOf(w.owner, open3);
    assert.equal(await drop(w.owner, false), 2); assert.deepEqual(await w.states(w.owner), ["dropped:1", "dropped:2", "saved:3", "open"]); assert.equal(await w.shareOf(w.owner, open3), before);
    // Also with a licence that ended and a smaller plan.
    await w.db.query("UPDATE public.workspace_licence SET tier='starter',valid_until=now()-interval '1 day'"); assert.equal(await drop(w.owner, true), 2); assert.deepEqual(await w.states(w.owner), ["dropped:1", "dropped:2", "dropped:3", "dropped"]);
    assert.equal(Number((await w.one("SELECT count(*) AS n FROM public.vault_sync_share")).n), 0); assert.deepEqual(await w.as(w.owner, "SELECT sequence::int AS s,version_id AS v FROM public.vault_sync_head"), { s: 3, v: null });
    await w.db.query("UPDATE public.workspace_licence SET tier='professional',valid_until=now()+interval '9 days'"); await assert.rejects(w.put(w.owner, open3, 0), refused("42501")); await assert.rejects(w.begin(w.owner, 0), refused("40001"));
    const next = await w.save(w.owner, 3); assert.notEqual(await w.shareOf(w.owner, next), before, "a new copy has a new share"); assert.equal(await drop(w.manager, true), 0, "nobody deletes someone else's");
    assert.equal((await w.states(w.owner)).at(-1), "saved:4"); const other = await relayFixture(w.db); await assert.rejects(drop({ ...w.owner, tenantId: other.tenantId }, true), refused("42501"));
  } finally { await w.db.close(); }
});

test("a computer that waits, was removed or is someone else's cannot delete the cloud copy", async () => {
  const w = await open(), other = { ...w.owner, deviceId: randomUUID() }, drop = (a: Actor, all: boolean) => w.as(a, "SELECT public.vault_sync_drop($1::uuid,$2::uuid,$3::uuid,$4) AS n", [a.tenantId, a.deviceId, w.signs.id(a), all]);
  try {
    await w.db.query("INSERT INTO public.licence_device(id,tenant_id,user_id,status) VALUES($1::uuid,$2::uuid,$3::uuid,'pending')", [other.deviceId, w.tenantId, w.owner.userId]); const kept = await w.save(w.owner, 0), share = await w.shareOf(w.owner, kept);
    for (const all of [true, false]) { await assert.rejects(drop(other, all), refused("42501"), "waiting"); await assert.rejects(drop({ ...w.owner, deviceId: w.manager.deviceId }, all), refused("42501"), "someone else's"); await assert.rejects(drop({ ...w.owner, deviceId: randomUUID() }, all), refused("42501"), "unknown"); }
    await w.db.query("UPDATE public.licence_device SET status='active' WHERE id=$1::uuid", [other.deviceId]); await w.db.query("UPDATE public.licence_device SET status='revoked' WHERE id=$1::uuid", [other.deviceId]); for (const all of [true, false]) await assert.rejects(drop(other, all), refused("42501"), "removed");
    assert.equal(await w.shareOf(w.owner, kept), share); assert.deepEqual(await w.states(w.owner), ["saved:1"]);
  } finally { await w.db.close(); }
});

test("a computer that loses its approval never learns the share of a later copy, and the copies before it can still be opened", async () => {
  const w = await open(), laptop = { ...w.rep, deviceId: randomUUID() };
  try {
    await w.allow(true); await w.db.query("INSERT INTO public.licence_device(id,tenant_id,user_id,status) VALUES($1::uuid,$2::uuid,$3::uuid,'pending')", [laptop.deviceId, w.tenantId, w.rep.userId]); await w.db.query("UPDATE public.licence_device SET status='active' WHERE id=$1::uuid", [laptop.deviceId]); await w.signs.on(laptop);
    const first = await w.save(laptop, 0), known = await w.shareOf(laptop, first), under = await w.begin(w.rep, 1); assert.equal(await w.shareOf(w.rep, under), known);
    await w.db.query("UPDATE public.licence_device SET status='revoked' WHERE id=$1::uuid", [laptop.deviceId]); await assert.rejects(w.shareOf(laptop, first), refused("42501"));
    assert.equal(await w.shareOf(w.rep, first), known, "the copy from before may be all there is"); await assert.rejects(w.put(w.rep, under, 0), refused("42501")); await assert.rejects(w.advance(w.rep, under, 1), refused("40001"));
    const second = await w.save(w.rep, 1); assert.notEqual(await w.shareOf(w.rep, second), known); await assert.rejects(w.shareOf(laptop, second), refused("42501")); await assert.rejects(w.shareOf(w.owner, second), refused("42501"));
    // The old share goes with the last copy that needs it.
    const shares = async () => Number((await w.one("SELECT count(*) AS n FROM public.vault_sync_share")).n); await w.as(w.rep, "SELECT public.vault_sync_tidy($1::uuid,$2::uuid,$3::uuid)", [w.tenantId, w.rep.deviceId, w.signs.id(w.rep)]); assert.equal(await shares(), 2);
    await w.as(w.rep, "SELECT public.vault_sync_drop($1::uuid,$2::uuid,$3::uuid,false)", [w.tenantId, w.rep.deviceId, w.signs.id(w.rep)]); await w.as(w.rep, "SELECT public.vault_sync_tidy($1::uuid,$2::uuid,$3::uuid)", [w.tenantId, w.rep.deviceId, w.signs.id(w.rep)]); assert.equal(await shares(), 1); assert.notEqual(await w.shareOf(w.rep, second), known); await assert.rejects(w.shareOf(w.rep, first), refused("42501"));
    // A computer of someone who keeps no cloud copy changes nothing.
    await w.db.query("UPDATE public.licence_device SET status='revoked' WHERE id=$1::uuid", [w.manager.deviceId]); assert.equal(await shares(), 1);
  } finally { await w.db.close(); }
});

test("a computer that goes with a released seat counts as lost too", async () => {
  const w = await open();
  try {
    await w.allow(true); const first = await w.save(w.rep, 0), known = await w.shareOf(w.rep, first), again = { ...w.rep, deviceId: randomUUID() };
    await w.db.query("DELETE FROM public.licence_seat WHERE user_id=$1::uuid", [w.rep.userId]); assert.equal(Number((await w.one("SELECT count(*) AS n FROM public.licence_device WHERE user_id=$1::uuid", [w.rep.userId])).n), 0);
    // The person gets a seat again, on another computer: the copies are still theirs, and the next one needs a share the old computer never had.
    await w.db.query("INSERT INTO public.licence_seat(tenant_id,user_id) VALUES($1::uuid,$2::uuid)", [w.tenantId, w.rep.userId]); await w.db.query("INSERT INTO public.licence_device(id,tenant_id,user_id,status) VALUES($1::uuid,$2::uuid,$3::uuid,'pending')", [again.deviceId, w.tenantId, w.rep.userId]); await w.db.query("UPDATE public.licence_device SET status='active' WHERE id=$1::uuid", [again.deviceId]); await w.signs.on(again);
    assert.equal(await w.shareOf(again, first), known); const second = await w.save(again, 1); assert.notEqual(await w.shareOf(again, second), known);
  } finally { await w.db.close(); }
});

test("a removed person's copy cannot be opened from that moment; a deleted workspace's is purged after 30 days", async () => {
  const w = await open(), count = async (where = "TRUE") => (await w.one(`SELECT (SELECT count(*) FROM public.vault_sync_share WHERE ${where})::int AS s,(SELECT count(*) FROM public.vault_sync_head WHERE ${where})::int AS h,(SELECT count(*) FROM public.vault_sync_version WHERE ${where})::int AS v`)) as { s: number; h: number; v: number };
  try {
    await w.allow(true); for (const a of [w.owner, w.rep]) await w.save(a, 0); assert.deepEqual(await count(), { s: 2, h: 2, v: 2 });
    await w.db.query("UPDATE public.membership SET status='suspended' WHERE user_id=$1::uuid", [w.rep.userId]); assert.deepEqual(await count(`user_id='${w.rep.userId}'`), { s: 0, h: 0, v: 0 }); assert.deepEqual(await count(), { s: 1, h: 1, v: 1 });
    assert.equal((await w.storage(w.rep.userId, "SELECT name FROM storage.objects WHERE bucket_id=$1", [BUCKET])).rows.length, 0); await assert.rejects(w.share(w.rep), refused("42501"));
    // A deleted workspace: nothing can be read, and nothing is lost while it can still come back.
    await w.db.query("UPDATE public.tenant SET deleted_at=now()-interval '29 days'"); assert.equal((await w.storage(w.owner.userId, "SELECT name FROM storage.objects WHERE bucket_id=$1", [BUCKET])).rows.length, 0); assert.deepEqual(await count(), { s: 1, h: 1, v: 1 });
    await w.db.query("UPDATE public.tenant SET deleted_at=now()-interval '31 days'"); const gone = (await w.one("SELECT rebatehq_private.purge_deleted_tenant($1::uuid) AS c", [w.tenantId])).c; assert.deepEqual([gone.vault_sync_share, gone.vault_sync_head, gone.vault_sync_version, gone.tenant], [1, 1, 1, 1]); assert.deepEqual(await count(), { s: 0, h: 0, v: 0 });
  } finally { await w.db.close(); }
});

test("the operator's clean-up selects only what nobody can use any more, and the 30-day purge covers vault copies", async () => {
  const w = await open(), found = async () => [...byWorkspace((await w.db.query(ORPHANS_SQL, [BUCKET])).rows.map((r: any) => r.name)).values()].flat().map(n => n.split("/")[1]).sort();
  try {
    await w.allow(true); for (let i = 0; i < 4; i++) await w.save(w.owner, i); await w.save(w.rep, 0); await w.db.query("UPDATE storage.objects SET created_at=now()-interval '2 hours'"); assert.deepEqual(await found(), [], "a copy replaced lately is left to the person's own computer");
    await w.db.query("UPDATE public.vault_sync_version SET started_at=now()-interval '8 days' WHERE state='dropped'"); assert.deepEqual(await found(), Array(SMALL.chunks).fill(w.owner.userId)); await w.db.query("UPDATE public.membership SET status='suspended' WHERE user_id=$1::uuid", [w.rep.userId]);
    assert.deepEqual(await found(), [...Array(SMALL.chunks).fill(w.owner.userId), ...Array(SMALL.chunks).fill(w.rep.userId)].sort()); await w.db.query("UPDATE public.tenant SET deleted_at=now()"); assert.deepEqual(await found(), [], "a deleted workspace is left to the 30-day purge");
    assert.deepEqual([...BUCKETS], ["relay-packs", BUCKET]); const r = deleteRequest("https://abc.supabase.co", "sb_secret_x", w.tenantId, [piecePath(w.tenantId, w.rep.userId, randomUUID(), 0)], BUCKET); assert.equal(r.url, "https://abc.supabase.co/storage/v1/object/vault-sync");
    assert.equal(byWorkspace(["x/y/z/0", w.tenantId + "/book/" + randomUUID() + "/0"]).size, 0, "a name of another kind is never selected");
  } finally { await w.db.close(); }
});

test("a sign-in is tied to the computer that proves itself, once; naming another computer never helps, in the database or in Storage", async () => {
  const w = await open(), waiting = { ...w.rep, deviceId: randomUUID() }, lost = { ...w.rep, deviceId: randomUUID() }, secret = () => randomBytes(32).toString("base64url");
  const add = async (a: Actor, status: string) => { await w.db.query("INSERT INTO public.licence_device(id,tenant_id,user_id,status) VALUES($1::uuid,$2::uuid,$3::uuid,'pending')", [a.deviceId, a.tenantId, a.userId]); if (status !== "pending") await w.db.query("UPDATE public.licence_device SET status=$2 WHERE id=$1::uuid", [a.deviceId, status]); };
  const asked = (a: Actor, session: string, version: string) => w.as(a, "SELECT public.vault_sync_share_for($1::uuid,$2::uuid,$3::uuid,$4::uuid) AS s", [a.tenantId, a.deviceId, session, version]);
  const read = async (session: string | null) => (await w.storage(w.rep.userId, "SELECT name FROM storage.objects WHERE bucket_id=$1", [BUCKET], session)).rows.length;
  try {
    await w.allow(true); await add(lost, "active"); await w.signs.on(lost); const v = await w.save(w.rep, 0); assert.equal(await read(w.signs.id(lost)), SMALL.chunks);
    // Removed, still signed in, and naming the approved computer: nothing, and it cannot be tied to that one.
    await w.db.query("UPDATE public.licence_device SET status='revoked' WHERE id=$1::uuid", [lost.deviceId]); await assert.rejects(asked(w.rep, w.signs.id(lost), v), refused("42501")); assert.equal(await read(w.signs.id(lost)), 0);
    for (const s of [w.signs.secret(lost), secret()]) assert.equal(await w.signs.bind(w.rep, w.signs.id(lost), s), false); assert.equal(await w.signs.bind(w.rep, w.signs.id(lost), w.signs.secret(w.rep)), false, "a sign-in never changes computers");
    // A new computer where the person has just signed in: its own secret does not fit the approved computer, and waiting gives it nothing.
    await add(waiting, "pending"); const fresh = await w.signs.session(w.rep.userId); assert.equal(await w.signs.bind(w.rep, fresh, secret()), false); await assert.rejects(asked(w.rep, fresh, v), refused("42501")); assert.equal(await read(fresh), 0);
    await w.signs.on(waiting); await assert.rejects(asked(waiting, w.signs.id(waiting), v), refused("42501")); assert.equal(await read(w.signs.id(waiting)), 0); const upload = await w.begin(w.rep, 1); await assert.rejects(w.storage(w.rep.userId, "INSERT INTO storage.objects(bucket_id,name) VALUES($1,$2)", [BUCKET, piecePath(w.tenantId, w.rep.userId, upload, 0)], w.signs.id(waiting)), refused("42501"), "no piece is planted");
    // Approved it reads, but it cannot add to an upload another computer opened.
    await w.db.query("UPDATE public.licence_device SET status='active' WHERE id=$1::uuid", [waiting.deviceId]); assert.equal(await read(w.signs.id(waiting)), SMALL.chunks); await assert.rejects(w.storage(w.rep.userId, "INSERT INTO storage.objects(bucket_id,name) VALUES($1,$2)", [BUCKET, piecePath(w.tenantId, w.rep.userId, upload, 0)], w.signs.id(waiting)), refused("42501"));
    // Someone else's computer or sign-in, a sign-in that ended, one that was never tied, a token without one.
    assert.equal(await w.signs.bind({ ...w.rep, deviceId: w.owner.deviceId }, w.signs.id(w.rep), w.signs.secret(w.owner)), false); assert.equal(await w.signs.bind(w.rep, w.signs.id(w.owner), w.signs.secret(w.rep)), false); for (const s of [null, randomUUID(), w.signs.id(w.owner)]) assert.equal(await read(s), 0);
    assert.equal(await w.signs.bind(w.rep, w.signs.id(w.rep), w.signs.secret(w.rep)), true, "asked again, the same answer"); await w.db.query("DELETE FROM auth.sessions WHERE id=$1::uuid", [w.signs.id(w.rep)]); await assert.rejects(asked(w.rep, w.signs.id(w.rep), v), refused("42501"), "signed out"); assert.equal(await read(w.signs.id(w.rep)), 0);
    await w.signs.on(w.rep); assert.equal(Number((await w.one("SELECT count(*) AS n FROM public.vault_sync_session x WHERE NOT EXISTS(SELECT 1 FROM auth.sessions a WHERE a.id=x.session_id)")).n), 0, "ended sign-ins are forgotten");
    for (const t of ["device", "session"]) await assert.rejects(w.as(w.rep, "SELECT * FROM public.vault_sync_" + t), refused("42501")); assert.ok(!/secret|session_id/.test(JSON.stringify((await w.db.query("SELECT before,after FROM public.audit_log WHERE entity_type LIKE 'vault_sync_%'")).rows)));
  } finally { await w.db.close(); }
});

test("only a fresh sign-in may give a computer its first secret, and a computer that lost its cookie can replace it while it is still signed in", async () => {
  const w = await open(), laptop = { ...w.rep, deviceId: randomUUID() }, secret = () => randomBytes(32).toString("base64url"), known = async () => Number((await w.one("SELECT count(*) AS n FROM public.vault_sync_device WHERE device_id=$1::uuid", [laptop.deviceId])).n);
  try {
    await w.db.query("INSERT INTO public.licence_device(id,tenant_id,user_id,status) VALUES($1::uuid,$2::uuid,$3::uuid,'pending')", [laptop.deviceId, w.tenantId, w.rep.userId]); await w.db.query("UPDATE public.licence_device SET status='active' WHERE id=$1::uuid", [laptop.deviceId]);
    // The sign-in of a computer that was removed before any of this existed: tied to nothing, and it names one that has no secret yet.
    const old = await w.signs.session(w.rep.userId); await w.db.query("UPDATE auth.sessions SET created_at=now()-interval '61 minutes' WHERE id=$1::uuid", [old]); assert.equal(await w.signs.bind(laptop, old, secret()), false); assert.equal(await known(), 0, "and it leaves nothing behind");
    const one = secret(), fresh = await w.signs.session(w.rep.userId); assert.equal(await w.signs.bind(laptop, fresh, one), true); assert.equal(await w.signs.bind(laptop, old, one), true, "with the right secret an older sign-in is this computer's");
    // Two tabs opened at once: the browser kept the second secret, the database the first.
    const two = secret(); assert.equal(await w.signs.bind(laptop, fresh, two), true); const next = await w.signs.session(w.rep.userId); assert.equal(await w.signs.bind(laptop, next, one), false, "the first is worth nothing now"); assert.equal(await w.signs.bind(laptop, next, two), true);
    // A computer that was approved before this and has no secret: nobody can take its place, however fresh the sign-in. The Owner's approval has to cover the secret.
    const before = { ...w.rep, deviceId: randomUUID() }; await w.db.query("INSERT INTO public.licence_device(id,tenant_id,user_id,status,created_at) VALUES($1::uuid,$2::uuid,$3::uuid,'pending',now()-interval '2 hours')", [before.deviceId, w.tenantId, w.rep.userId]); await w.db.query("UPDATE public.licence_device SET status='active' WHERE id=$1::uuid", [before.deviceId]);
    assert.equal(await w.signs.bind(before, await w.signs.session(w.rep.userId), secret()), false); assert.equal(Number((await w.one("SELECT count(*) AS n FROM public.vault_sync_device WHERE device_id=$1::uuid", [before.deviceId])).n), 0);
    const waits = { ...w.rep, deviceId: randomUUID() }; await w.db.query("INSERT INTO public.licence_device(id,tenant_id,user_id,status,created_at) VALUES($1::uuid,$2::uuid,$3::uuid,'pending',now()-interval '2 hours')", [waits.deviceId, w.tenantId, w.rep.userId]); assert.equal(await w.signs.bind(waits, await w.signs.session(w.rep.userId), secret()), false, "nor one that has waited for a while"); await w.db.query("UPDATE public.licence_device SET created_at=now()-interval '9 minutes' WHERE id=$1::uuid", [waits.deviceId]); assert.equal(await w.signs.bind(waits, await w.signs.session(w.rep.userId), secret()), true, "only one that has just registered");
    assert.equal(await w.signs.bind(laptop, w.signs.id(w.rep), secret()), false, "a sign-in of another computer replaces nothing"); assert.equal(await w.signs.bind(laptop, await w.signs.session(w.rep.userId), two), true);
  } finally { await w.db.close(); }
});
