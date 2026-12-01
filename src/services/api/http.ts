// Keep this module free of React Native imports: it is exercised directly by Node tests.

export type ApiErrorKind = 'network' | 'timeout' | 'aborted' | 'http' | 'invalid_response';

/**
 * Normalized API failure. `status` is 0 for transport failures, so callers can tell
 * "the server rejected this" apart from "the server could not be reached".
 */
export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly kind: ApiErrorKind;
  readonly fieldErrors: Record<string, string[]>;

  constructor(message: string, status: number, code: string, kind: ApiErrorKind, fieldErrors: Record<string, string[]> = {}) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.kind = kind;
    this.fieldErrors = fieldErrors;
  }

  /** True when retrying later may succeed (offline, timeout, server overload or outage). */
  get transient() {
    return this.kind === 'network' || this.kind === 'timeout' || this.status === 429 || this.status >= 500;
  }
}

export const isTransient = (error: unknown) => error instanceof ApiError && error.transient;

export type RequestOptions = {
  method?: 'GET' | 'POST' | 'PUT' | 'DELETE';
  body?: unknown;
  token?: string;
  signal?: AbortSignal;
  timeoutMs?: number;
  /** Extra attempts for transport failures. Only honoured for GET, which is safe to repeat. */
  retries?: number;
};

export function apiBaseUrl(value: string | undefined, allowHttp = false) {
  if (!value) throw new Error('EXPO_PUBLIC_API_URL is not configured.');
  const url = new URL(value.trim());
  if ((url.protocol !== 'https:' && !(allowHttp && url.protocol === 'http:')) ||
      !url.hostname || url.hostname.toLowerCase() === 'github.com' || url.username || url.password || url.search || url.hash) {
    throw new Error('EXPO_PUBLIC_API_URL must be the address of a running API server.');
  }
  const path = url.pathname.replace(/\/+$/, '');
  return url.origin + (path.endsWith('/api/v1') ? path : path + '/api/v1');
}

const delay = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

export async function request<T>(base: string, path: string, options: RequestOptions = {}): Promise<T> {
  const method = options.method ?? 'GET';
  const attempts = method === 'GET' ? 1 + (options.retries ?? 1) : 1;
  let lastError: unknown;
  for (let attempt = 0; attempt < attempts; attempt++) {
    if (attempt > 0) await delay(400 * 2 ** (attempt - 1));
    try {
      return await send<T>(base, path, method, options);
    } catch (error) {
      lastError = error;
      if (!(error instanceof ApiError) || (error.kind !== 'network' && error.kind !== 'timeout')) throw error;
    }
  }
  throw lastError;
}

async function send<T>(base: string, path: string, method: string, options: RequestOptions): Promise<T> {
  const controller = new AbortController();
  let timedOut = false;
  const timeout = setTimeout(() => { timedOut = true; controller.abort(); }, options.timeoutMs ?? 15_000);
  const forwardAbort = () => controller.abort();
  options.signal?.addEventListener('abort', forwardAbort);
  let response: Response;
  try {
    response = await fetch(base + path, {
      method,
      headers: {
        Accept: 'application/json',
        ...(options.body !== undefined ? { 'Content-Type': 'application/json' } : {}),
        ...(options.token ? { Authorization: 'Bearer ' + options.token } : {}),
      },
      body: options.body === undefined ? undefined : JSON.stringify(options.body),
      signal: controller.signal,
    });
  } catch {
    if (timedOut) throw new ApiError('Request timed out.', 0, 'timeout', 'timeout');
    if (options.signal?.aborted) throw new ApiError('Request cancelled.', 0, 'aborted', 'aborted');
    throw new ApiError('Network request failed.', 0, 'network', 'network');
  } finally {
    clearTimeout(timeout);
    options.signal?.removeEventListener('abort', forwardAbort);
  }

  if (response.status === 204) return undefined as T;
  const result = await response.json().catch(() => null) as Record<string, unknown> | null;
  if (!response.ok) {
    // RFC 9457 problem details, extended by the backend with errorCode and errors.
    const detail = typeof result?.detail === 'string' ? result.detail : typeof result?.title === 'string' ? result.title : `HTTP ${response.status}`;
    const code = typeof result?.errorCode === 'string' ? result.errorCode : defaultCode(response.status);
    const errors = result?.errors && typeof result.errors === 'object' ? result.errors as Record<string, string[]> : {};
    throw new ApiError(detail, response.status, code, 'http', errors);
  }
  if (result?.success !== true || !Object.prototype.hasOwnProperty.call(result, 'data')) {
    throw new ApiError('Unexpected API response.', response.status, 'invalid_response', 'invalid_response');
  }
  return result.data as T;
}

function defaultCode(status: number) {
  return ({ 400: 'validation_error', 401: 'unauthorized', 403: 'forbidden', 404: 'not_found', 409: 'conflict', 429: 'rate_limited' } as Record<number, string>)[status]
    ?? (status >= 500 ? 'server_error' : 'http_error');
}
