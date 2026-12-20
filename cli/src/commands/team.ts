/**
 * `macnoc team`: which team a login acts in, and switching it. Like the dashboard, a
 * signed-in session acts in one team at a time; `team use` switches only this
 * computer's session, and the next `macnoc login` opens in the team used last. An API
 * key belongs to one team, so with MACNOC_API_KEY there is nothing to switch.
 */

import { type Me, unwrap } from "@macnoc/sdk";
import { type Api, call, connect } from "../api.ts";
import { joined, parse } from "../args.ts";
import type { Context } from "../context.ts";
import { readSession, saveSession } from "../credentials.ts";
import { CliError, EXIT, type ExitCode, usage } from "../errors.ts";
import { DONE, json, table } from "../output.ts";
import { postAuth } from "./auth.ts";

type Team = Me["orgs"][number];

export async function team(argv: readonly string[], ctx: Context): Promise<ExitCode> {
  const [first, ...rest] = argv;
  if (first === "use") return use(rest, ctx);
  if (first === "list") return list(rest, ctx);
  return list(argv, ctx);
}

function signedIn(ctx: Context): Api {
  const api = connect(ctx);
  if (api.credential.kind === "key")
    throw new CliError(
      "MACNOC_API_KEY belongs to one team, so there is no team to switch. Unset it to use your login.",
    );
  return api;
}

async function me(api: Api): Promise<Me> {
  return call(api, async () => unwrap(await api.client.GET("/v1/me")));
}

async function list(argv: readonly string[], ctx: Context): Promise<ExitCode> {
  const { values, positionals } = parse(argv, { json: { type: "boolean" } }, "team");
  if (positionals.length > 0) throw usage(`Unknown team command "${positionals[0]}".`, "team");
  const you = await me(signedIn(ctx));
  if (values.json) {
    ctx.out(json(you.orgs.map((o) => ({ ...o, active: o.id === you.active_org_id }))));
    return EXIT.ok;
  }
  const rows = you.orgs.map((o) => [
    `${o.id === you.active_org_id ? "* " : "  "}${o.name}`,
    o.slug,
    o.role,
  ]);
  for (const line of table(["  TEAM", "SLUG", "ROLE"], rows)) ctx.out(line);
  if (you.orgs.length > 1) ctx.err("Switch with: macnoc team use <slug>");
  return EXIT.ok;
}

/** A slug or a name, case and spacing aside; a slug wins when both match. */
function pick(teams: readonly Team[], wanted: string): Team | undefined {
  const w = wanted.trim().toLowerCase();
  return (
    teams.find((t) => t.slug === w) ??
    teams.find((t) => t.id === wanted.trim()) ??
    teams.find((t) => t.name.trim().toLowerCase() === w)
  );
}

async function use(argv: readonly string[], ctx: Context): Promise<ExitCode> {
  const { positionals } = parse(argv, {}, "team");
  const wanted = joined(positionals);
  if (!wanted) throw usage("Name the team: macnoc team use <slug>", "team");
  const api = signedIn(ctx);
  const you = await me(api);
  const target = pick(you.orgs, wanted);
  if (!target)
    throw new CliError(
      `You're not in a team called "${wanted}". Run \`macnoc team\` to see yours.`,
    );
  if (target.id === you.active_org_id) {
    ctx.err(`${DONE} Already in ${target.name}`);
    return EXIT.ok;
  }
  const res = await call(api, () =>
    postAuth(
      ctx,
      api.url,
      "/organization/set-active",
      { organizationId: target.id },
      api.credential.token,
    ),
  );
  if (!res.ok) throw new CliError(`Macnoc didn't switch teams (HTTP ${res.status}). Try again.`);
  const stored = readSession(ctx, api.url);
  if (stored) saveSession(ctx, api.url, { ...stored, team: target.name });
  ctx.err(`${DONE} Now acting in ${target.name} (${target.role})`);
  return EXIT.ok;
}
