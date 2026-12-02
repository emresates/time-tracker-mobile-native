# Development progress

Last updated: 2026-12-01. Backend contract: `emresates/time-tracker-backend` @ `008e866`.

## Done

| Area | Status |
| --- | --- |
| Foundation | Dynamic `app.config.ts` (env validation, HTTPS in production, runtime version), EAS profiles, strict TS with `@/` alias, design tokens + light/dark theme, component library, i18n (en/tr, type-checked keys), SQLite migrations, splash with local-only boot |
| Auth | Welcome, sign in, sign up, forgot/reset password, email verification (deep link + code), session restore, single-flight refresh with rotation, offline-safe session, logout / logout everywhere, change password, account deletion, device list with revoke |
| Onboarding | 5 steps; rule-based starter categories from chosen purposes (created through the sync queue) |
| Offline + sync | Entity store + mutation queue in one transaction, coalescing, idempotent retries, per-entity ordering and rebasing, conflict/failed states with side-by-side resolution, bootstrap/pull with cursor, invalid-cursor rebuild, backoff, triggers, status indicator and offline banner |
| Time tracking | Server timer with offline fallback (local timer → manual entries), command outbox, restore after restart, active-timer dialog, foreign-timer warning, full-screen timer, start sheet with recent activities, global mini timer above the tab bar |
| Entries | History by day/week/month/all with search, project/category/source filters, day totals, pagination; manual entry create/edit with midnight crossing, overlap warning, timer-entry time lock; swipe to restart/edit/delete |
| Projects / tasks / categories | Lists with progress and tracked time, detail (overview with server summary + estimate vs actual, task tree, entries), create/edit/archive/delete with backend rules mirrored, quick add, nested subtasks, reorder, swipe actions, categories with parents |
| Today | Greeting, week strip with activity dots, overview stats, plan progress, timer card, quick actions, merged plan/entry timeline, due tasks, time distribution; customizable (show/hide/reorder, saved per account) |
| Planner (synced) | Day timeline (tap to create, long-press drag to move, resize handle, overlap columns, now line, midnight clipping, tracked-time lane, start timer, complete), week grid, month density view, 14-day agenda with due tasks and conflict flags, edit screen |
| Insights (local) | Week/month/year with paging, totals, period-to-date comparison, most active day/project, per-day bar chart with scrubbing and average line, project/category donut, weekday × hour heatmap, planned vs tracked, estimate accuracy |
| Settings | Appearance (theme, reduce motion, haptics), preferences (language → also profile, 12/24h, week start, time zone), account & security, devices, data & sync (status, conflicts, export, storage, rebuild local copy), about |
| Export | JSON/CSV of the local copy with progress and cancel, share sheet, CSV formula-injection guard |
| Recurring blocks | Daily, every N days, weekdays, weekends, chosen weekdays every N weeks, monthly (skips months without the day), yearly (29 Feb only in leap years); end never / on date / after N times; readable summary ("Every Monday, Wednesday and Friday · 18:00 – 19:00"); edit or delete only this / this and following / whole series; per-date done, skip and time change; drag moves only that date |
| Notifications (2026-12-01) | Local notifications planned from on-device data (works offline): reminder before planned activities (lead 0–60 min), start of an activity (with “Start timer” action), recurring activities switch, timer running too long (N/2N/3N h, “Stop and save” action), morning plan for 7 days, daily summary (running timer projected to delivery time; tomorrow generic), weekly report (vs last week, top project), pomodoro alarms. Per-type switches, master switch, quiet hours (silent delivery: no sound, passive), lead time, timer threshold, times and weekday, time zone (device or account; DST-safe Intl conversion). Diffing scheduler keeps ≤ 50 nearest (iOS limit 64 shared with pomodoro), rescheduled on planner/entry/timer/settings changes and foreground; cancelled on sign-out. Taps open the related screen. Goal and budget notifications listed as “coming later” (no goals/budgets yet) |
| Home screen widget (2026-12-01) | iOS “Today” widget in small, medium and large sizes: tracked time today (counts up natively while a timer runs), running timer or pomodoro (native count-up / phase countdown), now/next planned block, today’s blocks with done state, planned done/total, week total and top 3 projects. Timeline entries at every block boundary, pomodoro phase end and midnight, so it stays current without the app. Links open the planner item, timer, focus mode or a new timer. Cleared on sign-out. Pomodoro phases advance in the widget without the app (precomputed entries per phase boundary; finished focus time added to today). Interactive controls (iOS 17+): pause/resume, stop, skip (pomodoro) update the widget at once and are stored with the press time; the app applies them at that exact time on its next run (timestamped pomodoro actions, `timerCommandAt` for timers). Needs a development/production build (not Expo Go); Android widget not built |
| Pomodoro + Focus mode (2026-12-01) | Pomodoro engine (focus / short break / long break every N rounds, presets 25/5, 50/10, 90/20 or custom, auto-start options) derived from timestamps: phases that end while the app is closed are completed at their exact end on next launch. Focus stretches are saved as manual time entries tagged `pomodoro` through the existing offline queue (same entry builder and deterministic ids as the offline timer); breaks are never recorded. Session state in SQLite per account, so closing the app loses nothing. Timer and pomodoro are mutually exclusive in the engines (not only in the UI). Local alarms scheduled ahead for every phase boundary (work with the app closed and offline). Focus mode: full-screen ring countdown or the running timer, screen kept awake, Do Not Disturb hint. Live Activity / Dynamic Island show the phase counting down. Entry points: Today/Track card, mini strip above the tab bar, timer screen |
| Planner sync (2026-12-01) | Backend `PlannerItem` / `PlannerSeries` / `PlannerOccurrence` entities (sync push/pull, REST, validation, series delete cascades occurrence records, migration `PlannerSync`, integration test). App stores planner data in the synced `entities` table (indexed `plan_date` / `series_ref` columns), deterministic occurrence ids, offline edits queue like other data, blocks saved before the API are uploaded once per account. Sign-out now removes planner data from the device like other synced data (it is on the server) |
| Live Activity (iOS) | Running timer on the Lock Screen and Dynamic Island via expo-widgets; native SwiftUI clock keeps counting while the app is suspended; start/pause/resume/stop mirrored; leftover activities adopted or ended on launch. Development/store builds only |
| Hardening (2026-12-01) | Planner and Today layout survive sign-out (only synced data is wiped; account deletion removes all). Undeliverable server-timer commands detach the timer to the device (real timestamps, no chained version conflicts); stop saves entries + state + server cancel atomically with deterministic ids; a lost-response stop is de-duplicated through TimerSession sync. Indexed generated columns + SQL aggregates for time entries (18k entries: week range 10 ms, totals 16 ms). SQLCipher encryption with SecureStore key and one-time plaintext migration. Heatmap marks paused entries as approximate |
| Help center + tour (2026-12-01) | Profile → Help: searchable help center (accent/case tolerant) with 15 how-to articles in en/tr grouped by topic, numbered steps, tips, a “Try it” route and related topics; content lives in `src/features/help/content/*` (not i18n, to keep translation types light). Interactive getting started tour (7 steps, widget step iOS only): steps tick off from real local data (entries, planner blocks, projects, pomodoro, notification permission + master switch) or device flags (Insights visited, widget confirmed); “Show me” opens the real screen with an inline hint, a toast celebrates the step with “Next step”; compact progress card on Today (hideable), restart from the tour screen. Spotlight coach marks (`src/features/help/spotlight.tsx`): screens mark controls with `<SpotlightTarget>`; an overlay dims the screen with a cut-out and pulse ring around the measured control plus a bubble (next/back/skip; missing or off-screen targets are skipped). Today walkthrough (week strip, summary, timer, Pomodoro, +, timeline, tabs) starts once by itself and can be replayed from Help; tour “Show me” highlights the real control and tapping it opens the step. Tests cover content parity, links to real routes, search and tour rules. |
| Simplified Today + quick start (2026-12-01) | Today: one-line summary, compact timer row with a Pomodoro button, “+” menu replaces quick actions, timeline newest first and capped at 5 rows (task list at 3) with “Show all”, distribution hidden by default (one-time migration of saved layouts), customize link at the bottom. Timer/Pomodoro start: categories as always-visible chips (most used first, last used preselected, “Add category” selects the new one), optional project/task and tags rows. |
| Advanced analytics (2026-12-02) | Insights → Advanced analytics: date range presets (4 weeks … 12 months, this year) or custom (≤ 1100 days), filters (categories, projects, tags). Long-term trend (day/week/month buckets, average line, least-squares direction), period comparison per category/project vs the preceding equal span, Pomodoro statistics (focus, sessions, completed/interrupted rounds, completion rate, breaks, streaks, best day, focus by hour), all-time records and streaks, averages (per day/active day/entry, average start/end of day, per weekday), hourly heatmap + hour profile + parts of day. Server report (`GET /analytics/report`) online, identical device report offline (`src/features/analytics/report.ts`, verified equal field by field against the backend). Pomodoro sessions now write a synced `PomodoroSession` summary. |
| Split, merge, switch (2026-12-02) | Split an entry at a chosen time into two (second part gets its own activity; tracked seconds shared in proportion, so paused timer entries keep their total; timer entries are narrowed, never extended). Merge entries of the same activity (no overlap, gaps ≤ 4 h, ≤ 31 days) into one manual entry whose duration excludes the gaps. `TimeEntryInput.durationSeconds` carries the tracked duration; edits and conflict resends keep it. Activity switching: with a timer running, the start screen (⇄ on the timer card / full-screen timer) saves the current entry and starts the new activity at the same instant via `POST /timer/switch` (one transaction on the server); offline both happen on the device at one instant; older servers fall back to stop + start. |

## Verification (2026-12-01, notifications + widget)

- typecheck 0, lint clean, `npm test` 68 passed + 2 live skipped (live suites need `LIFETRACKER_SMOKE_URL`). New: `tests/notifications.test.ts` (zone conversion incl. New York DST gap/overlap, quiet hours across midnight, reminder lead, recurring switch, zero-minute de-duplication, 48 h horizon, timer warnings, morning plan, daily/weekly summaries, master switch, 50 cap, scheduler diff without churn, pomodoro alarms switch and isolation) and `tests/widget.test.ts` (timeline boundaries, midnight switch, live totals, pomodoro countdown).

## Verification (2026-12-01, pomodoro)

- typecheck 0, lint clean, `npm test` 59/59 with the live backend suites. New `tests/pomodoro.test.ts`: phase chaining to the long break, pauses moving the end and splitting saved focus time, waiting phases without auto-start, skip/stop partial rules, alarm schedule (8 boundaries, cleared on pause/stop), restart after 3 h offline saving exactly 5 tagged entries once and syncing them, timer ⇄ pomodoro exclusivity.

## Verification (2026-12-01, planner sync)

- typecheck 0 errors, lint clean. `npm test` 53/53 with `LIFETRACKER_SMOKE_URL` (live suite now also covers a weekly series linked to a project, a per-date change, a "this and following" split and a new-device bootstrap against the real backend). New `tests/planner-sync.test.ts`: contract shape, reinstall, cross-device pull, offline split ordering, series deleted elsewhere, same-date conflict + keep mine, legacy upload per account.
- Backend `dotnet test`: 7 unit + 6 integration (Testcontainers PostgreSQL) passed; `PlannerSync` migration applied to the local Docker database.
- Not re-checked by hand in the simulator after this change (screens are unchanged; data source moved).

## Verification (2026-12-01, earlier)

- typecheck 0 errors, lint clean, `npm test` 38/38 including both live suites against the local backend and the 18k-entry performance test.
- iOS simulator development build (iPhone 17, iOS 26.5): Live Activity on the Lock Screen and in the Dynamic Island with a live clock; SQLCipher active (cipher 4.17.0), encrypted file header verified, plaintext database migrated and removed, sync working on the encrypted store (fixed: expo-sqlite's exclusive-transaction connection did not inherit the key).
- Not yet on a physical device: Live Activity and encryption need a development build installed on the phone (Apple signing).

## Verification (2026-12-01, first pass)

- `npm run typecheck`: 0 errors. `npm run lint`: 0 problems.
- `npm test`: 30 passed, 1 skipped (live). With `LIFETRACKER_SMOKE_URL=http://localhost:8080`: the 2 live suites passed against the local Docker backend (account, refresh, resources, timer, push/pull, conflict + keep-mine, new-device bootstrap, account deletion).
- `expo export` for iOS and Android bundled without errors.
- iOS simulator (iPhone 17, Expo Go): welcome, onboarding, Today, Planner day view, Track, Insights, Profile and Data & sync checked with a seeded test account in light and dark mode. Fixed during this check: planner hour labels shifted by the historical UTC offset, misleading partial-period comparison, cramped titles in short planner blocks.
- Not verified on a device: Android runtime, drag/resize gestures by hand, date pickers, share sheet, VoiceOver/TalkBack pass, low-end performance.

## Not started (blocked on backend contracts — see BACKEND_INTEGRATION.md)

Custom tracker engine, tracker builder and templates, quick entry presets, goals and streaks, time budgets, chart builder and formula builder, multiple dashboards, server-side analytics, notifications and reminders, subscriptions/paywall, native widgets / Live Activities / app shortcuts.

## Next steps

1. Optional backend: server-side occurrence expansion / `.ics` feed for non-app clients.
2. Backend: `clientTimestamp` for timer commands to make offline stop/pause exact.
3. Add React Native Testing Library component tests and Maestro flows (sign-in, timer, manual entry, conflict) for CI on simulators.
4. Device pass on Android and a physical iPhone: gestures, pickers, share sheet, VoiceOver/TalkBack, dynamic type at the largest sizes.
5. Trackers + goals once the backend exposes the contracts; the dynamic form engine can reuse `AppInput`, pickers and Zod schemas.
6. Production: real bundle ids/EAS project, Universal Links for email actions, SQLite encryption decision, privacy policy URL.

## Premium

- Paywall (`app/premium.tsx`): monthly / yearly plans from the RevenueCat offering, free trial, restore, manage subscription.
  Development builds without store keys show sample prices and a switch that simulates Premium (also on the server).
- Premium: advanced analytics beyond the 7-day summary, Pomodoro statistics, goals beyond the first, hourly rates and
  earnings, widget and Live Activity, split/merge, tags, CSV export, Today customization, custom Pomodoro rhythms,
  Insights older than 30 days and the yearly view, unlimited projects / categories / day templates.
- Always free: timer, manual entries, activity switching, planner, tasks, classic Pomodoro, sync, JSON backup, import.
- New: Goals and streaks (Today card, Insights, `app/goals`), hourly rate on projects with earnings in analytics and on the project.
- Tests: `tests/premium.test.ts` (entitlement, limits, savings, rates, earnings, goal progress and streaks).
