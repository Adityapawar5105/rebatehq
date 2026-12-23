// Sharing programme PR 4.1: the sizes of a cloud copy of a vault. The database holds the same numbers (20261226120000_vault_sync.sql: the
// checks on vault_sync_version, the caps in vault_sync_begin and vault_sync_advance, the bucket's limit); tests/vault-sync-db.test.ts compares
// both, and these with the vault's own (lib/vault/crypto.ts). Nothing is imported: the server uses this file and must not reach the vault's code.
const CHUNK_BYTES = 1024 * 1024, MAX_VAULT_BYTES = 512 * 1024 * 1024;
/** The encrypted vault is cut into pieces of 1 MiB. Each is encrypted once more, which adds a nonce (12 bytes) and a tag (16). */
export const PIECE_BYTES = CHUNK_BYTES, PIECE_EXTRA = 28, PIECE_STORED = PIECE_BYTES + PIECE_EXTRA;
/** The largest encrypted vault: its header (at most 12 + 4096 bytes), the data, and a tag of 16 bytes for each chunk. */
export const MAX_COPY_BYTES = 12 + 4096 + MAX_VAULT_BYTES + 16 * (MAX_VAULT_BYTES / CHUNK_BYTES);
export const MAX_PIECES = Math.ceil(MAX_COPY_BYTES / PIECE_BYTES);
/** What a plan keeps in the cloud for one person, all copies together. Starter has no cloud copy. */
export const COPY_CAP: Record<"professional" | "scale", number> = { professional: 1024 ** 3, scale: 2 * 1024 ** 3 };
export const KEPT_COPIES = 3;
export const BUCKET = "vault-sync";
/** The Owner's yes in the signed grid (PR 4.6); vault_sync_ready reads it. */
export const GRID_SETTING = "vaultCopies";
/** How many pieces an encrypted vault of this size takes, and how many bytes they are in Storage. */
export const piecesOf = (bytes: number) => { const chunks = Math.ceil(bytes / PIECE_BYTES); return { chunks, stored: bytes + chunks * PIECE_EXTRA }; };
export const piecePath = (tenantId: string, userId: string, upload: string, n: number) => `${tenantId}/${userId}/${upload}/${n}`;
