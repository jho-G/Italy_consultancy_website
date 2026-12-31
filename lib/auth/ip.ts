import { isIP } from "node:net";

/**
 * Cloudflare sets `cf-connecting-ip` itself, so callers cannot fake it.
 * `x-forwarded-for` can be faked and is ignored.
 */
export function clientIp(headers: Headers | Record<string, unknown>): string | null {
  const value = headers instanceof Headers ? headers.get("cf-connecting-ip") : headers["cf-connecting-ip"];
  return typeof value === "string" && isIP(value) ? value : null;
}
