/**
 * `macnoc keys`: list, create and revoke API keys. The API lets only signed-in people
 * manage keys (a leaked key can't mint more), so these commands need `macnoc login`.
 * A new key goes to stdout once, alone on its line, so it can be piped into a secret
 * store without ever being echoed with other text.
 */

import { type ApiKey, unwrap } from "@macnoc/sdk";
import { type Api, call, connect } from "../api.ts";
import { joined, parse } from "../args.ts";
import type { Context } from "../context.ts";
import { CliError, EXIT, type ExitCode, usage } from "../errors.ts";
import { DONE, json, shortDate, table } from "../output.ts";

const SCOPES = ["ping:send", "ping:approve", "ping:read", "ping:manage"] as const;
type Scope = (typeof SCOPES)[number];

function needsLogin(api: Api): void {
  if (api.credential.kind === "key")
    throw new CliError(
      "Managing keys needs a signed-in person, not an API key. Unset MACNOC_API_KEY and run `macnoc login`.",
    );
}

export async function keys(argv: readonly string[], ctx: Context): Promise<ExitCode> {
  const [first, ...rest] = argv;
  if (first === "create") return create(rest, ctx);
  if (first === "revoke") return revoke(rest, ctx);
  if (first === "list") return list(rest, ctx);
  return list(argv, ctx);
}

async function fetchKeys(api: Api): Promise<ApiKey[]> {
  return call(api, async () => unwrap(await api.client.GET("/v1/keys")).data);
}

async function list(argv: readonly string[], ctx: Context): Promise<ExitCode> {
  const { values, positionals } = parse(argv, { json: { type: "boolean" } }, "keys");
  if (positionals.length > 0) throw usage(`Unknown keys command "${positionals[0]}".`, "keys");
  const api = connect(ctx);
  needsLogin(api);
  const data = await fetchKeys(api);
  if (values.json) {
    ctx.out(json(data));
    return EXIT.ok;
  }
  if (data.length === 0) {
    ctx.err("No API keys yet. Create one with: macnoc keys create CI");
    return EXIT.ok;
  }
  const rows = data.map((k) => [
    k.name,
    `${k.prefix}…`,
    k.scopes.join(","),
    shortDate(k.last_used_at),
    k.id,
  ]);
  for (const line of table(["NAME", "KEY", "SCOPES", "LAST USED", "ID"], rows)) ctx.out(line);
  return EXIT.ok;
}

async function create(argv: readonly string[], ctx: Context): Promise<ExitCode> {
  const { values, positionals } = parse(
    argv,
    {
      scope: { type: "string", multiple: true },
      test: { type: "boolean" },
      json: { type: "boolean" },
    },
    "keys",
  );
  const name = joined(positionals);
  if (!name) throw usage("Name the key after where it's used, e.g. macnoc keys create CI.", "keys");
  if (name.length > 80) throw usage("Key names can be up to 80 characters.", "keys");
  const scopes: Scope[] = [];
  for (const raw of values.scope ?? []) {
    const scope = SCOPES.find((s) => s === raw);
    if (!scope) throw usage(`Unknown scope "${raw}". Scopes: ${SCOPES.join(", ")}.`, "keys");
    if (!scopes.includes(scope)) scopes.push(scope);
  }
  const api = connect(ctx);
  needsLogin(api);
  const created = await call(api, async () =>
    unwrap(
      await api.client.POST("/v1/keys", {
        body: {
          name,
          ...(values.test ? { environment: "test" as const } : {}),
          ...(scopes.length > 0 ? { scopes } : {}),
        },
      }),
    ),
  );
  ctx.out(values.json ? json(created) : created.key);
  ctx.err(`${DONE} Created "${created.name}" with ${created.scopes.join(", ")}.`);
  ctx.err("This is the only time the key is shown. Store it now.");
  return EXIT.ok;
}

async function revoke(argv: readonly string[], ctx: Context): Promise<ExitCode> {
  const { values, positionals } = parse(argv, { yes: { type: "boolean", short: "y" } }, "keys");
  const ref = joined(positionals);
  if (!ref) throw usage("Say which key: macnoc keys revoke <id or name>.", "keys");
  const api = connect(ctx);
  needsLogin(api);
  const all = await fetchKeys(api);
  const matches = all.filter((k) => k.id === ref || k.name === ref);
  const key = matches[0];
  if (!key) throw new CliError(`No key with the id or name "${ref}".`);
  if (matches.length > 1)
    throw new CliError(
      `${matches.length} keys are named "${ref}". Use the id from \`macnoc keys\`.`,
    );
  if (!values.yes) {
    if (!ctx.stdinIsTty)
      throw usage("Revoking can't be undone. Add --yes to confirm without a prompt.", "keys");
    const answer = await ctx.prompt(
      `Revoke "${key.name}" (${key.prefix}…)? Anything using it stops working. [y/N] `,
    );
    if (!/^y(es)?$/i.test(answer.trim())) {
      ctx.err("Kept the key.");
      return EXIT.ok;
    }
  }
  await call(api, async () => {
    const res = await api.client.DELETE("/v1/keys/{id}", { params: { path: { id: key.id } } });
    if (!res.response.ok) unwrap(res);
  });
  ctx.err(`${DONE} Revoked "${key.name}" (${key.prefix}…).`);
  return EXIT.ok;
}
