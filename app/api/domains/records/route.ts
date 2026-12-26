import { NextRequest, NextResponse } from "next/server";
import { isDatabaseConfigured, query } from "@/lib/config/db";
import { requirePortalAccess } from "@/lib/services/auth.service";
import {
  fetchStalwartDnsRecords,
  syncStalwartDomain,
  type StalwartDkimRecord,
} from "@/lib/services/stalwart.service";

interface CachedDnsPayload {
  dkimRecords: StalwartDkimRecord[];
  syncedAt: string;
}

export async function GET(req: NextRequest) {
  const auth = await requirePortalAccess(req, "admin");
  if (!auth.ok) return auth.response;

  const domain = (req.nextUrl.searchParams.get("domain") || "")
    .trim()
    .toLowerCase()
    .replace(/\.$/, "");
  const forceRefresh = req.nextUrl.searchParams.get("refresh") === "1";

  if (!domain || !domain.includes(".")) {
    return NextResponse.json(
      { ok: false, error: "Valid domain query parameter is required." },
      { status: 400 }
    );
  }

  let cached: CachedDnsPayload | null = null;
  if (isDatabaseConfigured()) {
    await query(
      `ALTER TABLE virtual_domains ADD COLUMN IF NOT EXISTS dns_records_cache JSONB`
    ).catch(() => null);

    const cacheRes = await query<{ dns_records_cache: CachedDnsPayload | null }>(
      `SELECT dns_records_cache FROM virtual_domains WHERE LOWER(name) = $1 LIMIT 1`,
      [domain]
    ).catch(() => null);
    const rowCache = cacheRes?.rows[0]?.dns_records_cache;
    if (rowCache && Array.isArray(rowCache.dkimRecords) && rowCache.dkimRecords.length > 0) {
      cached = rowCache;
    }
  }

  if (cached && !forceRefresh) {
    return NextResponse.json({
      ok: true,
      domain,
      source: "cache",
      stalwartOnline: true,
      dkimRecords: cached.dkimRecords,
      syncedAt: cached.syncedAt,
    });
  }

  let live = await fetchStalwartDnsRecords(domain);
  if (live.ok && live.dkimRecords.length === 0) {
    // Domain may not have been created in Stalwart yet (e.g. if Stalwart was offline earlier)
    const synced = await syncStalwartDomain(domain);
    if (synced.synced) {
      live = await fetchStalwartDnsRecords(domain);
    }
  }

  if (live.ok && live.dkimRecords.length > 0) {
    const payload: CachedDnsPayload = {
      dkimRecords: live.dkimRecords,
      syncedAt: new Date().toISOString(),
    };
    if (isDatabaseConfigured()) {
      await query(
        `UPDATE virtual_domains SET dns_records_cache = $1::jsonb WHERE LOWER(name) = $2`,
        [JSON.stringify(payload), domain]
      ).catch(() => null);
    }
    return NextResponse.json({
      ok: true,
      domain,
      source: "stalwart",
      stalwartOnline: true,
      dkimRecords: payload.dkimRecords,
      syncedAt: payload.syncedAt,
    });
  }

  if (cached) {
    return NextResponse.json({
      ok: true,
      domain,
      source: "cache",
      stale: true,
      stalwartOnline: false,
      dkimRecords: cached.dkimRecords,
      syncedAt: cached.syncedAt,
      warning: live.error || "Stalwart unreachable; showing cached DKIM records.",
    });
  }

  return NextResponse.json({
    ok: true,
    domain,
    source: "fallback",
    stalwartOnline: false,
    dkimRecords: [],
    warning:
      live.error ||
      "Stalwart is unreachable or has no DKIM keys yet. MX, SPF, and DMARC are ready; click Sync once Stalwart is online.",
  });
}
