# Web Push

Open the notification bell and select **Device notification settings → Turn on device notifications**. The browser asks for permission when you select that button. Use the same panel to send a test notification or turn notifications off on this device.

## Activation

1. Complete setup and run `./mktb doctor`.
2. Run `node scripts/generate-push-keys.mjs` in a private terminal. Save the generated `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` and `CRON_SECRET` as server environment variables. Set `VAPID_SUBJECT` to a real contact address such as `mailto:admin@your-domain.com`. For Docker Compose, put these four settings in `deploy/optional.env` and run `./mktb setup`. Compose supplies the worker's `SUPABASE_SECRET_KEY` automatically. Rotating VAPID keys requires browsers to subscribe again.
3. Use HTTPS. Schedule authenticated requests to `GET /api/push/dispatch` with `Authorization: Bearer <CRON_SECRET>`. Keep the secret in your scheduler. No scheduler is included.
4. Sign in on two real accounts with access to the same project. Enable notifications on the recipient's browser; send the test notification. Assign a task to that account, send a nudge, or comment on a task assigned to them. After the worker runs, click the notification and verify the task sheet opens, including with all app tabs closed. Repeat after signing out, after switching workspaces, and after denying permission.

## Behavior

- Database triggers queue assignments, nudges, replies, and comments on assigned tasks after successful writes. Self-notifications are suppressed. Encrypted comment bodies are not inspected for mentions.
- Deadline reminders are queued once per task, assignee, and due date, for tasks due today in Asia/Riyadh. Tasks already marked done are excluded when reminders are queued.
- The queue contains identifiers only. Push payloads use generic text localized to the recipient's saved account language, with Arabic as the fallback. The payload includes a task identifier and excludes task titles, comment text, project names and encryption keys. Notification links recheck task access with RLS and select the matching workspace before opening the task. [Push payload](../lib/push/payload.ts)
- Only active accounts with current workspace/project access receive queued events. The worker claims at most 40 events per invocation, with a five-minute lease and up to five attempts. Delivery is at least once; stable notification tags collapse retry duplicates. Delivered event rows are retained briefly for deadline deduplication. Expired subscriptions (404/410) are removed.
- Browser subscriptions belong to the signed-in account. Normal sign-out removes the subscription and unsubscribes the browser. Other devices remain subscribed. Existing subscriptions are checked when device settings open; subscriptions belonging to a different account are unsubscribed locally.
- No authenticated pages or encrypted records are cached by the service worker. OS notification preferences and Do Not Disturb still apply. iPhone/iPad users need a supported Home Screen web app.

No live push is possible until the migration, VAPID keys, scheduler, HTTPS deployment, and user permission are in place. The settings panel reports missing server configuration.
