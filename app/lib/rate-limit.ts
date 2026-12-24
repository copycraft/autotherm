import "server-only";

/** In-memory sliding window. The site runs as a single process. */
const hits = new Map<string, number[]>();

/** Records a hit and says whether `key` is now over `max` hits in the window. */
export function overLimit(key: string, max: number, windowMs: number): boolean {
  const now = Date.now();
  if (hits.size > 5000) {
    for (const [k, times] of hits) {
      if (now - times[times.length - 1] > windowMs) hits.delete(k);
    }
  }
  const recent = (hits.get(key) ?? []).filter((t) => now - t < windowMs);
  // Blocked hits are not recorded, so the block ends by itself.
  if (recent.length >= max) return true;
  recent.push(now);
  hits.set(key, recent);
  return false;
}

export function clearLimit(key: string): void {
  hits.delete(key);
}

/** The visitor's address as set by Cloudflare; null when not behind it. */
export function visitorIp(headers: Headers): string | null {
  return headers.get("cf-connecting-ip");
}
