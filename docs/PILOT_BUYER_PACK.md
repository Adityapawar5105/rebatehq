# RebateHQ first pilot: buyer pack, onboarding checklist and support guide

Internal draft for owner review. Use with [the operator checklist](PILOT_OPERATIONS.md) and [the recovery guide](VAULT_RECOVERY.md). Share only the approved buyer-facing sections.

**What this is not.** It is not a contract, pilot terms, a privacy notice, a data processing agreement or a service level. It sets no prices beyond the list prices in blueprint section 14, makes no promise of response or uptime, and gives no one production access. Every item marked **Owner decision** must be settled and approved by the owner before the pack goes to a buyer. Statements marked *local only* or *not run* are not product guarantees.

---

## Part A. Buyer pack

### A1. What RebateHQ is, in one paragraph

Pricing, margin, rebate and quoting software for wholesale distributors with 50 to 300 employees. It reads ERP exports (CSV, XLSX and a few converted formats), shows where margin leaks between list price and pocket price with the invoice lines behind each figure, runs price rules with Pricing Owner approval before an ERP-ready file is exported, tracks customer rebates and supplier claims, and has a Quote Desk that hides cost from sales reps. Pricing, cost and invoice data is processed in the browser on the user's own computer and saved there in an encrypted vault.

### A2. Pilot scope

**In scope (built and covered by CI on `main`):**

| Area | What the pilot can use | Plan |
|---|---|---|
| Import Studio | Several files at once, CSV/XLSX and converters (fixed-width print reports, text-layer PDF tables, Parquet), mapping preview, Fix Later for rejected rows, saved recipes, folder re-import while the app is open | All |
| Margin and leaks | Margin waterfall, Show the math, leak finder, Leak Report PDF, health score | All (multi-branch from Professional) |
| Pricing | Guardrails (start, target, floor), versioned rules, change preview, Pricing Owner approval, ERP-ready export, price-change landed check | All (full grid from Professional) |
| Quotes | Quote Desk, Price Check, approvals (up to two levels), win/loss log, customer PDF | Professional, Scale |
| Rebates | Customer rebate programmes and progress, supplier claims settled by evidence (payments or an explicit write-off with a reason), statement reconciliation (pilot format: one supplier, 200 rows, 256 KB; **not yet verified** with real supplier exports, `docs/PILOT_WALKTHROUGH_AND_CREDITS.md`) | Professional, Scale |
| Vault recovery code | Optional offline recovery code for an enrolled vault (`docs/VAULT_RECOVERY.md`); **not yet verified** on a second physical device | All |
| Vendors and inventory | Vendor price review, purchase price variance, cost index triggers, dead-stock clearance | Professional, Scale |
| Simulator | Historical scenario simulator | Scale |
| Reports | Review Pack, weekly digest, audit and compliance pack | Professional, Scale (audit pack on every plan with the audit capability) |
| Team sharing | Encrypted data packs by role, quote approvals between devices | Professional, Scale |

**Out of scope for the pilot:**

- Online payment. Pilot licences are issued by the operator; no card is taken (blueprint decision 12; payments excluded by the owner).
- A mobile app (chunk 9A is excluded by the owner).
- Safari. Supported browsers are Chrome, Edge and Firefox (`SAFARI_SPIKE.md`).
- Live or scheduled ERP sync and CRM connectors (blueprint section 22 item 28, gap 7; decision 6). Data comes in as files and goes out as files. RebateHQ does not write to the ERP.
- Team chat, threads, tasks and comments (retired 14 and 15 Dec 2026, blueprint items 45 and 46).
- Scanned (image) PDFs. Only PDFs with a text layer are read; there is no OCR.
- Checks while the app is closed. Monitoring and agents run only while the app is open and unlocked, and screens show when they last ran (blueprint section 13).

**Capacity.** Starter allows 200,000 invoice lines per import. Professional and Scale allow up to 1,000,000 per import. The Scale storage ceiling of 2,000,000 was exercised using two separate synthetic batches. Rehearse the buyer’s actual files on the intended hardware before confirming capacity. Review wide rows, header joins and large numbers of rejected rows separately.

### A3. Roles and approvals

Seven roles in the app (blueprint section 3; `lib/roles/access.ts` enforces them in the worker):

| Role | Typical person | Sees cost and margin |
|---|---|---|
| Owner | Owner, CFO | Yes |
| Pricing Owner (one named person, required at setup) | Accountable for pricing; approves rule changes before export | Yes |
| Pricing Manager | Imports data, builds rules, simulates, exports | Yes |
| Sales Manager | Approves discounted quotes, reviews rep behaviour | Yes |
| Sales Rep | Builds quotes, checks floor prices | **No** (decision 16: floor and target status only, never cost or margin %) |
| Accountant | Rebate accruals, supplier claims, cost updates | Yes |
| Admin / IT | Roles, backup, audit | No (`lib/roles/access.ts`: view, guards, roles, backup, audit) |

- Seats per plan: Starter 1, Professional 5, Scale up to 15 (blueprint section 14).
- A Sales Rep cannot be the Pricing Owner, publish shared data or receive cost (S9, `docs/evidence/STRESS_DEC17_PHASE1A_VERIFICATION.md`).
- Invitations offer the six roles other than Owner; the server stores only owner, manager, analyst or rep, and People suggests the chosen role when the person joins (`docs/evidence/INVITE_ROLES_AND_RESTORE_VERIFICATION.md`).

**Approvals:**

- Price rules: single level. The named Pricing Owner approves a changeset before its ERP file can be exported (decision 13).
- Quotes: up to two levels (decision 8). A line for an item with no cost on file needs approval (`needsApproval` in `lib/quotes/quotes.ts`); a line below the floor needs approval; for a person who sees cost, a line below cost needs approval even with no guardrail; a Sales Rep's line with no guardrail needs approval below the book price or with no book price (S2, blueprint item 53).
- With team sharing on, a quote is sent for approval from the quote and the approver decides in Quotes › Approval inbox (blueprint item 46).
- Supplier claims close only on recorded payments or an explicit "Settle the rest" write-off with a reason code (blueprint item 42).

### A4. Hosting and where data sits

| Part | Provider and region | Holds |
|---|---|---|
| The app | Vercel, functions in us-east-1 (iad1) | No business data. Sign-in, workspaces, invitations, licences, seats, devices, the encrypted relay |
| Control plane database and sign-in | Supabase Postgres and Auth, us-east-1 | Identity (email), workspaces and members, licences, seats and devices, audit trail, encrypted relay events, wrapped keys |
| Team sharing storage | Supabase Storage (private bucket) and Realtime, us-east-1 | **Team sharing is switched on in production (since 4 Dec 2026).** Shared prices, items, customers, guardrails and, for roles with cost, costs, stored as AES-GCM ciphertext the server cannot read. Realtime carries only a version number |
| Rate limiter | Upstash Redis, us-east-1 | Request counters keyed on the client address |
| Email | Resend (sign-in and invitation mail), us-east-1 | Recipient address and message |
| DNS and support mail forwarding | Cloudflare | support@ and security@ forwarding |
| Open Playground | Cloudflare Pages, `try.rebatehq.app` | Static site with fictional data only; nothing saved or sent |
| Each user's vault | That user's browser (OPFS), encrypted | All prices, costs, invoices, rules, quotes, reports |

Production is `https://app.rebatehq.app`, separate from staging (`OPERATIONS.md`). Benchmarks are off in production (`PRODUCTION_SETUP.md`). Files a user exports (ERP price files, finance CSV/XLSX, PDFs, the audit pack) are ordinary plaintext files the user chooses to create.

> **Owner decision (blocker):** production runs on Supabase Free and Vercel Hobby. Free has no managed backups or point-in-time recovery and pauses after a week without activity; Hobby is for non-commercial use. `OPERATIONS.md` and `PRODUCTION_SETUP.md` both say to move to Pro before the first pilot customer.
>
> **Owner decision:** whether to give buyers a subprocessor list and a data processing agreement. The table above is the factual starting point, not a legal document.

### A5. AI and data flow

- **The product makes no calls to an AI model or AI service.** On 20 Dec 2026 the dependencies in `package.json` include no AI SDK, and a search of `lib/`, `app/`, `components/`, `scripts/` and every document found no AI provider name, AI gateway or model call (the only near-matches were a local file-streaming function and a Spanish word). The production sign-in page's Content-Security-Policy `connect-src` names only the app itself and its Supabase project (`PRODUCTION_SETUP.md`).
- "Deal guidance", "cross-sell", "Margin Drain agents", health alerts and near-miss tiers are fixed rules and SQL that run in the browser worker on the vault's own data. They are not generative AI and send nothing anywhere.

> **Owner decision:** RebateHQ's source code is written with AI coding assistants. Whether, and in what words, to tell buyers this; and whether pilot customer files may ever be opened on a development machine where such an assistant can read the working folder. Pilot files already belong only in the git-ignored `test-results/real/` folder (`AGENTS.md`). A safe default: no customer files on development machines; reproduce problems with the Playground or synthetic files.

### A6. Privacy and security statements we can make

Use the wording in `docs/MARKETING_SITE_BRIEF.md`. The privacy gate runs in CI on every change and scans requests, headers, bodies, console output and (since review R2) WebSocket frames for planted values.

| Statement | Status | Evidence |
|---|---|---|
| Pricing and margin data is processed in your browser on your own computer | Allowed | Architecture; privacy gate in CI |
| Saved vaults and backups are encrypted (AES-256-GCM, key derived on the device with PBKDF2-SHA256 at 600,000 iterations) | Allowed | `SECURITY_WHITEPAPER.md`, vault tests in CI |
| Sales reps never see cost or margin | Allowed | Decision 16; payload scan in CI |
| Every import, price change and export is recorded in a hash-chained local audit log, exportable as an audit pack | Allowed, with its limit: the chain detects edits relative to its saved tip; it cannot prove a keyholder never replaced the whole vault (R04) | 8C evidence |
| Chrome, Edge and Firefox | Allowed | CI browser gates |
| Shared team data is stored encrypted; the server cannot read it | Allowed as a design statement; **no independent review yet** (R12) | Relay gate in CI |
| An absolute statement that business data never leaves the device | **Not allowed** (owner's decision D11) | Shared packs are stored in Supabase as ciphertext |
| Speed or capacity figures | Not allowed unless the owner supplies the figure with "benchmarked on [machine]" | Blueprint item 28, gap 9 |
| Safari, a mobile app, live ERP sync | Not allowed | Section A2 |
| Customer logos, testimonials, savings figures | Not allowed without written owner approval | Blueprint section 13 |
| Certification, independent audit, SLA, uptime | Not allowed | None exist |

> **Owner decision (disclosure):** `SECURITY_REVIEW.md` R02 says there is no independent security review or hosted configuration evidence and that "pilot risk must be disclosed". Team sharing is on in production while R12 (independent review of the relay) is open. The owner should approve the exact disclosure sentence the buyer receives.

### A7. Retention and exit

- **During the pilot:** business data stays in each user's encrypted vault and in the backups and exports they make. Shared packs (if sharing is used) sit as ciphertext in the private bucket. After a new snapshot, older pack versions are removed from the database, but their ciphertext chunks stay in Storage until the operator runs `scripts/purge-compacted-pack-chunks.ts` (a manual script, dry run by default).
- **Ending the pilot:** the Owner chooses Settings › Workspace › Disable workspace. The workspace's control-plane rows and its encrypted pack chunks are kept at least 30 days and can then be removed by the operator with a manual script; nothing removes them on a schedule. The server audit log is kept (`OPERATIONS.md`, "Customer leaves").
- **Make exports before the licence ends.** An expired licence makes the vault read-only. Whether ERP, finance and audit-pack exports still work in read-only mode is **not verified**.
- **Data on the customer's devices is theirs.** RebateHQ cannot reach or delete it remotely. To remove it: on the lock screen, "Forgot your passphrase?" › "Start again on this device" deletes that device's vault; Settings › "Remove offline copy" removes the cached app; clearing the site's data in the browser removes the rest. Backups and exports saved elsewhere must be deleted by the customer.
- **What the customer can take away:** ERP-ready price files, finance CSV/XLSX (including supplier claim balances), report PDFs and the audit pack ZIP, made before the vault is removed. An encrypted backup opens only in RebateHQ.

> **Owner decisions:**
> - How long the server audit log, sign-in records and email logs are kept (no period is defined; `SECURITY_REVIEW.md` R06).
> - Whether a plain, complete data export (all tables) is offered at exit, beyond the exports listed above.
> - The trial and refund offers: blueprint section 14 lists a 14-day trial and a 60-day money-back guarantee, while the marketing brief forbids trial wording and new sign-ups get Starter. Neither may be stated to a buyer until the owner decides.

### A8. Recovery limits (say these before the pilot starts)

- **We cannot restore a customer's vault.** Only the customer's own encrypted backup can (`OPERATIONS.md`).
- **Lost passphrase:** an optional offline recovery code resets access, but only if it was enrolled and confirmed *before* the loss, and only for backups made while that code was active. Without an enrolled code, a working passphrase or an unlocked copy, email cannot recover the data (`docs/VAULT_RECOVERY.md`).
- A person holding both an encrypted file and its recovery code can decrypt it offline. Protect the code like a password; never send it to support.
- No key that opens a vault is on our server, no escrow, no remote wipe. An encrypted cloud copy of a person's own vault is built but switched off (24 Dec 2026); if it is offered later, the Owner and each person decide, and we would hold the encrypted copy and half of an outer key, never the passphrase ([whitepaper](../SECURITY_WHITEPAPER.md)).
- Revoking a device stops new licence checks and, with sharing, key rotation stops it reading new shared data. It does not erase data already on the device or exported. The offline allowance can last up to 24 hours.
- A passphrase change does not reach backups already made; they keep the old passphrase.
- Crash, full-disk and folder-picker recovery are tested by automation only; physical checks remain manual (R05).
- The app cannot protect against a compromised computer, a malicious browser extension or someone who already has decrypted records.

### A9. Rollback

| What goes wrong | Rollback | Who |
|---|---|---|
| A price change was wrong | Use the audited price roll back, approve it, export again, and import the corrected file into the ERP. Keep each exported file and its log; the landed check compares the ERP's next extract with what was exported | Pricing Owner and the customer's ERP operator |
| A bad import or edit in the vault | Restore an encrypted backup (Settings › Encrypted backup and restore; a safety copy is downloaded first and REPLACE is typed) | The vault's user |
| A shared price was wrong | Settings › Sharing › Change history: choose Restore on the change. It goes to the team by itself | Owner or Pricing Owner |
| Sharing must stop | The operator sets `RELAY_ENABLED` to false and redeploys | Operator, with the owner's approval |
| A release breaks the app | **Not documented or rehearsed.** The likely path is redeploying the previous production build. Vault schema changes are forward-only, so an older build may not open a vault a newer one has saved: check before rolling back across a vault schema change | Operator, with the owner's approval |

For an ERP rehearsal, use a sandbox and save the original price, currency, period and quantity break first; never write to a live price book during a rehearsal (`docs/QA_HOSTED_REHEARSAL.md`).

### A10. Hardware and browser

- Chrome or Edge (recommended; folder auto-backup needs their native folder picker), or Firefox. Current versions.
- A laptop or desktop. The blueprint's benchmark target is an 8 GB office laptop (blueprint section 5). The rehearsal of 2,000,000 lines on a 16 GB laptop has **not been run** (`docs/PILOT_REHEARSALS.md`, rehearsal 3). **Owner decision:** the minimum memory to tell buyers for each plan.
- Two separate limits: the in-browser engine works within 512 MB of memory (an import that exceeds it gets its own out-of-memory message), and a saved vault has a 512 MiB size limit, with a warning from 85% of it.
- Free disk space for the vault, its snapshots and backups. Use a normal (not private or guest) browser window: a private window can accept less than the quota it reports (`docs/evidence/QA_SAVE_FAILURES_VERIFICATION.md`).
- One vault per browser profile. Keep heavy applications closed while importing large files.
- Network: needed to sign in, check the licence and share. The vault keeps working within the offline allowance.

---

## Part B. Onboarding and training checklist

Use fictional data until step B3. Durations are not given: the owner should time the first session and record it. Record each step's date and result in the private pilot record, not in this repository.

### B1. Before the pilot (owner and operator)

- [ ] Owner decisions in section D settled, especially Pro plans, the security disclosure and pilot terms.
- [ ] The four rehearsals in `docs/PILOT_REHEARSALS.md` and the hosted rehearsal in `docs/QA_HOSTED_REHEARSAL.md` run and recorded.
- [ ] The release commit noted from `/api/health` and matched to a green CI run.
- [ ] Pilot licence issued for the agreed plan and end date (operator, `OPERATIONS.md` › subscriptions).
- [ ] The buyer has named the Owner, the Pricing Owner and each person's role, and has confirmed browser and laptop (section A10).
- [ ] The buyer's IT has allowed email from the sign-in sender and the app address.

### B2. Day 1: Owner setup

- [ ] Sign in at the app with the emailed link, in the browser the Owner will use daily.
- [ ] Create the workspace and the vault. Choose a long, unique passphrase and store it in a password manager.
- [ ] Name the Pricing Owner.
- [ ] Settings › passphrase page: generate a recovery code, confirm it with the current passphrase within five minutes, and wait for the active message. Store the code apart from backups. Do not email it.
- [ ] Choose a backup folder (Chrome and Edge) and download one encrypted backup to a place off this computer.
- [ ] Load the Playground and walk the Leak Report and a supplier claim on fictional data.
- [ ] Invite each colleague with their role; approve each new computer on Home, under Needs you.
- [ ] If sharing will be used: choose who receives what (Settings › Team and sharing), confirm Sales Reps receive no cost. Changes reach your team in about 10 seconds while the person who made them has RebateHQ open; nobody presses Publish.

### B3. Week 1: first real data

- [ ] Remove the Playground sample data before importing real files.
- [ ] Import a small real export first. Read how each column was matched, review Fix Later, then import the full period.
- [ ] Open the Leak Report and Show the math on one finding; check two figures against the ERP.
- [ ] Set guardrails for one category; make one rule change, have the Pricing Owner approve it, export, and run the landed check on the ERP's next extract (sandbox first if the buyer has one).
- [ ] Download a fresh encrypted backup after the first full import.

### B4. Training by role

| Role | Cover |
|---|---|
| Owner | Devices waiting, seats, removing a member, Disable workspace, backup and recovery code, Review Pack |
| Pricing Owner / Pricing Manager | Import Studio and Fix Later, guardrails, rules, preview, approval, export, landed check, price roll back, Change history and Restore |
| Sales Manager | Approval inbox, discount and win/loss reports |
| Sales Rep | Price Check, Quote Desk, sending a quote for approval; what the red and amber marks mean |
| Accountant | Supplier claims, recording payments and write-offs, statement reconciliation, finance export, rebate progress |
| Admin / IT | Browser and storage, backups, device revocation, safe diagnostics (C3) |

### B5. Habits for the whole pilot

- [ ] An encrypted backup off the device at least weekly and after each large import. (**Owner decision:** recommended frequency.)
- [ ] Open the app regularly: checks run only while it is open.
- [ ] Revoke a lost device at once; with sharing, rotate keys.
- [ ] Never share a passphrase, recovery code, sign-in link or backup file, including with RebateHQ support.

---

## Part C. Support guide

### C1. Contacts

- Product questions: **support@rebatehq.app**. Security reports: **security@rebatehq.app** (also in `/.well-known/security.txt`).
- Both forward to the owner's inbox. There is no response-time commitment and no error-tracking service yet; server errors appear only in short-lived hosting logs (`OPERATIONS.md`). **Owner decision:** the support hours and expected reply time to tell the buyer, if any.

### C2. Common situations

| Situation | What to tell the user |
|---|---|
| Sign-in link fails on another device | Open the link in the same browser that asked for it. (The device-independent link template is waiting for the owner's OK, `PRODUCTION_SETUP.md`.) |
| New computer or browser | Sign in there; the Owner approves the device; then restore an encrypted backup |
| Forgotten passphrase | Preserve the current vault and every backup. Follow the recovery guide using a previously enrolled code or an unlocked device. Verify restoration on a separate device before considering any reset. Email alone cannot decrypt a vault. |
| Vault is read-only | Read the licence line in the top bar; it names the cause (no reply, refused, unsupported, signature, scope, clock, expired, read-only) and has **Check again**. Check the device clock |
| "Could not be saved" | Free disk space, close other windows using the app, leave private mode, then Retry Save |
| Import refused | Read the reason beside the button; rejected rows go to Fix Later. A scanned PDF needs a CSV export instead |
| Lost or stolen device | The Owner revokes it now; with sharing, rotate keys. Data already on it is not erased |
| A colleague leaves | Settings › Team and sharing › Remove; with sharing, keys renew at once |

### C3. Safe diagnostics

**Ask for only:**

- the app commit shown at `https://app.rebatehq.app/api/health`;
- browser and version, operating system, memory, normal or private window;
- role and plan, the page, and the time with time zone;
- the exact on-screen message text and the licence line's wording;
- for an import: file type, size, row and column counts, and the heading row only if it holds no customer data;
- steps to reproduce, ideally in the Playground (`try.rebatehq.app`) or with fictional data;
- screenshots only of fictional data, or with prices, costs, customer and supplier names covered.

**Never ask for, and refuse if offered:**

- passphrases, recovery codes, sign-in or invitation links, session cookies;
- vault files, encrypted backups, ERP exports, report PDFs or the audit pack;
- real invoice rows, price lists or costs, in any form;
- browser network recordings (HAR files) or developer-tool console dumps from a signed-in session, which can carry session tokens;
- remote control of a user's computer while a real vault is unlocked.

If a customer sends any of these by mistake, delete it, do not open or forward it, and tell them it was deleted. Report a suspected exposure under `SECURITY_WHITEPAPER.md` and the register in `SECURITY_REVIEW.md`.

**Operator boundary.** Support works without production access. Licence and seat changes are made only by the operator, following `OPERATIONS.md`, with the owner's approval. Support never asks for or receives production credentials.

---

## Part D. Owner decisions before the first pilot

| # | Decision or blocker | Source |
|---|---|---|
| 1 | Move Supabase and Vercel to Pro (managed backups, no pausing, commercial use) | `PRODUCTION_SETUP.md` "Not done yet"; `OPERATIONS.md` |
| 2 | Approve the disclosure that no independent security review has happened, while team sharing is on in production | `SECURITY_REVIEW.md` R02, R12 |
| 3 | Publish the terms, privacy and pilot terms pages the app links to (`lib/legal.ts`); their text is the owner's. The live route check failed. Publication is deferred | Stress test F1/N1 |
| 4 | Trial and money-back wording, or none | Blueprint section 14; `docs/MARKETING_SITE_BRIEF.md` |
| 5 | Retention periods for the server audit log, sign-in records and email logs, and a commitment to run the manual purges (disabled workspaces after 30 days, compacted pack chunks) | `SECURITY_REVIEW.md` R06; `OPERATIONS.md` |
| 6 | Subprocessor list and data processing agreement | Section A4 |
| 7 | Plain full-data export at exit | Section A7 |
| 8 | Support hours and reply time, if any (no SLA) | Section C1 |
| 9 | Switch the sign-in email to the device-independent link | `PRODUCTION_SETUP.md` |
| 10 | Run the hosted rehearsal and the four pilot rehearsals; the hosted Restore Drill also remains unrun | `docs/QA_HOSTED_REHEARSAL.md`, `docs/PILOT_REHEARSALS.md`, `PRODUCTION_SETUP.md` |
| 11 | Disclosure of AI-assisted development, and whether pilot files may be opened on development machines with AI assistants | Section A5 |
| 12 | Recommended backup frequency to tell the buyer | Section B5 |
| 13 | Minimum laptop memory per plan | Section A10 |
| 14 | A documented and rehearsed app rollback | Section A9 |
