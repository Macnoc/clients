/**
 * A time limit for each attempt. `fetch` has none of its own (Node gives up after five
 * minutes, browsers whenever they like), so a connection that stalls would hang the code
 * that sends a ping. The limit covers the whole answer, body included.
 *
 * Built on AbortController and a plain timer, not `AbortSignal.any` and `.timeout`, because
 * React Native's Hermes lacks both and our app uses this client.
 */

/** Longer than the longest wait the API offers: `?wait=30` on an approval. */
export const DEFAULT_TIMEOUT_MS = 45_000;

/** No answer within the time limit. Named as `AbortSignal.timeout` names its own error. */
export class MacnocTimeoutError extends Error {
  readonly timeoutMs: number;
  constructor(timeoutMs: number) {
    super(`Macnoc didn't answer within ${timeoutMs / 1000} seconds.`);
    this.name = "TimeoutError";
    this.timeoutMs = timeoutMs;
  }
}

export function timedFetch(base: typeof fetch, timeoutMs: number): typeof fetch {
  return async (input, init) => {
    const request = new Request(input, init);
    const controller = new AbortController();
    // The caller's own signal still works: whichever comes first ends the request.
    const follow = () => controller.abort(request.signal.reason);
    if (request.signal.aborted) follow();
    else request.signal.addEventListener("abort", follow, { once: true });

    const timedOut = new MacnocTimeoutError(timeoutMs);
    // Left running after the headers so a stalled body ends too; aborting a finished
    // request does nothing.
    const timer: unknown = setTimeout(() => controller.abort(timedOut), timeoutMs);
    letProcessExit(timer);
    try {
      return await base(request, { signal: controller.signal });
    } catch (error) {
      clearTimeout(timer as Parameters<typeof clearTimeout>[0]);
      // Some runtimes reject with a bare AbortError instead of the signal's reason.
      throw controller.signal.reason === timedOut ? timedOut : error;
    }
  };
}

/** Node keeps a process alive for a pending timer, and a script should end when it's done. */
function letProcessExit(timer: unknown): void {
  if (typeof timer === "object" && timer !== null && "unref" in timer) {
    if (typeof timer.unref === "function") timer.unref();
  }
}
