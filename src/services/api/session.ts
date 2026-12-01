import Constants from 'expo-constants';
import { randomUUID } from 'expo-crypto';
import * as Device from 'expo-device';
import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';
import { create } from 'zustand';
import type { Tokens } from './contracts';
import { ApiError, apiBaseUrl, request, type RequestOptions } from './http';

export type SessionStatus = 'loading' | 'signedOut' | 'signedIn';
type SessionState = {
  status: SessionStatus;
  tokens: Tokens | null;
  /** Account id (JWT `sub`). Scopes every local row. */
  ownerId: string | null;
  storageError: boolean;
  /** Set when the server rejected the refresh token, so the UI can explain why the user was signed out. */
  expired: boolean;
};

export const useSession = create<SessionState>(() => ({
  status: 'loading', tokens: null, ownerId: null, storageError: false, expired: false,
}));

const tokenKey = 'lifetracker-session-v2';
const legacyTokenKey = 'lifetracker-session-v1';
const deviceKey = 'lifetracker-device-v1';

/** Incremented on every sign-in and sign-out; requests started under an older generation are discarded. */
let generation = 0;
let hydration: Promise<void> | undefined;
let refreshing: { generation: number; promise: Promise<Tokens> } | undefined;
let storageWrites: Promise<unknown> = Promise.resolve();
let device: Promise<string> | undefined;

// A release build without the variable is treated as production, so it never accepts plain HTTP by accident.
// Development builds are recognised by __DEV__ regardless.
const appEnv = process.env.EXPO_PUBLIC_APP_ENV ?? 'production';
const rawBaseUrl = process.env.EXPO_PUBLIC_API_URL ?? process.env.EXPO_PUBLIC_API_BASE_URL;

const isDevelopment = __DEV__ || appEnv === 'development';

/**
 * In development, `localhost` only works on the iOS simulator. On an Android emulator the host machine is 10.0.2.2,
 * and on a physical device it is the machine running the Expo dev server (Metro's LAN address).
 */
export function resolveDevelopmentUrl(value: string | undefined, options: { isDevice: boolean; os: string; metroHost?: string }) {
  if (!value) return value;
  let url: URL;
  try { url = new URL(value.trim()); } catch { return value; }
  if (!['localhost', '127.0.0.1'].includes(url.hostname)) return value;
  if (options.isDevice && options.metroHost) url.hostname = options.metroHost;
  else if (!options.isDevice && options.os === 'android') url.hostname = '10.0.2.2';
  else return value;
  return url.toString();
}

let resolvedBaseUrl: string | undefined;
export function getApiBaseUrl() {
  return resolvedBaseUrl ??= apiBaseUrl(isDevelopment ? resolveDevelopmentUrl(rawBaseUrl, {
    isDevice: Device.isDevice, os: Platform.OS, metroHost: Constants.expoConfig?.hostUri?.split(':')[0],
  }) : rawBaseUrl, isDevelopment);
}

/** Host shown in development error messages, so a wrong address is easy to spot. */
export function apiHostForDiagnostics() {
  if (!isDevelopment) return null;
  try { return new URL(getApiBaseUrl()).host; } catch { return rawBaseUrl ?? null; }
}

export function ownerFromToken(token: string): string | null {
  try {
    const part = token.split('.')[1];
    const base64 = part.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((part.length + 3) % 4);
    const claims = JSON.parse(atob(base64)) as { sub?: unknown };
    return typeof claims.sub === 'string' ? claims.sub : null;
  } catch {
    return null;
  }
}

/** Tokens are not carried to another phone by an iCloud/iTunes backup: a restored device signs in again. */
const tokenStoreOptions: SecureStore.SecureStoreOptions = { keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY };

function persist(tokens: Tokens | null, expected: number) {
  const work = storageWrites.then(async () => {
    if (expected !== generation) return;
    if (tokens) await SecureStore.setItemAsync(tokenKey, JSON.stringify(tokens), tokenStoreOptions);
    else await SecureStore.deleteItemAsync(tokenKey);
    if (expected !== generation) return;
    if (tokens) useSession.setState({ status: 'signedIn', tokens, ownerId: ownerFromToken(tokens.accessToken), expired: false });
    else useSession.setState({ status: 'signedOut', tokens: null, ownerId: null });
  });
  storageWrites = work.catch(() => undefined);
  return work;
}

export function hydrateSession() {
  return hydration ??= (async () => {
    try {
      let value = await SecureStore.getItemAsync(tokenKey);
      if (!value) {
        value = await SecureStore.getItemAsync(legacyTokenKey);
        if (value) {
          await SecureStore.setItemAsync(tokenKey, value, tokenStoreOptions);
          await SecureStore.deleteItemAsync(legacyTokenKey);
        }
      }
      const tokens: Tokens | null = value ? JSON.parse(value) : null;
      const ownerId = tokens ? ownerFromToken(tokens.accessToken) : null;
      if (tokens && ownerId && Date.parse(tokens.refreshTokenExpiresAt) > Date.now()) {
        useSession.setState({ status: 'signedIn', tokens, ownerId });
        return;
      }
      if (value) await SecureStore.deleteItemAsync(tokenKey);
      useSession.setState({ status: 'signedOut' });
    } catch {
      useSession.setState({ status: 'signedOut', storageError: true });
    }
  })();
}

export function deviceId() {
  return device ??= (async () => {
    const stored = await SecureStore.getItemAsync(deviceKey);
    if (stored) return stored;
    const id = randomUUID();
    await SecureStore.setItemAsync(deviceKey, id);
    return id;
  })().catch((error: unknown) => {
    device = undefined;
    throw error;
  });
}

function deviceName() {
  const name = Constants.deviceName?.trim();
  const platform = Platform.OS === 'ios' ? 'iOS' : Platform.OS === 'android' ? 'Android' : Platform.OS;
  return (name ? `${name} · ${platform}` : `LifeTracker ${platform}`).slice(0, 100);
}

export function publicRequest<T>(path: string, options?: RequestOptions) {
  return request<T>(getApiBaseUrl(), path, options);
}

export async function signIn(email: string, password: string) {
  const expected = ++generation;
  const tokens = await publicRequest<Tokens>('/auth/login', {
    method: 'POST', body: { email, password, deviceId: await deviceId(), deviceName: deviceName() },
  });
  if (!ownerFromToken(tokens.accessToken)) throw new ApiError('Unexpected token.', 200, 'invalid_response', 'invalid_response');
  await persist(tokens, expected);
}

/** Forgets the local session. Local data cleanup is the caller's responsibility (see features/auth/logout). */
export async function clearSession(options: { expired?: boolean } = {}) {
  const expected = ++generation;
  await persist(null, expected);
  if (options.expired) useSession.setState({ expired: true });
}

function renew(stale: Tokens, expected: number) {
  if (expected !== generation) throw new ApiError('Session changed.', 401, 'session_changed', 'http');
  const current = useSession.getState().tokens;
  if (current && current.accessToken !== stale.accessToken) return Promise.resolve(current);
  if (refreshing?.generation === expected) return refreshing.promise;
  const promise = (async () => {
    try {
      const tokens = await publicRequest<Tokens>('/auth/refresh', { method: 'POST', body: { token: stale.refreshToken } });
      // The old refresh token is now redeemed on the server: store the new pair before anything else.
      await persist(tokens, expected);
      if (expected !== generation) throw new ApiError('Session changed.', 401, 'session_changed', 'http');
      return tokens;
    } catch (error) {
      // Only an explicit rejection ends the session. Offline or server errors keep the user signed in.
      if (error instanceof ApiError && error.status === 401 && expected === generation) await clearSession({ expired: true });
      throw error;
    } finally {
      if (refreshing?.generation === expected) refreshing = undefined;
    }
  })();
  refreshing = { generation: expected, promise };
  return promise;
}

export async function authenticatedRequest<T>(path: string, options: RequestOptions = {}) {
  const expected = generation;
  let tokens = useSession.getState().tokens;
  if (!tokens) throw new ApiError('Sign in required.', 401, 'unauthorized', 'http');
  // Refresh slightly early to avoid sending a token that expires in flight.
  if (Date.parse(tokens.accessTokenExpiresAt) - 20_000 <= Date.now()) tokens = await renew(tokens, expected);
  try {
    const data = await publicRequest<T>(path, { ...options, token: tokens.accessToken });
    if (generation !== expected) throw new ApiError('Session changed.', 401, 'session_changed', 'http');
    return data;
  } catch (error) {
    if (!(error instanceof ApiError) || error.status !== 401 || error.code === 'invalid_credentials' || generation !== expected) throw error;
    const updated = await renew(tokens, expected);
    const data = await publicRequest<T>(path, { ...options, token: updated.accessToken });
    if (generation !== expected) throw new ApiError('Session changed.', 401, 'session_changed', 'http');
    return data;
  }
}
