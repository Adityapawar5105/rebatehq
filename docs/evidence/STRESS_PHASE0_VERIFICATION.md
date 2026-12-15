# Stress test plan, Phase 0: verification

15 Dec 2026. Built by Claude Code on the owner's instruction to follow the 15 Dec 2026 stress test and fix plan phase by phase, starting the next phase only after this one passes and merges. Blueprint section 22, item 49.

## What Phase 0 covers

| Item | Change | Where |
| --- | --- | --- |
| F1 (part) | The pilot request form links the privacy notice and pilot terms on rebatehq.app | `components/PublicWalkthrough.tsx`, `lib/legal.ts` |
| F2 | An Owner removes a member (confirm step), restores one, cancels a pending invitation; each audited; an invitation to a removed person is refused | `lib/team-admin.ts`, `app/api/users/[userId]/route.ts`, `app/api/invites/[inviteId]/route.ts`, `app/api/invites/route.ts`, `components/UsersPanel.tsx`, `components/InvitesPanel.tsx` |
| F3 | Automatic joining is opt-in in the signed grid (`autoJoin`); a grid with no explicit choice keeps the device code check; Settings › Sharing shows an Owner the mode | `lib/relay/protocol.ts`, `lib/relay/crypto.ts`, `lib/relay/session.ts`, `lib/vault/service.ts`, `components/local/RelayPanel.tsx`, `components/local/ShareGrid.tsx` |
| F5 | A refused Review, Import or Playground check shows its error beside the button, with focus | `components/local/useNearError.tsx`, `components/local/ImportStudio.tsx`, `components/local/OwnFile.tsx` |
| F6 | A file with a header and no data rows is flagged at mapping and refused at review with its name | `lib/studio/studio.ts` (`noData`), `components/local/ImportStudio.tsx` |
| F7 | A refused Playground check puts the sample back and keeps the person's file staged | `lib/vault/service.ts` (`demoRestore`), `lib/studio/studio.ts` (`hold`), `components/local/OwnFile.tsx` |

Not done in this phase, and why:

- **F1, the legal text.** The terms, privacy notice and pilot terms are written and published by the owner on rebatehq-site. That repository's rule is that the legal pages stay placeholders and never paraphrase a term until the owner publishes the written terms, and its `legalEntity` is not set. The Phase 0 gate ("a stranger can read your terms") is met only when the owner publishes them.

## Design notes

**Removal is a suspension.** `membership.status` becomes `suspended`; the row stays so the audit log and any signed sharing grid keep their names. Every app context (`lib/context.ts`), every RLS helper and the relay directory (`relay_directory`) require `status = 'active'`, so the person's sign-in stops reaching the workspace at once. Their devices are revoked in a savepoint (an expired licence makes the trigger refuse; the suspension alone already shuts them out). Their seat is deleted in a savepoint; when a team-sharing device key references their device the delete is refused (23503, review R1) and the seat stays held, giving no access, and the screen says so. Sharing keys are renewed without them by an Owner's device (`autoRotate` renews keys for removals even with the code check on). Restore gives the same role back and takes a seat again; devices stay revoked until the Owner approves one. No migration: the columns already existed.

**Opt-in automatic joining.** Before this, a grid without `requireCode` meant automatic joining, so every workspace that started sharing before 15 Dec switched to it when part 2b shipped. Now only `autoJoin: true` means automatic joining. New grids always carry one of `autoJoin` or `requireCode`; the Start card and Who receives what set it. A grid with neither is renewed with `requireCode` written out, which builds from part 2b also read as the check. A build from before this change refuses a grid carrying `autoJoin` and stops syncing until it reloads, the same cost R29 already recorded for `requireCode`.

## Local checks (this machine)

The pinned spreadsheet library downloads from cdn.sheetjs.com, which this machine cannot reach, so dependencies were installed with the npm copy of `xlsx` 0.18.5 for local runs only; `package.json` and `pnpm-lock.yaml` are unchanged. The stress test report saw the same five spreadsheet test failures from that substitution.

- `pnpm typecheck`: passed.
- `tests/team-admin.test.ts` (PGlite with every migration, the app role and the signed actor context): 4 passed.
- `tests/import-no-data.test.ts`: 4 passed.
- `tests/relay-auto-join.test.ts`: 8 passed, including the new case that a grid with no explicit choice keeps the code check.
- JavaScript unit tests: 83 of 83 passed (after registering `invites/[inviteId]` in `config/http-boundary.mjs`, which the route registry test requires).
- TypeScript unit tests: 559 of 564 passed. The 5 failures are the spreadsheet tests that also fail on unchanged `main` with the substituted `xlsx` 0.18.5 (checked by running `tests/pilot-joins.test.ts`, `tests/pricing-tools.test.ts` and `tests/studio.test.ts` on a clean stash: the same 5 fail). CI uses the pinned library.
- `pnpm build`: passed.
- Playground static build and its gate in Chromium (with this machine's preinstalled Chromium): 14 check groups passed, including `refusalInView` and `headerOnly`. Firefox runs in CI.

## CI

The browser gates need the local Supabase stack (Docker), which this machine does not have. CI runs them:

- the invitation gate: steps 7 (remove the invitee; their next API call answers 401; no active device; audited) and 8 (cancel a second invitation; the row goes; `revoked_at` set);
- the Playground gate in Chromium and Firefox: `refusalInView` (error under the Check button with focus; the sample back) and `headerOnly`;
- the walkthrough gate: the privacy notice and pilot terms links inside the pilot form;
- the relay gate, unchanged: sharing starts with the Start card's default, which now signs `autoJoin` explicitly.

**Result.** PR #128 passed all CI jobs in [CI #489](https://github.com/Adityapawar5105/rebatehq/actions/runs/49602863452) on `e90d141`: unit tests, audit and build; database tests and the Chromium privacy and relay gates (invitation gate 9 checks, walkthrough gate with the legal links); the Firefox lab gate; the Playground gate (14 check groups in Chromium and in Firefox); and `verify`. The owner merged it (`feae1a5`), and `main` passed [CI #490](https://github.com/Adityapawar5105/rebatehq/actions/runs/49607702604) and [deploy smoke test #69](https://github.com/Adityapawar5105/rebatehq/actions/runs/49607702586).
