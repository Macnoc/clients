/**
 * Waiting for an approval and saying how it ended. The wait long-polls the API
 * (`?wait=30`) and rides out network trouble (a laptop lid, a train tunnel) until the
 * approval's own deadline, because giving up early would leave a script stuck in
 * neither state. What counts as "approved" is the chosen option's kind, so custom
 * answers and an approve-on-timeout setup map to exit codes the same way.
 */

import { type Approval, MacnocError } from "@macnoc/sdk";
import { isAbort } from "./api.ts";
import { DONE, FAILED } from "./output.ts";

/** How long past `expires_at` to keep trying while the API can't be reached. */
const GRACE_MS = 2 * 60 * 1000;
const MAX_BACKOFF_MS = 15_000;

export type WaitResult =
  | { readonly kind: "answered"; readonly approval: Approval }
  | { readonly kind: "interrupted"; readonly approval: Approval };

export interface WaitOptions {
  readonly initial: Approval;
  /** One long-poll of `GET /v1/ping/approvals/{id}?wait=30`. */
  readonly poll: (signal: AbortSignal) => Promise<Approval>;
  readonly sleep: (ms: number, signal?: AbortSignal) => Promise<void>;
  readonly now: () => number;
  readonly signal: AbortSignal;
}

/** Network errors, 429 and 5xx pass; a 401, 403 or 404 won't change by waiting. */
export function worthRetrying(error: unknown): boolean {
  if (error instanceof MacnocError) return error.status === 429 || error.status >= 500;
  return error instanceof TypeError;
}

export async function waitForAnswer(options: WaitOptions): Promise<WaitResult> {
  const { poll, sleep, now, signal } = options;
  let current = options.initial;
  let failures = 0;
  while (current.status === "pending") {
    if (signal.aborted) return { kind: "interrupted", approval: current };
    try {
      current = await poll(signal);
      failures = 0;
    } catch (error) {
      if (signal.aborted || isAbort(error)) return { kind: "interrupted", approval: current };
      const pastDeadline = now() > Date.parse(current.expires_at) + GRACE_MS;
      if (!worthRetrying(error) || pastDeadline) throw error;
      failures += 1;
      await sleep(Math.min(MAX_BACKOFF_MS, 1000 * 2 ** (failures - 1)), signal);
    }
  }
  return { kind: "answered", approval: current };
}

type Option = Approval["options"][number];

export function chosenOption(approval: Approval): Option | null {
  return approval.options.find((o) => o.id === approval.outcome) ?? null;
}

/** Approved means the chosen option, by a person or by the timeout rule, is an approve. */
export function isApproved(approval: Approval): boolean {
  return chosenOption(approval)?.kind === "approve";
}

const VIA: Record<string, string> = {
  app: "in the app",
  web: "in the dashboard",
  api: "through the API",
};

/** One line on how the approval ended, e.g. "✓ Approved in the app". */
export function describeOutcome(approval: Approval): string {
  const option = chosenOption(approval);
  const mark = isApproved(approval) ? DONE : FAILED;
  if (approval.status === "canceled") return `${FAILED} Canceled before anyone answered.`;
  if (approval.status === "expired") {
    return `${mark} No answer in time, so it counts as "${option?.label ?? approval.outcome}".`;
  }
  const where = VIA[approval.resolved_via ?? ""] ?? "";
  const tail = where ? ` ${where}` : "";
  if (option?.kind === "approve" && option.label === "Approve") return `${mark} Approved${tail}.`;
  if (option?.kind === "deny" && option.label === "Deny") return `${mark} Denied${tail}.`;
  // A neutral answer is a choice, not a failure, even though it exits 1.
  const lead = option?.kind === "neutral" ? "" : `${mark} `;
  return `${lead}Answered "${option?.label ?? approval.outcome}"${tail}.`;
}
