# Tests to do after Phase 8

The owner decided on 24 December 2026 to do the real-world tests together, once Phases 5 to 8 are built. This is the one list for them. Each item needs something the automatic tests cannot give: a second laptop, a real inbox, a person, or a setting that only the owner may change. Every phase adds its own items here when it closes.

**Rules for all of them:** fictional data only, never a customer's file. Write down what happened, also when it went wrong. A cost or margin visible to a Sales Rep or Admin / IT means stop at once.

**Simulated instead (24 December 2026).** The owner asked for as much as possible to be tested with made-up accounts. GitHub does that with the real app, real sign-in, a real database and real storage, all thrown away afterwards. The rows below left this list, so their numbers are missing further down:

| Was | Proven by |
|---|---|
| A6 Two people change the same price list at the same moment | `scripts/test-team-simulation.mjs` |
| A7 Each of the seven roles, and what it receives | `scripts/test-two-account-sharing.mjs`; every right in `tests/role-matrix.test.ts` |
| A8 Invite, send again, cancel, change a role, the code check, without leaving the page | `scripts/test-two-account-sharing.mjs`, `scripts/test-invite-flow.mjs --code-check` |
| A9 Remove a person, then invite them back as an Accountant | `scripts/test-team-simulation.mjs` |
| A10 Moving between the pages never asks for the passphrase | `scripts/test-settings-navigation.mjs` |
| B2 The recovery code on a new computer | `scripts/test-cloud-copy.mjs`; once by hand in B1, step 9 |
| B3 Sign out with the vault, sign in again, still in the team | `scripts/test-team-simulation.mjs`; once by hand in B1, step 8 |
| B5 Signing in with the 6-digit code | `scripts/test-invite-browser.mjs`; use the code on laptop B in B1 |

What a simulation cannot show, and what is therefore left: a real inbox and its spam filter, two real machines, a laptop that sleeps, a slow or broken line, paper, and people.

**Needed:** two laptops (one with 16 GB of memory), three email inboxes with different providers, a test workspace on the Scale plan, a phone and a tablet, a screen reader (NVDA is free), and for session F the other people named there.

## Session A: two people, two laptops, production

The main test of team sharing. Follow section 5.2 of the handoff where the steps are not written out in [PILOT_REHEARSALS.md](PILOT_REHEARSALS.md).

| # | Test | Passes when | From | Result |
|---|---|---|---|---|
| A1 | Invite a real mailbox; note when the email came, and whether it went to spam ([rehearsal 1](PILOT_REHEARSALS.md)) | The link opens the app and the person lands on setting up their vault | Phase 1 | Not run |
| A2 | The new person makes a vault, the Owner presses Approve | The team's prices are there within 10 seconds, with no key, code or Publish step | Phase 1 | Not run |
| A3 | The same again with the Owner's RebateHQ closed | The person sees whom they wait for, and the Owner gets one "is waiting" email. That email has never been seen from production | Phase 1 | Not run |
| A4 | Change a price five times while the other person has Price Check open | Each new price shows within 15 seconds without a reload, and the page says who changed it | Phase 3 | Not run |
| A5 | Change a price and close the window within two seconds | The change arrives | Phase 1 | Not run |

## Session B: a new or lost laptop

The cloud copy has been on in **staging only** since 24 December 2026, at the owner's word; production has it off. **Phase 4 stays open until B1 has passed.**

| # | Test | Passes when | From | Result |
|---|---|---|---|---|
| B1 | A vault of 1 million lines comes to the second laptop from its cloud copy ([rehearsal 5](PILOT_REHEARSALS.md), all nine steps) | The counts match, a broken connection goes on where it stopped, and only one laptop writes at a time | Phase 4 | Not run |
| B4 | Restore an encrypted backup file on the second laptop ([rehearsal 2](PILOT_REHEARSALS.md)) | The counts match, and an Owner's laptop can still manage the team | Phase 4 | Not run |

## Session C: large files

| # | Test | Passes when | From | Result |
|---|---|---|---|---|
| C1 | Two million lines on the 16 GB laptop ([rehearsal 3](PILOT_REHEARSALS.md)) | Import, saving, reopening and reports finish, and the totals match the file | Before the programme | Not run |

## Session D: screens and access

| # | Test | Passes when | From | Result |
|---|---|---|---|---|
| D1 | A screen reader, without a mouse ([rehearsal 4](PILOT_REHEARSALS.md)) | Everything is announced once and can be reached | Before the programme | Not run |
| D2 | The PDF "Who sees what", opened and printed on paper | It fits the page and is easy to read | Phase 5 | Not run |

## Session E: added by the coming phases

These follow from the plan. The exact steps are written when each phase closes.

| # | Test | Phase |
|---|---|---|
| E1 | The Accountant and the Sales Manager see the same leak total as the person who imported, to the cent; the Accountant follows up a claim without an import file, and a payment the Owner records shows there without reloading; a Sales Rep never receives a document that shows cost | 6 |
| E1b | Share a leak report and a quote; the Sales Manager opens both, the Sales Rep only the quote and sees no sign of the other. Read the shared leak report through: no invoice number, line or file name. Print one | 6 |
| E2 | Close last month (Reports › Review packs). The Accountant and the Sales Manager read the same totals and the same check code aloud; the Sales Rep has no page for it. Import one more invoice of that month: the live figures move, the closed ones do not. Close it again: both closings are there, the first marked as replaced | 6, 8 |
| E3 | Open every Excel and PDF export in real Excel and a real PDF reader, and print one of each | 7 |
| E4 | An export on one laptop appears in the Owner's list on the other, without amounts | 7 |
| E5 | The first screen, the tables and the Create new menu on a real phone and tablet | 8 |
| E6 | Hand a closed month's journal entries to an accountant and ask whether they can be posted | 8 |

## Session F: needs somebody else

| # | What | Who |
|---|---|---|
| F1 | Read the Spanish and French texts; until then they are drafts | A native speaker of each |
| F2 | The independent security review ([scope](../EXTERNAL_SECURITY_REVIEW.md)) | A security firm |
| F3 | Real price files in the ERP layouts, which are marked "Unverified" | The first pilot customers |

## Decisions and settings that wait for the owner

| What | Default until then |
|---|---|
| The cloud copy in production, after B1 passes | Off |
| A schedule that clears old encrypted copies out of storage | None; storage grows slowly |
| "Last synced" for each person on the team page; it needs a database change | Not shown |
| A way back for a workspace whose only Owner computer was lost and removed too early; it needs a server change | Not possible |
| An Owner may help recover a colleague's vault (D1); opening with fingerprint or face (D4) | Off |
| A service that reports errors to us (D8); it needs a paid account | None |
