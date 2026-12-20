/**
 * The login `macnoc login` keeps: one session token per API URL in `auth.json`,
 * readable only by the owner (0600, folder 0700) and replaced atomically so a crash
 * can't leave half a file. A token here is a normal session: it is listed under
 * Signed-in sessions on the dashboard's Account page and can be revoked there (ADR 0019).
 */

import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { configDir } from "./config.ts";
import type { Context } from "./context.ts";

export interface StoredSession {
  readonly token: string;
  readonly email: string;
  readonly team: string | null;
  readonly savedAt: string;
}

interface AuthFile {
  readonly version: 1;
  readonly sessions: Readonly<Record<string, StoredSession>>;
}

const EMPTY: AuthFile = { version: 1, sessions: {} };

export function authFilePath(ctx: Context): string {
  return join(configDir(ctx), "auth.json");
}

function isSession(value: unknown): value is StoredSession {
  const r = value as Record<string, unknown> | null;
  return (
    typeof r?.token === "string" &&
    r.token.length > 0 &&
    typeof r.email === "string" &&
    (r.team === null || typeof r.team === "string") &&
    typeof r.savedAt === "string"
  );
}

/** The file as stored; anything unreadable or malformed counts as signed out. */
function readFile(ctx: Context): AuthFile {
  let raw: string;
  try {
    raw = readFileSync(authFilePath(ctx), "utf8");
  } catch {
    return EMPTY;
  }
  try {
    const parsed = JSON.parse(raw) as { version?: unknown; sessions?: unknown };
    if (parsed.version !== 1 || typeof parsed.sessions !== "object" || parsed.sessions === null)
      return EMPTY;
    const sessions: Record<string, StoredSession> = {};
    for (const [url, session] of Object.entries(parsed.sessions)) {
      if (isSession(session)) sessions[url] = session;
    }
    return { version: 1, sessions };
  } catch {
    return EMPTY;
  }
}

function writeFile(ctx: Context, file: AuthFile): void {
  const dir = configDir(ctx);
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const path = authFilePath(ctx);
  if (Object.keys(file.sessions).length === 0) {
    rmSync(path, { force: true });
    return;
  }
  const temp = `${path}.${process.pid}.tmp`;
  writeFileSync(temp, `${JSON.stringify(file, null, 2)}\n`, { mode: 0o600 });
  renameSync(temp, path);
}

export function readSession(ctx: Context, apiUrl: string): StoredSession | null {
  return readFile(ctx).sessions[apiUrl] ?? null;
}

export function saveSession(ctx: Context, apiUrl: string, session: StoredSession): void {
  const file = readFile(ctx);
  writeFile(ctx, { version: 1, sessions: { ...file.sessions, [apiUrl]: session } });
}

export function removeSession(ctx: Context, apiUrl: string): void {
  const { [apiUrl]: _removed, ...rest } = readFile(ctx).sessions;
  writeFile(ctx, { version: 1, sessions: rest });
}
