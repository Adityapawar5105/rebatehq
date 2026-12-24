// Sharing programme PR 4.3: what this computer knows about the person's cloud copy. It lies beside the vault's pointer, not in the vault: noting
// "sent" in the vault would itself be a change to send. It holds ids and numbers only, never the server's half of the key.
import { z } from "zod";
const generation = z.string().regex(/^\d{1,18}$/), snapshot = z.string().max(80), sequence = z.number().int().min(0);
const RecordSchema = z.object({ v: z.literal(1),
  /** This person keeps a cloud copy from this computer. Off until they turn it on (PR 4.6). */
  on: z.boolean(),
  /** PR 4.6: the Owner's yes, as this computer last found it in the team list it verified. Every tab reads it here before it sends, also one whose vault is locked. */
  yes: z.boolean().default(false),
  /** PR 4.6: the person deleted their copy (up to this number) and asked for a new one on this computer. Without it a deleted copy stays deleted. */
  restart: sequence.nullable().default(null),
  /** PR 4.6: deleted copies whose pieces may still be in Storage. Nobody can open them; they only have to go. */
  cleanup: z.boolean().default(false),
  /** PR 4.6: since this saved vault it opens with a new passphrase or recovery code. Copies from before still open with the earlier one, so they go as soon as a vault from then on is the newest copy. */
  purge: generation.nullable().default(null),
  /** The copy this vault agrees with: it was sent from here, or opened here. */
  agreed: z.object({ version: z.uuid(), sequence }).strict().nullable(),
  /** The saved vault that copy holds. */
  sent: z.object({ snapshot, generation }).strict().nullable(),
  /** The newest saved vault with a change this person made here. Above `sent`: there is something to send. */
  edit: generation.nullable(),
  /** An upload that is not finished: `done` pieces were seen to arrive, from the first on. */
  pending: z.object({ version: z.uuid(), expected: sequence, snapshot, generation, bytes: z.number().int().min(1), done: z.number().int().min(0) }).strict().nullable(),
  /** PR 4.4: a copy that is being fetched to this computer: `done` slices of it are on disk. */
  fetching: z.object({ version: z.uuid(), done: z.number().int().min(0) }).strict().nullable().default(null),
  /** PR 4.5: another computer saved a newer copy than this vault agrees with. Kept here, so that a restart without a connection still knows it. */
  behind: z.object({ version: z.uuid(), sequence, savedAt: z.string().max(40), bytes: z.number().int().min(0) }).strict().nullable().default(null) }).strict();
export type CloudRecord = z.infer<typeof RecordSchema>;
export const EMPTY_RECORD: CloudRecord = { v: 1, on: false, yes: false, restart: null, cleanup: false, purge: null, agreed: null, sent: null, edit: null, pending: null, fetching: null, behind: null };
export const unsent = (r: CloudRecord) => r.edit !== null && (r.sent === null || BigInt(r.edit) > BigInt(r.sent.generation));
export type RecordStore = { read(): Promise<CloudRecord>; update(change: (r: CloudRecord) => CloudRecord): Promise<CloudRecord> };

const FILE = "cloud.json";
/** Every change reads the file again under a browser lock: an upload that goes on after the vault was locked here can meet another tab. */
export function recordFile(directory: FileSystemDirectoryHandle, scope: string): RecordStore {
  const parse = async () => RecordSchema.parse(JSON.parse(await (await (await directory.getFileHandle(FILE)).getFile()).text())), alone = <T>(work: () => Promise<T>) => navigator.locks.request("rebatehq-cloud-record-" + scope, work) as Promise<T>;
  // Missing or damaged, this computer knows nothing: it then never sends over a copy that is there.
  const now = () => parse().catch(() => EMPTY_RECORD);
  // PR 4.5: a file that is replaced while it is read fails to read. That is no answer: "knows nothing" would let a computer that is behind take a change. So it is read again once the writer is done.
  const read = () => parse().catch(() => alone(now));
  const write = async (r: CloudRecord) => { const out = await (await directory.getFileHandle(FILE, { create: true })).createWritable(); try { await out.write(JSON.stringify(RecordSchema.parse(r))); await out.close(); } catch (e) { await out.abort().catch(() => undefined); throw e; } };
  return { read, async update(change) { return await alone(async () => { const next = change(await now()); await write(next); return next; }); } };
}
