// Sharing programme, end of Phase 3: a sender syncs once for all the lists it sends, not once for each, and keys renewed in between are safe.
import test from "node:test";
import assert from "node:assert/strict";
import { due } from "./helpers/send-workspace";
import { change, settle, start, value, type Person } from "./helpers/two-publishers";

/** One send of `p`, with its requests counted; `before` runs ahead of the first pack that goes out. */
async function sendOnce(p: Person, before: () => Promise<void> = async () => {}) {
  const open = p.s.relaySession, n = { directory: 0, page: 0, packs: 0 }; let first = true;
  p.s.relaySession = async (signal: AbortSignal) => { const x = await open(signal), t = x.transport, d = t.directory, g = t.page, post = t.post;
    t.directory = (h?: boolean) => { n.directory++; return d(h); }; t.page = (a: string, e: string) => { n.page++; return g(a, e); };
    t.post = async (v: { action: string }) => { if (v.action === "pack") { if (first) { first = false; await before(); } n.packs++; } return post(v); }; return x; };
  try { due(p.s); await p.tick(); } finally { p.s.relaySession = open; } return n;
}
const EVERY = "UPDATE price_matrix SET price=9900 WHERE product_id='P1'; UPDATE products SET list_price=13000,current_cost=4400 WHERE product_id='P1'; INSERT INTO customers(customer_id,name) VALUES('C9','Acme'); INSERT INTO price_guardrails(id,scope,start,target,floor,tier,category,floor_from_cost) VALUES('g9','unit_price',12000,11000,10000,'T01','Valves',true)";

test("a send of many lists reads the member list and the log once or twice, not once for each list", async () => {
  const w = await start();
  try {
    const [owner, po, rep] = w.people; await change(owner, EVERY); const n = await sendOnce(owner);
    assert.ok(n.packs >= 5, String(n.packs)); assert.ok(n.directory <= 2 && n.page <= 2, JSON.stringify(n)); await settle(w);
    for (const p of [po, rep]) assert.equal(value(p, "P1"), "9900");
  } finally { await w.close(); }
});

test("keys that another Owner renews in the middle of a send: nothing goes out under the old keys, and everything arrives", async () => {
  const w = await start(["owner", "owner", "sales_rep"]);
  try {
    const [owner, second, rep] = w.people; await change(owner, EVERY); let renewed = "";
    const n = await sendOnce(owner, async () => { const s = second.session(), v = await s.view(); await s.rotate(v.devices.map((d: any) => ({ deviceId: d.deviceId, fingerprint: d.fingerprint })), (_u: string[], prev: any) => prev); renewed = s.epochId()!; });
    assert.ok(renewed); assert.ok(n.packs >= 6, "the refused send was repeated: " + n.packs); await settle(w);
    const last = (await w.db.query("SELECT DISTINCT ON (pack) pack,epoch_id::text AS e FROM public.relay_pack_version WHERE sender_device=$1::uuid AND pack<>'contracts' ORDER BY pack,version DESC", [owner.actor.deviceId])).rows as { pack: string; e: string }[];
    assert.equal(last.length, 6, "every changed list"); for (const r of last) assert.equal(r.e, renewed, r.pack);
    for (const p of w.people) assert.equal(value(p, "P1"), "9900");
  } finally { await w.close(); }
});
