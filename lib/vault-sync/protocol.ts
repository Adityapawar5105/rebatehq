// Sharing programme PR 4.2: what a computer and the server say to each other about a person's own vault copies. Numbers, ids and a hash only.
import { z } from "zod";
import { MAX_PIECES, PIECE_STORED } from "./limits";
const id = z.uuid(), sequence = z.number().int().min(0).max(Number.MAX_SAFE_INTEGER - 1), hash = z.string().regex(/^[0-9a-f]{64}$/);
export const WRITES = {
  /** Reserves an upload that follows copy number `expected` (0: there is none yet). */
  begin: z.object({ deviceId: id, expected: sequence, chunks: z.number().int().min(1).max(MAX_PIECES), bytes: z.number().int().min(1).max(MAX_PIECES * PIECE_STORED) }).strict(),
  /** Makes a finished upload the newest copy, unless another computer saved one in between. */
  advance: z.object({ deviceId: id, version: id, expected: sequence, manifestHash: hash }).strict(),
  /** `all`: delete my cloud copy. Otherwise only the copies before the newest. */
  drop: z.object({ deviceId: id, all: z.boolean() }).strict(),
  /** Forgets replaced copies whose pieces this computer has deleted from Storage. */
  tidy: z.object({ deviceId: id }).strict(),
};
export type WriteAction = keyof typeof WRITES;
export type Write = { [K in WriteAction]: { action: K; input: z.infer<(typeof WRITES)[K]> } }[WriteAction];
const Copy = z.object({ version: id, sequence, chunks: z.number().int(), bytes: z.number().int(), manifestHash: hash, deviceId: id, savedAt: z.string() }).strict();
export type VaultCopy = z.infer<typeof Copy>;
/** `ready`: this computer may save and open copies now. `sequence` goes on after a delete, so it can be above zero with no copy. */
export const HeadSchema = z.object({ ready: z.boolean(), sequence, copies: z.array(Copy), replaced: z.array(z.object({ version: id, chunks: z.number().int() }).strict()) }).strict();
export type VaultHead = z.infer<typeof HeadSchema>;
export type SyncErrorCode = "OFF" | "ACCESS" | "SIGNIN" | "CONFLICT" | "INCOMPLETE" | "FULL" | "LIMIT";
