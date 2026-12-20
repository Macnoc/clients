/**
 * A `fetch` that retries what is safe to retry: network errors, timeouts, 429 and
 * 502/503/504, for GET/HEAD/PUT/DELETE and for any request carrying an `Idempotency-Key`
 * (the API replays the first answer for a repeated key, so a retried POST can't
 * double-send). Once the caller's own signal aborts there is nobody left to retry for.
 */

export interface RetryOptions {
  /** Extra attempts after the first. Default 3. */
  readonly retries?: number;
  /** First backoff in ms; doubles each attempt, with jitter. Default 300. */
  readonly baseDelayMs?: number;
  /** Longest single wait, also caps Retry-After. Default 10 s. */
  readonly maxDelayMs?: number;
  readonly sleep?: (ms: number) => Promise<void>;
}

const RETRY_STATUS = new Set([429, 502, 503, 504]);
const SAFE_METHODS = new Set(["GET", "HEAD", "PUT", "DELETE", "OPTIONS"]);

function retryAfterMs(res: Response): number | undefined {
  const value = res.headers.get("retry-after");
  if (!value) return undefined;
  const seconds = Number(value);
  if (Number.isFinite(seconds)) return seconds * 1000;
  const date = Date.parse(value);
  return Number.isNaN(date) ? undefined : Math.max(0, date - Date.now());
}

export function retryingFetch(base: typeof fetch, options: RetryOptions = {}): typeof fetch {
  const retries = options.retries ?? 3;
  const baseDelay = options.baseDelayMs ?? 300;
  const maxDelay = options.maxDelayMs ?? 10_000;
  const sleep = options.sleep ?? ((ms: number) => new Promise((r) => setTimeout(r, ms)));

  return async (input, init) => {
    const request = new Request(input, init);
    const retryable = SAFE_METHODS.has(request.method) || request.headers.has("idempotency-key");
    for (let attempt = 0; ; attempt++) {
      const last = !retryable || attempt >= retries;
      const backoff = Math.min(maxDelay, baseDelay * 2 ** attempt * (0.5 + Math.random() / 2));
      try {
        const res = await base(request.clone());
        if (last || !RETRY_STATUS.has(res.status)) return res;
        // The edge already holds buffered ingest requests (202), so only real errors land here.
        await pause(sleep(Math.min(maxDelay, retryAfterMs(res) ?? backoff)), request.signal);
      } catch (error) {
        if (last || request.signal.aborted || isAbort(error)) throw error;
        await pause(sleep(backoff), request.signal);
      }
    }
  };
}

function isAbort(error: unknown): boolean {
  return error instanceof Error && error.name === "AbortError";
}

/** Waits between attempts, but no longer than the caller does. */
function pause(wait: Promise<unknown>, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    const stop = () => reject(signal.reason);
    if (signal.aborted) return stop();
    signal.addEventListener("abort", stop, { once: true });
    wait.then(() => resolve(), reject).finally(() => signal.removeEventListener("abort", stop));
  });
}
