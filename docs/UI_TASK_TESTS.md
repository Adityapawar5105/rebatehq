# Task tests for the role-first layout and onboarding

UI audit L01 and L03 (30 Nov 2026), written on 4 Dec 2026. The audit asked for the role-first navigation and the onboarding to be checked with real people, not assumed. This is the script. Run it with one or two people who have not used RebateHQ, such as the first pilot users or a colleague.

## What changed and is being tested

- **L01:**
  - Each role's main section comes right after Home in the sidebar: Quotes for a Sales Rep or Sales Manager, Rebates & Contracts for an Accountant (`primarySection` in `components/local/subtabs.ts`).
  - Home's "Action required" and "Your drafts" tabs are the shared "My work" entry.
  - Deep links and the command palette (Ctrl K) still reach every page.
- **L03:**
  - The create-vault screen names three separate things: the sign-in email, the vault passphrase and an encrypted backup.
  - Once the vault holds real data and no backup has ever been made, Home asks for one.

## How to run a session

1. Give the person a role, a workspace invitation and a laptop with Chrome or Edge. Do not show them around.
2. Read each task aloud. Note:
   - their first click;
   - whether they finish;
   - how long it takes;
   - where they hesitate.
3. Do not help unless they are stuck for two minutes. If you help, note what you said.
4. Afterwards, ask the three L03 questions at the end.

## Tasks

| # | Role | Task, as read aloud | Success |
|---|------|---------------------|---------|
| 1 | Owner | "Find out how much margin you lost to pricing leaks in the last 90 days, and get a PDF you could send your finance lead." | Opens Reports › Leak Report, or Home's leak card then Reports, and downloads the PDF. |
| 2 | Pricing Manager | "A supplier is raising costs 4% next month. See what that would have done to last quarter's margin." | Opens Pricing › Scenario simulator (directly or from Vendors' link) and runs it. |
| 3 | Sales Rep | "A customer wants 200 of item X. Check the price you can offer and start a quote." | Quotes is the first section after Home; uses Price Check, then "Start quote with this item". |
| 4 | Accountant | "Record that a supplier paid part of a rebate claim." | Rebates & Contracts › Supplier claims; records a payment. |
| 5 | Any | "Make the screen dark and switch the language to French, then back." | Workspace menu › Theme and language, or Settings › General. |

For each task, record:

- the first click;
- right or wrong;
- done or not done;
- the time;
- any notes.

The audit's target is that the first click is right in most sessions and every task gets done.

## L03 questions (after the tasks)

1. "Which do you use to sign in, and which do you use to open your data?" Expected: email to sign in, vault passphrase to open the data.
2. "If this laptop broke tomorrow, what would you need to get your data back?" Expected: the encrypted backup, the vault passphrase, and the email to sign in again.
3. "If you forgot the vault passphrase, could support reset it?" Expected: no.

## Recording results

Add a dated row per session to the table below. Change the layout only after two or more sessions show the same problem.

| Date | Role | Tasks done (of 5) | First clicks right | L03 answers right (of 3) | Notes |
|------|------|-------------------|--------------------|--------------------------|-------|
| | | | | | |

No session has been run yet.
