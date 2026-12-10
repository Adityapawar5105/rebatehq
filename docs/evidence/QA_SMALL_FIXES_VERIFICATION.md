# Two small fixes from the QA report of 10 December 2026 (RHQ-01 and RHQ-04)

Phase 2 of the plan that followed the independent QA report (build `ce8ac055`). Phase 1 (import at the plan limits)
is in `QA_IMPORT_CAPACITY_VERIFICATION.md`.

## RHQ-01: the lab worker could not verify its own licence

**Cause.** `scripts/build-spike.mjs` embeds `NEXT_PUBLIC_LICENCE_VERIFY_KEY` into the vault worker. `pnpm dev` and
`pnpm build` run it as a package script (`predev`, `prebuild`) before Next.js has read `.env.local`, and it looked at
the process environment only. A key that existed only in `.env.local`, as the README instructs, was embedded as an
empty string. The lab then showed "The licence reply could not be verified" and the vault was read-only. CI was
unaffected because it exports the variable.

**Change.** `scripts/lab-env.mjs` returns the key from the shell first, then `.env.local`, then `.env` (the order
Next.js uses). When the lab is enabled (`VAULT_LAB_ENABLED=true`) and no key is found anywhere, the build stops and
says what to add. A build without the lab and without a key embeds an empty key as before, so production builds are
unchanged. The build prints where the key came from. README step 2 describes this.

**Checked.**
- `tests/lab-env.test.js`: the shell wins over files; a key only in `.env.local` is found, and `.env.local` wins over
  `.env`; a lab build without a key throws with the message; other builds return an empty key.
- A real run: `node scripts/build-spike.mjs` with no key in the shell and a `.env.local` holding it printed
  "from .env.local" and the key was present in `public/spike/vault-worker.js`. With only `VAULT_LAB_ENABLED=true` set,
  the build stopped with the message.

## RHQ-04: Starter saw the customer-rebates message on two Reports pages

**Cause.** `components/local/ReportsView.tsx` used `rebate.proRequired` ("Customer rebates require Professional or
Scale.") for Review packs and also for Team compliance. QA found the first; the second had the same fault.

**Change.** Two new messages in English, Spanish and French: `cadence.reviewNeedsPro` ("Review packs require
Professional or Scale.") and `cadence.scoreNeedsPro` ("Team compliance requires Professional or Scale."). The plan
gate is unchanged and matches blueprint section 14 (Monthly Review Pack: Professional and Scale). Every other Starter
notice in the app already used its own page's message.

**Checked.** `tests/tier-notices.test.ts` reads `ReportsView.tsx` and the three catalogs: the rebates key is gone from
the file, and each notice differs from the rebates notice and names the plan in every language. This is a source
test, not a rendered Starter session.

## Not verified

- CI: all five checks passed in [CI run 48508131089](https://github.com/Adityapawar5105/rebatehq/actions/runs/48508131089) (10 December 2026) and the change merged as PR #90.
- The two notices were not seen on screen in a Starter vault, in any language.
- The `.env.local` case was run on Windows with Node 26 and `util.parseEnv`. The repository pins Node 24, which has
  the same function.
- Spanish and French wording has had no native review.
