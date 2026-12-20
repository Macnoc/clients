/**
 * Small text helpers for terminal output. No colours: they are noise in logs and in
 * an agent's context, and the brand is monochrome anyway. A tick or cross leads the
 * line that says how something ended.
 */

export const DONE = "✓";
export const FAILED = "✗";
export const WAITING = "…";

/** Left-aligned columns, two spaces apart, header first. */
export function table(headers: readonly string[], rows: readonly (readonly string[])[]): string[] {
  const all = [headers, ...rows];
  const widths = headers.map((_, i) => Math.max(...all.map((row) => (row[i] ?? "").length)));
  return all.map((row) =>
    row
      .map((cell, i) => (i === row.length - 1 ? cell : cell.padEnd(widths[i] ?? 0)))
      .join("  ")
      .trimEnd(),
  );
}

/** "2026-12-15 14:03" in UTC: stable in logs, whatever the machine's locale. */
export function shortDate(iso: string | null): string {
  if (!iso) return "never";
  return `${iso.slice(0, 10)} ${iso.slice(11, 16)}`;
}

/** "10 min", "2 h", "1 h 30 min": how long an approval stays open. */
export function humanDuration(seconds: number): string {
  if (seconds < 60) return `${seconds} s`;
  const h = Math.floor(seconds / 3600);
  const m = Math.round((seconds % 3600) / 60);
  if (h === 0) return `${m} min`;
  return m === 0 ? `${h} h` : `${h} h ${m} min`;
}

/** Pretty JSON for `--json`, one value per call. */
export function json(value: unknown): string {
  return JSON.stringify(value, null, 2);
}
