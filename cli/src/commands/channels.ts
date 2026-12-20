/**
 * `macnoc channels` lists the team's channels; `channels create` makes one. The list
 * marks the default channel, the one `macnoc ping` uses without `--channel`.
 */

import { unwrap } from "@macnoc/sdk";
import { call, connect } from "../api.ts";
import { joined, parse } from "../args.ts";
import type { Context } from "../context.ts";
import { EXIT, type ExitCode, usage } from "../errors.ts";
import { DONE, json, table } from "../output.ts";

const SLUG = /^[a-z0-9](?:[a-z0-9-]{0,38}[a-z0-9])?$/;

/** "Deploys & Releases" → "deploys-releases", the same rule the dashboard uses. */
export function slugify(name: string): string {
  return name
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40)
    .replace(/-+$/, "");
}

export async function channels(argv: readonly string[], ctx: Context): Promise<ExitCode> {
  const [first, ...rest] = argv;
  if (first === "create") return create(rest, ctx);
  if (first === "list") return list(rest, ctx);
  return list(argv, ctx);
}

async function list(argv: readonly string[], ctx: Context): Promise<ExitCode> {
  const { values, positionals } = parse(argv, { json: { type: "boolean" } }, "channels");
  if (positionals.length > 0)
    throw usage(`Unknown channels command "${positionals[0]}".`, "channels");
  const api = connect(ctx);
  const { data } = await call(api, async () => unwrap(await api.client.GET("/v1/ping/channels")));
  if (values.json) {
    ctx.out(json(data));
    return EXIT.ok;
  }
  if (data.length === 0) {
    ctx.err("No channels yet. Create one with: macnoc channels create Deploys");
    return EXIT.ok;
  }
  const first = [...data].sort((a, b) => a.created_at.localeCompare(b.created_at))[0];
  const rows = data.map((c) => [
    `\\${c.slug}${c.id === first?.id ? " (default)" : ""}`,
    c.name,
    String(c.member_count),
    c.private ? "private" : "",
  ]);
  for (const line of table(["CHANNEL", "NAME", "MEMBERS", ""], rows)) ctx.out(line);
  return EXIT.ok;
}

async function create(argv: readonly string[], ctx: Context): Promise<ExitCode> {
  const { values, positionals } = parse(
    argv,
    {
      slug: { type: "string" },
      private: { type: "boolean" },
      description: { type: "string" },
      json: { type: "boolean" },
    },
    "channels",
  );
  const name = joined(positionals);
  if (!name)
    throw usage("Give the channel a name, e.g. macnoc channels create Deploys.", "channels");
  if (name.length > 60) throw usage("Channel names can be up to 60 characters.", "channels");
  const slug = values.slug ?? slugify(name);
  if (!SLUG.test(slug))
    throw usage(
      `"${slug}" can't be a slug: use 1 to 40 lowercase letters, digits and dashes.`,
      "channels",
    );
  const api = connect(ctx);
  const created = await call(api, async () =>
    unwrap(
      await api.client.POST("/v1/ping/channels", {
        body: {
          name,
          slug,
          ...(values.private ? { private: true } : {}),
          ...(values.description ? { description: values.description } : {}),
        },
      }),
    ),
  );
  if (values.json) ctx.out(json(created));
  ctx.err(`${DONE} Created \\${created.slug}${created.private ? " (private)" : ""}`);
  return EXIT.ok;
}
