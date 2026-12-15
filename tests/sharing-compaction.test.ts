// Stress test plan F10 (15 Dec 2026): compaction of shared data packs. After a snapshot a publisher drops the pack's older
// versions on the server, so the workspace's lifetime pack limits (200,000 versions, 256 MB of manifests) count only what
// devices can still use. Receivers whose walk stopped before the snapshot start again from it. Real relay sessions on the
// migrated schema in PGlite.
import test from "node:test";
import assert from "node:assert/strict";
import { diffPack, toRows, type DeltaData } from "../lib/sharing/delta";
import { PACKS, type PackData } from "../lib/sharing/packs";
import { testDatabase } from "./helpers/database";
import { relayFixture, asRelay } from "./helpers/relay-fixtures";
import { relayPost, relayPage, relayPackPage, relayDirectory } from "../lib/relay/store";
import { RelaySession, emptyRelay } from "../lib/relay/session";
import type { Grid } from "../lib/relay/protocol";
import { RECOMMENDED } from "../lib/sharing/catalog";
import { ROLE_IDS } from "../lib/vault/schema";

const cols = PACKS.book.parts[0].columns.map(c => c.name);
const bookRow = (id: string, product: string, price: string) => [id, product, "Valves", "T01", "0", price, "2025-01-01", null];
const book = (...rows: (string | null)[][]): PackData => [{ part: 0, columns: cols, rows }];
const strip = (d: DeltaData): DeltaData => ({ kind: d.kind, base: d.base, result: d.result, parts: d.parts });
const grid = (roles: Record<string, Grid["people"][number]["role"]>) => (users: string[], prev: Grid | null): Grid =>
  prev ?? { v: "1", namedOwner: null, people: users.map(u => ({ userId: u, role: roles[u] ?? "sales_rep", extras: [] })), ticks: ROLE_IDS.map(r => [r, [...RECOMMENDED[r]]]) as Grid["ticks"] };

async function sharing(db: any) {
  const { tenantId, actors } = await relayFixture(db), [owner, manager, rep] = actors, saved = new Map<string, any>(), objects = new Map<string, Uint8Array>();
  const client = (p: typeof owner) => new RelaySession(p.actor, structuredClone(saved.get(p.actor.deviceId) ?? emptyRelay()), {
    directory: () => asRelay(db, p.actor, () => relayDirectory(db, p.actor)),
    page: (after, epoch) => asRelay(db, p.actor, () => relayPage(db, p.actor, after, epoch)),
    packPage: (pack, after) => asRelay(db, p.actor, () => relayPackPage(db, p.actor, pack, after)),
    async post(value) { await asRelay(db, p.actor, () => relayPost(db, p.actor, value)); },
    chunks: { async put(path, bytes) { objects.set(path, new Uint8Array(bytes)); }, async get(path) { const b = objects.get(path); if (!b) throw new Error("missing"); return b; } },
  }, async v => { saved.set(p.actor.deviceId, structuredClone(v)); }, new AbortController().signal);
  for (const p of actors) await client(p).register();
  const roles = { [owner.actor.userId]: "owner", [manager.actor.userId]: "sales_manager", [rep.actor.userId]: "sales_rep" } as const;
  const root = await client(owner).rotate((await client(owner).view()).devices.map(d => ({ deviceId: d.deviceId, fingerprint: d.fingerprint })), grid(roles));
  await client(rep).join(root.fingerprint);
  return { tenantId, owner, manager, rep, client, root };
}
const versions = async (db: any, tenant: string, pack = "book") =>
  (await db.query("SELECT version::text AS v,kind FROM public.relay_pack_version WHERE tenant_id=$1::uuid AND pack=$2::text ORDER BY version", [tenant, pack])).rows.map((r: any) => `${r.kind[0]}${r.v}`);

test("F10: a snapshot drops the pack's older versions; a seat behind it and a new seat both start from the snapshot", async () => {
  const db = await testDatabase();
  try {
    const { tenantId, owner, manager, rep, client, root } = await sharing(db);
    const v = [book(bookRow("m1", "P1", "100")), book(bookRow("m1", "P1", "101")), book(bookRow("m1", "P1", "102")), book(bookRow("m1", "P1", "103"), bookRow("m2", "P2", "50"))];
    const r1 = await client(owner).packPublish("book", v[0]);
    const g1 = (await client(rep).packReceive("book"))!; await client(rep).packMarkApplied("book", g1.version, g1.head);
    let last = r1;
    for (const i of [1, 2]) last = await client(owner).packPublish("book", v[i], { data: strip(await diffPack("book", toRows("book", v[i - 1]), toRows("book", v[i]), last.version)), baseHash: last.hash });
    assert.deepEqual(await versions(db, tenantId), ["s1", "d2", "d3"]);
    const r4 = await client(owner).packPublish("book", v[3]);
    assert.equal(r4.kind, "snapshot");
    const bytesBefore = Number((await db.query("SELECT sum(ciphertext_bytes) AS b FROM public.relay_pack_version WHERE tenant_id=$1::uuid", [tenantId])).rows[0].b);
    await client(owner).packCompact("book", r4.version);
    assert.deepEqual(await versions(db, tenantId), ["s4"], "only the snapshot is left; the head and its hash are unchanged");
    assert.ok(Number((await db.query("SELECT sum(ciphertext_bytes) AS b FROM public.relay_pack_version WHERE tenant_id=$1::uuid", [tenantId])).rows[0].b) < bytesBefore);
    const audit = (await db.query("SELECT after FROM public.audit_log WHERE tenant_id=$1::uuid AND action='relay_pack_version.compact'", [tenantId])).rows;
    assert.deepEqual(audit.map((r: any) => r.after), [{ pack: "book", kept_version: 4, removed: 3 }], "one audit row, metadata only");
    // The rep had applied version 1: versions 2 and 3 are gone, so its walk starts again from snapshot 4.
    const g4 = (await client(rep).packReceive("book"))!;
    assert.deepEqual(g4.steps.map(s => [s.kind, s.version]), [["snapshot", "4"]]);
    assert.deepEqual(g4.steps[0].data, v[3]);
    await client(rep).packMarkApplied("book", g4.version, g4.head);
    // A seat that joins after the compaction anchors at the snapshot too.
    await client(manager).join(root.fingerprint);
    assert.deepEqual((await client(manager).packReceive("book"))!.steps.map(s => [s.kind, s.version]), [["snapshot", "4"]]);
    // The chain goes on from the kept head: a delta after the compaction reaches the rep as a delta.
    const v5 = book(bookRow("m1", "P1", "104"), bookRow("m2", "P2", "50"));
    const r5 = await client(owner).packPublish("book", v5, { data: strip(await diffPack("book", toRows("book", v[3]), toRows("book", v5), r4.version)), baseHash: r4.hash });
    assert.equal(r5.kind, "delta");
    assert.deepEqual((await client(rep).packReceive("book"))!.steps.map(s => [s.kind, s.version]), [["delta", "5"]]);
    // Compacting again at the same snapshot removes nothing and writes no audit row.
    await client(owner).packCompact("book", r4.version);
    assert.deepEqual(await versions(db, tenantId), ["s4", "d5"]);
    assert.equal((await db.query("SELECT count(*)::int AS n FROM public.audit_log WHERE tenant_id=$1::uuid AND action='relay_pack_version.compact'", [tenantId])).rows[0].n, 1);
  } finally { await db.close(); }
});

test("F10: only a publisher holding the pack compacts, and only at a snapshot of the latest epoch", async () => {
  const db = await testDatabase();
  try {
    const { tenantId, owner, rep, client } = await sharing(db);
    const a = book(bookRow("m1", "P1", "100")), b = book(bookRow("m1", "P1", "90"));
    const r1 = await client(owner).packPublish("book", a);
    const r2 = await client(owner).packPublish("book", b, { data: strip(await diffPack("book", toRows("book", a), toRows("book", b), r1.version)), baseHash: r1.hash });
    const r3 = await client(owner).packPublish("book", a);
    await assert.rejects(client(rep).packCompact("book", r3.version), "a Sales Rep does not publish");
    await assert.rejects(client(owner).packCompact("book", r2.version), "a delta cannot be the kept version");
    await assert.rejects(client(owner).packCompact("book", "99"), "a version that does not exist");
    await assert.rejects(asRelay(db, owner.actor, () => relayPost(db, owner.actor, { action: "compact", deviceId: rep.actor.deviceId, pack: "book", keep: r3.version })), "the device must be the caller's own");
    assert.deepEqual(await versions(db, tenantId), ["s1", "d2", "s3"], "every refusal leaves the chain whole");
    // Another pack is untouched by a book compaction.
    const items: PackData = PACKS.items.parts.map((p, i) => ({ part: i, columns: p.columns.map(c => c.name), rows: [] }));
    await client(owner).packPublish("items", items); await client(owner).packPublish("items", items);
    await client(owner).packCompact("book", r3.version);
    assert.deepEqual(await versions(db, tenantId), ["s3"]);
    assert.deepEqual(await versions(db, tenantId, "items"), ["s1", "s2"]);
    // A database that has not run the migration yet answers "nothing removed" instead of failing the publish.
    await db.exec("DROP FUNCTION public.relay_pack_compact(uuid,uuid,text,bigint)");
    const r = await asRelay(db, owner.actor, () => relayPost(db, owner.actor, { action: "compact", deviceId: owner.actor.deviceId, pack: "items", keep: "2" }));
    assert.deepEqual(r, { ok: true, id: "items", removed: "0" });
    assert.deepEqual(await versions(db, tenantId, "items"), ["s1", "s2"]);
  } finally { await db.close(); }
});

test("F10: a delta after a gap is refused, never applied to the wrong base", async () => {
  const db = await testDatabase();
  try {
    const { tenantId, owner, rep, client } = await sharing(db);
    const a = book(bookRow("m1", "P1", "100")), b = book(bookRow("m1", "P1", "90")), c = book(bookRow("m1", "P1", "80"));
    const r1 = await client(owner).packPublish("book", a);
    const g1 = (await client(rep).packReceive("book"))!; await client(rep).packMarkApplied("book", g1.version, g1.head);
    const r2 = await client(owner).packPublish("book", b, { data: strip(await diffPack("book", toRows("book", a), toRows("book", b), r1.version)), baseHash: r1.hash });
    await client(owner).packPublish("book", c, { data: strip(await diffPack("book", toRows("book", b), toRows("book", c), r2.version)), baseHash: r2.hash });
    // Simulate a server that hides version 2 (only the operator can delete rows this way).
    await db.query("DELETE FROM public.relay_pack_version WHERE tenant_id=$1::uuid AND pack='book' AND version=2", [tenantId]);
    await assert.rejects(client(rep).packReceive("book"));
  } finally { await db.close(); }
});

test("F10 operator clean-up: only chunks of compacted versions in live workspaces, an hour old, grouped by workspace", async () => {
  const { byWorkspace, ORPHANS_SQL } = await import("../scripts/purge-compacted-pack-chunks");
  const t1 = "11111111-1111-4111-8111-111111111111", t2 = "22222222-2222-4222-8222-222222222222", v = "33333333-3333-4333-8333-333333333333";
  const groups = byWorkspace([`${t1}/book/${v}/0`, `${t1}/book/${v}/1`, `${t2}/cost/${v}/127`, `${t1}/book/${v}/128`, `${t1}/../x`, "readme.txt"]);
  assert.deepEqual([...groups.keys()], [t1, t2]);
  assert.deepEqual(groups.get(t1), [`${t1}/book/${v}/0`, `${t1}/book/${v}/1`]);
  const db = await testDatabase();
  try {
    const { tenantId, owner, client } = await sharing(db);
    const a = book(bookRow("m1", "P1", "100"));
    await client(owner).packPublish("book", a); const keep = await client(owner).packPublish("book", a);
    const ids = (await db.query("SELECT id::text,version::text AS v FROM public.relay_pack_version WHERE tenant_id=$1::uuid ORDER BY version", [tenantId])).rows;
    await client(owner).packCompact("book", keep.version);
    const gone = ids.find((r: any) => r.v === "1").id, kept = ids.find((r: any) => r.v === "2").id;
    const other = crypto.randomUUID();
    await db.query("INSERT INTO public.tenant(tenant_id,name,deleted_at) VALUES($1::uuid,'deleted',now())", [other]);
    const put = (name: string, age: string) => db.query(`INSERT INTO storage.objects(bucket_id,name,created_at) VALUES('relay-packs',$1,now()-$2::interval)`, [name, age]);
    await put(`${tenantId}/book/${gone}/0`, "2 hours"); await put(`${tenantId}/book/${gone}/1`, "2 hours");
    await put(`${tenantId}/book/${kept}/0`, "2 hours");
    await put(`${tenantId}/book/${crypto.randomUUID()}/0`, "5 minutes");
    await put(`${other}/book/${crypto.randomUUID()}/0`, "2 hours");
    const found = (await db.query(ORPHANS_SQL, ["relay-packs"])).rows.map((r: any) => r.name);
    assert.deepEqual(found, [`${tenantId}/book/${gone}/0`, `${tenantId}/book/${gone}/1`], "the kept version, a fresh upload and a deleted workspace are not selected");
  } finally { await db.close(); }
});
