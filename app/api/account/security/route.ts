import { NextRequest, NextResponse } from "next/server";
import { isDatabaseConfigured, query } from "@/lib/config/db";
import { getSessionFromRequest } from "@/lib/services/auth.service";
import {
  ensureSecurityTables,
  generateTotpSecret,
  verifyTotpCode,
} from "@/lib/services/totp.service";

export async function GET(req: NextRequest) {
  const session = getSessionFromRequest(req);
  if (!session?.email) {
    return NextResponse.json(
      { ok: false, error: "Unauthorized" },
      { status: 401 }
    );
  }
  const email = session.email.toLowerCase();
  if (!isDatabaseConfigured()) {
    return NextResponse.json({
      ok: true,
      logs: [],
      twoFactorEnabled: false,
      aliases: [],
      disposables: [],
      delegates: [],
    });
  }

  await ensureSecurityTables();
  const [logsRes, tfaRes, extrasRes] = await Promise.all([
    query<{
      id: number;
      ip_address: string;
      user_agent: string;
      provider: string;
      status: string;
      created_at: string;
    }>(
      `SELECT id, ip_address, user_agent, provider, status, created_at
       FROM login_activity_logs
       WHERE LOWER(email) = $1
       ORDER BY created_at DESC
       LIMIT 25`,
      [email]
    ).catch(() => null),
    query<{ enabled: boolean }>(
      `SELECT enabled FROM user_2fa WHERE LOWER(email) = $1 LIMIT 1`,
      [email]
    ).catch(() => null),
    query<{
      aliases_json: unknown;
      disposables_json: unknown;
      delegates_json: unknown;
    }>(
      `SELECT aliases_json, disposables_json, delegates_json
       FROM user_account_extras
       WHERE LOWER(email) = $1
       LIMIT 1`,
      [email]
    ).catch(() => null),
  ]);

  return NextResponse.json({
    ok: true,
    logs: (logsRes?.rows || []).map((r) => ({
      id: r.id,
      ipAddress: r.ip_address,
      userAgent: r.user_agent,
      provider: r.provider,
      status: r.status,
      createdAt: r.created_at,
    })),
    twoFactorEnabled: Boolean(tfaRes?.rows[0]?.enabled),
    aliases: Array.isArray(extrasRes?.rows[0]?.aliases_json)
      ? extrasRes?.rows[0]?.aliases_json
      : [],
    disposables: Array.isArray(extrasRes?.rows[0]?.disposables_json)
      ? extrasRes?.rows[0]?.disposables_json
      : [],
    delegates: Array.isArray(extrasRes?.rows[0]?.delegates_json)
      ? extrasRes?.rows[0]?.delegates_json
      : [],
  });
}

export async function POST(req: NextRequest) {
  const session = getSessionFromRequest(req);
  if (!session?.email) {
    return NextResponse.json(
      { ok: false, error: "Unauthorized" },
      { status: 401 }
    );
  }
  const email = session.email.toLowerCase();
  const body = await req.json().catch(() => ({}));
  const action = String(body?.action || "");

  if (!isDatabaseConfigured()) {
    return NextResponse.json(
      { ok: false, error: "Database not configured" },
      { status: 500 }
    );
  }
  await ensureSecurityTables();

  if (action === "setup_2fa") {
    const secret = generateTotpSecret();
    await query(
      `INSERT INTO user_2fa (email, secret, enabled, updated_at)
       VALUES ($1, $2, FALSE, NOW())
       ON CONFLICT (email) DO UPDATE SET secret = $2, enabled = FALSE, updated_at = NOW()`,
      [email, secret]
    );
    const otpauthUrl = `otpauth://totp/OneBox:${encodeURIComponent(
      email
    )}?secret=${secret}&issuer=OneBox`;
    return NextResponse.json({ ok: true, secret, otpauthUrl });
  }

  if (action === "verify_enable_2fa") {
    const code = String(body?.code || "").trim();
    const row = await query<{ secret: string }>(
      `SELECT secret FROM user_2fa WHERE LOWER(email) = $1 LIMIT 1`,
      [email]
    );
    const secret = row.rows[0]?.secret;
    if (!secret || !verifyTotpCode(secret, code)) {
      return NextResponse.json(
        { ok: false, error: "Invalid 6-digit authenticator code." },
        { status: 400 }
      );
    }
    await query(
      `UPDATE user_2fa SET enabled = TRUE, updated_at = NOW() WHERE LOWER(email) = $1`,
      [email]
    );
    return NextResponse.json({ ok: true, twoFactorEnabled: true });
  }

  if (action === "disable_2fa") {
    await query(
      `UPDATE user_2fa SET enabled = FALSE, updated_at = NOW() WHERE LOWER(email) = $1`,
      [email]
    );
    return NextResponse.json({ ok: true, twoFactorEnabled: false });
  }

  if (action === "save_extras") {
    const aliases = Array.isArray(body?.aliases) ? body.aliases : [];
    const disposables = Array.isArray(body?.disposables)
      ? body.disposables
      : [];
    const delegates = Array.isArray(body?.delegates) ? body.delegates : [];
    await query(
      `INSERT INTO user_account_extras (email, aliases_json, disposables_json, delegates_json, updated_at)
       VALUES ($1, $2::jsonb, $3::jsonb, $4::jsonb, NOW())
       ON CONFLICT (email) DO UPDATE
       SET aliases_json = $2::jsonb,
           disposables_json = $3::jsonb,
           delegates_json = $4::jsonb,
           updated_at = NOW()`,
      [
        email,
        JSON.stringify(aliases),
        JSON.stringify(disposables),
        JSON.stringify(delegates),
      ]
    );
    return NextResponse.json({ ok: true });
  }

  return NextResponse.json(
    { ok: false, error: "Unknown security action" },
    { status: 400 }
  );
}
