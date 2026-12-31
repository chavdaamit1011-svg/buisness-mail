import { getRedis, isRedisConfigured, isUpstashRestConfigured } from "./redis";

declare global {
  var __localCache: Map<string, { value: string; expiresAt: number }> | undefined;
}

function getLocalCache(): Map<string, { value: string; expiresAt: number }> {
  if (!global.__localCache) {
    global.__localCache = new Map();
  }
  if (global.__localCache.size > 2000) {
    const now = Date.now();
    for (const [k, v] of global.__localCache.entries()) {
      if (v.expiresAt <= now) global.__localCache.delete(k);
    }
  }
  return global.__localCache;
}

async function upstashCmd<T = unknown>(command: (string | number)[]): Promise<T> {
  const url = process.env.UPSTASH_REDIS_REST_URL!;
  const token = process.env.UPSTASH_REDIS_REST_TOKEN!;
  const res = await fetch(url, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(command),
  });
  if (!res.ok) throw new Error(`Upstash error: ${res.status}`);
  const data = (await res.json()) as { result: T; error?: string };
  if (data.error) throw new Error(data.error);
  return data.result;
}

export async function cacheGet<T>(key: string): Promise<T | null> {
  if (isRedisConfigured()) {
    try {
      let raw: string | null = null;
      if (isUpstashRestConfigured()) {
        raw = await upstashCmd<string | null>(["GET", key]);
      } else {
        raw = await getRedis()!.get(key);
      }
      return raw ? (JSON.parse(raw) as T) : null;
    } catch {
      // fall through
    }
  }

  const entry = getLocalCache().get(key);
  if (!entry || entry.expiresAt <= Date.now()) {
    if (entry) getLocalCache().delete(key);
    return null;
  }
  try {
    return JSON.parse(entry.value) as T;
  } catch {
    return null;
  }
}

export async function cacheSet<T>(
  key: string,
  value: T,
  ttlSeconds: number
): Promise<void> {
  const serialized = JSON.stringify(value);
  if (isRedisConfigured()) {
    try {
      if (isUpstashRestConfigured()) {
        await upstashCmd(["SET", key, serialized, "EX", ttlSeconds]);
      } else {
        await getRedis()!.set(key, serialized, "EX", ttlSeconds);
      }
      return;
    } catch {
      // fall through
    }
  }

  getLocalCache().set(key, {
    value: serialized,
    expiresAt: Date.now() + ttlSeconds * 1000,
  });
}

export async function cacheDel(key: string): Promise<void> {
  getLocalCache().delete(key);
  if (isRedisConfigured()) {
    if (isUpstashRestConfigured()) {
      await upstashCmd(["DEL", key]).catch(() => null);
    } else {
      await getRedis()?.del(key).catch(() => null);
    }
  }
}
