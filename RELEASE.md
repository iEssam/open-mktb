# MKTB — First Public Release

**MKTB · v0.1.0-beta.1 · Public Beta**

Source-available · Self-hosted

This first beta is for evaluation, early adoption and community feedback. It does not claim production readiness for sensitive or mission-critical enterprise environments. Use synthetic data when evaluating. Report security issues [privately](SECURITY.md).

## What you get

- The bilingual web app, PostgreSQL migrations, Docker Compose definitions and operator commands for a single server.
- Invitation-based sign-in, workspaces, project planning, private avatars, live collaboration and optional project-level encryption. Read the [encryption limits](docs/E2EE.md) and preserve trusted checkpoints and recovery material.
- Locally served Geist and IBM Plex Sans Arabic, with [a configurable font profile](docs/FONTS.md).
- Cold encrypted backups, restore and update commands. Schedule backups yourself and test [recovery](docs/SELF-HOSTING-MAINTENANCE.md) before relying on the instance.

## Install from source

Use the tagged source or `mktb-v0.1.0-beta.1.tar.gz` and verify the accompanying checksum. On Linux with Docker Engine and Compose v2.24 or newer, follow the [quickstart](README.md#quickstart) and [operator guide](docs/SELF-HOSTING.md). Use an empty project and a new database. Keep the origin stable.

The archive includes source, build instructions, local font assets and notices. No prebuilt MKTB images, installed dependencies, secrets or database snapshots are distributed. Docker builds MKTB locally using the lockfile and upstream npm registry, Node and Caddy images from Docker Hub, and Supabase service images from public ECR. Internet access is needed during setup. No hosted MKTB account or font CDN is required.

## Feedback and terms

Read the [license](LICENSE), [trademark policy](TRADEMARKS.md), [third-party notices](THIRD-PARTY.md) and [contribution terms](CONTRIBUTING.md). When reporting an issue, include the version, browser, language, operating system and reproducible steps. Leave credentials, private workspace content and invitation links out of reports.
