/**
 * Everything the CLI touches outside its own memory, in one object: streams,
 * environment, network, clock, browser and Ctrl-C. Commands take it as a parameter,
 * so tests run them against fakes and the real process wiring lives in main.ts only.
 */

export interface Context {
  readonly env: Readonly<Record<string, string | undefined>>;
  readonly platform: NodeJS.Platform;
  readonly homeDir: string;
  /** One line of data for scripts and agents (stdout). */
  readonly out: (line: string) => void;
  /** One line for the person at the terminal (stderr), so stdout stays clean. */
  readonly err: (line: string) => void;
  readonly stdoutIsTty: boolean;
  readonly stdinIsTty: boolean;
  /** All of stdin as text; rejects past the size the API could take anyway. */
  readonly readStdin: () => Promise<string>;
  /** Asks the person a question on the terminal and returns their answer. */
  readonly prompt: (question: string) => Promise<string>;
  readonly fetch: typeof fetch;
  /** Resolves after `ms`, or early (without rejecting) when `signal` aborts. */
  readonly sleep: (ms: number, signal?: AbortSignal) => Promise<void>;
  readonly now: () => number;
  /** True when a browser was started; false when the person has to open the URL. */
  readonly openBrowser: (url: string) => Promise<boolean>;
  /** Runs `handler` on the first Ctrl-C and returns a function that removes it. */
  readonly onInterrupt: (handler: () => void) => () => void;
}
