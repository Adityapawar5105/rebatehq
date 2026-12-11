// The list prices the open Playground shows must be the ones blueprint item 37 approved.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { LIST_PRICE_MONTHLY_USD } from "../lib/plans";

test("the Playground's list prices match blueprint item 37", () => {
  const item = readFileSync("BLUEPRINT.md", "utf8").split("\n").find(line => line.startsWith("37. "));
  assert.ok(item, "blueprint item 37 is missing");
  const usd = (n: number) => "$" + n.toLocaleString("en-US");
  const { starter, professional, scale } = LIST_PRICE_MONTHLY_USD;
  assert.ok(item!.includes(`${usd(starter)} / ${usd(professional)} / ${usd(scale)} a month`), "item 37 names other monthly prices");
  assert.ok(item!.includes(`${usd(starter * 12)}, ${usd(professional * 12)} and ${usd(scale * 12)} a year`), "item 37 names other yearly prices");
});
