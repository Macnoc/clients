/**
 * Opens a URL in the default browser with the platform's own opener. The URL is
 * passed as one argument with no shell in between, so nothing in it can run as a
 * command. Over SSH, or where no opener exists, it reports false and the person
 * opens the printed link themselves.
 */

import { spawn } from "node:child_process";

function opener(platform: NodeJS.Platform, url: string): [string, string[]] | null {
  switch (platform) {
    case "darwin":
      return ["open", [url]];
    case "win32":
      // rundll32 opens the URL without cmd.exe, which would parse & and ^ in it.
      return ["rundll32", ["url.dll,FileProtocolHandler", url]];
    case "linux":
    case "freebsd":
    case "openbsd":
      return ["xdg-open", [url]];
    default:
      return null;
  }
}

export function openBrowser(
  url: string,
  platform: NodeJS.Platform,
  env: Readonly<Record<string, string | undefined>>,
): Promise<boolean> {
  // A remote shell's "browser" would open on the wrong machine, or not at all.
  if (env.SSH_CONNECTION || env.SSH_TTY) return Promise.resolve(false);
  if (platform === "linux" && !env.DISPLAY && !env.WAYLAND_DISPLAY) return Promise.resolve(false);
  const command = opener(platform, url);
  if (!command) return Promise.resolve(false);
  return new Promise((resolve) => {
    const child = spawn(command[0], command[1], { stdio: "ignore", detached: true });
    child.once("error", () => resolve(false));
    child.once("spawn", () => {
      child.unref();
      resolve(true);
    });
  });
}
