# Open Playground, Phase 0 and Phase 1: verification

Blueprint section 22, item 44. Built by Claude Code on 11 December 2026 (Asia/Kolkata). The owner approved the phase-wise plan and the recommended options P1–P9.

A distributor owner opens **https://try.rebatehq.app** and sees RebateHQ working on a fictional valve and pipe distributor. There is no sign-in, licence or passphrase. Nothing is saved or sent, and closing the tab clears everything.

## What was built

| Part | Pull request | CI |
| --- | --- | --- |
| Phase 0: blueprint item 44 (P1–P9) | #98 | [CI #396](https://github.com/Adityapawar5105/rebatehq/actions/runs/48707803725) on `ad0228d` |
| 1a: demo mode in the vault worker | #99 | [CI #397](https://github.com/Adityapawar5105/rebatehq/actions/runs/48709606654) on `7972021` |
| 1b: the page, the static build, the `tryUi` gate | #100 | [CI #399](https://github.com/Adityapawar5105/rebatehq/actions/runs/48712607368) on `43f7f92` |
| 1c: walkthrough link; `Cache-Control: no-transform` | #101 | [CI #403](https://github.com/Adityapawar5105/rebatehq/actions/runs/48715287683) on `af08716` |

**Demo mode (worker: `lib/vault/demo.ts`, `VaultService.demoStart`)**
- **Where it can start.** Demo mode starts only on an origin on a build-time allow-list: `https://try.rebatehq.app`, `https://rebatehq-try.pages.dev`, one-label previews under it, and local addresses from `PLAYGROUND_EXTRA_ORIGINS`. `scripts/build-spike.mjs` refuses to put an app origin on the list.
- **What it holds.** It uses the fixed scope `playground/playground` and storage that keeps nothing. There is no passphrase and no key is derived. Save is a no-op. There is no idle lock, lease, backup, folder pickup or relay polling.
- **The entitlement.** A built-in Scale entitlement (`demoClaims`). It is not a signed licence, and `VaultLicence.set` refuses once it is held.
- **What it refuses.** `DEMO_BLOCKED` covers 40 commands: saved-vault, backup, folder, ERP export, sharing, relay, benchmark and licence commands. The dispatcher refuses them before any role check or query.
- **PDFs.** Every page of every PDF from a demo worker carries "SAMPLE - RebateHQ Playground - fictional data", top and bottom.

**The page (`components/local/Playground.tsx`, demo mode in `VaultApp`)**
- The sample bar names the Scale plan and its item 37 list price, says "list price, pilot terms are separate", says closing the tab clears everything, and has **Request a pilot**, which links to the walkthrough form on app.rebatehq.app.
- A five-step tour on Home. Plan badges are worked out from the sidebar's own rules (`planOfPage`).
- There is no sign-out, lock, licence line, offline copy, device check or palette recent list. The import, inbox, team, sharing, backup, passphrase, storage, offline and benchmark pages are hidden (`DEMO_HIDDEN`).

**The static build (`scripts/build-playground.mjs`)**
- `PLAYGROUND_BUILD=1` makes Next.js build only the `*.try.tsx` route files as a static export, so no app route, API route or proxy goes in.
- The `pageExtensions` list has two entries on purpose: Next 16 passes a one-entry list to its app loader as a plain string.
- The DuckDB engine (about 33 MiB) is over Cloudflare Pages' 25 MiB file limit, so it ships as `duckdb-eh.wasm.gz`. The worker unzips it and checks the unzipped bytes against the same pin. The result is 57 files and 21.2 MiB.
- `_headers` sets:
  - a CSP that allows only this origin: `connect-src 'self' blob:`, `form-action 'none'`, inline scripts by SHA-256 hash, `'wasm-unsafe-eval'` only;
  - COOP, COEP, CORP on `/spike/*`, and HSTS;
  - `Cache-Control: no-transform`.
- Missing files get `404.html`. `sw.js` and `security.txt` are left out.

## Gate `tryUi` (`scripts/test-playground-browser.mjs`; CI job "Playground static build and tryUi gate", which `verify` needs)

Each run in Chromium and Firefox checks the following.
- **Opens with no sign-in.** It opens with no sign-in or passphrase, and the response has the security headers.
- **Screen.** The sample bar with "$1,999 a month, billed annually; list price, pilot terms are separate", the pilot link, the five tour steps, no lock or sign-out, and the hidden pages.
- **Supplier case.** HAR-2026-Q3 shows $350.00 still owed, with the "Professional and Scale (from $999 a month)" badge.
- **Worker.** In a fresh demo worker, the five planted leaks match `tests/fixtures/playground-manifest.json` exactly (type, lines and cents). 16 blocked commands are refused with `DEMO`, and a second start is refused with `STATE`.
- **Privacy.** Every request goes to the Playground's own origin, and no cookie is set.
- **Nothing left.** After the tab closes, the origin has no OPFS entries, no IndexedDB database and no localStorage key.
- **Off the allow-list.** The same files served on `http://localhost:3200` refuse demo mode with `DEMO`.

| Measurement (local, 8 GB laptop) | Chromium | Firefox |
| --- | --- | --- |
| Page open to the first non-zero cash-leak number | 8.3 s | 16.0 s |
| Requests made, all to the Playground's own origin | 24 | 20 |

## Unit tests

- `tests/demo-mode.test.ts`: the allow-list (including look-alike, wrong-scheme and wrong-port origins), the blocked set, refusal in the dispatcher, `demoStart` refused off the list, the entitlement, saving and background jobs as no-ops, and the watermark.
- `tests/subtabs.test.ts`: the hidden pages and plan badges.
- `tests/plans.test.ts`: list prices against blueprint item 37.
- Local full suite: 519 TS and 83 JS tests passed.

## Hosting (Cloudflare dashboard; not in the repository)

- **Pages project `rebatehq-try`.** Built from this repository with `node scripts/build-playground.mjs` into `out-playground`, `NODE_VERSION=24.22.1`. Production builds from `main`, and every branch gets a preview.
- **Custom domain `try.rebatehq.app`.** CNAME `try` to `rebatehq-try.pages.dev`, added by Cloudflare.
- **Checked on the preview of `99f52f7` and on `try.rebatehq.app`.**
  - The CSP, COOP, COEP, CORP and HSTS headers are served.
  - 404 for a missing file and for `sw.js`; the gzipped engine is served.
  - The cash leak was $246,627.75. The first number took 11.2 s on the preview and 8.8 s on `try.rebatehq.app`, including the download.
  - No cookies.
- **Found on the live domain and fixed in #101.** The `rebatehq.app` zone has Cloudflare Web Analytics on for the website, and Cloudflare injected its beacon into the Playground's HTML. The CSP blocked it, so nothing was sent. `Cache-Control: no-transform` now stops Cloudflare changing the Playground's pages, and the gate checks the header. **Checked after #101 deployed:** `try.rebatehq.app` serves `Cache-Control: no-transform` and its HTML has no beacon. In the browser, every request stayed on `try.rebatehq.app`, no cookie was set, and the first number took 6.7 s.

## Changed from the plan

- **The ERP export** is refused with an explanation. The 20-row watermarked preview is left for later.
- **Tour step 5 is the simulator** rather than a quote held by its guardrail, because the sample has no guardrails set.
- **Generate-and-import was measured first, as the plan asked.** It met the target, so prebuilt Parquet was not built.

## Not verified, or left for later

- **The website button** (next to Request a pilot on rebatehq.app) is in the separate, private `rebatehq-site` repository and is not done here.
- **Phase 2** (the owner's own export, leak audit) is done on `claude/rebatehq-launch-ready-wqkljm`: a file is checked in the tab after the sample is taken out, definite losses are kept apart from findings worth reviewing, and every amount opens its invoice lines. Checked on a preview with a 1,143-line export: the freight leak's evidence rows summed exactly to its total.
- **Phase 3** (recipe file) is done on the same branch: after a check the owner can save a column recipe file (header names and column choices only, no row values or file name) and load it in the signed-in app's Import Studio. The Playground never loads one. The pilot hand-off is the existing Request a pilot link.
- **Phase 4** (hardening), first pass on the same branch: a load that fails after the sample was taken out now says that the file was not loaded and that a reload brings the sample back; the tour can shrink to one line so it stops covering wide tables; the tryUi gate records console errors. Firefox reports a CSP-blocked `eval` from the DuckDB-Wasm worker (blocked, harmless, not ours to change) and a WebAssembly `try` deprecation warning. Chromium reports none.
- **Not tested here:**
  - Safari, phones and low-memory devices.
  - Timings on other hardware.
  - Native-speaker review of the new Spanish and French strings.
- **The local Next.js copy** (16.4.3) stops some builds with a security notice. The repository pins 16.4.6 and CI builds it. The owner was asked about the upgrade.
