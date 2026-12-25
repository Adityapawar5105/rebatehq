// An Owner, an Accountant and a Sales Rep on the migrated schema, with the Storage rule Supabase applies. For the data sets that travel as one whole
// copy (sharing programme 6.1 and later).
import { testDatabase } from "./database";
import { relayFixture, asRelay } from "./relay-fixtures";
import { relayPost, relayPage, relayPackPage, relayDirectory } from "../../lib/relay/store";
import { RelaySession, emptyRelay } from "../../lib/relay/session";
import type { Grid } from "../../lib/relay/protocol";
import { RECOMMENDED } from "../../lib/sharing/catalog";
import { ROLE_IDS } from "../../lib/vault/schema";

export async function team() {
  const db = await testDatabase(), { actors } = await relayFixture(db), [owner, second, rep] = actors, saved = new Map<string, any>(), objects = new Map<string, Uint8Array>();
  const allowed = async (user: string, path: string, write: boolean) => { await db.exec("BEGIN"); try {
    await db.query("SELECT set_config('request.jwt.claim.sub',$1,true)", [user]); await db.exec("SET LOCAL ROLE authenticated");
    return (await db.query("SELECT rebatehq_storage.relay_storage_allowed($1,$2) AS ok", [path, write])).rows[0].ok as boolean; } finally { await db.exec("ROLLBACK"); } };
  const client = (p: typeof owner) => new RelaySession(p.actor, structuredClone(saved.get(p.actor.deviceId) ?? emptyRelay()), {
    directory: () => asRelay(db, p.actor, () => relayDirectory(db, p.actor)), page: (after, epoch) => asRelay(db, p.actor, () => relayPage(db, p.actor, after, epoch)), packPage: (pack, after) => asRelay(db, p.actor, () => relayPackPage(db, p.actor, pack, after)),
    async post(value) { await asRelay(db, p.actor, () => relayPost(db, p.actor, value)); },
    chunks: { async put(path, bytes) { if (!await allowed(p.actor.userId, path, true)) throw new Error("403"); objects.set(path, new Uint8Array(bytes)); }, async get(path) { if (!await allowed(p.actor.userId, path, false)) throw new Error("403"); return objects.get(path)!; } },
  }, async v => { saved.set(p.actor.deviceId, structuredClone(v)); }, new AbortController().signal);
  for (const p of actors) await client(p).register();
  const role = (u: string): Grid["people"][number]["role"] => u === owner.actor.userId ? "owner" : u === second.actor.userId ? "accountant" : "sales_rep";
  const root = await client(owner).rotate((await client(owner).view()).devices.map(d => ({ deviceId: d.deviceId, fingerprint: d.fingerprint })), (users, prev) => prev ?? { v: "1", namedOwner: null, people: users.map(u => ({ userId: u, role: role(u), extras: [] })), ticks: ROLE_IDS.map(r => [r, [...RECOMMENDED[r]]]) as Grid["ticks"] });
  await client(second).join(root.fingerprint); await client(rep).join(root.fingerprint);
  return { db, owner, accountant: second, rep, client, objects, saved, allowed };
}
