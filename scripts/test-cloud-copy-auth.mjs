// Sharing programme PR 4.4 (24 Dec 2026): the way a person takes with a new computer, in the real app: the vault goes to their cloud copy through real
// Storage, they sign in on a second browser, approve it on the Licence page, and open the vault there. CI runs it with VAULT_SYNC_ENABLED=true.
// More cases, on the same screens: scripts/test-cloud-copy.mjs. No secret is printed.
import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { chromium } from "@playwright/test";
import pg from "pg";
import { localDatabaseUrl, localUrl, signInAgain, signInLocal } from "./vault-test-auth.mjs";
import { assertNoRelayPlaintext } from "./relay-privacy-scan.mjs";
import { keepRecoveryCode } from "./recovery-step.mjs";

const base = localUrl(process.env.VAULT_TEST_URL ?? "http://localhost:3000", "App").origin, secret = "cloud-copy-auth-" + randomUUID(), markers = [secret, "Synthetic Cloud Owner"], failures = [], scans = [];
const browser = await chromium.launch({ headless: true }), locked = p => p.getByRole("button", { name: "Lock vault", exact: true }), count = p => p.getByTestId("line-count").innerText();
const open = async () => { const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, serviceWorkers: "block" }), page = await context.newPage(); page.setDefaultTimeout(45000); page.on("pageerror", e => failures.push("page error " + e.message.slice(0, 120)));
  context.on("request", r => { scans.push(r.allHeaders().then(h => assertNoRelayPlaintext([r.url(), h, r.postDataBuffer() ?? ""], markers, "request")).catch(e => failures.push(String(e.message).slice(0, 200)))); }); return { context, page }; };
let step = "the first computer";
try {
  const a = await open(), device = randomUUID(), me = await signInLocal(a.context, a.page, base, { deviceId: device });
  await a.page.getByLabel("Vault passphrase").fill(secret); await a.page.getByLabel("Type the passphrase again").fill(secret); await a.page.getByLabel("Pricing Owner (name)").fill("Synthetic Cloud Owner"); const code = await keepRecoveryCode(a.page); markers.push(code, code.replaceAll("-", ""));
  await a.page.getByRole("button", { name: "Create encrypted vault", exact: true }).click(); await locked(a.page).waitFor(); await a.page.getByTestId("home-start").getByRole("button", { name: "Try the Playground", exact: true }).click(); await a.page.getByTestId("home-start").waitFor({ state: "detached", timeout: 240000 }); const lines = await count(a.page);
  step = "sharing starts"; await a.page.evaluate(() => { location.hash = "settings-sharing"; }); await a.page.getByRole("button", { name: "Start workspace sharing", exact: true }).click(); await a.page.getByTestId("relay-packs").waitFor({ timeout: 120000 });
  step = "the first copy"; // The switch comes with PR 4.6; until then the test sets it where the worker keeps it.
  const folder = createHash("sha256").update(JSON.stringify([me.userId, me.tenantId])).digest("hex");
  await a.page.evaluate(async f => { const d = await (await (await navigator.storage.getDirectory()).getDirectoryHandle("rebatehq-vaults")).getDirectoryHandle(f), head = JSON.parse(await (await (await d.getFileHandle("head.json")).getFile()).text()), w = await (await d.getFileHandle("cloud.json", { create: true })).createWritable(); await w.write(JSON.stringify({ v: 1, on: true, agreed: null, sent: null, edit: head.sequence, pending: null, fetching: null })); await w.close(); }, folder);
  await locked(a.page).click(); await a.page.getByLabel("Vault passphrase").fill(secret); await a.page.getByRole("button", { name: "Unlock vault", exact: true }).click(); await locked(a.page).waitFor();
  const copies = async () => (await (await a.context.request.get(`${base}/api/vault-sync/head?device=${device}`)).json()).copies?.length ?? 0;
  for (const end = Date.now() + 150_000; !await copies();) { assert.ok(Date.now() < end, "no copy was saved"); await new Promise(r => setTimeout(r, 1000)); }
  await a.context.close();

  step = "the second computer signs in"; const b = await open(); await signInAgain(b.context, b.page, base, me.email); await b.page.getByTestId("cloud-waiting").waitFor();
  step = "its approval"; await b.page.getByTestId("cloud-waiting").getByRole("link", { name: "Licence", exact: true }).click(); await b.page.waitForURL("**/account/licence"); const row = b.page.locator('tr[data-status="pending"]'); await row.waitFor(); assert.equal(await row.count(), 1); await row.getByRole("button").first().click(); await row.waitFor({ state: "detached" });
  step = "the offer"; await b.page.goto(base + "/home"); await b.page.getByTestId("cloud-copy").waitFor({ timeout: 60000 }); await b.page.getByTestId("cloud-download").click();
  step = "opening"; await b.page.getByTestId("cloud-passphrase").fill(secret, { timeout: 120000 }); await b.page.getByTestId("cloud-open").click(); await locked(b.page).waitFor({ timeout: 120000 }); assert.equal(await count(b.page), lines, "other counts than on the first computer");
  // PR 4.4a: the vault brings the first computer's sharing key, which lets this one into the team. Nobody presses anything.
  step = "joining the team"; const db = new pg.Client({ connectionString: localDatabaseUrl(process.env.SEED_DATABASE_URL, "SEED_DATABASE_URL").href }); await db.connect();
  try { const mine = await b.page.evaluate(k => localStorage.getItem(k), `rebatehq-device-v1:${me.tenantId}:${me.userId}`); assert.ok(mine && mine !== device);
    for (const end = Date.now() + 200_000; ;) { const r = (await db.query("SELECT epoch_number::int AS n, $2::uuid=ANY(device_ids) AS here, signer_device::text AS by FROM public.relay_epoch WHERE tenant_id=$1::uuid ORDER BY epoch_number DESC LIMIT 1", [me.tenantId, mine])).rows[0]; if (r?.here) { assert.equal(r.by, device, "the first computer's key let it in"); break; } assert.ok(Date.now() < end, "the second computer was not let into the team"); await new Promise(x => setTimeout(x, 2000)); }
  } finally { await db.end(); }
  await Promise.all(scans); assert.deepEqual(failures, []); process.stdout.write(`PASS a second computer signs in, is approved opens the vault from the cloud copy and is let into the team: ${lines} lines on both, ${scans.length} requests without readable text.\n`);
} catch (e) { throw new Error(`${step}: ${e?.message ?? e}${failures.length ? "\n" + failures.join("\n") : ""}`); } finally { await browser.close(); }
