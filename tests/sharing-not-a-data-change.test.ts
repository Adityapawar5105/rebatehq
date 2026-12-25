// Found by the team simulation (25 Dec 2026): what sharing saves for itself in the background counted as a change of the vault. A person who had
// just reviewed an import was told "The vault changed after this batch was reviewed", and finished leak results were thrown away, for nothing they
// could see. The check itself stays (tests/state.test.ts): a price that arrives from the team is a change.
import test from "node:test";
import assert from "node:assert/strict";
import { workspace, due } from "./helpers/send-workspace";
import type { Grid } from "../lib/relay/protocol";

const renew = async (p: Awaited<ReturnType<typeof workspace>>["people"][number]) => { const x = p.session(), v = await x.view(); await x.rotate(v.devices.map((d: { deviceId: string; fingerprint: string }) => ({ deviceId: d.deviceId, fingerprint: d.fingerprint })), (_: string[], g: Grid | null) => g!); await p.s.publishAll(x, true); };
test("a sync, a send, new keys and the shared copies leave a reviewed import valid; a price that arrives from the team does not", async () => {
  const w = await workspace(["owner", "pricing_owner", "sales_rep"]); try {
    const [owner, second] = w.people; for (const p of w.people) await p.tick();
    owner.c.query("INSERT INTO rebate_programs VALUES('p1','CUST-1','Growth','C1','retroactive','additional',DATE '2026-01-01',DATE '2026-12-31','','',true,NULL,NULL,'x','2026-01-01',NULL);INSERT INTO rebate_tiers VALUES('p1',0,NULL,2000,NULL)"); owner.s.dataVersion++;
    const before = { first: owner.s.dataVersion, other: second.s.dataVersion }, results = owner.s.leakCache = { engine: owner.s.engine, version: owner.s.dataVersion, results: new Map(), tables: null };
    await owner.tick(); assert.equal((await w.versions("supplier")).length, 1, "nothing was sent, so nothing is shown here"); await owner.tick(); await second.tick(); await renew(owner); await owner.tick(); await second.tick();
    assert.deepEqual({ first: owner.s.dataVersion, other: second.s.dataVersion }, before, "the vault counts as changed"); assert.equal(owner.s.leakCache, results, "finished results were thrown away");
    await w.edit(second, 11100); due(second.s); await second.tick(); await owner.tick(); assert.equal(owner.price(), "11100"); assert.ok(owner.s.dataVersion > before.first, "a new price must count");
  } finally { await w.close(); }
});
test("a role change that arrives from the team leaves a reviewed import and a finished monthly check valid", async () => {
  const w = await workspace(["owner", "pricing_owner", "sales_rep"]); try {
    const [owner, second] = w.people, first = owner.s.dataVersion, roles = (p: typeof owner) => p.c.query("SELECT role FROM role_assignments WHERE user_id='" + w.people[2].actor.userId + "'").toArray().map(r => String(r.role));
    for (const p of [owner, second]) await p.tick(); assert.deepEqual(roles(second), ["sales_rep"], "the first list of the team"); assert.equal(owner.s.dataVersion, first, "the first list counts as a change");
    const before = [first, second.s.dataVersion]; // the second person took in the team's prices just now, which is one
    const x = owner.session(), v = await x.view(); await x.rotate(v.devices.map((d: { deviceId: string; fingerprint: string }) => ({ deviceId: d.deviceId, fingerprint: d.fingerprint })), (_: string[], g: Grid | null) => ({ ...g!, people: g!.people.map(p => p.userId === w.people[2].actor.userId ? { ...p, role: "accountant" as const } : p) }));
    for (const p of [owner, second]) await p.tick(); assert.deepEqual([roles(owner), roles(second)], [["accountant"], ["accountant"]]); assert.deepEqual([owner.s.dataVersion, second.s.dataVersion], before, "the vault counts as changed");
  } finally { await w.close(); }
});
