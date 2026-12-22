// Plan-limit boundary check through the real Import Studio (QA report of 10 Dec 2026, RHQ-02 and RHQ-05).
// For each case: a fresh browser profile, a new vault at the tier, one synthetic CSV through Review import and
// Confirm and import locally, then the browser is closed, reopened with the same profile and the vault unlocked,
// and the counts are compared. A file at or under the cap must commit and survive the reopen; a file over it must
// be refused in review and leave the vault empty. Slow and memory-heavy (the 2,000,000-line files are 147 MB), so it
// is a local or manual check and not part of every CI run.
//
//   node scripts/test-capacity-boundary.mjs <starter|professional|scale> <lines|skus> [size ...]
//
//   CAPACITY_DENSE=1 node scripts/test-capacity-boundary.mjs scale lines 999999 1000000 1000001
// Needs a running lab build (VAULT_LAB_ENABLED=true) whose worker was built with the matching public licence key,
// and LICENCE_SIGNING_KEY in the environment: the page's licence request is answered locally with a short-lived,
// correctly signed licence for the tier under test, so no control plane is needed. Nothing here touches real data.
// Default sizes are cap - 1, cap, cap + 1 and 125% of the cap. Fixtures are written once to test-results/capacity/
// (CAPACITY_FIXTURES and CAPACITY_PREFIX point at an existing set of files named <prefix>-<kind>-<size>.csv).
import { chromium } from "@playwright/test";
import { createPrivateKey, sign } from "node:crypto";
import { createWriteStream } from "node:fs";
import { mkdir, mkdtemp, rename, rm, stat, writeFile } from "node:fs/promises";
import { once } from "node:events";
import { tmpdir } from "node:os";
import path from "node:path";
import assert from "node:assert/strict";
import { keepRecoveryCode } from './recovery-step.mjs';

const [tier, kind, ...rest] = process.argv.slice(2);
// Independent expected per-file limits. Two sequential Scale imports are tested by pilot-lab --scale.
const caps = { starter: [20000, 200000], professional: [100000, 1000000], scale: [200000, 1000000] };
assert.ok(caps[tier] && ["lines", "skus"].includes(kind), "usage: test-capacity-boundary.mjs <starter|professional|scale> <lines|skus> [size ...]");
assert.ok(process.env.LICENCE_SIGNING_KEY, "LICENCE_SIGNING_KEY is required (the lab's signing key, from .env.local)");
const cap = caps[tier][kind === "skus" ? 0 : 1];
const sizes = rest.length ? rest.map(Number) : [cap - 1, cap, cap + 1, Math.floor(cap * 1.25)];
const base = process.env.CAPACITY_BASE_URL || "http://127.0.0.1:3100";
// CAPACITY_DENSE=1 exercises the full Scale product catalogue and 50,000 customers.
const dense = process.env.CAPACITY_DENSE === "1";
assert.ok(!dense || (tier === "scale" && kind === "lines"), "dense profile requires scale lines");
const fixtures = path.resolve(process.env.CAPACITY_FIXTURES || "test-results/capacity");
const passphrase = "Capacity boundary test passphrase";
const key = createPrivateKey({ key: Buffer.from(process.env.LICENCE_SIGNING_KEY, "base64"), format: "der", type: "pkcs8" });
await mkdir(fixtures, { recursive: true });

async function fixture(n) {
  const file = path.join(fixtures, `${process.env.CAPACITY_PREFIX || (dense ? "dense" : "capacity")}-${kind}-${n}.csv`);
  try { await stat(file); return file; } catch { /* written below */ }
  const out = createWriteStream(file + ".tmp");
  out.write(kind === "skus"
    ? "product_id,description,category,uom,current_cost,list_price\n"
    : "line_id,product_id,customer_id,sale_date,quantity,list_amount,discount_amount,freight_amount,rebate_amount,cost_amount,invoice_id\n");
  let buffer = "";
  for (let i = 1; i <= n; i++) {
    buffer += kind === "skus"
      ? ["HX-" + i, "Industrial " + ["gasket", "ball valve", "coupling", "elbow"][i % 4] + " " + i, ["Seals", "Valves", "Fittings", "Tubing"][i % 4], "EA", (12 + i % 80) + ".25", (24 + i % 100) + ".75"].join(",") + "\n"
      : [i, "HX-" + (i % (dense ? 200000 : 100) + 1), "DIST-" + (i % (dense ? 50000 : 200) + 1), "2026-07-" + String(i % 28 + 1).padStart(2, "0"), i % 5 + 1, (100 + i % 160) + ".00", i % 9 + ".25", "2.00", "1.25", (48 + i % 45) + ".00", "INV-" + Math.ceil(i / 5)].join(",") + "\n";
    if (i % 8192 === 0) { if (!out.write(buffer)) await once(out, "drain"); buffer = ""; }
  }
  out.end(buffer);
  await once(out, "close");
  await rename(file + ".tmp", file);
  return file;
}

const licence = async route => {
  const device = new URL(route.request().url()).searchParams.get("device");
  const issued = Math.floor(Date.now() / 1000);
  const payload = JSON.stringify({ v: 1, sub: "synthetic-lab-user", workspace: "synthetic-lab-workspace", device, tier, state: "active", issued, expires: issued + 3600, offlineUntil: issued + 86400, reason: "" });
  await route.fulfill({ json: { payload, signature: sign(null, Buffer.from(payload), key).toString("base64") } });
};
async function open(profile) {
  const context = await chromium.launchPersistentContext(profile, { channel: "chrome", serviceWorkers: "block" });
  await context.route("**/api/licence?device=*", licence);
  const page = context.pages()[0] ?? await context.newPage();
  page.setDefaultTimeout(30000);
  return { context, page };
}
const ready = page => page.getByRole("button", { name: "Lock vault", exact: true }).waitFor({ timeout: 120000 });
const counts = async page => ({
  lines: await page.getByTestId("line-count").getAttribute("data-value"),
  products: (await page.getByText("Products", { exact: true }).locator("xpath=following-sibling::dd[1]").first().textContent()).replace(/\D/g, ""),
});

const results = [];
for (const n of sizes) {
  const profile = await mkdtemp(path.join(tmpdir(), `capacity-${tier}-${kind}-`));
  const expectCommit = n <= cap, held = kind === "lines" ? "lines" : "products";
  const test = { tier, kind, dense, n, cap, expected: expectCommit ? "commit" : "refuse" };
  let session = await open(profile);
  try {
    let { page } = session;
    await page.goto(base + "/lab/vault");
    const create = page.getByRole("button", { name: "Create encrypted vault", exact: true });
    await create.waitFor({ timeout: 120000 });
    await page.getByLabel("Vault passphrase", { exact: true }).fill(passphrase);
    await page.getByLabel("Type the passphrase again").fill(passphrase);
    await page.getByLabel("Pricing Owner (name)").fill("Capacity test owner");
    assert.equal(await page.getByLabel("Vault capacity (licensed tier or lower)").inputValue(), tier, "the vault opens at the licensed tier");
    await keepRecoveryCode(page); await create.click();
    await ready(page);
    await page.locator('nav a[href="#data-hub"]').first().click();
    test.bytes = (await stat(await fixture(n))).size;
    await page.getByTestId("studio-files").setInputFiles(await fixture(n), { timeout: 120000 });
    await page.getByRole("button", { name: "Review import", exact: true }).click();
    const report = page.getByRole("heading", { name: "Batch report", exact: true });
    const alert = page.getByRole("alert").filter({ hasText: /allows up to|more than|exceeds your|out of memory|local operation failed|could not be saved|worker stopped/i }).first();
    await report.or(alert).first().waitFor({ timeout: 600000 });
    const confirm = page.getByRole("button", { name: "Confirm and import locally" });
    test.reviewed = await report.isVisible() && await confirm.isEnabled();
    test.message = (await page.getByRole("alert").allInnerTexts()).join(" | ");
    if (expectCommit) {
      assert.ok(test.reviewed, "review refused a file within the cap: " + test.message);
      await confirm.click();
      const failure = page.getByRole("alert").filter({ hasText: /local operation failed|could not be saved|out of memory|worker stopped/i }).first();
      const landed = kind === "lines"
        ? page.locator(`[data-testid="line-count"][data-value="${n}"]`).waitFor({ timeout: 600000 })
        : page.waitForFunction(wanted => [...document.querySelectorAll("dt")].some(el => el.textContent === "Products" && el.nextElementSibling?.textContent.replace(/\D/g, "") === wanted), String(n), { timeout: 600000 });
      await Promise.race([landed, failure.waitFor({ timeout: 600000 })]);
      if (await failure.isVisible()) assert.fail("commit failed: " + await failure.innerText());
    } else {
      assert.ok(!test.reviewed, "review accepted a file over the cap");
      if (kind === "lines") assert.ok(test.message.includes(cap.toLocaleString("en-US")) && /per import/i.test(test.message),
        "Expected the input limit, not an unrelated error: " + test.message);
    }
    test.after = await counts(page);
    // The reopened vault must hold exactly what the screen showed.
    await session.context.close();
    session = await open(profile);
    ({ page } = session);
    await page.goto(base + "/lab/vault");
    await page.getByLabel("Vault passphrase", { exact: true }).fill(passphrase);
    await page.getByRole("button", { name: "Unlock vault", exact: true }).click();
    await ready(page);
    test.reopened = await counts(page);
    if (dense && expectCommit) assert.equal(Number(test.reopened.products), Math.min(n, 200000));
    assert.deepEqual(test.reopened, test.after, "the reopened vault differs from the screen");
    assert.equal(Number(test.reopened[held]), expectCommit ? n : 0, `${held} after reopening`);
    test.outcome = "PASS";
  } catch (error) {
    test.outcome = "FAIL";
    test.error = String(error.message).slice(0, 400);
  } finally {
    await session.context.close().catch(() => undefined);
    await rm(profile, { recursive: true, force: true }).catch(() => undefined);
  }
  console.log(`${test.outcome}  ${tier} ${kind} ${String(n).padStart(8)}  expected ${test.expected}${test.error ? "  " + test.error : ""}`);
  results.push(test);
}
await mkdir("test-results", { recursive: true });
await writeFile(`test-results/capacity-${tier}-${kind}${dense ? "-dense" : ""}.json`, JSON.stringify(results, null, 2));
process.exitCode = results.every(r => r.outcome === "PASS") ? 0 : 1;
