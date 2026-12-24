// PR 1.1 (22 Dec 2026): moving between the vault and the account pages never asks for the passphrase again while the vault is
// unlocked, and a real page load, a lock or a sign-out still does. Every way out (the Settings sidebar and the workspace menu)
// is combined with every way back (sidebar, logo, browser Back, Forward), and after a form is used on each account page.
//
// Two modes. The lab (default, no sign-in) uses /lab/elsewhere as the account page, so Chrome and Firefox run it on any
// machine. With --auth it signs in on the disposable local stack and uses the real Users, Licence, Workspace and Audit pages.
// "The same worker" is proved three ways: the page object survives, one vault worker was ever constructed, and no passphrase
// field appears.
import assert from "node:assert/strict";
import { createPrivateKey, sign } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import { chromium, firefox } from "@playwright/test";
import { signInLocal } from "./vault-test-auth.mjs";
import { keepRecoveryCode } from './recovery-step.mjs';

const auth = process.argv.includes("--auth");
const channel = process.argv.find(v => v.startsWith("--browser="))?.split("=")[1] || "chrome";
const base = process.env.VAULT_TEST_URL || "http://127.0.0.1:3100", home = auth ? "/home" : "/lab/vault";
// --only=menu:sidebar runs one way out and one way back, to look at a single path quickly.
const only = process.argv.find(v => v.startsWith("--only="))?.split("=")[1]?.split(":") ?? null;
const secret = "synthetic-navigation-passphrase";
const PAGES = auth ? ["/account/users", "/account/licence", "/account/workspace", "/account/audit"] : ["/lab/elsewhere"];
const type = channel === "firefox" ? firefox : chromium;
const browser = await type.launch({ headless: true, ...(["chromium", "firefox"].includes(channel) ? {} : { channel }) });
const context = await browser.newContext({ viewport: { width: 1365, height: 900 }, serviceWorkers: "block" });
context.setDefaultTimeout(auth ? 30000 : 10000);
if (!auth) await context.route("**/api/licence?device=*", async r => {
  const issued = Math.floor(Date.now() / 1000), device = new URL(r.request().url()).searchParams.get("device");
  const payload = JSON.stringify({ v: 1, sub: "synthetic-lab-user", workspace: "synthetic-lab-workspace", device, tier: "scale", state: "active", issued, expires: issued + 3600, offlineUntil: issued + 86400, reason: "" });
  const key = createPrivateKey({ key: Buffer.from(process.env.LICENCE_SIGNING_KEY, "base64"), format: "der", type: "pkcs8" });
  await r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ payload, signature: sign(null, Buffer.from(payload), key).toString("base64") }) });
});
await context.addInitScript(() => {
  const Real = Worker;
  window.__vault = { workers: [], touches: 0 };
  window.Worker = class extends Real {
    constructor(url, options) { super(url, options); if (String(url).includes("/spike/vault-worker.js")) window.__vault.workers.push(this); }
    postMessage(message, ...rest) { if (message?.action === "touch") window.__vault.touches++; return super.postMessage(message, ...rest); }
  };
});
const page = await context.newPage();
const pageErrors = [];
page.on("pageerror", e => pageErrors.push(e.message));
const passphrase = () => page.getByLabel("Vault passphrase", { exact: true });
const settled = () => page.locator("#app-sidebar").or(passphrase()).first().waitFor();
const onPath = path => page.waitForURL(u => u.pathname === path);
const step = [];
/** The vault is on screen, unlocked, in the page and worker it was unlocked in. */
async function stillUnlocked(label) {
  step.push(label);
  await onPath(home); await settled();
  assert.equal(await passphrase().count(), 0, `${label}: the passphrase was asked for again`);
  assert.equal(await page.evaluate(() => window.__unlockedHere === true), true, `${label}: the page was reloaded`);
  assert.equal(await page.evaluate(() => window.__vault.workers.length), 1, `${label}: the vault worker was replaced`);
}
/** The account page is really on screen, not only in the address bar. */
async function onAccountPage(path, label) {
  await onPath(path);
  await (auth ? page.locator("#account-content") : page.getByTestId("lab-elsewhere-page")).waitFor();
  assert.equal(await page.locator("#app-sidebar").count(), 0, `${label}: the vault is still on screen at ${path}`);
  if (auth) assert.equal(await page.locator(`#account-sidebar a[href="${path}"]`).getAttribute("aria-current"), "page", `${label}: ${path} shows another page`);
  assert.equal(await page.evaluate(() => window.__unlockedHere === true), true, `${label}: opening ${path} reloaded the page`);
}
const OUT = {
  sidebar: async path => { await page.locator('#app-sidebar a[href="#settings"]').click(); await page.locator('#app-sidebar a[href="#settings-storage"]').click(); await page.locator(`#app-sidebar a[href="${path}"]`).click(); },
  menu: async path => { await page.evaluate(() => { location.hash = "settings-currency"; }); await page.getByTestId("account-menu").click(); await page.locator(`a[href="${path}"]:visible`).last().click(); },
};
const accountLink = href => page.locator(`#account-sidebar a[href="${href}"]`).first();
const BACK = {
  sidebar: () => auth ? accountLink("/home#settings-general").click() : page.getByTestId("lab-back").click(),
  parent: () => auth ? accountLink("/home#settings").click() : page.getByTestId("lab-back").click(),
  logo: () => auth ? page.locator('#account-sidebar a[href="/home"]').first().click() : page.getByTestId("lab-back").click(),
  back: () => page.goBack(),
  backForward: async path => { await page.goBack(); await stillUnlocked("Back before Forward"); await page.goForward(); await onAccountPage(path, "Forward"); await page.goBack(); },
};
/** A form on each account page, used for real: the page answers without a reload. */
const FORMS = {
  "/account/users": async () => { await page.getByLabel("Email address").fill("navigation-gate@example.test"); const answer = page.waitForResponse(r => new URL(r.url()).pathname === "/api/invites" && r.request().method() === "POST"); await page.getByRole("button", { name: "Invite user", exact: true }).click(); await answer; },
  "/account/licence": async () => { await page.getByLabel("Location name").fill("Navigation gate branch"); const answer = page.waitForResponse(r => new URL(r.url()).pathname === "/api/licence/locations" && r.request().method() === "POST"); await page.getByRole("button", { name: "Add location", exact: true }).click(); await answer; },
  "/account/workspace": async () => { await page.getByTestId("workspace-close").locator("input").fill("not the workspace name"); await page.getByTestId("workspace-close").locator("input").press("Enter"); },
  "/account/audit": async () => { const answer = page.waitForResponse(r => new URL(r.url()).pathname === "/api/audit" && r.url().includes("action=device")); await page.getByLabel("Action contains").fill("device"); await answer; await page.getByRole("button", { name: "Apply filters", exact: true }).click(); },
};
const results = { date: new Date().toISOString(), auth, channel, browser: browser.version(), pages: PAGES, checks: {} };
await mkdir("test-results", { recursive: true });
try {
  if (auth) await signInLocal(context, page, base);
  await page.goto(base + home); await passphrase().waitFor({ timeout: 60000 });
  await passphrase().fill(secret); await page.getByLabel("Type the passphrase again").fill(secret);
  await page.getByLabel("Pricing Owner (name)").fill("Synthetic navigation owner");
  await keepRecoveryCode(page); await page.getByRole("button", { name: "Create encrypted vault", exact: true }).click();
  await page.getByRole("button", { name: "Lock vault", exact: true }).first().waitFor({ timeout: 120000 });
  await page.evaluate(() => { window.__unlockedHere = true; });

  // The Owner chooses the idle lock time; it is kept in the vault (checked again after the lock below).
  await page.evaluate(() => { location.hash = "settings-passphrase"; });
  assert.equal(await page.getByTestId("idle-current").getAttribute("data-minutes"), "30", "A new vault does not start with the standard idle time");
  assert.deepEqual(await page.getByTestId("idle-minutes").locator("option").evaluateAll(all => all.map(o => o.value)), ["5", "10", "30", "60"]);
  await page.getByTestId("idle-minutes").selectOption("60"); await page.getByTestId("idle-save").click();
  await page.locator('[data-testid="idle-current"][data-minutes="60"]').waitFor({ timeout: 60000 });
  let round = 0;
  for (const path of PAGES) for (const [out, leave] of Object.entries(OUT)) for (const [back, comeBack] of Object.entries(BACK)) {
    if (only && (only[0] !== out || only[1] !== back)) continue;
    const label = `${path}: out by ${out}, back by ${back}`;
    await leave(path); await onAccountPage(path, label);
    await comeBack(path); await stillUnlocked(label); round++;
  }
  results.checks.roundTrips = round;
  if (auth) for (const path of PAGES) {
    await OUT.sidebar(path); await onAccountPage(path, path);
    await FORMS[path](); await onAccountPage(path, `${path} after its form`);
    await page.goBack(); await stillUnlocked(`${path}: Back after its form`);
  }
  if (auth) results.checks.formsKeepVault = PAGES.length;

  // Working on an account page counts as activity, so the idle lock does not run out under someone who is busy there.
  await OUT.sidebar(PAGES[0]); await onAccountPage(PAGES[0], "activity");
  await page.waitForTimeout(5200); const before = await page.evaluate(() => window.__vault.touches);
  await page.keyboard.press("Shift"); await page.waitForTimeout(200);
  assert.ok(await page.evaluate(() => window.__vault.touches) > before, "Activity on an account page did not reach the vault's idle timer");
  results.checks.activityElsewhere = true;

  // A lock while an account page is on screen holds: coming back asks for the passphrase, in the same page.
  await page.evaluate(() => window.__vault.workers[0].postMessage({ id: "gate-lock", action: "lock", data: {} }));
  await page.goBack(); await onPath(home); await passphrase().waitFor();
  assert.equal(await page.locator("#app-sidebar").count(), 0, "A vault locked on an account page came back unlocked");
  results.checks.lockWhileAway = true;
  const unlock = async () => { await passphrase().fill(secret); await page.getByRole("button", { name: "Unlock vault", exact: true }).click(); await page.locator("#app-sidebar").waitFor({ timeout: 60000 }); };
  await unlock();
  await page.evaluate(() => { location.hash = "settings-passphrase"; });
  assert.equal(await page.getByTestId("idle-current").getAttribute("data-minutes"), "60", "The idle time was lost when the vault locked");
  results.checks.idleTimeKept = true;
  // A real page load ends the worker and its key: from the vault, and from an account page.
  await page.reload(); await passphrase().waitFor({ timeout: 60000 }); await unlock();
  await OUT.sidebar(PAGES[0]); await onPath(PAGES[0]); await page.reload(); await page.goto(base + home); await passphrase().waitFor({ timeout: 60000 });
  results.checks.reloadLocks = true;
  if (auth) {
    await unlock(); await OUT.sidebar(PAGES[0]); await onPath(PAGES[0]);
    await page.getByTestId("sign-out").click();
    // PR 4.7: a vault is kept here, so signing out asks what becomes of it. Without a cloud copy the box is not ticked, and the vault stays.
    await page.locator('[data-testid="leave"][data-state="noCopy"]').waitFor(); assert.equal(await page.getByTestId("leave-remove").isChecked(), false, "it would remove a vault that is saved nowhere"); await page.getByTestId("leave-go").click(); await onPath("/login");
    await page.goBack().catch(() => undefined); await page.waitForTimeout(1500);
    assert.equal(await page.locator("#app-sidebar").count(), 0, "Back after signing out showed an unlocked vault");
    results.checks.signOutLocks = true;
  } else {
    // PR 4.7 where cloud copies are off, as on every server now: the vault is saved nowhere else. From the locked screen it stays unless asked for; with the workspace name typed it goes.
    let signedOut = 0; await context.route("**/api/auth/logout", async r => { signedOut++; await r.fulfill({ status: 303, headers: { location: PAGES[0] } }); }); await page.evaluate(() => localStorage.setItem("rebatehq.lab.signOut", "1"));
    const files = () => page.evaluate(async () => { const out = [], root = await navigator.storage.getDirectory(); for await (const d of (await root.getDirectoryHandle("rebatehq-vaults")).values()) for await (const f of d.values()) out.push(f.name); return out; }), dialog = page.locator('[data-testid="leave"][data-state="noCopy"]'), box = page.getByTestId("leave-remove"), leaveNow = page.getByTestId("leave-go");
    await page.reload(); await passphrase().waitFor({ timeout: 60000 }); await page.getByTestId("sign-out").click(); await dialog.waitFor(); assert.equal(await box.isChecked(), false, "it would remove a vault that is saved nowhere"); await leaveNow.click(); await onPath(PAGES[0]); assert.equal(signedOut, 1); assert.ok((await files()).length > 0, "the vault went although nobody asked");
    await page.goto(base + home); await passphrase().waitFor({ timeout: 60000 }); await unlock(); await page.getByTestId("account-menu").click(); await page.getByTestId("sign-out").click(); await dialog.waitFor(); await box.check(); await page.getByTestId("leave-owner").waitFor(); assert.ok(await leaveNow.isDisabled(), "one click loses the vault");
    const label = await page.getByTestId("leave").locator("label").last().innerText(), name = /^Type (.+) to confirm/.exec(label.trim())[1]; await page.getByTestId("leave-name").fill(name + "x"); assert.ok(await leaveNow.isDisabled(), "a wrong name"); await page.getByTestId("leave-name").fill(name); await leaveNow.click(); await onPath(PAGES[0]); assert.equal(signedOut, 2); assert.deepEqual(await files(), [], "left on the disk");
    assert.deepEqual(await page.evaluate(() => Object.keys(localStorage).filter(k => /^rebatehq-(device|licence)/.test(k))), [], "left in the browser"); await page.goto(base + home); await page.getByRole("button", { name: "Create encrypted vault", exact: true }).waitFor({ timeout: 60000 }); results.checks.signOutTakesTheVault = true;
  }
  assert.deepEqual(pageErrors, [], "The navigation gate saw page errors");
  await writeFile(`test-results/settings-navigation-${channel}${auth ? "-auth" : ""}.json`, JSON.stringify(results, null, 2));
  console.log(`Settings navigation (${channel}, ${auth ? "real account pages" : "lab"}): ${round} round trips and ${Object.keys(results.checks).length} checks passed.`);
} catch (error) {
  await page.screenshot({ path: `test-results/settings-navigation-${channel}-failure.png` }).catch(() => undefined);
  console.error("Settings navigation failed after:", step.at(-1) ?? "(start)", "at", new URL(page.url()).pathname + new URL(page.url()).hash);
  throw error;
} finally { await browser.close(); }
