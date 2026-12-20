import assert from "node:assert/strict";
import { chromium } from "@playwright/test";
import ExcelJS from "exceljs";
const base = process.env.VAULT_TEST_URL || "http://127.0.0.1:3217";
const browser = await chromium.launch(process.argv.includes("--browser=chromium") ? {} : { channel: "chrome" });
try {
  for (const width of [390, 1440]) {
    const page = await browser.newPage({ viewport: { width, height: 900 }, locale: "en-US", acceptDownloads: true });
    const path = process.env.TEST_PUBLIC_ROOT === "1" && width === 390 ? "/" : "/walkthrough";
    const res = await page.goto(base + path);
    assert.equal(res.status(), 200);
    assert.equal(await page.getByRole("link",{name:"Plans and pricing"}).getAttribute("href"),"/pricing");
    const pricing = await browser.newPage({ viewport: { width, height: 900 }, locale: "en-US" });
    const response = await pricing.goto(base+"/pricing");
    assert.equal(response.status(),200);
    const cards = pricing.getByTestId("pricing-plans");
    assert.equal(await cards.locator("[data-tier]").count(),3);
    const scale = cards.locator('[data-tier="scale"]');
    assert.deepEqual(await scale.locator("dd").allTextContents(),["15","200,000","1,000,000","2,000,000"]);
    assert.match(await scale.innerText(),/1,999/);
    assert.ok(await pricing.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
    await pricing.close();
    assert.match(await page.locator("h1").innerText(), /supplier credits/);
    await page.getByRole("link", { name: "See a supplier claim checked" }).click();
    await page.getByText("Check the credit statement", { exact: false }).click();
    await page.getByText("Compare the totals", { exact: false }).click();
    assert.equal(await page.getByText("$32,500.00 × 4% = $1,300.00 expected. Subtract $950.00 received and $350.00 remains to review.").isVisible(), true);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
    assert.match(await page.getByRole("link", { name: "Workspace sign-in" }).getAttribute("href"), /^\/login$/);
    // Stress test S32 (17 Dec 2026): the logo goes to /, the page's own address, not /walkthrough.
    assert.equal(await page.locator("header a.brand").getAttribute("href"), "/");
    // Pre-pilot plan 3.1-3.2: the Playground continues this example, and the page says which plans have supplier claims.
    assert.equal(await page.getByTestId("walk-tier").innerText(), "Supplier claims are in the Professional and Scale plans.");
    assert.match(await page.getByTestId("walk-try").innerText(), /\$350\.00 still owed/);
    // Open Playground (blueprint item 44): the link opens try.rebatehq.app, with no sign-in.
    assert.equal(await page.getByRole("link", { name: "Open the Playground" }).getAttribute("href"), "https://try.rebatehq.app/#rebates-claims");
    // Pre-pilot readiness phase 1: the pilot request form replaces the mailto link as the main call to action.
    // Pilot plan item 5 (12 Dec 2026): the pitch has one path, the supplier claim checked first and then a guided pilot, from
    // the top of the page and again at the end of the review.
    const pilotLinks = page.getByRole("link", { name: "Request a guided pilot" });
    assert.equal(await pilotLinks.count(), 2);
    for (const link of await pilotLinks.all()) assert.equal(await link.getAttribute("href"), "#pilot-request");
    assert.equal(await page.getByTestId("walk-review-next").isVisible(), true);
    const request = page.getByTestId("pilot-request");
    assert.equal(await request.locator("form").getAttribute("action"), "/api/pilot-request");
    assert.equal(await request.locator("form").getAttribute("method"), "post");
    // The hidden field is out of the tab order and away from screen readers, and the visible fields are labelled.
    const trap = request.locator('input[name="website"]');
    assert.equal(await trap.getAttribute("tabindex"), "-1");
    assert.equal(await trap.evaluate(el => el.closest("[aria-hidden='true']") !== null), true);
    for (const label of ["Your name", "Work email", "Company"]) assert.equal(await request.getByLabel(label).isVisible(), true);
    // Stress test plan F1: the privacy notice and pilot terms are linked inside the form that collects these details.
    assert.equal(await request.getByRole("link", { name: "Privacy notice" }).getAttribute("href"), "https://rebatehq.app/legal/privacy");
    assert.equal(await request.getByRole("link", { name: "Pilot terms" }).getAttribute("href"), "https://rebatehq.app/legal/pilot-terms");
    assert.equal(await page.getByRole("link", { name: "Email us instead" }).getAttribute("href"), "mailto:support@rebatehq.app");
    assert.equal(await page.getByText("Ask about a pilot").count(), 0);
    // A plain visit carries no link tag; a pitch or test link's tag rides along in a hidden field, and a malformed one is dropped.
    assert.equal(await request.locator('input[name="ref"]').count(), 0);
    if (width === 1440) {
      await page.goto(base + "/walkthrough?ref=pitch-test_1");
      assert.equal(await page.getByTestId("pilot-request").locator('input[name="ref"]').getAttribute("value"), "pitch-test_1");
      await page.goto(base + "/walkthrough?ref=" + encodeURIComponent("bad tag<x>"));
      assert.equal(await page.getByTestId("pilot-request").locator('input[name="ref"]').count(), 0);
      await page.goto(base + path);
      await request.getByLabel("Your name").fill("Test Visitor");
      await request.getByLabel("Work email").fill("visitor@example.com");
      await request.getByLabel("Company").fill("Example Supply");
      await Promise.all([page.waitForURL(/[?&]pilot=/), request.getByRole("button", { name: "Send request" }).click()]);
      // Without an email service the form says so; with one (or a local receiver) it confirms. A repeat run within the hour may be limited.
      const state = await page.getByTestId("pilot-status").getAttribute("data-state");
      assert.ok(["sent", "unavailable", "busy"].includes(state), "the form answered with " + state);
      assert.equal(await page.getByTestId("pilot-status").isVisible(), true);
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
      await page.goto(base + path);
    }
    const pending = page.waitForEvent("download");
    await page.getByRole("link", { name: "Download sample review (.xlsx)" }).click();
    const download = await pending;
    const book = new ExcelJS.Workbook();
    await book.xlsx.readFile(await download.path());
    assert.deepEqual(book.worksheets.map(sheet => sheet.name), ["Review", "Terms", "Purchases", "Credits"]);
    assert.deepEqual([3,4,5,6].map(n => book.getWorksheet("Review").getCell("C" + n).value), [32500,1300,950,350]);
    await page.close();
  }
  const http = await browser.newContext();
  const callback = await http.request.get(base + "/?code=synthetic-test-code&unrelated=discard", { maxRedirects: 0 });
  // Next can render a navigation redirect as a meta refresh if streaming has begun.
  const redirectHeader = callback.headers().location;
  if (redirectHeader) assert.match(redirectHeader, /\/auth\/callback\?code=synthetic-test-code$/);
  else assert.match(await callback.text(), /http-equiv="refresh" content="\d+;url=\/auth\/callback\?code=synthetic-test-code"/);
  await http.close();
  if (process.env.TEST_LOGIN_LINK === "1") {
    const page = await browser.newPage({ locale: "en-US" });
    await page.goto(base + "/login");
    await page.getByRole("link", { name: "See how RebateHQ works before signing in" }).click();
    await page.getByRole("heading", { name: "Find out which supplier credits are still owed." }).waitFor();
    await page.close();
  }
  const fr = await browser.newPage({ locale: "fr-CA" });
  await fr.goto(base + "/walkthrough");
  assert.match(await fr.locator("h1").innerText(), /avoirs fournisseurs/);
  console.log("Anonymous desktop and mobile walkthrough, evidence, workbook and French passed");
} finally { await browser.close(); }
