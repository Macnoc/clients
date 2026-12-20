/**
 * Where the CLI talks to and where it keeps its login. `MACNOC_API_URL` points it at
 * another API (local development); plain http is refused except on this machine, so a
 * typo can't send a token across the network in the clear.
 */

import { join } from "node:path";
import type { Context } from "./context.ts";
import { CliError, EXIT } from "./errors.ts";

export const DEFAULT_API_URL = "https://api.macnoc.com";

/** The client id the API's device flow accepts for the CLI (ADR 0019). */
export const CLIENT_ID = "macnoc-cli";

const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]"]);

export function apiUrl(ctx: Context): string {
  const raw = ctx.env.MACNOC_API_URL?.trim() || DEFAULT_API_URL;
  if (!URL.canParse(raw)) throw new CliError(`MACNOC_API_URL "${raw}" isn't a URL.`, EXIT.usage);
  const url = new URL(raw);
  const secure =
    url.protocol === "https:" || (url.protocol === "http:" && LOCAL_HOSTS.has(url.hostname));
  if (!secure)
    throw new CliError(
      "MACNOC_API_URL must use https:// (plain http only works for localhost).",
      EXIT.usage,
    );
  return url.origin;
}

/** `$MACNOC_CONFIG_DIR`, else the platform's config folder plus `macnoc`. */
export function configDir(ctx: Context): string {
  const override = ctx.env.MACNOC_CONFIG_DIR?.trim();
  if (override) return override;
  if (ctx.platform === "win32" && ctx.env.APPDATA) return join(ctx.env.APPDATA, "macnoc");
  const xdg = ctx.env.XDG_CONFIG_HOME?.trim();
  return join(xdg || join(ctx.homeDir, ".config"), "macnoc");
}
