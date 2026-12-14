# Run MKTB on your own server

The installer builds the signed-in app and runs it with PostgreSQL, Auth, Storage and Realtime on one Docker host. You do not need Supabase Cloud, Vercel, SMTP or Git provider accounts. This public beta is for evaluation and early adoption. See [font configuration](FONTS.md) before setup. See [backup, restore and upgrade](SELF-HOSTING-MAINTENANCE.md) before storing real data.

## First installation

Choose a dedicated Docker Compose project. Setup creates the database. Use Linux with a POSIX shell, Docker Engine and Docker Compose v2.24 or newer. Allow enough memory for the Next.js build. Internet access is needed to pull images and npm dependencies. A fresh checkout should have no local secrets or data.

For a server, point a dedicated DNS name at the host and allow inbound TCP ports 80 and 443. Caddy terminates TLS. For local testing, use `http://localhost:3480` on the same machine as the browser. Plain HTTP is limited to loopback.

1. Copy the template and edit the two values.

   ```sh
   cp deploy/instance.env.example deploy/instance.env
   ```

   ```dotenv
   MKTB_URL=https://office.example.com
   MKTB_ADMIN_EMAIL=operator@example.com
   ```

   Use a bare origin without a path or trailing slash. Choose the address carefully. A browser's trusted keys and recovery checkpoints depend on the origin.

2. In a private terminal, run the installer.

   ```sh
   ./mktb setup
   ```

3. Open the one-time link, continue, set your password and complete your profile. The first account is the platform administrator and the owner of the default MKTB workspace. Use the workspace menu to rename the workspace and invite teammates. Send each invitation privately.

4. Run `./mktb doctor`. Confirm that all seven services are healthy and that no migrations are pending. Sign in again, create a test project and check that edits appear in a teammate's browser. Before using encrypted projects, save a [recovery phrase or vault](RECOVERY-VAULT.md) and preserve the [trusted checkpoints](E2EE.md) needed for recovery.

Setup reserves a random account ID and the chosen email before creating the Auth user. The link uses the password recovery screen. Repeating setup before the first sign-in can replace an expired link. After sign-in it does not issue another link or change the owner. A failed or cancelled installation must be retried with the original URL, email and state. An ordinary account cannot be promoted using this command.

## Operation

| Command | Effect |
| --- | --- |
| `./mktb status` | Show services and health |
| `./mktb doctor` | Check seven services, migration checksums, database privileges, private Storage and Realtime publication settings |
| `./mktb stop` | Stop containers while retaining data |
| `./mktb start` | Start previously built containers |
| `./mktb setup` | Install, retry setup or rebuild the same release |
| `./mktb backup` | Stop writes, create and authenticate an encrypted snapshot, restart and run health checks |
| `./mktb verify-backup <file>` | Authenticate an archive from `backups/` and print its release fingerprint |
| `./mktb restore <file>` | Restore the original release to an empty installation |
| `./mktb update` | Build the selected checkout, back up, migrate once and check health |

Caddy is the only published service. The browser uses `/backend` for Auth, REST, private avatar objects and Realtime WebSockets. Server-side requests use a private gateway listener. The marketing site, hosted legal pages, demo, and public registration are unavailable in self-hosted mode. Account setup does not give the platform administrator access to other tenants' projects.

The app runs with authentication enforced and CSP enabled. The browser receives the instance URL and an anonymous Supabase JWT. Database credentials and the privileged service JWT stay out of the browser and image build arguments. The stack uses the pinned Supabase services' shared-secret JWT mode. Keep the installation private to trusted administrators. The generated API JWTs expire after ten years. Plan coordinated renewal well before that date, including rebuilding the app with the replacement public key.

## State and optional services

- `deploy/.state/compose.env` contains generated credentials. Restrict it and `deploy/instance.env` to the operator. Keep an encrypted offline copy. Never paste Compose configuration output or one-time links into logs, tickets or screenshots.
- Keep the Docker project name stable. It defaults to `mktb`. Named volumes hold PostgreSQL data, PostgreSQL configuration, Storage files and Caddy certificates. Never remove volumes or regenerate credentials as a troubleshooting step.
- Back up the entire database, including Auth, the `mktb_deploy.history` ledger and signed key records, together with the Storage files, PostgreSQL configuration, deployment files and secrets. Quiesce writes for a consistent snapshot. Rehearse recovery on an isolated host with the same versions before upgrading. A stale restore can conflict with checkpoints already seen by clients. See [recovery](RECOVERY-VAULT.md) and [encryption](E2EE.md).
- Optional app secrets go in the ignored `deploy/optional.env`. Configure `INTEGRATION_ENCRYPTION_KEY` only for [GitHub or GitLab](INTEGRATIONS.md). For [Web Push](WEB-PUSH.md), supply the VAPID variables and `CRON_SECRET` and configure an external scheduler. Restart with `./mktb setup` after changing configuration.
- MCP is disabled in this distribution. The iOS association endpoint stays off unless you supply a compatible `IOS_APP_ID`. Invitations and administrator-assisted recovery work through manual links. This Compose file does not run a mail server.

## If setup fails

| Symptom | Check |
| --- | --- |
| Certificate or login redirect fails | Check the DNS name, HTTPS reachability, host clock and exact origin. Local testing uses `localhost` consistently. |
| Service unhealthy | Run `./mktb status` and `./mktb doctor`. Check disk space, memory and available ports. Avoid logging authentication requests. |
| Bootstrap refused | Check for existing users, the original operator address and previous setup state. Do not delete accounts or override roles. |
| Migration checksum mismatch | Restore the original release files. Never edit the ledger. Check for pending or reordered migrations and rehearse on a copy. |
| Avatars or live events fail | Verify Storage health, the private avatar policies, WebSocket forwarding and the insert/update publication. |
| Credentials missing | Restore `deploy/.state` from the matching backup before starting services. |

The installer is for a fresh, dedicated Supabase database. It refuses to adopt an existing MKTB database without its ledger. Do not point it at a hosted project.

## Disposable integration test

Use a separate fresh checkout with the local URL, `operator@example.invalid` as the email, and no existing instance state. Install Node.js 22.12 or later and run `npm ci`. Install Chromium with `npx playwright install chromium` or set `CHROMIUM_PATH` to an existing browser executable. The test creates accounts and uploads a small avatar. Do not open the first setup link yourself.

```sh
export MKTB_PROJECT=mktb-test-local
./mktb setup
node scripts/test-self-host.mjs
node scripts/security-browser-tests.mjs --self-hosted
node scripts/security-browser-tests.mjs --self-hosted --maintenance
./mktb stop
./mktb start
./mktb doctor
```

The browser suite creates synthetic owners and guests and tests encrypted project access, device approval, live edits, revocation and recovery. The maintenance run temporarily stops this instance, restores a copy at the same localhost address, tries a migration in the copy and starts the original again. Run these commands serially. The test accounts remain in the disposable project. Use `MKTB_TEST_SHELL` for the path to Git Bash on Windows.

Run `npm test` for translation checks and the isolated migration verifier.
