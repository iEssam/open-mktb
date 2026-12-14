# Contributing to MKTB

Use a disposable checkout and synthetic data. Send feedback and general inquiries to [hello@molham.studio](mailto:hello@molham.studio). For code changes, describe the intended change and how to test it. Omit private files, credentials and proprietary fonts. Distribute modified forks only with their complete corresponding source under the [MKTB license](LICENSE).

## Documentation and localization

Write documentation and code comments in English. Match menu names and button labels to the [English messages](messages/en.json). When changing the interface, update both the English and [Arabic messages](messages/ar.json) and preserve right-to-left layouts. Do not translate user content or example data as part of a documentation edit.

## Checks

Use Node.js 22.12 or later, npm and Docker Compose.

```sh
npm ci
npm test
npm run typecheck
```

The test command checks translations and applies the fresh-install migration chain to an isolated database. For authentication, encryption, Realtime or deployment changes, also run the [disposable integration tests](docs/SELF-HOSTING.md#disposable-integration-test). They need a fresh Compose installation and Chromium. Keep real credentials and backups outside the source tree.

Add migrations in order. Leave released SQL unchanged. Verify that users retain only their authorized workspace access. For interface changes, check Arabic and English, mobile widths, keyboard navigation and both light and dark themes.

Describe what changed, how you verified it and any upgrade impact. Identify new dependencies and their licenses. Report security issues [privately](SECURITY.md).

## Contributor agreement for MKTB (المكتب)

**Version 1.0.** These terms apply to contributions intentionally submitted for inclusion in an authorized release of MKTB.

1. **Your work.** You retain ownership of your contribution. A contribution is material you intentionally submit for inclusion in MKTB. Merely redistributing a free fork or reporting a vulnerability does not constitute a contribution.
2. **Authority.** You confirm you have the right to submit the contribution and grant these permissions. Obtain any necessary employer permission. Identify third-party material, its license, origin and any modifications. Those materials remain under their own terms.
3. **Copyright.** You grant Essam Alghamedi, the rights holder for MKTB at Molham Studio, a worldwide, perpetual, irrevocable, nonexclusive, royalty-free right to use, copy, modify, display, perform, distribute and sublicense your contribution in source and compiled form, including the right to commercially sublicense it under separate terms. This allows inclusion in both source-available and commercial MKTB releases.
4. **Patent rights.** For patent claims you control that would necessarily be infringed by your contribution alone or in combination with the version of MKTB you submitted it for, you grant Essam Alghamedi and recipients of MKTB a worldwide, royalty-free, nonexclusive, perpetual license to make, use, sell, import and otherwise transfer the contribution as part of MKTB. This patent grant does not expand the copyright permissions for MKTB.
5. **Support.** Contributions are provided as is, without a duty to provide support or maintenance. The maintainer may decline a submission.
6. **Acceptance.** The maintainer will record the approved agreement version, contributor identity, acceptance date and covered commit IDs before merging. Affirm acceptance in your pull request by writing “I accept the MKTB Contributor Agreement version 1.0 for my contributions in this pull request.” Each contributor must accept individually before merge. A public fork, issue or ordinary commit signature alone is insufficient.

For permission or agreement questions, contact [hello@molham.studio](mailto:hello@molham.studio). See the [software license](LICENSE) and [brand policy](TRADEMARKS.md).
