/**
 * `macnoc ping <title>`: send a push. Also routes `ping ask` and `ping wait`, which
 * live in ask.ts. Text can come from the arguments or from stdin, so the command fits
 * at the end of a pipe (`tail build.log | macnoc ping "Build failed" -m -`).
 */

import { isHeld, unwrap } from "@macnoc/sdk";
import { call, connect } from "../api.ts";
import { joined, parse, parsePriority, parseUrl } from "../args.ts";
import type { Context } from "../context.ts";
import { EXIT, type ExitCode } from "../errors.ts";
import { DONE, json } from "../output.ts";
import { readText } from "../text.ts";
import { ask, waitFor } from "./ask.ts";

export function ping(argv: readonly string[], ctx: Context): Promise<ExitCode> {
  const [first, ...rest] = argv;
  if (first === "ask") return ask(rest, ctx);
  if (first === "wait") return waitFor(rest, ctx);
  return send(argv, ctx);
}

async function send(argv: readonly string[], ctx: Context): Promise<ExitCode> {
  const { values, positionals } = parse(
    argv,
    {
      message: { type: "string", short: "m" },
      channel: { type: "string", short: "c" },
      priority: { type: "string", short: "p" },
      markdown: { type: "boolean" },
      url: { type: "string" },
      dedupe: { type: "string" },
      json: { type: "boolean" },
    },
    "ping",
  );
  const priority = parsePriority(values.priority, "ping");
  const url = parseUrl(values.url, "ping");
  const { title, body } = await readText(ctx, joined(positionals), values.message, "ping");

  const api = connect(ctx);
  const res = await call(api, () =>
    api.client.POST("/v1/ping/messages", {
      body: {
        title,
        ...(body ? { body } : {}),
        ...(values.channel ? { channel: values.channel } : {}),
        ...(priority ? { priority } : {}),
        ...(values.markdown ? { format: "markdown" as const } : {}),
        ...(url ? { url } : {}),
        ...(values.dedupe ? { dedupe_key: values.dedupe } : {}),
      },
    }),
  );
  const sent = await call(api, async () => unwrap(res));
  if (values.json) ctx.out(json(sent));
  if (isHeld(sent)) {
    // Accepted: the edge sends it exactly once when the API is back, so this is a success.
    ctx.err(
      `${DONE} Macnoc's API is down right now, so the push is held and goes out when it's back.`,
    );
    return EXIT.ok;
  }
  if (sent.deduplicated) {
    ctx.err(
      `${DONE} Not sent again: \\${sent.channel.slug} got this dedupe key in the last 10 minutes.`,
    );
  } else {
    ctx.err(`${DONE} Sent to \\${sent.channel.slug}`);
  }
  return EXIT.ok;
}
