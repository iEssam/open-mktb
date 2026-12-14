# End-to-end encryption (per project)

To create an encrypted project, select **End-to-end encryption for tasks** in the new project form. The browser encrypts protected fields before sending them and decrypts them on an authorized device. The server receives ciphertext for those fields and can read the metadata listed below.

The switch is chosen at creation and cannot be changed afterwards (the database refuses it). Encrypting an existing unencrypted project is not built yet.

## What is and is not encrypted (encrypted projects only)

| Encrypted | Readable by the server |
|---|---|
| Task title and description | Project colour, status |
| Comments | Task key (e.g. ALF-12), status, weight, assignee, dates |
| Project name, project goal and sprint goals | |
| Title, description, room and link of meetings tied to the project | |
| Sub-task titles, task links | Sprint numbers, dates, committed weight, capacity |
| Nudge messages and replies | Who commented / nudged, and when |
| Text of a nudge reply inside the activity feed | Meeting times, kind, mode and participant list; meetings with no project; member names and profiles |
| The saved snapshot of a closed sprint (it contains whole tasks) | Which people are members of which project |
| Merge-request and Jira data attached to a task (it contains task titles) | |

Unencrypted projects use the signed-in account's workspace membership and project role. Team members can open them and work from a new browser without approving the device or transferring a setup code. Project supervisors manage membership in the Members tab. Older signed policies are retained for signature history. A browser that has previously verified a project as encrypted still refuses a response that presents that project as unencrypted.

Earlier versions stored project names, goals and meeting text in plaintext. Existing values remain readable until the next save of the project, sprint or meeting. That save encrypts the values. The database then rejects changes that would restore plaintext. If your device cannot unlock a project, you see **Locked project**. Only project members can read meetings linked to an encrypted project, even when other people appear on the participant list. Meetings without a project and meetings in unencrypted projects are unchanged.

## How it works

- **Content** uses AES-256-GCM (WebCrypto) with a fresh nonce on each write. New or changed revisioned fields use `e3.<key version>.<field revision>.<nonce>.<ciphertext>`. The authenticated data binds the table, project, row, field, key version and field revision. The codec also reads legacy `e1.` and `e2.` envelopes. [Envelope implementation](../lib/crypto/aead.ts)
- **Project key:** a random 256-bit key per project and version. It exists in the page's memory only and is rebuilt from key grants at load.
- **Key sharing:** each project key is wrapped (HPKE, RFC 9180, X25519 + HKDF-SHA256 + AES-256-GCM) for every trusted device of every member, and for each member's recovery key. Wrapped keys live in `project_key_grants`.
- **Accounts** use an Ed25519 root to authorize the device directory and recovery material. Managed devices have their own signing key for ordinary signed operations and an X25519 encryption key. The browser stores device keys in IndexedDB.
- **Trust** comes from independently verified device-directory checkpoints and from authorized identities in the verified project policy. Clients check signatures and reject rollback relative to a trusted or previously observed checkpoint. [Invitation and project trust](MEMBER-ONBOARDING.md) · [Security remediation](../SECURITY.md)
- **Libraries:** WebCrypto, `@hpke/core` + `@hpke/dhkem-x25519`, `@noble/curves`, `@scure/bip39`. No custom primitives.

Code: `lib/crypto/` (primitives, devices, project keys, runtime), `lib/data/supabase/codec.ts` (row encryption), `lib/data/supabase/index.ts` (when to encrypt, rotate and grant).

## For users

- **First use** — Open **Encryption and devices** in the user menu. The browser creates your keys and shows your **24-word recovery phrase once**. Write it down and confirm the three requested words.
- **Save the phrase** — After confirmation, download an encrypted [recovery vault](RECOVERY-VAULT.md) protected by a separate backup password, or keep a paper copy. You can create a vault later by entering your saved phrase on the same page. The browser checks it locally. On Windows, the optional PowerShell module can also store a device-bound copy.
- **New browser:** ask for approval from a trusted device (compare the short fingerprint on both screens), or enter the recovery phrase (typed, or opened from a vault file). A current device-directory fingerprint is still required either way.
- **Added to an encrypted project.** Set up a trusted device, verify the supervisor's invitation code and return your join code. The supervisor verifies it before adding you and sharing the project key. [Encrypted project invitations](MEMBER-ONBOARDING.md)
- **Removed from a project:** you lose access to everything saved afterwards (the key is rotated).
- **Lost all devices and the phrase** — You can start over with new keys. For accounts with a device directory, a platform administrator must verify your identity through a separate channel and select **Approve encryption reset** in user management. Approval lasts 24 hours and works once. Administrators cannot approve their own resets. Your projects stay locked until a supervisor independently verifies and accepts your new fingerprint. You cannot recover projects where you were the only supervisor.

## What it protects against, and what it does not

Someone with read access to the database, backups or logs sees ciphertext for protected fields. That includes an operator or someone using a leaked service key. The metadata and legacy plaintext described above remain readable.

The following risks remain.
- **Hostile code in the page.** The keys are in memory while you work. A script injected into the page, or a malicious deployment of this app, could read them. Mitigations: a nonce-based Content-Security-Policy (see below), non-extractable device keys, and no third-party scripts. This is inherent to any web-based E2EE.
- **A malicious member corrupting content.** The server cannot tell ciphertext from random bytes, so a member can store text nobody can decrypt. The app hides only that row and tells the user (it does not lock the project), but it cannot prevent it.
- **Readable metadata** remains available to accounts with database access under the applicable workspace and project policies. Untied meetings and legacy plaintext fields may also be readable. See the table above.
- **Account access on a trusted browser.** Ordinary sign-out clears decrypted data and project keys from memory but keeps the browser's device key. On a shared computer, choose **Sign out and forget this device** in Settings or use a separate operating system or browser profile.
- **Withholding and freshness.** An isolated device cannot detect a newer state it has never observed. First contact and recovery depend on a trusted checkpoint. [Checkpoint limits](../SECURITY.md)
- **Content someone already saw.** Rotation protects what is written afterwards; a removed member keeps what they downloaded.
- **Loss of every key.** There is no admin escrow, by design. Without a device or the phrase, the content cannot be recovered by anyone.
- **Search.** There is none on the server; search runs in the browser on decrypted data.

## Safari device-key storage

Safari stores an X25519 `CryptoKey` in IndexedDB without error but reads it back as `null`, so the device key cannot be kept there directly. On browsers that fail a runtime probe (`lib/crypto/keyStorageSupport.ts`) the app instead:

1. generates the device key extractable, **in memory only**, just long enough to wrap it;
2. wraps it (AES-256-GCM, random 96-bit IV, the account id as authenticated data) with a non-extractable AES key that is itself kept in IndexedDB;
3. on load, calls `unwrapKey(..., extractable: false)`, so the page never sees the key bytes.

Limit: script running in this site's origin can read the wrapping key and ciphertext and call `unwrapKey` with `extractable: true`, then keep a copy of the device key after its access ends. Other browsers keep the key non-extractable, so hostile script there can use it but not copy it. The mitigations are the same as above (CSP, no third-party scripts, dependency upkeep), plus revoking the device and rotating project keys after any suspected compromise. The signing key (Ed25519) and recovery authority are stored directly and are not affected.

## Server-side rules (Supabase)

All of it is in `supabase/migrations` (`npm run verify:migrations` rebuilds and checks it). In short:

- `projects.encrypted`, `projects.key_version`; a trigger forbids changing `encrypted` and lowering `key_version`.
- `project_key_grants` (wrapped keys; read by the recipient or a project supervisor; written by a supervisor, or by a member for their own devices); realtime enabled.
- `user_keys`, `user_recovery`, `user_devices` with row-level security and guard triggers (a second device cannot mark itself active; device keys and owners are immutable).
- Device-directory writes go through `/api/security/directory`, which checks the root signature of the directory and of the recovery public key before calling `commit_device_directory_verified` (service role only; authenticated users cannot call it, and a managed account's `user_recovery` row cannot be deleted directly). SQL still enforces the transition rules and atomicity. Replacing the identity key needs proof or approval: an older account without a directory must sign the new key with its current identity (a stolen session cannot), and an account with a directory needs the one-time platform administrator approval described above. Platform administrator actions (recovery links, reset approvals and their use) are written to a persistent audit log (ids and times only), readable by a platform administrator at `/api/admin/audit`. Not covered: someone who creates the very first identity for an account that has none yet.
- A trigger on tasks, sub-tasks, links, comments, nudges, activity and sprints that **rejects any plaintext content** in an encrypted project. It cannot verify the ciphertext, but it catches a client that forgets to encrypt.

## Content-Security-Policy

`middleware.ts` sets a per-request nonce policy: scripts need the nonce (`'strict-dynamic'`), inline event handlers are blocked, connections are limited to this site and the Supabase project, and the page cannot be framed. Inline **styles** are allowed (React and motion write many); they cannot run code.

Note: `'strict-dynamic'` lets already-trusted scripts load further scripts. That is intended; it is what lets Next.js load its chunks. It does not allow injected markup to run.

In development the policy also allows `unsafe-eval` and local websockets (Next's hot reload).

## Testing

Run the [disposable browser tests](SELF-HOSTING.md#disposable-integration-test) to check encrypted collaboration and recovery.
