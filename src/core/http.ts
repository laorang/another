/**
 * Small HTTP layer shared by all provider adapters. Every adapter takes a
 * `HttpClient` so tests can replace the network with a fake.
 */

export class HttpError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly body: string,
    readonly url: string,
  ) {
    super(message);
  }
}

export type HttpClient = (url: string, init?: RequestInit) => Promise<Response>;

const RETRYABLE = new Set([408, 409, 425, 429, 500, 502, 503, 504]);

export interface RequestOptions extends RequestInit {
  /** Retries for network errors and retryable status codes (default 3). */
  retries?: number;
  timeoutMs?: number;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Strip secrets from URLs before they appear in errors or logs. */
export function redactUrl(url: string): string {
  try {
    const u = new URL(url);
    for (const key of [...u.searchParams.keys()]) {
      if (/token|key|secret|signature|password/i.test(key)) u.searchParams.set(key, "REDACTED");
    }
    return u.toString();
  } catch {
    return url;
  }
}

export async function request(http: HttpClient, url: string, opts: RequestOptions = {}): Promise<Response> {
  const { retries = 3, timeoutMs = 120_000, ...init } = opts;
  let attempt = 0;
  for (;;) {
    try {
      const res = await http(url, { ...init, signal: AbortSignal.timeout(timeoutMs) });
      if (res.ok) return res;
      const body = await res.text().catch(() => "");
      if (attempt < retries && RETRYABLE.has(res.status)) {
        const retryAfter = Number(res.headers.get("retry-after"));
        await sleep(Number.isFinite(retryAfter) && retryAfter > 0 ? retryAfter * 1000 : backoff(attempt));
        attempt++;
        continue;
      }
      throw new HttpError(
        `HTTP ${res.status} from ${redactUrl(url)}: ${body.slice(0, 500)}`,
        res.status,
        body,
        redactUrl(url),
      );
    } catch (err) {
      if (err instanceof HttpError) throw err;
      if (attempt >= retries) throw err;
      await sleep(backoff(attempt));
      attempt++;
    }
  }
}

function backoff(attempt: number): number {
  return Math.min(30_000, 500 * 2 ** attempt) * (0.75 + Math.random() * 0.5);
}

export async function requestJson<T = any>(http: HttpClient, url: string, opts: RequestOptions = {}): Promise<T> {
  const res = await request(http, url, opts);
  const text = await res.text();
  try {
    return JSON.parse(text) as T;
  } catch {
    throw new HttpError(`Expected JSON from ${redactUrl(url)}, got: ${text.slice(0, 200)}`, res.status, text, redactUrl(url));
  }
}

export const defaultHttp: HttpClient = (url, init) => fetch(url, init);

/** Poll `check` until it returns a value, waiting `intervalMs` between tries. */
export async function poll<T>(
  check: () => Promise<T | undefined>,
  { intervalMs = 5000, timeoutMs = 15 * 60_000, what = "operation" } = {},
): Promise<T> {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const v = await check();
    if (v !== undefined) return v;
    if (Date.now() > deadline) throw new Error(`Timed out waiting for ${what}`);
    await sleep(intervalMs);
  }
}
