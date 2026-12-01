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
| Planner (local) | Day timeline (tap to create, long-press drag to move, resize handle, overlap columns, now line, midnight clipping, tracked-time lane, start timer, complete), week grid, month density view, 14-day agenda with due tasks and conflict flags, edit screen |
| Insights (local) | Week/month/year with paging, totals, period-to-date comparison, most active day/project, per-day bar chart with scrubbing and average line, project/category donut, weekday × hour heatmap, planned vs tracked, estimate accuracy |
| Settings | Appearance (theme, reduce motion, haptics), preferences (language → also profile, 12/24h, week start, time zone), account & security, devices, data & sync (status, conflicts, export, storage, rebuild local copy), about |
| Export | JSON/CSV of the local copy with progress and cancel, share sheet, CSV formula-injection guard |

## Verification (2026-12-01)

- `npm run typecheck`: 0 errors. `npm run lint`: 0 problems.
- `npm test`: 30 passed, 1 skipped (live). With `LIFETRACKER_SMOKE_URL=http://localhost:8080`: the 2 live suites passed against the local Docker backend (account, refresh, resources, timer, push/pull, conflict + keep-mine, new-device bootstrap, account deletion).
- `expo export` for iOS and Android bundled without errors.
- iOS simulator (iPhone 17, Expo Go): welcome, onboarding, Today, Planner day view, Track, Insights, Profile and Data & sync checked with a seeded test account in light and dark mode. Fixed during this check: planner hour labels shifted by the historical UTC offset, misleading partial-period comparison, cramped titles in short planner blocks.
- Not verified on a device: Android runtime, drag/resize gestures by hand, date pickers, share sheet, VoiceOver/TalkBack pass, low-end performance.

## Not started (blocked on backend contracts — see BACKEND_INTEGRATION.md)

Custom tracker engine, tracker builder and templates, quick entry presets, goals and streaks, time budgets, recurring activities, chart builder and formula builder, multiple dashboards, server-side analytics, notifications and reminders, subscriptions/paywall, native widgets / Live Activities / app shortcuts.

## Next steps

1. Backend: planner items as a sync entity, then move `planner_items` into the sync engine (schema already mirrors the proposal).
2. Backend: `clientTimestamp` for timer commands to make offline stop/pause exact.
3. Add React Native Testing Library component tests and Maestro flows (sign-in, timer, manual entry, conflict) for CI on simulators.
4. Device pass on Android and a physical iPhone: gestures, pickers, share sheet, VoiceOver/TalkBack, dynamic type at the largest sizes.
5. Trackers + goals once the backend exposes the contracts; the dynamic form engine can reuse `AppInput`, pickers and Zod schemas.
6. Production: real bundle ids/EAS project, Universal Links for email actions, SQLite encryption decision, privacy policy URL.
