/**
 * Exit codes and the one error type commands throw. Scripts and agents branch on the
 * exit code (`macnoc ping ask --wait && ./deploy.sh`), so the codes are part of the
 * CLI's contract and documented at macnoc.com/docs/cli.
 */

export const EXIT = {
  /** Done, or the approval got an approve answer. */
  ok: 0,
  /** The approval was denied, timed out or was canceled. */
  notApproved: 1,
  /** The command line itself was wrong. */
  usage: 2,
  /** Couldn't do it: not signed in, network trouble or the API said no. */
  failed: 3,
  /** Stopped with Ctrl-C (128 + SIGINT, as shells report it). */
  interrupted: 130,
} as const;

export type ExitCode = (typeof EXIT)[keyof typeof EXIT];

/** An expected failure with a sentence the person can act on. */
export class CliError extends Error {
  readonly exitCode: ExitCode;
  /** Shown under the message, e.g. which help to read. */
  readonly hint: string | undefined;

  constructor(message: string, exitCode: ExitCode = EXIT.failed, hint?: string) {
    super(message);
    this.name = "CliError";
    this.exitCode = exitCode;
    this.hint = hint;
  }
}

/** A usage error, pointing at the command's help. */
export function usage(message: string, command?: string): CliError {
  const help = command ? `macnoc ${command} --help` : "macnoc --help";
  return new CliError(message, EXIT.usage, `Run \`${help}\` to see how it's used.`);
}
