import { NextRequest, NextResponse } from "next/server";
import { encodeEmbedCookie, verifyEmbedApiKey } from "@/lib/services/api-key.service";
import { getSessionFromRequest } from "@/lib/services/auth.service";

export async function POST(req: NextRequest) {
  try {
    const body = await req.json().catch(() => ({}));
    const apiKey = String(body?.apiKey || "").trim();
    const deviceId = String(body?.deviceId || "").trim();
    const deviceName = String(body?.deviceName || "").trim();

    if (!apiKey) {
      return NextResponse.json(
        { ok: false, error: "API key is required." },
        { status: 400 }
      );
    }

    const result = await verifyEmbedApiKey(req, apiKey, deviceId, deviceName);
    if (!result.ok || !result.deviceId) {
      return NextResponse.json(
        { ok: false, error: result.error || "API key verification failed." },
        { status: result.status || 403 }
      );
    }

    const session = getSessionFromRequest(req);
    const res = NextResponse.json({
      ok: true,
      authenticated: Boolean(session?.email),
      deviceId: result.deviceId,
      allowedFeatures: result.allowedFeatures || [],
    });
    res.cookies.set("onebox_embed_ctx", encodeEmbedCookie(apiKey, result.deviceId), {
      httpOnly: true,
      sameSite: "none",
      secure: req.nextUrl.protocol === "https:",
      path: "/",
      maxAge: 60 * 60 * 24 * 30,
    });
    return res;
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : "Failed to verify API key" },
      { status: 500 }
    );
  }
}
