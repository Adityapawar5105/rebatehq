// Stress test plan F6 and F7 (15 Dec 2026). F6: a file with a header and no data rows says so at the mapping step and at
// review, instead of "All required columns matched" and then "No valid rows. Fix the issues listed" with no issue listed.
// F7: the Studio can set a staged file aside while the Playground sample is loaded again, and put it back unreviewed.
import test from "node:test";
import assert from "node:assert/strict";
import { Studio } from "../lib/studio/studio";
import { StudioError } from "../lib/studio/formats";
import { VaultService } from "../lib/vault/service";
import { DEMO_BLOCKED } from "../lib/vault/demo";
import { GOVERNED } from "../lib/sharing/governed";
import { ACTIONS } from "../lib/roles/access";
import { plainText } from "../lib/i18n/core";

const HEADER = "Invoice Date,Invoice Number,Line,Customer Number,Item Number,Quantity,Extended Price,Extended Cost";
const view = async (text: string, name = "lines.csv") => { const s = new Studio(); await s.add([new File([text], name)], []); return { s, f: s.state([]).files[0] }; };

test("F6: a header-only file is flagged at mapping, is not loadable, and review names the file", async () => {
  for (const text of [HEADER, HEADER + "\n", HEADER + "\n\n,,,,,,,\n"]) {
    const { s, f } = await view(text, "empty-export.csv");
    assert.equal(f.noData, true, JSON.stringify(text));
    assert.equal(f.loadable, false);
    assert.match(plainText(f.reason!), /empty-export\.csv has a header row but no data rows/);
    const engine = { conn: { query: async () => ({ toArray: () => [{ currency: "USD" }] }) } };
    await assert.rejects(s.plan(engine as never, "scale", new AbortController().signal, () => undefined),
      (e: unknown) => e instanceof StudioError && /no data rows/.test(plainText(e.message)));
  }
});

test("F6: a file with one data row is not flagged", async () => {
  const { f } = await view(HEADER + "\n2026-10-01,1,1,C1,P1,1,100.00,80.00\n");
  assert.equal(f.noData, false);
  assert.equal(f.reason === null || !/no data rows/.test(plainText(f.reason)), true);
});

test("F7: hold() keeps a staged file through a clear and puts it back unreviewed", async () => {
  const { s } = await view(HEADER + "\n2026-10-01,1,1,C1,P1,1,100.00,80.00\n", "mine.csv");
  const putBack = s.hold();
  s.clear(); await s.add([new File(["a,b\n1,2\n"], "playground-sample.csv")], []);
  putBack();
  const state = s.state([]);
  assert.deepEqual(state.files.map(f => f.name), ["mine.csv"]);
  assert.equal(state.report, null, "a plan made before the vault changed is never reused");
});

test("F7: demoRestore runs only in a Playground worker, is classified like demoClear, and is never blocked there", async () => {
  await assert.rejects(new VaultService(() => undefined).demoRestore(() => undefined), (e: { code?: string }) => e.code === "DEMO");
  assert.equal(DEMO_BLOCKED.has("demoRestore"), false);
  assert.equal(GOVERNED.demoRestore, GOVERNED.demoClear);
  assert.deepEqual(ACTIONS.demoRestore, ACTIONS.demoClear);
});
