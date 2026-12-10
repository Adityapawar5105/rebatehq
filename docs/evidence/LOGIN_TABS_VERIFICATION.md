# Sign in / Create account page (10 December 2026)

Built after the owner's staging test: one email box served both "sign in" and "create a company", and the page text
("A new company creates its own workspace after signing in…") did not say which one a visitor was doing.

## What changed
- `/login` shows two tabs, **Sign in** and **Create account**, using the shared `Tabs` component. Each has its own heading,
  intro, button and "Check your inbox" text (en, es, fr). `/login?mode=create` opens the second tab (for a link from the
  marketing site). The sign-in intro now says there is no password: an emailed link signs you in.
- The invitation page keeps its single path (no tabs); an invited person is neither of the two.
- Both tabs send the same request (`/api/auth/login`), and the mode is not sent. The server still never says whether an
  address already has an account, so the tabs cannot be used to find out. A "Sign in" with a new address therefore still
  creates the account, as before.
- `maskEmail` moved to `lib/mask-email.ts` so its test does not load the component's CSS.

## Checked (local only)
- Typecheck clean; `tests/login-form.test.ts` (4 tests), `tests/i18n.test.ts` and `tests/theme.test.ts` pass (18 tests);
  `tests/brand-name.test.js` passes.
- Dev server on port 3100 with only the public Supabase settings: both tabs render on desktop; the Sign in tab with a
  link error renders on a 375 px phone. No email was sent.

## Not checked
- The authenticated Chromium gate, the invitation gate and the Firefox gate (CI runs them). They fill `#email` and press
  the same button on the default tab, which is unchanged.
- Native-language review of the new es/fr text.
- A sign-in through the new tabs on staging (the Supabase hourly email limit blocked it that day).

## The email limit that blocked the test
The "Too many sign-in emails were sent in the last hour" message is Supabase's, not the app's. Supabase's built-in
sender allows 2 emails an hour per project (a custom SMTP sender starts at 30 an hour and can be raised under
Authentication > Rate Limits). Production already sends through Resend on the Free plan; staging does not.
