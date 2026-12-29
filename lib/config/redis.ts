import Redis from "ioredis";

declare global {
  var __redisClient: Redis | undefined;
}

export function isUpstashRestConfigured(): boolean {
  return Boolean(
    process.env.UPSTASH_REDIS_REST_URL?.trim() &&
      process.env.UPSTASH_REDIS_REST_TOKEN?.trim()
  );
}

export function isRedisConfigured(): boolean {
  return Boolean(process.env.REDIS_URL?.trim()) || isUpstashRestConfigured();
}

export function getRedis(): Redis | null {
  if (!process.env.REDIS_URL?.trim()) return null;

  if (!global.__redisClient) {
    global.__redisClient = new Redis(process.env.REDIS_URL, {
      lazyConnect: true,
      maxRetriesPerRequest: 2,
    });
  }

  return global.__redisClient;
}

async function upstashCommand<T = unknown>(command: (string | number)[]): Promise<T> {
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

  if (!res.ok) {
    throw new Error(`Upstash Redis error: ${res.status} ${res.statusText}`);
  }

  const data = (await res.json()) as { result: T; error?: string };
  if (data.error) {
    throw new Error(`Upstash Redis error: ${data.error}`);
  }
  return data.result;
}

export async function pingRedis(): Promise<boolean> {
  if (isUpstashRestConfigured()) {
    const res = await upstashCommand<string>(["PING"]);
    return res === "PONG";
  }

  const redis = getRedis();
  if (!redis) return false;
  const res = await redis.ping();
  return res === "PONG";
}

/**
 * Checks and increments the daily outbound email counter for IP warm-up.
 * Supports both Upstash REST API and standard TCP Redis (ioredis).
 */
export async function checkAndIncrementDailyLimit(senderEmail: string): Promise<{
  allowed: boolean;
  sentToday: number;
  limit: number;
}> {
  const limit = Number(process.env.DAILY_SEND_LIMIT || 20);
  if (!isRedisConfigured()) {
    return { allowed: true, sentToday: 0, limit };
  }

  const today = new Date().toISOString().slice(0, 10);
  const key = `warmup:daily:${senderEmail.toLowerCase()}:${today}`;

  let current = 0;
  if (isUpstashRestConfigured()) {
    current = await upstashCommand<number>(["INCR", key]);
    if (current === 1) {
      await upstashCommand(["EXPIRE", key, 86400]);
    }
  } else {
    const redis = getRedis()!;
    current = await redis.incr(key);
    if (current === 1) {
      await redis.expire(key, 86400);
    }
  }

  return {
    allowed: current <= limit,
    sentToday: current,
    limit,
  };
}

/**
 * Checks and increments the per-user hourly outbound email counter to protect SES reputation.
 * Default limit: 300 emails/hour/user (configurable via HOURLY_SEND_LIMIT).
 */
export async function checkAndIncrementHourlyLimit(senderEmail: string): Promise<{
  allowed: boolean;
  sentThisHour: number;
  limit: number;
}> {
  const limit = Number(process.env.HOURLY_SEND_LIMIT || 300);
  if (!isRedisConfigured()) {
    return { allowed: true, sentThisHour: 0, limit };
  }

  const hourBucket = new Date().toISOString().slice(0, 13);
  const key = `ratelimit:hourly:${senderEmail.toLowerCase()}:${hourBucket}`;

  let current = 0;
  if (isUpstashRestConfigured()) {
    current = await upstashCommand<number>(["INCR", key]);
    if (current === 1) {
      await upstashCommand(["EXPIRE", key, 3600]);
    }
  } else {
    const redis = getRedis()!;
    current = await redis.incr(key);
    if (current === 1) {
      await redis.expire(key, 3600);
    }
  }

  return {
    allowed: current <= limit,
    sentThisHour: current,
    limit,
  };
}
