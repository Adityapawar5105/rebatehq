// Sharing programme PR 4.3: when a saved vault goes to the cloud copy, and when it does not. A clock that only moves when told to.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { ACTIONS } from "../lib/roles/access";
import { isOwnChange, NOT_OWN } from "../lib/vault-sync/own";
import { EMPTY_RECORD, type CloudRecord } from "../lib/vault-sync/record";
import { CloudSaver, LATEST_MS, QUIET_MS, RESUME_MS, RETRY_MS, type SaverDeps } from "../lib/vault-sync/saver";
import type { UploadResult } from "../lib/vault-sync/upload";

const settle = async () => { for (let i = 0; i < 40; i++) await Promise.resolve(); };
function setup(over: Partial<SaverDeps> = {}, on = true) {
  let now = 1_000_000, record: CloudRecord = { ...EMPTY_RECORD, on, yes: true }, generation = 0; const timers = new Set<{ at: number; work: () => void }>();
  const sent: string[] = [], log = { released: 0, records: 0, others: 0 }, server: { answer: () => Promise<UploadResult> | UploadResult } = { answer: () => ({ state: "sent", sequence: 1 }) };
  const saver = new CloudSaver({ record: { read: async () => { log.records++; return structuredClone(record); }, update: async change => (record = change(record)) }, scope: "s", tenantId: "t", userId: "u", allowed: () => true, permitted: async () => record.yes,
    hold: async () => ({ name: "snapshot-" + generation, generation: String(generation), file: new Blob() }), release: () => { log.released++; }, transport: () => ({}) as never, alone: async work => { await work(); return true; }, exclusive: work => { log.others++; return work(); },
    now: () => now, timer: (work, ms) => { const t = { at: now + ms, work }; timers.add(t); return () => timers.delete(t); },
    send: async (s, d) => { if (d.signal.aborted) return { state: "stopped" }; /* as the real one: it looks before its first request */ sent.push(s.generation); const r = await Promise.race([Promise.resolve(server.answer()), new Promise<UploadResult>(done => d.signal.addEventListener("abort", () => done({ state: "stopped" })))]); if (r.state === "sent") await d.record.update(x => ({ ...x, sent: { snapshot: s.name, generation: s.generation } })); return r; }, ...over });
  const pass = async (ms: number) => { const until = now + ms; for (;;) { await settle(); const t = [...timers].filter(x => x.at <= until).sort((a, b) => a.at - b.at)[0]; if (!t) break; timers.delete(t); now = t.at; t.work(); } now = until; await settle(); };
  const edit = async () => { await saver.edited(String(generation + 1)); generation++; await saver.saved(); };
  return { saver, sent, log, server, pass, edit, team: () => { generation++; }, record: () => record, left: () => saver.waiting() === null ? null : saver.waiting()! - now };
}

test("two quiet minutes after the last change, and ten at most", async () => {
  const w = setup(); await w.edit(); await w.pass(QUIET_MS - 1); assert.deepEqual(w.sent, []); await w.edit(); await w.pass(QUIET_MS - 1); assert.deepEqual(w.sent, []); await w.pass(1); assert.deepEqual(w.sent, ["2"], "one upload for both"); assert.equal(w.left(), null);
  const start = w.sent.length; for (let t = 0; t < LATEST_MS; t += 60_000) { await w.edit(); await w.pass(60_000); } assert.equal(w.sent.length, start + 1, "someone who never pauses is saved as well");
});

test("nothing is read, sent or asked when it is off; what the team sends starts nothing", async () => {
  const off = setup({}, false); await off.edit(); off.saver.soon(true); await off.saver.opened(); await off.pass(9 * QUIET_MS); assert.deepEqual(off.sent, []); assert.equal(off.record().edit, null);
  const plan = setup({ allowed: () => false }); await plan.edit(); plan.saver.soon(true); await plan.pass(9 * QUIET_MS); assert.deepEqual(plan.sent, []);
  const w = setup(); w.team(); await w.saver.opened(); w.saver.soon(true); await w.pass(9 * QUIET_MS); assert.deepEqual(w.sent, []);
  await w.edit(); await w.pass(QUIET_MS); assert.deepEqual(w.sent, ["2"], "the next own change carries the team's data with it"); w.team(); await w.saver.opened(); await w.pass(9 * QUIET_MS); assert.equal(w.sent.length, 1);
});

test("PR 4.7: Stop ends the upload before a vault is removed, whenever it is pressed, and the change still goes out later", async () => {
  for (let turns = 0; turns < 40; turns++) {
    const w = setup(); await w.edit(); let finish = (_: UploadResult) => {}; w.server.answer = () => new Promise(r => { finish = r; }); const stop = new AbortController(); stop.signal.addEventListener("abort", () => { void w.saver.end(); });
    const done = w.saver.complete(stop.signal); for (let i = 0; i < turns; i++) await Promise.resolve(); stop.abort(); await settle(); assert.equal(w.saver.busy(), false, `it goes on after Stop at step ${turns}`); finish({ state: "sent", sequence: 1 }); const r = await done; assert.ok(r === null || r.state === "stopped", `${turns}: ${JSON.stringify(r)}`); assert.equal(w.record().sent, null);
    w.server.answer = () => ({ state: "sent", sequence: 1 }); const before = w.sent.length; await w.saver.saved(); await w.pass(QUIET_MS); assert.equal(w.sent.length, before + 1, `never sent after Stop at step ${turns}`);
  }
});

test("locking sends at once; hiding the page keeps the pause after a large upload; a second change during an upload waits its turn", async () => {
  const w = setup(); await w.edit(); w.saver.soon(true); await w.pass(0); assert.deepEqual(w.sent, ["1"]);
  // An upload of 100 seconds: the next one leaves four times as much between them.
  let finish = (_: UploadResult) => {}; w.server.answer = () => new Promise(r => { finish = r; }); await w.edit(); w.saver.soon(false); await w.pass(0); assert.equal(w.saver.busy(), true); await w.pass(100_000); await w.edit(); finish({ state: "sent", sequence: 2 }); await w.pass(0);
  assert.equal(w.saver.busy(), false); w.saver.soon(false); await w.pass(399_000); assert.deepEqual(w.sent, ["1", "2"]); w.server.answer = () => ({ state: "sent", sequence: 3 }); await w.pass(1_000); assert.deepEqual(w.sent, ["1", "2", "3"]);
  // Edits all through an upload never make the next one start without the pause; a lock does.
  w.server.answer = () => new Promise(r => { finish = r; }); await w.pass(QUIET_MS); await w.edit(); w.saver.soon(true); await w.pass(0); await w.edit(); await w.pass(QUIET_MS + 1); assert.equal(w.sent.length, 4); finish({ state: "sent", sequence: 4 }); await w.pass(0); assert.ok(w.left()! > QUIET_MS);
  w.saver.soon(true); await w.pass(0); assert.equal(w.sent.length, 5); await w.edit(); w.saver.soon(true); finish({ state: "sent", sequence: 5 }); await w.pass(0); assert.equal(w.sent.length, 6, "locked while the last one was still going");
});

test("a bad connection is tried again, later each time; an answer only the person can change is not", async () => {
  const w = setup(); w.server.answer = () => ({ state: "later" }); await w.edit(); await w.pass(QUIET_MS); assert.equal(w.sent.length, 1);
  for (const [i, ms] of [...RETRY_MS, RETRY_MS.at(-1)!].entries()) { await w.pass(ms - 1); assert.equal(w.sent.length, i + 1); await w.pass(1); assert.equal(w.sent.length, i + 2); }
  for (const state of ["behind", "deleted", "off", "signin", "full"] as const) { const x = setup(); const newest = { version: "00000000-0000-4000-8000-000000000003", sequence: 3, savedAt: "2026-12-24T04:00:00.000Z" }; x.server.answer = () => ({ state, newest: { ...newest, chunks: 1, bytes: 100 } }) as never; await x.edit(); await x.pass(QUIET_MS); assert.equal(x.sent.length, 1); await x.pass(99 * QUIET_MS); assert.equal(x.sent.length, 1, state); assert.equal(x.saver.last!.state, state); assert.deepEqual(x.record().behind, state === "behind" ? { ...newest, bytes: 72 } : null, "PR 4.5: it is remembered, by its number and time"); await x.edit(); await x.pass(QUIET_MS); assert.equal(x.sent.length, 2, "the next change asks again"); }
  let free = false; const busy = setup({ alone: async work => { if (!free) return false; await work(); return true; } }); await busy.edit(); await busy.pass(QUIET_MS); assert.equal(busy.sent.length, 0); free = true; await busy.pass(RETRY_MS[0]); assert.equal(busy.sent.length, 1, "another tab was uploading");
  // The file is gone because another tab saves: that one's work goes first.
  const gone = setup(); gone.server.answer = () => ({ state: "gone" }); await gone.edit(); await gone.pass(QUIET_MS); assert.equal(gone.left(), QUIET_MS);
  const broken = setup({ hold: async () => { throw new Error("disk"); } }); await broken.edit(); await broken.pass(QUIET_MS); assert.equal(broken.saver.busy(), false); assert.equal(broken.log.released, 1); assert.equal(broken.left(), RETRY_MS[0]);
});

test("ended, an upload is over when the answer comes, and nothing starts by itself", async () => {
  const w = setup(); w.server.answer = () => new Promise(() => {}); await w.edit(); w.saver.soon(true); await w.pass(0); assert.equal(w.saver.busy(), true); await w.edit(); await w.saver.end(); assert.equal(w.saver.busy(), false); assert.equal(w.saver.last!.state, "stopped"); assert.equal(w.log.released, 1);
  await w.pass(99 * QUIET_MS); assert.equal(w.sent.length, 1); await w.saver.opened(); await w.pass(RESUME_MS); assert.equal(w.sent.length, 2, "the change is still known at the next unlock");
});

test("a vault that opened from an older save counts its numbers again; no change is taken for one that was sent", async () => {
  const w = setup(); for (let i = 0; i < 3; i++) await w.edit(); await w.pass(QUIET_MS); assert.deepEqual(w.sent, ["3"]); await w.saver.edited("3"); assert.equal(w.record().sent, null); await w.saver.saved(); assert.ok(w.left() !== null); await w.pass(QUIET_MS); assert.equal(w.sent.length, 2);
});

test("turned on, the vault goes up now; turned off, an upload stops", async () => {
  const w = setup({}, false); await w.edit(); await w.saver.turn(true, "1"); await w.pass(0); assert.deepEqual(w.sent, ["1"]); w.server.answer = () => new Promise(() => {}); await w.edit(); w.saver.soon(true); await w.pass(0); await w.saver.turn(false, "2"); assert.equal(w.saver.busy(), false); assert.equal(w.log.others, 1, "in every tab"); assert.equal(w.record().on, false); await w.edit(); await w.pass(99 * QUIET_MS); assert.equal(w.sent.length, 2);
});

test("which commands are the person's own change", () => {
  for (const [action, why] of Object.entries(NOT_OWN)) { assert.equal(ACTIONS[action as keyof typeof ACTIONS].mode, "write", action); assert.ok(why); assert.equal(isOwnChange(action as never), false); }
  for (const action of ["guardSet", "quoteLines", "studioCommit", "ruleApprove", "passphraseChange", "backupReplace", "noteSet", "quoteRelayDecide"] as const) assert.equal(isOwnChange(action), true, action);
  for (const action of ["leaks", "status", "unlock", "save", "touch", "homeMonitor"] as const) assert.equal(isOwnChange(action), false, action);
  // A new command that takes in the team's data has to be looked at here.
  assert.deepEqual(Object.keys(ACTIONS).filter(a => /^(relay|quoteRelay|share|sender)/.test(a) && isOwnChange(a as never)).sort(), ["quoteRelayDecide", "relayDecide", "relayRequest", "relayRotate", "relayShare", "shareExport", "shareGridDiscard", "shareGridSave", "shareImport", "shareMissing", "sharePublish", "shareRestore"]);
});

test("an upload ends before the vault it sends stops being the right one, and a save that needs the room gets it", () => {
  const s = readFileSync("lib/vault/service.ts", "utf8").replace(/\r\n/g, "\n"), part = (from: string, to: string) => s.slice(s.indexOf(from), s.indexOf(to, s.indexOf(from)));
  for (const [from, to] of [["  async vaultReset() {", "this.storage.clear()"], ["  async passphraseChange(", "this.key = key"], ["  async recoverVault(", "this.key = fresh"], ["  backupReplace(", "private async backupReplaceNow("]]) assert.match(part(from, to), /this\.withoutUpload\(/, from);
  const save = part("  async save() {", "  /** Resolves when the background copy"); assert.ok(save.indexOf(".edited(sequence)") < save.indexOf("await publish()"), "noted before it is written"); assert.match(save, /classifySaveError\(error\) !== "quota"/);
});

test("PR 4.6: without the Owner's yes nothing is sent, whoever asks; taken back in another tab, this one stops at its next try; given, what waited goes up", async () => {
  const w = setup(), set = (yes: boolean) => { Object.assign(w.record(), { yes }); }; set(false); await w.edit(); w.saver.soon(true); await w.saver.opened(); await w.saver.turn(true, "1"); await w.pass(9 * QUIET_MS); assert.deepEqual(w.sent, []); assert.equal(w.record().edit, "1", "the change is still known");
  set(true); await w.saver.opened(); await w.pass(RESUME_MS); assert.deepEqual(w.sent, ["1"]);
  await w.edit(); assert.notEqual(w.left(), null); set(false); await w.pass(9 * QUIET_MS); assert.deepEqual(w.sent, ["1"], "a tab that was already waiting reads the answer again");
});

test("PR 4.6: a new passphrase is noted with the save that makes it, also when copies are off here and one is left on the server", async () => {
  const w = setup(), at = () => [w.record().edit, w.record().purge]; await w.saver.edited("4"); assert.deepEqual(at(), ["4", null]); await w.saver.edited("5", true); assert.deepEqual(at(), ["5", "5"]); await w.saver.edited("6"); assert.deepEqual(at(), ["6", "5"], "a later change does not move it");
  await w.saver.edited("3"); assert.deepEqual(at(), ["3", "3"], "numbers that count again from an older save");
  const off = setup({}, false); await off.saver.edited("4", true); assert.deepEqual([off.record().edit, off.record().purge], [null, null], "there is no copy"); Object.assign(off.record(), { agreed: { version: "v", sequence: 1 } }); await off.saver.edited("5", true); assert.deepEqual([off.record().edit, off.record().purge], [null, "5"]);
});
