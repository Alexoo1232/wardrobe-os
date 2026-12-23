interface WindowBucket {
  timestamps: number[];
}

declare global {
  var __wardrobeRateLimiter: Map<string, WindowBucket> | undefined;
}

export interface RateLimitResult {
  allowed: boolean;
  remaining: number;
  retryAfterSeconds: number;
}

function getMemoryStore(): Map<string, WindowBucket> {
  if (!globalThis.__wardrobeRateLimiter) {
    globalThis.__wardrobeRateLimiter = new Map();
  }
  return globalThis.__wardrobeRateLimiter;
}

async function checkUpstashSlidingWindow(
  key: string,
  limit: number,
  windowSeconds: number
): Promise<RateLimitResult | null> {
  const url = process.env.UPSTASH_REDIS_REST_URL?.trim();
  const token = process.env.UPSTASH_REDIS_REST_TOKEN?.trim();
  if (!url || !token) return null;

  const now = Date.now();
  const windowStart = now - windowSeconds * 1000;
  const member = `${now}-${Math.random().toString(36).slice(2, 10)}`;

  try {
    const pipeline = [
      ["ZREMRANGEBYSCORE", key, 0, windowStart],
      ["ZADD", key, now, member],
      ["ZCARD", key],
      ["EXPIRE", key, windowSeconds],
    ];
    const res = await fetch(`${url.replace(/\/+$/, "")}/pipeline`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(pipeline),
    });
    if (!res.ok) return null;
    const data = (await res.json()) as Array<{ result?: number }>;
    const count = Number(data[2]?.result ?? 1);
    if (count > limit) {
      return { allowed: false, remaining: 0, retryAfterSeconds: windowSeconds };
    }
    return { allowed: true, remaining: Math.max(0, limit - count), retryAfterSeconds: 0 };
  } catch {
    return null;
  }
}

/**
 * Sliding-window rate limiter supporting Upstash Redis REST when configured,
 * with a zero-config in-memory fallback for single-node/local deployments.
 */
export async function checkRateLimit(params: {
  namespace: string;
  identifier: string;
  limit: number;
  windowSeconds: number;
}): Promise<RateLimitResult> {
  const key = `rl:${params.namespace}:${params.identifier}`;

  const redisResult = await checkUpstashSlidingWindow(key, params.limit, params.windowSeconds);
  if (redisResult) return redisResult;

  const store = getMemoryStore();
  const now = Date.now();
  const windowMs = params.windowSeconds * 1000;
  const entry = store.get(key) ?? { timestamps: [] };
  entry.timestamps = entry.timestamps.filter((ts) => now - ts < windowMs);

  if (entry.timestamps.length >= params.limit) {
    const oldest = entry.timestamps[0];
    const retryAfterSeconds = Math.max(1, Math.ceil((oldest + windowMs - now) / 1000));
    store.set(key, entry);
    return { allowed: false, remaining: 0, retryAfterSeconds };
  }

  entry.timestamps.push(now);
  store.set(key, entry);
  return {
    allowed: true,
    remaining: Math.max(0, params.limit - entry.timestamps.length),
    retryAfterSeconds: 0,
  };
}
