import { NextRequest, NextResponse } from "next/server";
import {
  API_KEY_FEATURES,
  createApiKey,
  deleteApiKey,
  listApiKeys,
  removeApiKeyDevice,
  setApiKeyDeviceRevoked,
  updateApiKey,
} from "@/lib/services/api-key.service";
import { requirePortalAccess } from "@/lib/services/auth.service";

export async function GET(req: NextRequest) {
  const auth = await requirePortalAccess(req, "admin");
  if (!auth.ok) return auth.response;

  try {
    const keys = await listApiKeys();
    return NextResponse.json({
      ok: true,
      features: API_KEY_FEATURES,
      keys,
    });
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : "Failed to load API keys" },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  const auth = await requirePortalAccess(req, "admin");
  if (!auth.ok) return auth.response;

  try {
    const body = await req.json();
    const name = String(body?.name || "").trim();
    if (!name) {
      return NextResponse.json({ ok: false, error: "API key name is required." }, { status: 400 });
    }

    const created = await createApiKey({
      name,
      boundEmail: typeof body?.boundEmail === "string" ? body.boundEmail : "*",
      boundPassword: typeof body?.boundPassword === "string" ? body.boundPassword : "",
      maxDevices: Number(body?.maxDevices || 3),
      allowedFeatures: Array.isArray(body?.allowedFeatures) ? body.allowedFeatures : undefined,
      expiresAt: body?.expiresAt || null,
      createdBy: auth.email,
    });

    return NextResponse.json({
      ok: true,
      rawKey: created.rawKey,
      key: created.record,
    });
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : "Failed to create API key" },
      { status: 500 }
    );
  }
}

export async function PATCH(req: NextRequest) {
  const auth = await requirePortalAccess(req, "admin");
  if (!auth.ok) return auth.response;

  try {
    const body = await req.json();
    const action = String(body?.action || "update_key");
    const id = Number(body?.id);
    if (!Number.isFinite(id) || id <= 0) {
      return NextResponse.json({ ok: false, error: "Valid API key id is required." }, { status: 400 });
    }

    if (action === "revoke_device" || action === "restore_device") {
      const deviceId = String(body?.deviceId || "").trim();
      if (!deviceId) {
        return NextResponse.json({ ok: false, error: "deviceId is required." }, { status: 400 });
      }
      await setApiKeyDeviceRevoked(id, deviceId, action === "revoke_device");
      return NextResponse.json({ ok: true });
    }

    if (action === "remove_device") {
      const deviceId = String(body?.deviceId || "").trim();
      if (!deviceId) {
        return NextResponse.json({ ok: false, error: "deviceId is required." }, { status: 400 });
      }
      await removeApiKeyDevice(id, deviceId);
      return NextResponse.json({ ok: true });
    }

    await updateApiKey(id, {
      name: typeof body?.name === "string" ? body.name : undefined,
      boundEmail: typeof body?.boundEmail === "string" ? body.boundEmail : undefined,
      boundPassword: typeof body?.boundPassword === "string" ? body.boundPassword : undefined,
      maxDevices: typeof body?.maxDevices === "number" ? body.maxDevices : undefined,
      allowedFeatures: Array.isArray(body?.allowedFeatures) ? body.allowedFeatures : undefined,
      isActive: typeof body?.isActive === "boolean" ? body.isActive : undefined,
      expiresAt: body?.expiresAt,
    });

    return NextResponse.json({ ok: true });
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : "Failed to update API key" },
      { status: 500 }
    );
  }
}

export async function DELETE(req: NextRequest) {
  const auth = await requirePortalAccess(req, "admin");
  if (!auth.ok) return auth.response;

  try {
    const id = Number(req.nextUrl.searchParams.get("id"));
    if (!Number.isFinite(id) || id <= 0) {
      return NextResponse.json({ ok: false, error: "Valid API key id is required." }, { status: 400 });
    }
    await deleteApiKey(id);
    return NextResponse.json({ ok: true });
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : "Failed to delete API key" },
      { status: 500 }
    );
  }
}
