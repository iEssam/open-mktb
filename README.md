<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/readme/logo-dark.png">
    <img src="docs/readme/logo-light.png" width="200" alt="MKTB (المكتب)">
  </picture>
</p>

<p align="center">
  <b>A calm workspace for software teams, made Arabic-first.</b><br>
  Projects, sprints, Planning Poker and calendars in Arabic and English, with optional end-to-end encryption.
</p>

<p align="center">
<picture><source media="(prefers-color-scheme: dark)" srcset="docs/readme/overview-ar-dark.webp"><img src="docs/readme/overview-ar-light.webp" width="74%" alt="Project overview in Arabic: sprint progress, scope changes and blockers"></picture>
<picture><source media="(prefers-color-scheme: dark)" srcset="docs/readme/phone-home-en-dark.webp"><img src="docs/readme/phone-home-en-light.webp" width="23.1%" alt="Home on a phone in English"></picture>
</p>

<p align="center">
<picture><source media="(prefers-color-scheme: dark)" srcset="docs/readme/phone-sheet-ar-dark.webp"><img src="docs/readme/phone-sheet-ar-light.webp" width="23.1%" alt="A task opened on a phone in Arabic"></picture>
<picture><source media="(prefers-color-scheme: dark)" srcset="docs/readme/planning-en-dark.webp"><img src="docs/readme/planning-en-light.webp" width="74%" alt="Sprint planning in English with team capacity"></picture>
</p>

<p align="center">
<picture><source media="(prefers-color-scheme: dark)" srcset="docs/readme/calendar-en-dark.webp"><img src="docs/readme/calendar-en-light.webp" width="48.6%" alt="Team calendar in English"></picture>
<picture><source media="(prefers-color-scheme: dark)" srcset="docs/readme/home-ar-dark.webp"><img src="docs/readme/home-ar-light.webp" width="48.6%" alt="Home in Arabic: what needs attention across projects"></picture>
</p>

<details>
<summary><b>More screens</b></summary>
<br>
<p align="center">
<picture><source media="(prefers-color-scheme: dark)" srcset="docs/readme/tasks-ar-dark.webp"><img src="docs/readme/tasks-ar-light.webp" width="48.6%" alt="Sprint task board in Arabic"></picture>
<picture><source media="(prefers-color-scheme: dark)" srcset="docs/readme/sheet-en-dark.webp"><img src="docs/readme/sheet-en-light.webp" width="48.6%" alt="Task details in English"></picture>
</p>

<p align="center">
<picture><source media="(prefers-color-scheme: dark)" srcset="docs/readme/sprints-en-dark.webp"><img src="docs/readme/sprints-en-light.webp" width="48.6%" alt="Sprint history in English"></picture>
<picture><source media="(prefers-color-scheme: dark)" srcset="docs/readme/planning-ar-dark.webp"><img src="docs/readme/planning-ar-light.webp" width="48.6%" alt="Sprint planning in Arabic"></picture>
</p>
</details>

<p align="center"><sub>Shown with sample data and the hosted Thmanyah typefaces. This release uses Geist and IBM Plex Sans Arabic by default. See <a href="docs/FONTS.md">font configuration</a>.</sub></p>

**[First public release](RELEASE.md) · v0.1.0-beta.1.** Source-available and self-hosted. This beta is for evaluation, early adoption and feedback. Use sample data while testing and avoid sensitive or mission-critical workloads.

## Quickstart

You need Linux with Docker Engine and Docker Compose v2.24 or later. Setup builds MKTB locally and runs it with PostgreSQL, Auth, Storage and Realtime on one host. No hosted MKTB account is required.

Copy the example configuration:

```sh
cp deploy/instance.env.example deploy/instance.env
```

Set `MKTB_ADMIN_EMAIL` and `MKTB_URL` in `deploy/instance.env`. Use `http://localhost:3480` to try it on the Docker host, or your own HTTPS origin for a server (for example, `https://mktb.example.com`), with DNS pointed at it and ports 80 and 443 open. Then run setup, open the one-time link it prints and set a password. Keep the link and the generated credentials private.

```sh
./mktb setup
./mktb doctor
```

**Use a new database.** Never apply these migrations to a hosted instance or a private evaluation database. Keep the instance URL stable, because browser trust and recovery checkpoints depend on it.

The [installation guide](docs/SELF-HOSTING.md) covers every step and [troubleshooting](docs/SELF-HOSTING.md#if-setup-fails). Make an [encrypted backup](docs/SELF-HOSTING-MAINTENANCE.md) and test a restore before relying on the installation.

## Guides

- [Install and operate MKTB](docs/SELF-HOSTING.md) · [Back up, restore and upgrade](docs/SELF-HOSTING-MAINTENANCE.md)
- [Invite members to encrypted projects](docs/MEMBER-ONBOARDING.md) · [Understand encryption limits](docs/E2EE.md) · [Create a recovery vault](docs/RECOVERY-VAULT.md)
- [Connect GitHub or GitLab](docs/INTEGRATIONS.md) · [Configure Web Push](docs/WEB-PUSH.md) · [Configure fonts](docs/FONTS.md)

## Licensing

MKTB ships as source with licensed font assets. Operators build their own containers. Read the [software license](LICENSE), [brand policy](TRADEMARKS.md) and [third-party notices](THIRD-PARTY.md).

You may run and modify MKTB privately for personal or internal use. Redistribution must be free. Supply complete corresponding source for modified copies and identify them as unofficial. Paid installation, consulting and maintenance are allowed on customer-controlled infrastructure. Sales and third-party hosting or managed services, even free ones, require written permission.

## Contact

Read the [contribution guide](CONTRIBUTING.md) before submitting changes. Send [private security reports](SECURITY.md), commercial licensing requests and general inquiries to [hello@molham.studio](mailto:hello@molham.studio).

Copyright © 2026 Essam Alghamedi. MKTB is a Molham Studio product.
