// Watches local browser contexts for private fixture markers leaving the page,
// then checks browser storage and the local relay database.
//
//   const verify = observe(context, markers); // before context.newPage()
//   ...
//   await verify(db); // db: a connected pg.Client
//
// Every failure is a fixed sentence. Markers, matched values and error text
// from the browser or database are never printed or put into an Error.
import { gunzipSync, inflateSync, inflateRawSync } from 'node:zlib';
import { assertNoRelayPlaintext, scanRelayDatabase, RELAY_TABLES } from './relay-privacy-scan.mjs';
import { unseen } from './readable-scan.mjs';

const FAIL = {
  markers: 'No usable privacy markers were supplied',
  context: 'No browser context was supplied to observe',
  url: 'Private fixture content appeared in a request URL',
  headers: 'Private fixture content appeared in request headers',
  body: 'Private fixture content appeared in a request body',
  wsSent: 'Private fixture content appeared in a sent WebSocket frame',
  wsReceived: 'Private fixture content appeared in a received WebSocket frame',
  console: 'Private fixture content appeared in console output',
  pageError: 'Private fixture content appeared in a page error',
  storage: 'Private fixture content appeared in browser storage',
  cookies: 'Private fixture content appeared in cookies',
  noPage: 'No open page was left to inspect browser storage',
  storageRead: 'Browser storage could not be read',
  database: 'Private fixture content appeared in the relay database',
  dbInventory: 'The relay database inventory or required rows did not match',
  dbRead: 'The relay database could not be read',
  noEvents: 'No relay events were found to scan',
  noDb: 'No database client was supplied',
  inspect: 'A privacy inspection could not complete',
  upload: 'An upload of shared data could not be looked into',
};

function isPrivacyHit(error) {
  return typeof error?.message === 'string' && error.message.startsWith('Private fixture content reached ');
}

// Decompresses a body that looks gzip or zlib compressed, so a compressed
// upload is still checked. Returns null when it is not compressed.
function decompressed(buffer) {
  if (!buffer || buffer.length < 2) return null;
  try {
    if (buffer[0] === 0x1f && buffer[1] === 0x8b) return gunzipSync(buffer);
    if (buffer[0] === 0x78 && [0x01, 0x5e, 0x9c, 0xda].includes(buffer[1])) return inflateSync(buffer);
  } catch { /* not a readable stream: the raw bytes are still scanned */ }
  return null;
}

function rawInflated(buffer) {
  try { return buffer && buffer.length ? inflateRawSync(buffer) : null; } catch { return null; }
}

// Runs in the page. Reads localStorage, sessionStorage and every IndexedDB
// store into plain values; bytes become base64 so the scanner decodes them.
async function readPageStorage() {
  const b64 = (bytes) => {
    let s = '';
    for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    return btoa(s);
  };
  const seen = new WeakSet();
  const plain = (v, depth = 0) => {
    if (v === null || v === undefined) return null;
    if (typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean') return v;
    if (typeof v === 'bigint') return String(v);
    if (depth > 40) return '[depth]';
    if (v instanceof ArrayBuffer) return b64(new Uint8Array(v));
    if (ArrayBuffer.isView(v)) return b64(new Uint8Array(v.buffer, v.byteOffset, v.byteLength));
    if (typeof v !== 'object') return String(v);
    if (seen.has(v)) return '[cycle]';
    seen.add(v);
    if (v instanceof Date) return v.toISOString();
    if (typeof Blob !== 'undefined' && v instanceof Blob) return { blobSize: v.size };
    if (v instanceof Map) return [...v.entries()].map(([k, x]) => [plain(k, depth + 1), plain(x, depth + 1)]);
    if (v instanceof Set || Array.isArray(v)) return [...v].map((x) => plain(x, depth + 1));
    const out = {};
    for (const k of Object.keys(v)) out[k] = plain(v[k], depth + 1);
    return out;
  };
  const web = (store) => {
    const out = {};
    for (let i = 0; i < store.length; i += 1) { const k = store.key(i); out[k] = store.getItem(k); }
    return out;
  };
  const request = (r) => new Promise((resolve, reject) => { r.onsuccess = () => resolve(r.result); r.onerror = () => reject(r.error); });
  const blobs = [];
  const indexed = {};
  const names = typeof indexedDB.databases === 'function' ? await indexedDB.databases() : null;
  if (names === null) throw new Error('unlisted');
  for (const { name } of names) {
    if (!name) continue;
    const db = await new Promise((resolve, reject) => {
      const open = indexedDB.open(name);
      open.onsuccess = () => resolve(open.result);
      open.onerror = () => reject(open.error);
      open.onblocked = () => reject(new Error('blocked'));
    });
    try {
      const stores = {};
      for (const storeName of db.objectStoreNames) {
        const store = db.transaction(storeName, 'readonly').objectStore(storeName);
        const [keys, values] = await Promise.all([request(store.getAllKeys()), request(store.getAll())]);
        for (const value of values) if (typeof Blob !== 'undefined' && value instanceof Blob) blobs.push(value);
        stores[storeName] = { keys: plain(keys), values: plain(values) };
      }
      indexed[name] = stores;
    } finally { db.close(); }
  }
  const blobBytes = [];
  for (const blob of blobs.slice(0, 200)) blobBytes.push(b64(new Uint8Array(await blob.arrayBuffer())));
  return { local: web(localStorage), session: web(sessionStorage), indexed, blobBytes };
}

export function observe(context, markers, limitMs = 30000) {
  const failures = new Set();
  const inspections = [];
  const usable = Array.isArray(markers) && markers.length > 0 && markers.every((m) => typeof m === 'string' && m.length > 0);
  if (!usable) failures.add(FAIL.markers);
  if (!context || typeof context.on !== 'function') failures.add(FAIL.context);

  // Scans synchronously; a non-privacy error means the check did not complete.
  const scan = (value, failure) => {
    if (!usable) return;
    try { assertNoRelayPlaintext(value, markers, 'observed browser traffic'); }
    catch (error) { failures.add(isPrivacyHit(error) ? failure : FAIL.inspect); }
  };
  const scanBytes = (buffer, failure) => {
    if (!buffer) return;
    const bytes = Buffer.isBuffer(buffer) ? buffer : Buffer.from(buffer);
    scan(new Uint8Array(bytes), failure);
    const unpacked = decompressed(bytes) ?? rawInflated(bytes);
    if (unpacked) scan(new Uint8Array(unpacked), failure);
  };
  const scanPayload = (payload, failure) => {
    if (typeof payload === 'string') scan(payload, failure);
    else scanBytes(payload, failure);
  };
  const track = (promise) => { inspections.push(promise.catch(() => failures.add(FAIL.inspect))); };

  const watchPage = (page) => {
    page.on('domcontentloaded', () => { release(left.get(page)); left.delete(page); });
    page.on('close', () => { release(left.get(page)); release(waiting.get(page)); });
    page.on('websocket', (ws) => {
      ws.on('framesent', (frame) => scanPayload(frame.payload, FAIL.wsSent));
      ws.on('framereceived', (frame) => scanPayload(frame.payload, FAIL.wsReceived));
    });
    page.on('pageerror', (error) => scan([error?.message ?? '', error?.stack ?? ''], FAIL.pageError));
  };

  // The browser never reports the full headers of a request that was still open when its page was left, so allHeaders() would wait for ever
  // (PR 3.5). What the page sent is scanned at once; the full headers too, unless the page was left first. Cookies are scanned at the end.
  const waiting = new Map(); // page -> requests of the document it shows, each with what ends the wait
  const pageOf = (req) => { try { return req.frame().page(); } catch { return null; } };
  const left = new WeakMap(); // page -> requests of the document before, until the new one has loaded
  const release = (list) => { for (const end of list ?? []) setTimeout(end, 1000); };
  if (context && typeof context.on === 'function') {
    context.on('request', (req) => {
      scan(req.url(), FAIL.url);
      scan(req.headers(), FAIL.headers);
      const page = pageOf(req);
      if (page && req.isNavigationRequest() && req.frame() === page.mainFrame()) { left.set(page, [...(left.get(page) ?? []), ...(waiting.get(page) ?? [])]); waiting.set(page, []); }
      const over = new Promise((resolve) => { if (page) waiting.set(page, [...(waiting.get(page) ?? []), resolve]); });
      track(Promise.race([req.allHeaders().then((headers) => scan(headers, FAIL.headers)), over]));
      let body = null;
      try { body = req.postDataBuffer(); } catch { failures.add(FAIL.inspect); }
      if (unseen(req)) failures.add(FAIL.upload);
      scanBytes(body, FAIL.body);
    });
    context.on('console', (message) => {
      scan(message.text(), FAIL.console);
      // Arguments that cannot be serialized are left to the text scan above.
      track(Promise.all(message.args().map((arg) => arg.jsonValue().catch(() => null)))
        .then((args) => scan(args, FAIL.console)));
    });
    context.on('page', watchPage);
    for (const page of context.pages?.() ?? []) watchPage(page);
  }

  return async function verify(db, tenantId) {
    // Inspections may queue more work; settle until no new promise appears.
    // One that never ends is a check that did not complete, not a reason to wait for ever.
    let timer; const late = new Promise((resolve) => { timer = setTimeout(() => resolve('late'), limitMs); });
    for (let settled = 0; settled < inspections.length;) {
      const batch = inspections.slice(settled);
      settled = inspections.length;
      if (await Promise.race([Promise.allSettled(batch), late]) === 'late') { failures.add(FAIL.inspect); break; }
    }
    clearTimeout(timer);

    if (usable && context) {
      const pages = (context.pages?.() ?? []).filter((page) => !page.isClosed());
      if (pages.length === 0) failures.add(FAIL.noPage);
      for (const page of pages) {
        try { scan(await page.evaluate(readPageStorage), FAIL.storage); }
        catch { failures.add(FAIL.storageRead); }
      }
      try { scan(await context.cookies(), FAIL.cookies); }
      catch { failures.add(FAIL.storageRead); }
    }

    if (!db || typeof db.query !== 'function') failures.add(FAIL.noDb);
    else if (usable) {
      try {
        // Every row of every relay table, whatever its tenant.
        for (const table of RELAY_TABLES) {
          const { rows } = await db.query(`SELECT * FROM public.${table}`);
          scan(rows, FAIL.database);
        }
        const audit = await db.query("SELECT * FROM public.audit_log WHERE entity_type LIKE 'relay_%'");
        scan(audit.rows, FAIL.database);
        // Pack publishing does not require a separate quote event. Scan every table including any events.
        const tenants = await db.query('SELECT DISTINCT tenant_id::text AS tenant FROM public.relay_pack_version');
        if (!tenants.rows.some(row => row.tenant === tenantId)) failures.add(FAIL.noEvents);
        for (const { tenant } of tenants.rows) {
          try { await scanRelayDatabase(db, tenant, markers, RELAY_TABLES.filter(t => t !== "relay_event")); }
          catch (error) { failures.add(isPrivacyHit(error) ? FAIL.database : FAIL.dbInventory); }
        }
      } catch { failures.add(FAIL.dbRead); }
    }

    if (failures.size) console.error("Privacy categories",Object.keys(FAIL).filter(key=>failures.has(FAIL[key])));
    if (failures.size) throw new Error(`Sharing privacy check failed: ${[...failures].sort().join('; ')}.`);
  };
}
