/**
 * The CLI's version and User-Agent. The build inlines the version from package.json;
 * running the TypeScript source directly (development, tests) reports "dev".
 */

declare const __MACNOC_CLI_VERSION__: string | undefined;

export const VERSION: string =
  typeof __MACNOC_CLI_VERSION__ === "string" ? __MACNOC_CLI_VERSION__ : "dev";

/** Shown in the dashboard's session list, so people can tell this login apart. */
export function userAgent(platform: string, nodeVersion: string): string {
  return `macnoc-cli/${VERSION} (${platform}; node ${nodeVersion})`;
}
