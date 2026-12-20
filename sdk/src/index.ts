/**
 * The Macnoc API client: `openapi-fetch` typed by the generated schema (see
 * `npm run generate`), with safe retries, a time limit and idempotency keys for sends. One client
 * for the dashboard (cookie session), the CLI and agents (API key or bearer token).
 *
 * ```ts
 * const macnoc = createMacnocClient({ apiKey: process.env.MACNOC_API_KEY });
 * const sent = unwrap(await macnoc.POST("/v1/ping/messages", { body: { channel: "deploys", title: "Done" } }));
 * if (!isHeld(sent)) console.log(sent.id);
 * ```
 */

import createClient, { type Client, type Middleware } from "openapi-fetch";
import { type RetryOptions, retryingFetch } from "./retry.ts";
import type { Held, paths } from "./schema.ts";
import { DEFAULT_TIMEOUT_MS, MacnocTimeoutError, timedFetch } from "./timeout.ts";

export type * from "./schema.ts";
export { MacnocTimeoutError, type RetryOptions, retryingFetch };

export type MacnocClient = Client<paths>;

export interface ClientOptions {
  /** Default https://api.macnoc.com. */
  readonly baseUrl?: string;
  /** `mk_live_…`/`mk_test_…` API key, or a session bearer token (CLI, mobile). */
  readonly apiKey?: string;
  /** Browser dashboards send the session cookie instead of a key. */
  readonly credentials?: RequestCredentials;
  readonly fetch?: typeof fetch;
  /** `false` turns retries off. */
  readonly retry?: RetryOptions | false;
  /**
   * Longest wait for one attempt, in ms; retries each get their own. Default 45 s, above
   * the 30 s an approval can be waited for. `false` turns the limit off.
   */
  readonly timeoutMs?: number | false;
  /** Sent as User-Agent where the runtime allows it (Node, not browsers). */
  readonly userAgent?: string;
  /** Extra headers on every request. */
  readonly headers?: Record<string, string>;
}

/** Sends that the API makes idempotent with a key; the client adds one if missing. */
const IDEMPOTENT_POSTS = [/^\/v1\/ping\/messages$/, /^\/v1\/ping\/approvals$/];

const idempotency: Middleware = {
  onRequest({ request, schemaPath }) {
    if (
      request.method === "POST" &&
      !request.headers.has("idempotency-key") &&
      IDEMPOTENT_POSTS.some((re) => re.test(schemaPath))
    ) {
      request.headers.set("idempotency-key", crypto.randomUUID());
    }
    return request;
  },
};

export function createMacnocClient(options: ClientOptions = {}): MacnocClient {
  const plain = options.fetch ?? globalThis.fetch.bind(globalThis);
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const base = timeoutMs === false ? plain : timedFetch(plain, timeoutMs);
  const headers: Record<string, string> = { ...options.headers };
  if (options.apiKey) headers.authorization = `Bearer ${options.apiKey}`;
  if (options.userAgent) headers["user-agent"] = options.userAgent;
  const client = createClient<paths>({
    baseUrl: (options.baseUrl ?? "https://api.macnoc.com").replace(/\/$/, ""),
    headers,
    ...(options.credentials ? { credentials: options.credentials } : {}),
    fetch: options.retry === false ? base : retryingFetch(base, options.retry),
  });
  client.use(idempotency);
  return client;
}

/** The API's error body (RFC 9457 problem details). */
export interface Problem {
  readonly type: string;
  readonly title: string;
  readonly status: number;
  readonly code: string;
  readonly detail: string;
  readonly request_id?: string;
  readonly issues?: readonly { readonly path: string; readonly message: string }[];
  readonly [extra: string]: unknown;
}

export class MacnocError extends Error {
  readonly status: number;
  readonly code: string;
  readonly problem: Problem;
  constructor(problem: Problem) {
    super(problem.detail || problem.title);
    this.name = "MacnocError";
    this.status = problem.status;
    this.code = problem.code;
    this.problem = problem;
  }
}

function asProblem(error: unknown, status: number): Problem {
  if (error && typeof error === "object" && "code" in error && "detail" in error) {
    return error as Problem;
  }
  return {
    type: "about:blank",
    title: "Request failed",
    status,
    code: "unknown",
    detail: `The API answered ${status}.`,
  };
}

/** Returns `data`, or throws `MacnocError` with the API's problem details. */
export function unwrap<T>(result: { data?: T; error?: unknown; response: Response }): T {
  if (result.error !== undefined || !result.response.ok) {
    throw new MacnocError(asProblem(result.error, result.response.status));
  }
  return result.data as T;
}

/**
 * True when Macnoc's edge is holding the send because the API can't be reached (status
 * 202): it goes out once the API is back, and until then there is no message or approval
 * to read an id from. A held approval can't be waited for: treat it as "couldn't ask".
 */
export function isHeld(data: unknown): data is Held {
  return typeof data === "object" && data !== null && "buffered" in data && data.buffered === true;
}
