# Failed saves keep their cause (QA report of 10 December 2026, RHQ-03)

The independent QA report said a vault showed "The change is in memory but could not be saved. Free disk space and
retry Save", that the next guardrail save was then refused with "Save the pending change first", and that the host had
about 204 GiB free. It happened in long journeys run while other QA browsers were open, and not in a fresh vault.

## What is and is not a defect

- **By design:** after a failed save the vault must be saved before the next change (`writable()` in
  `lib/vault/service.ts`), so the second refusal is correct. Its text now says how: "use Retry Save".
- **A real gap:** `save()` ended in a bare `catch`, so whatever the browser said was thrown away and the person was
  always told to free disk space. With 204 GiB free that advice was wrong, and nothing could say what the cause was.
- **Not reproduced:** QA's journey (`qa-journey.mjs`, 21 steps from import to price grid) was run once on this
  branch, alone, in one fresh browser context. All 21 steps passed and no save failed. So the failure needs
  something that run did not have. The cause is not established.

## One cause that is plausible, measured here

A Chrome context that is not persistent (Playwright's `browser.newContext()`, like a private window) reports a
storage quota of 10,240 MiB in `navigator.storage.estimate()`, but one OPFS file write failed with
`QuotaExceededError` after 480 MiB. A persistent profile took 640 MiB, the most the probe tried, with no error. So the
quota the app can read does not describe what a private or test window will really accept, and the free space on the
disk does not matter there. A vault keeps three snapshots, so a large vault in such a window can reach the hidden
limit. This does not explain a small vault in QA's Harbor journey, so it is one candidate, not the answer.

## Change

- `lib/vault/save-errors.ts`: the cause is read from the browser's error `name` only, never the message, which can
  be built from user data. `QuotaExceededError` is "quota"; `NoModificationAllowedError`, `InvalidStateError`,
  `NotReadableError` and `AbortError` are "busy" (another window has it open, or the profile is busy);
  `NotAllowedError` and `SecurityError` are "blocked"; anything else is "other".
- A save is tried again twice, after 300 ms and 1.2 s, when the failure is "busy" or "other" (it may pass, and
  `VaultStorage.publish` removes its own partial file before it throws, so a retry is safe). A full store or a
  refusal is not retried: that would encrypt the whole vault again only to fail the same way.
- Each cause has its own message (`vault.save.quota`, `vault.save.busy`, `vault.save.blocked`, and the old text for
  "other") in English, Spanish and French. All still say the change could not be saved, keep "Do not close this
  tab" and say the previous encrypted snapshot is safe. The quota message names private and guest windows. The
  browser gate's check for the alert text and its Retry Save path are unaffected.
- No schema, migration, command or licence change.

## Checked

- `tests/save-errors.test.ts` (5 tests): names map to causes and the message is never read; each cause has its
  own message that still says it could not be saved; a busy failure succeeds on the third try after 300 ms and 1.2 s;
  the last error is thrown unchanged after three tries; quota and refusals are tried once, unknown errors three times.
- Typecheck clean; 83 JavaScript and 496 TypeScript tests pass, including the i18n and theme tests.
- QA's journey on this build, alone: 21 of 21 steps pass, no page error.

## Not verified

- CI: all five checks passed in [CI run 48516303678](https://github.com/Adityapawar5105/rebatehq/actions/runs/48516303678) (10 December 2026) and the change merged as PR #91.
- The new messages were not seen in a browser. The existing gate's injected quota failure should now show the
  "quota" message; that run is CI's.
- The cause of the QA failure. If it comes back, the message now says which of quota, busy or blocked it was, which is
  what is needed to tell test-harness collisions (several browsers on one profile, or one machine under memory
  pressure) from a product fault.
- A real second tab holding the vault while this tab saves. The lease (`navigator.locks`) already stops a second
  tab from unlocking the same vault; that is covered by the existing worker check, not by this change.
- Spanish and French wording has had no native review.
