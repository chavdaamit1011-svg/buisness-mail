import { NextResponse } from "next/server";
import { isDatabaseConfigured, query } from "@/lib/config/db";
import { isRedisConfigured, pingRedis } from "@/lib/config/redis";

export async function GET() {
  let postgresStatus: "connected" | "unconfigured" | "error" = "unconfigured";
  let redisStatus: "connected" | "unconfigured" | "error" = "unconfigured";

  if (isDatabaseConfigured()) {
    try {
      await query("SELECT 1");
      postgresStatus = "connected";
    } catch {
      postgresStatus = "error";
    }
  }

  if (isRedisConfigured()) {
    try {
      const ok = await pingRedis();
      redisStatus = ok ? "connected" : "error";
    } catch {
      redisStatus = "error";
    }
  }

  return NextResponse.json(
    {
      ok: postgresStatus === "connected" && redisStatus === "connected",
      services: {
        postgres: postgresStatus,
        redis: redisStatus,
        smtpHost: process.env.SMTP_HOST || "localhost",
        smtpPort: Number(process.env.SMTP_PORT || 1025),
        imapHost: process.env.IMAP_HOST || "localhost",
        imapPort: Number(process.env.IMAP_PORT || 993),
      },
    },
    {
      headers: {
        "Cache-Control": "public, max-age=10, s-maxage=10",
      },
    }
  );
}
