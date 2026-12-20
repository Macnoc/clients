/**
 * Command-line parsing on `node:util` parseArgs (no dependency), plus the value
 * parsers the commands share: durations, priorities, approval options, URLs. Every
 * failure is a usage error (exit 2) with a sentence that says what to type instead.
 */

import { type ParseArgsConfig, parseArgs } from "node:util";
import { usage } from "./errors.ts";

type Options = NonNullable<ParseArgsConfig["options"]>;

/** Strict parsing: unknown flags are errors, not silently ignored. */
export function parse<const O extends Options>(
  argv: readonly string[],
  options: O,
  command: string,
) {
  try {
    return parseArgs({ args: [...argv], options, allowPositionals: true, strict: true });
  } catch (error) {
    const raw = error instanceof Error ? error.message : String(error);
    const flag = /'(-[^']*)'/.exec(raw)?.[1];
    const code = (error as { code?: string }).code;
    if (code === "ERR_PARSE_ARGS_UNKNOWN_OPTION" && flag)
      throw usage(`Unknown option ${flag}.`, command);
    if (code === "ERR_PARSE_ARGS_INVALID_OPTION_VALUE" && flag)
      throw usage(`${flag} needs a value.`, command);
    throw usage(raw, command);
  }
}

export const PRIORITIES = ["low", "normal", "high", "critical"] as const;
export type Priority = (typeof PRIORITIES)[number];

export function parsePriority(value: string | undefined, command: string): Priority | undefined {
  if (value === undefined) return undefined;
  const match = PRIORITIES.find((p) => p === value.toLowerCase());
  if (!match) throw usage(`--priority must be one of ${PRIORITIES.join(", ")}.`, command);
  return match;
}

const DURATION = /^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s)?$/;

/** "90", "90s", "10m", "1h30m" → seconds. */
export function parseDuration(value: string): number | null {
  if (/^\d+$/.test(value)) return Number(value);
  const match = DURATION.exec(value.trim().toLowerCase());
  if (!match || value.trim() === "") return null;
  const [, h = "0", m = "0", s = "0"] = match;
  return Number(h) * 3600 + Number(m) * 60 + Number(s);
}

export const MIN_TIMEOUT_S = 30;
export const MAX_TIMEOUT_S = 24 * 3600;

export function parseTimeout(value: string | undefined, command: string): number | undefined {
  if (value === undefined) return undefined;
  const seconds = parseDuration(value);
  if (seconds === null) throw usage(`--timeout takes a duration like 90s, 10m or 2h.`, command);
  if (seconds < MIN_TIMEOUT_S || seconds > MAX_TIMEOUT_S)
    throw usage("--timeout must be between 30s and 24h.", command);
  return seconds;
}

export interface ApprovalOption {
  readonly id: string;
  readonly label: string;
  readonly kind: "approve" | "deny" | "neutral";
}

const OPTION_ID = /^[a-z0-9_-]{1,32}$/;

/**
 * `approve="Ship it"`, `deny=Wait`, `later=Ask me later` or just `approve`. The ids
 * `approve` and `deny` give the option that kind, which decides the exit code.
 */
export function parseOption(value: string, command: string): ApprovalOption {
  const eq = value.indexOf("=");
  const id = (eq === -1 ? value : value.slice(0, eq)).trim().toLowerCase();
  const given = eq === -1 ? "" : value.slice(eq + 1).trim();
  if (!OPTION_ID.test(id))
    throw usage(
      `Option id "${id}" can only use lowercase letters, digits, - and _ (up to 32).`,
      command,
    );
  const label = given || id.charAt(0).toUpperCase() + id.slice(1).replace(/[-_]/g, " ");
  if (label.length > 40) throw usage(`The label for "${id}" is over 40 characters.`, command);
  const kind = id === "approve" ? "approve" : id === "deny" ? "deny" : "neutral";
  return { id, label, kind };
}

export function parseOptions(
  values: readonly string[],
  command: string,
): ApprovalOption[] | undefined {
  if (values.length === 0) return undefined;
  const options = values.map((v) => parseOption(v, command));
  if (options.length < 2 || options.length > 4)
    throw usage("Give 2 to 4 --option answers, or none for Approve and Deny.", command);
  const ids = new Set(options.map((o) => o.id));
  if (ids.size !== options.length) throw usage("Each --option needs its own id.", command);
  return options;
}

export function parseUrl(value: string | undefined, command: string): string | undefined {
  if (value === undefined) return undefined;
  if (!/^https?:\/\//i.test(value) || !URL.canParse(value))
    throw usage("--url must be an http:// or https:// address.", command);
  return value;
}

/** Positionals joined with spaces, so quoting the title is optional. */
export function joined(positionals: readonly string[]): string {
  return positionals.join(" ").trim();
}

/** Like the API's topic URLs: a long or multi-line text keeps its first line as the title. */
export function titleFromText(text: string): { title: string; body: string | null } {
  const trimmed = text.trim();
  const firstLine = trimmed.split(/\r?\n/, 1)[0] ?? "";
  if (firstLine.length <= 120 && firstLine === trimmed) return { title: firstLine, body: null };
  const title = firstLine.length > 120 ? `${firstLine.slice(0, 117)}...` : firstLine;
  return { title, body: trimmed };
}
