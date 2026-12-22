// Sharing programme PR 3.1: which shared copies arrived since this page last looked, for the notice "Book prices updated by Priya".
export type SeenBook = { pack: string; version: string; publisher: string; receivedAt: string; via: string };
export type Arrival = { packs: string[]; publishers: string[]; at: string };

export const seenBooks = (books: readonly SeenBook[]) => new Map(books.filter(b => b.via === "relay").map(b => [b.pack, b.version]));
/** Null when nothing new came, and for the very first data of a new member: nothing changed for them, it has just arrived. Later, a pack
 *  they did not have before (a new role) is news. */
export function arrivals(seen: ReadonlyMap<string, string>, books: readonly SeenBook[]): Arrival | null {
  if (!seen.size) return null;
  const fresh = books.filter(b => b.via === "relay" && b.version !== seen.get(b.pack)); if (!fresh.length) return null;
  return { packs: fresh.map(b => b.pack), publishers: [...new Set(fresh.map(b => b.publisher))], at: fresh.reduce((m, b) => b.receivedAt > m ? b.receivedAt : m, fresh[0]!.receivedAt) };
}
/** Two arrivals the person has not dismissed are told as one, with the newer time. */
export const together = (a: Arrival | null, b: Arrival): Arrival => a ? { packs: [...new Set([...a.packs, ...b.packs])], publishers: [...new Set([...a.publishers, ...b.publishers])], at: b.at > a.at ? b.at : a.at } : b;
