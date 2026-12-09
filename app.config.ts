import type { ConfigContext, ExpoConfig } from 'expo/config';

type AppEnv = 'development' | 'preview' | 'production';

const env = (process.env.EXPO_PUBLIC_APP_ENV ?? 'development') as AppEnv;
const apiUrl = process.env.EXPO_PUBLIC_API_URL ?? process.env.EXPO_PUBLIC_API_BASE_URL;
// Host of the backend's Email:PublicBaseUrl. Verification and password-reset emails link to
// https://<host>/verify-email#token=… and https://<host>/reset-password#token=…; with this set, those links open the
// app through iOS Universal Links / Android App Links, which only this app can claim (a custom scheme can be
// registered by any app). The host must serve /.well-known/apple-app-site-association and assetlinks.json.
const linkHost = process.env.EXPO_PUBLIC_LINK_HOST?.trim() || null;
const linkPaths = ['/verify-email', '/reset-password'];

// Production builds must point to a real HTTPS API and must use identifiers supplied by the owner.
if (env === 'production') {
  // The API address may be given as EXPO_PUBLIC_API_URL or EXPO_PUBLIC_API_BASE_URL (the app reads either).
  const missing = [...(apiUrl ? [] : ['EXPO_PUBLIC_API_URL']), ...['EXPO_PUBLIC_IOS_BUNDLE_ID', 'EXPO_PUBLIC_ANDROID_PACKAGE', 'EXPO_PUBLIC_LINK_HOST']
    .filter(name => !process.env[name])];
  if (missing.length) throw new Error(`Production build requires: ${missing.join(', ')}`);
  const url = new URL(apiUrl!);
  if (url.protocol !== 'https:' || ['localhost', '127.0.0.1', '10.0.2.2'].includes(url.hostname)) {
    throw new Error('Production API URL must be a public HTTPS address.');
  }
  if (!/^[a-z0-9.-]+\.[a-z]{2,}$/i.test(linkHost!)) throw new Error('EXPO_PUBLIC_LINK_HOST must be a bare host name, e.g. app.example.com.');
  // RevenueCat Test Store keys (test_…) simulate purchases without StoreKit; App Review rejects apps that ship them.
  const iosKey = process.env.EXPO_PUBLIC_REVENUECAT_IOS_KEY?.trim();
  if (!iosKey?.startsWith('appl_')) throw new Error('Production build requires the RevenueCat App Store key (EXPO_PUBLIC_REVENUECAT_IOS_KEY=appl_…).');
  if (process.env.EXPO_PUBLIC_REVENUECAT_ANDROID_KEY?.trim().startsWith('test_')) {
    throw new Error('EXPO_PUBLIC_REVENUECAT_ANDROID_KEY is a Test Store key; use the Play Store key (goog_…) or leave it unset.');
  }
}

const bundleId = process.env.EXPO_PUBLIC_IOS_BUNDLE_ID ?? 'com.lifetracker.mobile.dev';
const androidPackage = process.env.EXPO_PUBLIC_ANDROID_PACKAGE ?? 'com.lifetracker.mobile.dev';
// EAS project (expo.dev account "secenory"); EAS_PROJECT_ID can override it.
const easProjectId = process.env.EAS_PROJECT_ID ?? 'ec53ad91-f955-4700-a1b0-eb6f4e82347c';

export default ({ config }: ConfigContext): ExpoConfig => ({
  ...config,
  name: env === 'production' ? 'Timelance' : `Timelance (${env})`,
  slug: 'lifetracker-mobile',
  scheme: 'lifetracker',
  version: '1.0.0',
  orientation: 'portrait',
  icon: './assets/icon.png',
  userInterfaceStyle: 'automatic',
  runtimeVersion: { policy: 'appVersion' },
  owner: process.env.EXPO_OWNER ?? 'secenory',
  ...(easProjectId ? { updates: { url: `https://u.expo.dev/${easProjectId}` } } : {}),
  ios: {
    bundleIdentifier: bundleId,
    buildNumber: process.env.IOS_BUILD_NUMBER ?? '1',
    supportsTablet: false,
    config: { usesNonExemptEncryption: false },
    // The splash is dark in both modes: light status bar text until the app takes over.
    infoPlist: { UIStatusBarStyle: 'UIStatusBarStyleLightContent' },
    ...(linkHost ? { associatedDomains: [`applinks:${linkHost}`] } : {}),
  },
  android: {
    package: androidPackage,
    adaptiveIcon: { foregroundImage: './assets/adaptive-icon.png', backgroundColor: '#0A1A6B' },
    versionCode: Number(process.env.ANDROID_VERSION_CODE ?? 1),
    ...(linkHost ? {
      intentFilters: [{
        action: 'VIEW',
        autoVerify: true,
        data: linkPaths.map(pathPrefix => ({ scheme: 'https', host: linkHost, pathPrefix })),
        category: ['BROWSABLE', 'DEFAULT'],
      }],
    } : {}),
  },
  plugins: [
    'expo-router',
    'expo-secure-store',
    // SQLCipher: the local database is encrypted with a key kept in SecureStore (not available in Expo Go).
    ['expo-sqlite', { useSQLCipher: true }],
    'expo-localization',
    'expo-sharing',
    '@react-native-community/datetimepicker',
    // Premium calendar integration: device calendar events are read on the device only (never uploaded).
    ['expo-calendar', {
      calendarPermission: 'Timelance shows your calendar events in the planner and turns them into time entries. Events stay on your device.',
    }],
    // Siri, Shortcuts and the Control Center control. Must stay above 'expo-widgets' (it patches that plugin's files).
    './plugins/withTimelanceShortcuts.js',
    // Live Activity for the running timer (Lock Screen + Dynamic Island). Needs a development build; Expo Go skips it.
    ['expo-widgets', {
      groupIdentifier: `group.${bundleId}`,
      widgets: [{
        name: 'TodayWidget',
        displayName: 'Timelance',
        description: 'Today: tracked time, the running timer and your next planned activities.',
        supportedFamilies: ['systemSmall', 'systemMedium', 'systemLarge'],
      }],
    }],
    // Brand splash: the icon and the wordmark on deep navy, the same in light and dark mode.
    ['expo-splash-screen', {
      image: './assets/splash.png',
      backgroundColor: '#070B24',
      dark: { image: './assets/splash.png', backgroundColor: '#070B24' },
      imageWidth: 220,
    }],
  ],
  experiments: { typedRoutes: false },
  extra: {
    appEnv: env,
    ...(easProjectId ? { eas: { projectId: easProjectId } } : {}),
  },
});
