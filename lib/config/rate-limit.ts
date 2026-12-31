import { NextRequest, NextResponse } from "next/server";
import { getRedis, isRedisConfigured, isUpstashRestConfigured } from "./redis";
import { getClientIp } from "@/lib/services/totp.service";

export type RateLimitTier = "auth" | "public" | "api";

interface LocalWindowEntry {
  count: number;
  resetAt: number;
}

interface BackoffEntry {
  failures: number;
  blockedUntil: number;
  expiresAt: number;
}

declare global {
  var __rateLimitWindows: Map<string, LocalWindowEntry> | undefined;
  var __authBackoffMap: Map<string, BackoffEntry> | undefined;
}

function getWindowMap(): Map<string, LocalWindowEntry> {
  if (!global.__rateLimitWindows) {
    global.__rateLimitWindows = new Map();
  }
  if (global.__rateLimitWindows.size > 5000) {
    const now = Date.now();
    for (const [k, v] of global.__rateLimitWindows.entries()) {
      if (v.resetAt <= now) global.__rateLimitWindows.delete(k);
    }
  }
  return global.__rateLimitWindows;
}

function getBackoffMap(): Map<string, BackoffEntry> {
  if (!global.__authBackoffMap) {
    global.__authBackoffMap = new Map();
  }
  if (global.__authBackoffMap.size > 5000) {
    const now = Date.now();
    for (const [k, v] of global.__authBackoffMap.entries()) {
      if (v.expiresAt <= now) global.__authBackoffMap.delete(k);
    }
  }
  return global.__authBackoffMap;
}

function envInt(name: string, fallback: number): number {
  const val = Number(process.env[name]);
  return Number.isFinite(val) && val > 0 ? Math.floor(val) : fallback;
}

export function getTierConfig(tier: RateLimitTier): { max: number; windowSec: number } {
  if (tier === "auth") {
    return {
      max: envInt("RATE_LIMIT_AUTH_IP_MAX", 25),
      windowSec: envInt("RATE_LIMIT_AUTH_WINDOW_SEC", 900),
    };
  }
  if (tier === "public") {
    return {
      max: envInt("RATE_LIMIT_PUBLIC_MAX", 60),
      windowSec: envInt("RATE_LIMIT_PUBLIC_WINDOW_SEC", 60),
    };
  }
  return {
    max: envInt("RATE_LIMIT_API_MAX", 120),
    windowSec: envInt("RATE_LIMIT_API_WINDOW_SEC", 60),
  };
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

export async function checkSlidingRateLimit(
  tier: RateLimitTier,
  identifier: string
): Promise<{
  allowed: boolean;
  limit: number;
  remaining: number;
  retryAfterSeconds: number;
}> {
  const { max, windowSec } = getTierConfig(tier);
  const key = `rl:${tier}:${identifier}`;

  if (isRedisConfigured()) {
    try {
      let current = 0;
      let ttl = windowSec;
      if (isUpstashRestConfigured()) {
        current = await upstashCmd<number>(["INCR", key]);
        if (current === 1) await upstashCmd(["EXPIRE", key, windowSec]);
        if (current > max) {
          ttl = Math.max(1, Number((await upstashCmd<number | null>(["TTL", key])) || windowSec));
        }
      } else {
        const redis = getRedis()!;
        current = await redis.incr(key);
        if (current === 1) await redis.expire(key, windowSec);
        if (current > max) {
          ttl = Math.max(1, await redis.ttl(key));
        }
      }
      return {
        allowed: current <= max,
        limit: max,
        remaining: Math.max(0, max - current),
        retryAfterSeconds: current <= max ? 0 : ttl,
      };
    } catch {
      // Fall back to in-memory limiter if Redis is temporarily unreachable
    }
  }

  const map = getWindowMap();
  const now = Date.now();
  const entry = map.get(key);
  if (!entry || entry.resetAt <= now) {
    map.set(key, { count: 1, resetAt: now + windowSec * 1000 });
    return { allowed: true, limit: max, remaining: Math.max(0, max - 1), retryAfterSeconds: 0 };
  }
  entry.count += 1;
  const retryAfterSeconds = entry.count <= max ? 0 : Math.max(1, Math.ceil((entry.resetAt - now) / 1000));
  return {
    allowed: entry.count <= max,
    limit: max,
    remaining: Math.max(0, max - entry.count),
    retryAfterSeconds,
  };
}

export async function enforceRateLimit(
  req: NextRequest,
  tier: RateLimitTier,
  keySuffix?: string
): Promise<NextResponse | null> {
  const ip = getClientIp(req);
  const id = keySuffix ? `${ip}:${keySuffix}` : ip;
  const res = await checkSlidingRateLimit(tier, id);
  if (res.allowed) return null;

  return NextResponse.json(
    {
      ok: false,
      error: `Too many requests. Please try again in ${res.retryAfterSeconds} second(s).`,
    },
    {
      status: 429,
      headers: {
        "Retry-After": String(res.retryAfterSeconds),
        "X-RateLimit-Limit": String(res.limit),
        "X-RateLimit-Remaining": "0",
      },
    }
  );
}

/**
 * Per-account + per-IP exponential backoff for authentication routes.
 * Avoids permanent hard lockouts while exponentially slowing brute-force attempts.
 */
export async function checkAuthBackoff(accountKey: string): Promise<{
  allowed: boolean;
  retryAfterSeconds: number;
}> {
  const freeAttempts = envInt("RATE_LIMIT_AUTH_FREE_ATTEMPTS", 3);
  const windowSec = envInt("RATE_LIMIT_AUTH_WINDOW_SEC", 900);
  const map = getBackoffMap();
  const now = Date.now();
  const key = `backoff:${accountKey.toLowerCase()}`;

  if (isRedisConfigured()) {
    try {
      const redisKey = `rl:${key}`;
      let raw: string | null = null;
      if (isUpstashRestConfigured()) {
        raw = await upstashCmd<string | null>(["GET", redisKey]);
      } else {
        raw = await getRedis()!.get(redisKey);
      }
      if (raw) {
        const parsed = JSON.parse(raw) as BackoffEntry;
        if (parsed.failures >= freeAttempts && parsed.blockedUntil > now) {
          return {
            allowed: false,
            retryAfterSeconds: Math.max(1, Math.ceil((parsed.blockedUntil - now) / 1000)),
          };
        }
      }
      return { allowed: true, retryAfterSeconds: 0 };
    } catch {
      // fall through to local map
    }
  }

  const entry = map.get(key);
  if (!entry || entry.expiresAt <= now) {
    if (entry) map.delete(key);
    return { allowed: true, retryAfterSeconds: 0 };
  }
  if (entry.failures >= freeAttempts && entry.blockedUntil > now) {
    return {
      allowed: false,
      retryAfterSeconds: Math.max(1, Math.ceil((entry.blockedUntil - now) / 1000)),
    };
  }
  // Also respect windowSec cleanup
  if (entry.expiresAt <= now) {
    map.delete(key);
  }
  void windowSec;
  return { allowed: true, retryAfterSeconds: 0 };
}

export async function recordAuthFailure(accountKey: string): Promise<void> {
  const freeAttempts = envInt("RATE_LIMIT_AUTH_FREE_ATTEMPTS", 3);
  const baseSec = envInt("RATE_LIMIT_AUTH_BASE_BACKOFF_SEC", 2);
  const maxBackoffSec = envInt("RATE_LIMIT_AUTH_MAX_BACKOFF_SEC", 900);
  const windowSec = envInt("RATE_LIMIT_AUTH_WINDOW_SEC", 900);
  const now = Date.now();
  const key = `backoff:${accountKey.toLowerCase()}`;

  const computeNext = (prev: BackoffEntry | null): BackoffEntry => {
    const failures = prev && prev.expiresAt > now ? prev.failures + 1 : 1;
    const exponent = Math.max(0, failures - freeAttempts);
    const delaySec =
      failures >= freeAttempts
        ? Math.min(maxBackoffSec, baseSec * Math.pow(2, exponent))
        : 0;
    return {
      failures,
      blockedUntil: now + delaySec * 1000,
      expiresAt: now + windowSec * 1000,
    };
  };

  if (isRedisConfigured()) {
    try {
      const redisKey = `rl:${key}`;
      let prev: BackoffEntry | null = null;
      if (isUpstashRestConfigured()) {
        const raw = await upstashCmd<string | null>(["GET", redisKey]);
        if (raw) prev = JSON.parse(raw) as BackoffEntry;
        const next = computeNext(prev);
        await upstashCmd(["SET", redisKey, JSON.stringify(next), "EX", windowSec]);
      } else {
        const redis = getRedis()!;
        const raw = await redis.get(redisKey);
        if (raw) prev = JSON.parse(raw) as BackoffEntry;
        const next = computeNext(prev);
        await redis.set(redisKey, JSON.stringify(next), "EX", windowSec);
      }
      return;
    } catch {
      // fall back to local map
    }
  }

  const map = getBackoffMap();
  const next = computeNext(map.get(key) || null);
  map.set(key, next);
}

export async function clearAuthFailures(accountKey: string): Promise<void> {
  const key = `backoff:${accountKey.toLowerCase()}`;
  getBackoffMap().delete(key);
  if (isRedisConfigured()) {
    const redisKey = `rl:${key}`;
    if (isUpstashRestConfigured()) {
      await upstashCmd(["DEL", redisKey]).catch(() => null);
    } else {
      await getRedis()?.del(redisKey).catch(() => null);
    }
  }
}
