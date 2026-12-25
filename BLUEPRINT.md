# RebateHQ Blueprint v2.6

*Local-first pricing and margin software for wholesale distributors.*
*Last updated: 14 Nov 2026 (v2.1 adopted 2 Nov 2026; v2.2–v2.6 changes and later approved edits listed in section 22)*

---

## 1. Snapshot

- **What:** Browser-based pricing, margin-leakage, quoting and rebate tool. Customer pricing data is processed on the user's own machine; we never store it.
- **Beachhead:** Wholesale distributors with **50-300 employees** (electrical, plumbing, HVAC, auto parts, building materials). The Starter tier also suits firms at the 30-50 end.
- **Why they buy:** Net margins of 2-7%, tens of thousands of SKUs, matrix pricing, volatile supplier costs, Excel chaos.
- **Market gap:** One distribution analyst cites research that roughly 1 in 10 mid-market companies consistently use analytics for pricing, with 100-300 basis points of margin leaking each year. Treat as indicative (single secondary source).
- **Positioning:** Vendavo-grade essentials at a fraction of the cost, live in 60 seconds, with none of the usual rollout pain.
- **Three promises:** Zero data liability, zero integration delay, immediate margin recovery.

---

## 2. Status and locked decisions

### Where we are
- **Done:** strategy, vertical, tiers, architecture, feature map, data model, capacity targets, competitive gap analysis.
- **Built (repo phases 0-3, verified in CI #39 and Restore Drill #13, commit `2f8b06d`):** a server-side Next.js + Supabase app with sign-in, workspaces, roles, row-level security, audit log and restore drills, plus server-side cost/UoM/FX history, pricing precedence, rebate tiers, quoting, and a 10,000-row supplier-file import with undo.
- **Important:** those phases were built before this blueprint. They store customer pricing data **in Supabase**, which section 4 does not allow. Auth, workspaces and roles carry forward as the control plane; the business-data paths must be ported to the browser and then retired (see `ARCHITECTURE_TRANSITION.md`).
- **Not built yet:** every Phase 1 core deliverable in its local-first form (DuckDB-Wasm vault, Import Studio, waterfall on invoice lines, leaks, guardrails, rules, export, backup). COEP header not yet set.
- **Next:** repo Phase 4 = Blueprint Phase 1 core, starting with the section 19 prototype spike. The "pocket-margin engine with reconciliation and show-me-the-math" is built **in the browser** as part of it (chunk 4D).
- **Gap:** no prospect's ERP export tested yet, and no customer conversations. Real public exports tested so far: UCI "Online Retail" and "Online Retail II" (a UK wholesaler), Microsoft AdventureWorks reseller sales and Northwind (see `REAL_FILE_RESULTS.md` and `PILOT_FILES.md`). Synthetic files in the published export layouts of Business Central, NetSuite, QuickBooks and SAP Business One were also tested against planted leaks. The five ERP profiles remain unverified until a real export from each ERP is tested.

### Locked decisions

| # | Decision | Choice |
|---|---|---|
| 1 | Target size | 50-300 employees |
| 2 | Architecture | Hybrid local-first (data plane in browser, thin cloud control plane) |
| 3 | Engine | DuckDB-Wasm in a Web Worker, persisted in OPFS |
| 4 | Persistence | Persistent storage request + folder auto-backup (Chrome/Edge) + encrypted export fallback |
| 5 | Browsers | Chrome and Edge officially supported; Firefox supported from Phase 2; Safari desktop via a Phase 3 verification spike; iOS Safari for the mobile thin client only (chunk 9A) |
| 6 | CRM connectors | Salesforce/HubSpot deferred to Phase 2, only if pilots ask |
| 7 | Launch integration | CSV/XLSX in (multi-file, with built-in converter), ERP-ready file out |
| 8 | Approvals | Maximum two approval levels, preset thresholds |
| 9 | Name | RebateHQ |
| 10 | Existing server business-data code | Port reusable logic to the browser, then retire the server paths; existing tables and locked migrations stay untouched until a reviewed retirement migration |
| 11 | Privacy proof | A CI "privacy gate" browser test must pass before any "data never leaves your device" claim |
| 12 | Licences in v1 | Issued manually by an admin for pilots; payment integration after the first paid pilots |
| 13 | Phase 1 approval | Single level: the named Pricing Owner approves rule changes before export (two-level approvals arrive with Quote Desk in Phase 2) |
| 14 | Languages and themes | All user-facing text goes through message keys from chunk 7U on. Shipped first: English, Spanish, French (including Canadian). Further languages (candidates: German, Dutch, Portuguese-BR, Italian, Polish, Japanese, Chinese-Simplified, up to ten in total) are added when a pilot asks. No right-to-left languages in v1. Light, dark and high-contrast themes |
| 15 | Mobile | The field-rep PWA moves from Scale to **Professional** as an online-first thin client (floor-price snapshot, Price Check, quote capture). The offline cache stays in Scale. **Built last, as chunk 9A after Phase 3** (item 20 of section 22). Desktop stays Chrome/Edge only; iOS Safari and Android Chrome are supported for the thin client only after a verification spike at the start of 9A |
| 16 | Rep-facing numbers | Nothing shown to reps (Price Check, scorecards, mobile snapshots) may let cost be derived: show floor/target status and compliance, never margin % or cost. Snapshots exclude cost and expire |

---

## 3. Users and roles

| Role | What they do | Key screens |
|---|---|---|
| **Owner / CFO** | Watches margin health, approves big price moves | Executive dashboard, weekly digest, ROI tracker |
| **Pricing Owner** (named person, required) | Accountable for pricing; runs the monthly review | Everything, Monthly Review Pack |
| **Pricing Manager** (power user) | Imports data, builds rules, simulates, exports | Everything |
| **Sales Manager** | Approves discounted quotes, reviews rep behaviour | Approval inbox, discount report |
| **Sales Rep** | Builds quotes, checks floor prices | Quote Desk (mobile friendly) |
| **Accountant** | Rebate accruals, supplier claims, cost updates | Rebates, vendor costs |
| **Admin / IT** | Seats, backup, security | Settings, audit log |

Role-based views: reps never see cost or margin (decision 16); a person who needs margins gets the Sales Manager role. In small firms one person may hold several roles.

---

## 4. Architecture: data plane vs control plane

**Data plane (user's browser, never leaves the device)**
- Price lists, costs, invoice history, margins, rules, simulations
- DuckDB-Wasm for SQL, PapaParse streaming in Web Workers, SheetJS/ExcelJS for conversion and exports
- WebCrypto AES-GCM encryption at rest, key derived from a user passphrase
- Hash-chained local audit log of every import, change and export

**Control plane (thin cloud, metadata only)**
- Auth (magic link, Google/Microsoft SSO), licences, seat limits
- Encrypted relay for sharing, approvals and comments (server sees ciphertext only)
- Public commodity index feed and app updates
- Your existing Supabase work lives here: identity and licences, **not pricing data**

```
[Browser: DuckDB + Workers + Encrypted OPFS]  <-- ciphertext only -->  [Relay + Auth + Licences + Index feed]
```

**Why hybrid:** pure zero-backend cannot do client-side auth, email approvals, licensing or mobile sync.

---

## 5. Data engine: capacity, speed, design rules

### Capacity per tier

| Tier | SKUs | Invoice lines (12-24 months) |
|---|---|---|
| Starter | 20,000 | 200,000 |
| Professional | 100,000 | 1,000,000 |
| Scale | 200,000 | 2,000,000 |

Hard cap of 2M lines in v1; beyond that, prompt the user to filter or archive older data. Most 50-300 employee distributors will sit well below these limits.

### Performance targets (to be proven in the prototype)

| Action | Data size | Goal |
|---|---|---|
| Parse and load CSV | 1M rows | Under 10s on a mid-range laptop (stretch 5s) |
| Waterfall / drill-down | 2M lines | Under 300 ms (stretch 150 ms) |
| Price rule simulation | 100k SKUs x 12 months | Under 2s (stretch 1s) |
| App start with existing vault | Any tier | Under 3s |

Goals, not promises. Benchmark on an 8 GB office laptop. "100M rows in a tab" claims are unrealistic; browser memory caps at a few GB.

### Engine design rules
1. Everything heavy runs in a **Web Worker**; the UI thread only draws.
2. **Stream imports in chunks**; never load a whole file into JS arrays.
3. **Pre-aggregate on import** (customer x product x month margin, discounts, rebate accruals) so dashboards read small tables.
4. **Sort on load** by customer and date (columnar engine, not classic indexes).
5. Store money as **integers or decimals**, never floats, so margins reconcile with the ERP.
6. Simulations run as SQL on a **temporary copy**; nothing changes until approval.
7. **Versioned schema migrations** so old vaults always open.
8. Backups as **Parquet or encrypted file snapshots**.
9. **Memory guardrails:** estimate size before import, warn on huge files, offer import by date range.
10. **Privacy gate:** an automated browser test imports fixture data with unique marker values and fails if any marker appears in a network request, header, body or console log. It runs in CI on every change.
11. **Encryption at rest is decided by the spike:** use DuckDB's own database encryption only if encrypted OPFS read/write is proved in the chosen browser build. Otherwise keep the unlocked working database and staging **in memory**, and persist **only encrypted snapshots** in OPFS (AES-GCM, key derived from the passphrase). Encrypting backups does not encrypt a plaintext OPFS working database; deleting it at lock/tab-close is not a crash-safe security boundary.

### Hosting and headers
- DuckDB multi-threading needs **COOP/COEP headers**. Set them from day one.
- Use Cloudflare Pages, Netlify or Vercel. **Avoid GitHub Pages** (cannot set these headers).
- Self-host DuckDB WASM files with the app; provide a single-thread fallback.

---

## 6. Module and feature map

| # | Module | Purpose | Phase |
|---|---|---|---|
| M1 | Workspace & Security | Sign-in, licences, encrypted vault, backup, roles, setup checklist | 1 |
| M2 | Data Hub | Import Studio (multi-file + converter), ERP mapper, resilient parser, Fix Later, health score, item master cleanup, cost basis selector | 1 |
| M3 | Margin Intelligence | Waterfall, customer/product profitability, leak finder, Leak Report, ROI tracker, margin bridge | 1-2 |
| M4 | Price Engine | Matrix pricing, rule builder, price guardrails, change preview, versioning | 1 |
| M5 | Export Studio | ERP-specific import files, PDF reports, change logs | 1 |
| M6 | Quote Desk | Quotes with margin thermometer, start/target/floor guidance, approvals | 2 |
| M7 | Rebates & Contracts | Customer rebates, supplier rebate and ship-and-debit claims, contract expiry | 2 |
| M8 | Vendor Cost Center | Supplier sheet review, cost impact, stale-quote alerts | 2 |
| M9 | Simulator | Backtest price changes on historical orders (Scale tier) | 2 |
| M10 | Alerts & Agents | Margin Drain checks, cost index triggers, dead-stock flags | 3 |
| M11 | Deal Guidance | Explainable win-price ranges, cross-sell suggestions | 3 |
| M12 | Collaboration Relay | Encrypted sharing, approvals, comments and @mentions, mobile sync | 2 |
| M13 | Experience layer | Themes, languages, command palette, plain-language glossary popovers, inline-edit price grid, what-if sliders | 2 (foundations in 7U) |

### Phase 1 (MVP)
**Data and onboarding**
- **Playground mode:** pre-loaded fictional "Industrial Valve & Pipe Distributor" (5,000 SKUs, 50 customer tiers, planted leaks)
- **Import Studio:** multi-file import and in-browser converter (see 6A)
- **Smart ERP mapper:** dropdown profiles (NetSuite, Epicor P21, Infor, Dynamics BC, QuickBooks Enterprise) plus fuzzy header matching
- **Resilient parser:** strips symbols, handles "TBD"/"CALL", dedupes SKUs, sends bad rows to "Fix Later"
- **Item master cleanup assistant:** duplicate SKUs, unit-of-measure normalising, missing categories, one-click fixes
- **Data health score:** % of SKUs with valid cost, duplicates, outliers
- **Cost basis selector:** choose last, average or replacement cost; margins shown under each so users see the impact
- **Guided 7-day setup checklist:** import, map, fix, first report, first rule, first export, invite the team

**Analysis and pricing**
- **Margin waterfall:** list price to pocket margin (discounts, freight, off-invoice rebates), drill by product, customer, branch
- **Customer profitability (whale curve):** who makes or loses money after discounts and freight
- **Price guardrails:** start / target / floor prices per customer tier and category, with green / yellow / red status
- **Rule engine:** e.g. "if steel cost rises over 5%, raise Category X by 4.5%", with plain-language templates
- **Change preview + export:** before/after diff, approval by the Pricing Owner, then ERP-ready import file
- **Margin Leak Report:** one-click shareable PDF of top leaks (sales hook and trial converter)
- **ROI tracker (v1):** running total of leak dollars found; "recovered" is added in Phase 2 once rule runs are tracked

### Phase 2
- **"Why did margin change?" bridge:** month-over-month price / volume / mix / cost breakdown
- **Quote Desk** with margin thermometer, start/target/floor guidance and approvals (max two levels)
- **Customer rebate engine:** accruals, tier progress, reminders
- **Supplier rebate and ship-and-debit claim tracker:** money suppliers owe you
- **Vendor price review:** new supplier sheet vs current costs, flags affected quotes
- **Historical scenario simulator** (Scale tier)
- **Comments and @mentions** on price changes and quotes via the encrypted relay
- **Price list versioning with rollback**
- **Price exceptions report** (below floor or below contract price)
- **Price increase planner** (by segment, with revenue impact preview) and an increase-letter template (moved up from Phase 3)
- **Contract price expiry tracker**
- **Competitor price log** (manual entries compared with your price in the margin view)
- **ROI tracker (v2):** leaks found vs dollars recovered
- **Monthly Pricing Review Pack:** auto-generated agenda and report for the pricing owner
- **Weekly digest PDF**

**Phase 2 additions (v2.3)**
- **Experience layer (chunk 7U, before Quote Desk):** theme tokens with light, dark and high-contrast themes; message-key i18n (English, Spanish, French) with `Intl` number, date and currency formatting, pseudo-locale CI test and a translated finance glossary; command palette (`Ctrl/Cmd+K`) for navigation, SKU and customer search and commands (no free-text language parsing); plain-language glossary popovers beside "show the math"; accessibility pass
- **Price Check:** a fast SKU-plus-customer lookup showing price, start/target/floor status and a green/amber/red signal. It reads guardrails and the price book; the quote itself is still entered in the ERP. Works with a USB barcode scanner (keyboard input)
- **Customer credit signal:** green/amber/red from imported AR aging, DSO or credit utilisation, next to the customer in Quote Desk, with a soft warning on deep discounts to slow payers
- **Rebate progress:** customer and supplier attainment ("$12,400 to the next tier"), using sales history and the new Purchases role; part of the rebate engine (7D)
- **Cost-to-serve leaks:** small orders and free-delivery orders that lose money after freight, added to the leak finder using the freight already in the waterfall. No zone, weight-break or fuel-surcharge rating engine
- **Inline-edit price grid:** spreadsheet-style editing with Excel paste. Every edit writes to a draft changeset that passes guardrails, preview, approval and audit; it never edits live prices
- **What-if sliders** in the rule builder: approximate live impact while dragging, exact result on release
- **Price-change landed check:** re-import the next ERP export and diff it against the last exported price file to show which changes did not take effect
- **Purchase price variance:** the same SKU bought at different prices or from different vendors
- **Rep compliance scorecard:** floor/target compliance and "margin protected" points, never margin % or cost; team view by default, individual view opt-in, no leaderboard by default
- **Folder re-import:** re-run saved converter recipes against a remembered folder (Chrome/Edge File System Access, permission re-prompted each session)

**Phase 2 additions (v2.4)**
- **Multi-currency:** a workspace display currency (e.g. CAD, AUD, GBP) set in Settings, with a user-entered FX rate per import batch; all amounts in the app (margins, waterfall, quotes, leak totals) display in the workspace currency. No live exchange-rate fetch from the browser
- **Customer health alerts:** margin-drop cards on Home when a customer's pocket margin falls more than a configurable threshold (default 5 pp) over a rolling 90-day window, or when order frequency drops while discounting deepens; runs when the app is open and feeds the weekly digest; SQL threshold rules on `agg_cm`, not AI — called "Customer health alerts" not "AI monitoring"
- **Competitor log — suggest alternatives:** when a competitor price is logged on a SKU, the top 3 highest-margin alternatives in the same product category for that customer are shown, ranked by pocket margin; SQL query on price matrix and margin aggregates, no ML
- **Supplier claim generator:** generate a claim-ready CSV/XLSX export from the supplier rebate tracker for direct submission to the supplier (part of chunk 7D)
- **Sync status indicator:** last-synced timestamp and synced / pending / conflict status in the relay UI, so users understand that each device holds its own local copy and sync happens via approved relay events
- **"90-day cash leak" hero number on Home:** the Home dashboard prominently shows the exact cash left on the table over the last 90 days from the existing leak finder data, not just a margin percentage; no schema or calculation change, a UX framing requirement on the Home spec

**Phase 2 additions (v2.5)**
- **Selection aggregate status bar:** when one or more rows are selected in any data grid (price grid, customer list, product list, waterfall detail), a status bar shows SUM, AVG, COUNT, MIN and MAX for every numeric column in the selection; computed by DuckDB over the visible filtered set, never formula evaluation, never macros
- **Freeform row notes:** a plain-text notes field (max 1,000 characters) on every customer and product row, editable inline in the customer list and item master grids; local vault only, never relayed, never visible to Sales Reps; searchable via the command palette; `notes VARCHAR(1000)` added to `customers` and `products` vault tables in the next vault schema version
- **Column header filter and sort (table component standard):** every data grid in the app exposes sort (A-Z / Z-A, click the column header) and a multi-value filter dropdown (Excel-style checkbox list of distinct values) on every column; built once into the shared `components/ui` table component established in 7V and applied to all existing and future grids; this is a done-when criterion for every grid, not a separate shipped feature

### Phase 3
- Explainable deal guidance (shows the why) and cross-sell suggestions ("customers like X also buy Y")
- Margin Drain agents (local background checks)
- Cost index triggers (user-uploaded or public data first), including an import-cost currency buffer rule (rates entered by the user or taken from the control plane's public index feed, never fetched from the browser directly)
- Dead-stock clearance optimiser (idle 90+ days, floored at replacement cost) with user-entered carrying-cost parameters (cost of capital % and storage cost per unit per month), showing total capital tied up per SKU in cash terms and suggesting substitute SKUs
- Safari desktop verification spike: confirm OPFS persistence and DuckDB-Wasm multi-threaded mode in Chrome/Edge behaviour parity before claiming Safari desktop as a supported browser
- Win/loss log
- Opt-in anonymous benchmarks (aggregates only, explicit consent)
- Offline PWA mode, audit and compliance pack
- Templates: vendor negotiation sheets, rebate agreements (increase letters moved to Phase 2)

### Final phase (after Phase 3; chunk 9A)
- **Mobile field-rep PWA** (Professional tier; offline cache in Scale): online-first thin client with an encrypted, cost-free, expiring floor-price snapshot, Price Check and quote capture (decision 15). Built last, once every desktop feature is done. It starts with an iOS Safari / Android Chrome verification spike (storage eviction, memory, install behaviour) whose results decide the scope, and it reuses the relay (7A), Price Check (7B), device revocation (5B) and Phase 3 offline PWA mode (8C). Until then Quote Desk is responsive in a desktop browser but is not a supported phone product

### Deferred or dropped
- Customer self-serve portal (conflicts with zero-storage)
- Licensed live commodity feeds (cost; start with uploads)
- Salesforce/HubSpot connectors (after pilots ask)
- Freight rating engine (zones, weight breaks, fuel surcharges): actual freight per order is used instead; revisit only if pilots lack freight data
- Rep leaderboards and points that rank individuals by default (scorecards are team-level first)
- Free-text natural-language commands in the command palette
- Right-to-left languages in v1
- Live exchange-rate fetching from the browser
- Server-side ingestion (scheduled Google Sheets fetch, email-in, SFTP, stored connector credentials) built in repo chunk 3C: dropped, because the server would handle business data. Could return later only as browser-side or local-folder ingestion

### 6A. Import Studio: multiple files and in-browser converter

**Goal:** a user drops whatever files they have, from any ERP or supplier, and RebateHQ turns them into clean CSV and loads them. No hunting for 10 converter sites, and nothing is uploaded anywhere.

**Multi-file support**
- Drag and drop many files or a whole folder (Chrome/Edge)
- **Role tagging:** auto-detect or tag each file as Sales history, Item master, Customer list, Vendor cost sheet, Rebate agreement or Price list. Phase 2 adds **Purchases (PO receipts)** for supplier rebate progress and **AR aging / credit limits** for the credit signal; like rebate agreements, they load with the module that uses them
- **Combine:** merge files of the same role (e.g. 24 monthly invoice exports) with column alignment, duplicate-row detection and overlap-date warnings
- **Source tracking:** every row remembers its source file, so a bad file can be removed or re-imported
- **Batch report:** per-file rows loaded, rows rejected, issues found

**Converter: formats handled fully in the browser**

| Input | How | Phase |
|---|---|---|
| CSV, TSV, TXT (any delimiter, encoding, decimal style) | Auto-detect delimiter and encoding | 1 |
| XLSX, XLS, XLSM, XLSB, ODS | SheetJS, with sheet picker and header-row detection | 1 |
| JSON, XML | Flatten to rows | 1 |
| Fixed-width reports (.prn, .txt, ERP print-to-file) | Column-boundary detector with manual adjust | 2 |
| Parquet | DuckDB native | 2 |
| Text-based PDF tables | Table extraction (pdf.js), with preview and manual correction | 2 |
| Scanned PDFs and images | OCR (heavy, less reliable) | 3 or later |

**Conversion rules**
- Output is always **clean UTF-8 CSV**, loaded straight into the vault
- Always show a **preview with fixes**: pick sheet, header row, delimiter, date format, decimal symbol
- Handle merged cells, multi-row headers, subtotal and "Total" rows, blank rows and footers automatically
- Save **converter recipes** per ERP or supplier for one-click repeat imports
- Download converted CSVs individually or as one zip
- Everything runs locally in a Web Worker
- XLS, XLSB, ODS, JSON and XML are read whole in the browser, so they are capped at 300,000 rows (64 MiB). XLSX and XLSM sheets over 300,000 rows are read in a stream (still 64 MiB per workbook; merged cells are not filled in on those sheets). CSV/TSV/TXT stream up to 256 MiB per file
- Rebate agreement files are tagged, previewed and converted in Phase 1; loading them into the vault arrives with the customer rebate engine in Phase 2
- Columns are mapped by canonical name, common synonyms (English, German, French, Spanish and Dutch) and ERP profiles, each with a confidence score; anything inferred (synonyms, unit price × quantity, "not in file", generated line IDs, values from a header file or the item list) must be confirmed by the user before import (4C-2, 6A)
- Order-header exports (customer, date and freight per order in a separate file) are joined to their lines file by invoice number during review. Freight is spread over each order's loaded lines in proportion to list amount, exact to the cent. Header rows are not stored on their own; lines with no matching header wait in Fix Later (6A)
- When a sales file has no cost, the user may choose quantity × the item list's current cost as its cost source. The batch report counts those lines, and the leak finder then treats that cost like any invoice cost. Lines whose item has no cost stay unknown (6A)
- Pilot hardening (6A) added the export shapes found in real files: files with no header row; report section headings (such as a QuickBooks item) copied into the rows below; a line-type column that skips G/L-account, charge and comment lines; discounts given as a percent or a 0–1 share of list; and a per-file date range for sales files (engine rule 9). Amount columns with more than two decimals (for example SQL Server money) are rounded to the cent, half away from zero, with a note; unit prices keep full precision for unit × quantity
- A sales line's cost may be unknown; it is never assumed to be zero, and its pocket is left out of margin. Returns and credits (negative quantities) wait in Fix Later at import; the user loads them as signed credit lines, which net against sales in a separate "Returns and credits" waterfall step and are never leaks (4D). Credit memos with a positive quantity and a negative amount are not loaded

**Scope guardrail:** business data files only (spreadsheets, text exports, tables). Not a general image, video or document converter.

**Growth angle:** release the converter as a **free standalone page** ("Drop any ERP or Excel export, get clean CSV, 100% private") for SEO and lead generation.

---

## 7. Benchmark: Vendavo features we borrow, at low cost

Vendavo's suite covers pricing (price waterfall, margin bridge analytics), quoting and agreements with approvals, rebate management, and deal guidance with stretch, target and floor prices for reps.

| Vendavo capability | RebateHQ low-cost version | Phase |
|---|---|---|
| Price waterfall | Margin waterfall | 1 |
| Start / target / floor guidance | Price guardrails per tier and category | 1 (config), 2 (in Quote Desk) |
| Margin bridge (price-volume-mix) | "Why did margin change?" bridge | 2 |
| Rebate management | Customer rebate engine | 2 |
| Ship and debit / channel rebates | Supplier rebate and ship-and-debit claim tracker | 2 |
| Quoting and approvals | Quote Desk with max two approval levels | 2 |
| Dynamic repricing on cost change | Rule engine plus cost alerts | 1-3 |
| Cross-sell recommendations | Simple basket analysis | 3 |

---

## 8. Common problems in similar software, and how RebateHQ solves them

| Problem users hit | Why it hurts | RebateHQ answer | Phase |
|---|---|---|---|
| **Bad data stalls everything** | Data quality issues can halt implementations and delay them for months | Resilient parser, Fix Later queue, health score, converter | 1 |
| **Item master can't feed the engine** | Mid-cap distributors often buy a second tool after the first flops | Item master cleanup assistant | 1 |
| **Unclear which cost to use** | Many cost bases; need rules for which applies when | Cost basis selector with margins shown under each | 1 |
| **Reps abandon the tool** | Hard-to-use systems make teams revert to manual methods | Simple mobile Quote Desk; guardrails that explain why | 2 |
| **Rep resistance to change** | Adoption improves when reps keep autonomy | Soft warnings and "request exception", no punishing UX | 1-2 |
| **Too complex, overwhelming** | Reviewers cite complexity, difficult customization and an overwhelming start | Opinionated defaults, templates, 7-day setup checklist | 1 |
| **Heavy admin, needs specialists** | Advanced pricing design takes specialist effort | Plain-language rule builder with templates | 1 |
| **Over-engineered approvals** | A recurring pitfall in pricing projects | Max two levels, preset thresholds | 2 |
| **No owner, no cadence** | Executive sponsor and dedicated internal owner predict success | Named Pricing Owner role, Monthly Review Pack | 1-2 |
| **Set and forget** | Software needs ongoing monitoring | Alerts, agents, weekly digest | 2-3 |
| **Competitors ignored** | Competitive intelligence is a missed opportunity | Competitor price log | 2 |
| **Weak collaboration** | Some reviewers note limited team collaboration | Comments and @mentions on changes and quotes | 2 |
| **Opaque pricing and rollout cost** | Public pricing and implementation economics often not transparent | Public flat pricing, no implementation fee | 1 |
| **Slow to see value** | Customers still building adoption long after purchase | ROI tracker, time to first leak under 2 minutes | 1-2 |

---

## 9. Screen map

```
Home (Executive Dashboard + ROI tracker)
├── Data Hub: Import Studio → Map columns → Fix Later → Item cleanup → Cost basis → Health score
├── Margin: Waterfall • Customers (whale curve) • Products • Leaks • Margin bridge
├── Pricing: Matrices • Guardrails • Rules • Preview diff • Versions
├── Quotes: New quote • Price Check • Approval inbox • History
├── Rebates & Contracts: Customer rebates • Supplier claims • Accruals • Rebate progress • Expiring prices
├── Vendors: Cost sheets • Impact review
├── Simulator
├── Reports: Leak Report • Weekly digest • Monthly Review Pack • Audit pack
└── Settings: Team • Pricing owner • Backup • Security • ERP profile • Converter recipes • Theme • Language

Global: command palette (Ctrl/Cmd+K) reaches every screen, SKU and customer
```

---

## 10. Core data model (local tables)

- **products:** product_id, description, category, uom, current_cost, list_price
- **customers:** customer_id, name, tier, branch, region, payment_terms
- **price_matrix:** product/category, customer/tier, qty_break, price, valid_from, valid_to
- **price_guardrails:** scope (tier/category), start, target, floor
- **sales_lines:** invoice_id, date, customer_id, product_id, qty, unit_price, discounts, freight, rebate_flag
- **vendor_costs:** vendor, product_id, cost, effective_date, source_file
- **cost_basis_settings:** chosen basis per product group (last, average, replacement)
- **rebate_programs / rebate_accruals:** thresholds, rates, period, accrued_amount
- **supplier_claims:** supplier, program, ship-and-debit or rebate, amount claimed, status, due date
- **quotes / quote_lines:** status, margin, approver, decision_time
- **rules / rule_runs:** definition, scope, run_date, affected_rows
- **price_versions:** snapshot_id, created_by, diff summary
- **comments:** target (quote/change), author, text, mentions
- **competitor_prices:** product_id, competitor, price, date, source
- **roi_ledger:** leak identified, action taken, dollars recovered, date
- **audit_log:** hash-chained entries
- **import_issues:** the Fix Later queue
- **source_files / import_batches:** file name, role tag, rows loaded/rejected, import date
- **converter_recipes:** saved sheet, header row, delimiter, date and column settings per ERP or supplier

---

## 11. Data flow and activation

```
Files (CSV/XLSX/etc.) → Convert & map → Clean (item master, cost basis) → Local vault (DuckDB)
   → Analyse leaks → Decide (rules / simulate) → Preview diff → Approve → ERP-ready file back to ERP
```

**60-second activation flow**
1. One-click sign-in (5s)
2. Land in Playground with sample data (10s)
3. Drag and drop real files; converter and mapper confirm columns (15s)
4. Margin dashboard and Leak Report on their own data (30s)

Success metric: **time to first leak found under 2 minutes.**

---

## 12. Non-functional requirements

| Area | Target |
|---|---|
| Security | Encryption at rest, passphrase never leaves device, relay sees ciphertext only |
| Reliability | Autosave, versioned snapshots, restore wizard |
| Browsers | Chrome and Edge officially; Firefox from Phase 2; Safari desktop after a Phase 3 verification spike |
| Accessibility | Keyboard navigation, readable contrast, no colour-only signals; light, dark and high-contrast themes built on colour tokens |
| Languages | No hard-coded user-facing strings from 7U on; `Intl` formatting for numbers, dates and currency; generated text (rule explanations, show-the-math, reports) built from message keys; ERP exports and audit-log entries stay language-neutral; a pseudo-locale test in CI catches untranslated or truncated text |
| Updates | Instant web deploys, versioned data migrations |
| Auditability | Every price change and export logged and exportable |
| Simplicity | Sensible defaults everywhere; any workflow completable without documentation |

---

## 13. Risks and guardrails

| Risk | Mitigation |
|---|---|
| Browser clears data | `navigator.storage.persist()`, folder auto-backup, export reminders, restore wizard |
| Big files crash the tab | Web Workers, chunked streaming, progress UI, row limits per tier |
| Single laptop = single point of failure | Backup prompts, versioned snapshots, encrypted share to a colleague |
| "Too good to be true" scepticism | Lead with the architecture story, one-page security whitepaper, free audit on their own file |
| Lost or stolen device | Passphrase encryption, remote licence revocation |
| Unsupported claims | Don't promise "$70k saved in 60 days" or "$150k lost per $20M revenue" until pilot data exists; don't repeat the "92% of pricing software fails" stat (weak source) |
| Support burden | "95% margin" ignores support, onboarding and data costs |
| Converter scope creep | Business data formats only; PDF and scanned files are never 100% accurate, so always preview |
| Phase 1 scope growth | Phase 1 now has more items; ship Phase 1 core first (import, waterfall, rules, export), then 1b (cleanup, cost basis, checklist, ROI v1) |
| Building without customer input | Mapper, cleanup and rules may not match real exports; secure at least one real sample early |
| DuckDB-Wasm cannot encrypt its OPFS file | Use encrypted snapshots with memory-only working/staging data. A plaintext OPFS working file survives crashes; deleting it on lock/close is not encryption. Native encryption can return only after encrypted read/write is proved. |
| COEP breaks third-party resources (auth, fonts) | Spike checks Supabase sign-in and assets with COEP on; use `credentialless` or self-host if needed |
| Mobile snapshot on a lost phone | Snapshot holds floor-price status only (no costs), expires, is bound to a revocable device (5B) and is encrypted |
| iOS storage eviction and memory limits | Thin client only (no DuckDB on the phone); verify Safari/Chrome storage behaviour in a spike at the start of 9A; keep Chrome/Edge as the only desktop claim |
| Safari desktop storage eviction and threading | OPFS persistence and DuckDB-Wasm multi-threaded mode must be confirmed in the Phase 3 verification spike before claiming Safari desktop support; do not advertise it until the spike passes |
| Translation drift and finance jargon | Glossary of fixed terms, native-speaker review before a language ships, ship only languages a pilot asks for; each new feature carries its strings in every shipped language |
| Rep numbers leak cost | Decision 16: show compliance and floor status only; a test checks that no rep-role payload contains cost or margin % |
| Alerts only run while the app is open | State this in the UI and in the digest; show "last checked" rather than implying a background service |
| Verification overhead outruns product | Database-level test suites and restore drills only for control-plane changes; data-plane chunks use unit, browser e2e, privacy-gate and timing checks; stop and simplify after 3 CI-fix attempts on one chunk |

---

## 14. Pricing and tiers (annual billing)

| Tier | Price | For | Limits |
|---|---|---|---|
| **Starter** | $499/mo (billed annually: $5,988/yr) | Single-location distributors | **1 user, 1 location / 1 ERP profile,** 20k SKUs, 200k invoice lines |
| **Professional** (recommended) | $999/mo (billed annually: $11,988/yr) | Multi-branch distributors | **5 users,** multiple ERP profiles and branches, 100k SKUs, 1M invoice lines |
| **Scale** | $1,999/mo (billed annually: $23,988/yr) | Larger regionals | **Up to 15 users,** 200k SKUs, 2M invoice lines. More seats by custom agreement |

### What each tier includes

| Area | Starter | Professional | Scale |
|---|---|---|---|
| Import Studio (multi-file + converter) | Yes | Yes | Yes |
| ERP mapper | 1 profile | Pre-built templates (NetSuite, Epicor P21, Dynamics BC, more) | Templates + custom recipe mapping support |
| Item master cleanup, cost basis selector | Yes | Yes | Yes |
| Margin waterfall, health score, Leak Report | Yes (single location) | Yes (multi-branch) | Yes |
| Price guardrails (start / target / floor) | Basic, with ERP-ready export for 1 profile | Full, per tier and category | Full |
| ROI tracker | Yes | Yes | Yes |
| Customer profitability (whale curve) | - | Yes | Yes |
| "Why did margin change?" bridge | - | Yes | Yes |
| Customer rebates + supplier claim tracker | - | Yes | Yes |
| Vendor price review, price exceptions, contract expiry | - | Yes | Yes |
| Quote Desk, approvals (max 2 levels), comments, competitor log | - | Yes | Yes |
| Monthly Pricing Review Pack | - | Yes | Yes |
| **Historical scenario simulator** | - | - | **Yes** |
| Mobile field-rep PWA (built last, chunk 9A; online-first thin client: Price Check, floor prices, quote capture) | - | Yes | Yes, plus offline cache |
| Price Check, customer credit signal, rebate progress, rep compliance scorecard | - | Yes | Yes |
| Themes, languages, command palette, glossary popovers | Yes | Yes | Yes |
| Inline-edit price grid, what-if sliders, price-change landed check | Basic grid | Yes | Yes |
| Custom ERP export formats | - | - | Yes |
| Support | Email, community | Email, standard response | Priority, converter recipe mapping help |

### Rules and offers
- Public flat pricing, **no implementation fee**
- 14-day free trial on their own data, no card needed
- Replace the hard-coded refund claim with a pilot offer: free Margin Leak Audit, then a 60-day money-back guarantee tied to leaks actually found
- **Limit enforcement:** user and location caps are enforced through licences in the control plane; SKU and row caps through import checks. Upgrade prompts appear when a limit is hit.
- **Extra seats / locations:** priced as optional add-ons, to be set after pilot feedback
- Validate $499 / $999 / $1,999 **and the user-count limits per tier** in the first 10 conversations (see section 22 item 28, gap 8)

### Why these limits
- **Starter capped at 1 location / 1 ERP profile:** keeps it a true single-site product and stops multi-warehouse firms from running everything on the cheapest plan.
- **Simulator in Scale only:** it is the advanced executive feature (backtesting across up to 2M lines) and gives larger firms a clear reason to upgrade. *Trade-off to test:* if pilots say Professional feels incomplete without it, bring a lighter "what-if on selected categories" version down to Professional and keep full historical backtesting in Scale.
- **Scale capped at 15 users:** limits support load; larger teams negotiate a custom plan.

### Value framing (how to talk about price)
- Position against the typical alternatives: enterprise pricing suites usually mean five- to six-figure annual contracts plus paid implementation, while RebateHQ is $5,988 to $23,988 a year with no setup fee.
- **Do not publish specific competitor prices or "90-95% cheaper" claims** until you have verified quotes or public figures; vendors don't publish pricing, so any published number is an estimate.
- Anchor ROI on the customer's own data: "Your Leak Report found $X; RebateHQ costs $11,988 a year" beats any generic savings table.

---

## 15. Go-to-market (50-300 employee distributors)

1. **Hook:** free Margin Leak Audit on their own ERP export; nothing uploaded
2. **Channels:** LinkedIn to owners, controllers and pricing managers; distributor associations; ERP resellers; content like "5 places your distributor margin leaks"
3. **Proof:** every pilot becomes a one-page case study with leak dollars found (from the ROI tracker)
4. **Motion:** founder-led first 10 customers, then self-serve trial
5. **Free tool lead magnet:** standalone private file converter page (6A)
6. **Message contrast:** "No consultants, no 6-month rollout, no hidden implementation fees"

---

## 16. Running cost estimate

| Item | Cost |
|---|---|
| DuckDB-Wasm | $0 (open source) |
| Static hosting | $0 to ~$20/mo (paid plan once you charge customers) |
| Backend (auth, licences, relay) | $0 to ~$25/mo |
| Domain | ~$10-15/year |
| Email for magic links | $0 to ~$20/mo |

Roughly **$0-50/month** early on; cost barely grows with customers.

---

## 17. Roadmap and build plan

| Phase | Repo phase | Weeks | Deliverables |
|---|---|---|---|
| Foundations | 0-3 | Done | Server backend verified in CI (#39) and Restore Drill (#13); becomes the control plane |
| Transition + spike | 4.0, 4A | ~1 | Transition map, section 19 spike, encryption and COEP decisions |
| 1 core | 4B-4E | 3-4 (realistic 4-5) | Local DB, Import Studio, mapper, parser, waterfall + pocket-margin engine, guardrails, rules, export, backup, playground, Leak Report |
| 1b + control plane | 5A, 5B | 2-3 | Item cleanup, cost basis selector, 7-day checklist, ROI v1, roles; licences/tier limits; retire server business-data paths; carried security fixes |
| Pilot hardening | 6A, 6R | 2-3 | Test on 3-5 real ERP files, backup/restore, edge cases, 8 GB laptop benchmarks; retire the first 22 legacy business tables (6R: the 21 planned plus `plan_feature`) |
| Security + whitepaper | 6B | 1-2 | Review before charging |
| **Sellable v1** | | **~10-13 from 2 Nov 2026** | First paid pilot (target window 11 Jan - 1 Feb 2027) |
| 2 | 7A, 7U, 7B-7F | +6-8 (realistic 8-10, plus roughly 1 for 7U, an estimate) | Relay, UX foundations (7U), Quote Desk, bridge, rebates (customer and supplier), vendor review, simulator, comments, approvals, versioning |
| 3 | 8A-8D, 8R | +5-6 (realistic 5-7) | Guidance, agents, indices, dead-stock engine, cross-sell; retire the remaining 12 legacy business tables (8R) |
| Final | 9A | After Phase 3 (not yet estimated) | Mobile field-rep PWA (Professional; offline cache in Scale), starting with the iOS/Android verification spike |

Estimates assume one full-time founder with an AI coding agent. The critical path is real ERP files and pilot feedback, not code. Chunk-level prompts live in `BLUEPRINT_EXECUTION_PLAN.md`.

**Verification policy:** control-plane migrations keep the pgTAP suite, migration lock and restore drill. Data-plane chunks are verified by unit tests, browser end-to-end tests, the privacy gate and recorded timings. A chunk is "verified" only with a green CI run cited by link.

**Vertical expansion:** Wholesale distribution (matrix pricing) → Industrial manufacturing (cost-plus, rebates) → B2B services/SaaS (usage-based, tiered).

### Phase 1 core, week by week

| Week | Build | Done when |
|---|---|---|
| 1 | App shell, vault, DuckDB + OPFS, drag and drop, Worker ingest, privacy gate (auth reuses the existing Supabase sign-in) | 100k-row CSV loads without freezing; privacy gate passes |
| 2 | Import Studio (multi-file, XLSX/CSV converter), ERP mapper, resilient parser, Fix Later, sample dataset | Messy files from several sources load cleanly |
| 3 | Waterfall, customer profitability, leak finder, Leak Report PDF | Report generated from a real file |
| 4 | Guardrails, rule engine, change preview, ERP-ready export, backup | Full import-to-export loop works |

---

## 18. Success metrics

**Product:** time to first leak found under 2 min; 60%+ of trial users import their own file; 7-day checklist completion rate; weekly active pricing owners; backups completed per account.
**Business:** trial-to-paid conversion; leak dollars identified and recovered per account (ROI tracker); churn and seat expansion.

---

## 19. Prototype spike checklist (2-4 days)

- [ ] DuckDB-Wasm in a Web Worker with OPFS persistence
- [ ] Synthetic data: 200k SKUs, 2M invoice lines
- [ ] Streaming CSV import with progress bar
- [ ] Margin waterfall query on the full set
- [ ] 4.5% rule simulation across all lines
- [ ] Reload after closing the browser: data still there
- [ ] Import 12 monthly CSVs plus one XLSX at once, combined with source tracking
- [ ] Convert XLSX, TSV and a messy semicolon-delimited file to clean CSV in the browser
- [ ] Test on an 8 GB laptop in Chrome and Edge
- [ ] Record timings against section 5

**Pass = targets met or close. Fail = lower tier caps before selling them.**

---

## 20. Open questions

1. Which 2-3 ERPs do you support first?
2. Who are your first 5 pilot distributors, and can you get one real (anonymised) ERP export?
3. ~~How do the existing backend phases map onto the control plane vs data plane split in section 4?~~ Answered in `ARCHITECTURE_TRANSITION.md` (v2.2).
4. Solo build, or bring in a developer for the security review?
5. Do you want opt-in benchmarks, given the privacy wording it needs?
6. Is the extra Phase 1b scope acceptable, or should some items move to Phase 2?
7. Encryption at rest: **encrypted snapshots** for the approved offline build (chunk 4A local probe: DuckDB-Wasm 1.32.0 / DuckDB 1.4.3 reports a read-only crypto module; writable native encryption needs httpfs, which is not installed). Use AES-256-GCM authenticated chunks and PBKDF2-SHA256 at 600,000 iterations, with memory-only unlocked working data. Full-size save/open measurements and remaining verification limits are in `SPIKE_RESULTS.md`; production vault implementation remains 4B.

---

## 21. What changed from the original source plans

**Added:** hybrid architecture, Import Studio and converter, Margin Leak Report, change preview, versioning, encrypted at-rest storage, local audit log, mobile PWA, customer profitability, price guardrails, margin bridge, supplier claim tracker, item master cleanup, cost basis selector, 7-day checklist, ROI tracker, Pricing Owner role, Monthly Review Pack, comments, competitor log, price exceptions, increase planner, contract expiry tracker, weekly digest, win/loss log, pilot-based guarantee, capacity tiers, performance targets, Vendavo benchmark, problem-and-fix table.

**Fixed:**
- "Client-side auth" is not possible alone, so auth lives in the control plane
- Email approvals and licensing need a server, so a ciphertext-only relay was added
- Live commodity data costs money, so it moved to Phase 3
- Customer portal deferred (conflicts with zero-storage)
- Browser support clarified (File System Access API is Chromium-only)
- "100M rows in a tab" replaced with realistic 2M-line capacity
- Size target reconciled to 50-300 employees
- Competitor price log moved from Phase 3 to Phase 2
- Approvals capped at two levels to avoid over-engineering
- Tier limits tightened: Starter is 1 location / 1 ERP profile, Scale is capped at 15 users, and the simulator moved to Scale

---

## 22. Changes in v2.2 (2 Nov 2026)

Corrections after reviewing the repository and build history against v2.1. Product scope, tiers, prices and module phases are unchanged.

1. **Section 2 status corrected.** v2.1 said "Phase 4 pocket-margin engine in progress"; it had not started. The repo phases 0-3 store business data server-side, which conflicts with section 4. The status now says so, and the pocket-margin engine is re-scoped to run in the browser (chunk 4D).
2. **Locked decisions 10-13 added:** retire (not delete) the server business-data paths after porting; CI privacy gate before any privacy claim; manual licences for pilots; single-level Pricing Owner approval in Phase 1.
3. **Engine rules 10-11 added:** privacy gate test; encryption approach chosen by the spike, with an encrypted-snapshot fallback.
4. **Phase 1 "Change preview + export"** now names the Pricing Owner approval step.
5. **Dropped:** the server-side Sheets/email/SFTP ingestion and stored connector credentials built in chunk 3C.
6. **Risks added:** OPFS encryption feasibility, COEP side effects, verification overhead.
7. **Roadmap (section 17)** maps blueprint phases to repo phases, adds the transition/spike and control-plane steps, gives realistic week ranges and a sellable-v1 window (11 Jan - 1 Feb 2027), and states the verification policy. Week 1 reuses the existing sign-in.
8. **Open questions:** Q3 answered by `ARCHITECTURE_TRANSITION.md`; Q7 (encryption approach) added.
9. **3 Nov 2026, chunk 4A — encryption fallback clarified (sections 5, 13 and 20).** The pinned offline Wasm build cannot write a natively encrypted OPFS database in the local probe. The chosen fallback is chunk-authenticated AES-256-GCM snapshots, PBKDF2-SHA256 (600k), and memory-only unlocked working/staging data. A plaintext OPFS database can survive a crash even if backups are encrypted, so "delete on lock/close" is insufficient. The spike's plaintext OPFS persistence experiment is restricted to generated synthetic data. This is a local feasibility decision, not CI evidence or a production-vault claim.
10. **3 Nov 2026, chunk 4C-1 — Import Studio limits clarified (section 6A).** Spreadsheets, JSON and XML are parsed whole in the browser, so they are capped at 300,000 rows per sheet (64 MiB); CSV/TSV/TXT stream up to 256 MiB per file. Rebate agreement files are converted but not loaded until the Phase 2 rebate engine, because the Phase 1 data model has no rebate tables. Column alignment is by canonical name until the 4C-2 ERP mapper. Scope, tiers and prices are unchanged.
11. **4 Nov 2026, chunk 4C-2 — lessons from the first real export (sections 2 and 6A).** Testing the real UCI "Online Retail" export (541,909 lines) showed that sales exports often lack line IDs, line totals and cost, use unit prices, and mix in returns. Section 6A now states that: inferred mappings need explicit confirmation; cost may be unknown (never zero); and returns/credits wait in Fix Later until 4D decides how credits enter the waterfall. Section 2's gap now records the real file tested and that the ERP profiles stay unverified. The export also exceeds the 300,000-row spreadsheet cap, so a streaming XLSX reader is recorded as a pilot-hardening (6A) item. Scope, tiers and prices are unchanged.
12. **4 Nov 2026, chunk 4D — credits, unknown cost and the Playground's L2 leak (sections 6A and 6, Playground).**
    - Section 6A now states the credit decision: returns load from Fix Later as signed credit lines, shown as their own "Returns and credits" waterfall step and never counted as leaks. Unknown-cost pocket is shown but left out of margin.
    - The Playground's planted leak L2 changed. C-0042's 25% override equalled tier T11's schedule rate exactly, so no data-only rule could tell it from L5's tier mismatch. It is now 32%, deeper than any tier. The committed manifest was regenerated: L2 is $1,233,201.76 and L4 is $108,243.79 (C-0042 also buys thin SKUs); L1, L3 and L5 are unchanged.
    - Scope, tiers and prices are unchanged.
13. **4 Nov 2026 — product renamed from MarginDesk to RebateHQ (decision 9 and throughout).** An active product already trades as MarginDesk (margindesk.ai), so the name was changed before any launch or marketing. On 4 Nov 2026 `rebatehq.com` was available and a USPTO wordmark search for "RebateHQ" returned no results; neither is legal clearance, so a trademark attorney's check and an early filing are still open. Display text, UI titles, user-visible export file names, docs and workflow names changed. **Left unchanged by this item:** applied migrations and their locked hashes, `schema.sql` (the Phase 1 mirror), and past CI/restore evidence lines, which record runs under the old name. The GitHub repo was renamed to `rebatehq` on 4 Nov 2026 (CI #57 passed on the rename commit) and the links were updated; GitHub redirects the old URLs. The database role, the stored price-list name and browser storage keys are handled in item 14. Scope, tiers and prices are unchanged.
14. **4 Nov 2026 — legacy identifiers renamed (follow-up to item 13).** Migration `20261104120000_rename_app_role_to_rebatehq.sql` renames the `margindesk_app` Postgres role to `rebatehq_app` and the stored price list `MarginDesk file imports` to `RebateHQ file imports`; applied migrations and their locked hashes are unchanged. Restore tooling, the pgTAP suite and the function-ACL registry now use `rebatehq_app`. Browser storage keys were renamed (OPFS `rebatehq-vaults`, IndexedDB `rebatehq-backup-handles`, localStorage `rebatehq-local-v1` and `rebatehq-role`, web-lock `rebatehq-vault-*`). Existing backup-folder settings and prototype data are copied forward once. Chromium cannot rename OPFS directories and copying vaults could mean gigabytes, so a vault saved before the rename is opened in place in the legacy `margindesk-vaults` folder; only new vaults use `rebatehq-vaults`. The migration passed [CI #58](https://github.com/Adityapawar5105/rebatehq/actions/runs/41830575440) and [Restore Drill #14](https://github.com/Adityapawar5105/rebatehq/actions/runs/41844375007) on `251efef` and is now locked in `migrations.lock`; it has not been applied to any hosted database and must ship together with the matching app build. Scope, tiers and prices are unchanged.
15. **5 Nov 2026 — legacy table retirement scheduled (section 17 roadmap; decision 10 unchanged).** The user approved the revised `RETIREMENT_PROPOSAL.md`. 5B switched the server business-data routes off by default but dropped no tables. The 33 legacy business tables are now dropped in two waves, each through a new reviewed migration with CI and a user-run Restore Drill:
    - **6R** (after 6A, before 6B): 21 tables whose local equivalents already exist.
    - **8R** (after 7A, 7B, 7D and 8B): 12 quote, approval, rebate, supplier-credit, alert and FX tables, which have no local equivalent yet.
    - Pure logic (margin engine, rebate tier maths, rep-safe quote projection) is kept for porting. Before each wave, a check confirms that no hosted database holds business rows; on 5 Nov 2026 the user's Supabase account had no projects.
    - Scope, tiers and prices are unchanged; 6R adds roughly 2-4 working days before 6B.
16. **5 Nov 2026, chunk 6A — real and ERP-shaped files (sections 2 and 6A).**
    - Section 2's gap now lists the public exports and the synthetic ERP-shaped files tested in 6A. The ERP profiles stay unverified.
    - Section 6A now lists the export shapes 6A handles, and one money rule: amount columns with more than two decimals are rounded to the cent (half away from zero) with a visible note, while unit prices keep full precision.
    - Engine rule 9's "import by date range" is now implemented as a per-file date range for sales files. A batch with more sales rows than the plan's line cap stops with the cap message before staging, instead of exhausting the 512 MB engine budget.
    - The local vault schema moved to v8 (a headerless file's data starts on row 1).
    - Scope, tiers and prices are unchanged. Header/line joins, item-master cost in the leak finder, streaming reads of spreadsheets over 300,000 rows, and localized header names are parked in `PARKING_LOT.md`.
17. **5 Nov 2026, chunk 6A follow-up — the four parked import gaps built (section 6A).** At the user's request ("do all the open things"), the items parked in item 16 were built and tested on the same pilot files:
    - **Spreadsheet cap.** XLSX/XLSM sheets over 300,000 rows are now read in a stream instead of being refused. The 64 MiB workbook limit stays. XLS, XLSB, ODS, JSON and XML keep the 300,000-row cap. Both Online Retail II sheets (525,461 and 541,910 rows) load from the workbook with the same totals as their CSV copies.
    - **Order headers.** A new "Order headers" file type is joined to its lines file by invoice number. Customer and date are copied; freight is spread over the lines exactly. The Northwind order lines now load and match an independent recomputation to the cent.
    - **Item-list cost.** "Quantity × the item list's current cost" is a cost source the user confirms. It is a stated choice of cost basis per file, so the leak finder can use it; it is not an invoice cost. The QuickBooks-shaped file now finds its 116 planted below-cost lines.
    - **Localized headers.** German, French, Spanish and Dutch header names are recognised. The SAP Business One file maps fully without a recipe.
    - The local vault schema is unchanged (v8). Scope, tiers and prices are unchanged.
18. **5 Nov 2026, chunk 6R — wave 1 of the table retirement (section 17 roadmap; item 15).** The 6R migration drops 22 server tables: the 21 planned and `plan_feature`. Nothing read `plan_feature` after 5B's licence tables, and the plan allowed it to go. Two consequences of the approved plan are recorded here:
    - Wave-2 quote rows keep customer and product IDs that no longer reference a server table until 8R. The foreign keys from `quote` and `quote_line` to customer, product and unit tables are dropped.
    - The legacy quote API routes are retired with wave 1 (fixed 410 responses), because they priced quotes from the dropped product, price-list and cost tables. Quote Desk comes back locally in 7B. The quote tables themselves stay fully tested until 8R.
    - Scope, tiers and prices are unchanged.
19. **5 Nov 2026 — v2.3: experience layer and Phase 2 additions (decisions 14-16; sections 6, 6A, 9, 12-14, 17).** Drafted at the user's request after reviewing an outside feature list and the user's request for about ten languages. Nothing here is built yet.
    - **New chunk 7U (UX foundations)** is inserted after 7A and before 7B, so themes, i18n and the command palette exist before Quote Desk and the later screens. Retrofitting them after every screen exists is the more expensive path. Items that belong to one module ship with it: Price Check and credit signal with 7B, the inline-edit grid, what-if sliders, cost-to-serve leaks, landed check and increase letters with 7C, rebate progress with 7D, purchase price variance with 7E, scorecards, folder re-import and mobile with 7F.
    - **Tier change:** the mobile field-rep PWA moves from Scale to Professional as an online-first thin client; the offline cache stays in Scale. This conflicts with locked decision 5 (Chrome and Edge only) for phones, so decision 15 limits it to the thin client and requires a verification spike (see item 20: now at the start of 9A, not before 7F). To be validated in the first 10 conversations with the other tier limits.
    - **Languages:** infrastructure first, English/Spanish/French shipped, others on pilot demand, no right-to-left in v1 (decision 14). Section 6A mapper synonyms already cover English, German, French, Spanish and Dutch headers.
    - **Narrowed on purpose:** no freight rating engine (actual freight is used), no default leaderboards, no free-text palette commands, no live FX fetch from the browser; rep-facing numbers never reveal cost (decision 16). The import-cost currency buffer joins the Phase 3 cost-index triggers.
    - **New import roles** for Phase 2: Purchases (PO receipts) and AR aging / credit limits.
    - Prices ($299 / $599 / $999) are unchanged; whether the Professional tier can carry mobile support cost is a question for the pilots.
20. **5 Nov 2026 — mobile PWA moved to the very end (decision 15; sections 6, 14, 17).** At the user's instruction, the mobile field-rep PWA is no longer part of 7F. It becomes chunk **9A**, built after Phase 3 and 8R, once every desktop feature is done. The Professional/Scale tier placement and the thin-client scope are unchanged, and the iOS/Android verification spike now opens 9A. Until 9A ships, the tier table row is a plan, not an available feature. Item 19's mention of mobile with 7F is superseded by this item.
21. **6 Nov 2026 — the rep cost toggle is removed in 7B (decision 16).** Chunk 5A added an Owner setting, "Let Sales Reps see cost and margin (off by default)", which contradicts decision 16. At the user's request ("do as you think it would be best"), it is removed at the start of 7B, before Price Check (the first screen built for reps). A stored "on" value in an existing vault is ignored, so no vault schema change is needed. An owner who wants one person to see margins gives that person the Sales Manager role (read-only margins, per person, audited). 7B also adds the decision 16 test: no Sales Rep payload contains cost or margin %.
22. **6 Nov 2026 — section 3 wording follows item 21.** The roles section still said reps see cost "unless the owner allows it". It now says reps never see cost or margin, and a person who needs margins gets the Sales Manager role. No feature or tier changes.
23. **6 Nov 2026 — chunk 7V (UI redesign) added after 7B.** The user judged the current UI not good enough. 7V is a UI-only pass in two parts:
    - **7V-1:** design system, components, app shell and Home. The user reviews screenshots before 7V-2.
    - **7V-2:** every remaining screen.

    It adds no feature, tier, data-model or privacy change. Every later chunk builds its screens on the 7V components. The mobile field-rep PWA (9A) still waits until the user asks for it. Codex prompts for the remaining chunks are in `CODEX_HANDOFF.md`.

24. **8 Nov 2026 — v2.4: multi-currency, Firefox, customer health alerts, competitor log enhancement, dead-stock carrying costs, sync status indicator, supplier claim generator, cash-leak hero number (decisions 5; sections 6, 12, 13).**
    - **Multi-currency (Phase 2):** a workspace display currency plus a user-entered FX rate per import batch. All amounts (margins, leaks, waterfall, quotes) display in the workspace currency. No live exchange-rate fetch from the browser (dropped rule unchanged). Added to Phase 2 feature list and chunk 7C/7D scope.
    - **Firefox officially supported (decision 5):** modern Firefox supports OPFS, SharedArrayBuffer with COOP/COEP, and DuckDB-Wasm reliably. Added to decision 5 and section 12 non-functional requirements. Chrome and Edge remain the primary desktop targets.
    - **Safari desktop verification spike (Phase 3):** OPFS persistence and DuckDB-Wasm multi-threaded mode must be confirmed in a Phase 3 spike before claiming Safari desktop as supported. Added to Phase 3 feature list and section 13 risks. Do not advertise Safari support until the spike passes.
    - **Customer health alerts — pulled to Phase 2 (sections 6, 13):** SQL threshold alerts (margin drop above a configurable threshold, default 5 pp, over a rolling 90-day window; order-frequency drop with deepening discounts) surface as cards on Home and feed the weekly digest. Runs when the app is open — the existing risk note ("alerts only run while the app is open") applies and the UI must say so. These are SQL threshold rules on `agg_cm`, not AI or ML; they are labelled "Customer health alerts" in the product, not "AI monitoring." Pulled forward from the Phase 3 Margin Drain agents; the full background-agent version stays in Phase 3.
    - **Competitor log — suggest alternatives (Phase 2):** when a competitor price is logged on a SKU, the top 3 highest-margin alternatives in the same product category for that customer are shown, ranked by pocket margin. SQL query on price matrix and margin aggregates; no ML. Full "customers like X also buy Y" cross-sell stays in Phase 3.
    - **Supplier claim generator (7D):** the supplier rebate tracker generates a claim-ready CSV/XLSX export so the user can submit directly to the supplier from the app. Added to the 7D (rebates) chunk scope.
    - **Sync status indicator (relay UX):** a last-synced timestamp and synced / pending / conflict status indicator in the relay UI. Not a new feature; a UX requirement added to the 7A relay spec so users understand the local-copy-plus-relay model.
    - **Dead-stock carrying cost inputs (Phase 3):** the dead-stock optimiser gains user-entered carrying-cost parameters (cost of capital % and storage cost per unit per month), showing total capital tied up per SKU in cash terms. Updated in the Phase 3 feature list.
    - **"90-day cash leak" hero number (Home spec):** the Home dashboard prominently shows the exact cash left on the table over the last 90 days from the existing leak finder data, not just a margin percentage. No schema or calculation change; a UX framing requirement on the already-built leak finder (4D). Added as a Home dashboard spec note.
    - Scope, tiers ($299 / $599 / $999) and prices are unchanged.

25. **8 Nov 2026 — where the v2.4 items are built (execution plan section 9).** Item 24 said multi-currency was in "chunk 7C/7D scope", but 7C was already CI-verified without it, and several items had no chunk. They are placed as follows:
    - **New chunk 7C-3**, after 7C-2 and before 7D:
      - **7C-3a:** multi-currency and Firefox support. Multi-currency lands before rebates, which also handle money.
      - **7C-3b:** customer health alerts, competitor log alternatives, the relay sync-status indicator and the 90-day cash-leak hero number.
    - **7D:** the supplier claim generator.
    - **7F:** health alerts in the weekly digest.
    - **8B:** dead-stock carrying costs and substitute SKUs.
    - **8C:** the Safari desktop verification spike.

    No feature, tier or price changes.

26. **8 Nov 2026 — v2.5: selection aggregate status bar, freeform row notes, column filter/sort standard (section 6).**
    - **Selection aggregate status bar (Phase 2):** when rows are selected in any data grid, a status bar shows SUM, AVG, COUNT, MIN and MAX for numeric columns, computed by DuckDB over the visible filtered set. This is not formula evaluation and does not violate the "never evaluate workbook formulas or macros" rule; it is a view-layer aggregate. Added to Phase 2 feature list.
    - **Freeform row notes (Phase 2):** a plain-text notes field (max 1,000 characters) on `customers` and `products` vault tables, editable inline in the customer list and item master; local vault only, never relayed; not visible to Sales Reps; searchable via the command palette. Requires a vault schema bump (`notes VARCHAR(1000)` on both tables). Added to Phase 2 feature list.
    - **Column header filter and sort (table component standard):** sort (A-Z / Z-A) and a multi-value filter dropdown on every column header, built into the shared `components/ui` table component (established in 7V) and applied to all grids. This is a done-when criterion for every grid going forward, not a separately shipped feature. Added to Phase 2 feature list as a component spec note.
    - **Not added:** multi-tab workbooks (conflicts with the app's screen-per-module navigation and opinionated defaults) and a user-defined conditional formatting rules builder (conflicts with the guardrail signal system; users can apply custom formatting in exported files).
    - Scope, tiers and prices are unchanged.

27. **8 Nov 2026 — numbering fix and where the v2.5 items are built (execution plan section 9).** The v2.5 entry was first added as a second item 25; it is renumbered 26 with no change to its text. Its items had no chunk, and 7D-1 was built under v2.4 without them. They are placed in a **new chunk 7V-3**, after 7D-1 and before 7D-2:
    - the column header filter and sort standard and the selection aggregate status bar are built once into the shared `components/ui` table and applied to every existing grid. 7D-2 and later chunks then meet the standard in their own grids without a retrofit;
    - freeform row notes on customers and products, with the vault schema bump the item requires.

    No feature, tier or price changes.

28. **10 Nov 2026 — v2.6: B2B buyer gap registry and fix plan.**

    A buyer-perspective review after Phase 2 completion identified eight gaps. Each is classified below with its resolution path.

    **Gap 1 — Background monitoring (alerts only fire when the app is open).**
    Section 13 already carries this risk; the 7F-1 UI shows "last checked" and the caveat. The full fix is **8B** (background Margin Drain agents with a persistent check schedule). Until 8B ships, every surface that shows health alerts, the weekly digest trigger, or cash-leak warnings must display the "checks only run while the app is open" note. No new code before 8A.

    **Gap 2 — Collaboration relay off by default.**
    The relay (7A, `RELAY_ENABLED`) is correct to default-off for single-user Starter accounts, but Professional and Scale buyers paying for multi-user seats expect collaboration to be active on first login. **Pre-8A fix:** add a first-login onboarding card for Professional and Scale accounts that prompts the user to enable the relay and generate their device key, with a one-sentence explanation of the ciphertext-only model. No schema change; relay code is already built.

    **Gap 3 — "Data never leaves your device" claim is locked.**
    Decision 11 and section 13 already prohibit this claim until the CI privacy gate passes. The gate unlocks with **8C** (offline PWA + audit pack). Until 8C ships, marketing must not use this phrase; the architecture story ("processed on your machine, never stored by us") is allowed.

    **Gap 4 — PDF import silently fails on scanned files.**
    The 7F-2 PDF converter handles text-layer PDFs only. A scanned (image) PDF produces an empty-row result with no explanation, which breaks a demo. **Pre-8A fix:** detect when pdf.js extracts zero text from a page and show a clear inline error: "This PDF contains scanned images — only text-layer PDFs can be parsed. Try the fixed-width converter for a print-layout report, or export from your ERP as a CSV." No schema change.

    **Gap 5 — Safari desktop not advertised.**
    Decision 5 and section 13 already correctly gate this. The **8D** verification spike confirms Safari OPFS and DuckDB-Wasm threading before any marketing claim. No change to blueprint; documented here for completeness.

    **Gap 6 — Mobile not yet built.**
    Decision 15 and chunk 9A already cover this. Documented here for completeness. No change.

    **Gap 7 — Manual re-import only; no live ERP sync.**
    Automatic scheduled or background ERP ingestion (SFTP poll, email attachment, Sheets connector) was dropped from Phase 1 (section 2 "narrowed on purpose") and CRM connectors are deferred (decision 6). A background folder re-import (folder remembered across sessions, re-import prompted on open) exists from 7F-2. **Decision: defer full scheduled sync until a pilot explicitly requests it.** Add to the deferred list: "Scheduled / background ERP file sync — wait for a pilot to request it before scoping." No code before Phase 3; if a pilot requests it, it fits into 8B or becomes a Phase 4 item.

    **Gap 8 — Starter tier single-user limit may force a premature upgrade.**
    Starter's 1-user cap is correct for a solo pricing manager, but even 50-person firms often have two people involved in pricing. **Decision: validate in the first 10 paid-pilot conversations.** If buyers consistently hit the wall, adjust Starter to 2 users and Professional to 7 (keeping the 5-to-15 step intact). No code change now; a tier-table update here is the only change needed if pilots confirm the problem. The "validate $299 / $599 / $999 in the first 10 conversations" note in section 14 is extended to cover the user count as well.

    **Gap 9 — Performance and capacity numbers are unverified targets.**
    AGENTS.md and section 2 already state this. All benchmark numbers (import speed, query latency, row-count limits) are from a single local machine. **Rule reinforced:** any public-facing number (marketing page, whitepaper) must be labelled "benchmarked on [spec]" and must not imply a guaranteed SLA until measurements are reproduced in CI on a spec-matched runner. No code change; a documentation and marketing discipline rule.

    **Summary: what ships before 8A.**
    Two pre-8A fixes are added to the start of chunk 8A's scope (they are small enough to open the 8A PR):
    - Gap 2: relay onboarding prompt for Professional/Scale first login.
    - Gap 4: PDF scanned-file error message.

    **Summary: what ships during Phase 3.**
    - Gap 1 (background monitoring) → 8B.
    - Gap 3 (privacy gate / "data never leaves" claim) → 8C.
    - Gap 5 (Safari desktop) → 8D.

    **Summary: validated with pilots, not code.**
    - Gap 7 (manual re-import) → deferred until a pilot requests it.
    - Gap 8 (Starter tier limit) → validate in first 10 pilot conversations.
    - Gap 9 (performance targets) → labelling discipline, no code.

29. **13 Nov 2026, chunk 8R — wave 2 of the table retirement (section 17 roadmap; items 15 and 18).** The 8R migration drops the last 12 legacy business tables: `quote`, `quote_line`, `quote_share_link`, `approval`, `approval_rule`, `rebate_agreement`, `rebate_progress`, `rebate_tier`, `rebate_entry`, `supplier_credit`, `alert` and `fx_rate`. Item 15 called them tables "with no local equivalent yet"; each now has one:
    - quotes, quote lines and approvals in the local vault (7B), with signed approvals over the ciphertext relay (7A);
    - approval rules as the versioned local guardrails (4E);
    - rebate agreements, tiers, accruals, progress and supplier credits in the vault (7D-1, 7D-2);
    - alerts as the local Margin Drain agents (8B);
    - exchange rates as the vault's per-workspace rates (7C-3a). This is the condition item 15 set for dropping `fx_rate`: a local FX table exists, so the server table is unnecessary.

    The server database now holds only the 13 control-plane tables: workspaces, membership, invites, the audit log, the four licence tables, the four relay tables and benchmark consent. The last legacy page that read the dropped tables (`/legacy/rebates`) is a fixed not-found. Audit-log rows written before the drop stay, and the hash chain is not rewritten. Before the drop, a check confirmed that the user's Supabase account had no projects, so no hosted database held rows. Scope, tiers and prices are unchanged.

30. **14 Nov 2026 — user feedback pass after hands-on use (no chunk; user's explicit instruction).**
    - **7-day setup checklist removed from Home** (sections 8, 17, 18 and 21 still name it as a past 5A deliverable). The user judged that nobody would look at it. The worker's `checklist` command and its stored progress are kept, so nothing in the vault changes; only the Home card is gone. The "7-day checklist completion rate" metric in section 18 is retired with it.
    - **Scale's line cap is now the 2M lines in section 14.** It had been held at a provisional 1M until 2M performance was measured (ASSUMPTIONS.md). The user asked for the tier's published 2M. The section 5 timing targets at 2M stay unverified.
    - **Margin Leak Report** gets an owner's first page (headline numbers, what needs attention first with a recommended action per finding type, leak by type), then the waterfall, every finding in scope with a priority, the evidence and the method. Findings ticked on screen limit the report, and its totals, to those findings.
    - **Customer health alerts** move from Home to their own Margin tab as a grid-standard table. Home keeps the 90-day cash leak and the count of customers needing attention.
    - Grid filters show matching values as you type, with "Only" and Enter-to-apply; customer and product fields in Competitor prices suggest matching IDs.

31. **14 Nov 2026 — operator view of subscriptions (user's explicit instruction; control plane only).** The operator looks a customer up by email in the Supabase dashboard and sees their workspace, tier (Starter, Professional or Scale), whether the licence is a **pilot or paid**, its status, expiry and seats. A new column `workspace_licence.plan_type` (`pilot` or `paid`; every earlier licence is a pilot) records it. The read-only view `rebatehq_private.subscriptions` and the operator function `rebatehq_private.set_subscription(email, tier, plan_type, expiry)` live in the private schema and are closed to the app and every API role. Migration `20261114120000_operator_subscriptions.sql` is pending until CI and a user-run Restore Drill pass. No customer business data is involved: the server still holds only control-plane tables. How to use it: OPERATIONS.md, "Operator: subscriptions".
32. **15 Nov 2026 — Home and command palette redesign (user's explicit instruction, from a reference screenshot).** Home opens with "Welcome back, {name}" (the caller's own Team and roles name, else their Pricing Owner name; the role and Pricing Owner line stays under it) and a **Create new** menu (new quote, import a file, new pricing rule, each shown only to roles that can do it). Below it, two tabs list work as links: **Your drafts** (your draft quotes) and **Action required** (quotes waiting for your approval, your rejected quotes, price previews to approve, Fix Later rows, open reconciliation differences, lines without cost), newest first and grouped by day. The list is built in the page from reads each role already had (`home`, `quoteList`, `pricingState`); the only payload change is `home.displayName`, the caller's own name. The numbers card, monitor and ROI tracker follow. The command palette shows, with nothing typed, only **Recent** (up to five) and four **Suggested** actions for the role; typing still searches every screen, command, SKU and customer. Recent screens and commands are kept in this browser per workspace and user; recent SKUs and customers are vault data, so they stay in memory only and are forgotten on lock or role change. The palette's glossary command now opens the glossary in Settings, where it lives.
33. **16 Nov 2026 — interface polish (user's explicit instruction, with advice from the Fable advisor).** (1) Checkboxes and radios everywhere are a fixed 20 px square/circle in the theme accent; a shared text-input rule had been stretching them into small circles. (2) Grids and tables keep clear space from the buttons and controls around them. (3) While the vault is locked, only the unlock card shows (brand, passphrase, licence line), with the account and Sign out under it: no sidebar, search or other screens. The restore card shows only before a vault exists, since a restore into an existing vault is refused. (4) The command palette also finds every sub-tab and on-page section (for example "Purchase receipts", "Price grid", "Fix Later", "Recovery records"), from one registry (`components/local/subtabs.ts`) with the same role and tier rules as each view; every typed word must match. (5) A failed action's red notice clears when the page or tab changes, and no longer shows the warning sign twice.
34. **21 Nov 2026 — Quote Desk completion (post-review roadmap Phase 11; the user's instruction to build the roadmap in order).** (1) **Copy and revise.** Any quote the caller can open is copied into a new draft of their own for the same customer; the lines keep their items, quantities and quoted prices and are priced and checked against today's guardrails again. A submitted or approved quote is changed only by revising it into a new version, numbered after the original (`Q-2026-0001-R1`, `-R2`, ...) and pointing at it; the revision is a fresh draft that never inherits the approval, so a below-floor line needs a new one. New quote numbers do not count revisions. (2) **Validity date.** The author sets the date the quoted prices hold until (today up to a year ahead) while the quote can still be edited; a passed date reads "Expired". (3) **Customer quote PDF.** A submitted or approved quote prints as a PDF in the user's language with the workspace's company name, address, quote terms and an optional JPEG logo (at most 200 kB, kept in the vault), and the lines' items, quantities, unit prices and totals only. It is always drawn from a view without cost, whoever asks, so cost, margin, floor, target, start, book price and zone never appear; it is in the decision 16 scan. Only an Owner (the `roles` capability) edits the branding. (4) **Price list and mail-out.** One customer's book price at quantity 1 for every item exports as CSV or Excel (formula-safe, prices only); a price-increase draft from the planner exports the customers it reaches (by tier, customer, or buyers of the category in the last 365 days) as a CSV mailing list. Files are downloaded, never sent. (5) **Barcode lookup.** The item import takes an optional UPC/EAN column (`barcode`, also read from UPC, EAN and GTIN headers); Price Check, quote lines and the type-ahead find an item by its barcode, so a USB scanner works at a counter. An exact SKU always wins over a barcode. Camera scanning waits for the mobile app. Local vault **v22** adds `quotes.revision_of`, `products.barcode` and the `quote_branding` table (62 tables); no Supabase migration.
35. **22 Nov 2026 — Pulled-forward integrations (post-review roadmap Phase 15: 15.1, 15.3, 15.6, 15.7; the user confirmed "Yes, build them"; payments (Phase 12) and the mobile app (15.5) stay out by the user's instruction).** (1) **Scheduled folder pickup.** The remembered import folder (7F-2) can be checked every 15 minutes, hour, 4 hours or day, only while the app is open and unlocked and only with read permission already granted in that session (the page asks in a click; the worker cannot prompt). New files a saved recipe recognises are added to Import Studio; with "import automatically" on, a batch with nothing to decide (no rejected rows or warnings, no rebate terms or purchases, no skipped pages, within the licence, no replacement) is imported under the signed-in person's role and audited; anything else waits for review. A batch already in Import Studio is never touched, and the check does not count as activity for the auto-lock. Settings live next to the folder handle in that browser. Chrome and Edge only. An SFTP drop is not built: it needs a server to receive files, which crosses the privacy boundary and needs its own design. (2) **Claim payment tracking and the finance export.** Payments received against a submitted or approved supplier claim (date, amount up to the open balance, reference, method); part payments, days past due, paid when covered, voided never deleted, short payment shown. "Export for finance" writes customer rebate accruals by programme and sale month (accrued, booked, adjustment, liability, as in the waterfall reconciliation) and supplier claims with claimed, paid and owed, as formula-safe CSV or Excel; nothing is posted to an accounting system. (3) **Custom ERP export layout.** A column editor (header and exported field or fixed value per column; order, separator, decimal mark, date format, header row) for an ERP that is none of the six built-in layouts; the file reshapes exactly the approved rows of the generic export receipt; the landed check still reads the generic layout. (4) **Saved simulator runs (Scale).** A run's totals and a stamp of the data it replayed are saved (at most 50) and two to four are compared side by side; a run on data that changed since is marked. Local vault **v23** adds `claim_payments`, `export_layouts` and `sim_runs` (65 tables); no Supabase migration. Not built: 15.2 (an ERP connector) and 15.8 (portal, elasticity models, SAML) need a design first; 15.4 (Google or Microsoft sign-in) needs the operator's OAuth client credentials.
36. **23 Nov 2026 — Sidebar and shell redesign (user's explicit choices from a published proposal with mockups; "maybe" items not built).** (1) **Nested sidebar (N1).** Each section's sub-pages are links under it in the sidebar instead of a row of tabs above the page; only the open section expands; a section with one page for this role shows no sub-list; collapsed to icons, the open section's pages show as a flyout. The sidebar reads the same registry as the command palette (`components/local/subtabs.ts`), so the role and tier rules are written once; every existing link (`#margin-bridge`, `#vendors-ppv`, `#rebates-claims` …) and test id still works. (2) **Data Hub (D1)** is four pages: Import files (Import Studio, Playground, imported files), Fix and check (Fix Later, reconciliation, data health), Clean up items (item master cleanup, cost basis) and Customers and items; **Settings (D2)** is three: General (language and appearance, currency, quote branding, glossary), Security and storage (backup, passphrase, storage, offline copy) and Team and roles. A link to a heading opens its page first. (3) **One sidebar (A1).** The account pages (users and invitations, licence, workspace, audit log) are listed under Settings, in the vault and on the account pages, and only those the person's server role can open. (4) **Look and feel.** A breadcrumb ("Pricing › Price grid") and the page's own name head each page (V1); the invoice-line count and the licence line sit in the top bar, with products, customers and generation one click away, and a read-only licence is never hidden (V2); labels are in sentence case, not spaced capitals (V3); Net pocket on Home names the lines it covers, and the cash leak already names its window (V4; no earlier-period comparison is stored, so none is shown); sidebar rows are 34 px and sub-pages 30 px (V6); notices stack as one group under the header, each keeping its action (V7); weights are 400, 500 and 600 (V8); only colour and transform animate, briefly (V9). Left for later at the user's "maybe": group labels over sections (N2), an icon rail with a second column (N3), the Reports cards as sub-pages (R1) and compact table rows (V5). No schema, migration or worker change.
37. **22 Nov 2026 — list prices raised to value-based pricing (section 14; the user's explicit instruction; the product owner approved the figures).** List prices, billed annually, move from $299 / $599 / $999 a month to **$499 / $999 / $1,999 a month** for Starter, Professional and Scale ($5,988, $11,988 and $23,988 a year), to reflect what the product now delivers: the full leak finder and margin engine, Quote Desk with rep cost hiding, customer and supplier rebate tracking, and the Scale-only historical scenario simulator. Section 14 follows: the tier table, the pilot validation note (now $499 / $999 / $1,999, still with the user-count limits of item 28, gap 8), the value framing range ($5,988 to $23,988 a year) and the ROI anchor (Professional, $11,988 a year). The $299 / $599 / $999 figures in items 19, 24 and 28 are records of what was true then and are superseded by this item. Only the prices change: tier names, user, location, SKU and line limits, feature placement, offers and the rule against publishing competitor prices are unchanged. The licence and the app carry no prices, so there is no code, vault or migration change. A separate packaging draft, kept in the owner's private notes and not in this repository, has the same figures but is not adopted by this item; its packaging differs from this section and from what was built.
38. **24 Nov 2026 — Team sharing: decisions and design (roadmap 10.2; the product owner's decisions of 22 Nov 2026).** Item 37 is reserved for the new list prices (PR #23). (1) **D1 is option A, built on Supabase**: the Pricing Owner publishes one approved price book, and every seat on Professional and Scale receives it encrypted, with live updates, comments, tasks and an inbox. The encrypted hand-off file (option B) ships first, as release S1. (2) **The design is approved** as revised in `SHARING_DESIGN.md` (24 Nov 2026). Shared data is cut into packs, each encrypted under its own key. The Owner ticks which roles or people receive each pack. The grid and one role table (fixing audit I-1) are signed into the relay's epoch record, so the server cannot change who gets what. Encrypted chunks go to a private Supabase Storage bucket, with only metadata in the database. A content-free Realtime signal per pack tells devices to fetch, with a 60-second polling fallback. Received packs write the governed tables, tagged `shared:<pack>`, and are read-only on receiving seats. (3) **D18 keeps the cost lock.** A role without the `cost` capability (Sales Rep, Admin / IT) can never be ticked for a cost pack. The way through is to make that person a Sales Manager, which is audited and rotates keys; item 21 stands. The Sales Manager receives cost read-only, which corrects the first sharing design's section 4.3. Decision 16 also covers live updates: a change that touches only cost sends a rep's device nothing, not even the signal. A guardrail floor flagged as based on cost travels only in a cost pack. (4) **Defaults taken under the owner's standing instruction to use the recommended option**, changeable before the releases that need them: under D5, the Accountant receives cost and supplier terms read-only and keeps Reconciliation; under D6, sharing is on Professional and Scale (the relay already allows only those tiers). D17 (invoice data) and the default for showing who is viewing (off) wait for their releases. (5) **Releases.** S1: the hand-off file and local vault v24. S2: the role table, pack keys, invites and rotation, plus the one Supabase migration (CI, the user-run Restore Drill, then the lock). S3: publish and receive through Storage, and the Settings › Sharing grid. S4: live updates. S5: threads, tasks, the inbox and content-free email notices (off until an email sender exists). S6: by pilot demand. Raw invoices are never shared, and the "data never leaves your device" claim (D11) stays unused. This entry changes no code.
39. **26 Nov 2026 — Near-miss rebate tiers (the owner asked to add the important features from a competitive analysis; triage kept outside the public repo).** (1) **Customer rebate progress and supplier rebate progress** each gain three grid columns. **Extra rebate at next tier** is what reaching the next threshold adds: the accrual at the threshold less the accrual now, so a retroactive programme includes the higher rate on all spend so far. **Days left** counts the inclusive days to the period end. **Outlook** is on pace, within reach, far, top tier reached, not started, closed or not tiered. It reads on pace when the spend so far, carried straight-line over the remaining days, reaches the threshold; within reach when less than a quarter of the threshold is left; and far otherwise. A paused programme and a supplier claim that is no longer a draft read closed. An open row also says about how much a day is still needed. (2) **A line above each grid** gives how many programmes are on pace or within reach and what reaching their tiers would add: more rebate owed to customers on the customer grid, and more rebate to claim on the supplier grid, with "Show them", which filters to those two outlooks and sorts by extra rebate. (3) **The monthly and weekly report PDFs** list the ten programmes nearest a tier, customer and supplier together, by extra rebate, each saying whether the extra is owed or can be claimed. (4) **Decision 16:** the new values come only from eligible spend and the tiers, never cost or margin. Sales Reps already see customer rebate progress, and its payload stays in the payload scan; supplier progress still needs `cost`. (5) **Everything is computed in the vault worker from imported lines, and nothing is sent.** No new command, schema change or migration. Not built from the same analysis: a live ERP connector (needs the 15.2 privacy design first), buying-group rebates with several parties (needs a design), ML recommendations, and commissions, royalties and trade promotions (outside the product).

40. **3 Dec 2026 - Founder-led pilot walkthrough and supplier credit reconciliation (owner requested both).** The signed-out app offers a no-account walkthrough and downloadable fictional example before email capture. In Supplier claims, Professional and Scale can review one supplier statement in the pilot CSV/XLSX format. The vault worker checks references, currency, dates, balance and duplicates; nothing is written until a permitted user confirms a reviewed row. Confirmed credits use the existing payment ledger and audit trail, with no remote submission, server business-data storage or schema change. See docs/PILOT_WALKTHROUGH_AND_CREDITS.md.
41. **4 Dec 2026 — UI audit structure, onboarding and visual pass (the owner's instruction: "complete these first ... it should look like a professional senior UI/UX designer"; UI/UX audit of 30 Nov 2026, items S01, S06, S08 and L01–L03).** (1) **Reports (S01; the "maybe" R1 of item 36, now built).** Review packs, Leak Report, Recovery tracker, Team compliance, Audit and Benchmarks are separate sidebar pages. Benchmarks needs cost and Professional or Scale, as before. (2) **Settings and the top bar (S06).** Theme and language left the top bar. Settings › General is their full place, and the new workspace menu carries them for every role, including roles with no Settings section. The menu also holds who is signed in, the Settings and account links the role can open, and Sign out. Lock vault is an icon button. Each Settings page says whether its changes apply to this browser, this vault or the workspace. (3) **The simulator is a Pricing page (S08).** The historical scenario simulator (7E-2) moves from Vendors to Pricing, and `#vendors-sim` redirects there. Vendors is labelled "Vendors & inventory", with Supplier cost and Inventory groups; dead stock stays under it. (4) **Role-first order (L01).** A role's main section follows Home: Quotes for Sales Rep and Sales Manager, Rebates & Contracts for Accountant. Nothing else moves, and `docs/UI_TASK_TESTS.md` is the script to validate the order with real users. (5) **Recipes (L02)** are in `docs/UI_COMPONENT_RECIPES.md`. (6) **Onboarding and recovery (L03).** The create-vault screen names the sign-in email, the vault passphrase and an encrypted backup as three steps. Once the vault holds real data and no backup was ever made, Home asks for one, and a downloaded encrypted backup now counts as one. (7) **Look.** Inter is served from this origin by next/font, with cooler neutrals and the sidebar and top bar on the page tint. Desktop buttons are 40 px (44 px on touch). No schema, migration or capability change.

42. **5 Dec 2026 — Supplier claims settle by evidence (pre-pilot QA audit of 5 Dec 2026, blockers B1 and B2; the owner said "start the plan" and left the choices to Claude Code).** This refines item 35 (2), "paid when covered … short payment shown". (1) **One balance.** For every claim with a frozen amount: claimed = paid + written off + still owed. The review, the claims grid, statement matching and the finance CSV and Excel use the same formula. The finance export gains a `written_off` column. (2) **No "Mark paid".** A claim becomes paid only when payments, or payments plus an explicit **Settle the rest** write-off, cover it. A write-off records an amount, a reason code (short payment accepted, supplier deduction, dispute written off, rounding, other with a note) and who did it. (3) **One remittance, one claim.** The same reference on the same claim (ignoring case and spaces) is refused with the earlier entry shown; correct it by voiding that entry. The same reference on another claim of the same supplier is allowed as a split remittance once confirmed. Statement import keeps refusing a reference already recorded for the supplier. A retried request with the same id records nothing new. (4) **Voids** show the entry, the amount and the new open balance, and need a reason code. (5) **Claims closed before this change are not rewritten.** A paid claim the evidence does not cover shows what is still owed and a **Settlement exceptions** list names it, along with any remittance recorded twice on one claim; an audited **Reopen** with a reason code returns it to approved. Local vault **v26** adds `kind`, `reason`, `note`, `void_reason` and `void_note` to `claim_payments`; no new table and no Supabase migration. Audit entries carry reason codes, never notes.
43. **8 Dec 2026 — Inbox section and team conversation (the owner: "an inbox sharing having a separate page where anybody can mention other users through @ and the person mentioned gets the notification on their dashboard").** (1) **Inbox** becomes a sidebar section for every role that can collaborate, shown only where sharing works (sharing on, Professional or Scale), with three pages: **For you** (mentions, replies and tasks as a message feed, each with "View the record"), **Team** (a conversation about no record) and **Sharing** (the device keys, approvals and shared references, moved off Home). (2) **@ mentions by typing:** in Team, typing @ lists teammates; picking one mentions them. Discuss on records keeps its tick boxes. (3) **Notifications** are the unread count on the Inbox link and a card on Home until read, while the app is open; email notices stay off. (4) **The team conversation is sealed under the workspace key every member holds**, so Sales Reps read it; the page says not to post cost there, and cost stays in Discuss on records (SECURITY_REVIEW.md R28). No server change, no migration and no vault schema change.

44. **11 Dec 2026 — Open Playground (the owner approved the phase-wise plan and the recommended options P1–P9; this reverses the pre-pilot readiness note of 8 Dec that a no-account Playground should wait).** A distributor owner can try RebateHQ from the website with no sign-in, no licence and no passphrase. (1) **Where (P1, P9).** The Playground has its own address, `try.rebatehq.app`, served as a static build from Cloudflare Pages, apart from the app's host, cookies, storage, offline copy and environment variables. Its security policy lets the page talk only to its own origin. (2) **Demo mode.** It is the real app's vault worker in a demo mode: the database lives in memory only, nothing is saved, and there is no create, unlock, backup, passphrase or sign-out. The worker allows demo mode only on an origin on a build-time allow-list, so `app.rebatehq.app` can never enter it. A built-in demo entitlement shows the **Scale** plan (P2), with a plan badge on Professional and Scale features. It is not a signed licence and is never accepted for a real vault. The worker refuses ERP and custom exports (a 20-row watermarked preview is shown), sharing and the relay, benchmarks, the hand-off file, backups, folder pickup, licence calls and every server call. Every PDF is watermarked as a sample. (3) **Price (P5).** A bar on every screen says it is sample data, which plan each feature needs and the item 37 list price, labelled "List price, billed annually. Pilot terms are separate.", with **Request a pilot**. The unconfirmed packaging draft in the owner's notes is not used. (4) **The owner's own file (later phase).** One invoice export is read in the tab up to the existing import limits (P3). A larger file is checked on its most recent months, and the screen names the dates covered. Columns are matched automatically, and a check screen appears only for a missing or doubtful required column. Results separate **definite losses** (below cost, freight not billed back) from **worth reviewing** (price differences a contract may explain), and every amount links to its invoice lines. The drop zone says only what the browser gate proves (P4): "Your file is read by this browser tab. RebateHQ's servers never receive it." The wider "data never leaves your device" claim stays the owner's decision D11. (5) **No analytics** run on the Playground (P6). A pilot request started from an audit carries no dollar amounts unless the owner types them (P7). (6) **Isolation.** Nothing from the Playground reaches a real workspace except, later, a column recipe file that holds header names and field choices only. No Supabase migration, no vault schema change and no change to how real vaults are licensed or saved.
45. **14 Dec 2026 — Team chat retired (the owner: "complete remove the chat features from it ... quote approvals and approval inbox keep them for now"; companies use their own chat tools, and the encryption and key handling chat needed made sharing too complicated).** This reverses item 43 and the threads, tasks and inbox parts of team sharing S5a and S5b. (1) **Removed:** Inbox › Team (the team conversation, @mentions, tasks and profile photos), Inbox › For you (mentions, replies and tasks), the Discuss buttons on Data Hub customers and items, quotes, leak findings and supplier claims, the Threads and tasks tab in the shared inbox, the unread badge on the Inbox link, the Home inbox card, the Playground's sample team, and the worker commands `threadList`, `inboxState`, `inboxSeen`, `activityFeed`, `relayThreadOpen`, `relayThreadReply`, `relayThreadStatus`, `relayThreadTask` and `relayProfile`. (2) **Kept:** Quotes › Approval inbox; Inbox › Sharing, with device keys, shared references, approval requests and decisions, and the comments on a shared reference (part of its approval, 7A); data pack publishing and receiving; the hand-off file. Inbox now holds only Sharing and is hidden in the open Playground; `#inbox-team` and `#inbox-for-you` redirect to `#inbox-sharing`. (3) **Older logs:** relay logs that already hold thread events keep them as `thread` content, which still parses, is skipped by the fold and is never counted as rejected, so those workspaces sync with no conflict (`tests/relay-chat-retired.test.ts`); a vault saved by the older app (thread checkpoint, opened bodies, inbox position) still loads and compacts. (4) No server change, migration or vault schema change. SECURITY_REVIEW.md R28 is closed. Relay gate: 18 checks (`chatRetiredUi` replaces `threadsUi` and `inboxTeamUi`).
46. **15 Dec 2026 — Simple sharing, part 1: one place for each thing (the owner: "the above plan looks good"; plan in `docs/SIMPLE_SHARING_PLAN.md`).** Sharing means two things only: the Pricing Owner's price book reaches everyone else's vault, and a below-floor quote reaches an approver on another device. (1) **Approvals in Quotes:** a rep sends a pending quote for approval from the quote itself, picking one Pricing Owner, plus a second-level manager when the total needs two levels; `quoteShare` shares the reference (quote number and price total, never cost) and requests the approval in one step. The approver decides in Quotes › Approval inbox under "Sent to you from other devices" (new commands `quoteRelayInbox`, a rep-safe read in the decision 16 lists, and `quoteRelayDecide`, which needs `quoteApprove`); the rep's "Check for a decision" applies it, as before. (2) **Settings › Sharing** (`#settings-sharing`) replaces Inbox › Sharing: this device's set-up, joining with the Owner's code, the device codes, Publish new keys, status, sync and the packs held, as a card on the page. Anyone who can share opens Settings for it while sharing is on; people who do not manage the workspace see only General and Sharing there. (3) **Removed:** the Inbox section, "Share a reference", and the comments and mentions on shared references (the worker command `relayComment`). `relayShare` stays inside the worker for `quoteShare`. Comment events and non-quote references already in relay logs still parse and fold; old non-quote references no longer show anywhere. `#inbox`, `#inbox-sharing`, `#inbox-team` and `#inbox-for-you` open Settings › Sharing. (4) **Kept:** the encryption, the signed grid, pack keys, the cost lock, read-only receiving seats, live updates, and the hand-off file (Settings › Team › Send a one-off copy). No server change, migration or vault schema change. Relay gate: 18 checks; approvals now go through real quotes (`referencesRemoved` replaces `commentMentionInbox`). Part 2 (automatic joining with one Approve, an Owner setting in the signed grid to require the device code check, off by default, and automatic publishing) is not built yet.
47. **15 Dec 2026 — Simple sharing, part 2a: automatic publishing (plan approved by the owner the same day, `docs/SIMPLE_SHARING_PLAN.md`).** On a publisher's device (Owner, Pricing Owner or named Pricing Owner under the signed grid), a write to data a shared pack carries (every command `lib/sharing/governed.ts` lists as governed, and the folder pickup's own import) schedules a publish. It goes out on the worker's 60-second tick about a minute after the last such change, and at least five minutes after the previous automatic publish, while the app is open and unlocked. Only packs that changed are sent, as deltas or snapshots by the existing S4b rules; an automatic publish with nothing changed sends nothing (Publish now still sends a fresh full copy then). The five-minute spacing is there because a workspace's published data is capped at 256 MB over its life and compaction is not built. A change made just before the vault locks is not lost: it goes out with the next change or Publish now. No server change, migration or vault schema change. Relay gate: the live-update step now publishes with no button pressed, and Publish now is checked separately. Part 2b (automatic joining with one Approve, and the Owner's "require a device code check" setting in the signed grid) follows.
48. **15 Dec 2026 — Simple sharing, part 2b: joining with one Approve (plan approved by the owner the same day, `docs/SIMPLE_SHARING_PLAN.md`; the owner chose "keep a option or a toggle feature for code comparison as a required step").** (1) **Set-up and joining:** with sharing on, a device sets up its own sharing key when its vault opens (new worker command `relayAuto`, called by the page only while the server has sharing on), and joins by itself once the latest key publication carries it. It trusts the key of a workspace Owner the server lists and walks the signed chain from that Owner's newest root, as with a typed code. (2) **Key renewal:** a grid Owner's device, while open and unlocked, notices new or removed devices within a minute and publishes new keys by itself (at least five minutes apart, with back-off after a failure), signing the last signed grid with people new to the roster as Sales Reps. The Owner's pending draft is neither signed nor cleared; it is moved onto the new grid. A key publication of its own that never reached the server is dropped so it cannot block the screen. (3) **The Owner's setting "Require a device code check before a new device receives keys"** is off by default. It is an optional field in the signed grid (`requireCode`, in `gridBody` only when on, so existing grids keep their signed bytes), set on the Start card or in Settings › Team › Who receives what, and published with new keys. When on, nothing joins or gets keys by itself except removals; devices are confirmed by code as before. A Pricing Owner's rotation cannot drop it. (4) The one manual step left is the Owner's Approve in Users and invitations, which the server already requires for every relay call. This reverses review R2 flaw 3.2 by default; SECURITY_REVIEW.md R29 records the trade-off (the setting protects which devices get keys, never a joiner). No server change, migration or vault schema change. Relay gate: still 18 checks; `autoJoinWithoutCodes` replaces `verifiedFingerprintJoin`, and the rep's device opens after sharing started and is keyed by the Owner's device with nobody pressing anything.
49. **15 Dec 2026 — Stress test plan, Phase 0 (the owner's instruction to follow the 15 Dec 2026 stress test and fix plan phase by phase).** (1) **Automatic joining is opt-in (F3), changing item 48 (3):** the signed grid carries the Owner's choice explicitly, `autoJoin` for automatic joining or `requireCode` for the device code check (never both; in `gridBody` when present). A grid with neither, which is every grid signed before item 48 and every one signed by its default, keeps the code check, so existing workspaces did not switch to automatic joining without the Owner deciding. New grids always carry one of the two: the Start card's choice, then the Owner's in Settings › Team › Who receives what. A grid with no choice is renewed with `requireCode` written out, which builds from item 48 also read as the check. Settings › Sharing tells an Owner which mode is on and links to where it is changed. SECURITY_REVIEW.md R29 is updated. (2) **Remove a member, cancel an invitation (F2):** in Account › Users and invitations an Owner removes a member after a confirm step (the membership is suspended, which ends their sign-in to the workspace, their API access and their relay directory entry at once; their devices are revoked; their seat is released unless a team-sharing device key holds it), restores a removed member (same role, a seat taken again, devices approved again by the Owner), and cancels a pending invitation (its link stops working and it no longer counts against seats). Each is audited (`membership.removed`, `membership.restored`, `invite.revoked`). A new invitation to a removed person is refused with a pointer to Restore access. No migration. (3) **Import errors in view (F5, F6):** a refused Review, Import or Playground check shows its error beside the button, with focus, instead of only at the top of the page; a file with a header and no data rows says so at mapping and at review. (4) **The Playground keeps its sample (F7):** a refused own-file check puts the sample back in the tab (new worker command `demoRestore`, demo workers only) and keeps the person's file staged for another try. (5) **Legal links (F1, part):** the pilot request form links the privacy notice and pilot terms on rebatehq.app. Publishing the text of the terms, privacy notice and pilot terms stays the owner's. No vault schema or Supabase change.
50. **15 Dec 2026 — Stress test plan, Phase 1 (the owner's instruction to continue the plan phase by phase and merge each phase once its CI passes).** (1) **The Playground checks a file's valid rows (F4):** when a file is refused for bad rows and some rows are valid, "Check the N valid rows and leave the M others out" checks those rows alone; the result says how many of the rows read were checked and left out, and the rows left out can be downloaded. Import Studio already loaded valid rows after an acknowledgement, with the rest in Fix Later; it is unchanged. (2) **Currency refusals name what they found (F8):** a row in another currency names the row, the value and the column (an empty cell and a code the cent-based engine cannot convert, such as JPY, each have their own message), and the mapping screens say which column each row's currency is read from. A mixed-currency file is still refused as a whole, as PR 120 decided, so no row is converted at the wrong rate; zero- and three-decimal currencies stay in Phase 3. (3) **The spreadsheet library is vendored (F9):** `xlsx` 0.20.3 installs from `vendor/npm/xlsx-0.20.3.tgz`, byte-identical to the cdn.sheetjs.com copy (same sha512), so installs no longer depend on that site. (4) **Pilot rehearsals (F11):** `docs/PILOT_REHEARSALS.md` is the owner's sheet for the four checks that need real devices or a person (real invitation email, restore on a second laptop, 2M lines on a 16 GB laptop, a screen reader pass); none has been run. (5) **Unreviewed languages are labelled (F12):** Spanish, French and Canadian French are offered as drafts in the language picker, in their own language, with a note while one is in use; the marketing site already shows a note on every page in those languages. (6) **The relay set-up card exposes its decision (F19):** a hidden marker (`relay-onboarding-state`: pending, shown or hidden) replaces the vault gate's fixed sleep. No vault schema or Supabase change.
51. **15 Dec 2026 — Stress test plan, Phase 2 (the owner's instruction to continue the plan phase by phase and merge each phase once its CI passes).** (1) **Compaction of shared data (F10):** after a publisher's device sends a snapshot of a pack, the pack's older versions are removed on the server, so the workspace's lifetime pack limits (200,000 versions, 256 MB of version manifests) count only what devices can still use. The new migration `20261216120000_stress_f10_pack_compaction.sql` adds `public.relay_pack_compact`: only a publisher under the latest signed grid whose device holds the pack may call it, the kept version must be a snapshot of the latest epoch, and each compaction writes one metadata-only audit row. A device whose last applied version was removed starts again from the snapshot; a delta after a gap is refused. The chunks of removed versions stay unreadable in Storage until the operator runs `scripts/purge-compacted-pack-chunks.ts`. The migration is **pending** until CI and a user-run Restore Drill pass, and is applied to staging and production by the owner; until then the app compacts nothing. (2) **Import polish (F13 to F17):** a PDF, workbook, archive or image renamed to .csv or .txt is refused by its format instead of showing binary text as columns; "× quantity", "% of list" and "share of list" are offered only for number columns; withdrawn currencies (HRK, CUC, SLL, ZWL, ANG) and the non-cash "X" units (XDR, XSU and others) are no longer offered, while a workspace already set to one keeps working; abbreviated headers such as Inv #, Inv Dt, Ext Amt, Disc and Frt map on their own; notices and field errors render worker messages, so no hidden characters reach the screen or the clipboard. (3) **Tests and documentation (F18, F20):** the two money-path tests that read source text now test behaviour; the two quote tests that mock `crypto.randomUUID` have a time limit (the reported hang did not reproduce on Node 22 or 24); the README names Vercel and the current addresses; `.github/pull_request_template.md` gives every pull request a description. No vault schema change.
52. **16 Dec 2026 — QA retest, Phase 2: import fixes (the owner's instruction to work through the QA retest of that date in phases, merging each once its CI passes).** (1) **Rows in another currency (F8):** a row whose currency column is blank, unsupported or another currency is left out with its own reason and goes to Fix Later; the other rows load, and the open Playground offers to check the valid rows. Only a file with no row in its chosen currency is refused whole. (2) **Range warnings (N8):** the review warns, with a count, about sales rows dated more than 20 years back or more than a year ahead and lines with an amount of 100 million or more; the rows still load, and a folder pickup with a warning waits for review. (3) **Money columns (N2):** "× quantity", "% of list" and "share of list" are offered only for number columns whose heading is not an ID, date, quantity or line number. (4) **Short line headings (N6):** Ln, Ln #, Line Nbr, Seq No and similar map to the line number. No vault schema, migration or licence change.
53. **17 Dec 2026 — Stress test of 17 Dec 2026, Phase 0b (the owner's instruction to start the next phase once the deploy smoke test passed).** (1) **Quotes below cost (S2):** a quote line priced below the item's cost needs an exception reason and the Pricing Owner's approval on submit, whether or not a guardrail is set, when the person pricing it can see cost. A person who cannot see cost (a Sales Rep) is never judged on cost, so that trying prices cannot reveal it (decision 16); for them a line with no guardrail needs approval when it is below the book price or has no book price. With a guardrail, the floor decides for them as before. A red line that is not below its floor reads "Red: needs approval". (2) **Errors in view (S6):** a refused guardrail, Price Check, quote line change, submit or decision, and a refused supplier payment or write-off, are shown beside the button that caused them, with focus, instead of at the top of the page. A new Price Check clears the earlier result. (3) **The mapping check (S7):** "Check my file" in the open Playground no longer ticks "I checked this mapping" for the person; it asks them to tick it first. No vault schema, migration or licence change.
54. **22 Dec 2026 — The vault stays unlocked in Settings, and the Owner sets the automatic lock (sharing and sync programme of 21 Dec 2026, PR 1.1; the owner: "I don't want it to ask password whenever I go into some settings menu").** (1) **Moving around never locks:** the workspace menu's account links no longer reload the page; browser Back and Forward between an account page and the vault show the right page instead of leaving the old one on screen; and activity on the Users, Licence, Workspace and Audit pages counts as activity for the idle lock. A real page load, closing the tab, Lock vault, sign-out and the idle time still lock. (2) **Automatic lock time:** the workspace Owner chooses 5, 10, 30 or 60 minutes in Settings › Change passphrase. The standard time moves from 10 to **30 minutes** (owner decision D5, default used until answered) and no choice exceeds an hour. It is stored in the encrypted vault (local vault v27, table `workspace_prefs`) and, with sharing on, carried in the Owner-signed grid (`idleMinutes`, only when it is not the standard time), so the server can neither set nor lengthen it. No server migration. SECURITY_REVIEW.md R31.
55. **22 Dec 2026 — A role change is one confirm, and the invited role travels with the invitation (sharing and sync programme, PR 1.2).** (1) **One confirm:** an Owner picks a role in Team and roles (or saves Who receives what) and confirms once. The vault keeps the change, the workspace access that goes with the role changes in the same step, and the new access goes out seconds later while the Owner's window is open. Drafts and "publish new keys" are gone from these two pages. Quick changes go out together. (2) **Honest waiting:** until a change is in force the page says so and why (on its way, a new computer waits for its code, workspace access too low, no connection), and keeps trying. (3) **Invited role:** the role chosen on an invitation is stored as a label on the server instead of in one browser. It grants nothing there. A person joins with it when it has no cost (Sales Rep, Admin / IT). **A role with cost is never taken from the server's label:** the person joins as a Sales Rep and the Owner confirms the role with one click, until the Approve button of PR 1.5 shows the role and confirms both. (4) **Lowered roles lose data:** a vault that no longer receives cost deletes the cost the team had sent it; cost its own user imported stays, hidden by the role. (5) Naming a Pricing Owner on a shared workspace is now part of what is signed, so a later sync no longer undoes it. Needs a Supabase migration for the labels; without it the app works as before. SECURITY_REVIEW.md R32.
56. **22 Dec 2026 — One table of what each role gets, and previewing a role is for Owners (sharing and sync programme, PR 1.3).** (1) What each of the seven roles receives, opens and may do is worked out in one place (`lib/roles/matrix.ts`) from the rules the app enforces, and a test compares it with a table written out by hand. No right changes. (2) Previewing the app as another role, which already covered all seven, is now offered to an Owner only and refused for anyone else; the banner says it once. A preview still only removes: an Owner who is not the named Pricing Owner does not see that role's price approval in a preview.
57. **22 Dec 2026 — Edits send themselves; no publish or key button anywhere (sharing and sync programme, PR 1.4).** (1) On a publisher's device an edit to prices, items, customers or guardrails goes to the team five seconds after the last edit, with sends at least 15 seconds apart (one and five minutes before, items 47 and 48). On a very large vault a send may take at most a quarter of the time, so the gap grows. (2) An edit still waiting when the page is hidden or the vault locks is sent then; one that did not get out is found and sent after the next unlock. (3) Publish now and Publish new keys are gone from every screen, and no message asks anyone to press them. Two buttons remain until PR 1.5: starting sharing, and letting in a new device when the Owner checks device codes. (4) A shared copy that arrives damaged is not used: the device asks for a fresh one by itself and the page says who it is coming from. (5) A full copy now goes out after 500 small updates, was 50.
58. **22 Dec 2026 — Joining a team is one step on each side (sharing and sync programme, PR 1.5).** (1) An invited person gives their name and a vault passphrase and is done; their computer registers itself, and the screen says which Owner it waits for. A computer that waits may set up its own empty vault and register its public key, and nothing else. (2) The Owner sees **Needs you** on Home: the person, the role from the invitation (which can be changed there) and Approve or Decline. One Approve writes down the role, approves the computer, signs the team list with keys for that role and sends the data. It can be interrupted anywhere and finishes with the chosen role. (3) If sharing has not started, that Approve starts it with automatic joining, and the card says so. This is the Owner's own choice at that moment, so item 49 still holds: no existing workspace changes by itself. (4) With the optional device code check on, the Owner types the code their colleague reads out, and the colleague types the Owner's; neither screen shows the code it asks for. (5) A second computer of the same person uses the same card; declining it removes only that computer, while declining a new person also removes their place in the workspace. (6) The Owners get one email a day at most for each person who waits, with a name, the workspace's name and a link. (7) While sharing is on, Account › Licence sends the Owner to Home for a colleague's computer; an Owner's own new computer is still approved there. (8) A name people choose is stored on the server beside their membership and shown to their team instead of their email. Only Owners can let people in. The recovery-code step for new people comes with PR 2.3.
59. **22 Dec 2026 — One account per email, one workspace per account (sharing and sync programme, PR 2.1).** (1) An account belongs to one live workspace at a time, and the database holds the rule (migration `20261224120000_one_workspace.sql`): creating a second workspace, accepting an invitation to another, and bringing back a deleted workspace are refused, also when requests arrive at the same moment. A deleted workspace does not count. (2) A person invited while in another workspace reads, after signing in, that their exact address already belongs to one and what to do; the invitation stays open. This is shown to them and never to the person inviting, so an invitation cannot be used to find out who uses RebateHQ. (3) **Restore access sends an invitation**, changing item 49: a removed person comes back when they accept, not when an Owner decides alone. Otherwise a former employer could keep them out of any other workspace, or learn that they are in one. (4) One account per email address in any mix of capitals (Supabase Auth lower-cases it; now covered by a test). Plus-addresses and Gmail dots stay separate accounts (decision D3).
60. **22 Dec 2026 — Sign-in that works across devices (sharing and sync programme, PR 2.2).** (1) The sign-in email carries a 6-digit code and a link that works on any device, so a person can read it on their phone and sign in on their laptop. There is still no password. The answer to a wrong code never says whether an address has an account. (2) Sign out now signs out of this browser; **Sign out of all devices**, in the workspace menu and on the unlock screen, signs out everywhere (until now every sign-out was everywhere, which nobody was told). It moves to the Team and sharing page when Phase 5 builds that page. (3) The header shows the email, the workspace and the role. (4) A browser stays signed in for 30 days; an operator may choose 1 to 90 (`AUTH_SESSION_DAYS`).
61. **22 Dec 2026 — A recovery code with every new vault (sharing and sync programme, PR 2.3).** (1) Creating a vault shows its recovery code once, with Download, Print and Copy, and asks for its last four characters; without them no vault is made, and the engine itself refuses. (2) A vault without an active code (an older one, or one whose passphrase was changed or recovered, which retires the code) shows a card on Home for everyone, not only for people who manage the workspace, and a mark beside Change passphrase in Settings. (3) "Forgot your passphrase?" says plainly that without the code and the passphrase nobody can open the vault. Workspace recovery (decision D1) stays unbuilt.
62. **22 Dec 2026 — Open screens follow a colleague's change (sharing and sync programme, PR 3.1).** (1) When a shared change arrives, the open Pricing and Quotes pages read it by themselves, as Data Hub already did; typing is not interrupted, and a Price Check answer on the screen shows the new price and the one it replaced. (2) A short notice says what was updated and by whom, with the prices that changed; cost is never named to a role without it. (3) The change list is on the page itself: its old link led to a page only Owners can open.
63. **22 Dec 2026 — An open quote is never re-priced or sent on old limits without the author (sharing and sync programme, PR 3.2).** (1) When a book price, or a target or floor, changes after a draft or rejected quote was last saved, or a line newly needs approval, the quote says which lines and offers two answers. Update lines moves the lines that stood at the old book price to today's; Keep my prices moves nothing. Prices the author set stay in both, and typed values are not lost. (2) Both check every line against today's floor. Until the author answers, the worker refuses to submit the quote or save other line changes; before this, a quote saved before a floor rose could be sent on the old one. Removing a line needs no answer. (3) A Sales Rep is never told that a cost, or a floor worked out from cost, moved (decision 16). Pending quotes are unchanged: a person already reviews them.
64. **22 Dec 2026 — A rep's good price needs no approval (sharing and sync programme, PR 3.2b; the owner's decision).** Since 19 Dec 2026 a quote line whose item has no cost needs approval. A Sales Rep's computer is never sent costs, so with sharing on every line of a rep's quote needed it, at any price. The shared item list now says, for each item, whether the team has a cost: yes or no, never the amount. For a person without the cost capability a cost counts as missing only when the answer is no. Prices below the floor, prices below book with no guardrail, and items with no cost at all still need approval. A rep is still not told when a price is below cost but above the floor (decision 16): floors have to cover that. People who may see costs are checked as before.
65. **22 Dec 2026 — Sharing says how it is doing (sharing and sync programme, PR 3.3).** Settings › Sharing shows whether changes arrive live or are checked every minute, and the last update received: what it was, when, and from whom (cost is not named to a role without it). The app also measures how long changes take: from an edit until it is sent, and from the server receiving a change until it is in the other vault. These are numbers in the open app's memory, never stored in the vault or sent. An Owner or Admin can save their count, median and p95 in the diagnostics file, which still holds no names, items or prices.
66. **23 Dec 2026 — The team is told when nobody who sends has RebateHQ open (sharing and sync programme, PR 3.4).** Changes arrive only while a computer that sends them is open. When none is, the shared pages say who the last update came from, when it was sent, and that new changes arrive when that person opens RebateHQ. SHARING_DESIGN.md keeps "who's viewing" off because it tells the server who is online, so the server learns less than that: one yes per workspace, under a one-way hash in the rate limiter's store, that runs out in under three minutes. No person, no computer, no history and no database row. When the store cannot answer, the page says nothing.
67. **23 Dec 2026 — Several people can edit the team's data, and the last edit wins (sharing and sync programme, PR 3.5; the owner's decision).** Owners and Pricing Owners used to send their own data without ever receiving. A new Pricing Owner's empty vault could wipe the team's prices, and an Owner's older copy could undo a colleague's price. Now everyone who sends also receives, always before sending. What is sent is the team's copy with this person's own edits in it, never whatever their vault happens to hold. When two people change the same value the later edit stands, by when it was typed and on the server's clock, and nobody is asked. Two different fields of one row both keep their change, unless the result would break a rule (a floor above its target); then the later edit's row stands. A change history shows who, when, the old value and the new one, with the value that did not stay, and a person who may make the edit can put an older value back. The person whose value was replaced gets a short notice. Rows that disappear from a vault without anyone deleting them stop that list and ask. Edit times, names and history travel encrypted like the data; cost history reaches only roles that may see cost. A tab opened before this version can neither send nor read shared data until it is reloaded. Local vault schema v29.
68. **23 Dec 2026 — The server side of one vault on a person's own computers (sharing and sync programme, PR 4.1; owner decision D7).** Nothing uses it yet, and it stays off until it has been rehearsed. A person's vault, already encrypted on their computer, can be kept as an encrypted copy so that their next computer can open it with the same passphrase. The copy is wrapped once more under a key of which the server holds a half that it gives only to that person's own approved computers. Neither half opens anything without the passphrase or the recovery code. Professional keeps up to 1 GiB for each person and Scale 2 GiB; Starter has no cloud copy. The newest three copies are kept, fewer when they are large. Two computers can never overwrite each other's copy: the second is told that a newer one exists. A computer that is removed never learns the key of a later copy and can delete nothing. When a person is removed from the workspace, their copy cannot be opened from that moment. The Owner has to allow cloud copies for the workspace.
69. **23 Dec 2026 — A vault goes to its owner's cloud copy by itself (sharing and sync programme, PR 4.3; owner decision D7).** Off: no screen can turn it on yet. When it is on, the vault worker sends the encrypted vault two quiet minutes after the person's last change, ten minutes at most, and at once when the vault is locked or the page is hidden. Only the person's own changes count; what arrives from the team does not, or two idle computers would keep overtaking each other. Nobody waits for an upload: work, saving and locking go on, and it continues after the lock with the encrypted file alone. A dropped connection resumes where it was. A computer never sends over a newer copy, or over one it does not know. A vault under an old passphrase never becomes the newest copy after the passphrase was changed. When the disk is full the person's save goes before the upload, and the newest saved vault is never deleted to make room.
70. **24 Dec 2026 — An Owner's encrypted backup works as a recovery kit (sharing and sync programme, PR 4.4a).** The app told an Owner with one computer to keep a backup for the case that it is lost, but on a new computer that backup gave back only the data: the new computer could not add people or renew the team's keys. Now the vault takes over. The old computer's key, which is in the backup, is used once to let the new computer in and is then deleted. The lost computer has to be removed after that, not before; the notice in Settings says so.
71. **24 Dec 2026 — A new computer opens the person's own cloud copy (sharing and sync programme, PR 4.4; switched off).** Where cloud copies are on, an approved computer without a vault offers the copy, with its size and when it was saved, before it offers to set up an empty one. The download goes on after a lost connection or a reload. It opens with the passphrase, or with the recovery code and a new passphrase. A computer that waits for approval says that the vault will be offered here. With the device code check on, a colleague's other computer can be approved before it has a vault; the team's keys still wait for its code.
72. **24 Dec 2026 — One computer writes at a time (sharing and sync programme, PR 4.5; switched off).** A person who keeps a cloud copy can work on two computers in turn. A computer whose vault is not the newest copy says so on every page and on the locked screen, shows everything, and refuses the person's own changes until it has the newer copy; what the team sends still arrives. The newer copy is downloaded while the vault stays open and then takes its place, without asking for the passphrase unless it was changed on the other computer. Nothing is merged and nothing is lost in silence: changes that were never sent are saved as an encrypted file first, and the person confirms that. If the newest copy is damaged, the person can go on with this computer's vault by typing a word. Each computer keeps its own key in the team. Copies switched off or deleted lift the rule. No migration and no vault schema change.
73. **24 Dec 2026 — Settings for the cloud copy, and the Owner’s permission (sharing and sync programme, PR 4.6; switched off).** Three yeses are needed, and each alone stops it: the server’s switch, which stays off, the workspace Owner’s, and the person’s own on that computer. The Owner’s is part of the signed team list, and every computer checks it in the list it verified itself; a workspace that shares nothing has no list, and there only an Owner may keep a copy. Settings has a page Cloud copy for every role: whether it is on, whether everything is saved, when the newest copy was saved and how large it is, Save now, and Delete my cloud copy with a typed word. Turning off and deleting also work with a read-only licence, on Starter and after the Owner took the permission back. A deleted copy comes back only where the person asks for a new one. After a new passphrase or recovery code the earlier copies are deleted as soon as the new one is there, and neither can be changed while another computer has a newer copy. A copy that has stopped says so on every page. The privacy note and two import texts no longer say that data is kept only in this browser. No migration and no vault schema change.
74. **24 Dec 2026 — Signing out can take the vault along (sharing and sync programme, PR 4.7).** Where this computer keeps a vault, Sign out asks "Also remove this vault from this computer". The box is ticked by itself only when the server has just confirmed that the person’s cloud copy is this very vault and can be opened by them, and nothing waits for the team; with copies switched off, as now, it is there and never ticked. What is unsent is sent first. In every other case the vault stays unless the person types the name of their workspace. Nobody is signed out before the vault is gone. With the vault go the saved licence and the remembered folders; downloaded files stay. The computer stays approved when the cloud copy holds the vault, because its sharing key is in there; otherwise that key is lost and an Owner approves the computer again. On an account page opened by itself no vault can run, so the page sends the person to the vault page. No migration and no vault schema change.
75. **24 Dec 2026 — People are invited and removed on the People page (sharing and sync programme, PR 5.1a).** An Owner invites someone with one of the six roles, sends an invitation again, cancels it, changes a role and removes a person in Settings › Team and roles, without leaving the vault. Until now the first, second, third and last of these needed the account pages, which stay for seats, the audit and a locked vault. The list is asked for again while the page is open, so an accepted invitation shows by itself, and the page says so when it could not be checked. There is one Remove: it takes the person out of the workspace, after a question that says what stays with them. The server shuts them out first, and the Owner’s computer then makes new keys for everyone else at once instead of at the next round. If that has to wait, the page says for what. The old Remove, which only took the role away, is gone where there is a workspace; Sales Rep does the same. No migration and no new server route.
76. **24 Dec 2026 — One Team and sharing page (sharing and sync programme, PR 5.1b).** Settings › Team and sharing takes the place of Team and roles, Sharing and Who receives what. From top to bottom: how many people and computers there are and whether sharing is live; who waits for approval; the people; who receives what; sharing on this computer; safety (the code for new computers, the automatic lock, signing out of all one’s own computers); and the change history. The table and the history are closed at first, and so are codes and technical details, which now stand under Details for support. A new computer’s code that is still to be typed stays in the open, because it is work to do. The old addresses open the matching part. People without this page, Sales Reps and Sales Managers, keep Settings › Sharing. For the team this replaces the rule of 11 December of one card per page. The People list shows how many computers each person has instead of their workspace access, which follows the role. When each person last synced is not shown: the server does not know it, and it would need a database change. No migration.
77. **24 Dec 2026 — Who sees what (sharing and sync programme, PR 5.2).** Settings › Team and sharing shows, in plain words, what each of the seven roles sees: prices, customers, cost and margin, supplier terms and rebates, leak and margin results, quotes and reports. A cell says Yes, Read only (and names what is left out), Off (an Owner can turn it on), Never, or Not shared yet. The table is worked out from the rules the app enforces and from the settings in force in this workspace, not written by hand; people who receive more than their role are named under it. It can be saved as a PDF in the user’s language, which holds roles, names and settings only. The ticks an Owner changes stand below it as Change what each role receives. No migration.
78. **24 Dec 2026 — Plain words (sharing and sync programme, PR 5.3).** Normal screens and messages no longer say pack, publish, rotate, fingerprint, key or signed grid. A pack is a data set; keys are access; a fingerprint is a code. Two texts for support staff stay, inside the closed technical details. A test holds this for English, Spanish and French. Reports keep their names, the review pack and the audit pack, and benchmarks still speak of published figures, because those are published. The card that offers sharing said that prices, costs and invoices are never sent; that was written before prices could be shared and is corrected: prices, customers and cost are sent encrypted and by role, and invoice lines are not part of sharing. No migration.
79. **24 Dec 2026 — When prices last changed (sharing and sync programme, PR 5.4).** Pricing and Quotes, Price Check included, say “Prices updated 3 minutes ago by Priya”, on the computer that changed the price as well (“by you”). It is the last change of a book price, a contract price or a price limit, taken from the change history of the team’s data. It is not the time a copy arrived or was sent: renewed access sends every price again, and then nothing has changed. After a week the date stands there. Without sharing there is no label. No migration.
80. **24 Dec 2026 — The encrypted file is a part of the team page (sharing and sync programme, PR 5.5; item 38).** “Share with a colleague” was a page of its own beside Team and sharing, which made it look like the way to share. It is now “Share with a file”, a closed part after Safety on the same page, for someone who is not on live sharing. Its old address opens it there. Who may make and who may receive such a file has not changed. No migration.
81. **25 Dec 2026 — Leak and margin results of the team (sharing and sync programme, PR 6.1; decision D17, option 2).** An Accountant, a Sales Manager and a Pricing Manager see the leak total, the 90-day total, the margin waterfall and the findings of the person who imported the sales, to the cent, with that person’s name and the dates, without importing anything. Invoice lines are not shared, and a Sales Rep and Admin / IT never receive the results. It is one whole copy by one person: the results of two people are never added together, and a second person with sales of their own replaces the first one’s only by choosing “Show mine instead”. The copy goes out by itself when the app has not been used for 20 seconds after a change. It is kept apart from the person’s own findings, recovery log, checks and reports. Local vault v30 (one table); no Supabase migration.
82. **25 Dec 2026 — Supplier claims and rebate agreements of the team, to read (sharing and sync programme, PR 6.2; decision D5).** An Accountant, and a Pricing Manager, see the supplier claims of the person who keeps them without importing anything: what is owed, the days past due on their own day, the terms and tiers, and every payment and write-off. A Sales Manager sees them when the Owner ticks “Supplier terms, rebates and claims”; a Sales Rep and Admin / IT never can. They are to read: only the person who keeps the claims records a payment, because the rules against recording a remittance twice look into one vault. A recorded payment reaches the others as fast as a price. Purchase receipts, file names and notes are not shared. Two people’s claims are never joined. No migration and no vault schema change.
83. **25 Dec 2026 — Shared documents (sharing and sync programme, PR 6.3).** A person who sends to the team can share a leak report, a review pack, a weekly digest or a quote as a PDF, with a button that first says who will receive it; nothing is shared by itself. Everybody finds them under Reports › Shared documents. Whoever shared a document, or an Owner, can take it back. A report is locked a second time with the keys for cost, leak results and contract prices together, so somebody who does not receive all three, and always a Sales Rep and Admin / IT, can neither open it nor learn that it is there; which kinds show cost is fixed in the app and never chosen by the person. The shared Leak Report leaves out invoice numbers, invoice lines and source file names (decision D17); the shared review pack and digest leave out supplier claims and rebate agreements, which are shared on their own. At most 2 MB for a document, 10 MB and 60 documents for a team. By the plan’s table an Accountant receives documents only when the Owner ticks it. Local vault **v31 / 73 tables** (`shared_documents`); no Supabase migration.
84. **25 Dec 2026 — Close month (sharing and sync programme, PR 6.4).** After the monthly check on Review packs, the person whose results the team sees can close a finished month. Its leak totals by rule, its margin and its ten largest findings are frozen, and its review pack is shared with it. Everyone who receives leak and margin results, the Accountant included, sees the same closed figures under Reports › Review packs, with a check code (SHA-256) that their own computer works out from them; a Sales Rep and Admin / IT see nothing of it. A later import changes the live figures and never the closed ones. A closed month cannot be opened again or deleted: a correction is a second closing beside the first, which stays visible as replaced. Open differences need an acknowledgement, and the closing records it. Blocking imports and edits of a closed month is PR 8.4. The button is called Close, never Publish. Local vault **v32 / 74 tables** (`closed_months`); no Supabase migration.
