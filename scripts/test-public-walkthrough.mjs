import assert from "node:assert/strict";
import { chromium } from "@playwright/test";
import ExcelJS from "exceljs";
const base = process.env.VAULT_TEST_URL || "http://127.0.0.1:3217";
const browser = await chromium.launch({ channel: "chrome" });
try {
  for (const width of [390, 1440]) {
    const page = await browser.newPage({ viewport: { width, height: 900 }, locale: "en-US", acceptDownloads: true });
    const res = await page.goto(base + "/walkthrough");
    assert.equal(res.status(), 200);
    assert.match(await page.locator("h1").innerText(), /supplier credits/);
    await page.getByRole("link", { name: "See the sample review" }).click();
    await page.getByText("Check the credit statement", { exact: false }).click();
    await page.getByText("Compare the totals", { exact: false }).click();
    assert.equal(await page.getByText("$32,500.00 × 4% = $1,300.00 expected. Subtract $950.00 received and $350.00 remains to review.").isVisible(), true);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
    assert.match(await page.getByRole("link", { name: "Workspace sign-in" }).getAttribute("href"), /^\/login$/);
    const pending = page.waitForEvent("download");
    await page.getByRole("link", { name: "Download sample review (.xlsx)" }).click();
    const download = await pending;
    const book = new ExcelJS.Workbook();
    await book.xlsx.readFile(await download.path());
    assert.deepEqual(book.worksheets.map(sheet => sheet.name), ["Review", "Terms", "Purchases", "Credits"]);
    assert.deepEqual([3,4,5,6].map(n => book.getWorksheet("Review").getCell("C" + n).value), [32500,1300,950,350]);
    await page.close();
  }
  const fr = await browser.newPage({ locale: "fr-CA" });
  await fr.goto(base + "/walkthrough");
  assert.match(await fr.locator("h1").innerText(), /avoirs fournisseurs/);
  console.log("Anonymous desktop and mobile walkthrough, evidence, workbook and French passed");
} finally { await browser.close(); }
