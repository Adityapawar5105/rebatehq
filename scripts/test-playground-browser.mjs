// Open Playground browser gate, tryUi (blueprint section 22, item 44). Serves out-playground/ like the static host
// (scripts/serve-playground.mjs) and checks, in a real browser:
//   - the page and its worker talk only to the Playground's own origin, and set no cookie;
//   - the sample distributor loads with no sign-in or passphrase, and the planted leaks match the manifest to the cent;
//   - the screen: the sample bar with the list price, the tour, plan badges, HAR-2026-Q3 with $350.00 owed, and no
//     sign-out, lock, backup, passphrase, team, storage, offline or benchmark pages;
//   - the owner's own file (Phase 2): a small invoice export is read in the tab, its definite losses match the file to
//     the cent, and the drop zone's privacy sentence holds (the network check below covers this step too);
//   - blocked commands are refused by the worker itself, and demo mode cannot start on an origin off the allow-list;
//   - after the tab closes, the origin holds no OPFS files and no IndexedDB database.
// The build must allow http://try.localhost:<port>: PLAYGROUND_EXTRA_ORIGINS=http://try.localhost:3200 node scripts/build-playground.mjs
// Usage: node scripts/test-playground-browser.mjs --browser=chromium|chrome|firefox [--port=3200]
import assert from "node:assert/strict";
import JSZip from "jszip";
import { spawn } from "node:child_process";
import { readFileSync } from "node:fs";
import path from "node:path";
import { chromium, firefox } from "@playwright/test";

const arg = (name, fallback) => process.argv.find(a => a.startsWith(`--${name}=`))?.split("=")[1] ?? fallback;
const kind = arg("browser", "chromium"), port = Number(arg("port", "3200"));
const origin = `http://try.localhost:${port}`, offList = `http://localhost:${port}`;
const root = path.resolve(import.meta.dirname, "..");
const manifest = JSON.parse(readFileSync(path.join(root, "tests/fixtures/playground-manifest.json"), "utf8"));
const results = { browser: kind, checks: {}, measurements: {} };

const server = spawn(process.execPath, [path.join(root, "scripts/serve-playground.mjs"), String(port)], { stdio: ["ignore", "pipe", "inherit"] });
await new Promise((resolve, reject) => { server.stdout.on("data", d => { if (/Playground on/.test(String(d))) resolve(); }); server.on("exit", code => reject(new Error(`server exited ${code}`))); });

// Firefox does not resolve *.localhost by itself; this preference sends try.localhost to this machine.
const browser = kind === "firefox"
  ? await firefox.launch({ firefoxUserPrefs: { "network.dns.localDomains": "try.localhost" } })
  : await chromium.launch(kind === "chrome" ? { channel: "chrome" } : {});
const own = url => url.startsWith(origin + "/") || url.startsWith("blob:") || url.startsWith("data:");
try {
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, locale: "en-US" });
  const requests = [];
  context.on("request", r => requests.push(r.url()));
  const page = await context.newPage();
  page.on("worker", w => w.on("console", () => undefined));
  const errors = []; page.on("pageerror", e => errors.push(String(e)));
  // 11 Dec 2026 QA: the console's errors and warnings are written to the report, so they can be read and fixed.
  const consoleLines = []; page.on("console", m => { if (m.type() === "error" || m.type() === "warning") consoleLines.push(`${m.type()}: ${m.text().slice(0, 300)}`); });

  // ---- Open with no sign-in, time to the first number.
  const t0 = Date.now();
  const res = await page.goto(origin + "/");
  assert.equal(res.status(), 200);
  for (const header of ["content-security-policy", "cross-origin-opener-policy", "x-frame-options"]) assert.ok(res.headers()[header], `missing ${header}`);
  assert.match(res.headers()["content-security-policy"], /connect-src 'self' blob:/);
  assert.match(res.headers()["cache-control"] ?? "", /no-transform/, "without no-transform the CDN may inject its analytics beacon");
  assert.doesNotMatch(res.headers()["content-security-policy"], /'unsafe-eval'|supabase/i); // 'wasm-unsafe-eval' is needed for the engine
  await page.getByTestId("demo-loading").waitFor({ timeout: 30_000 }).catch(() => undefined);
  const leak = page.getByTestId("cash-leak-value");
  await leak.waitFor({ timeout: 240_000 });
  await page.waitForFunction(() => /[1-9]/.test(document.querySelector('[data-testid="cash-leak-value"]')?.textContent ?? ""), null, { timeout: 120_000 });
  results.measurements.firstNumberMs = Date.now() - t0;
  assert.equal(await page.getByLabel("Passphrase").count(), 0, "the Playground asked for a passphrase");
  results.checks.opensWithoutSignIn = true;

  // ---- The screen.
  const bar = page.getByTestId("demo-bar");
  assert.match(await bar.innerText(), /Scale plan \(\$1,999 a month, billed annually; list price, pilot terms are separate\)/);
  assert.match(await bar.innerText(), /Closing this tab clears everything/);
  assert.equal(await bar.getByTestId("demo-pilot").getAttribute("href"), "https://app.rebatehq.app/walkthrough#pilot-request");
  assert.equal(await page.getByTestId("demo-tour").locator("li").count(), 5);
  // The tour shrinks to one line so it stops covering wide tables, and grows back on the same step.
  await page.getByTestId("demo-tour-shrink").click();
  assert.equal(await page.getByTestId("demo-tour").locator("li").count(), 0, "the shrunk tour still lists its steps");
  assert.match(await page.getByTestId("demo-tour").innerText(), /Step 1 of 5/i);
  await page.getByTestId("demo-tour-expand").click();
  assert.equal(await page.getByTestId("demo-tour").locator("li").count(), 5);
  assert.equal(await page.getByRole("button", { name: "Lock vault" }).count(), 0, "a lock button in the Playground");
  assert.equal(await page.getByRole("button", { name: "Sign out" }).count(), 0, "a sign-out button in the Playground");
  assert.equal(await page.getByTestId("licence-status").count(), 0);
  assert.equal(await page.getByTestId("sample-banner").count(), 0, "the app's Remove sample data banner in the Playground");
  const hrefs = await page.locator("#app-sidebar a").evaluateAll(as => as.map(a => a.getAttribute("href")));
  for (const hidden of ["#settings-backup", "#settings-passphrase", "#settings-team", "#settings-storage", "#settings-offline", "#settings-handoff", "#settings-grid", "#reports-benchmarks", "#settings-sharing", "#inbox", "#inbox-for-you", "#inbox-team", "#inbox-sharing"]) assert.ok(!hrefs.includes(hidden), `${hidden} is in the Playground sidebar`);
  results.checks.screen = { bar: true, price: true, tour: true, noLock: true, noSignOut: true, hiddenPages: true };

  // ---- Stress test S15 (17 Dec 2026): another page opens at the top, not at the scroll position of the page before,
  // and a link to a section of the new page (the Home leak button) still lands on that section.
  const homeLink = page.locator('#app-sidebar a[href="#home"]').first();
  const scrolled = () => page.evaluate(() => Math.round(scrollY));
  for (const href of ["#margin-waterfall", "#rebates-customer", "#pricing"]) {
    await homeLink.click();
    await page.getByTestId("cash-leak-value").waitFor();
    await page.evaluate(() => scrollTo(0, document.documentElement.scrollHeight));
    assert.ok(await scrolled() > 100, "Home is too short to scroll down");
    const link = page.locator(`#app-sidebar a[href="${href}"]`).first();
    if (await link.count()) await link.click(); else await page.evaluate(h => { location.hash = h; }, href);
    await page.waitForFunction(h => location.hash === h, href);
    await page.waitForTimeout(300);
    assert.equal(await scrolled(), 0, `${href} opened mid-page`);
  }
  await homeLink.click();
  await page.getByTestId("cash-leak-open").click();
  await page.waitForFunction(() => { const r = document.getElementById("leaks-heading")?.getBoundingClientRect(); return !!r && r.top >= 0 && r.top < innerHeight; }, null, { timeout: 10_000 });
  assert.ok(await scrolled() > 0, "the leak button no longer brings the findings into view");
  await homeLink.click();
  await page.getByTestId("cash-leak-value").waitFor();
  assert.equal(await scrolled(), 0);
  results.checks.openAtTop = { pages: 3, anchorKept: true };

  // ---- Stress test S19: the Create new menu stays inside the screen on a narrow window (the button wraps to the left).
  const create = page.getByTestId("home-create"), menu = create.locator("ul");
  for (const [width, height] of [[500, 800], [320, 700], [1280, 900]]) {
    await page.setViewportSize({ width, height });
    await create.locator("summary").click();
    await menu.waitFor();
    const inside = () => menu.evaluate(m => { const r = m.getBoundingClientRect(); return r.left >= 0 && r.right <= document.documentElement.clientWidth; });
    let ok = false;
    for (let i = 0; i < 20 && !(ok = await inside()); i++) await page.waitForTimeout(100);
    assert.ok(ok, `the Create new menu leaves the screen at ${width}px`);
    await page.keyboard.press("Escape");
    await menu.waitFor({ state: "hidden" });
  }
  results.checks.createMenuInView = { widths: [500, 320, 1280] };

  // The tour must leave the leak column available at desktop and zoomed viewport widths.
  await page.getByTestId("demo-tour-next").click();
  const amounts = page.getByTestId("leak-amount");
  await amounts.first().waitFor({timeout: 60000});
  assert.equal(await amounts.count(), 8, "the sample has eight finding rows");
  for (const [width,height] of [[1366,900],[683,450],[390,844],[320,700]]) {
    await page.setViewportSize({width,height});
    for (const button of await amounts.all()) {
      assert.ok((await button.getAttribute("aria-label")).includes(await button.innerText()));
      await button.click({trial:true});
    }
    for (const button of [amounts.first(), amounts.last()]) {
      await button.focus();
      if (width <= 390) assert.ok(await button.evaluate(el => {
        const label = el.previousElementSibling;
        return label?.getBoundingClientRect().height > 0 && el.getAttribute("aria-label").includes(label.textContent);
      }), "phone amount lacks its visible finding");
      await page.keyboard.press("Enter");
      await page.getByRole("dialog").waitFor();
      await page.getByRole("dialog").getByRole("heading").first().focus();
      await page.keyboard.press("Escape");
      await page.getByRole("dialog").waitFor({state:"hidden"});
      assert.ok(await button.evaluate(el => el === document.activeElement));
    }
  }
  await page.setViewportSize({width:1280,height:900});
  results.checks.accessibleAmounts = true;

  // ---- Stress test S18 (17 Dec 2026): "View as" in the sample bar shows what another role sees. A Sales Rep sees no
  // Margin, Vendors or Data Hub and no cash leak on Home (decision 16); the tour is hidden, and the banner brings the full view back.
  {
    await page.locator('#app-sidebar a[href="#home"]').first().click();
    await page.getByTestId("cash-leak-value").waitFor();
    const viewAs = page.getByTestId("demo-view-as");
    const options = await viewAs.locator("option").allInnerTexts();
    assert.equal(options.length, 7, "View as lists the full view and the six other roles");
    assert.ok(!options.slice(1).some(o => /^Owner$/.test(o)));
    await viewAs.selectOption("sales_rep");
    await page.getByTestId("preview-banner").waitFor();
    assert.match(await page.getByTestId("preview-banner").innerText(), /Sales Rep/);
    assert.equal(await viewAs.inputValue(), "sales_rep");
    assert.match(await page.getByTestId("role-banner").innerText(), /with the Sales Rep view/, "Home still says Pricing Owner during the preview");
    const repHrefs = await page.locator("#app-sidebar a").evaluateAll(as => as.map(a => a.getAttribute("href")));
    for (const hidden of ["#margin", "#vendors", "#data-hub"]) assert.ok(!repHrefs.some(h => h === hidden || h?.startsWith(hidden + "-")), `${hidden} is shown to a Sales Rep`);
    assert.ok(repHrefs.includes("#quotes"), "a Sales Rep has no Quotes");
    assert.equal(await page.getByTestId("cash-leak-value").count(), 0, "a Sales Rep sees the cash leak");
    assert.equal(await page.getByTestId("demo-tour").count(), 0, "the tour covers the preview");
    // An address of a page the role cannot open falls back to Home rather than showing it.
    await page.evaluate(() => { location.hash = "#margin-waterfall"; });
    await page.waitForTimeout(500);
    assert.equal(await page.getByTestId("cash-leak-value").count(), 0);
    // "Check your own file" needs Data Hub, which a Sales Rep does not have: it ends the preview and opens the check.
    await page.getByTestId("demo-own").click();
    await page.getByTestId("own-pick").waitFor({ state: "attached", timeout: 10_000 });
    await page.getByTestId("preview-banner").waitFor({ state: "hidden" });
    // Preview again, then leave by the banner's own button.
    await viewAs.selectOption("sales_rep");
    await page.getByTestId("preview-banner").getByRole("button").click();
    await page.getByTestId("preview-banner").waitFor({ state: "hidden" });
    assert.equal(await viewAs.inputValue(), "");
    await page.locator('#app-sidebar a[href="#home"]').first().click();
    await page.getByTestId("cash-leak-value").waitFor();
    assert.ok(await page.locator('#app-sidebar a[href="#margin"]').count() > 0, "Margin did not come back");
    await page.getByTestId("demo-tour").waitFor();
    assert.match(await page.getByTestId("role-banner").innerText(), /as its Pricing Owner/);
    results.checks.rolePreview = { role: "sales_rep", noCostSections: true, noCashLeak: true, tourHidden: true, ownFileEndsPreview: true, back: true };
  }

  const shots = process.env.PLAYGROUND_SCREENSHOTS;
  // Team chat was retired on 14 Dec 2026: the old Team page's address opens nothing of it in the Playground.
  await page.goto(origin + "/#inbox-team");
  await page.locator("#app-sidebar").waitFor({ timeout: 60000 });
  assert.equal(await page.getByTestId("team-conversation").count(), 0, "the retired team chat is still in the Playground");
  // Simple sharing (15 Dec 2026): the Inbox section is gone and sharing is never set up in the Playground.
  assert.equal(await page.getByTestId("relay-panel").count(), 0, "the sharing panel is in the Playground");
  // The accent colour in Settings changes the app's accent at once.
  await page.goto(origin + "/#settings-general"); await page.getByTestId("accent-picker").waitFor();
  await page.getByTestId("accent-picker").getByText("Blue", { exact: true }).click();
  assert.equal(await page.evaluate(() => document.documentElement.dataset.accent), "blue", "the accent colour did not apply");
  if (shots) await page.screenshot({ path: shots + "/accent-blue.png", fullPage: true });
  await page.getByTestId("accent-picker").getByText("Rust", { exact: true }).click();
  assert.equal(await page.evaluate(() => document.documentElement.dataset.accent), undefined);
  results.checks.settings = { noTeamChat: true, accent: true };

  await page.goto(origin + "/#rebates-claims");
  await page.getByTestId("supplier-claims-grid").getByRole("cell", { name: "HAR-2026-Q3", exact: true }).waitFor({ timeout: 120_000 });
  assert.match(await page.getByTestId("supplier-guide").innerText(), /HAR-2026-Q3.*350\.00 is still owed/s);
  assert.match(await page.getByTestId("plan-badge").first().innerText(), /^Professional and Scale \(from \$999 a month\)$/);
  const guide = await page.getByTestId("supplier-guide").innerText();
  assert.match(guide, /Reload to reset/);
  assert.doesNotMatch(guide, /Remove sample data/);
  results.checks.supplierCase = { claim: "HAR-2026-Q3", owed: "$350.00", planBadge: true };
  // Stress test S16 (17 Dec 2026): a claim with money still owed after its due date is flagged in the grid with a
  // days-past-due badge (the status cell itself is unchanged). HAR-2026-Q2 ($1,100, nothing received) was due 31 Jul 2026; days are counted to the browser's local date.
  {
    const q2 = page.getByTestId("supplier-claims-grid").getByRole("row").filter({ hasText: "HAR-2026-Q2" });
    await q2.getByTestId("claim-days-past-due").waitFor();
    const days = await page.evaluate(() => { const d = new Date(); return Math.round((Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) - Date.UTC(2026, 6, 31)) / 86_400_000); });
    assert.ok(days > 1);
    assert.equal(await q2.getByTestId("claim-days-past-due").innerText(), `${days} days past due`);
    results.checks.overdueFlagged = { claim: "HAR-2026-Q2", days };
  }

  const tid = id => page.getByTestId(id);
  // Stress test S7 (17 Dec 2026): a person ticks "I checked this mapping" themselves before "Check my file"; the check
  // never ticks it for them. Every check below ticks it first when the mapping asks for it.
  const mappingBox = () => page.getByRole("checkbox", { name: "I checked this mapping", exact: true });
  const ownGo = async (id = "own-check-go") => { await tid(id).waitFor(); const box = mappingBox(); if (await box.count() && await box.isVisible() && !(await box.isChecked())) await box.check(); await tid(id).click(); };
  const q3 = tid("supplier-claims-grid").getByRole("row").filter({hasText:"HAR-2026-Q3"});
  await q3.getByRole("button",{name:"Review claim"}).click();
  const balance = async (cents, display) => {
    await page.locator('[data-testid="claim-balance"][data-outstanding="'+cents+'"]').waitFor();
    await q3.getByText(display,{exact:true}).first().waitFor();
    for (const link of ["finance-download","controller-download"]) assert.equal(await tid(link).count(),0);
  };
  const prepare = async () => {
    await tid("finance-csv").click();
    await tid("finance-download").waitFor();
    await tid("controller-xlsx").click();
    await tid("controller-download").waitFor();
    assert.match(await tid("finance-rows").innerText(), /USD/);
    assert.notEqual(await tid("finance-download").innerText(),await tid("controller-download").innerText());
  };
  const pay = async ref => {
    await tid("payment-reference").fill(ref);
    await tid("payment-amount").fill("125.35");
    await tid("payment-record").click();
  };
  await balance("35000","$350.00");
  await prepare();
  await pay("Bank-001");
  await balance("22465","$224.65");
  await pay(" bank-001 ");
  await tid("claim-payment-error").waitFor();
  await balance("22465","$224.65");
  // Stress test S6 (17 Dec 2026): a refused payment is shown in the payment form, beside Record payment, with focus.
  const nearAndFocused = async (container, id, what) => {
    await container.getByTestId(id).waitFor();
    assert.equal(await page.evaluate(i => { const el = document.activeElement, sel = `[data-testid="${i}"]`; return !!el && el !== document.body && (!!el.closest(sel) || (el.getAttribute("tabindex") === "-1" && !!el.querySelector(sel))); }, id), true, what + ": focus is not on the error");
  };
  await nearAndFocused(tid("claim-payment-form"), "claim-payment-error", "a duplicate payment");
  await tid("payment-reference").fill("Bank-OVER"); await tid("payment-amount").fill("9000.00"); await tid("payment-record").click();
  await nearAndFocused(tid("claim-payment-form"), "claim-payment-error", "an overpayment");
  await balance("22465","$224.65");
  const [bundleDownload] = await Promise.all([page.waitForEvent("download"),tid("finance-package").click()]);
  const bundleZip = await JSZip.loadAsync(readFileSync(await bundleDownload.path()));
  const bundleManifest = JSON.parse(await bundleZip.file("manifest.json").async("string"));
  assert.equal(bundleManifest.totalsCents.owed,"132465");
  assert.equal(bundleManifest.files.length,3);
  assert.equal(bundleZip.file(/\.xlsx$/).length,2);
  assert.match(await bundleZip.file(/\.csv$/)[0].async("string"),/HAR-2026-Q3[^\n]*224\.65/);
  results.checks.financePackage = true;
  await prepare();
  assert.match(await tid("controller-ready").innerText(), /1,324\.65/);
  const [finance] = await Promise.all([page.waitForEvent("download"),tid("finance-download").click()]);
  assert.match(readFileSync(await finance.path(),"utf8"),/HAR-2026-Q3[^\n]*224\.65/);
  await tid("finance-export").locator("details summary").filter({hasText:/Compare returned CSV/}).click();
  await tid("finance-return").setInputFiles(await finance.path());
  await tid("finance-comparison").filter({hasText:/Missing 0.*extra 0/i}).waitFor();
  await tid("claim-payment-void").locator("xpath=ancestor::tr").filter({hasText:"Bank-001"}).getByTestId("claim-payment-void").click();
  await tid("claim-void-reason").selectOption("wrong_amount");
  await tid("claim-void-do").click();
  await balance("35000","$350.00");
  await prepare();
  await tid("adjust-amount").fill("350.00");
  await tid("adjust-reason").selectOption("short_payment_accepted");
  await tid("adjust-record").click();
  await balance("0","$0.00");
  await page.getByText("Settled with write-off",{exact:true}).first().waitFor();
  results.checks.claimFreshness = true;

  // S6: Price Check, a quote line and a guardrail each show a refusal beside their button, with focus.
  await page.evaluate(() => { location.hash = "quotes-check"; });
  await tid("check-sku").fill("NO-SUCH-ITEM-S6");
  await page.getByRole("button", { name: "Check price", exact: true }).click();
  await nearAndFocused(page, "price-check-error", "an unknown item in Price Check");
  assert.equal(await tid("price-check-result").count(), 0, "an earlier Price Check result stays under a new error");
  await tid("check-sku").fill("P-00001"); await tid("check-customer").fill("C-0001");
  await page.getByRole("button", { name: "Check price", exact: true }).click();
  await tid("price-check-result").waitFor(); assert.equal(await tid("price-check-error").count(), 0);
  await tid("check-start-quote").click(); await tid("price-1").waitFor();
  // S30: Enter in the price applies it, as Update prices does.
  await tid("price-1").fill("12.345"); await tid("price-1").press("Enter");
  await nearAndFocused(page, "quote-line-error", "a price with three decimals applied with Enter");
  await tid("price-1").fill("12.345"); await page.getByRole("button", { name: "Update prices", exact: true }).click();
  await nearAndFocused(page, "quote-line-error", "a price with three decimals");
  assert.match(await tid("quote-line-error").innerText(), /two decimal places/);
  await page.evaluate(() => { location.hash = "pricing-rules"; });
  for (const [label, value] of Object.entries({ "Customer tier": "S6", "Product category": "S6", "Start price": "120.00", "Target price": "100.00", "Floor price": "110.00" }))
    await page.getByLabel(label, { exact: true }).fill(value);
  await page.getByRole("button", { name: "Save guardrails", exact: true }).click();
  await nearAndFocused(page, "guard-error", "a floor above the target");
  results.checks.errorsInView = { claimPayment: true, overpayment: true, priceCheck: true, quoteLine: true, enterApplies: true, guardrail: true };

  // ---- Stress test S27 (17 Dec 2026): the skip link keeps the page address and moves focus to the content; after an
  // action the focus is not left on the page body.
  await page.setViewportSize({ width: 1365, height: 900 });
  await page.evaluate(() => { location.hash = "quotes-check"; });
  await tid("check-sku").waitFor();
  await page.getByTestId("skip-link").focus();
  await page.keyboard.press("Enter");
  assert.equal(await page.evaluate(() => location.hash), "#quotes-check", "the skip link changed the page address");
  assert.equal(await page.evaluate(() => document.activeElement?.id), "local-content", "the skip link did not move focus to the content");
  await tid("check-sku").fill("P-00001"); await tid("check-customer").fill("C-0001");
  const checkButton = page.getByRole("button", { name: "Check price", exact: true });
  await checkButton.focus(); await page.keyboard.press("Enter");
  await tid("price-check-result").waitFor();
  await page.waitForTimeout(300);
  assert.notEqual(await page.evaluate(() => document.activeElement?.tagName), "BODY", "focus fell to the page body after Check price");
  results.checks.keyboard = { skipLinkKeepsAddress: true, focusAfterAction: true };

  // ---- S28: field labels in one row line up, the negotiation button sits on its select, the whale chart fills its card,
  // and the margin page keeps its cards in place while its figures are calculated (measured where the browser reports
  // layout shifts: Chromium, not Firefox).
  const labelTops = await page.locator("#price-check-heading").locator("xpath=ancestor::section[1]").locator("form label").evaluateAll(ls => ls.map(l => Math.round(l.getBoundingClientRect().top)));
  assert.ok(labelTops.length >= 3 && Math.max(...labelTops) - Math.min(...labelTops) <= 2, `Price Check labels are not in line: ${labelTops}`);
  await page.evaluate(() => { location.hash = "vendors-review"; });
  await tid("negotiation-download").waitFor();
  const [selectBox, buttonBox] = [await tid("negotiation-vendor").boundingBox(), await tid("negotiation-download").boundingBox()];
  assert.ok(Math.abs((selectBox.y + selectBox.height) - (buttonBox.y + buttonBox.height)) <= 3, `the negotiation button is ${Math.round((buttonBox.y + buttonBox.height) - (selectBox.y + selectBox.height))}px off its select`);
  await page.evaluate(() => { location.hash = "home"; });
  await page.getByTestId("cash-leak-value").waitFor();
  await page.evaluate(() => { window.__shift = 0; if (PerformanceObserver.supportedEntryTypes.includes("layout-shift")) new PerformanceObserver(l => { for (const e of l.getEntries()) if (!e.hadRecentInput && e.sources.some(x => x.node instanceof Element && x.node.closest("#local-content"))) window.__shift += e.value; }).observe({ type: "layout-shift" }); location.hash = "margin-waterfall"; });
  await tid("drill-table").waitFor(); await tid("whale-chart").waitFor(); await page.waitForTimeout(1500);
  const shift = await page.evaluate(() => window.__shift);
  assert.ok(shift < 0.1, `the margin page moved its cards by ${shift.toFixed(3)} while loading`);
  const whale = await tid("whale-chart").evaluate(svg => { const card = svg.closest("section") ?? svg.parentElement; const cs = getComputedStyle(card); return { svg: svg.getBoundingClientRect().width, inner: card.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight) }; });
  assert.ok(whale.svg >= whale.inner * 0.9, `the whale chart is ${Math.round(whale.svg)} of ${Math.round(whale.inner)}px`);
  results.checks.layout = { labelsInLine: true, negotiationButton: true, marginShift: Number(shift.toFixed(3)), whaleWidth: Math.round(whale.svg / whale.inner * 100) };

  // ---- The worker itself: planted leaks, refused commands. A fresh worker, as the page starts one.
  const worker = await page.evaluate(async ({ blocked }) => {
    const w = new Worker("/spike/vault-worker.js", { type: "module" });
    let n = 0; const call = (action, data = {}) => new Promise(resolve => {
      const id = "gate-" + (++n);
      const on = e => { if (e.data?.id !== id) return; w.removeEventListener("message", on); resolve(e.data); };
      w.addEventListener("message", on); w.postMessage({ id, action, data });
    });
    const started = await call("demoStart");
    const leaks = await call("leaks");
    const refused = {};
    for (const action of blocked) refused[action] = (await call(action, {}))?.error?.code ?? "ALLOWED";
    const again = (await call("demoStart"))?.error?.code ?? "ALLOWED";
    w.terminate();
    return { status: started.result ?? started.error, findings: leaks.result?.result?.findings ?? null, refused, again };
  }, { blocked: ["init", "create", "unlock", "vaultReset", "passphraseChange", "licenceSet", "backupExport", "backupRestore", "folderSet", "priceExport", "shareExport", "sharePublish", "relaySync", "benchShared", "quoteShare", "playgroundRemove"] });
  assert.equal(worker.status?.demo, true, "demoStart did not report demo mode: " + JSON.stringify(worker.status));
  assert.equal(worker.status?.licence?.tier, "scale");
  assert.equal(worker.status?.sample, "only");
  assert.ok(Array.isArray(worker.findings), "the worker returned no leak findings");
  for (const planted of manifest.leaks) assert.equal(worker.findings.filter(f => f.type === planted.type && f.lines === String(planted.lines) && f.cents === planted.cents).length, 1, `planted leak ${planted.id} does not match the manifest`);
  for (const [action, code] of Object.entries(worker.refused)) assert.equal(code, "DEMO", `${action} was not refused in the Playground (${code})`);
  assert.equal(worker.again, "STATE", "a second demoStart was not refused");
  results.checks.worker = { plantedLeaks: manifest.leaks.length, refused: Object.keys(worker.refused).length, secondStartRefused: true };

  // ---- Phase 2: the owner's own invoice file, read in this tab. Ten lines; two are sold below cost ($30.00 and
  // $12.50 under) and one has $40.00 of freight on a $100.00 line, which is not billed back.
  const ownCsv = ["Invoice Date,Invoice Number,Line,Customer Number,Item Number,Quantity,Extended Price,Extended Cost,Freight",
    ...Array.from({ length: 7 }, (_, i) => `2026-10-${String(i + 1).padStart(2, "0")},20${i},1,C10${i % 3},ITEM-${i},2,200.00,150.00,0`),
    "2026-10-20,300,1,C100,ITEM-8,1,100.00,130.00,0", "2026-10-21,301,1,C101,ITEM-9,5,50.00,62.50,0", "2026-11-02,302,1,C102,ITEM-7,1,100.00,60.00,40.00"].join("\n");
  await page.goto(origin + "/#data-hub-import");
  assert.match(await page.getByTestId("own-privacy").innerText(), /Your file is read by this browser tab\. RebateHQ's servers never receive it\./);
  // Optional real boundary run. The small file below also proves recovery without a page reload.
  if (process.argv.includes("--import-boundary")) {
    const header = ownCsv.split("\n")[0];
    const rows = "2026-10-01,200,1,C100,ITEM-1,2,200.00,150.00,0\n".repeat(1_000_001);
    await tid("own-pick").setInputFiles({name:"oversized.csv",mimeType:"text/csv",buffer:Buffer.from(header+"\n"+rows)});
    await mappingBox().check();
    await tid("own-from").fill("2026-10-02");
    await tid("own-to").fill("2026-10-03");
    await tid("own-check-go").click();
    await tid("own-big").waitFor({timeout:180000});
    assert.match(await tid("own-big").innerText(), /1,000,000 invoice lines per import/);
    assert.equal(await tid("own-from").count(),0);
    assert.equal(await tid("own-results").count(),0);
    results.checks.importBoundary = true;
  }
  await page.getByTestId("own-pick").setInputFiles({ name: "invoice-lines.csv", mimeType: "text/csv", buffer: Buffer.from(ownCsv) });
  // S7: the mapping box starts unticked; Check my file without it says so beside the button and loads nothing.
  await mappingBox().waitFor();
  assert.equal(await mappingBox().isChecked(), false, "the mapping box is ticked before the person ticks it");
  await tid("own-check-go").click();
  await tid("own-check-error").getByText(/I checked this mapping/).waitFor();
  assert.equal(await mappingBox().isChecked(), false, "Check my file ticked the mapping box for the person");
  assert.equal(await tid("own-results").count(), 0, "a file was checked before its mapping was ticked");
  results.checks.mappingLeftToYou = { startsUnticked: true, checkRefusedUntilTicked: true };
  await ownGo();
  await page.getByTestId("own-results").waitFor({ timeout: 120_000 });
  assert.match(await page.getByTestId("own-scope").innerText(), /Checked 10 invoice lines dated .*2026 to .*2026\./);
  const definite = await page.getByTestId("own-definite-list").innerText();
  assert.match(definite, /\$42\.50/, "the two below-cost lines ($30.00 + $12.50) are not a definite loss: " + definite);
  assert.match(await page.getByTestId("own-review-list").innerText(), /\$40\.00/);
  assert.equal(await page.getByTestId("own-total").innerText(), "$82.50");
  assert.match(await page.getByTestId("demo-bar").innerText(), /Your own file, checked in this tab/);
  assert.equal(await page.getByTestId("demo-tour").count(), 0, "the sample tour still shows over the owner's own file");
  // Phase 3: the column recipe file holds header names and field choices only, made in this tab.
  const [download] = await Promise.all([page.waitForEvent("download"), page.getByTestId("own-recipe-save").click()]);
  assert.equal(download.suggestedFilename(), "rebatehq-column-recipe.json");
  const recipeText = readFileSync(await download.path(), "utf8"), recipe = JSON.parse(recipeText);
  assert.equal(recipe.format, "rebatehq-column-recipe");
  assert.deepEqual(recipe.headers, ownCsv.split("\n")[0].split(","));
  for (const value of ["ITEM-8", "C100", "130.00", "62.50", "invoice-lines"]) assert.equal(recipeText.includes(value), false, `the recipe file carries ${value}`);
  results.checks.ownFile = { lines: 10, belowCost: "$42.50", freight: "$40.00", privacyNote: true, recipeFile: "headers and field choices only" };

  // Regression cases from the December audit. The same loss must not grow when two rules match.
  const checkFile = async (csv) => {
    await page.getByRole("button", {name: "Check another file", exact: true}).click();
    await page.getByTestId("own-pick").setInputFiles({ name: "invoice-lines.csv", mimeType: "text/csv", buffer: Buffer.from(csv) });
    await ownGo();
    await page.getByTestId("own-results").waitFor({timeout: 60000});
  };
  const rows = (column, extra, values) => ["Invoice Date,Invoice Number,Line,Customer Number,Item Number,Quantity," + column + ",Extended Cost," + extra,
    ...Array.from({length: 10}, (_, i) => "2026-10-11,00" + i + ",1,C" + i + ",IT" + i + ",1," + values(i))].join("\n");
  // Adjacent inclusive periods must partition the source without a missing or repeated day.
  const dated = rows("Extended Price", "Freight", () => "100,110,0").split("\n")
    .map((line,i) => line.replace("2026-10-11", "2026-10-" + (10+i))).join("\n");
  for (const [from,to,expected] of [["11","14","$40.00"],["15","20","$60.00"]]) {
    await page.getByRole("button", {name:"Check another file",exact:true}).click();
    await tid("own-pick").setInputFiles({name:"dated.csv",mimeType:"text/csv",buffer:Buffer.from(dated)});
    await tid("own-from").fill("2026-10-"+from);
    await tid("own-to").fill("2026-10-10");
    assert.ok(await tid("own-check-go").isDisabled());
    await tid("own-to").fill("2026-10-"+to);
    await ownGo();
    await tid("own-results").waitFor({timeout:60000});
    assert.equal(await tid("own-total").innerText(),expected);
  }
  await checkFile(rows("Extended Price", "Freight", i => i === 9 ? "100,110,40" : "200,150,0"));
  assert.equal(await page.getByTestId("own-total").innerText(), "$50.00");
  assert.equal(await page.getByTestId("own-definite").innerText(), "$50.00");
  await checkFile(rows("Net Amount", "Discount Amount", () => "90,85,10"));
  assert.equal(await page.getByTestId("own-total").innerText(), "$0.00");
  await checkFile(rows("Extended Price", "Delivery Charge", () => "100,90,20"));
  assert.equal(await page.getByTestId("own-total").innerText(), "$0.00");
  await page.getByRole("button", { name: "Check another file", exact: true }).click();
  await page.getByTestId("own-pick").setInputFiles({ name: "sales.csv", mimeType: "text/csv", buffer: Buffer.from(rows("Extended Price", "ISO Currency", () => "100,110,EUR")) });
  await page.getByTestId("own-rate").waitFor();
  assert.equal(await page.getByTestId("own-currency").inputValue(), "EUR");
  assert.ok(await page.getByTestId("own-check-go").isDisabled());
  await page.getByTestId("own-rate").fill("1.1");
  await tid("own-provider").fill("Treasury");
  assert.ok(await tid("own-check-go").isDisabled());
  await tid("own-effective").fill("2026-10-01");
  await ownGo();
  await page.getByTestId("own-results").waitFor({timeout: 60000});
  assert.equal(await page.getByTestId("own-total").innerText(), "$110.00");
  assert.match(await tid("own-fx").innerText(), /Treasury.*2026-10-01/);
  assert.match(await page.getByTestId("own-fx").innerText(), /EUR.*1\.1.*USD/);
  await checkFile(rows("Extended Price", "Freight", i => i === 0 ? "100,,0" : "100,90,0"));
  const costs = page.getByTestId("own-uncosted");
  assert.match(await costs.innerText(), /One line has no cost.*blank costs/s);
  await costs.locator("summary").click();
  assert.match(await costs.innerText(), /Row 2 .*IT0/);
  await checkFile(rows("Extended Price", "Freight", () => "100,90,0").replace(",Extended Cost","").replaceAll(",90,0",",0"));
  assert.match(await costs.innerText(), /10 lines have no cost.*Map or add/s);
  for (const header of ["Net Price", "Net Unit Price"]) {
    await checkFile(rows(header, "Discount Amount", () => "90,85,10"));
    assert.equal(await tid("own-total").innerText(), "$0.00");
  }
  await page.getByRole("button", {name:"Check another file", exact:true}).click();
  // Stress test plan F8 and QA retest F8 (16 Dec 2026): a row in another currency is left out with its row, column and
  // reason, and the other rows can still be checked; only a file with no row in its own currency is refused whole.
  for (const [header, valid, last, reason] of [
    ["Document Currency", "EUR", "CAD", /This row is in CAD, and this file is set to EUR/],
    ["Currency Name", "EUR", "CAD", /This row is in CAD, and this file is set to EUR/],
    ["Currency (ISO-3)", "EUR", "CAD", /This row is in CAD, and this file is set to EUR/],
    ["Order Denomination", "EUR", "CAD", /This row is in CAD, and this file is set to EUR/],
    ["ISO Currency", "EUR", "CAD", /This row is in CAD, and this file is set to EUR/],
    ["ISO Currency", "EUR", "", /This row's currency cell is empty, and this file is set to EUR/],
    ["ISO Currency,Currency", "EUR,EUR", "EUR,CAD", /This row is in CAD, and this file is set to EUR/],
  ]) {
    await tid("own-pick").setInputFiles({name:"mixed.csv", mimeType:"text/csv",
      buffer:Buffer.from(rows("Extended Price",header,i=>"100,110,"+(i===9?last:valid)))});
    await tid("own-rate").fill("1.1");
    assert.equal(await tid("own-currency").inputValue(),"EUR");
    await ownGo();
    await page.getByRole("alert").filter({hasText:/9 valid, 1 rejected/}).waitFor();
    const refusal = await tid("own-check-error").innerText();
    assert.match(refusal, /#11 [A-Z]+ · /, "the left-out row is named with its row and column");
    assert.match(refusal, reason);
    assert.equal(await tid("own-load-valid").count(), 1, "the rows in the file's own currency can still be checked");
    assert.equal(await tid("own-results").count(),0);
    await tid("own-check").getByRole("button", {name:"Cancel", exact:true}).click();
  }
  // A currency the cent-based engine cannot convert is named; the 9 rows in EUR are then checked on their own.
  await tid("own-pick").setInputFiles({name:"jpy.csv", mimeType:"text/csv", buffer:Buffer.from(rows("Extended Price","ISO Currency",i=>"100,110,"+(i===9?"JPY":"EUR")))});
  assert.match(await tid("own-currency-column").innerText(), /read from column [A-Z]+ \(ISO Currency\) and must be EUR/);
  await tid("own-rate").fill("1.1");
  await ownGo();
  await page.getByRole("alert").filter({hasText:/9 valid, 1 rejected/}).waitFor();
  assert.match(await tid("own-check-error").innerText(), /This row is in JPY\. RebateHQ converts only ISO currencies with two decimal places/);
  await tid("own-load-valid").click();
  await tid("own-results").waitFor({ timeout: 60000 });
  assert.match(await tid("own-scope").innerText(), /Checked 9 invoice lines/);
  assert.match(await tid("own-left-out").innerText(), /Checked 9 of the 10 rows read\. One row was left out/);
  await page.getByRole("button", {name:"Check another file", exact:true}).click();
  // A file with no row in the chosen currency is still refused whole (its currency setting is likely wrong), naming row 2.
  await tid("own-pick").setInputFiles({name:"all-cad.csv", mimeType:"text/csv", buffer:Buffer.from(rows("Extended Price","ISO Currency",()=>"100,110,CAD"))});
  await tid("own-currency").selectOption("EUR");
  await tid("own-rate").fill("1.1");
  await ownGo();
  await page.getByRole("alert").filter({hasText:/Row 2 needs currency EUR, but column [A-Z]+ \(ISO Currency\) says CAD/}).waitFor();
  assert.equal(await tid("own-load-valid").count(), 0, "a file with no row in its own currency offers no partial check");
  assert.equal(await tid("own-results").count(),0);
  await tid("own-check").getByRole("button", {name:"Cancel", exact:true}).click();
  results.checks.currencyNamed = { rowLeftOut: true, blank: true, unsupported: "JPY", validRowsChecked: 9, wholeFileRefused: true, columnShown: true };
  const many = ["Invoice Date,Invoice Number,Line,Customer Number,Item Number,Quantity,Extended Price,Extended Cost",
    ...Array.from({length:159}, (_,i) => "2026-10-10,INV"+i+",1,C1,P1,1,90,"+(i<9?"85":"INVALID"))].join("\n");
  await tid("own-pick").setInputFiles({name:"many.csv", mimeType:"text/csv", buffer:Buffer.from(many)});
  await ownGo();
  await page.getByRole("alert").filter({hasText:/9 valid, 150 rejected/}).waitFor();
  const [manyCsv] = await Promise.all([page.waitForEvent("download"),tid("own-corrections").click()]);
  const manyIssues = readFileSync(await manyCsv.path(),"utf8").trim().split(/\r?\n/);
  assert.equal(manyIssues.length, 151);
  assert.match(manyIssues[150], /"160","H",.*"150","150"/);
  await tid("own-check").getByRole("button", {name:"Cancel", exact:true}).click();
  const malformed = rows("Extended Price","Discount Amount",i=>i===9?"90,INVALID,10":"90,85,10");
  await tid("own-pick").setInputFiles({name:"bad.csv", mimeType:"text/csv", buffer:Buffer.from(malformed)});
  await ownGo();
  await page.getByRole("alert").filter({hasText:/9 valid, 1 rejected/}).waitFor();
  // Stress test plan F5: the refusal beside the Check button takes focus (checked before the gate clicks anything else).
  // Focus moves in an effect after paint, so wait for it rather than read it once.
  const focused = await page.waitForFunction(() => document.querySelector('[data-testid="own-check-error"]')?.contains(document.activeElement), null, { timeout: 5000 }).then(() => true, () => false);
  assert.ok(focused, "the refusal beside the Check button does not have focus (focus is on " + await page.evaluate(() => document.activeElement?.outerHTML.slice(0, 120)) + ")");
  assert.equal(await tid("own-results").count(),0);
  const [correctionDownload] = await Promise.all([page.waitForEvent("download"),tid("own-corrections").click()]);
  const issueCsv = readFileSync(await correctionDownload.path(),"utf8");
  assert.match(issueCsv,/"11","H",.*"9","1"/);
  assert.ok(!issueCsv.includes("INVALID"));
  // Stress test plan F5 and F7 (15 Dec 2026): the refusal sits under the Check button with focus, not only at the top of
  // the page, and the sample is back in the tab (it used to stay at 0 lines until a reload).
  const nearError = tid("own-check").getByTestId("own-check-error");
  await nearError.waitFor();
  assert.match(await nearError.innerText(), /The sample is back in this tab/);
  assert.ok(Number(await page.getByTestId("line-count").getAttribute("data-value")) > 0, "the sample did not come back after a refused check");
  results.checks.refusalInView = { nearButton: true, focused: true, sampleBack: true };
  // QA retest N7 (16 Dec 2026): the sample came back, but the tour closed when the own file was picked stays closed, and
  // the button counts one left-out row in the singular.
  assert.equal(await page.getByTestId("demo-tour").count(), 0, "the tour reopened over the import page after a refused check");
  assert.match(await tid("own-load-valid").innerText(), /^Check the 9 valid rows and leave out the one row that failed$/);
  results.checks.tourStaysClosed = { afterRefusal: true, singular: true };
  // Stress test plan F4: the 9 valid rows can be checked on their own; the result says what was left out and why it adds up.
  await tid("own-load-valid").click();
  await tid("own-results").waitFor({ timeout: 60000 });
  assert.match(await tid("own-scope").innerText(), /Checked 9 invoice lines/);
  assert.match(await tid("own-left-out").innerText(), /Checked 9 of the 10 rows read\. One row was left out/);
  const [leftOutCsv] = await Promise.all([page.waitForEvent("download"), tid("own-left-out-download").click()]);
  assert.match(readFileSync(await leftOutCsv.path(), "utf8"), /"11","H",.*"9","1"/);
  results.checks.validRowsChecked = { checked: 9, leftOut: 1, read: 10, correctionsInResults: true };
  await page.getByRole("button", {name:"Check another file", exact:true}).click();
  // Stress test plan F6: a header-only export says it has no data rows and cannot be checked.
  await tid("own-pick").setInputFiles({name:"header-only.csv",mimeType:"text/csv",buffer:Buffer.from(rows("Extended Price","Freight",()=>"100,90,0").split("\n")[0])});
  await tid("own-check").getByText(/header-only\.csv has a header row but no data rows/).waitFor();
  assert.ok(await tid("own-check-go").isDisabled(), "a header-only file can still be checked");
  results.checks.headerOnly = { flagged: true, checkDisabled: true };
  await tid("own-check").getByRole("button",{name:"Cancel",exact:true}).click();
  const duplicate = rows("Net Amount","Discount Amount",()=>"90,85,10").replace(",009,1,C9,IT9,",",008,1,C8,IT8,");
  await tid("own-pick").setInputFiles({name:"duplicate.csv",mimeType:"text/csv",buffer:Buffer.from(duplicate)});
  await ownGo();
  await page.getByRole("alert").filter({hasText:/9 valid, 1 rejected/}).waitFor();
  assert.equal(await tid("own-results").count(),0);
  results.checks.invoiceBasis = true;
  // QA retest N8 (16 Dec 2026): a 1900 date, a 2099 date and a line of $1 trillion load, with a warning that counts them.
  const extreme = rows("Extended Price", "Freight", i => i === 2 ? "1000000000000.00,110,0" : "100,110,0").split("\n")
    .map((line, i) => i === 1 ? line.replace("2026-10-11", "1900-01-01") : i === 2 ? line.replace("2026-10-11", "2099-01-01") : line).join("\n");
  await tid("own-check").getByRole("button", {name:"Cancel", exact:true}).click();
  await tid("own-pick").setInputFiles({name:"extreme.csv", mimeType:"text/csv", buffer:Buffer.from(extreme)});
  await ownGo();
  await tid("own-results").waitFor({ timeout: 60000 });
  const warned = await tid("own-warnings").innerText();
  assert.match(warned, /2 rows are dated before \d{4}-01-01 or after \d{4}-\d{2}-\d{2}\. They are not refused/);
  assert.match(warned, /one row has an amount of 100 million or more on a single line/);
  await page.getByRole("button", {name:"Check another file", exact:true}).click();
  results.checks.rangeWarnings = { dates: 2, amounts: 1, loaded: true };
  // Stress test S20 (17 Dec 2026): before the check, the file's notices are shown: a heading used twice and dates that read two ways.
  {
    const twoWay = rows("Extended Price", "Extended Price", () => "100,110,90").split("\n")
      .map((line, i) => i === 0 ? line : line.replace("2026-10-11", "03/04/2026")).join("\n");
    await tid("own-pick").setInputFiles({ name: "two-way.csv", mimeType: "text/csv", buffer: Buffer.from(twoWay) });
    const notes = tid("own-notices");
    await notes.waitFor();
    const text = await notes.innerText();
    assert.match(text, /Dates such as 03\/04\/2025 could be day-first or month-first\. MM\/DD\/YYYY was assumed/);
    assert.match(text, /The heading "Extended Price" is used by columns G, I\. Column G is matched automatically/);
    await tid("own-check").getByRole("button", { name: "Cancel", exact: true }).click();
    results.checks.importNotices = { twoWayDates: true, duplicateHeading: true };
  }
  // Stress test S29 (17 Dec 2026): a sales quantity of 0 is told it must be above zero, "US$" in an amount or a currency
  // cell reads as USD, and a count of a thousand or more has its thousands separator.
  {
    const head = "Invoice Date,Invoice Number,Line,Customer Number,Item Number,Quantity,Extended Price,Extended Cost,Currency";
    const csv = [head, "2026-10-01,9000,1,C100,ITEM-1,0,200.00,150.00,USD", "2026-10-02,9001,1,C100,ITEM-2,2,US$1234.00,1000.00,US$",
      ...Array.from({ length: 1000 }, (_, i) => `2026-10-03,${9100 + i},1,C10${i % 3},ITEM-${i % 50},2,200.00,150.00,USD`)].join("\n");
    await tid("own-pick").setInputFiles({ name: "copy.csv", mimeType: "text/csv", buffer: Buffer.from(csv) });
    await ownGo();
    const refusal = tid("own-check-error");
    await refusal.waitFor({ timeout: 60000 });
    const text = await refusal.innerText();
    assert.match(text, /^1,001 valid, 1 rejected\./, "the counts lack their thousands separator: " + text.slice(0, 80));
    assert.match(text, /#2 F · Use a quantity above zero/, "a sales quantity of 0 was not told it must be above zero");
    assert.doesNotMatch(text, /US\$/, "US$ was refused: " + text.slice(0, 300));
    await tid("own-check").getByRole("button", { name: "Cancel", exact: true }).click();
    results.checks.copyFixes = { quantityZero: "above zero", usDollar: true, thousands: "1,001" };
  }
  // QA retest N3 and N4 (16 Dec 2026): the page points to Back to the sample, not a reload; a PDF renamed .csv is refused
  // by name, starting with a capital, under the drop zone with focus (not at the top of the page).
  const replaces = await tid("own-file").innerText();
  assert.match(replaces, /After the check, Back to the sample puts the sample back\./);
  assert.ok(!/Reload the page/.test(replaces), "the import page still says to reload the page");
  await tid("own-pick").setInputFiles({ name: "report.csv", mimeType: "text/csv", buffer: Buffer.from("%PDF-1.7\n%\xe2\xe3\xcf\xd3\n1 0 obj\n") });
  const pickError = tid("own-file").getByTestId("own-pick-error");
  await pickError.waitFor();
  assert.match(await pickError.innerText(), /^report\.csv is not a CSV or text file: it starts like a PDF file/);
  const pickFocused = await page.waitForFunction(() => document.querySelector('[data-testid="own-pick-error"]')?.contains(document.activeElement), null, { timeout: 5000 }).then(() => true, () => false);
  assert.ok(pickFocused, "the refused file's message beside the drop zone does not have focus");
  assert.equal(await tid("own-check").count(), 0, "a refused file opened the check step");
  results.checks.pdfRefusalInView = { named: true, nearDropZone: true, focused: true, noReloadAdvice: true };

  // ---- Stress test S17 (17 Dec 2026): the Review pack showed "Exception lines 0" beside the leakage. The leakage now has
  // its own line count, and the exception tile says it counts lines below their floor or contract price.
  {
    await page.evaluate(() => { location.hash = "reports-review"; });
    await page.getByTestId("cadence-check").click();
    await page.getByTestId("cadence-prepare").waitFor({ timeout: 120_000 });
    const lines = await page.getByTestId("cadence-leak-lines").innerText(), exceptions = await page.getByTestId("cadence-exception-lines").innerText();
    assert.match(lines, /^[1-9][\d,]*$/, "leakage with no line count beside it");
    assert.match(await page.getByTestId("cadence-pack").innerText(), /Lines below floor or contract price/);
    await page.getByTestId("cadence-leak-note").waitFor();
    results.checks.leakLinesShown = { leakLines: lines, belowFloorOrContract: exceptions };
  }

  // A one-click check downloads the newly computed month and retains its link.
  await tid("cadence-month").fill("2026-11");
  const [review] = await Promise.all([page.waitForEvent("download",{timeout:60000}),tid("cadence-quick").click()]);
  assert.match(review.suggestedFilename(),/monthly-2026-11-01\.pdf$/);
  assert.equal(readFileSync(await review.path()).subarray(0,4).toString(),"%PDF");
  await tid("cadence-download").waitFor();
  results.checks.reviewShortcut = true;

  // ---- Network and cookies: nothing but this origin, no cookie.
  const foreign = requests.filter(u => !own(u));
  assert.deepEqual(foreign, [], "requests left the Playground's origin");
  assert.equal((await context.cookies()).length, 0, "the Playground set a cookie");
  results.measurements.requests = requests.length;
  results.checks.privacy = { ownOriginOnly: true, cookies: 0 };
  results.console = consoleLines;
  assert.equal(consoleLines.filter(x=>/Content-Security-Policy:.*blocked a JavaScript eval/i.test(x)).length,0,
    "A UI dependency tried to compile JavaScript at runtime. Check imports without relaxing CSP.");
  assert.deepEqual(errors, [], "page errors");

  // ---- After the tab closes: nothing left on the origin.
  await page.close();
  const after = await context.newPage();
  await after.goto(origin + "/404-check-" + Date.now());
  const left = await after.evaluate(async () => {
    let opfs = 0; try { const dir = await navigator.storage.getDirectory(); for await (const _ of dir.keys()) opfs++; } catch { opfs = -1; }
    const dbs = indexedDB.databases ? (await indexedDB.databases()).map(d => d.name) : null;
    return { opfs, dbs, localStorage: Object.keys(localStorage), sessionStorage: Object.keys(sessionStorage) };
  });
  assert.ok(left.opfs === 0 || left.opfs === -1, `OPFS holds ${left.opfs} entries after the tab closed`);
  if (left.dbs) assert.deepEqual(left.dbs, [], "an IndexedDB database is left after the tab closed");
  results.checks.nothingLeft = { opfsEntries: left.opfs, indexedDb: left.dbs ?? "not listable in this browser", localStorageKeys: left.localStorage };
  await after.close();

  // ---- Off the allow-list (same files, other origin): demo mode refuses to start.
  const other = await context.newPage();
  await other.goto(offList + "/404-check");
  const code = await other.evaluate(() => new Promise(resolve => {
    const w = new Worker("/spike/vault-worker.js", { type: "module" });
    w.onmessage = e => { if (e.data?.id === "x") { resolve(e.data.error?.code ?? "STARTED"); w.terminate(); } };
    w.postMessage({ id: "x", action: "demoStart", data: {} });
  }));
  assert.equal(code, "DEMO", "demo mode started on an origin off the allow-list");
  results.checks.offListRefused = { origin: offList, code };
  await context.close();
} finally {
  await browser.close();
  server.kill();
}
const count = Object.keys(results.checks).length;
assert.ok(count > 0);
console.log(JSON.stringify(results, null, 2));
console.log(`tryUi: ${count} check groups passed in ${kind}.`);
