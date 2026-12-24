// Sharing programme PR 4.4 (24 Dec 2026): the way a person takes with a new computer, in the real app: the vault goes to their cloud copy through real
// Storage, they sign in on a second browser, approve it on the Licence page, and open the vault there. CI runs it with VAULT_SYNC_ENABLED=true.
// PR 4.8: marked business data travels in that vault, and nothing of it may be found in Storage, in any table, in the logs of the app and of every Supabase
// service, or in what the browsers sent and were answered. More cases, on the same screens: scripts/test-cloud-copy.mjs. No secret is printed.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdtempSync, readdirSync, readFileSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium } from "@playwright/test";
import pg from "pg";
import { localDatabaseUrl, localUrl, signInAgain, signInLocal } from "./vault-test-auth.mjs";
import { markedData, markedValues, plant, planted } from "./marked-data.mjs";
import { assertSealed, finder, scanDatabase, scanLogs, seeUploads, watch } from "./readable-scan.mjs";
import { keepRecoveryCode } from "./recovery-step.mjs";

const base = localUrl(process.env.VAULT_TEST_URL ?? "http://localhost:3000", "App").origin, secret = "cloud-copy-auth-" + randomUUID(), marked = markedData(), markers = [secret, "Synthetic Cloud Owner", ...markedValues(marked)], look = finder(markers), failures = [], watched = [];
const browser = await chromium.launch({ headless: true }), locked = p => p.getByRole("button", { name: "Lock vault", exact: true }), count = p => p.getByTestId("line-count").innerText();
const open = async () => { const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, serviceWorkers: "block" }), page = await context.newPage(); page.setDefaultTimeout(45000); page.on("pageerror", e => failures.push("page error " + e.message.slice(0, 120)));
  watched.push(watch(context, look)); await seeUploads(context); return { context, page }; };
const db = new pg.Client({ connectionString: localDatabaseUrl(process.env.SEED_DATABASE_URL, "SEED_DATABASE_URL").href });
let step = "the first computer";
try {
  await db.connect(); const a = await open(), device = randomUUID(), me = await signInLocal(a.context, a.page, base, { deviceId: device });
  await a.page.getByLabel("Vault passphrase").fill(secret); await a.page.getByLabel("Type the passphrase again").fill(secret); await a.page.getByLabel("Pricing Owner (name)").fill("Synthetic Cloud Owner"); const code = await keepRecoveryCode(a.page); markers.push(code, code.replaceAll("-", ""));
  await a.page.getByRole("button", { name: "Create encrypted vault", exact: true }).click(); await locked(a.page).waitFor(); await a.page.getByTestId("home-start").getByRole("button", { name: "Try the Playground", exact: true }).click(); await a.page.getByTestId("home-start").waitFor({ state: "detached", timeout: 240000 }); step = "the marked data"; await plant(a.page, marked); const lines = await count(a.page);
  const head = async () => { const r = await (await a.context.request.get(`${base}/api/vault-sync/head?device=${device}`)).json(); return { ready: r.ready, copies: r.copies?.length ?? 0 }; };
  step = "an Owner without a team may keep a copy"; assert.deepEqual(await head(), { ready: true, copies: 0 });
  step = "sharing starts"; await a.page.evaluate(() => { location.hash = "settings-sharing"; }); await a.page.getByRole("button", { name: "Start workspace sharing", exact: true }).click(); await a.page.getByTestId("relay-packs").waitFor({ timeout: 120000 });
  step = "no copy without the Owner's yes"; assert.deepEqual(await head(), { ready: false, copies: 0 }, "a team that shares needs the Owner's yes");
  step = "the Owner allows it"; const cloudPage = async p => { await p.evaluate(() => { location.hash = "settings-cloud"; }); await p.getByTestId("cloud-settings").waitFor(); }; await cloudPage(a.page); assert.ok(await a.page.getByTestId("cloudset-on").isDisabled(), "it can be turned on without the Owner's yes");
  await a.page.getByTestId("cloud-allow").click(); await a.page.locator('[data-testid="cloud-team"][data-allowed="true"]').waitFor({ timeout: 90000 });
  step = "the first copy"; await a.page.getByTestId("cloudset-on").click(); await a.page.locator('[data-testid="cloud-settings"][data-state="saved"]').waitFor({ timeout: 150000 });
  for (const end = Date.now() + 150_000; ;) { const h = await head(); if (h.copies) break; assert.ok(Date.now() < end, "no copy was saved: " + JSON.stringify(h)); await new Promise(r => setTimeout(r, 1000)); }
  await a.context.close();

  step = "the second computer signs in"; const b = await open(); await signInAgain(b.context, b.page, base, me.email); await b.page.getByTestId("cloud-waiting").waitFor();
  step = "its approval"; await b.page.getByTestId("cloud-waiting").getByRole("link", { name: "Licence", exact: true }).click(); await b.page.waitForURL("**/account/licence"); const row = b.page.locator('tr[data-status="pending"]'); await row.waitFor(); assert.equal(await row.count(), 1); await row.getByRole("button").first().click(); await row.waitFor({ state: "detached" });
  step = "the offer"; await b.page.goto(base + "/home"); await b.page.getByTestId("cloud-copy").waitFor({ timeout: 60000 }); await b.page.getByTestId("cloud-download").click();
  step = "opening"; await b.page.getByTestId("cloud-passphrase").fill(secret, { timeout: 120000 }); await b.page.getByTestId("cloud-open").click(); await locked(b.page).waitFor({ timeout: 120000 }); assert.equal(await count(b.page), lines, "other counts than on the first computer"); await planted(b.page, marked);
  // PR 4.4a: the vault brings the first computer's sharing key, which lets this one into the team. Nobody presses anything.
  step = "joining the team"; { const mine = await b.page.evaluate(k => localStorage.getItem(k), `rebatehq-device-v1:${me.tenantId}:${me.userId}`); assert.ok(mine && mine !== device);
    for (const end = Date.now() + 200_000; ;) { const r = (await db.query("SELECT epoch_number::int AS n, $2::uuid=ANY(device_ids) AS here, signer_device::text AS by FROM public.relay_epoch WHERE tenant_id=$1::uuid ORDER BY epoch_number DESC LIMIT 1", [me.tenantId, mine])).rows[0]; if (r?.here) { assert.equal(r.by, device, "the first computer's key let it in"); break; } assert.ok(Date.now() < end, "the second computer was not let into the team"); await new Promise(x => setTimeout(x, 2000)); }
  }
  // PR 4.8: before the copy is deleted, everything the server has is searched.
  step = "searching Storage"; const stored = { "vault-sync": 0, "relay-packs": 0 }, pieces = new Map(); {
    let objects = []; const list = async () => (await db.query("SELECT o.bucket_id AS b, o.name, (o.metadata->>'size')::int AS size, o.bucket_id='vault-sync' OR EXISTS(SELECT 1 FROM public.relay_pack_version v WHERE v.id::text=split_part(o.name,'/',3)) AS listed FROM storage.objects o WHERE o.name LIKE $1::text||'/%'", [me.tenantId])).rows; const mine = await b.page.evaluate(k => localStorage.getItem(k), `rebatehq-device-v1:${me.tenantId}:${me.userId}`);
    // With nothing but the person's own token, as the app reads them. Shared data that a fresh full copy replaced is no longer listed, and no token reads
    // it; its pieces stay until the operator's clean-up (scripts/purge-compacted-pack-chunks.ts). They are searched on the disk below.
    const r = await b.context.request.get(`${base}/api/vault-sync/token?device=${mine}`); assert.equal(r.status(), 200); const t = await r.json(), url = localUrl(process.env.NEXT_PUBLIC_SUPABASE_URL, "Supabase");
    for (let round = 0, gone = 1; gone; round++) { assert.ok(round < 10, "the shared data is replaced again and again"); objects = await list(); gone = 0; stored["vault-sync"] = stored["relay-packs"] = 0;
     for (const o of objects.filter(x => x.listed)) { const got = await fetch(new URL(`/storage/v1/object/authenticated/${o.b}/${o.name}`, url), { headers: { apikey: t.apikey, authorization: "Bearer " + t.token }, signal: AbortSignal.timeout(20_000) }); 
      // The team's data is sent anew in full just after this computer joined, and that takes the versions before it off the list, also while this reads (main CI #683).
      // Then it begins again with a new list. Only a piece whose version is really gone is let through; it is searched on the disk like every other.
      if (!got.ok && o.b === "relay-packs" && !(await db.query("SELECT 1 FROM public.relay_pack_version WHERE id::text=split_part($1::text,'/',3)", [o.name])).rowCount) { gone++; await got.arrayBuffer(); continue; }
      assert.ok(got.ok, `a piece in ${o.b} that is still listed answered ${got.status}`); const bytes = Buffer.from(await got.arrayBuffer()); assert.equal(bytes.length, o.size); look.none(bytes, "Storage, " + o.b); assertSealed(bytes, "a piece in " + o.b); stored[o.b]++; pieces.set(o.b + "/" + o.name, o.size); }
    }
    assert.ok(stored["vault-sync"] > 2 && stored["relay-packs"] > 0, "too little was stored to look into: " + JSON.stringify(stored));
    // What lies on Storage's own disk, whoever may read it. No admin key is needed for that.
    step = "searching Storage's disk"; const box = execFileSync("docker", ["ps", "--format", "{{.Names}}"], { encoding: "utf8" }).split("\n").find(n => n.startsWith("supabase_storage_")); assert.ok(box, "the Storage service is not here");
    const root = /^(?:FILE_STORAGE_BACKEND_PATH|STORAGE_FILE_BACKEND_PATH)=(.+)$/m.exec(execFileSync("docker", ["inspect", "--format", "{{range .Config.Env}}{{println .}}{{end}}", box], { encoding: "utf8" }))?.[1] ?? "/mnt", disk = mkdtempSync(join(tmpdir(), "storage-"));
    try {
      execFileSync("sh", ["-c", 'docker cp "$1:$2" - | tar -xf - -C "$3"', "sh", box, root, disk]); let own = 0;
      for (const f of readdirSync(disk, { recursive: true })) { const at = join(disk, f); if (!statSync(at).isFile()) continue; const bytes = readFileSync(at); look.none(bytes, "Storage's disk"); if (f.includes("/" + me.tenantId + "/")) { assertSealed(bytes, "a file on Storage's disk"); own++; } }
      stored.disk = own; stored.replaced = objects.filter(x => !x.listed).length; assert.ok(own >= objects.length, `${own} of ${objects.length} pieces were found on the disk`);
    } finally { rmSync(disk, { recursive: true, force: true }); }
  }
  // As the database's own administrator, so that no table can be hidden from the search. The person's email is certainly in it.
  step = "searching the database"; let database; { const all = new URL(localDatabaseUrl(process.env.SEED_DATABASE_URL, "SEED_DATABASE_URL").href); all.username = "supabase_admin"; const admin = new pg.Client({ connectionString: all.href }); await admin.connect(); try { database = await scanDatabase(admin, look, me.email); } finally { await admin.end(); } }
  step = "searching the logs"; let logBytes; {
    await fetch(base + "/auth/callback?code=not-a-code", { redirect: "manual" }); await new Promise(r => setTimeout(r, 1000)); assert.ok(process.env.CLOUD_COPY_APP_LOG, "CLOUD_COPY_APP_LOG is required"); const logs = { app: readFileSync(process.env.CLOUD_COPY_APP_LOG, "utf8") };
    const names = execFileSync("docker", ["ps", "-a", "--format", "{{.Names}}"], { encoding: "utf8" }).split("\n").filter(n => n.startsWith("supabase_")); for (const n of names) logs[n] = execFileSync("docker", ["logs", n], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"], maxBuffer: 2 ** 29 }) + execFileSync("sh", ["-c", 'docker logs "$1" 2>&1 >/dev/null', "sh", n], { encoding: "utf8", maxBuffer: 2 ** 29 });
    const dbLog = names.find(n => n.startsWith("supabase_db_")); assert.ok(dbLog && names.some(n => n.startsWith("supabase_storage_")), "the services' logs are missing: " + names.join(", "));
    logBytes = scanLogs(logs, look, { app: "auth.callback_failed", [dbLog]: "database system is ready" }); assert.ok(names.some(n => logs[n].includes(me.tenantId)), "no service logged a request of this workspace");
    // The server's half of the key is in one table on purpose. In a log it would lie beside what it opens.
    const halves = (await db.query("SELECT encode(share,'hex') AS h, encode(share,'base64') AS b FROM public.vault_sync_share WHERE tenant_id=$1::uuid", [me.tenantId])).rows; assert.ok(halves.length, "there is no half to look for"); scanLogs(logs, finder(halves.flatMap(x => [x.h, x.b])), {});
  }
  // PR 4.6: deleted on one computer, it is gone from the real Storage, and the server's half of the key with it.
  step = "deleting it"; await cloudPage(b.page); await b.page.getByTestId("cloudset-delete").locator("summary").click(); await b.page.getByTestId("cloudset-delete-word").fill("DELETE"); await b.page.getByTestId("cloudset-delete-go").click();
  for (const end = Date.now() + 90_000; ;) { const r = (await db.query("SELECT (SELECT count(*) FROM storage.objects WHERE bucket_id='vault-sync' AND name LIKE $1::text||'/%')::int AS pieces,(SELECT count(*) FROM public.vault_sync_share WHERE tenant_id=$1::uuid)::int AS shares", [me.tenantId])).rows[0]; if (!r.pieces && !r.shares) break; assert.ok(Date.now() < end, "left after a delete: " + JSON.stringify(r)); await new Promise(x => setTimeout(x, 1000)); }
  step = "what the browsers sent and were answered"; const seen = { requests: 0, answers: 0, sentBytes: 0, uploads: 0 }, sent = new Map(); for (const w of watched) { const s = await w.settle(); for (const [k, v] of s.uploads) sent.set(k, v.length); for (const k of ["requests", "answers", "sentBytes"]) seen[k] += s[k]; seen.uploads += s.uploads.size; }
  for (const [name, size] of pieces) assert.equal(sent.get(name), size, "a stored piece is not the upload that was looked into"); assert.deepEqual(failures, []); process.stdout.write(`PASS a second computer signs in, is approved, opens the vault from the cloud copy and is let into the team: ${lines} lines on both. Nothing readable in ${JSON.stringify({ stored, database, logBytes, ...seen })}.\n`);
} catch (e) { throw new Error(`${step}: ${e?.message ?? e}${failures.length ? "\n" + failures.join("\n") : ""}`); } finally { await db.end().catch(() => undefined); await browser.close(); }
