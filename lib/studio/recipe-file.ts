// Playground phase 3: a column recipe file. The owner checks an export in the Playground, keeps the column choices as
// a small file and loads it into their own vault in the pilot, so the first real import matches the columns at once.
// The file holds header names and field choices only: never a row, a value, a file name or a total.
import { fingerprint, type Kind } from "./formats";
import { recipeSettings, type Recipe } from "./studio";

export const RECIPE_FORMAT = "rebatehq-column-recipe";
import { RECIPE_FILE_MAX_BYTES } from "./recipe-limit";
export { RECIPE_FILE_MAX_BYTES };
const MAX_HEADERS = 500, MAX_HEADER_CHARS = 200;

export type RecipeFile = { format: typeof RECIPE_FORMAT; version: 1; name: string; headers: string[]; settings: Recipe["settings"] };

/** The recipe file's text. `headers` are the column names the recipe was made from; the profile is rebuilt from them on load. */
export function recipeFileText(recipe: Omit<Recipe, "id">, headers: string[]): string {
  const { sourceCurrency: _c, fxRate: _f, ...settings } = recipe.settings;
  const file: RecipeFile = { format: RECIPE_FORMAT, version: 1, name: recipe.name, headers, settings };
  return JSON.stringify(file, null, 2) + "\n";
}

/** Reads a recipe file. Null when it is not one, is too large, or its parts do not agree. */
export function parseRecipeFile(text: string): Omit<Recipe, "id"> | null {
  if (typeof text !== "string" || new TextEncoder().encode(text).length > RECIPE_FILE_MAX_BYTES) return null;
  let raw: unknown;
  try { raw = JSON.parse(text); } catch { return null; }
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const f = raw as Record<string, unknown>;
  if (f.format !== RECIPE_FORMAT || f.version !== 1) return null;
  const name = typeof f.name === "string" ? f.name.trim() : "";
  if (!name || name.length > 80) return null;
  const headers = f.headers;
  if (!Array.isArray(headers) || headers.length === 0 || headers.length > MAX_HEADERS || !headers.every(h => typeof h === "string" && h.length <= MAX_HEADER_CHARS)) return null;
  const settings = recipeSettings(structuredClone(f.settings));
  if (!settings) return null;
  if (settings.mapping) for (const source of Object.values(settings.mapping)) if ("index" in source && source.index >= headers.length) return null;
  const { sourceCurrency: _c, fxRate: _f, ...portable } = settings;
  return { name, profile: fingerprint(settings.kind as Kind, headers as string[]), settings: portable as Recipe["settings"] };
}
