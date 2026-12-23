interface RateLimitEntry {
  failures: number[];
}

declare global {
  var __wardrobeLoginRateLimit: Map<string, RateLimitEntry> | undefined;
}

const MAX_ATTEMPTS = 10;
const WINDOW_MS = 15 * 60 * 1000; // 15 minutes

function getStore(): Map<string, RateLimitEntry> {
  if (!globalThis.__wardrobeLoginRateLimit) {
    globalThis.__wardrobeLoginRateLimit = new Map();
  }
  return globalThis.__wardrobeLoginRateLimit;
}

export function getClientKey(request: Request): string {
  const forwarded = request.headers.get("x-forwarded-for");
  if (forwarded) return forwarded.split(",")[0].trim() || "local";
  return request.headers.get("x-real-ip")?.trim() || "local";
}

export function checkLoginRateLimit(key: string): { allowed: boolean; retryAfterSeconds: number } {
  const store = getStore();
  const now = Date.now();
  const entry = store.get(key);
  if (!entry) return { allowed: true, retryAfterSeconds: 0 };

  const recent = entry.failures.filter((ts) => now - ts < WINDOW_MS);
  if (recent.length === 0) {
    store.delete(key);
    return { allowed: true, retryAfterSeconds: 0 };
  }
  entry.failures = recent;

  if (recent.length >= MAX_ATTEMPTS) {
    const oldest = recent[0];
    const retryAfterSeconds = Math.max(1, Math.ceil((oldest + WINDOW_MS - now) / 1000));
    return { allowed: false, retryAfterSeconds };
  }
  return { allowed: true, retryAfterSeconds: 0 };
}

export function recordLoginFailure(key: string): void {
  const store = getStore();
  const now = Date.now();
  const entry = store.get(key) ?? { failures: [] };
  entry.failures = entry.failures.filter((ts) => now - ts < WINDOW_MS);
  entry.failures.push(now);
  store.set(key, entry);
}

export function clearLoginFailures(key: string): void {
  getStore().delete(key);
}
