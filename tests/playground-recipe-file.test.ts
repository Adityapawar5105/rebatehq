// Open Playground Phase 3 (blueprint section 22, item 44 (5)): the column recipe file the owner keeps for the pilot.
import test from "node:test";
import assert from "node:assert/strict";
import { Studio } from "../lib/studio/studio";
import { RECIPE_FILE_MAX_BYTES, RECIPE_FORMAT, parseRecipeFile, recipeFileText } from "../lib/studio/recipe-file";
import { DEMO_BLOCKED } from "../lib/vault/demo";
import { VaultService } from "../lib/vault/service";

const CSV = "Invoice Date,Invoice Number,Line,Customer Number,Item Number,Quantity,Extended Price,Extended Cost,Freight\n"
  + "2026-10-01,10001,1,C-SECRET-77,ITEM-PRIVATE-9,2,4321.98,80.00,0\n2026-10-02,10002,1,C100,ITEM-1,3,150.00,90.00,12.34\n";

async function exported() {
  const studio = new Studio(); await studio.add([new File([CSV], "acme-confidential-export.csv")], []);
  const id = studio.state([]).files[0].id;
  await studio.update(id, { confirmed: true });
  const { recipe, headers } = studio.recipeExport(id, "Invoice lines from the Playground");
  return { recipe, headers, text: recipeFileText(recipe, headers) };
}

test("the recipe file holds header names and field choices only, never a row, a value or the file name", async () => {
  const { text, recipe, headers } = await exported();
  const file = JSON.parse(text);
  assert.deepEqual(Object.keys(file).sort(), ["format", "headers", "name", "settings", "version"]);
  assert.equal(file.format, RECIPE_FORMAT);
  assert.deepEqual(headers, ["Invoice Date", "Invoice Number", "Line", "Customer Number", "Item Number", "Quantity", "Extended Price", "Extended Cost", "Freight"]);
  for (const secret of ["C-SECRET-77", "ITEM-PRIVATE-9", "4321.98", "12.34", "acme", "confidential", "10001"]) assert.equal(text.includes(secret), false, `the recipe file carries ${secret}`);
  assert.equal("sourceCurrency" in file.settings || "fxRate" in file.settings, false);
  assert.equal(file.settings.role, "sales_history");
  assert.ok(file.settings.mapping && Object.keys(file.settings.mapping).length > 4);
  // Loading it back gives the same recipe the Playground made, so the pilot's first import matches these columns.
  const loaded = parseRecipeFile(text)!;
  assert.equal(loaded.profile, recipe.profile);
  assert.deepEqual(loaded.settings.mapping, recipe.settings.mapping);
  const studio = new Studio(); await studio.add([new File([CSV], "next-month.csv")], [{ id: "r1", ...loaded }]);
  assert.equal(studio.state([{ id: "r1", ...loaded }]).files[0].appliedRecipe, "Invoice lines from the Playground");
});

test("a file that is not a recipe, is damaged or is too large is refused", async () => {
  const { text } = await exported();
  const file = JSON.parse(text);
  assert.equal(parseRecipeFile("not json"), null);
  assert.equal(parseRecipeFile(JSON.stringify({ ...file, format: "something-else" })), null);
  assert.equal(parseRecipeFile(JSON.stringify({ ...file, version: 2 })), null);
  assert.equal(parseRecipeFile(JSON.stringify({ ...file, name: "" })), null);
  assert.equal(parseRecipeFile(JSON.stringify({ ...file, headers: [] })), null);
  assert.equal(parseRecipeFile(JSON.stringify({ ...file, headers: file.headers.slice(0, 3) })), null, "a mapped column past the headers");
  assert.equal(parseRecipeFile(JSON.stringify({ ...file, settings: { ...file.settings, delimiter: "|x" } })), null);
  assert.equal(parseRecipeFile(JSON.stringify({ ...file, settings: { ...file.settings, kind: "exe" } })), null);
  assert.equal(parseRecipeFile(text + " ".repeat(RECIPE_FILE_MAX_BYTES)), null);
});

test("the Playground writes a recipe file but never loads one; a saved vault does", async () => {
  assert.equal(DEMO_BLOCKED.has("recipeExport"), false);
  assert.equal(DEMO_BLOCKED.has("recipeImport"), true);
  const s = new VaultService(() => undefined);
  await assert.rejects(s.recipeImport("{}"), (e: { code?: string }) => e.code === "RECIPE");
});
