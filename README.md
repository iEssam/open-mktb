# MKTB

**[MKTB — First Public Release](RELEASE.md) · v0.1.0-beta.1 · Public Beta**

Source-available · Self-hosted

MKTB is a team workspace for projects, tasks, sprints and Planning Poker. Work in Arabic or English, invite teammates and follow changes in real time. You can enable [end-to-end encryption](docs/E2EE.md) when you create a project.

This beta is for evaluation, early adoption and community feedback. Use sample data while testing. Avoid sensitive or mission-critical production workloads.

## Quickstart

Start with a fresh copy of the source on Linux with Docker Engine and Docker Compose v2.24 or later. Setup downloads dependencies and service images from upstream registries, builds MKTB locally and runs the app, PostgreSQL, Auth, Storage and Realtime on one host. No hosted MKTB account is required.

**Use a new database.** Never apply these migrations to a hosted instance or a private evaluation database. Keep the instance URL stable because browser trust and recovery checkpoints depend on it.

1. From the extracted source directory, copy the example configuration.

   ```sh
   cp deploy/instance.env.example deploy/instance.env
   ```

2. Edit `deploy/instance.env`. Set `MKTB_ADMIN_EMAIL` to the first administrator's email address and choose the appropriate `MKTB_URL`.

   | Installation | Example URL | Requirements |
   | --- | --- | --- |
   | Local evaluation | `http://localhost:3480` | Open the browser on the Docker host. |
   | Dedicated server | `https://office.example.com` | Use your own hostname, point DNS at the server and allow inbound TCP ports 80 and 443. |

3. Run setup in a private terminal. Keep the one-time link and generated credentials private.

   ```sh
   ./mktb setup
   ```

4. Open the link, set a password and complete your profile. Run the health check.

   ```sh
   ./mktb doctor
   ```

5. Sign in again and create a test project. Use the workspace menu to invite a teammate, share their invitation privately and check that both browsers receive changes.

If setup fails, follow the [troubleshooting guide](docs/SELF-HOSTING.md#if-setup-fails). Keep the original release files, make an [encrypted backup](docs/SELF-HOSTING-MAINTENANCE.md) and store the backup key separately. Test a restore before relying on the installation.

## Guides

- [Install and operate MKTB](docs/SELF-HOSTING.md) · [Back up, restore and upgrade](docs/SELF-HOSTING-MAINTENANCE.md)
- [Invite members to encrypted projects](docs/MEMBER-ONBOARDING.md) · [Understand encryption limits](docs/E2EE.md) · [Create a recovery vault](docs/RECOVERY-VAULT.md)
- [Connect GitHub or GitLab](docs/INTEGRATIONS.md) · [Configure Web Push](docs/WEB-PUSH.md)
- [Configure local fonts](docs/FONTS.md) · The default fonts are Geist and IBM Plex Sans Arabic.

## Distribution and licensing

MKTB ships as source with licensed font assets. Operators build their own containers. Read the [software license](LICENSE), [brand policy](TRADEMARKS.md) and [third-party notices](THIRD-PARTY.md).

You may run and modify MKTB privately for personal or internal use. Redistribution must be free. Supply complete corresponding source for modified copies and identify them as unofficial. Paid installation, consulting and maintenance are allowed on customer-controlled infrastructure. Sales and third-party hosting or managed services, even free ones, require written permission.

## Contact and contributions

Read the [contribution guide](CONTRIBUTING.md) before submitting changes. Send [private security reports](SECURITY.md), commercial licensing requests and general inquiries to [hello@molham.studio](mailto:hello@molham.studio).

Copyright © 2026 Essam Alghamedi. MKTB is a Molham Studio product.
