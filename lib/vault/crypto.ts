import { VaultError } from "./protocol";
import { msg } from "../i18n/core";
export const ITERATIONS = 600_000, CHUNK_BYTES = 1024 * 1024;
/** The largest snapshot the envelope holds (512 chunks, 512 MiB); a bigger vault cannot be saved. */
export const MAX_VAULT_BYTES = 512 * CHUNK_BYTES;
/** From this share of the limit the app warns (review flaw 11). */
export const NEAR_VAULT_BYTES = Math.floor(MAX_VAULT_BYTES * 0.85);
const MAGIC = new TextEncoder().encode("MDVAULT1");
export const buffer = (value: Uint8Array) => new Uint8Array(value).buffer;
export const hex = (value: ArrayBuffer) => Array.from(new Uint8Array(value), x => x.toString(16).padStart(2, "0")).join("");
export const digest = async (value: Uint8Array | string) => hex(await crypto.subtle.digest("SHA-256", typeof value === "string" ? new TextEncoder().encode(value) : buffer(value)));
const b64 = (value: Uint8Array) => btoa(String.fromCharCode(...value));
const unb64 = (value: string) => Uint8Array.from(atob(value), c => c.charCodeAt(0));
type Wrap = { iv: string; ciphertext: string };
type Slots = { id: string; recoverySalt: string; primary: Wrap; recovery: Wrap };
export type Key = { key: CryptoKey; salt: string; slots?: Slots };
export type Envelope = { format: 1 | 2; slots?: Slots; bytes: number; chunkBytes: number; iterations: number; salt: string; iv: string; scope: string; sequence: string };
export async function deriveKey(passphrase: string, salt = b64(crypto.getRandomValues(new Uint8Array(16)))): Promise<Key> {
  if (typeof passphrase !== "string" || passphrase.length < 12 || passphrase.length > 256) throw new VaultError("PASSPHRASE", msg("vault.crypto.useAPassphraseOf"));
  const raw = unb64(salt); if (raw.length !== 16) throw new VaultError("FORMAT", msg("vault.crypto.invalidVaultKeySettings"));
  const material = await crypto.subtle.importKey("raw", new TextEncoder().encode(passphrase), "PBKDF2", false, ["deriveKey"]);
  const key = await crypto.subtle.deriveKey({ name: "PBKDF2", salt: buffer(raw), iterations: ITERATIONS, hash: "SHA-256" }, material, { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
  return { key, salt };
}
// The envelope is authenticated with every chunk. Each credential protects
// the same random data key under an independent salt and purpose.
function context(scope: string, id: string, purpose: string) {
  return new TextEncoder().encode(JSON.stringify(["RebateHQ", 2, scope, id, purpose]));
}
async function wrap(raw: Uint8Array<ArrayBuffer>, key: Key, additionalData: Uint8Array<ArrayBuffer>): Promise<Wrap> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const encrypted = await crypto.subtle.encrypt({ name: "AES-GCM", iv, additionalData }, key.key, raw);
  return { iv: b64(iv), ciphertext: b64(new Uint8Array(encrypted)) };
}
async function dataKey(raw: Uint8Array<ArrayBuffer>, salt: string, slots: Slots): Promise<Key> {
  try {
    const key = await crypto.subtle.importKey("raw", raw, "AES-GCM", false, ["encrypt", "decrypt"]);
    return {key, salt, slots};
  } finally { raw.fill(0); }
}
export async function enrolledKey(passphrase: string, code: string, scope: string): Promise<Key> {
  if (!/^[0-9A-F]{40}$/.test(code) || code === passphrase) throw new VaultError("PASSPHRASE", msg("recovery.invalid"));
  const primary = await deriveKey(passphrase), recovery = await deriveKey(code);
  const id = crypto.randomUUID(), raw = crypto.getRandomValues(new Uint8Array(32));
  try {
    const slots = { id, recoverySalt: recovery.salt,
      primary: await wrap(raw, primary, context(scope, id, "primary")),
      recovery: await wrap(raw, recovery, context(scope, id, "recovery")) };
    return await dataKey(raw, primary.salt, slots);
  } finally { raw.fill(0); }
}
async function openKey(secret: string, meta: Envelope, recovery: boolean) {
  if (meta.format === 1 && !recovery) return deriveKey(secret, meta.salt);
  const slots = meta.slots;
  if (meta.format !== 2 || !slots || typeof slots.id !== "string") throw new Error("format");
  const purpose = recovery ? "recovery" : "primary", slot = slots[purpose];
  const salt = recovery ? slots.recoverySalt : meta.salt;
  if (typeof salt !== "string" || unb64(salt).length !== 16 || unb64(slot.iv).length !== 12 || unb64(slot.ciphertext).length !== 48) throw new Error("settings");
  const wrapping = await deriveKey(secret, salt);
  const raw = await crypto.subtle.decrypt({ name: "AES-GCM", iv: buffer(unb64(slot.iv)),
    additionalData: context(meta.scope, slots.id, purpose) }, wrapping.key, buffer(unb64(slot.ciphertext)));
  return dataKey(new Uint8Array(raw), meta.salt, slots);
}

function iv(prefix: Uint8Array, index: number) { const bytes = new Uint8Array(12); bytes.set(prefix); new DataView(bytes.buffer).setUint32(8, index); return bytes; }
function aad(header: Uint8Array, index: number) { const bytes = new Uint8Array(header.length + 4); bytes.set(header); new DataView(bytes.buffer).setUint32(header.length, index); return bytes; }
export async function readHeader(source: Blob, scope: string) {
  const prefix = new Uint8Array(await source.slice(0, 12).arrayBuffer());
  if (prefix.length !== 12 || !MAGIC.every((b, i) => prefix[i] === b)) throw new Error("format");
  const length = new DataView(prefix.buffer).getUint32(8);
  if (length < 1 || length > 4096) throw new Error("header");
  const header = new Uint8Array(await source.slice(0, 12 + length).arrayBuffer());
  const meta: Envelope = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(header.subarray(12)));
  if ((meta.format !== 1 && meta.format !== 2) || meta.scope !== scope || meta.iterations !== ITERATIONS || meta.chunkBytes !== CHUNK_BYTES ||
      !Number.isSafeInteger(meta.bytes) || meta.bytes < 1 || meta.bytes > MAX_VAULT_BYTES || !/^\d{1,18}$/.test(meta.sequence) ||
      typeof meta.salt !== "string" || typeof meta.iv !== "string" || unb64(meta.salt).length !== 16 || unb64(meta.iv).length !== 8 ||
      source.size !== header.length + meta.bytes + 16 * Math.ceil(meta.bytes / CHUNK_BYTES)) throw new Error("settings");
  return { header, meta };
}
export type CipherSink = { write(data: Uint8Array<ArrayBuffer>): Promise<unknown>; close(): Promise<unknown>; abort(): Promise<unknown> };
export async function encrypt(bytes: Uint8Array, sink: CipherSink, key: Key, scope: string, sequence: string) {
  const prefix = crypto.getRandomValues(new Uint8Array(8));
  const meta: Envelope = { format: key.slots ? 2 : 1, slots: key.slots, bytes: bytes.length, chunkBytes: CHUNK_BYTES, iterations: ITERATIONS, salt: key.salt, iv: b64(prefix), scope, sequence };
  const json = new TextEncoder().encode(JSON.stringify(meta));
  const header = new Uint8Array(12 + json.length); header.set(MAGIC); new DataView(header.buffer).setUint32(8, json.length); header.set(json, 12);
  try {
    if (!bytes.length || bytes.length > MAX_VAULT_BYTES) throw new Error("size");
    await sink.write(header);
    for (let at = 0, index = 0; at < bytes.length; at += CHUNK_BYTES, index++) {
      const encrypted = await crypto.subtle.encrypt({ name: "AES-GCM", iv: buffer(iv(prefix, index)), additionalData: buffer(aad(header, index)) }, key.key, buffer(bytes.subarray(at, at + CHUNK_BYTES)));
      await sink.write(new Uint8Array(encrypted));
    }
    await sink.close();
  } catch (error) { await sink.abort().catch(() => undefined); throw error; }
}
/** PR 4.5: the open vault's key also opens this file: same salt, same slots. A new passphrase or recovery code on the other computer changes them. */
const sameKey = (meta: Envelope, key: Key) => meta.salt === key.salt && JSON.stringify(meta.slots ?? null) === JSON.stringify(key.slots ?? null);
export const opensWith = async (source: Blob, scope: string, key: Key) => await readHeader(source, scope).then(h => sameKey(h.meta, key), () => false);
export async function decrypt(source: Blob, passphrase: string | Key, scope: string, recovery = false, verifyOnly = false) {
  let bytes: Uint8Array | undefined;
  try {
    const { header, meta } = await readHeader(source, scope), key = typeof passphrase === "string" ? await openKey(passphrase, meta, recovery) : sameKey(meta, passphrase) ? passphrase : null, prefix = unb64(meta.iv);
    if (!key) throw new Error("key");
    bytes = new Uint8Array(verifyOnly ? 0 : meta.bytes);
    for (let at = header.length, out = 0, index = 0; out < meta.bytes; index++) {
      const length = Math.min(CHUNK_BYTES, meta.bytes - out);
      const encrypted = await source.slice(at, at + length + 16).arrayBuffer();
      const plain = await crypto.subtle.decrypt({ name: "AES-GCM", iv: buffer(iv(prefix, index)), additionalData: buffer(aad(header, index)) }, key.key, encrypted);
      if (!verifyOnly) bytes.set(new Uint8Array(plain), out);
      new Uint8Array(plain).fill(0); at += length + 16; out += length;
    }
    return { bytes, key, sequence: meta.sequence };
  } catch { bytes?.fill(0); throw new VaultError("UNLOCK_FAILED", msg("vault.crypto.wrongPassphraseOrDamaged")); }
}
