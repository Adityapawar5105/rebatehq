# Pilot request form (pre-pilot readiness, phase 1)

8 December 2026. Built by Claude Code after the outside review of the public walkthrough and the owner's instruction to start the pre-pilot work in order.

## What changed

- The public walkthrough (`/walkthrough`) now has a **Request a pilot** form: name, work email and company (required); role, ERP, rough yearly invoice lines and a note (optional). It is a plain HTML form with a 303 redirect back to the page, so it works without script.
- The hero's main button is now "Request a pilot". The old "Ask about a pilot" `mailto:` link became a secondary "Email us instead".
- The Playground section says it is for workspaces that already have a Professional or Scale pilot. A new sign-up gets Starter, and pilot licences are issued by the operator, so a cold visitor cannot reach supplier claims without a pilot.
- `POST /api/pilot-request` sends one email to `support@rebatehq.app` (or `PILOT_REQUEST_TO`) through the existing Resend settings and `resendEmailsUrl()`. It **stores nothing**: no table, no migration, no log of what was typed.

## Limits and safety

- The proxy's origin check covers the POST; `form-action 'self'` is already in the CSP.
- Only `application/x-www-form-urlencoded` is read, with a 16 KB cap and per-field length limits. Control characters are refused everywhere, and line breaks are refused in single-line fields.
- A hidden field (`website`) marks a bot: it is told "sent" and nothing is emailed.
- `rateLimit` with its own key `pilot-request`: 5 requests an hour for one address. In production it fails closed without Upstash, so the form then reports "unavailable" with the mailto fallback.
- The subject is fixed text, the visitor's address is only `reply_to` after an address check, and every field is escaped in the HTML part.
- The page accepts only four values in `?pilot=` (`sent`, `invalid`, `busy`, `unavailable`).
- Strings exist in en, es and fr (fr-CA inherits fr); colours come from theme tokens only.

## Checks run on 8 December 2026 (local only)

| Check | Result |
|---|---|
| `tests/pilot-request.test.ts` (10 tests: parsing, limits, line breaks, honeypot, email escaping and reply-to, route sends one email, bad input / bot / no email service / provider error, sixth request limited) | 10 pass |
| `tests/i18n.test.ts`, `tests/theme.test.ts`, `tests/brand-name.test.js` | pass |
| `tsc --noEmit` | clean |
| `next build --webpack` | passes; `/api/pilot-request` is listed |
| `scripts/test-public-walkthrough.mjs` against `next start` in real Chrome (390 px and 1440 px, French, form present with the right action and method, hidden field out of the tab order, form submitted, status shown, no sideways scroll) | pass |

## Not verified

- CI has not run on this change yet. Record its number here when it passes.
- With no email service configured locally, the submitted form showed the "unavailable" answer. **A real email from production has not been received.** Check it after deployment: submit the form once and confirm the message reaches `support@rebatehq.app`, with the visitor's address as reply-to.
- The `RESEND_API_KEY` and `EMAIL_FROM` that the invitation email already uses are the ones this route reads. No new secret is needed.
- Nobody has used the form on a phone or with a screen reader.
- The confirmation wording promises no response time. Support hours are an owner decision (readiness plan, Phase 0.4).
- No schema, migration, licence or worker change. Both privacy gates are unaffected: the authenticated app makes no new request, and the new route is called only from the public walkthrough.
