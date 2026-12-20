/**
 * The `macnoc` executable: wires the real process (streams, environment, network,
 * Ctrl-C) into a Context and runs the command line. Everything testable lives
 * behind `run` in cli.ts.
 */

import { homedir } from "node:os";
import { createInterface } from "node:readline/promises";
import { run } from "./cli.ts";
import type { Context } from "./context.ts";
import { CliError, EXIT } from "./errors.ts";
import { openBrowser } from "./open-browser.ts";

/** The API takes 4,000 characters of body; a little more covers a title line. */
const MAX_STDIN_BYTES = 64 * 1024;

async function readStdin(): Promise<string> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of process.stdin) {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk));
    size += buffer.length;
    if (size > MAX_STDIN_BYTES)
      throw new CliError(
        "stdin is over 64 KB, and the API takes 4,000 characters of body.",
        EXIT.usage,
      );
    chunks.push(buffer);
  }
  return Buffer.concat(chunks).toString("utf8");
}

function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    if (signal?.aborted) return resolve();
    const timer = setTimeout(done, ms);
    function done() {
      clearTimeout(timer);
      signal?.removeEventListener("abort", done);
      resolve();
    }
    signal?.addEventListener("abort", done, { once: true });
  });
}

async function prompt(question: string): Promise<string> {
  const rl = createInterface({ input: process.stdin, output: process.stderr });
  try {
    return await rl.question(question);
  } finally {
    rl.close();
  }
}

// `macnoc keys | head -1` closes stdout early; that is not an error worth a trace.
process.stdout.on("error", (error: NodeJS.ErrnoException) => {
  if (error.code === "EPIPE") process.exit(0);
  throw error;
});

const ctx: Context = {
  env: process.env,
  platform: process.platform,
  homeDir: homedir(),
  out: (line) => process.stdout.write(`${line}\n`),
  err: (line) => process.stderr.write(`${line}\n`),
  stdoutIsTty: process.stdout.isTTY === true,
  stdinIsTty: process.stdin.isTTY === true,
  readStdin,
  prompt,
  fetch: globalThis.fetch.bind(globalThis),
  sleep,
  now: Date.now,
  openBrowser: (url) => openBrowser(url, process.platform, process.env),
  onInterrupt: (handler) => {
    process.once("SIGINT", handler);
    return () => process.off("SIGINT", handler);
  },
};

process.exitCode = await run(process.argv.slice(2), ctx);
