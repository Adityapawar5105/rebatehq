// Sharing programme PR 4.3: decides when this computer's saved vault goes to the person's cloud copy. Two quiet minutes after their last change,
// and at once when the vault is locked or the page is hidden. It runs beside the worker's queue of commands, so nobody ever waits for it, and an
// upload goes on after the vault is locked: it sends the encrypted file on disk and has no key.
import { newer } from "./behind";
import { unsent, type RecordStore } from "./record";
import { upload, type Snapshot, type SyncTransport, type UploadResult } from "./upload";

export type SaverDeps = {
  record: RecordStore; scope: string; tenantId: string; userId: string;
  /** May this vault have a cloud copy at all (signed in, a paid plan)? The server decides again. */
  allowed(): boolean;
  /** PR 4.6: does the open vault's own team list say that the Owner allows copies? */
  permitted(): Promise<boolean>;
  /** The newest saved vault, kept on disk until `released`. Null when there is none. */
  hold(): Promise<Snapshot | null>; release(): void;
  transport(signal: AbortSignal): SyncTransport;
  /** Runs the work unless another tab is uploading (false then). */
  alone(work: () => Promise<void>): Promise<boolean>;
  /** Makes the other tabs stop their upload, and runs the work while no tab can start one. */
  exclusive<T>(work: () => Promise<T>): Promise<T>;
  now?: () => number; timer?: (work: () => void, ms: number) => () => void; send?: typeof upload;
};
export const QUIET_MS = 120_000, LATEST_MS = 600_000, RESUME_MS = 15_000, RETRY_MS: readonly number[] = [60_000, 120_000, 300_000, 900_000];

export class CloudSaver {
  private due: { at: number; cancel: () => void } | null = null; private first = 0; private free = 0; private failures = 0;
  private running: { stop: AbortController; done: Promise<void> } | null = null; private rush = false; private again = false;
  /** How the last upload ended; for the screens of PR 4.5 and 4.6. */
  last: UploadResult | null = null; progress: { done: number; total: number } | null = null;
  constructor(private d: SaverDeps) {}
  private clock() { return (this.d.now ?? Date.now)(); }

  private arm(at: number) {
    this.due?.cancel(); const work = () => { this.due = null; void this.run(); }, ms = Math.max(0, at - this.clock());
    this.due = { at, cancel: this.d.timer ? this.d.timer(work, ms) : (t => () => clearTimeout(t))(setTimeout(work, ms)) };
  }
  /** The person changed something. Called before the vault is written, with the number that save gets: a crash in between leaves too much to send, never too little. */
  async edited(generation: string, newKey = false) { const now = await this.d.record.read();
    // PR 4.6: with a new passphrase, also when copies are off here: the copy that is there still opens with the earlier one.
    if (now.on || now.agreed && (newKey || now.purge !== null)) await this.d.record.update(r => ({ ...r, edit: r.on ? generation : r.edit, purge: newKey || r.purge !== null && BigInt(r.purge) > BigInt(generation) ? generation : r.purge,
    // A vault that was opened from an older save counts on from there, so a number can come twice: the one that was sent is then another vault.
    sent: r.sent && BigInt(r.sent.generation) >= BigInt(generation) ? null : r.sent })); }
  /** That change is on disk. */
  async saved() {
    if (!this.d.allowed()) return; const r = await this.d.record.read(); if (!r.on || !r.yes || !unsent(r)) return;
    const now = this.clock(); this.first ||= now; this.failures = 0; this.arm(Math.max(Math.min(now + QUIET_MS, this.first + LATEST_MS), this.free));
  }
  /** After an unlock: a change that did not go out before, or an upload that was not finished. */
  async opened() { if (!this.d.allowed()) return; const r = await this.d.record.read(); if (r.on && r.yes && unsent(r) && !this.due && !this.running) this.arm(this.clock() + RESUME_MS); }
  /** The vault is locked (`force`), or the page is hidden. Returns at once. A hidden page still keeps the pause after a large upload. */
  soon(force: boolean) {
    if (this.running) { this.rush ||= force && !!this.due; return; }
    if (this.due) this.arm(force ? this.clock() : Math.max(this.clock(), this.free));
  }
  /** The person asks for it now. False when there is nothing to send: what only the team sent is on every computer already. */
  async now(): Promise<boolean> {
    const r = await this.d.record.read(); if (!this.d.allowed() || !r.on || !r.yes || !unsent(r)) return false;
    this.failures = 0; this.free = 0; if (this.running) this.rush = true; else this.arm(this.clock()); return true;
  }
  /** Sends what is not in the copy now and waits for it: before the vault goes from this computer (PR 4.7). How the upload ended, or null when there was none.
   *  Whoever stops it (`signal`) calls `end`, which finds nothing to end while the record is still being read here; so it is asked once more right before the start, with nothing to wait for in between. */
  async complete(signal?: AbortSignal): Promise<UploadResult | null> {
    if (this.running) await this.running.done; if (signal?.aborted || !await this.now()) return null;
    this.due?.cancel(); this.due = null; if (signal?.aborted) return null; if (this.running) await (this.running as { done: Promise<void> }).done; else await this.run(); return this.last;
  }
  async turn(on: boolean, generation: string) {
    this.last = null; if (on) { const yes = await this.d.permitted(); await this.d.record.update(r => ({ ...r, on: true, yes, edit: generation })); this.arm(this.clock()); }
    else await this.without(async () => { await this.d.record.update(r => ({ ...r, on: false })); });
  }
  /** Runs work after which an earlier saved vault must not become the newest copy (a new passphrase, a restored backup, starting again): every tab's upload has then either finished or never will, and none starts before the work is done. */
  async without<T>(work: () => Promise<T>): Promise<T> { await this.end(); return this.d.exclusive(work); }
  /** Ends this tab's upload. */
  async end() { this.due?.cancel(); this.due = null; this.first = 0; this.rush = this.again = false; const r = this.running; if (r) { r.stop.abort(); await r.done; } }
  /** For tests, and "is something waiting?". */
  waiting() { return this.due?.at ?? null; }
  busy() { return !!this.running; }

  private async run() {
    if (this.running) { this.again = true; return; }
    if (!this.d.allowed()) return;
    const stop = new AbortController(); let finish = () => {}; this.running = { stop, done: new Promise<void>(r => { finish = r; }) };
    let next: number | null = null; const started = this.clock();
    try {
      const mine = await this.d.alone(async () => {
        const r = await this.d.record.read(); if (!r.on || !r.yes || !unsent(r) || stop.signal.aborted) return;
        this.first = 0; const snapshot = await this.d.hold(); if (!snapshot) return;
        const result = this.last = await (this.d.send ?? upload)(snapshot, { transport: this.d.transport(stop.signal), record: this.d.record, scope: this.d.scope, tenantId: this.d.tenantId, userId: this.d.userId, signal: stop.signal, progress: (done, total) => { this.progress = { done, total }; } });
        const now = this.clock();
        if (result.state === "sent" || result.state === "current") {
          this.failures = 0; // An upload may use a fifth of the time, so a very large vault on a slow line does not send without a break.
          this.free = now + Math.max(0, (now - started) * 4);
          if (result.state === "sent" && unsent(await this.d.record.read())) next = Math.max(now + QUIET_MS, this.free);
        } else if (result.state === "gone") next = now + QUIET_MS; // another tab saves, and sends when it is quiet
        else if (result.state === "later") next = now + RETRY_MS[Math.min(this.failures++, RETRY_MS.length - 1)];
        // PR 4.5: from now on this vault takes no change of the person's until it has the newer copy. Off or deleted, there is none to wait for.
        else if (result.state === "behind") { const next = newer(result.newest); await this.d.record.update(x => x.agreed?.version === next.version ? x : { ...x, behind: next }); }
        else if (result.state === "off" || result.state === "deleted") await this.d.record.update(x => x.behind ? { ...x, behind: null } : x);
        // behind, deleted, off, signin, full: only the person can change that. Their next change asks again.
      });
      if (!mine) next = this.clock() + RETRY_MS[0];
    } catch { next = this.clock() + RETRY_MS[Math.min(this.failures++, RETRY_MS.length - 1)]; }
    finally {
      this.d.release(); this.progress = null; this.running = null; const rush = this.rush, again = this.again; this.rush = this.again = false;
      if (!stop.signal.aborted) { if (rush) this.arm(this.clock()); else if (again) this.arm(Math.max(next ?? this.clock(), this.free)); else if (next !== null && (!this.due || this.due.at > next)) this.arm(next); }
      finish();
    }
  }
}
