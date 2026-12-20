/**
 * `macnoc ping ask` and `macnoc ping wait`: the approval half of \ping, built for
 * scripts and AI agents. `ask --wait` blocks until a person answers and exits 0 only
 * for an approve answer, so `macnoc ping ask "Deploy?" --wait && deploy` is safe by
 * default: denial, timeout, cancellation and every error stop the deploy.
 */

import { type Approval, isHeld, unwrap } from "@macnoc/sdk";
import { type Api, call, connect, explain } from "../api.ts";
import { describeOutcome, isApproved, waitForAnswer } from "../approval.ts";
import { joined, parse, parseOptions, parsePriority, parseTimeout, parseUrl } from "../args.ts";
import type { Context } from "../context.ts";
import { CliError, EXIT, type ExitCode, usage } from "../errors.ts";
import { DONE, FAILED, humanDuration, json, WAITING } from "../output.ts";
import { readText } from "../text.ts";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function ask(argv: readonly string[], ctx: Context): Promise<ExitCode> {
  const { values, positionals } = parse(
    argv,
    {
      message: { type: "string", short: "m" },
      channel: { type: "string", short: "c" },
      option: { type: "string", short: "o", multiple: true },
      timeout: { type: "string" },
      "on-timeout": { type: "string" },
      biometric: { type: "boolean" },
      priority: { type: "string", short: "p" },
      markdown: { type: "boolean" },
      url: { type: "string" },
      wait: { type: "boolean" },
      json: { type: "boolean" },
    },
    "ping ask",
  );
  const options = parseOptions(values.option ?? [], "ping ask");
  const timeout = parseTimeout(values.timeout, "ping ask");
  const priority = parsePriority(values.priority, "ping ask");
  const url = parseUrl(values.url, "ping ask");
  const onTimeout = values["on-timeout"]?.toLowerCase();
  if (onTimeout && options && !options.some((o) => o.id === onTimeout))
    throw usage(`--on-timeout must be one of the --option ids.`, "ping ask");
  const { title, body } = await readText(ctx, joined(positionals), values.message, "ping ask");

  const api = connect(ctx);
  const res = await call(api, () =>
    api.client.POST("/v1/ping/approvals", {
      body: {
        title,
        ...(body ? { body } : {}),
        ...(values.markdown ? { format: "markdown" as const } : {}),
        ...(values.channel ? { channel: values.channel } : {}),
        ...(options ? { options } : {}),
        ...(timeout ? { timeout } : {}),
        ...(onTimeout ? { timeout_outcome: onTimeout } : {}),
        ...(values.biometric ? { require_biometric: true } : {}),
        ...(priority ? { priority } : {}),
        ...(url ? { url } : {}),
      },
    }),
  );
  const approval = await call(api, async () => unwrap(res));
  // A held approval has no id yet, so there is nothing to print or wait for: to a script
  // that is "couldn't ask" (exit 3), never an approval.
  if (isHeld(approval))
    throw new CliError(
      "Macnoc's API is down right now. The question is held and still gets asked when it's back, but it has no id yet, so it can't be waited for.",
    );

  if (!values.wait) {
    ctx.out(values.json ? json(approval) : approval.id);
    ctx.err(`${DONE} Asked. Wait for the answer with: macnoc ping wait ${approval.id}`);
    return EXIT.ok;
  }
  return follow(ctx, api, approval, { json: values.json === true, cancelOnInterrupt: true });
}

export async function waitFor(argv: readonly string[], ctx: Context): Promise<ExitCode> {
  const { values, positionals } = parse(argv, { json: { type: "boolean" } }, "ping wait");
  const id = positionals[0];
  if (!id || positionals.length > 1 || !UUID.test(id))
    throw usage("Give the approval id that `macnoc ping ask` printed.", "ping wait");
  const api = connect(ctx);
  const approval = await call(api, async () =>
    unwrap(await api.client.GET("/v1/ping/approvals/{id}", { params: { path: { id } } })),
  );
  return follow(ctx, api, approval, { json: values.json === true, cancelOnInterrupt: false });
}

function timeoutLabel(approval: Approval): string {
  const option = approval.options.find((o) => o.id === approval.timeout_outcome);
  return option?.label ?? approval.timeout_outcome;
}

/** Waits for the answer, reports it and turns it into the exit code. */
async function follow(
  ctx: Context,
  api: Api,
  approval: Approval,
  opts: { readonly json: boolean; readonly cancelOnInterrupt: boolean },
): Promise<ExitCode> {
  if (approval.status === "pending") {
    const left = Math.max(0, Math.round((Date.parse(approval.expires_at) - ctx.now()) / 1000));
    ctx.err(
      `${WAITING} waiting for an answer (closes in ${humanDuration(left)}, then it counts as "${timeoutLabel(approval)}")`,
    );
  }
  const controller = new AbortController();
  const stop = ctx.onInterrupt(() => controller.abort());
  let result: Awaited<ReturnType<typeof waitForAnswer>>;
  try {
    result = await waitForAnswer({
      initial: approval,
      poll: async (signal) =>
        unwrap(
          await api.client.GET("/v1/ping/approvals/{id}", {
            params: { path: { id: approval.id }, query: { wait: 30 } },
            signal,
          }),
        ),
      sleep: ctx.sleep,
      now: ctx.now,
      signal: controller.signal,
    });
  } catch (error) {
    explain(error, api);
  } finally {
    stop();
  }

  if (result.kind === "interrupted") {
    if (!opts.cancelOnInterrupt) {
      ctx.err("Stopped waiting. The approval is still open.");
      return EXIT.interrupted;
    }
    // Nobody is waiting for the answer any more, so nobody should be asked for one.
    const canceled = await api.client
      .POST("/v1/ping/approvals/{id}/cancel", { params: { path: { id: approval.id } } })
      .then((res) => res.response.ok)
      .catch(() => false);
    ctx.err(
      canceled
        ? `${FAILED} Stopped. The approval was canceled.`
        : `${FAILED} Stopped, but couldn't cancel the approval. It closes by itself when it times out.`,
    );
    return EXIT.interrupted;
  }

  const answered = result.approval;
  ctx.err(describeOutcome(answered));
  if (opts.json) ctx.out(json(answered));
  else if (!ctx.stdoutIsTty) ctx.out(answered.outcome ?? "");
  return isApproved(answered) ? EXIT.ok : EXIT.notApproved;
}
