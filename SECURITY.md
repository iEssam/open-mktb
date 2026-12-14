# Reporting security issues in MKTB

Send suspected vulnerabilities privately to **[hello@molham.studio](mailto:hello@molham.studio)** at Molham Studio. Use a subject such as “MKTB security report” and a short description. Keep sensitive details out of public issues, pull requests, screenshots and discussion forums.

Include the affected release or commit, installation mode, affected feature, expected and observed behaviour, potential impact and reproducible steps using disposable accounts. Give us a way to follow up privately.

Do not include passwords, keys, invitation links, setup codes, recovery phrases or vaults, backups or real workspace data. If sensitive evidence is necessary, arrange a secure transfer method by email first. Test only on systems you own or have permission to test. Coordinate disclosure privately while we investigate.

For an incident involving a specific installation, contact its operator immediately. The operator controls access and can revoke exposed credentials. Sending a report to Molham Studio does not give us access to a self-hosted server.

## Trust and recovery

The operator controls the web code delivered to browsers. Encryption covers protected fields in opted-in projects. Metadata and other fields remain visible to the server. Use an independently verified checkpoint when onboarding or recovering a device. A client cannot detect a newer state it never saw.

If recovery reports an older signed state, preserve trusted browsers and available backups. Check the original site address and the backup date before proceeding. See [encryption](docs/E2EE.md) and [recovery](docs/RECOVERY-VAULT.md).
