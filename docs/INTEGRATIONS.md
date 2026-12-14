# GitHub and GitLab integrations

Connect a repository to a project to see code activity on tasks and optionally automate status changes. GitHub and GitLab share the same connection and event model. Jira CSV imports work independently.

## Before connecting a repository

1. Confirm that your installation has applied all [repository migrations](SELF-HOSTING.md). On a self-hosted instance, run `./mktb doctor` to check migration status.
2. Generate a stable key in a private terminal with `node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"`. Store it as `INTEGRATION_ENCRYPTION_KEY` on the app server and keep a secure backup. For Docker Compose, put it in `deploy/optional.env` and run `./mktb setup`. Compose provides the server's `SUPABASE_SECRET_KEY` automatically.
3. Use an HTTPS origin reachable by your Git provider. As a project supervisor, open **Edit project → Code → Connect repository** and follow the instructions for [GitHub](#github) or [GitLab](#enable-gitlab).

## Boundaries

```mermaid
flowchart LR
  GitLab -->|authenticated webhook| Adapter[Provider adapter]
  GitHub -->|authenticated webhook| Adapter
  Adapter --> Event[Normalized code event]
  Event --> Transaction[Atomic receipt and projection]
  Transaction --> Items[External code status and task links]
  Transaction --> Rules[Opted-in task status rules]
  Items --> UI[Task code panel]
  Rules --> Tasks[Task status and activity]
```

- `lib/integrations/core/` owns shared connection types, repository validation, task-key matching, normalized code events, and attention rules.
- `lib/integrations/providers/` owns provider-specific authentication, delivery identifiers, and payload normalization. The registry chooses the adapter; the HTTP handler does not inspect GitLab-specific fields.
- `lib/integrations/server/` protects webhook credentials and configures connections through the authenticated caller's database session.
- `/api/webhooks/[provider]/[id]` reads a bounded raw body, authenticates it, normalizes supported events, and commits one database transaction. It makes no outbound provider API calls.
- The database owns idempotency, tenant boundaries, event ordering, correlation, atomic task-status changes, and activity records. A processing failure rolls back the delivery receipt as well, allowing GitLab to retry.
- The UI reads external status separately from the encrypted task store. One paginated workspace fetch refreshes visible status every 15 seconds and on tab focus. External metadata never becomes a field in encrypted persistence.

Both Git providers use the same code-event projection. A future non-code provider would need its own normalized event domain and projection while reusing the credential, ingress and scoping conventions.

## Storage and authorization

`integration_connections` binds a provider repository to exactly one MKTB project and its workspace. A project can have several repositories and providers. Repository identity includes the instance origin, numeric repository ID, and exact namespace/path, not just a mutable display name.

Project managers configure connections through `configure_integration`, which checks the existing project-management policy. Ordinary project members can read connection health and external code status. They cannot write either. Removed members and inactive accounts lose reads under the existing project/workspace policies. Private credential rows, webhook credentials RPC, receipt rows, and ingestion RPC are unavailable to authenticated clients.

Webhook credentials are AES-256-GCM ciphertext in a private table, with connection/provider identity authenticated as associated data. `INTEGRATION_ENCRYPTION_KEY` is a server-only, stable 32-byte key expressed as 64 hex characters. Credentials are write-only in the UI and never returned. Retain a secure backup of the key; changing it requires re-entering connection credentials. A future managed key ring can add key IDs to the versioned envelope without changing task encryption.

Every configuration change advances a credential version. Ingestion rechecks that version while locking the connection, preventing requests authenticated before a credential rotation or disconnect from being committed afterward. Disconnect deletes the credential and preserves historical status. Re-enabling requires a new credential.

## Encryption boundary

Provider webhooks cannot decrypt task titles, descriptions, comments, or encrypted `mrs`. The server does not receive project encryption keys.

Only external item IDs, canonical links, small state enums, timestamps, commit SHA correlations, and task links are persisted. Raw webhook bodies, branch names, merge-request titles/descriptions, author emails, comments, CI variables, and job logs are not stored or logged. Task keys are extracted in memory and matched within the connected MKTB project. External code metadata is access-controlled server data, not end-to-end encrypted task content; the connection UI explains this distinction.

Automation updates task and subtask status metadata and row revisions, retaining existing ciphertext byte-for-byte. Task status changes are recorded in activity. Tasks in closed sprints are excluded. Behavior is configured per project (below).

## Git automation (project settings → Code)

Linking and status automation are separate. A task key in a branch, title or description (or a matching commit SHA) links the task. Status changes happen only on a real lifecycle transition, which the database detects by comparing the stored request state with the incoming one; repeated webhooks for an unchanged state do nothing.

| Event | Default |
|---|---|
| Branch created (GitLab push of a new branch) | Doing |
| Draft request opened | No change |
| Request opened ready for review / draft marked ready | Review |
| New commits pushed to an open request | No change |
| Request merged | Done, subject to completion rules |
| Request closed without merge | No change |

Each event maps to any task status or "No change". Advanced settings (stored in `project_git_automation`, written only by project managers through `configure_git_automation`):

- **Completion:** `closing_keywords` (default; `Closes|Fixes|Resolves KEY`), `branch_title`, or `any_reference`. `Refs KEY` links without completing under the default. Link rows keep `closing` / `in_title` flags so the policy can change without reprocessing.
- **Manual changes:** `respect` (default) never undoes a status a person set since automation last wrote it for that request lifecycle; a new request is a new lifecycle. `override` lets qualifying events apply.
- **Multiple requests:** `all_required` (default) completes when a qualifying request is merged and no other qualifying request is still open; `first` completes on the first qualifying merge. Reference-only requests never block. **Closing a request without merging never completes a task**, even if it was the last open one; completion needs a real merge (or a manual change). A closed request simply stops blocking, so a later merge of the remaining request completes the task.
- **Protected statuses:** `protectDone` (default on) keeps automation from reopening a done task, and `protectBlocked` (default on) keeps it from moving a blocked task. Both are normally a person's decision: a late push or a repeated event should not undo "done" or silently clear a blocker. The single exception is a merge that completes a blocked task through the completion rules, since that is the outcome the team asked for. Turn either off for stronger automation.

### Subtask branches

A numbered source branch such as `tsk-45-2` identifies subtask 2 of `TSK-45`. Branch creation and draft opening leave the subtask open. A ready request moves it to review when the corresponding event is enabled. Closing or converting the last ready request to a draft returns it to open. A qualifying merge completes the subtask, using the project's completion and multiple-request rules scoped to that subtask. Under the closing-keyword rule, both `Closes TSK-45-2` and `Closes TSK-45` qualify for that source branch.

Members can also choose the subtask status directly. Whether completion comes from Git or from a member, a task with an active repository connection can move automatically to Done when the last subtask is completed and the merge rule is set to Done. A direct parent-branch event cannot mark the task Done while any subtask is unfinished. Previously received requests are classified as subtask requests when a current webhook identifies their source branch.

**Upgrading.** New projects (and projects with no connection) use the new defaults. Projects that already had a connection get a stored row that reproduces their previous behavior (review on open and ready per the old toggle, done on merge for any reference, first merge wins) with branch-created automation off, flagged `legacy`. The settings panel explains this and offers *Apply the new defaults*; one explicit save (of anything) clears the flag. The legacy `auto_review` / `auto_done` connection columns are no longer read. A test upgrades a database seeded at the previous migration to verify both paths.

## GitHub

Select GitHub, enter the repository URL and numeric repository ID, and save the connection. In the repository's webhook settings, use the generated `/api/webhooks/github/<connection id>` URL and the `application/json` content type. Set the same webhook secret in GitHub and MKTB. Authentication is `X-Hub-Signature-256` (HMAC-SHA256 of the raw body with a 32+ character secret you choose); there is no plain-token mode. Deliveries are deduplicated on `X-GitHub-Delivery`. The repository is identified by numeric `repository.id` (shown by `https://api.github.com/repos/OWNER/REPO`) plus host and path (case-insensitive). GitHub Enterprise Server works over HTTPS at a host root.

Events to enable: Pull requests, Pull request reviews, Workflow runs, Deployment statuses, and Branch or tag creation. Mapping: `pull_request` (opened/reopened/ready_for_review/converted_to_draft/synchronize/closed with `merged`), `pull_request_review` (approved, changes requested, dismissed), `workflow_run` (CI status), `deployment_status` (staging/production by environment name), and `create` with `ref_type=branch`. Check runs and legacy `status` events are not used.

## GitLab events

- Merge requests: open, draft, close, reopen, merge, aggregate approval, approval removal, and requested changes. An individual approval does not mean all required approvals are satisfied.
- Pipelines (in-progress states are stamped on receipt so a retry supersedes the earlier failure; a late `pending` never replaces `running`): pending, running, passed, failed, canceled, skipped, manual.
- Deployments: pending, running, passed, failed, canceled, manual; staging/production tiers where provided.
- Push events: only creation of a branch is used (to drive the branch-created rule); enable Push events on the webhook. Branch names are read in memory and not stored.
- Unsupported events are acknowledged as ignored after authentication and repository validation.

Task keys in source branches, titles, descriptions, or relevant commit/ref fields establish task links. Pipelines/deployments can inherit existing links through a merge-request reference or matching commit SHA inside the same connection. Early events are backfilled when a later correlated merge request establishes a task link. Uncorrelated events remain unmatched; an unrelated `main` deployment never marks every task deployed. This first version does not backfill pre-existing GitLab history via the REST API.

Delivery IDs are unique per connection. Identical redeliveries are acknowledged without repeating updates; conflicting bodies under one ID are acknowledged as `conflict` without side effects. Authenticated events for a different repository are acknowledged as ignored so GitLab does not disable the hook. Older item timestamps do not overwrite newer state, merged requests do not reopen, and equal-time nonterminal pipeline events cannot replace terminal outcomes. Successful newer pipelines clear old failure badges. Providers with no stable delivery header fall back to a body digest.

There is no background job or in-memory queue: this version performs only a short database transaction, with no provider API work. If outbound API operations or expensive enrichment are added, use a durable inbox/worker with leased retries rather than adding network calls to the webhook handler. Delivery receipts currently remain retained for deduplication and operational investigation; establish a retention policy before high-volume rollout.

## Enable GitLab

1. Check that your GitLab instance is supported. Both GitLab.com and self-hosted HTTPS instances are supported, including nested groups and a custom instance port. Instance installations under a URL subpath are not supported in this version.
2. Select GitLab and enter the complete repository URL and numeric GitLab Project ID. Create the connection to obtain its webhook URL.
3. In GitLab, open the repository's **Settings → Webhooks**. Add the URL and enable Merge request, Pipeline and Deployment events. Enable Push events if you use branch-created automation. Keep SSL verification enabled and use the default payload format.
4. On GitLab 19+, generate a signing token in GitLab, copy it into MKTB's Signing token field, and save. HMAC is checked against the exact raw body and message ID, with a five-minute timestamp window. Legacy instances can explicitly select Secret token mode and set the same strong, random token of at least 32 characters in both systems. Signing mode never falls back to a plain token.
5. Use GitLab's Test button and refresh connection health in MKTB. A matching task key shows external state under the task's Code section. An authenticated but unmatched test is shown as such and does not change arbitrary tasks.

Project/repository renames require a new connection in this first version; the existing connection's identity is immutable. Disable the old connection before replacing it.

## Verification

Local tests cover signature integrity/freshness, tenant/repository isolation, encrypted credential binding, manager authorization, duplicate/stale events, disconnect races, out-of-order correlation, and byte-for-byte preservation of task ciphertext. A real external GitLab delivery still needs the deployed migration, server key, and configured repository webhook.

Provider reference: [GitLab webhook authentication](https://docs.gitlab.com/user/project/integrations/webhooks/#signing-tokens), [GitLab event payloads](https://docs.gitlab.com/user/project/integrations/webhook_events/).
