// Sharing programme PR 4.7a: someone who starts again on the same computer ("Delete this device's vault") gets back into the team.
import "./helpers/locks";
import test from "node:test";
import assert from "node:assert/strict";
import { stored, workspace } from "./helpers/send-workspace";

const roles = ["owner", "pricing_owner", "sales_rep"] as [any, any, any];

test("a new vault on a known computer is refused, with a code the page acts on; as a new, approved computer it gets the team's prices and still no cost", async () => {
  const w = await workspace(roles);
  try {
    const [boss, , rep] = w.people; await rep.sync(); assert.equal(rep.price(), "10500"); const fresh = await w.backup(rep), tables = ["relay_state", "shared_books", "shared_pack_rows", "price_matrix", "products"]; for (const t of tables) fresh.query(`DELETE FROM ${t}`);
    // The same computer: the server keeps the key it knows.
    for (const t of tables) rep.c.query(`DELETE FROM ${t}`); const auto = () => rep.s.relayAction(rep.session(), { action: "relayAuto", data: {} });
    for (let i = 0; i < 2; i++) await assert.rejects(auto(), (e: any) => e.code === "DEVICE", "asked again, the answer is the same"); assert.equal(stored(rep.c).epochs.length, 0);
    // "Ask for approval again": the same vault under a new id, approved by the Owner.
    const back = await w.restore(2, fresh); assert.notEqual(back.actor.deviceId, rep.actor.deviceId); await back.session().register(); boss.s.relayOn = true; boss.s.autoRotateAt = 0; for (let i = 0; i < 2; i++) await boss.tick(); await back.s.relayAction(back.session(), { action: "relayAuto", data: {} }); await back.sync();
    assert.equal(back.price(), "10500"); assert.equal(Number((back.c.query("SELECT count(*) AS n FROM products WHERE current_cost IS NOT NULL") as any).toArray()[0].n), 0, "a Sales Rep never gets cost");
  } finally { await w.close(); }
});
