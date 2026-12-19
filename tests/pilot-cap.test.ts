import test from "node:test";
import assert from "node:assert/strict";
import { detailBudget, importLimit } from "../lib/studio/studio";
import { Normalizer } from "../lib/studio/rows";
import { StudioError } from "../lib/studio/formats";
import { LICENCE_LIMITS } from "../lib/licence-policy";

for (const tier of ["starter", "professional", "scale"] as const) {
  test(tier + " counts rejected rows and shares the input budget across files", () => {
    const limit = tier === "starter" ? 200_000 : 1_000_000;
    assert.equal(importLimit(tier), limit);
    assert.equal(LICENCE_LIMITS.scale.lines, 2_000_000);
    const count = detailBudget(tier);
    const file = () => new Normalizer({headerRow: 0, headerDepth: 1}, () => {}, undefined, undefined, undefined, count);
    const first = file(), second = file();
    for (const f of [first, second]) f.accept(["item", "amount"], 1, 0);
    first.accept(["P1","5","extra"], 2, 1);
    assert.equal(first.stats.rejected, 1);
    for (let i = 1; i < limit - 1; i++) count();
    second.accept(["P2","4"], 2, 1);
    assert.throws(() => second.accept(["P3","3"], 3, 2), StudioError);
    detailBudget(tier)();
  });
}
