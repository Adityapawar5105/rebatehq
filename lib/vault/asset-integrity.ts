import { msg } from "../i18n/core";
// Pins are embedded in the owning worker at build time, never fetched from a
// mutable manifest beside the asset. This protects asset-only tampering, not a
// compromised application deployment that replaces both code and pins.
export type AssetPin = { integrity: string; bytes: number };
declare const __DUCKDB_ASSET_PINS__: Record<string, AssetPin>;
const pins = typeof __DUCKDB_ASSET_PINS__ === "undefined" ? {} : __DUCKDB_ASSET_PINS__;
/** The build-time pin of an asset (7F-2: also the Parquet extension under extensions/). */
export const assetPin = (name: string): AssetPin | undefined => pins[name];
export async function verifyAsset(bytes: ArrayBuffer, pin: AssetPin) {
  if (!pin || !/^sha256-[A-Za-z0-9+/]{43}=$/.test(pin.integrity) || bytes.byteLength !== pin.bytes) throw new Error(msg("vault.assets.localEngineAssetIntegrity2"));
  const hash = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
  if ("sha256-" + btoa(String.fromCharCode(...hash)) !== pin.integrity) throw new Error(msg("vault.assets.localEngineAssetIntegrity"));
}
declare const __ENGINE_GZIP__: boolean | undefined;
/** Open Playground build: .wasm engine files are served gzipped (the static host's 25 MiB file limit). */
const engineGzip = typeof __ENGINE_GZIP__ !== "undefined" && __ENGINE_GZIP__;
/** Unzips gzip bytes; bytes the host already decoded (Content-Encoding) are returned as they are. */
export async function gunzipIfNeeded(bytes: ArrayBuffer): Promise<ArrayBuffer> {
  const head = new Uint8Array(bytes, 0, Math.min(2, bytes.byteLength));
  if (head[0] !== 0x1f || head[1] !== 0x8b) return bytes;
  return new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream("gzip"))).arrayBuffer();
}
export async function verifiedAssetUrl(name: string): Promise<string> {
  const pin = pins[name];
  if (!pin || !/^[a-z0-9.-]+\.(?:wasm|js)$/.test(name)) throw new Error(msg("vault.assets.missingLocalEngineAsset"));
  const zipped = engineGzip && name.endsWith(".wasm");
  // A zipped file has no pin of its own: the unzipped bytes are checked against the engine's pin below.
  const response = await fetch(new URL("/spike/" + name + (zipped ? ".gz" : ""), self.location.origin), {
    ...(zipped ? {} : { integrity: pin.integrity }), credentials: "omit", redirect: "error",
    referrerPolicy: "no-referrer", signal: AbortSignal.timeout(zipped ? 60_000 : 30_000),
  });
  if (!response.ok) throw new Error(msg("vault.assets.localEngineAssetUnavailable"));
  const bytes = zipped ? await gunzipIfNeeded(await response.arrayBuffer()) : await response.arrayBuffer();
  await verifyAsset(bytes, pin); // Also checks size; tests exercise this without native Fetch SRI.
  return URL.createObjectURL(new Blob([bytes], { type: name.endsWith(".wasm") ? "application/wasm" : "text/javascript" }));
}
