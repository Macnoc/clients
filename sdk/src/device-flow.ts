/**
 * The client half of the OAuth device flow (RFC 8628), without any I/O of its own so it
 * can be tested: the caller passes how to ask for the token and how to wait. The person
 * approves in the dashboard (ADR 0019); this loop only waits for that answer.
 */

/** What `POST /v1/auth/device/code` returns (RFC 8628 §3.2). */
export interface DeviceCode {
  readonly device_code: string;
  readonly user_code: string;
  readonly verification_uri: string;
  readonly verification_uri_complete: string;
  readonly expires_in: number;
  readonly interval: number;
}

/** One answer from the token endpoint, already classified. */
export type TokenAnswer =
  | { readonly kind: "token"; readonly token: string }
  | { readonly kind: "pending" }
  | { readonly kind: "slow_down" }
  | { readonly kind: "denied" }
  | { readonly kind: "expired" }
  /** Network trouble or a 5xx: try again on the next tick. */
  | { readonly kind: "retry" };

export type PollOutcome =
  | { readonly ok: true; readonly token: string }
  | { readonly ok: false; readonly reason: "denied" | "expired" | "canceled" };

export interface PollOptions {
  readonly code: DeviceCode;
  readonly fetchToken: () => Promise<TokenAnswer>;
  readonly sleep: (ms: number) => Promise<void>;
  readonly now: () => number;
  /** Checked before every request; set when the person leaves the screen. */
  readonly canceled: () => boolean;
}

/** RFC 8628 §3.5: on slow_down the interval grows by 5 seconds for good. */
const SLOW_DOWN_STEP_S = 5;

export async function pollForToken(options: PollOptions): Promise<PollOutcome> {
  const { code, fetchToken, sleep, now, canceled } = options;
  const deadline = now() + code.expires_in * 1000;
  let interval = Math.max(1, code.interval);
  while (now() < deadline) {
    await sleep(interval * 1000);
    if (canceled()) return { ok: false, reason: "canceled" };
    const answer = await fetchToken();
    switch (answer.kind) {
      case "token":
        return { ok: true, token: answer.token };
      case "denied":
        return { ok: false, reason: "denied" };
      case "expired":
        return { ok: false, reason: "expired" };
      case "slow_down":
        interval += SLOW_DOWN_STEP_S;
        break;
      case "pending":
      case "retry":
        break;
    }
  }
  return { ok: false, reason: "expired" };
}

/** Maps the token endpoint's HTTP answer to a TokenAnswer. */
export function classifyTokenResponse(status: number, body: unknown): TokenAnswer {
  const record = (typeof body === "object" && body !== null ? body : {}) as Record<string, unknown>;
  if (status === 200 && typeof record.access_token === "string" && record.access_token) {
    return { kind: "token", token: record.access_token };
  }
  switch (record.error) {
    case "authorization_pending":
      return { kind: "pending" };
    case "slow_down":
      return { kind: "slow_down" };
    case "access_denied":
      return { kind: "denied" };
    case "expired_token":
    case "invalid_grant":
      return { kind: "expired" };
    default:
      return { kind: "retry" };
  }
}

/** "YNBRPLVS" → "YNBR-PLVS", easier to compare by eye. */
export function formatUserCode(code: string): string {
  const clean = code.toUpperCase().replace(/[^A-Z0-9]/g, "");
  return clean.length === 8 ? `${clean.slice(0, 4)}-${clean.slice(4)}` : clean;
}
