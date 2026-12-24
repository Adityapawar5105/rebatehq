// Sharing programme PR 4.4 (24 Dec 2026): the way a person takes with a new computer, in the real app: the vault goes to their cloud copy through real
// Storage, they sign in on a second browser, approve it on the Licence page, and open the vault there. CI runs it with VAULT_SYNC_ENABLED=true.
// More cases, on the same screens: scripts/test-cloud-copy.mjs. No secret is printed.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { chromium } from "@playwright/test";
import pg from "pg";
import { localDatabaseUrl, localUrl, signInAgain, signInLocal } from "./vault-test-auth.mjs";
import { assertNoRelayPlaintext } from "./relay-privacy-scan.mjs";
import { keepRecoveryCode } from "./recovery-step.mjs";

const base = localUrl(process.env.VAULT_TEST_URL ?? "http://localhost:3000", "App").origin, secret = "cloud-copy-auth-" + randomUUID(), markers = [secret, "Synthetic Cloud Owner"], failures = [], scans = [];
const browser = await chromium.launch({ headless: true }), locked = p => p.getByRole("button", { name: "Lock vault", exact: true }), count = p => p.getByTestId("line-count").innerText();
const open = async () => { const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, serviceWorkers: "block" }), page = await context.newPage(); page.setDefaultTimeout(45000); page.on("pageerror", e => failures.push("page error " + e.message.slice(0, 120)));
  context.on("request", r => { scans.push(r.allHeaders().then(h => assertNoRelayPlaintext([r.url(), h, r.postDataBuffer() ?? ""], markers, "request")).catch(e => failures.push(String(e.message).slice(0, 200)))); }); return { context, page }; };
const db = new pg.Client({ connectionString: localDatabaseUrl(process.env.SEED_DATABASE_URL, "SEED_DATABASE_URL").href });
let step = "the first computer";
try {
  await db.connect(); const a = await open(), device = randomUUID(), me = await signInLocal(a.context, a.page, base, { deviceId: device });
  await a.page.getByLabel("Vault passphrase").fill(secret); await a.page.getByLabel("Type the passphrase again").fill(secret); await a.page.getByLabel("Pricing Owner (name)").fill("Synthetic Cloud Owner"); const code = await keepRecoveryCode(a.page); markers.push(code, code.replaceAll("-", ""));
  await a.page.getByRole("button", { name: "Create encrypted vault", exact: true }).click(); await locked(a.page).waitFor(); await a.page.getByTestId("home-start").getByRole("button", { name: "Try the Playground", exact: true }).click(); await a.page.getByTestId("home-start").waitFor({ state: "detached", timeout: 240000 }); const lines = await count(a.page);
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
  step = "opening"; await b.page.getByTestId("cloud-passphrase").fill(secret, { timeout: 120000 }); await b.page.getByTestId("cloud-open").click(); await locked(b.page).waitFor({ timeout: 120000 }); assert.equal(await count(b.page), lines, "other counts than on the first computer");
  // PR 4.4a: the vault brings the first computer's sharing key, which lets this one into the team. Nobody presses anything.
  step = "joining the team"; { const mine = await b.page.evaluate(k => localStorage.getItem(k), `rebatehq-device-v1:${me.tenantId}:${me.userId}`); assert.ok(mine && mine !== device);
    for (const end = Date.now() + 200_000; ;) { const r = (await db.query("SELECT epoch_number::int AS n, $2::uuid=ANY(device_ids) AS here, signer_device::text AS by FROM public.relay_epoch WHERE tenant_id=$1::uuid ORDER BY epoch_number DESC LIMIT 1", [me.tenantId, mine])).rows[0]; if (r?.here) { assert.equal(r.by, device, "the first computer's key let it in"); break; } assert.ok(Date.now() < end, "the second computer was not let into the team"); await new Promise(x => setTimeout(x, 2000)); }
  }
  // PR 4.6: deleted on one computer, it is gone from the real Storage, and the server's half of the key with it.
  step = "deleting it"; await cloudPage(b.page); await b.page.getByTestId("cloudset-delete").locator("summary").click(); await b.page.getByTestId("cloudset-delete-word").fill("DELETE"); await b.page.getByTestId("cloudset-delete-go").click();
  for (const end = Date.now() + 90_000; ;) { const r = (await db.query("SELECT (SELECT count(*) FROM storage.objects WHERE bucket_id='vault-sync' AND name LIKE $1::text||'/%')::int AS pieces,(SELECT count(*) FROM public.vault_sync_share WHERE tenant_id=$1::uuid)::int AS shares", [me.tenantId])).rows[0]; if (!r.pieces && !r.shares) break; assert.ok(Date.now() < end, "left after a delete: " + JSON.stringify(r)); await new Promise(x => setTimeout(x, 1000)); }
  await Promise.all(scans); assert.deepEqual(failures, []); process.stdout.write(`PASS a second computer signs in, is approved, opens the vault from the cloud copy and is let into the team: ${lines} lines on both, ${scans.length} requests without readable text.\n`);
} catch (e) { throw new Error(`${step}: ${e?.message ?? e}${failures.length ? "\n" + failures.join("\n") : ""}`); } finally { await db.end().catch(() => undefined); await browser.close(); }
