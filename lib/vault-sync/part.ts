// Sharing programme PR 4.4: the file a cloud copy is written into while it arrives, beside the vault's own files. Written in place and flushed, so
// what the record counts as done is on disk after a reload; an ordinary stream would keep nothing until it is closed. Vault worker only.
import { PIECE_BYTES } from "./limits";
import type { Part } from "./download";
type Sync = { read(b: Uint8Array<ArrayBuffer>, o: { at: number }): number; write(b: Uint8Array<ArrayBuffer>, o: { at: number }): number; flush(): void; truncate(n: number): void; getSize(): number; close(): void };
const FILE = "cloud-download.part";

export async function openPart(directory: FileSystemDirectoryHandle): Promise<Part & { close(): void }> {
  const handle = await directory.getFileHandle(FILE, { create: true }) as FileSystemFileHandle & { createSyncAccessHandle(): Promise<Sync> }, f = await handle.createSyncAccessHandle();
  return {
    async read(n) { const at = n * PIECE_BYTES, size = Math.min(PIECE_BYTES, f.getSize() - at); if (size <= 0) return null; const b = new Uint8Array(size); return f.read(b, { at }) === size ? b : null; },
    // A browser may write less than asked when the disk is full, without an error.
    async write(n, slice) { if (f.write(slice, { at: n * PIECE_BYTES }) !== slice.length) throw new DOMException("no room", "QuotaExceededError"); f.flush(); },
    async clear() { f.truncate(0); f.flush(); }, close() { f.close(); },
  };
}
export const partFile = async (directory: FileSystemDirectoryHandle, bytes: number) => { const f = await (await directory.getFileHandle(FILE)).getFile(); return f.size === bytes ? f : null; };
export const removePart = (directory: FileSystemDirectoryHandle) => directory.removeEntry(FILE).catch(() => undefined);
