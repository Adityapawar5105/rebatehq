# PDF document format, part 1: the shared format and the Leak Report (30 Nov 2026)

The owner asked for every PDF to have a professional format, an index where needed, a summary with specific
suggestions in internal reports, and a decision on logos. Part 1 builds the shared format and moves the Leak Report
onto it. Part 2 (quote, rebate agreement, negotiation sheet) and part 3 (Review Pack, weekly digest, audit cover) follow.

## The shared format (`lib/pdf/document.ts`)

- One type scale, one palette (the teal of the app icon), 54 pt margins.
- First page: the company name or logo and the date, the title, subtitle lines and a rule.
- Pages after it: a running header with the document title and the company name.
- Every page: a footer with "Page X of Y". Internal reports have the RebateHQ mark there, drawn as vector shapes
  from `public/icon.svg`; external documents use the company name instead.
- A contents list with page numbers and links, and the same sections as viewer bookmarks (`/Outlines`).
- Headings keep with what follows, and blocks (action cards, evidence cards, the method section) never split.
- Tables have a shaded heading row that repeats on each new page, alternating row tint, right-aligned numbers and
  ruled total rows kept with the last row.
- `lib/margin/pdf.ts` gained bookmarks, link annotations, SVG-path and rounded-rectangle fills, `onPage`, and
  author and subject properties. Streams stay uncompressed ASCII, so tests can still read the text.

Logo rule (the owner's choice): internal reports show the workspace's own company name and logo (from the quote
branding the owner already enters) in the header and a small RebateHQ mark in the footer. Documents for customers
or vendors carry only the company's own name and logo.

## The Leak Report

- Title block and a contents list ("In this report") when there are findings.
- Executive summary: four headline figures and two or three plain sentences.
- Recommended actions: the five largest findings, each with a next step that names the customer, category or tier,
  the number of lines and the largest line (product, customer, amount, row and file). Each card says who acts
  (Pricing Owner or Sales Manager) and where in RebateHQ, and links to the page of its evidence. Steps are worded
  "Review" or "Consider" and come from fixed rules over the report's own figures.
- The findings table repeats its heading row on each page; evidence tables use the same table style.
- The method notes sit in two columns, kept whole with their heading. With no findings, the three notes about
  priorities, the ROI tracker and findings to review are left out.
- A report with no findings is one page. If one does not fit, it is laid out once more slightly tighter.

The QA finding (a two-line, no-findings report printed three statements on a second page) is fixed: that report is
now one page in English, Spanish, French and Canadian French.

## Evidence (local)

- `tests/leak-report.test.ts` (7 tests) checks:
  - specific next steps, who acts and where, and the evidence link;
  - that every contents entry gives the page its section starts on;
  - bookmarks, and "Page X of Y" on every page;
  - the running header, and the RebateHQ mark in every footer;
  - the method section kept with its closing line;
  - the findings table heading repeating over 60 findings;
  - one page with no findings in en, es, fr and fr-CA;
  - the company name and PDF author with branding, and none without.
- Rendered with pdf.js and reviewed: seven findings in en, es and fr; two findings with sample data and no
  branding; no findings in en, es and fr.
- Full unit suites: 80/80 JS and 441/441 TS. `tsc --noEmit` passes.
- New strings in en, es and fr (fr-CA overrides the footer); 15 strings the old layout used were removed.

## Not covered here

- A report with sample data and no findings can still run to two pages. The Playground always produces findings.
- Spanish and French wording is machine-assisted, like the rest of those catalogs, and needs native review.
- The browser gates (which read the Leak Report text in Chrome and Firefox) run in CI, not locally here.
