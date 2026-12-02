# Backend integration

Contract source: [emresates/time-tracker-backend](https://github.com/emresates/time-tracker-backend) (`src/LifeTracker.Api` — controllers, DTOs, `SyncService`, `TimerService`, `WorkService`). Mobile types mirror the DTOs one-to-one in `src/services/api/contracts.ts`. Enums travel as strings (`JsonStringEnumConverter(allowIntegerValues: false)`).

Base URL: `EXPO_PUBLIC_API_URL` (the client appends `/api/v1`; `EXPO_PUBLIC_API_BASE_URL` is still read for older `.env` files).

## Response formats

| Case | Shape | Client handling |
| --- | --- | --- |
| Success | `{ success: true, data, message? }` | `data` is returned |
| 202 / 204 | `{ success: true, data: null }` / empty | resolved with `null` / `undefined` |
| Failure | RFC 9457 problem details + `errorCode`, `errors`, `traceId` | `ApiError { status, code, kind, fieldErrors }` |
| Transport | — | `ApiError` with `status 0`, `kind: 'network' \| 'timeout' \| 'aborted'` |
| Pages | `{ items, pageNumber, pageSize, totalCount, totalPages, hasNextPage }` | typed `Page<T>` |

`errorCode` values are mapped to localized messages in `src/utils/errors.ts`; backend `detail` text is never shown to users. Only `GET` requests are retried automatically; mutations are retried only through mechanisms that carry an idempotency key (`mutationId`).

## Endpoints used

| Area | Endpoint | Used by |
| --- | --- | --- |
| Auth | `POST /auth/register`, `/auth/login`, `/auth/refresh`, `/auth/request-verification`, `/auth/verify-email`, `/auth/forgot-password`, `/auth/reset-password`, `/auth/logout`, `/auth/logout-all` | auth screens, session, settings |
| Sessions | `GET /auth/sessions`, `DELETE /auth/sessions/{id}` | Settings → Devices |
| Profile | `GET /users/me`, `PUT /users/me`, `POST /users/me/change-password`, `DELETE /users/me` | profile, preferences (language, time zone, week start), account |
| Resources | `GET /{categories,projects,tasks,time-entries}/{id}`, `GET /planner/{items,series,occurrences,templates}/{id}`, `GET /pomodoro/sessions/{id}` | conflict resolution (current server copy) |
| Project summary | `GET /projects/{id}/summary` | project overview when online |
| Analytics | `GET /analytics/report?from&to&timeZone&bucket&weekStartsOn&projectIds&categoryIds&tags` | Insights → Advanced analytics when online with nothing pending |
| Timer | `GET /timer/active`, `POST /timer/start`, `/pause`, `/resume`, `/stop`, `/cancel`, `/switch` | timer engine (`/switch`: activity switching — stops the active session and starts `newId` at the same instant) |
| Sync | `GET /sync/bootstrap`, `GET /sync/pull?after=`, `POST /sync/push` | sync engine |

All create/update/delete of categories, projects, tasks, time entries and planner records goes through `POST /sync/push`, not the REST write endpoints, so every write is offline-capable and idempotent. The REST list endpoints are not needed: lists are read from SQLite, filled by bootstrap/pull.

## Authentication flow

1. `login` with a device id generated once and kept in SecureStore, plus a readable device name.
2. The token pair is stored as one SecureStore item. The account id is the JWT `sub` claim; it scopes every local row.
3. Access tokens are refreshed 20 s before expiry or after a `401` (except `invalid_credentials`, which is a wrong password).
4. Only one refresh runs at a time; concurrent requests wait for it. The rotated pair is persisted before use — the backend revokes the session if a redeemed refresh token is presented again.
5. A transport error during refresh keeps the session. Only a `401` from `/auth/refresh` ends it (the welcome screen explains why).
6. Logout tries to push pending changes, calls `/auth/logout` (or `/logout-all`) and always wipes the account's local rows. Password change and account deletion do the same, because the backend revokes all sessions.

## Synchronization protocol

Local tables (`src/services/database/db.ts`): `entities` (server payload + local copy, `server_version`, `pending`, `deleted`), `mutations` (outbound queue), `sync_state` (cursor, last sync), `timer_state`, `kv`. `planner_items` / `planner_series` / `planner_exceptions` only hold blocks saved before the planner API; they are uploaded once when their account next uses the planner and then emptied.

**Writing.** `saveEntity`/`deleteEntity` write the optimistic row and the queued mutation in one SQLite transaction. A queued mutation that has never been sent is rewritten in place (create+update → create, update+update → update, create+delete → nothing), because it has no server receipt yet.

**Push.** Up to 50 mutations per request, only the oldest mutation of each entity per batch, so each follow-up is based on an acknowledged version. Before sending, rows are marked `sent = 1`: from then on the body never changes and retries repeat the identical request, which the backend answers from its mutation receipt (no duplicates). Results:

| Result | Action |
| --- | --- |
| applied | adopt server view and version; rebase unsent follow-ups of the same entity on the new version |
| `version_conflict`, or `not_found` for an update | `conflict` — kept, shown in Data & sync with a side-by-side comparison |
| `not_found` for a delete | treated as done |
| `PlannerOccurrence`: `not_found` (series deleted) | dropped with its local row: there is nothing left to change |
| `PlannerOccurrence`: `duplicate_resource` (same date changed on two devices offline) | `conflict` — same record id, resolved like any conflict |
| other errors (`validation_error`, `has_children`, `active_timer`, `duplicate_resource`, …) | `failed` — kept, user can retry or discard |

Resolution: **Keep this device's version** re-reads the server copy and enqueues the local input with the server version as base and a new `mutationId` (as the backend README requires). **Use the server version** drops local mutations and adopts the server copy (or its deletion). Nothing is resolved silently.

**Pull.** `bootstrap` when there is no cursor, otherwise `pull?after=cursor`, page by page; each page and the new cursor commit in one transaction. Rows with local changes only get their `server_version` updated, so the pending mutation surfaces the conflict. `invalid_cursor` triggers a rebuild via bootstrap that keeps every pending row and removes synced rows the server no longer reports. `TimerSession` items trigger a timer refresh.

**Scheduling.** Single-flight per account. Triggers: sign-in/app start, local write (800 ms debounce), foreground, network reconnect, 3-minute heartbeat while active, pull-to-refresh and "Sync now". Transient failures back off exponentially (2 s → 5 min); manual sync ignores the backoff.

## Timer

`GET /timer/active` is the source of truth. Elapsed time = `elapsedSeconds` at receipt + wall time since, so no JS interval needs to run in the background; the state is persisted in `timer_state` and restored on launch. Start/pause/resume/stop/cancel send a fresh `mutationId`; if the response is lost, the command stays in a persistent outbox and is retried with the same id. `409 timer_conflict` and `version_conflict` refresh the real state.

Starting while the API is unreachable creates a **local timer** with the same id the server would get. If the start did reach the server (and nothing happened offline), the next refresh adopts the server timer.

If a pause, resume or stop for a **server** timer cannot be delivered, the timer is *detached*: it continues as a local timer rebuilt from the last confirmed state (current stretch exact; earlier stretches merged from the start, total exact), and every further action is recorded at its real time on the device. Nothing is queued that the server would stamp late, and no chained commands can hit `version_conflict`.

Stopping a local timer writes, in **one SQLite transaction**: one manual time entry per running stretch (ids derived deterministically from the timer id, so a retry after a crash is a no-op), the cleared timer state, and — for a detached server timer — a queued `cancel` of the server session. The cancel retries once with the current version if the server timer changed meanwhile. If the server had in fact stopped that session (a lost response), its server-created entry is detected through the `TimerSession` sync item and deleted, so the time is never counted twice.

A server timer started on another device is reported ("A timer is running on another device") and never replaced silently.

## Planner (recurring activities)

Backend: `Models/Planner.cs`, `DTOs/Planner.cs`, `Services/WorkService.Planner.cs`, `Controllers/PlannerController.cs`, migration `PlannerSync`. Three user-owned, versioned sync entity types, written through `POST /sync/push` and delivered by pull/bootstrap like every other entity:

| Entity | Payload (`data`) | Notes |
| --- | --- | --- |
| `PlannerItem` | `title, date, startMinute, durationMinutes, notes?, color?, projectId?, categoryId?, completed` | one-off block |
| `PlannerSeries` | `title, startDate, startMinute, durationMinutes, rule, notes?, color?, projectId?, categoryId?` | `rule = { frequency: Daily\|Weekly\|Monthly\|Yearly, interval 1–365, byWeekday? (0 = Sunday … 6, weekly only), until? (≥ startDate), count? 1–10000 }` — RFC 5545 RRULE subset, weeks start on Monday |
| `PlannerOccurrence` | `seriesId, date, skipped, completed, startMinute?, durationMinutes?, title?` | per-date change of one occurrence; null fields mean "as in the series"; one live record per (series, date) |

- Dates are calendar days (`YYYY-MM-DD`), minutes are local wall-clock minutes after midnight (0–1439), durations 5–1440 minutes. Planner blocks follow the user's local day, so they are not stored as instants.
- Occurrence record ids are derived on the device from (series id, date) (`occurrenceRecordId`), so every device writes the same record. Creating an id that was deleted earlier revives it with a higher version.
- Deleting a series also deletes its occurrence records on the server (each with a tombstone in the feed). The app deletes the ones it knows first, in the same push.
- Linked project/category must exist (archived allowed only if unchanged). The app drops links to records that no longer exist on the device before writing.
- REST: `GET/POST /planner/{items,series,occurrences}`, `GET/PUT/DELETE …/{id}`; list filters `from`, `to` (days, inclusive) and `seriesId` for occurrences. The app reads lists from SQLite and only uses `GET …/{id}` for conflict resolution.
- Edit scopes on the device: *only this* → `PlannerOccurrence`; *this and following* → the series gets `until` = previous day (or a shortened `count`), a new series starts on that date and later occurrence records move to it; *all* → the series itself.

## Day templates (copy day, paste, save as template)

Backend: `DayTemplate` in `Models/Planner.cs` / `DTOs/Planner.cs`, `Services/WorkService.DayTemplates.cs`, `DayTemplatesController` in `Controllers/PlannerController.cs`, migration `DayTemplates`. One more user-owned, versioned sync entity type:

| Entity | Payload (`data`) | Notes |
| --- | --- | --- |
| `DayTemplate` | `name, blocks: [{ title, startMinute, durationMinutes, notes?, color?, projectId?, categoryId? }]` | name 1–60 characters; 1–50 blocks, stored in one jsonb column and returned in start-time order; at most 50 templates per account |

- Applying a template or pasting a copied day happens on the device: it creates ordinary `PlannerItem` records through the same push queue (`addPlannerBlocks` in `src/features/planner/repository.ts`). Blocks identical to one already on that day (title, start, length) are skipped. "Undo" deletes the created items.
- Copying a day is device-only (in memory); only saved templates sync.
- Linked projects/categories must belong to the user (archived allowed). The app drops links to records missing on the device before writing.
- Templates saved by the first, device-only version (`kv` key `user:<id>:dayTemplates`) are queued for upload once and removed from `kv`.
- REST: `GET/POST /planner/templates`, `GET/PUT/DELETE /planner/templates/{id}`. The app uses `GET …/{id}` only for conflict resolution.

## Export and import

No backend contract is involved. Export (`src/features/export/exporter.ts`, `backup.ts`) writes the device's synced copy as JSON (`format: "lifetracker-backup"`, `version: 1`) or CSV. Import (`src/features/export/importer.ts`) reads the JSON and writes ordinary `Create` mutations through `POST /sync/push`:

- Record ids are unique on the server across accounts, so imported records get new ids and every link (category parent, project category, task project/parent, entry activity, planner links, series → per-date changes, template blocks) is rewritten. Links to records missing from the file and the account are dropped.
- Backup id → written id is kept per account on the device (`kv` `user:<id>:importedIds`) and saved in the same transaction as each chunk, so importing the same file again or retrying a cancelled import skips what is there.
- The server refuses new links to archived projects and categories, so they are created unarchived and archived at the end with a separate queued `Update` (`writeEntity(..., { separate: true })` keeps it from being folded into the unsent create).
- CSV (`src/features/export/csvImport.ts`): one or more files, one collection each (recognised by file name or columns), read into the same backup shape and imported the same way. Comma, semicolon and tab delimiters, BOM, the export's formula guard, local date formats and start + duration are handled. Series rules and per-date changes are JSON cells; day templates exist only in JSON.
- Time entries follow the client rules (positive, not in the future, at most 31 days); templates stop at the per-account limit. Skipped records are counted and shown.

## Pomodoro and Focus mode

Focus time is stored as ordinary manual `TimeEntry` records (tag `pomodoro`) through `POST /sync/push`, so it syncs, appears in insights and works offline. Breaks are not recorded as entries. The running session and the pomodoro settings stay on the device (per account).

When a session ends, the app also writes one `PomodoroSession` (sync entity type `PomodoroSession`, REST `api/v1/pomodoro/sessions`, id = the session id so retries are no-ops) with its activity, start/end, saved focus seconds, break seconds taken, completed and interrupted rounds and the rhythm (focus/short/long minutes). A round is *interrupted* when a focus phase ends early (skip or stop) after at least a minute. Sessions that ended before this version have no record; their focus entries still count.

## Split and merge

`TimeEntryInput.durationSeconds` (optional) is the tracked duration when it differs from the interval. Manual entries accept 1 ≤ d ≤ span; timer entries may only be narrowed (never extended) and their duration never grows (default when narrowed: proportional). The app sends it for split parts and merged entries, and keeps sending it on later edits of an entry whose times are unchanged (`trackedDuration` in `src/services/sync/mapping.ts`), otherwise the server would count the whole interval again. A split is an Update of the original plus a Create of the second part; a merge is a Create of the merged entry plus Deletes of the parts, all queued in one SQLite transaction.

## Advanced analytics

`GET /analytics/report` returns one report (totals with previous-period change, trend buckets, category and project comparison, pomodoro statistics, all-time records and streaks, averages, weekday × hour matrix, hour profile and parts of day). The app computes the identical report offline in `src/features/analytics/report.ts`; the definitions (proportional splitting of paused entries, local days and hours in the requested IANA zone, DST handling, rounding to whole seconds with halves away from zero, ratios from unrounded values to 4 decimals, ties by rounded seconds with the earliest/lowest winning, sort order of comparisons) match the server's `AnalyticsCalculator`. `tests/live-analytics.test.ts` checks field-by-field equality against a running backend (`LIFETRACKER_SMOKE_URL=http://localhost:8080 npm test`).

The screen shows the server's report when online with no pending local changes and falls back to the device report otherwise (and while the request runs); the footnote says which one is shown.

## Notifications and widgets

All notifications are local and planned on the device from synced data (planner, entries, timer), so they work offline and need no push infrastructure. Settings are per account on the device. What a server would add later: `POST /devices/push-token` + server-sent summaries (exact even when the app was not opened; today summaries count what this device knew when they were scheduled), settings sync (`UserSettings.notifications`), and goal/budget events once those features exist. The iOS widget reads only local data pushed by the app; no backend contract is involved.

## Missing backend contracts

These are needed for the remaining product scope. The app does not fake them; where a local-only fallback exists, the UI says so.

| Need | Proposed contract | Current mobile behaviour |
| --- | --- | --- |
| Client timestamps for timer commands | `clientTimestamp` on `TimerStart` / `TimerCommand`, accepted within a bounded skew | Offline sessions are recorded on the device and saved as manual entries (source `Manual`); the server session is cancelled |
| Timer segments on entries | `segments: [{ startedAt, endedAt }]` on `TimeEntryView` for timer entries | Hour-of-day charts spread a paused entry evenly over its interval and say so; totals are exact |
| Server-side occurrence expansion | `GET /planner/occurrences/expanded?from&to` (or `.ics` feed) for web/calendar clients | Not needed by the app (it expands rules itself, `src/features/planner/recurrence.ts`); a server port must keep the same semantics (`tests/recurrence.test.ts`) |
| Time budgets | `TimeBudget { categoryId/projectId, period, targetSeconds, customRange? }` + `GET /analytics/budgets?from&to` | Not implemented |
| Custom trackers | `Tracker`, `TrackerField` (type, unit, min/max, precision, options, schemaVersion), `TrackerEntry { values }`, templates; all as sync entity types | Not implemented |
| Goals and streaks | `Goal { source, kind: min/max/exact/range, period, target }` + `GET /goals/{id}/periods` computed on the server | Not implemented |
| Analytics | `GET /analytics/time?from&to&groupBy&tz` (totals, by project/category/hour, previous-period comparison) | Computed on device from synced time entries and labelled as such |
| Charts, formulas, dashboards | `ChartDefinition`, `Formula` (safe AST), `Dashboard { widgets[] }` as sync entities; `POST /charts/preview` | Today layout is stored per account on the device; no chart builder or formula engine |
| Preferences | `theme`, `timeFormat`, `quietHours` on `UserSettings` | Theme/time format stored on the device; language, time zone and week start already sync via `PUT /users/me` |
| Push notifications | `POST /devices/push-token`, reminder entities, delivery de-duplication key | Local notifications only (see above) |
| Subscriptions | `GET /subscription` (entitlements validated server-side, RevenueCat webhook) | Not implemented; no premium UI is shown |
| Export | Optional `POST /exports` job for server-side full exports | Device-side JSON/CSV export of the synced copy |
| OpenAPI | Swagger is served only in Development; publishing `swagger.json` per release would allow generated types | Types maintained by hand from the DTO sources |

## Premium (RevenueCat), goals and hourly rates

- **Entitlement:** `GET /users/me` returns `premium: { active, expiresAt, productId, willRenew }` (lifetime = `9999-12-31…`).
  The app combines it with the store receipt on the device (RevenueCat SDK, app user id = account id) and caches it, so
  Premium holds offline until `expiresAt`. `POST /billing/refresh` re-reads RevenueCat after a purchase or restore
  (`billing_unavailable` when RevenueCat can't be reached). Development servers only: `POST /billing/dev/premium { active }`.
- **Webhook:** `POST /billing/revenuecat/webhook`, authorized by `RevenueCat:WebhookAuthorization`; idempotent per event id,
  out-of-order events ignored. Config: `RevenueCat:WebhookAuthorization`, `RevenueCat:SecretApiKey`, `RevenueCat:EntitlementId` (`premium`).
- **Gated on the server:** `GET /analytics/report` → 403 `premium_required` (free accounts get the 7-day summary computed on the device).
  Free-plan limits (3 active projects, 8 categories, 1 day template, 1 goal, 30 days of Insights) are enforced on the device only,
  so the offline queue is never rejected because of a plan; an expired plan keeps everything already created.
- **Goals:** synced entity `Goal` (`/goals`): `{ title, period: 'Daily'|'Weekly', targetMinutes, categoryId|null, projectId|null, color, isArchived }`.
  Progress and streaks are computed on the device (`src/features/goals/progress.ts`).
- **Hourly rates:** `ProjectInput.hourlyRate` (≤ 2 decimals) and `currency` (ISO 4217, required with a rate).
  Earnings = tracked time × rate, per currency (`src/features/earnings/earnings.ts`).
- **App configuration:** `EXPO_PUBLIC_REVENUECAT_IOS_KEY`, `EXPO_PUBLIC_REVENUECAT_ANDROID_KEY` (public SDK keys),
  optional `EXPO_PUBLIC_REVENUECAT_ENTITLEMENT`, `EXPO_PUBLIC_TERMS_URL`, `EXPO_PUBLIC_PRIVACY_URL`. The offering needs a
  monthly and an annual package. `react-native-purchases` is native: rebuild the development client after installing.
