// Sharing programme PR 4.3: how the encrypted vault on this computer's disk becomes the pieces of a cloud copy, and back. The vault is already
// sealed with the passphrase; this second layer needs the server's half of the key, so that a copy alone gives nobody anything to try passphrases on.
import { PIECE_BYTES, PIECE_EXTRA } from "./limits";
const text = (s: string) => new TextEncoder().encode(s);
const hex = (b: ArrayBuffer) => Array.from(new Uint8Array(b), x => x.toString(16).padStart(2, "0")).join("");
export type Copy = { version: string; count: number };

/** The key of one copy: from the server's half, and tied to this copy and this person's vault in this workspace. It cannot be read back. */
export async function copyKey(share: Uint8Array, version: string, scope: string): Promise<CryptoKey> {
  const material = await crypto.subtle.importKey("raw", new Uint8Array(share), "HKDF", false, ["deriveKey"]);
  return crypto.subtle.deriveKey({ name: "HKDF", hash: "SHA-256", salt: text(version), info: text("rebatehq.vault-sync.key.v1|" + scope) }, material, { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
}
const bound = (c: Copy, n: number) => text(`rebatehq.vault-sync.piece.v1|${c.version}|${n}|${c.count}`);
export async function wrapPiece(key: CryptoKey, c: Copy, n: number, slice: Uint8Array<ArrayBuffer>): Promise<Uint8Array<ArrayBuffer>> {
  const iv = crypto.getRandomValues(new Uint8Array(12)), sealed = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv, additionalData: bound(c, n) }, key, slice)), out = new Uint8Array(12 + sealed.length);
  out.set(iv); out.set(sealed, 12); return out;
}
/** The slice again, or null when the piece is not this copy's piece number `n`, or was changed. */
export async function openPiece(key: CryptoKey, c: Copy, n: number, piece: Uint8Array<ArrayBuffer>): Promise<Uint8Array<ArrayBuffer> | null> {
  if (piece.length <= PIECE_EXTRA) return null;
  return crypto.subtle.decrypt({ name: "AES-GCM", iv: piece.slice(0, 12), additionalData: bound(c, n) }, key, piece.slice(12)).then(b => new Uint8Array(b), () => null);
}
export const sliceOf = async (file: Blob, n: number) => new Uint8Array(await file.slice(n * PIECE_BYTES, (n + 1) * PIECE_BYTES).arrayBuffer());
export const sliceHash = async (slice: Uint8Array<ArrayBuffer>) => hex(await crypto.subtle.digest("SHA-256", slice));
/** One hash for the whole copy, over the hashes of its slices: a file of 512 MiB is never held in memory, and it comes out the same after a restart. */
export const manifestHash = async (bytes: number, hashes: readonly string[]) => hex(await crypto.subtle.digest("SHA-256", text(["rebatehq.vault-sync.manifest.v1", bytes, ...hashes].join("|"))));
