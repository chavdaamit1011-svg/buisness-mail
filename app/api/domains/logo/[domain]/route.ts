import { NextRequest, NextResponse } from "next/server";
import { isDatabaseConfigured, query } from "@/lib/config/db";
import { enforceRateLimit } from "@/lib/config/rate-limit";

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ domain: string }> }
) {
  const limitRes = await enforceRateLimit(req, "public", "logo");
  if (limitRes) return limitRes;
  if (!isDatabaseConfigured()) {
    return new NextResponse("Not configured", { status: 503 });
  }
  const { domain } = await context.params;
  const cleanDomain = decodeURIComponent(domain || "")
    .trim()
    .toLowerCase()
    .replace(/\.svg$/i, "");

  if (!cleanDomain || !cleanDomain.includes(".")) {
    return new NextResponse("Invalid domain", { status: 400 });
  }

  try {
    const res = await query<{ logo_url: string | null }>(
      `SELECT logo_url FROM virtual_domains WHERE LOWER(name) = $1 LIMIT 1`,
      [cleanDomain]
    );
    const logoUrl = res.rows[0]?.logo_url;
    if (!logoUrl) {
      return new NextResponse("Logo not found", { status: 404 });
    }

    if (/^https?:\/\//i.test(logoUrl)) {
      return NextResponse.redirect(logoUrl, 302);
    }

    const match = logoUrl.match(
      /^data:(image\/(?:svg\+xml|png|jpeg|jpg|webp|gif));base64,(.+)$/i
    );
    if (!match) {
      return new NextResponse("Invalid logo format", { status: 404 });
    }

    const mimeType = match[1].toLowerCase() === "image/jpg" ? "image/jpeg" : match[1].toLowerCase();
    const buffer = Buffer.from(match[2], "base64");
    return new NextResponse(new Uint8Array(buffer), {
      headers: {
        "Content-Type": mimeType,
        "Cache-Control": "public, max-age=3600",
        "X-Content-Type-Options": "nosniff",
        "X-Frame-Options": "DENY",
        "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; sandbox",
      },
    });
  } catch {
    return new NextResponse("Failed to load domain logo", { status: 500 });
  }
}
