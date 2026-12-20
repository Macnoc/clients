/**
 * Routes a command line to its command and turns the outcome into an exit code.
 * Expected failures (CliError) print one sentence and a hint; anything else is a bug
 * and prints enough to report it, never a raw stack trace in normal use.
 */

import { login, logout, whoami } from "./commands/auth.ts";
import { channels } from "./commands/channels.ts";
import { keys } from "./commands/keys.ts";
import { ping } from "./commands/ping.ts";
import { team } from "./commands/team.ts";
import type { Context } from "./context.ts";
import { CliError, EXIT, type ExitCode, usage } from "./errors.ts";
import { HELP } from "./help.ts";
import { FAILED } from "./output.ts";
import { VERSION } from "./version.ts";

type Command = (argv: readonly string[], ctx: Context) => Promise<ExitCode>;

const COMMANDS: Record<string, Command> = {
  login,
  logout,
  whoami,
  team,
  ping,
  channels,
  keys,
};

/** Which help page a command line asks for: `ping ask --help` → "ask". */
function helpTopic(command: string, rest: readonly string[]): string {
  if (command === "ping" && (rest[0] === "ask" || rest[0] === "wait")) return rest[0];
  return command in HELP ? command : "main";
}

/** Help flags count only before `--`, so a title like "-h" can still be sent. */
function wantsHelp(argv: readonly string[]): boolean {
  const end = argv.indexOf("--");
  const flags = end === -1 ? argv : argv.slice(0, end);
  return flags.includes("--help") || flags.includes("-h");
}

export async function run(argv: readonly string[], ctx: Context): Promise<ExitCode> {
  const [command, ...rest] = argv;
  if (command === undefined || command === "help") {
    ctx.out(HELP[helpTopic(rest[0] ?? "", rest.slice(1))] ?? HELP.main ?? "");
    return EXIT.ok;
  }
  if (command === "--version" || command === "-v" || command === "version") {
    ctx.out(VERSION);
    return EXIT.ok;
  }
  if (command === "--help" || command === "-h") {
    ctx.out(HELP.main ?? "");
    return EXIT.ok;
  }
  if (wantsHelp(rest)) {
    ctx.out(HELP[helpTopic(command, rest)] ?? HELP.main ?? "");
    return EXIT.ok;
  }

  try {
    const handler = COMMANDS[command];
    if (!handler) throw usage(`Unknown command "${command}".`);
    return await handler(rest, ctx);
  } catch (error) {
    if (error instanceof CliError) {
      ctx.err(`${FAILED} ${error.message}`);
      if (error.hint) ctx.err(error.hint);
      return error.exitCode;
    }
    const detail = error instanceof Error ? `${error.name}: ${error.message}` : String(error);
    ctx.err(`${FAILED} Something went wrong inside the CLI (${detail}).`);
    ctx.err(`Please tell us at hello@macnoc.com with the command you ran (macnoc ${VERSION}).`);
    if (ctx.env.MACNOC_DEBUG && error instanceof Error && error.stack) ctx.err(error.stack);
    return EXIT.failed;
  }
}
