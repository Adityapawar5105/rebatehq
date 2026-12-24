# Recover access to a local RebateHQ vault

## Before you need recovery

1. Unlock the correct workspace and verify an encrypted backup. Keep the original passphrase for existing backups.
2. A new vault shows its recovery code while you create it (since 22 Dec 2026) and is not created until you type the last four characters back. An older vault, or one whose passphrase was changed or recovered, shows a card on Home: choose **Set up a recovery code**, there or on the passphrase page in Settings. Store it in a private password manager or offline location separate from the backup. Do not email the code or share it with support.
3. For an existing vault, type the last four characters of the code and your current passphrase within five minutes. Wait for the active message. Generating a code alone does not enable recovery.
4. Download a new encrypted backup and test it in a separate browser profile under the same user and workspace. Backups made before enrollment cannot use the new code.

## When the passphrase is lost

- Keep any unlocked device open. Preserve the original browser profile. Avoid clearing site data or erasing the vault.
- If the recovery screen reports no local vault, check your account, workspace and original browser profile. Leave recovery to create an empty vault only if you intend to start over.
- In the original browser, select **Forgot your passphrase?** and **Verify by email**. Enter your account email. Open the sign-in link in this browser, or type the 6-digit code from the email, return to the same workspace and select **Forgot your passphrase?** again. A recent email sign-in lets you skip the extra email.
- Within ten minutes of email verification, enter the saved code and a new passphrase of at least 12 characters twice. Select **Reset and open vault**. Use a fresh, unique phrase.
- On a replacement computer, use the recovery option beside backup restore in an empty profile. Select an encrypted backup made while the matching code was active. You can only recover through the time of that backup. The code does not fetch files.
- Check the audit chain and balances, lock and reopen, then activate a fresh recovery code and download a new backup. A regular passphrase change also retires the active code.

### If you keep a cloud copy

Cloud copies are off on the hosted app today (24 Dec 2026). This is how they work once they are on: RebateHQ's operator switches them on, the Owner allows them for a team that shares, and each person turns them on under **Settings › Cloud copy**.

- **On a new computer:** sign in, wait until an Owner has approved it, and choose **Download your vault**. Enter the passphrase you use on your other computer. A download that was interrupted goes on where it stopped.
- **With a forgotten passphrase:** choose the recovery code there and set a new passphrase. The code has to be the one that was active when the copy was saved.
- **If another computer saved a newer copy,** this one says so and takes no changes until you have it. If both changed, you save a file of this vault first.
- **After a new passphrase** the copies that open with the earlier one are deleted once the new copy has arrived.
- **What it does not do:** it does not replace a backup file on a disk of your own. It is locked like the vault itself: without the passphrase **and** without the recovery code nobody can open it, on any computer, and we cannot either. An unlocked vault that is still open somewhere is then the only way to save the data.

If enrollment never completed and neither a working passphrase nor an unlocked copy exists, email cannot recover the encrypted data. A valid writable licence is required to change the local key. Keep the original files if recovery fails.

## Trust model and failure boundaries

Email authentication uses the normal account sign-in flow. The recovery form checks recent OTP or magic-link authentication for the signed-in identity. It is an app-level check. A person with both the encrypted file and its code can decrypt offline. No passphrase email or remote wipe is involved. Without a cloud copy nothing of the vault or its key is on a server. With one, the server keeps the encrypted vault and one random half of an outer key; both together still need the passphrase or the recovery code. The app gives that half only to an approved computer of the same person (we, who run the server, hold it too), and it is of no use for a backup file or for the vault on a disk.

A vault made before 22 Dec 2026, or one whose code was retired, uses a passphrase-derived AES key. Set-up and enrollment create a random 256-bit data key. Two AES-GCM slots independently protect that key using PBKDF2-SHA256 with 600,000 iterations, separate salts, random 96-bit wrapping IVs and authenticated purpose, workspace/user scope and key ID. The 160-bit code comes from browser cryptographic randomness. The authenticated chunk header includes both slots and the sequence. Old clients cannot open format 2. Keep a compatible client available.

The worker authenticates the current snapshot before enrollment. A credential change writes a new snapshot and verifies the entire encrypted file before publishing its head. A verified rotation does not offer the previous credential as a fallback. Recovery creates a new passphrase-derived key, removes local predecessors and requires re-enrollment. The application records the local change in its audit chain. Existing exports and copies on other devices retain their original credentials. A valid older backup can be restored deliberately. There is no independent server record of the latest local generation, unless a cloud copy is kept: then the server numbers the copies, and a computer that is behind says so.

The app cannot protect against a compromised endpoint, browser extension, malicious delivered code or someone who already has decrypted records. Verify on a second physical device and obtain independent security review before relying on recovery for customer balances.

## Replacing a vault

Save the safety copy and check that the encrypted file is present before confirming. A later vault change invalidates the copy for replacement. Download again if prompted. Use the selected backup’s passphrase. Leave the tab open while RebateHQ checks the file, verifies the workspace and audit history, restores records and saves the vault. Compare the final sales, item and customer counts against your source.

## Reproducing pilot timings

Run `node scripts/pilot-lab.mjs --restore-sizes` from the configured test checkout. Each synthetic size has three timed restores from the same encrypted backup, with a fresh service and cleared test scope each time. Measurements include initialization, restoration, totals and audit verification. They exclude file selection, generating the file and resetting the test scope. See `test-results/restore-*.json`. The separate `--scale` check still tests two million stored rows and credits.
