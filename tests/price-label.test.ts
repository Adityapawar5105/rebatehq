// Sharing programme PR 5.4 (24 Dec 2026): "Prices updated 3 minutes ago by Priya" says when somebody changed a price, on every computer.
import test from "node:test";
import assert from "node:assert/strict";
import { ago } from "../lib/i18n/core";
import { PACKS } from "../lib/sharing/packs";
import { PRICE_PACKS, latest, type Line } from "../lib/sharing/history";
import { workspace } from "./helpers/send-workspace";
import { send, setPrice } from "./helpers/two-publishers";

test("how long ago, in words, up to a week", () => {
  const now = Date.parse("2026-12-24T12:00:00Z"), at = (min: number) => new Date(now - min * 60_000).toISOString();
  assert.deepEqual([-5, 0, 0.9, 1, 3, 59, 60, 125, 1439, 1440, 6 * 1440].map(m => ago("en", at(m), now)), ["just now", "just now", "just now", "1 minute ago", "3 minutes ago", "59 minutes ago", "1 hour ago", "2 hours ago", "23 hours ago", "1 day ago", "6 days ago"]);
  assert.equal(ago("en", at(7 * 1440), now), null); assert.equal(ago("en", "not a time", now), null);
  assert.equal(ago("es", at(3), now), "hace 3 minutos"); assert.equal(ago("fr", at(3), now), "il y a 3 minutes");
});

test("the newest change counts, by the name the team knows, and no cost is among prices", () => {
  const l = (at: number, user: string, name: string, id = "x"): Line => ({ id, part: 0, key: "k", at, seen: 0, user, name, kind: "edit", before: [], after: [], n: 0 });
  assert.equal(latest([], "me", new Map()), null);
  assert.deepEqual(latest([l(1000, "p", "Priya"), l(3000, "a", "Someone"), l(2000, "p", "Priya")], "p", new Map([["a", "Adi"]])), { at: "1970-01-01T00:00:03.000Z", name: "Adi", you: false });
  assert.equal(latest([l(5, "p", "Priya")], "p", new Map())!.you, true);
  for (const p of PRICE_PACKS) assert.equal(PACKS[p].cost, false, p);
});

test("the label follows the last price change on both computers, and sending the prices again does not count", async () => {
  const w = await workspace(["owner", "pricing_owner", "sales_rep"]);
  try {
    const [owner, po, rep] = w.people; await rep.sync(); for (let i = 0; i < 3; i++) await po.tick(); const prices = async (p: typeof rep) => (await p.s.shareState()).prices;
    const from = Date.now(); await w.edit(owner, 9900); await send(owner); await rep.sync(); assert.equal(rep.price(), "9900");
    const told = await prices(rep), own = await prices(owner);
    assert.ok(told && Math.abs(Date.parse(told.at) - from) < 60_000); assert.equal(told.you, false); assert.ok(told.name); assert.equal(own!.you, true); assert.equal(own!.at, told.at);
    // A change that has not been sent yet counts on the computer where it was made (the person may be offline); the others do not know it.
    const later = JSON.stringify(told); await setPrice(po, "P1", 9800); const waiting = (await prices(po))!; assert.equal(waiting.you, true); assert.ok(waiting.at > told.at, "the edit counts before it is sent"); assert.equal(JSON.stringify(await prices(rep)), later);
    // New access for everyone sends every price again. Nobody changed one, so the label stays.
    const version = async () => (await rep.s.shareState()).books.find((b: { pack: string }) => b.pack === "book").version, before = await version();
    await owner.s.gridChange([{ kind: "ticks", role: "sales_rep", packs: ["items", "book", "guards"] }]); await owner.tick(); await rep.sync();
    assert.notEqual(await version(), before, "the prices were sent again"); assert.deepEqual(await prices(rep), told);
    // The second person who sends prices: now it is their name, also on the Owner's computer.
    await w.edit(po, 9700); await send(po); await rep.sync(); await owner.tick(); assert.equal(rep.price(), "9700");
    const next = (await prices(rep))!, seen = (await prices(owner))!; assert.ok(next.at >= told.at); assert.notEqual(next.name, told.name); assert.equal(seen.you, false); assert.equal(seen.name, next.name); assert.equal((await prices(po))!.you, true);
  } finally { await w.close(); }
});
