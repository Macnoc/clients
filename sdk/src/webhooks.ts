/**
 * Verifying Macnoc webhooks. Each request carries
 * `Macnoc-Signature: t=<unix seconds>,v1=<hex HMAC-SHA256 of "t.body">`, keyed with the
 * endpoint's whole `whsec_…` secret, and is good for 5 minutes either side of now
 * (ADR 0015). Web Crypto only, so the same code runs in Node 20+, Cloudflare Workers, Deno,
 * Bun and browsers.
 *
 * ```ts
 * const check = await verifyWebhook({
 *   body: await request.text(),
 *   signature: request.headers.get("macnoc-signature"),
 *   secret: process.env.MACNOC_WEBHOOK_SECRET,
 * });
 * if (!check.ok) return new Response(null, { status: 400 });
 * ```
 */

/** The header name, lower-cased as most frameworks expose it. */
export const SIGNATURE_HEADER = "macnoc-signature";

/** How far a signature's timestamp may be from now, in seconds. */
export const TOLERANCE_SECONDS = 300;

export type WebhookVerification =
  | { readonly ok: true; readonly timestamp: number }
  | { readonly ok: false; readonly reason: "malformed" | "expired" | "mismatch" };

export interface VerifyWebhookInput {
  /** The request body exactly as received. Parsed and re-serialised JSON won't match. */
  readonly body: string;
  /** The `Macnoc-Signature` header; a missing header fails as `malformed`. */
  readonly signature: string | null | undefined;
  /** The endpoint's signing secret, `whsec_` included. */
  readonly secret: string;
  /** Default 300. */
  readonly toleranceSeconds?: number;
  /** The current time; set it in tests. */
  readonly now?: Date;
}

const HEX_SHA256 = /^[0-9a-f]{64}$/i;
const encoder = new TextEncoder();

/**
 * Checks that a webhook request comes from Macnoc and is recent. Several `v1` values are
 * accepted (any may match), so a future overlap of two secrets needs no new code here.
 */
export async function verifyWebhook(input: VerifyWebhookInput): Promise<WebhookVerification> {
  const parsed = parseSignature(input.signature ?? "");
  if (!parsed) return { ok: false, reason: "malformed" };
  const now = Math.floor((input.now?.getTime() ?? Date.now()) / 1000);
  if (Math.abs(now - parsed.timestamp) > (input.toleranceSeconds ?? TOLERANCE_SECONDS)) {
    return { ok: false, reason: "expired" };
  }
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(input.secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["verify"],
  );
  const signed = encoder.encode(`${parsed.timestamp}.${input.body}`);
  for (const mac of parsed.signatures) {
    // `verify` compares in constant time, unlike comparing hex strings.
    if (await crypto.subtle.verify("HMAC", key, hexBytes(mac), signed)) {
      return { ok: true, timestamp: parsed.timestamp };
    }
  }
  return { ok: false, reason: "mismatch" };
}

/** Splits the header into its timestamp and `v1` signatures; null when it isn't one. */
export function parseSignature(
  header: string,
): { readonly timestamp: number; readonly signatures: readonly string[] } | null {
  let timestamp: number | null = null;
  const signatures: string[] = [];
  for (const part of header.split(",")) {
    const at = part.indexOf("=");
    if (at < 1) return null;
    const name = part.slice(0, at).trim();
    const value = part.slice(at + 1).trim();
    if (name === "t") {
      if (!/^\d{1,12}$/.test(value)) return null;
      timestamp = Number(value);
    } else if (name === "v1") {
      if (!HEX_SHA256.test(value)) return null;
      signatures.push(value);
    }
  }
  if (timestamp === null || signatures.length === 0) return null;
  return { timestamp, signatures };
}

function hexBytes(hex: string): Uint8Array<ArrayBuffer> {
  const bytes = new Uint8Array(hex.length / 2);
  for (let i = 0; i < bytes.length; i++)
    bytes[i] = Number.parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  return bytes;
}
