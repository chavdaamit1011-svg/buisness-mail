import { NextRequest, NextResponse } from "next/server";
import { isDatabaseConfigured, query } from "@/lib/config/db";
import { enforceRateLimit } from "@/lib/config/rate-limit";
import {
  getSessionFromRequest,
  readAccountTokensCookie,
  signAccountTokensCookie,
  verifyAuthToken,
} from "@/lib/services/auth.service";
import {
  ensureSecurityTables,
  recordLoginActivity,
  upsertDeviceSession,
} from "@/lib/services/totp.service";

export async function GET(req: NextRequest) {
  if (!isDatabaseConfigured()) {
    return NextResponse.json({ ok: true, status: "expired", challenge: null });
  }
  await ensureSecurityTables();

  const challengeId = req.nextUrl.searchParams.get("challengeId")?.trim() || "";

  // 1. Device B polling status of its pending challenge
  if (challengeId) {
    const res = await query<{ status: string; expires_at: string }>(
      `SELECT status, expires_at
       FROM login_approval_challenges
       WHERE challenge_id = $1
       LIMIT 1`,
      [challengeId]
    ).catch(() => null);

    const row = res?.rows[0];
    if (!row) {
      return NextResponse.json({ ok: true, status: "expired" });
    }
    if (
      row.status === "pending" &&
      Date.parse(row.expires_at) <= Date.now()
    ) {
      await query(
        `UPDATE login_approval_challenges SET status = 'expired' WHERE challenge_id = $1`,
        [challengeId]
      ).catch(() => null);
      return NextResponse.json({ ok: true, status: "expired" });
    }

    return NextResponse.json({ ok: true, status: row.status });
  }

  // 2. Device A (already logged in) polling for any pending login approval prompt
  const session = getSessionFromRequest(req);
  if (!session?.email) {
    return NextResponse.json({ ok: true, challenge: null });
  }

  const res = await query<{
    challenge_id: string;
    email: string;
    options_json: number[];
    new_device_label: string;
    new_ip: string;
    created_at: string;
  }>(
    `SELECT challenge_id, email, options_json, new_device_label, new_ip, created_at
     FROM login_approval_challenges
     WHERE LOWER(email) = $1
       AND status = 'pending'
       AND expires_at > NOW()
     ORDER BY created_at DESC
     LIMIT 1`,
    [session.email.toLowerCase()]
  ).catch(() => null);

  const c = res?.rows[0];
  if (!c) {
    return NextResponse.json({ ok: true, challenge: null });
  }

  return NextResponse.json({
    ok: true,
    challenge: {
      challengeId: c.challenge_id,
      email: c.email,
      options: Array.isArray(c.options_json) ? c.options_json : [],
      newDeviceLabel: c.new_device_label,
      newIp: c.new_ip,
      createdAt: c.created_at,
    },
  });
}

export async function POST(req: NextRequest) {
  const limitRes = await enforceRateLimit(req, "auth", "approval");
  if (limitRes) return limitRes;

  if (!isDatabaseConfigured()) {
    return NextResponse.json(
      { ok: false, error: "Database not configured." },
      { status: 503 }
    );
  }
  await ensureSecurityTables();

  const body = await req.json().catch(() => ({}));
  const challengeId = String(body?.challengeId || "").trim();
  const decision = String(body?.decision || "").trim().toLowerCase();

  if (!challengeId) {
    return NextResponse.json(
      { ok: false, error: "challengeId is required." },
      { status: 400 }
    );
  }

  // Device B completing login once approved
  if (decision === "complete") {
    const res = await query<{
      challenge_id: string;
      email: string;
      new_ip: string;
      new_user_agent: string;
      new_provider: string;
      payload_token: string;
    }>(
      `UPDATE login_approval_challenges
       SET status = 'consumed'
       WHERE challenge_id = $1
         AND status = 'approved'
         AND expires_at > NOW()
       RETURNING challenge_id, email, new_ip, new_user_agent, new_provider, payload_token`,
      [challengeId]
    ).catch(() => null);

    const row = res?.rows[0];
    if (!row || !row.payload_token) {
      return NextResponse.json(
        { ok: false, error: "Sign-in approval expired or not approved." },
        { status: 403 }
      );
    }

    const decoded = verifyAuthToken(row.payload_token);
    await Promise.all([
      upsertDeviceSession({
        sessionId: decoded.sid || challengeId,
        email: row.email.toLowerCase(),
        ipAddress: row.new_ip,
        userAgent: row.new_user_agent,
        provider: row.new_provider || "stalwart",
      }),
      recordLoginActivity({
        email: row.email.toLowerCase(),
        ipAddress: row.new_ip,
        userAgent: row.new_user_agent,
        provider: row.new_provider || "stalwart",
        status: "success",
      }),
    ]);

    const response = NextResponse.json({
      ok: true,
      user: {
        id: decoded.userId,
        email: decoded.email,
        displayName: decoded.displayName || decoded.email.split("@")[0],
        role: decoded.role,
      },
    });

    response.cookies.set("smpt_token", row.payload_token, {
      httpOnly: true,
      sameSite: "lax",
      path: "/",
      maxAge: 60 * 60 * 24 * 7,
    });

    const existingTokens = readAccountTokensCookie(req);
    existingTokens[decoded.email.toLowerCase()] = row.payload_token;
    response.cookies.set(
      "onebox_accounts",
      signAccountTokensCookie(existingTokens),
      {
        httpOnly: true,
        sameSite: "lax",
        path: "/",
        maxAge: 60 * 60 * 24 * 7,
      }
    );

    return response;
  }

  // Device A (must be signed in as the same email) approving or denying
  const session = getSessionFromRequest(req);
  if (!session?.email) {
    return NextResponse.json(
      { ok: false, error: "Authentication required." },
      { status: 401 }
    );
  }
  const cleanEmail = session.email.toLowerCase();

  if (decision === "deny") {
    await query(
      `UPDATE login_approval_challenges
       SET status = 'denied'
       WHERE challenge_id = $1 AND LOWER(email) = $2 AND status = 'pending'`,
      [challengeId, cleanEmail]
    );
    return NextResponse.json({ ok: true, approved: false });
  }

  if (decision === "pick") {
    const picked = Number(body?.number);
    const rowRes = await query<{ target_number: number }>(
      `SELECT target_number
       FROM login_approval_challenges
       WHERE challenge_id = $1
         AND LOWER(email) = $2
         AND status = 'pending'
         AND expires_at > NOW()
       LIMIT 1`,
      [challengeId, cleanEmail]
    ).catch(() => null);

    const row = rowRes?.rows[0];
    if (!row) {
      return NextResponse.json(
        { ok: false, error: "Verification request expired." },
        { status: 410 }
      );
    }

    const approved = Number(row.target_number) === picked;
    await query(
      `UPDATE login_approval_challenges
       SET status = $1
       WHERE challenge_id = $2`,
      [approved ? "approved" : "denied", challengeId]
    );

    return NextResponse.json({ ok: true, approved });
  }

  return NextResponse.json(
    { ok: false, error: "Invalid decision." },
    { status: 400 }
  );
}
