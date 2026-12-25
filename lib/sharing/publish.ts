// Team sharing S3 (SHARING_DESIGN.md section 5): turning one data pack into encrypted chunks and a signed manifest, and
// back. Independent of where the chunks are stored: the publisher hands the chunks to a transport, the receiver gets them
// back and checks every one against the manifest before anything is decrypted, decompressed or applied.
//   pack rows (deterministic JSON) → gzip → chunks of CHUNK_BYTES → AES-256-GCM per chunk under a key derived from the
//   pack key, the version ID and the chunk number → SHA-256 of each encrypted chunk in the manifest.
// The manifest itself is encrypted under the pack key and signed inside the pack version (lib/relay/crypto.ts).
import { scanPack, type PackData, type PackId } from "./packs";
import { checkDelta, type DeltaData } from "./delta";
import { checkWhole, wholeRows, type WholeData } from "./whole";
import type { WholeId } from "./catalog";
import { checkMonths, type ClosedMonth } from "./months";
import { b64, buf, sha256 as hex, unb64 } from "./bytes";
import { lockDocs, unlockDocs, type DocLine, type SharedDoc } from "./documents";
import { RelayError, type Manifest } from "../relay/protocol";
import { msg } from "../i18n/core";

export const CHUNK_BYTES = 512 * 1024;
export const MAX_CHUNKS = 128;
/** The most a pack may hold uncompressed. Opening stops as soon as decompressed output passes it, so a signed but hostile
 *  manifest cannot expand a few compressed chunks into a decompression bomb in a receiving tab. */
export const MAX_JSON_BYTES = 256 * 1024 * 1024;
export type EncryptedChunk = { n: number; iv: string; ciphertext: string };
const enc = new TextEncoder();
const fail = (): never => { throw new RelayError("CONTENT", msg("relay.crypto.anAuthenticatedButInvalid")); };
export async function inflate(bytes: Uint8Array, limit: number) {
  const reader = new Blob([buf(bytes)]).stream().pipeThrough(new DecompressionStream("gzip")).getReader(), parts: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read(); if (done) break;
    total += value.length; if (total > limit) { await reader.cancel(); throw new RelayError("LIMIT", msg("share.err.tooLarge")); }
    parts.push(value);
  }
  const out = new Uint8Array(total); let at = 0; for (const p of parts) { out.set(p, at); at += p.length; p.fill(0); } return out;
}
async function pipe(bytes: Uint8Array, stream: CompressionStream) { return new Uint8Array(await new Response(new Blob([buf(bytes)]).stream().pipeThrough(stream)).arrayBuffer()); }
async function chunkKey(packKey: string, versionId: string, n: number) {
  const raw = unb64(packKey);
  try {
    const base = await crypto.subtle.importKey("raw", buf(raw), "HKDF", false, ["deriveKey"]);
    return await crypto.subtle.deriveKey({ name: "HKDF", hash: "SHA-256", salt: buf(enc.encode(versionId)), info: buf(enc.encode(JSON.stringify(["rehq.relay.packchunk.v1", n]))) }, base, { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
  } finally { raw.fill(0); }
}
const aad = (versionId: string, pack: string, n: number) => buf(enc.encode(JSON.stringify(["rehq.relay.packchunk.v1", versionId, pack, n])));

/** Seal a pack for one version: the chunks to upload and the manifest to sign. The pack is scanned first (decision 16). */
export async function sealPack(pack: PackId, data: PackData | DeltaData, packKey: string, versionId: string): Promise<{ chunks: EncryptedChunk[]; manifest: Manifest }> {
  // S4b: a delta is checked as strictly as a full pack (lib/sharing/delta.ts).
  const rows = Array.isArray(data) ? (scanPack(pack, data), data.reduce((s, d) => s + d.rows.length, 0)) : checkDelta(pack, data).parts.reduce((s, p) => s + p.rows.length + p.removed.length, 0);
  return sealJson(pack, data, rows, packKey, versionId);
}
/** 6.1: seal one whole copy, checked as strictly as a pack: the fields it may have, and that it adds up. */
export async function sealWhole<K extends WholeId>(pack: K, value: WholeData[K], packKey: string, versionId: string) {
  const v = checkWhole(pack, value); return sealJson(pack, v, wholeRows(pack, v), packKey, versionId);
}
/** 6.4: the closed months of the team travel beside the live results, in one version: whoever receives the results gets both, and nobody else. */
export async function sealResults(value: WholeData["results"], closed: readonly ClosedMonth[], packKey: string, versionId: string) {
  const live = checkWhole("results", value), months = await checkMonths(closed); return sealJson("results", { v: "2", live, closed: months }, wholeRows("results", live) + months.length, packKey, versionId);
}
/** Also reads the results as 6.1 sent them, without closed months: such a version stays the newest one until somebody sends again. */
export async function openResults(manifest: Manifest, chunks: EncryptedChunk[], packKey: string, versionId: string): Promise<{ data: WholeData["results"]; closed: ClosedMonth[] }> {
  const json = await openPackJson("results", manifest, chunks, packKey, versionId) as Record<string, unknown> | null; let read: { data: WholeData["results"]; closed: ClosedMonth[] };
  try {
    if (json?.v === "2") { if (Object.keys(json).sort().join() !== "closed,live,v") fail(); read = { data: checkWhole("results", json.live), closed: await checkMonths(json.closed) }; } else read = { data: checkWhole("results", json), closed: [] };
  } catch { return fail(); }
  if (String(wholeRows("results", read.data) + read.closed.length) !== manifest.rows) fail(); return read;
}
/** 6.3: the documents of the team. The count in the manifest is the one of the open documents only: everyone who receives the data set can read it. */
export async function sealDocs(docs: SharedDoc[], packKey: string, keys: readonly string[], versionId: string, line: DocLine) {
  const wire = await lockDocs(docs, keys, versionId, line); return sealJson("documents", wire, wire.open.length, packKey, versionId);
}
export async function openDocs(manifest: Manifest, chunks: EncryptedChunk[], packKey: string, keys: readonly string[] | null, versionId: string): Promise<{ docs: SharedDoc[]; line: DocLine }> {
  const json = await openPackJson("documents", manifest, chunks, packKey, versionId); let read: { docs: SharedDoc[]; line: DocLine };
  try { read = await unlockDocs(json, keys, versionId); } catch { return fail(); }
  if (String((json as { open: unknown[] }).open.length) !== manifest.rows) fail();
  return read;
}
async function sealJson(pack: string, data: unknown, rows: number, packKey: string, versionId: string): Promise<{ chunks: EncryptedChunk[]; manifest: Manifest }> {
  const json = enc.encode(JSON.stringify(data));
  if (json.length > MAX_JSON_BYTES) throw new RelayError("LIMIT", msg("share.err.tooLarge"));
  const contentHash = await hex(json), zipped = await pipe(json, new CompressionStream("gzip"));
  json.fill(0);
  if (Math.ceil(zipped.length / CHUNK_BYTES) > MAX_CHUNKS) throw new RelayError("LIMIT", msg("share.err.tooLarge"));
  const chunks: EncryptedChunk[] = [], entries: Manifest["chunks"] = [];
  for (let at = 0, n = 0; at < zipped.length || n === 0; at += CHUNK_BYTES, n++) {
    const iv = crypto.getRandomValues(new Uint8Array(12)), plain = zipped.subarray(at, at + CHUNK_BYTES);
    const ct = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv: buf(iv), additionalData: aad(versionId, pack, n) }, await chunkKey(packKey, versionId, n), buf(plain)));
    chunks.push({ n, iv: b64(iv), ciphertext: b64(ct) });
    entries.push({ n: String(n), bytes: String(ct.length), sha256: await hex(ct) });
  }
  zipped.fill(0);
  return { chunks, manifest: { kind: "manifest", rows: String(rows), contentHash, chunks: entries } };
}

/** Open a pack from its verified manifest and the fetched chunks. Any missing, extra, altered or reordered chunk fails. */
export async function openPack(pack: PackId, manifest: Manifest, chunks: EncryptedChunk[], packKey: string, versionId: string): Promise<PackData> {
  const data = await openPackJson(pack, manifest, chunks, packKey, versionId) as PackData;
  scanPack(pack, data);
  if (String(data.reduce((s, d) => s + d.rows.length, 0)) !== manifest.rows) fail();
  return data;
}
/** S4b: open a delta version, checked as strictly as a full pack. */
export async function openDelta(pack: PackId, manifest: Manifest, chunks: EncryptedChunk[], packKey: string, versionId: string): Promise<DeltaData> {
  const d = checkDelta(pack, await openPackJson(pack, manifest, chunks, packKey, versionId));
  if (String(d.parts.reduce((s, p) => s + p.rows.length + p.removed.length, 0)) !== manifest.rows) fail();
  return d;
}
/** 6.1: open one whole copy. */
export async function openWhole<K extends WholeId>(pack: K, manifest: Manifest, chunks: EncryptedChunk[], packKey: string, versionId: string): Promise<WholeData[K]> {
  const json = await openPackJson(pack, manifest, chunks, packKey, versionId); let v: WholeData[K];
  try { v = checkWhole(pack, json); } catch { return fail(); }
  if (String(wholeRows(pack, v)) !== manifest.rows) fail();
  return v;
}
async function openPackJson(pack: string, manifest: Manifest, chunks: EncryptedChunk[], packKey: string, versionId: string): Promise<unknown> {
  if (chunks.length !== manifest.chunks.length || !manifest.chunks.length) fail();
  const parts: Uint8Array[] = [];
  for (const [i, entry] of manifest.chunks.entries()) {
    const c = chunks.find(x => x.n === i);
    if (!c || entry.n !== String(i)) fail();
    const ct = unb64(c!.ciphertext);
    if (String(ct.length) !== entry.bytes || await hex(ct) !== entry.sha256) fail();
    try { parts.push(new Uint8Array(await crypto.subtle.decrypt({ name: "AES-GCM", iv: buf(unb64(c!.iv)), additionalData: aad(versionId, pack, i) }, await chunkKey(packKey, versionId, i), buf(ct)))); }
    catch { throw new RelayError("DECRYPT", msg("relay.crypto.thisSignedItemCould")); }
  }
  const zipped = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0; for (const p of parts) { zipped.set(p, at); at += p.length; p.fill(0); }
  let json: Uint8Array;
  try { json = await inflate(zipped, MAX_JSON_BYTES); } catch (error) { if (error instanceof RelayError && error.code === "LIMIT") throw error; return fail(); } finally { zipped.fill(0); }
  if (await hex(json) !== manifest.contentHash) fail();
  try { return JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(json)); } catch { return fail(); } finally { json.fill(0); }
}
