// Sharing programme PR 4.8: did anything a person can read reach the server? Known values are planted in a vault, and everything the server keeps, logs or
// is sent is searched for them. A search that finds nothing proves nothing by itself, so each place also has to show something that is there for certain.
// Failures name the place and the number of the value, never the value or what stood around it.
import assert from 'node:assert/strict';

/** Every simple way to write a value down that is not encryption. Base64 depends on where the value begins, so there are three of it. */
function forms(value) {
  const utf8 = Buffer.from(value, 'utf8'), out = new Map([['text', utf8], ['utf-16', Buffer.from(value, 'utf16le')], ['hex', Buffer.from(utf8.toString('hex'))], ['HEX', Buffer.from(utf8.toString('hex').toUpperCase())]]);
  for (const text of [encodeURIComponent(value), encodeURIComponent(value).replace(/%20/g, '+'), JSON.stringify(value).slice(1, -1)]) out.set('escaped ' + out.size, Buffer.from(text));
  for (const lead of [0, 1, 2]) {
    // Only the characters that no neighbour can change: the first ones mix with what stands before, the last ones with what follows.
    const b64 = Buffer.concat([Buffer.alloc(lead), utf8]).toString('base64').replace(/=+$/, ''), from = Math.ceil(lead * 8 / 6), whole = b64.slice(from, Math.floor((lead + utf8.length) * 8 / 6));
    out.set('base64 ' + lead, Buffer.from(whole)); out.set('base64url ' + lead, Buffer.from(whole.replace(/\+/g, '-').replace(/\//g, '_')));
  }
  return [...out];
}
/** Searches bytes or text for these values. `find` gives where the first one was found, or null. */
export function finder(values) {
  // The list may still grow (a recovery code is known only when it is shown).
  let last = null, at = -1; const now = () => { if (at !== values.length) { last = fixed(values); at = values.length; } return last; };
  now(); return { find: data => now().find(data), none: (data, place) => now().none(data, place) };
}
function fixed(values) {
  assert.ok(values.length, 'nothing to look for'); const needles = values.flatMap((v, i) => { assert.ok(typeof v === 'string' && v.length >= 8, `value ${i} is too short: it could be found by chance`); return forms(v).map(([how, bytes]) => ({ i, how, bytes })); });
  const find = data => { const b = typeof data === 'string' ? Buffer.from(data, 'utf8') : Buffer.isBuffer(data) ? data : Buffer.from(data.buffer ?? data, data.byteOffset ?? 0, data.byteLength); const hit = needles.find(n => b.includes(n.bytes)); return hit ? { value: hit.i, how: hit.how } : null; };
  return { find, none(data, place) { const hit = find(data); assert.ok(!hit, hit && `Readable text reached ${place}: planted value ${hit.value} (${hit.how})`); } };
}
const PACKED = [['gzip', 0, [0x1f, 0x8b, 0x08]], ['zstd', 0, [0x28, 0xb5, 0x2f, 0xfd]], ['zip', 0, [0x50, 0x4b, 0x03, 0x04]], ['Parquet', 0, [...Buffer.from('PAR1')]], ['DuckDB', 8, [...Buffer.from('DUCK')]], ['SQLite', 0, [...Buffer.from('SQLite')]]];
/** A packed file hides its text from a search. What is stored has to look like nothing at all: no known file, and every byte value about as often as the others. */
export function assertSealed(data, place) {
  const b = Buffer.from(data); for (const [kind, at, magic] of PACKED) assert.ok(!magic.every((x, i) => b[at + i] === x), `${place} is a readable ${kind} file`);
  if (b.length < 4096) return; const counts = new Uint32Array(256); for (const x of b) counts[x]++;
  const bits = -counts.reduce((sum, n) => n ? sum + n / b.length * Math.log2(n / b.length) : sum, 0); assert.ok(bits > 7.9, `${place} does not look encrypted (${bits.toFixed(2)} bits a byte)`);
}
/** Every row of every table of the database, the system's own catalogue aside. `present`: a value that has to be found, or the search looked in the wrong place. */
export async function scanDatabase(db, look, present) {
  const tables = (await db.query("SELECT n.nspname AS s, c.relname AS t FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE c.relkind IN ('r','m') AND n.nspname NOT IN ('pg_catalog','information_schema') AND n.nspname NOT LIKE 'pg_toast%' AND n.nspname NOT LIKE 'pg_temp%' ORDER BY 1,2")).rows;
  let rows = 0, seen = false; const known = finder([present]), id = x => '"' + x.replace(/"/g, '""') + '"';
  // A table that cannot be read fails the check: the error is not caught. bytea shows as hex in a row's text.
  for (const { s, t } of tables) for (const { r } of (await db.query(`SELECT x::text AS r FROM ${id(s)}.${id(t)} x`)).rows) { rows++; look.none(r, `the database (${s}.${t})`); seen ||= !!known.find(r); }
  assert.ok(seen, 'The database search did not find what is certainly there'); return { tables: tables.length, rows };
}
/** Logs, by name. `present`: for each log, a value it certainly has. */
export function scanLogs(logs, look, present) {
  for (const [name, text] of Object.entries(logs)) look.none(text, `the log ${name}`);
  for (const [name, value] of Object.entries(present)) assert.ok(logs[name] !== undefined && finder([value]).find(logs[name]), `The log ${name} is missing, or not the one that was meant`);
  return Object.values(logs).reduce((n, x) => n + x.length, 0);
}
/** Without a route the browser reports an upload without its contents. This lets the uploads through unchanged, but through the test's hands (PR 4.8). A page that
 *  is closed meanwhile takes its request along: that is no failure of the test. */
export const seeUploads = context => context.route('**/storage/v1/object/**', r => r.continue().catch(() => undefined));
/** An upload to Storage whose contents the browser did not hand over. */
export const unseen = r => r.method() === 'POST' && /\/storage\/v1\/object\/(relay-packs|vault-sync)\//.test(r.url()) && !r.postDataBuffer()?.length;
/** Watches a browser context: what it sends, what it is answered and what it writes to its console. `settle` waits for the bodies and throws what was found. */
export function watch(context, look, { own = () => true } = {}) {
  const found = [], work = [], seen = { requests: 0, sentBytes: 0, answers: 0, unread: 0, frames: 0, uploads: new Map() }, check = (data, place) => { try { look.none(data, place); } catch (e) { found.push(e.message); } }, where = url => { const u = new URL(url); return u.pathname.replace(/[0-9a-f]{8}-[0-9a-f-]{27}/g, 'id'); };
  context.on('request', r => { const url = r.url(); if (!/^(https?|wss?):/.test(url)) return; seen.requests++; check(url, `the address ${where(url)}`);
    work.push(r.allHeaders().then(h => check(JSON.stringify(h), `the headers of ${where(url)}`)).catch(() => undefined));
    const body = r.postDataBuffer(); if (body) { seen.sentBytes += body.length; check(body, `a request to ${where(url)}`); }
    if (r.method() === 'POST' && /\/storage\/v1\/object\/(?!list|sign|authenticated)/.test(url)) seen.uploads.set(decodeURIComponent(new URL(url).pathname.split('/storage/v1/object/')[1]), body); });
  context.on('response', r => { const url = r.url(), type = r.headers()['content-type'] ?? ''; if (!/^https?:/.test(url) || !own(url) || /javascript|wasm|font|css|image/.test(type) || r.status() >= 300 && r.status() < 400) return; work.push(r.body().then(b => { seen.answers++; check(b, `an answer of ${where(url)}`); }).catch(() => { seen.unread++; })); }); // a page that is left takes its answers along
  context.on('console', m => check(m.text(), 'the browser console'));
  // Also the pages that are open already. Only what a page itself opens is seen here: the browser does not report the live connection of a worker.
  const live = p => p.on('websocket', s => { for (const e of ['framesent', 'framereceived']) s.on(e, f => { seen.frames++; check(f.payload, `a live message (${e})`); }); }); context.on('page', live); for (const p of context.pages()) live(p);
  return { seen, async settle() { await Promise.all(work); assert.deepEqual(found, []);
    // A body the browser does not hand over would pass every search.
    for (const [path, body] of seen.uploads) assert.ok(body?.length, `an upload to ${path.split('/')[0]} could not be looked into`); return seen; } };
}
