/**
 * The title and body of a ping or approval, from the arguments or stdin, checked
 * against the API's limits before anything is sent, so a too-long title fails with
 * a hint instead of a 422.
 */

import { titleFromText } from "./args.ts";
import type { Context } from "./context.ts";
import { usage } from "./errors.ts";

export const TITLE_MAX = 250;
export const BODY_MAX = 4000;

/** Title and body from arguments and stdin, checked against the API's limits. */
export async function readText(
  ctx: Context,
  titleArg: string,
  message: string | undefined,
  command: string,
): Promise<{ title: string; body: string | null }> {
  const titleFromStdin = titleArg === "-" || (titleArg === "" && !ctx.stdinIsTty);
  if (titleFromStdin && message === "-")
    throw usage("Only one of the title and --message can come from stdin.", command);
  let title = titleArg;
  let body: string | null = null;
  if (titleFromStdin) {
    const text = await ctx.readStdin();
    ({ title, body } = titleFromText(text));
  }
  if (message !== undefined) body = message === "-" ? (await ctx.readStdin()).trim() : message;
  if (!title) throw usage('Say what to send, e.g. macnoc ping "Deploy finished".', command);
  if (title.length > TITLE_MAX)
    throw usage(`The title is over ${TITLE_MAX} characters. Put the rest in --message.`, command);
  if (body !== null && body.length > BODY_MAX)
    throw usage(`The message is over ${BODY_MAX} characters.`, command);
  return { title, body: body || null };
}
