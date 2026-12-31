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
  getClientIp,
  parseDeviceLabel,
  recordLoginActivity,
  upsertDeviceSession,
} from "@/lib/services/totp.service";

interface BrowserAccountSessionInfo {
  email: string;
  sessionId: string;
  provider: string;
  isActiveAccount: boolean;
}

function collectBrowserAccounts(req: NextRequest): BrowserAccountSessionInfo[] {
  const activeSession = getSessionFromRequest(req);
  const tokens = readAccountTokensCookie(req);
  const list: BrowserAccountSessionInfo[] = [];
  const seen = new Set<string>();

  for (const [rawEmail, tok] of Object.entries(tokens)) {
    try {
      const dec = verifyAuthToken(tok);
      const em = (dec.email || rawEmail).toLowerCase();
      if (seen.has(em)) continue;
      seen.add(em);
      list.push({
        email: em,
        sessionId: dec.sid || `browser-${em}`,
        provider: dec.provider || (em.endsWith("@gmail.com") ? "gmail-oauth" : "stalwart"),
        isActiveAccount: activeSession?.email?.toLowerCase() === em,
      });
    } catch {
      // skip invalid token
    }
  }

  if (activeSession?.email && !seen.has(activeSession.email.toLowerCase())) {
    const em = activeSession.email.toLowerCase();
    list.push({
      email: em,
      sessionId: activeSession.sid || `browser-${em}`,
      provider: activeSession.provider || (em.endsWith("@gmail.com") ? "gmail-oauth" : "stalwart"),
      isActiveAccount: true,
    });
  }

  return list;
}

export async function GET(req: NextRequest) {
  const session = getSessionFromRequest(req);
  if (!session?.email) {
    return NextResponse.json(
      { ok: false, error: "Unauthorized" },
      { status: 401 }
    );
  }
  const email = session.email.toLowerCase();
  const browserAccounts = collectBrowserAccounts(req);
  const activeBrowserAccount =
    browserAccounts.find((a) => a.email === email) || {
      email,
      sessionId: session.sid || `browser-${email}`,
      provider:
        session.provider ||
        (email.endsWith("@gmail.com") ? "gmail-oauth" : "stalwart"),
      isActiveAccount: true,
    };
  const ipAddress = getClientIp(req);
  const userAgent = req.headers.get("user-agent") || "unknown";
  const currentDeviceLabel = parseDeviceLabel(userAgent);

  if (!isDatabaseConfigured()) {
    return NextResponse.json({
      ok: true,
      sessions: [
        {
          sessionId: activeBrowserAccount.sessionId,
          email: activeBrowserAccount.email,
          deviceLabel: currentDeviceLabel,
          ipAddress,
          provider: activeBrowserAccount.provider,
          gmailConnected:
            activeBrowserAccount.provider === "gmail-oauth" ||
            activeBrowserAccount.provider === "gmail-app",
          isCurrentDevice: true,
          isActiveAccount: true,
          lastActiveAt: new Date().toISOString(),
        },
      ],
      logs: [
        {
          id: 1,
          email: activeBrowserAccount.email,
          deviceLabel: currentDeviceLabel,
          ipAddress,
          userAgent,
          provider: activeBrowserAccount.provider,
          status: "success",
          createdAt: new Date().toISOString(),
        },
      ],
      aliases: [],
      disposables: [],
      delegates: [],
    });
  }

  await ensureSecurityTables();

  // Ensure the active account's current browser session & log exist with clean IP
  await upsertDeviceSession({
    sessionId: activeBrowserAccount.sessionId,
    email: activeBrowserAccount.email,
    ipAddress,
    userAgent,
    provider: activeBrowserAccount.provider,
  });
  const existingLog = await query<{ id: number }>(
    `SELECT id FROM login_activity_logs WHERE LOWER(email) = $1 LIMIT 1`,
    [email]
  ).catch(() => null);
  if (!existingLog?.rows[0]) {
    await recordLoginActivity({
      email,
      ipAddress,
      userAgent,
      provider: activeBrowserAccount.provider,
      status: "success",
    });
  }

  const [sessionsRes, logsRes, extrasRes] = await Promise.all([
    query<{
      session_id: string;
      email: string;
      device_label: string;
      ip_address: string;
      provider: string;
      last_active_at: string;
    }>(
      `SELECT DISTINCT ON (device_label)
              session_id, email, device_label, ip_address, provider, last_active_at
       FROM user_sessions
       WHERE LOWER(email) = $1 AND revoked = FALSE
       ORDER BY device_label, last_active_at DESC`,
      [email]
    ).catch(() => null),
    query<{
      id: number;
      email: string;
      ip_address: string;
      user_agent: string;
      provider: string;
      status: string;
      created_at: string;
    }>(
      `SELECT id, email, ip_address, user_agent, provider, status, created_at
       FROM login_activity_logs
       WHERE LOWER(email) = $1
       ORDER BY created_at DESC
       LIMIT 30`,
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
    sessions: (sessionsRes?.rows || []).map((s) => ({
      sessionId: s.session_id,
      email: s.email,
      deviceLabel: s.device_label,
      ipAddress:
        s.ip_address === "::1" || s.ip_address === "127.0.0.1"
          ? ipAddress
          : s.ip_address,
      provider: s.provider,
      gmailConnected:
        s.provider === "gmail-oauth" || s.provider === "gmail-app",
      isCurrentDevice: s.session_id === activeBrowserAccount.sessionId,
      isActiveAccount: true,
      lastActiveAt: s.last_active_at,
    })),
    logs: (logsRes?.rows || []).map((r) => ({
      id: r.id,
      email: r.email,
      deviceLabel: parseDeviceLabel(r.user_agent),
      ipAddress:
        r.ip_address === "::1" || r.ip_address === "127.0.0.1"
          ? ipAddress
          : r.ip_address,
      userAgent: r.user_agent,
      provider: r.provider,
      status: r.status,
      createdAt: r.created_at,
    })),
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
  const limitRes = await enforceRateLimit(req, "auth", "acct-security");
  if (limitRes) return limitRes;

  const session = getSessionFromRequest(req);
  if (!session?.email) {
    return NextResponse.json(
      { ok: false, error: "Unauthorized" },
      { status: 401 }
    );
  }
  const email = session.email.toLowerCase();
  const browserAccounts = collectBrowserAccounts(req);
  const allowedEmails = new Set([email, ...browserAccounts.map((a) => a.email)]);

  const body = await req.json().catch(() => ({}));
  const action = String(body?.action || "");

  if (action === "revoke_session") {
    const targetSessionId = String(body?.sessionId || "").trim();
    const targetEmail = String(body?.email || "").trim().toLowerCase();
    if (!targetSessionId) {
      return NextResponse.json(
        { ok: false, error: "Missing sessionId" },
        { status: 400 }
      );
    }

    if (isDatabaseConfigured()) {
      await ensureSecurityTables();
      await query(
        `UPDATE user_sessions
         SET revoked = TRUE
         WHERE session_id = $1 AND LOWER(email) = ANY($2)`,
        [targetSessionId, Array.from(allowedEmails)]
      ).catch(() => null);
    }

    const res = NextResponse.json({
      ok: true,
      revokedSelf:
        targetEmail === email &&
        (session.sid === targetSessionId ||
          targetSessionId === `browser-${email}`),
    });

    // If the revoked session belongs to an account in this browser's cookies, remove it
    const tokens = readAccountTokensCookie(req);
    let updatedCookies = false;
    for (const [accEmail, tok] of Object.entries(tokens)) {
      try {
        const dec = verifyAuthToken(tok);
        const sid = dec.sid || `browser-${accEmail.toLowerCase()}`;
        if (sid === targetSessionId || accEmail.toLowerCase() === targetEmail) {
          delete tokens[accEmail];
          updatedCookies = true;
        }
      } catch {
        // skip
      }
    }

    if (updatedCookies) {
      const remaining = Object.keys(tokens);
      if (remaining.length > 0 && tokens[remaining[0]]) {
        res.cookies.set("onebox_accounts", signAccountTokensCookie(tokens), {
          httpOnly: true,
          sameSite: "lax",
          path: "/",
          maxAge: 60 * 60 * 24 * 7,
        });
        if (targetEmail === email) {
          res.cookies.set("smpt_token", tokens[remaining[0]], {
            httpOnly: true,
            sameSite: "lax",
            path: "/",
            maxAge: 60 * 60 * 24 * 7,
          });
        }
      } else {
        res.cookies.delete("smpt_token");
        res.cookies.delete("onebox_accounts");
      }
    }

    return res;
  }

  if (!isDatabaseConfigured()) {
    return NextResponse.json(
      { ok: false, error: "Database not configured" },
      { status: 500 }
    );
  }
  await ensureSecurityTables();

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
