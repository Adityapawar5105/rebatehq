// The public licence key that the vault worker embeds (QA report of 10 Dec 2026, RHQ-01).
// `pnpm dev` and `pnpm build` run scripts/build-spike.mjs as a package script before Next.js has read .env.local,
// so a key that lived only in .env.local used to be embedded as an empty string, and the lab then refused its own
// licence ("The licence reply could not be verified"). The key now comes from the shell first, then .env.local, then
// .env (the order Next.js uses). A lab build with no key anywhere stops with a clear message instead.
import { existsSync, readFileSync } from "node:fs";
import { parseEnv } from "node:util";
import path from "node:path";

export const LICENCE_KEY_NAME = "NEXT_PUBLIC_LICENCE_VERIFY_KEY";

/** Returns the key to embed and where it came from. Throws when the lab is enabled and there is no key. */
export function licenceKeyForWorker(root, env = process.env) {
  const files = {};
  for (const name of [".env.local", ".env"]) {
    const file = path.join(root, name);
    if (!existsSync(file)) continue;
    for (const [key, value] of Object.entries(parseEnv(readFileSync(file, "utf8")))) if (!(key in files)) files[key] = { value, name };
  }
  const found = (name) => env[name] ? { value: env[name], name: "the environment" } : files[name]?.value ? files[name] : null;
  const key = found(LICENCE_KEY_NAME);
  const lab = found("VAULT_LAB_ENABLED")?.value === "true";
  if (!key && lab) {
    throw new Error(
      `${LICENCE_KEY_NAME} is not set, so the lab worker could not verify its licence. Add it to .env.local, ` +
      "or create a matching key set with scripts/control-plane-keys.mjs, then run the build again.");
  }
  return { key: key?.value ?? "", source: key?.name ?? "not set" };
}
