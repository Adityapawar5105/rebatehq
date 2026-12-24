// Sharing programme PR 4.8: how long a vault of a given size takes to reach the cloud copy, and to come to a new computer. Real sign-in, routes, Postgres and
// Storage of the disposable local stack, all on one machine: the line to the server is not in these times, so the bytes are recorded too.
//   node --import tsx scripts/time-cloud-copy.mjs 100000        (1000000, 2000000: two files, because one file has at most a million lines)
// Started by hand (.github/workflows/sharing.yml, "sizes"). Writes test-results/sync-<lines>.json. It fails on different counts, not on a slow run.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { createWriteStream } from "node:fs";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { once } from "node:events";
import { cpus, tmpdir, totalmem } from "node:os";
import path from "node:path";
import { chromium } from "@playwright/test";
import pg from "pg";
import { keepRecoveryCode } from "./recovery-step.mjs";
import { localDatabaseUrl, localUrl, signInAgain, signInLocal } from "./vault-test-auth.mjs";

const lines = Number(process.argv[2]), PER_FILE = 1_000_000, MINUTE = 60_000; assert.ok([100_000, 1_000_000, 2_000_000].includes(lines), "usage: time-cloud-copy.mjs <100000|1000000|2000000>");
const base = localUrl(process.env.VAULT_TEST_URL ?? "http://localhost:3000", "App").origin, secret = "cloud-copy-size-" + randomUUID(), dir = await mkdtemp(path.join(tmpdir(), "sync-size-")), db = new pg.Client({ connectionString: localDatabaseUrl(process.env.SEED_DATABASE_URL, "SEED_DATABASE_URL").href });
/** A synthetic year of a distributor: 5,000 items and 2,000 customers, amounts that differ from line to line. */
async function file(from, to) {
  const name = path.join(dir, `sales-${from}.csv`), out = createWriteStream(name); let text = "line_id,product_id,customer_id,sale_date,quantity,list_amount,discount_amount,freight_amount,rebate_amount,cost_amount,invoice_id\n";
  for (let i = from; i <= to; i++) {
    const list = 1500 + i * 7919 % 90_000, money = c => (c / 100).toFixed(2); text += [i, "SKU-" + String(i * 31 % 5000 + 1).padStart(5, "0"), "CUST-" + (i * 17 % 2000 + 1), `2026-${String(i % 11 + 1).padStart(2, "0")}-${String(i * 13 % 28 + 1).padStart(2, "0")}`, i % 12 + 1, money(list), money(list * (i % 23) / 100 | 0), money(i % 900), money(i % 350), money(list * (50 + i % 30) / 100 | 0), "INV-" + Math.ceil(i / 6)].join(",") + "\n";
    if (i % 8192 === 0) { if (!out.write(text)) await once(out, "drain"); text = ""; }
  }
  out.end(text); await once(out, "close"); return name;
}
const computer = async name => { const context = await chromium.launchPersistentContext(path.join(dir, name), { headless: true, viewport: { width: 1280, height: 900 }, serviceWorkers: "block" }), page = context.pages()[0] ?? await context.newPage(); page.setDefaultTimeout(MINUTE); return { context, page }; };
const locked = p => p.getByRole("button", { name: "Lock vault", exact: true }), count = p => p.getByTestId("line-count").innerText(), go = (p, h) => p.evaluate(x => { location.hash = x; }, h), ms = {}; let step = "start";
const timed = async (name, work) => { step = name; const t = performance.now(); await work(); ms[name] = Math.round(performance.now() - t); console.log(`${name}: ${ms[name]} ms`); };
try {
  await mkdir("test-results", { recursive: true }); await db.connect(); const a = await computer("first"), device = randomUUID(), me = await signInLocal(a.context, a.page, base, { deviceId: device });
  await a.page.getByLabel("Vault passphrase").fill(secret); await a.page.getByLabel("Type the passphrase again").fill(secret); await a.page.getByLabel("Pricing Owner (name)").fill("Synthetic Size Owner"); await keepRecoveryCode(a.page); await a.page.getByRole("button", { name: "Create encrypted vault", exact: true }).click(); await locked(a.page).waitFor();
  for (let from = 1; from <= lines; from += PER_FILE) await timed(`import ${from}`, async () => {
    const name = await file(from, Math.min(lines, from + PER_FILE - 1)), report = a.page.getByRole("heading", { name: "Batch report" }); await go(a.page, "data-hub-import"); await a.page.getByTestId("studio-headroom").waitFor();
    await a.page.getByTestId("studio-files").setInputFiles(name); await a.page.getByRole("button", { name: "Review import" }).click({ timeout: 5 * MINUTE }); await report.waitFor({ timeout: 10 * MINUTE });
    await a.page.getByRole("button", { name: "Confirm and import locally", exact: true }).click(); await report.waitFor({ state: "detached", timeout: 15 * MINUTE }); await rm(name);
  });
  const total = await count(a.page); assert.equal(total, lines.toLocaleString("en-US"));
  await go(a.page, "settings-cloud"); await a.page.locator('[data-testid="cloud-settings"][data-state="off"]').waitFor();
  await timed("upload", async () => { await a.page.getByTestId("cloudset-on").click(); await a.page.locator('[data-testid="cloud-settings"][data-state="saved"]').waitFor({ timeout: 20 * MINUTE }); await a.page.locator('[data-testid="cloudset-copy"][data-here="true"]').waitFor(); });
  const copy = (await db.query("SELECT v.chunks::int AS pieces,(SELECT sum((o.metadata->>'size')::bigint) FROM storage.objects o WHERE o.bucket_id='vault-sync' AND o.name LIKE $1::text||'/%')::bigint AS bytes FROM public.vault_sync_version v WHERE v.tenant_id=$1::uuid AND v.state='saved'", [me.tenantId])).rows; assert.equal(copy.length, 1, "one copy was to be measured");
  await a.context.close();
  const b = await computer("second"); await signInAgain(b.context, b.page, base, me.email); await b.page.getByTestId("cloud-waiting").waitFor(); assert.equal((await db.query("UPDATE public.licence_device SET status='active' WHERE tenant_id=$1::uuid AND status='pending'", [me.tenantId])).rowCount, 1);
  await b.page.goto(base + "/home"); await b.page.getByTestId("cloud-copy").waitFor({ timeout: 2 * MINUTE });
  const field = b.page.getByTestId("cloud-passphrase"); await timed("download", async () => { await b.page.getByTestId("cloud-download").click(); await field.fill(secret, { timeout: 20 * MINUTE }); });
  await timed("open", async () => { await b.page.getByTestId("cloud-open").click(); await locked(b.page).waitFor({ timeout: 10 * MINUTE }); }); assert.equal(await count(b.page), total, "other counts than on the first computer");
  const result = { lines, bytes: Number(copy[0].bytes), pieces: copy[0].pieces, milliseconds: ms, line: "none: everything on one machine", commit: execFileSync("git", ["rev-parse", "HEAD"], { encoding: "utf8" }).trim(), date: new Date().toISOString(), browser: "Chromium " + (b.context.browser()?.version() ?? "headless"), machine: { processors: cpus().length, model: cpus()[0]?.model, memoryGiB: Math.round(totalmem() / 2 ** 30) } };
  await b.context.close(); await writeFile(`test-results/sync-${lines}.json`, JSON.stringify(result, null, 2) + "\n"); console.log(JSON.stringify(result));
} catch (e) { throw new Error(`${step}: ${e?.message ?? e}`); } finally { await db.end().catch(() => undefined); await rm(dir, { recursive: true, force: true }).catch(() => undefined); }
