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
  const missing = ['EXPO_PUBLIC_API_URL', 'EXPO_PUBLIC_IOS_BUNDLE_ID', 'EXPO_PUBLIC_ANDROID_PACKAGE', 'EXPO_PUBLIC_LINK_HOST']
    .filter(name => !process.env[name]);
  if (missing.length) throw new Error(`Production build requires: ${missing.join(', ')}`);
  const url = new URL(apiUrl!);
  if (url.protocol !== 'https:' || ['localhost', '127.0.0.1', '10.0.2.2'].includes(url.hostname)) {
    throw new Error('Production API URL must be a public HTTPS address.');
  }
  if (!/^[a-z0-9.-]+\.[a-z]{2,}$/i.test(linkHost!)) throw new Error('EXPO_PUBLIC_LINK_HOST must be a bare host name, e.g. app.example.com.');
}

const bundleId = process.env.EXPO_PUBLIC_IOS_BUNDLE_ID ?? 'com.lifetracker.mobile.dev';
const androidPackage = process.env.EXPO_PUBLIC_ANDROID_PACKAGE ?? 'com.lifetracker.mobile.dev';
const easProjectId = process.env.EAS_PROJECT_ID;

export default ({ config }: ConfigContext): ExpoConfig => ({
  ...config,
  name: env === 'production' ? 'LifeTracker' : `LifeTracker (${env})`,
  slug: 'lifetracker-mobile',
  scheme: 'lifetracker',
  version: '0.2.0',
  orientation: 'portrait',
  userInterfaceStyle: 'automatic',
  runtimeVersion: { policy: 'appVersion' },
  ...(process.env.EXPO_OWNER ? { owner: process.env.EXPO_OWNER } : {}),
  ...(easProjectId ? { updates: { url: `https://u.expo.dev/${easProjectId}` } } : {}),
  ios: {
    bundleIdentifier: bundleId,
    buildNumber: process.env.IOS_BUILD_NUMBER ?? '1',
    supportsTablet: true,
    config: { usesNonExemptEncryption: false },
    ...(linkHost ? { associatedDomains: [`applinks:${linkHost}`] } : {}),
  },
  android: {
    package: androidPackage,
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
      calendarPermission: 'LifeTracker shows your calendar events in the planner and turns them into time entries. Events stay on your device.',
    }],
    // Live Activity for the running timer (Lock Screen + Dynamic Island). Needs a development build; Expo Go skips it.
    ['expo-widgets', {
      groupIdentifier: `group.${bundleId}`,
      widgets: [{
        name: 'TodayWidget',
        displayName: 'LifeTracker',
        description: 'Today: tracked time, the running timer and your next planned activities.',
        supportedFamilies: ['systemSmall', 'systemMedium', 'systemLarge'],
      }],
    }],
    ['expo-splash-screen', {
      backgroundColor: '#F7F8FA',
      dark: { backgroundColor: '#101218' },
      imageWidth: 120,
    }],
  ],
  experiments: { typedRoutes: false },
  extra: {
    appEnv: env,
    ...(easProjectId ? { eas: { projectId: easProjectId } } : {}),
  },
});
