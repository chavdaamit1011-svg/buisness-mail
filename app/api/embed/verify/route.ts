import { NextRequest, NextResponse } from "next/server";
import { enforceRateLimit } from "@/lib/config/rate-limit";
import { encodeEmbedCookie, verifyEmbedApiKey } from "@/lib/services/api-key.service";
import { getSessionFromRequest } from "@/lib/services/auth.service";

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization, X-API-Key, X-Device-Id, X-Device-Name",
};

function withCors(res: NextResponse) {
  for (const [k, v] of Object.entries(CORS_HEADERS)) {
    res.headers.set(k, v);
  }
  return res;
}

function getExternalOrigin(req: NextRequest) {
  const proto =
    req.headers.get("x-forwarded-proto")?.split(",")[0]?.trim() ||
    req.nextUrl.protocol.replace(":", "") ||
    "https";
  const host =
    req.headers.get("x-forwarded-host")?.split(",")[0]?.trim() ||
    req.headers.get("host") ||
    req.nextUrl.host;
  return `${proto}://${host}`;
}

function isSecureRequest(req: NextRequest) {
  const forwardedProto = req.headers.get("x-forwarded-proto") || "";
  return forwardedProto.toLowerCase().includes("https") || req.nextUrl.protocol === "https:";
}

function extractAuthParams(req: NextRequest, body: Record<string, unknown> = {}) {
  const authHeader = req.headers.get("authorization") || "";
  const bearerKey = authHeader.toLowerCase().startsWith("bearer ")
    ? authHeader.slice(7).trim()
    : "";
  const headerKey = (req.headers.get("x-api-key") || "").trim();
  const queryKey = (
    req.nextUrl.searchParams.get("apiKey") ||
    req.nextUrl.searchParams.get("key") ||
    ""
  ).trim();
  const bodyKey = String(body?.apiKey || body?.key || "").trim();

  const apiKey = bodyKey || headerKey || bearerKey || queryKey;
  const deviceId = String(
    body?.deviceId ||
      req.headers.get("x-device-id") ||
      req.nextUrl.searchParams.get("deviceId") ||
      ""
  ).trim();
  const deviceName = String(
    body?.deviceName ||
      req.headers.get("x-device-name") ||
      req.nextUrl.searchParams.get("deviceName") ||
      ""
  ).trim();

  return { apiKey, deviceId, deviceName };
}

async function handleVerify(req: NextRequest, body: Record<string, unknown> = {}) {
  const limitRes = await enforceRateLimit(req, "public", "embed");
  if (limitRes) return withCors(limitRes);

  try {
    const { apiKey, deviceId, deviceName } = extractAuthParams(req, body);

    if (!apiKey) {
      return withCors(
        NextResponse.json(
          { ok: false, error: "API key is required." },
          { status: 400 }
        )
      );
    }

    const result = await verifyEmbedApiKey(req, apiKey, deviceId, deviceName);
    if (!result.ok || !result.deviceId) {
      return withCors(
        NextResponse.json(
          { ok: false, error: result.error || "API key verification failed." },
          { status: result.status || 403 }
        )
      );
    }

    const session = getSessionFromRequest(req);
    const origin = getExternalOrigin(req);
    const launchUrl = `${origin}/embed?apiKey=${encodeURIComponent(apiKey)}`;
    const shouldRedirect =
      req.method === "GET" &&
      ["1", "true", "yes"].includes(
        (req.nextUrl.searchParams.get("redirect") || "").toLowerCase()
      );

    const res = shouldRedirect
      ? NextResponse.redirect(`${origin}${session?.email ? "/inbox" : "/login"}`)
      : NextResponse.json({
          ok: true,
          authenticated: Boolean(session?.email),
          deviceId: result.deviceId,
          allowedFeatures: result.allowedFeatures || [],
          launchUrl,
        });

    res.cookies.set("onebox_embed_ctx", encodeEmbedCookie(apiKey, result.deviceId), {
      httpOnly: true,
      sameSite: "none",
      secure: isSecureRequest(req),
      path: "/",
      maxAge: 60 * 60 * 24 * 30,
    });

    return withCors(res);
  } catch (err) {
    return withCors(
      NextResponse.json(
        { ok: false, error: err instanceof Error ? err.message : "Failed to verify API key" },
        { status: 500 }
      )
    );
  }
}

export async function OPTIONS() {
  return withCors(new NextResponse(null, { status: 204 }));
}

export async function GET(req: NextRequest) {
  return handleVerify(req);
}

export async function POST(req: NextRequest) {
  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  return handleVerify(req, body);
}
