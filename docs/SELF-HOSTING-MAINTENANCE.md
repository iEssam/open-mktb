# Backup, restore and upgrade

These commands are for the [single-server installation](SELF-HOSTING.md) with local Docker volumes. Use a dedicated checkout and the same Docker context, operating system user and Compose project throughout. Never run two operators against the same volumes. Plan downtime and disable external writers and schedulers first.

## Before the first backup

Record the exact release tag or Git commit and keep a clean copy of its source, lockfile and pinned images offline. If you installed from an archive, retain the verified archive and its checksum. Save the original domain, ports and architecture. The fingerprint in `deploy/.state/release` identifies the build inputs and CPU architecture. An archive contains data and configuration, **not the application source or images**.

Use this chain only on a fresh database or a previous release from this same distribution. Do not register an existing private or hosted database.

Keep trusted browsers, user recovery phrases or vaults and current independent verification checkpoints. The server snapshot saves encrypted content, device directories, signatures and wrapped grants. **It cannot replace a user's device keys or recovery material.**

## Make and check a backup

```sh
./mktb doctor
./mktb backup
./mktb verify-backup backups/mktb-YYYYMMDDTHHMMSSZ.mktb
```

Replace `mktb-YYYYMMDDTHHMMSSZ.mktb` with the filename printed by `./mktb backup`. The first run generates `deploy/.state/backup.key`. Store this 32-byte binary key separately in a secure offline location. Keep it unchanged for all backups made with it. Copy the archive off the server and authenticate the copied file with the saved key on the recovery machine. Never commit keys, archives or environment files.

The command stops the stack, checks that no container still uses the volumes, and archives PostgreSQL including Auth and migration history, database configuration, Storage files with extended attributes and Caddy certificates. It includes `instance.env`, `.state/compose.env`, the release fingerprint and `optional.env` if present. It streams a compressed tar archive through AES-256-GCM with a fresh nonce, authenticates the result before renaming it, then starts the existing containers and checks health. An interrupted `.partial` file is unusable. If backup fails after shutdown, correct the problem and use `./mktb start` followed by `./mktb doctor` before retrying.

Schedule backups according to the amount of lost work you can tolerate. Keep multiple generations, one offsite and one before each update. Monitor exit status, free space and the age of the newest verified backup. This single-stream format supports compressed archives under 64 GiB. Allow space for the archive, a temporary encrypted copy inside Docker during restore, restored volumes and image builds. Authentication checks integrity. Only a full rehearsal verifies recovery.

## Restore to an empty installation

Use a separate, isolated machine with the **same release, architecture and origin**. Never let two copies receive live traffic, send notifications or contact external integrations. For a rehearsal, isolate DNS and outbound connections and use test clients. Do not replace the original server's data.

1. Obtain the matching clean release. Leave `deploy/instance.env`, `deploy/optional.env` and `deploy/.state/compose.env` absent. Do not run setup.
2. Create `backups/` and `deploy/.state/` with operator-only access. Place the archive under `backups/` and the original binary key at `deploy/.state/backup.key` with mode 0600. Choose an unused `MKTB_PROJECT` on this host and keep using it.
3. Run the following commands with the real filename.

```sh
./mktb verify-backup backups/mktb-YYYYMMDDTHHMMSSZ.mktb
./mktb restore backups/mktb-YYYYMMDDTHHMMSSZ.mktb
./mktb doctor
```

The restore checks authentication and the release before creating volumes. It rechecks a private copy before extracting it, preserves database roles and user IDs, verifies the existing ledger and starts without issuing a setup link. On failure retain the old installation and inspect the error. Retry in a new empty project and checkout. Never merge two data directories.

4. Verify login, workspace memberships, avatar reads and a live edit in two clients. Check decryption from a previously trusted browser and test user recovery with independent checkpoints. Keep all writes isolated until you decide to cut over. Record the recovery time and snapshot timestamp.

## Upgrade and rollback

1. On a copy, rehearse the restore and the intended upgrade. Review release notes and check disk space. Block traffic for the entire cutover. Make a verified backup on the original release and keep it and its key off-host.
2. Select the reviewed target tag or commit in the same checkout. Preserve ignored state and the project name. `./mktb update` uses the selected checkout. It never pulls a moving branch. A PostgreSQL image change requires a separately planned database migration.
3. Run `./mktb update`. It builds the new app while the previous app still runs, checks health and takes another verified cold backup. With writers stopped, it builds the migration operator, verifies the applied SQL prefix, applies pending migrations in one transaction, then starts the app and checks health. Confirm the expected migration count, repeat the client checks and reopen traffic only after success.
4. If the application build fails before shutdown, the installed containers stay up. If migration or subsequent checks fail, confirm services are offline with `./mktb stop` and keep the failed volumes and `deploy/.state/incomplete` for diagnosis. Restore the pre-update archive into an empty installation of the **previous** release. Switching the application checkout alone cannot undo a database migration. If interrupted, confirm no operator or helper container is running before removing an abandoned empty `deploy/.state/maintenance.lock` directory.

Rollback loses every write after the snapshot. A restored server may be older than signed history seen by a device. If a client rejects a checkpoint, keep it intact and locate a newer consistent backup. Do not reset identities or erase browser storage to suppress verification errors. See [encryption](E2EE.md) and [recovery vaults](RECOVERY-VAULT.md).
