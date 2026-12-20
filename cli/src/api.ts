/**
 * Talking to the Macnoc API: which credential to use, the typed SDK client, and
 * turning API and network failures into sentences a person (or an agent reading the
 * output) can act on. `MACNOC_API_KEY` wins over the stored login, so CI and servers
 * never depend on someone having run `macnoc login` there.
 */

import {
  createMacnocClient,
  type MacnocClient,
  MacnocError,
  MacnocTimeoutError,
} from "@macnoc/sdk";
import { apiUrl } from "./config.ts";
import type { Context } from "./context.ts";
import { readSession } from "./credentials.ts";
import { CliError, EXIT } from "./errors.ts";
import { userAgent } from "./version.ts";

export type Credential =
  | { readonly kind: "key"; readonly token: string }
  | { readonly kind: "session"; readonly token: string; readonly email: string };

export function credential(ctx: Context, url: string): Credential | null {
  const key = ctx.env.MACNOC_API_KEY?.trim();
  if (key) return { kind: "key", token: key };
  const session = readSession(ctx, url);
  return session ? { kind: "session", token: session.token, email: session.email } : null;
}

export interface Api {
  readonly url: string;
  readonly credential: Credential;
  readonly client: MacnocClient;
}

const NOT_SIGNED_IN =
  "You're not signed in. Run `npx macnoc login`, or set MACNOC_API_KEY to an API key.";

/** The signed-in API, or a CliError telling the person how to sign in. */
export function connect(ctx: Context): Api {
  const url = apiUrl(ctx);
  const found = credential(ctx, url);
  if (!found) throw new CliError(NOT_SIGNED_IN);
  return { url, credential: found, client: clientFor(ctx, url, found.token) };
}

export function clientFor(ctx: Context, url: string, token?: string): MacnocClient {
  return createMacnocClient({
    baseUrl: url,
    ...(token ? { apiKey: token } : {}),
    fetch: ctx.fetch,
    userAgent: userAgent(ctx.platform, process.versions.node),
  });
}

/** True for errors from an aborted request (Ctrl-C), which are not failures. */
export function isAbort(error: unknown): boolean {
  return error instanceof Error && error.name === "AbortError";
}

/** Maps anything a request can throw to a CliError; rethrows aborts unchanged. */
export function explain(error: unknown, api: Pick<Api, "url" | "credential">): never {
  if (isAbort(error) || error instanceof CliError) throw error;
  if (error instanceof MacnocError) {
    if (error.status === 401) {
      throw new CliError(
        api.credential.kind === "key"
          ? "MACNOC_API_KEY was refused: that key is unknown, revoked or expired."
          : "Your login has ended or was revoked. Run `npx macnoc login` again.",
      );
    }
    const id = error.problem.request_id ? ` (request ${error.problem.request_id})` : "";
    const issues = (error.problem.issues ?? []).map((i) => `${i.path}: ${i.message}`);
    const detail = issues.length > 0 ? `${error.message} ${issues.join("; ")}` : error.message;
    const hint = /no channels yet/i.test(error.message)
      ? "Create one with: macnoc channels create Deploys"
      : error.status === 404 && /channel/i.test(error.message)
        ? "See the team's channels with: macnoc channels"
        : undefined;
    throw new CliError(`${detail}${error.status >= 500 ? id : ""}`, EXIT.failed, hint);
  }
  if (error instanceof MacnocTimeoutError) {
    throw new CliError(`${error.message} Try again in a moment.`);
  }
  if (error instanceof TypeError) {
    throw new CliError(`Couldn't reach ${api.url}. Check your connection and try again.`);
  }
  throw error;
}

/** Runs one API call and returns its data, explaining any failure. */
export async function call<T>(api: Api, request: () => Promise<T>): Promise<T> {
  try {
    return await request();
  } catch (error) {
    explain(error, api);
  }
}
