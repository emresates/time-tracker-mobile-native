# LifeTracker Mobile

**Plan your time. Track anything. Understand your life.**

Expo / React Native client for the LifeTracker ASP.NET Core API ([backend repo](https://github.com/emresates/time-tracker-backend)). Offline-first: every screen reads from a local SQLite copy, every write goes through a persistent mutation queue that syncs with the backend's push/pull protocol.

## Technology

Expo SDK 58 · React Native 0.88 · TypeScript (strict) · Expo Router · TanStack Query · Zustand · Expo SQLite · Expo SecureStore · React Hook Form + Zod · Reanimated 4 + Gesture Handler 3 · react-native-svg (charts) · i18next (English, Türkçe) · date-fns · Lucide · expo-haptics / -localization / -network / -file-system / -sharing.

Not installed because the backend has no matching feature yet (see [BACKEND_INTEGRATION.md](BACKEND_INTEGRATION.md)): expo-notifications, RevenueCat, Victory/Skia (the chart set is drawn with react-native-svg).

## Folder structure

```
app/                     Expo Router routes (thin screens)
  (auth)/                welcome, sign-in, sign-up, forgot-password
  (onboarding)/          5-step onboarding
  (tabs)/                Today, Planner, Track, Insights, Profile (+ custom tab bar with the mini timer)
  projects/ tasks/ categories/ entries/ timer/ planner/ settings/
  verify-email.tsx reset-password.tsx   email links, reachable signed in or out
src/
  components/ui          design-system components (AppText, AppButton, AppScreen, lists, controls, sheets, pickers, feedback, stats, SwipeableRow)
  components/charts      BarChart (scrub to inspect), DonutChart, DistributionBar, HourHeatmap
  components/calendar    WeekStrip
  features/              auth, onboarding, dashboard, data (hooks + write service), timer, time-tracking,
                         tasks, projects, planner, analytics, export, synchronization
  services/api           HTTP client, contracts (mirror backend DTOs), session/token handling, endpoints
  services/database      SQLite migrations, kv store, entity repository + mutation queue
  services/sync          sync engine, conflict resolution, maintenance
  services/network.ts    connectivity state
  stores/                preferences (theme, language, time format, haptics, reduce motion)
  theme/                 tokens + ThemeProvider
  locales/               en.ts (source of keys/types), tr.ts, i18n setup
  schemas/ utils/ providers/
tests/                   Node test runner suites + support (module loader, native stubs, fake API)
```

## Local development

Requirements: Node 24, npm, Xcode/Android Studio or Expo Go, and a running backend ([backend setup](https://github.com/emresates/time-tracker-backend#yerel-geliştirme); `GET /health/ready` must return 200).

```sh
npm ci
cp .env.example .env          # set EXPO_PUBLIC_API_URL
npm run start                 # i = iOS simulator, a = Android emulator
```

| Target | `EXPO_PUBLIC_API_URL` |
| --- | --- |
| iOS simulator | `http://localhost:8080` |
| Android emulator | `http://10.0.2.2:8080` |
| Physical device | your machine's LAN IP and port, or a deployed HTTPS URL |

Plain HTTP is only accepted in development builds; preview/production require HTTPS.

### Environment variables

| Name | Purpose |
| --- | --- |
| `EXPO_PUBLIC_API_URL` | API base URL (`/api/v1` is appended). `EXPO_PUBLIC_API_BASE_URL` is still read for older `.env` files. |
| `EXPO_PUBLIC_APP_ENV` | `development` \| `preview` \| `production` (set by EAS profiles) |
| `EXPO_PUBLIC_IOS_BUNDLE_ID`, `EXPO_PUBLIC_ANDROID_PACKAGE` | real identifiers; required for production builds |
| `EXPO_PUBLIC_REVENUECAT_IOS_KEY`, `EXPO_PUBLIC_REVENUECAT_ANDROID_KEY` | reserved; subscriptions are not implemented |
| `EXPO_OWNER`, `EAS_PROJECT_ID` | build-time only, read by `app.config.ts` |

Never put secrets in `EXPO_PUBLIC_*` variables: they are bundled into the app.

### Development builds and EAS

Everything runs in Expo Go. For a development build:

```sh
npx expo prebuild            # or: eas build --profile development --platform ios
eas build --profile preview --platform all
eas build --profile production --platform all     # validates env and HTTPS in app.config.ts
eas update --channel preview
```

`runtimeVersion` follows the app version, so OTA updates only reach binaries with the same native dependencies; bump `version` when native modules change.

## Architecture

**Data flow:** UI → feature service (`features/data/service.ts`) → SQLite (`entities` + `mutations` in one transaction) → sync engine → `POST /sync/push`; server changes ← `GET /sync/pull` → SQLite → TanStack Query invalidation → UI. TanStack Query only caches reads from SQLite (and a few online-only calls); it is not the offline store. Zustand holds session, preferences, timer, sync and network state only.

**Authentication lifecycle:** tokens live in SecureStore; the JWT `sub` scopes all local data; one refresh at a time with rotation persisted first; offline never signs you out; logout, password change and account deletion wipe the account's local rows. Details: [BACKEND_INTEGRATION.md](BACKEND_INTEGRATION.md#authentication-flow).

**Local database** (`services/database/db.ts`, migrations tracked by `PRAGMA user_version`): `entities`, `mutations`, `sync_state`, `timer_state`, `planner_items`, `kv`. Planner items from the first release are imported automatically.

**Synchronization:** persistent queue, coalescing of unsent edits, frozen bodies for idempotent retries, per-entity ordering, version rebasing, conflict/failed states with a resolution UI, cursor + data in one transaction, `invalid_cursor` rebuild that keeps pending work, single-flight runs, exponential backoff, triggers on write/foreground/reconnect/heartbeat. Details: [BACKEND_INTEGRATION.md](BACKEND_INTEGRATION.md#synchronization-protocol).

**Timer lifecycle:** server-owned timers computed from timestamps (no background interval), persisted and restored on launch, idempotent command outbox, offline local timers converted to manual entries on stop, "stop and start new / keep current / cancel" when a timer is already active, one shared 1-second ticker so only the clock text re-renders.

**Design system:** semantic color tokens for light/dark (system, light or dark preference), typography scale, spacing, radius, elevation, motion durations and springs, and a categorical chart palette validated for color-vision deficiency on both surfaces (`theme/tokens.ts`). Charts always pair color with text (labels, legends that double as value tables) and expose a text summary to screen readers. Reduce Motion (system or in-app) disables animations; haptics can be turned off.

**Localization:** all user-facing text comes from `src/locales`. `en.ts` defines the key set and types; `tr.ts` must match it (enforced by the compiler). Dates, numbers, durations and plurals are locale-aware; 12/24-hour time follows the device or the in-app setting.

## Tests

```sh
npm run typecheck
npm run lint
npm test                                              # unit + engine tests (no server needed)
LIFETRACKER_SMOKE_URL=http://localhost:8080 npm test  # adds two end-to-end suites against a real API
```

The Node test runner loads the real source with a small loader (`tests/support`): `@/` alias, native modules stubbed, `expo-sqlite` backed by Node's built-in SQLite so the app's SQL runs for real, and an in-process fake API with the backend's sync semantics. The live suites create a throwaway account and delete it — use a development database.

Not automated yet: component tests (React Native Testing Library) and Maestro flows; native-only behaviour (gestures, pickers, share sheet) was checked manually on the iOS simulator.

## Release checklist

1. Set real `EXPO_PUBLIC_IOS_BUNDLE_ID`, `EXPO_PUBLIC_ANDROID_PACKAGE`, `EAS_PROJECT_ID`, `EXPO_OWNER` and an HTTPS `EXPO_PUBLIC_API_URL`.
2. Configure Universal Links / App Links for the email verification and reset URLs (`lifetracker://verify-email#token=…` works today).
3. Decide on encrypting the local SQLite database (see Security below) and add privacy policy / support URLs to Settings → About.
4. `npm run typecheck && npm run lint && npm test`, then `eas build --profile production`.

## Security and privacy notes

Tokens are only in SecureStore; nothing sensitive is logged; local rows are scoped and wiped per account. The SQLite file is **not encrypted** (it relies on OS sandboxing and device encryption). Before production, decide whether health/finance data requires SQLCipher (`expo-sqlite` supports it in development builds) with a key held in SecureStore. No third-party analytics are included.
