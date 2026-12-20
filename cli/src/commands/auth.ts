/**
 * `macnoc login`, `logout` and `whoami`. Login is the OAuth device flow (RFC 8628,
 * ADR 0019): the CLI shows a code, the person signs in and approves on
 * app.macnoc.com/device with every protection the dashboard has, and the CLI gets an
 * ordinary session token. Nothing secret is typed into the terminal. An account made
 * this way skips the dashboard's welcome page, so login says where to set up the first
 * channel when the team has none.
 */

import { type MacnocClient, type Me, unwrap } from "@macnoc/sdk";
import {
  classifyTokenResponse,
  type DeviceCode,
  formatUserCode,
  pollForToken,
  type TokenAnswer,
} from "@macnoc/sdk/device-flow";
import { call, clientFor, connect, credential } from "../api.ts";
import { parse } from "../args.ts";
import { apiUrl, CLIENT_ID } from "../config.ts";
import type { Context } from "../context.ts";
import { authFilePath, readSession, removeSession, saveSession } from "../credentials.ts";
import { CliError, EXIT, type ExitCode } from "../errors.ts";
import { DONE, json, WAITING } from "../output.ts";
import { userAgent } from "../version.ts";

const DEVICE_GRANT = "urn:ietf:params:oauth:grant-type:device_code";

function isDeviceCode(value: unknown): value is DeviceCode {
  const r = value as Record<string, unknown> | null;
  return (
    typeof r?.device_code === "string" &&
    typeof r.user_code === "string" &&
    typeof r.verification_uri === "string" &&
    typeof r.verification_uri_complete === "string" &&
    typeof r.expires_in === "number" &&
    typeof r.interval === "number"
  );
}

/** POST to Better Auth under /v1/auth, which the typed SDK does not cover. */
export async function postAuth(
  ctx: Context,
  url: string,
  path: string,
  body: unknown,
  token?: string,
) {
  return ctx.fetch(`${url}/v1/auth${path}`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "user-agent": userAgent(ctx.platform, process.versions.node),
      ...(token ? { authorization: `Bearer ${token}` } : {}),
    },
    body: JSON.stringify(body),
  });
}

/** Only http(s) links are opened: the browser must never be handed another scheme. */
function safeLink(link: string): string {
  const ok = URL.canParse(link) && /^https?:$/.test(new URL(link).protocol);
  if (!ok) throw new CliError("Macnoc sent a sign-in link that isn't a web address. Try again.");
  return link;
}

async function startDeviceFlow(ctx: Context, url: string): Promise<DeviceCode> {
  let res: Response;
  try {
    res = await postAuth(ctx, url, "/device/code", { client_id: CLIENT_ID });
  } catch {
    throw new CliError(`Couldn't reach ${url}. Check your connection and try again.`);
  }
  const body: unknown = await res.json().catch(() => null);
  if (res.status === 451)
    throw new CliError("Macnoc isn't available in your country because of EU sanctions.");
  if (!res.ok || !isDeviceCode(body))
    throw new CliError(`Macnoc answered ${res.status} when asked for a sign-in code. Try again.`);
  return body;
}

async function requestToken(ctx: Context, url: string, deviceCode: string): Promise<TokenAnswer> {
  try {
    const res = await postAuth(ctx, url, "/device/token", {
      grant_type: DEVICE_GRANT,
      device_code: deviceCode,
      client_id: CLIENT_ID,
    });
    return classifyTokenResponse(res.status, await res.json().catch(() => null));
  } catch {
    return { kind: "retry" };
  }
}

/** Revokes a session on the server; false when the server couldn't be told. */
async function revoke(ctx: Context, url: string, token: string): Promise<boolean> {
  try {
    const res = await postAuth(ctx, url, "/sign-out", {}, token);
    return res.ok || res.status === 401;
  } catch {
    return false;
  }
}

/**
 * Whether the team has no channel yet, which is how a brand-new account starts. The answer
 * only decides a hint after a login that already worked, so a failed lookup counts as "no"
 * rather than failing the login.
 */
async function hasNoChannels(client: MacnocClient): Promise<boolean> {
  try {
    const res = await client.GET("/v1/ping/channels");
    return res.data?.data.length === 0;
  } catch {
    return false;
  }
}

function activeTeam(me: Me): string | null {
  return me.orgs.find((o) => o.id === me.active_org_id)?.name ?? me.orgs[0]?.name ?? null;
}

export async function login(argv: readonly string[], ctx: Context): Promise<ExitCode> {
  const { values } = parse(argv, { "no-browser": { type: "boolean" } }, "login");
  const url = apiUrl(ctx);
  if (ctx.env.MACNOC_API_KEY?.trim())
    ctx.err("Note: MACNOC_API_KEY is set, so commands keep using it instead of this login.");

  const code = await startDeviceFlow(ctx, url);
  const link = safeLink(code.verification_uri_complete);
  ctx.err(`Your code: ${formatUserCode(code.user_code)}`);
  const opened = values["no-browser"] ? false : await ctx.openBrowser(link);
  ctx.err(opened ? `Opened ${link}` : `Open ${link}`);
  ctx.err("Check that the page shows the same code, then sign in and approve.");
  ctx.err(`${WAITING} waiting for you to approve (Ctrl-C to stop)`);

  let canceled = false;
  const controller = new AbortController();
  const stop = ctx.onInterrupt(() => {
    canceled = true;
    controller.abort();
  });
  const outcome = await pollForToken({
    code,
    fetchToken: () => requestToken(ctx, url, code.device_code),
    sleep: (ms) => ctx.sleep(ms, controller.signal),
    now: ctx.now,
    canceled: () => canceled,
  }).finally(stop);

  if (!outcome.ok) {
    if (outcome.reason === "canceled") return EXIT.interrupted;
    throw new CliError(
      outcome.reason === "denied"
        ? "The sign-in was denied on the website."
        : "The code expired before it was approved. Run `macnoc login` again.",
    );
  }

  const client = clientFor(ctx, url, outcome.token);
  const api = { url, credential: { kind: "session" as const, token: outcome.token, email: "" } };
  const me = await call({ ...api, client }, async () => unwrap(await client.GET("/v1/me")));
  const previous = readSession(ctx, url);
  saveSession(ctx, url, {
    token: outcome.token,
    email: me.user.email,
    team: activeTeam(me),
    savedAt: new Date(ctx.now()).toISOString(),
  });
  if (previous && previous.token !== outcome.token) await revoke(ctx, url, previous.token);

  const team = activeTeam(me);
  ctx.err(`${DONE} Signed in as ${me.user.email}${team ? ` in ${team}` : ""}`);
  if (await hasNoChannels(client)) {
    // The dashboard that showed the code also hosts the welcome page: a channel, then the
    // phone or browser that gets the pings.
    ctx.err("Next: the team has no channel yet, so a ping has nowhere to go.");
    ctx.err(`Set up a channel and your phone at ${new URL("/welcome", link).href}`);
    ctx.err("or make a channel here: macnoc channels create Deploys");
  }
  return EXIT.ok;
}

export async function logout(argv: readonly string[], ctx: Context): Promise<ExitCode> {
  parse(argv, {}, "logout");
  const url = apiUrl(ctx);
  const session = readSession(ctx, url);
  if (!session) {
    ctx.err("You weren't signed in here.");
  } else {
    const told = await revoke(ctx, url, session.token);
    removeSession(ctx, url);
    ctx.err(`${DONE} Signed out ${session.email}`);
    if (!told)
      ctx.err(
        "Couldn't reach Macnoc to end the session there. Revoke it on the Account page of the dashboard, under Signed-in sessions, or it ends after 30 days unused.",
      );
  }
  if (ctx.env.MACNOC_API_KEY?.trim()) ctx.err("MACNOC_API_KEY is still set and still works.");
  return EXIT.ok;
}

export async function whoami(argv: readonly string[], ctx: Context): Promise<ExitCode> {
  const { values } = parse(argv, { json: { type: "boolean" } }, "whoami");
  const url = apiUrl(ctx);
  const found = credential(ctx, url);
  if (found?.kind === "key") {
    // API keys act for a team, not a person; prove the key works with a cheap read.
    const api = connect(ctx);
    const channels = await call(api, async () => {
      const res = await api.client.GET("/v1/ping/channels");
      if (res.response.status === 403) return null;
      return unwrap(res).data.length;
    });
    const prefix = found.token.slice(0, 12);
    ctx.out(
      values.json
        ? json({ kind: "api_key", prefix, api: url })
        : `API key ${prefix}… from MACNOC_API_KEY, against ${url}`,
    );
    ctx.err(
      channels === null
        ? "It works, but can't list channels (no ping:read scope)."
        : `It works: the team has ${channels} channel${channels === 1 ? "" : "s"}.`,
    );
    return EXIT.ok;
  }
  const api = connect(ctx);
  const me = await call(api, async () => unwrap(await api.client.GET("/v1/me")));
  if (values.json) {
    ctx.out(json({ kind: "session", api: url, ...me }));
    return EXIT.ok;
  }
  const org = me.orgs.find((o) => o.id === me.active_org_id) ?? me.orgs[0];
  ctx.out(`${me.user.email}${org ? ` in ${org.name} (${org.role})` : ""}`);
  ctx.err(`Login stored in ${authFilePath(ctx)}`);
  return EXIT.ok;
}
