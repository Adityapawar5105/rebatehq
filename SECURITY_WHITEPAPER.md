# RebateHQ: security in plain language

5 November 2026 · Engineering evidence, not a certification or independent audit.

**Your working files stay in the local vault flow.** Imports, margin analysis,
pricing changes and reports run in a browser worker. The authenticated privacy
test checks unique private values against request URLs, headers, bodies and
console output. It passed on a real **local** Supabase sign-in, not a hosted
deployment. [Test](https://github.com/Adityapawar5105/rebatehq/blob/ade310e/scripts/test-vault-browser.mjs)
· [CI #75](https://github.com/Adityapawar5105/rebatehq/actions/runs/41989796464).

**Saved vaults and vault backups are encrypted.** The tested format uses
AES-256-GCM authenticated chunks and a key derived on the device with
PBKDF2-SHA256 at 600,000 iterations. Working data is held in memory. Tests reject
a wrong passphrase, modified chunks, changed scope and damaged files. Encryption
cannot rescue a weak passphrase; keep a long, unique phrase and a separate backup.
There is no recovery escrow. An optional [recovery code](docs/VAULT_RECOVERY.md)
enrolls the current vault in a second envelope format. It protects a random
data key with separate passphrase and recovery-code wraps. Email verifies
account access in the app. A matching encrypted file and its recovery code
are sufficient to decrypt the file offline. Protect the code as a password.
The older CI evidence below predates this feature.
[Tests](https://github.com/Adityapawar5105/rebatehq/blob/ade310e/tests/vault.test.ts)
· [CI #75](https://github.com/Adityapawar5105/rebatehq/actions/runs/41989796464).

**Recovery keeps an earlier encrypted save.** Tests cover interrupted writes,
retained generations, a killed tab, simulated quota pressure and encrypted backup
restore. The audit chain detects modified, missing or reordered entries relative
to its saved tip. It does not prove that a keyholder has never rewritten a whole
vault or replayed an older valid backup. Physical crash and full-disk recovery
remain manual checks.
[Tests](https://github.com/Adityapawar5105/rebatehq/blob/ade310e/tests/browser/vault-worker.ts)
· [CI #75](https://github.com/Adityapawar5105/rebatehq/actions/runs/41989796464).

**The cloud handles identity and access metadata.** Database tests check tenant
isolation, a restricted application role, exact grants and an append-only server
audit log: 156 checks on a fresh database and 159 in local restore mode (26 Nov 2026; 113 and 116 when this page was first written). These
are separate from the local vault's hash chain.
[Database suite](https://github.com/Adityapawar5105/rebatehq/tree/ade310e/supabase/tests)
· [CI #75](https://github.com/Adityapawar5105/rebatehq/actions/runs/41989796464)
· [Restore #18](https://github.com/Adityapawar5105/rebatehq/actions/runs/41979671868).

**Licences do not give us a decryption key.** Tests cover signed licence scope,
forgery, expiry and revoked-device read-only recovery. Refresh is every five
minutes while running; offline permission can last up to 24 hours. Revocation
is not remote wipe and cannot erase data already opened or exported.
[Tests](https://github.com/Adityapawar5105/rebatehq/blob/ade310e/tests/licence.test.ts)
· [CI #75](https://github.com/Adityapawar5105/rebatehq/actions/runs/41989796464).

**A cloud copy of the vault is optional, and off today (24 Dec 2026).** It needs
three yeses: the server's switch, the Owner's setting for a team that shares, and
the person's own setting on that computer. Professional and Scale only. When it is
on, this computer sends the vault as it already encrypts it for its own disk, in
pieces of 1 MiB, each encrypted once more under a key made from a random half that
our server keeps. The person's other computers can fetch it after an Owner approves
them; the last three copies are kept, and the person can delete them at any time.

*What we hold:* the encrypted copy, and the server's half of the outer key. So we
could remove the outer layer, never the inner one: that takes the person's
passphrase or recovery code, which never reach us. *What each half is worth alone:*
somebody who steals only the stored pieces has nothing to try passphrases against.
Somebody who has both the pieces and our half still has to guess the passphrase, at
600,000 PBKDF2 rounds a try; a short or common one can be guessed, a long unique one
cannot in practice. *What we also see:* who keeps a copy, from which computer, how
large it is and when it was saved. *What nobody can undo:* without the passphrase
and the recovery code the copy opens for no one, us included.

Tests plant marked customers, prices, costs and a note in a vault, open it on a
second computer from the copy, and search every stored piece, every database table,
the logs of the app and of each local Supabase service, and the browsers' traffic
for them. This ran on a **local** stack; the hosted services' own logs are not
covered, and an independent review is still owed.
[Search](scripts/readable-scan.mjs) · [signed-in test](scripts/test-cloud-copy-auth.mjs)
· [rules and open points: R39, R43, R44](./SECURITY_REVIEW.md).

**Signing out can take the vault along.** On a borrowed computer, Sign out offers to
remove the vault. Without a confirmed cloud copy it asks for the workspace name first.
Files a person downloaded stay, and the browser may keep deleted, encrypted blocks on
the disk for a while.

**Engine assets are checked before use.** The vault verifies embedded hashes
before running its self-hosted DuckDB child worker and WASM. Browser tests reject modified
assets; unit tests also check that authentication logs discard arbitrary and
nested fields. This still trusts the app deployment and its embedded hashes.
[Tests](https://github.com/Adityapawar5105/rebatehq/blob/ade310e/tests/security-review.test.ts)
· [CI #75](https://github.com/Adityapawar5105/rebatehq/actions/runs/41989796464).

**Important boundaries.** Ordinary reports/ERP exports are plaintext files you
choose to create. Identity, licences and authentication records reach the control
plane. The historical server business tables were dropped (chunks 6R and 8R) and
the legacy switch is retired; retired business APIs return 410. We make no app-wide
“nothing ever leaves your device” claim. A compromised computer, extension or
application origin can read an unlocked vault. Team sharing is off unless `RELAY_ENABLED` is set. When it is on, encrypted copies of the shared data
(prices, items, customers, guardrails and, for roles with cost, costs) are stored as AES-GCM chunks in a private
Supabase Storage bucket, a Realtime channel per pack carries only a version number, and the vault worker holds the
person's own session token to reach both. The relay and sharing migrations passed CI and Restore Drills; the
independent review of sharing is still owed, so no sharing privacy claim is made here. Hosted sign-in, independent review and real crash/picker
checks remain unverified.
[Boundary tests](https://github.com/Adityapawar5105/rebatehq/blob/ade310e/tests/http-boundary.test.js)
· [CI #75](https://github.com/Adityapawar5105/rebatehq/actions/runs/41989796464).

Detailed findings, owners and review dates: [security review](./SECURITY_REVIEW.md).


## Browser and currency scope — 7C-3a

Chrome and Edge remain primary desktop targets. Firefox is supported: its required 44-check lab/privacy gate passed in [CI #108](https://github.com/Adityapawar5105/rebatehq/actions/runs/42444422694) on `155188f`, 8 November 2026. The authenticated Chromium vault gate passed 46 checks and the authenticated local-Supabase relay gate passed 11. Safari is not supported. The Firefox fault checks use worker termination and test-only OPFS quota errors because CDP is Chromium-only; they do not prove physical crash or disk-full recovery. A Windows SideBySide/mozglue launch issue was fixed by one browser-package reinstall; application verification is recorded separately in the chunk record.

Workspace currency and per-batch manually supplied FX live only in the encrypted local vault and worker. Rates are not fetched or uploaded. Exact conversion produces integer cents; existing vaults default to USD without rewriting numbers. Currency changes with business data are blocked to prevent relabelling. See [part a verification](docs/evidence/CHUNK_7C3_VERIFICATION.md) for evidence and unverified limits.

These results cover the local vault/relay flows, not hosted sign-in or an unqualified app-wide privacy claim. Headed browser and native prompt checks, physical recovery and real ERP round trips remain unverified.
