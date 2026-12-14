# Recovery vault

A `.vault` file keeps the 24-word recovery phrase, encrypted with a **backup password** the user chooses. The browser creates and opens vault files. The Windows PowerShell module opens an existing vault and can keep a device-bound copy. Creating or opening the vault keeps the file, phrase and backup password local. [Browser implementation](../lib/crypto/vault.ts) · [PowerShell module](../public/tools/AlMaktabVault.psm1)

## Back up or restore a phrase

| Who | Where | What happens |
|---|---|---|
| New user | `/security` after confirming three words | Download a vault or confirm that you will keep the words on paper. |
| Existing user | `/security` → **Recovery phrase backup** → **Create a backup from my saved phrase** | Enter your saved phrase. The browser verifies the registered recovery public key and identity signature locally before offering the download. It makes no server requests or changes. |
| Anyone with a vault | `/security` → **Verify a backup** | Enter the backup password to check whether the vault matches your account without displaying the phrase. |
| New browser | `/security` → **Recover with phrase** → **Or open a backup file** | Open the vault to fill in the phrase. You still need a current trusted device-directory checkpoint. |

Rejections for the existing-user check (each has its own message): not 24 words, a word not in the list (with its position), checksum failure, a valid phrase that does not match the account's registered key (old setup or another account), an account whose recovery key has no identity signature.

## File format (v1)

JSON:

```
{ format: "almaktab-vault", v: 1,
  kdf: { name: "PBKDF2-SHA256", iter, salt },      // iter 1,000,000 when created; 100,000–10,000,000 accepted
  cipher: "AES-256-CBC+HMAC-SHA256", iv, ct, mac,
  hint: { rk, created } }                           // rk = first 8 bytes of SHA-256(recovery public key), base64url
```

- `master = PBKDF2-SHA256(NFKC(password), salt, iter) → 32 bytes`; `enc` and `mac` keys = HKDF-SHA256(master, info `almaktab-vault-v1|enc` / `|mac`).
- Plaintext is `{phrase, userId}` as JSON, 2-byte length prefix, zero-padded to 512 bytes (the file size does not depend on the phrase).
- `mac = HMAC-SHA256(macKey, "almaktab-vault\n1\n<kdf.name>\n<iter>\n<salt>\n<rk>\n<created>\n<iv>\n<ct>")`, checked before decrypting. A wrong password and a modified file give the same error.
- AES-CBC + HMAC (not GCM) because Windows PowerShell 5.1 has no `AesGcm`.
- `hint` is not secret. It lets the app say "this file is from an older phrase" without a password.

## Windows copy (optional)

`Import-AlMaktabVault .\file.vault` checks the password, then stores the **still-encrypted** vault under Windows DPAPI (current user) at `%LOCALAPPDATA%\AlMaktab\vault.dpapi`. `Show-AlMaktabPhrase` needs that Windows profile and the password. `-Path` opens any `.vault` on any Windows PC without DPAPI. The module refuses to show the phrase when PowerShell transcription is enabled, outside the console host, and never puts the phrase in output, the clipboard, a file or an environment variable. Nothing secret is typed on a command line.

Verify that the downloaded module came from the intended release before unblocking it. Then run `Unblock-File .\AlMaktabVault.psm1; Import-Module .\AlMaktabVault.psm1`.

## Threat model

- **Stolen `.vault` file:** offline guessing of the password. 1M PBKDF2 rounds, 12-character minimum, and a suggested 5-word passphrase slow this but don't stop a weak password.
- **Stolen DPAPI copy:** useless outside the Windows profile, and still needs the password.
- **Malware running as the user, or hostile page code while typing** can capture the phrase or password. [Security limitations](../SECURITY.md)
- **Lost profile or PC:** the DPAPI copy is gone. The portable file is the real backup.
- **Lost password:** the vault is unrecoverable. We cannot reset it.
- **Memory:** JS strings can't be zeroed. The app drops references and clears fields and inputs; it does not claim to wipe memory.
- **Freshness:** the vault carries no directory checkpoint, on purpose (a stored one would be stale). Recovery still needs a current checkpoint (`acceptDeviceCheckpoint`). Recovery with no trusted checkpoint left is unavailable.
- **Identity reset** — A new phrase invalidates earlier vaults for this account. Use **Verify a backup** to check for a mismatch.
