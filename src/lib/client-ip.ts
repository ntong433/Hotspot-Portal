import { createHash } from "node:crypto";

type HeaderReader = {
  get(name: string): string | null;
};

/**
 * Resolve client IP safely behind Caddy or Cloudflare Tunnel without trusting
 * client-spoofable leftmost X-Forwarded-For values unless explicitly configured.
 *
 * Priority:
 * 1. `cf-connecting-ip` ONLY when `TRUST_CLOUDFLARE_HEADERS=true`.
 * 2. `x-real-ip` set by trusted local reverse proxy (Caddy `header_up X-Real-IP {remote_host}`).
 * 3. Rightmost `x-forwarded-for` hop ONLY when `TRUST_X_FORWARDED_FOR=true`.
 */
export function resolveClientIp(headers: HeaderReader): string | null {
  if (process.env.TRUST_CLOUDFLARE_HEADERS === "true") {
    const cfIp = headers.get("cf-connecting-ip")?.trim();
    if (cfIp) return normalizeIp(cfIp);
  }

  const realIp = headers.get("x-real-ip")?.trim();
  if (realIp) return normalizeIp(realIp);

  if (process.env.TRUST_X_FORWARDED_FOR === "true") {
    const forwarded = headers.get("x-forwarded-for");
    if (forwarded) {
      const hops = forwarded.split(",").map((part) => part.trim()).filter(Boolean);
      const lastHop = hops.at(-1);
      if (lastHop) return normalizeIp(lastHop);
    }
  }

  return null;
}

/**
 * Derive a deterministic rate-limit bucket key that never collapses unrelated
 * requests without an IP header into one global "unknown" lockout bucket.
 */
export function clientRateLimitIdentity(headers: HeaderReader): string {
  const ip = resolveClientIp(headers);
  if (ip) return `ip:${createHash("sha256").update(ip).digest("hex")}`;

  const ua = headers.get("user-agent") ?? "";
  const acceptLang = headers.get("accept-language") ?? "";
  const host = headers.get("host") ?? "";
  return `anon:${createHash("sha256").update(`${host}|${ua}|${acceptLang}`).digest("hex")}`;
}

function normalizeIp(value: string): string {
  return value.replace(/^::ffff:/i, "").trim();
}
