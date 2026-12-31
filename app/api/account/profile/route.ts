import { NextRequest, NextResponse } from "next/server";
import { isDatabaseConfigured, query } from "@/lib/config/db";
import { serverError } from "@/lib/config/api-error";
import { validateImageDataUrl } from "@/lib/validation/upload-safety";
import {
  encryptMailSecret,
  getSessionFromRequest,
  hashPassword,
  readAccountTokensCookie,
  signAccountTokensCookie,
  signAuthToken,
  verifyAuthToken,
  verifyPassword,
} from "@/lib/services/auth.service";
import { fetchImapQuota } from "@/lib/services/imap.service";
import {
  getStoredGoogleOAuthAccount,
  resolveSessionMailCreds,
  updateStoredGoogleProfileMeta,
} from "@/lib/services/google-oauth.service";
import { updateStalwartPassword } from "@/lib/services/stalwart.service";

let avatarColumnEnsured = false;

async function ensureAvatarColumn() {
  if (avatarColumnEnsured) return;
  await query(
    `ALTER TABLE virtual_users ADD COLUMN IF NOT EXISTS avatar_url TEXT`
  ).catch(() => null);
  await query(
    `ALTER TABLE virtual_domains ADD COLUMN IF NOT EXISTS logo_url TEXT`
  ).catch(() => null);
  avatarColumnEnsured = true;
}

async function applyProfileMetaForAccount(params: {
  email: string;
  provider?: string;
  avatarUrl?: string | null;
  displayName?: string;
}) {
  const cleanEmail = params.email.trim().toLowerCase();
  if (!cleanEmail) return;
  if (params.provider && params.provider !== "stalwart") {
    await updateStoredGoogleProfileMeta({
      email: cleanEmail,
      ...("avatarUrl" in params ? { avatarUrl: params.avatarUrl } : {}),
      ...(typeof params.displayName === "string"
        ? { displayName: params.displayName }
        : {}),
    });
    return;
  }
  if ("avatarUrl" in params) {
    await query(
      `UPDATE virtual_users SET avatar_url = $1 WHERE LOWER(email) = $2`,
      [params.avatarUrl ?? null, cleanEmail]
    );
  }
  if (typeof params.displayName === "string") {
    await query(
      `UPDATE virtual_users SET display_name = $1 WHERE LOWER(email) = $2`,
      [params.displayName, cleanEmail]
    );
  }
}

async function applyProfileMetaToLinkedAccounts(
  req: NextRequest,
  primarySession: { email: string; provider?: string },
  meta: { avatarUrl?: string | null; displayName?: string }
): Promise<number> {
  const tokens = readAccountTokensCookie(req);
  const targets = new Map<string, string | undefined>();
  targets.set(primarySession.email.toLowerCase(), primarySession.provider);

  for (const [emailKey, token] of Object.entries(tokens)) {
    const cleanEmail = emailKey.trim().toLowerCase();
    if (!cleanEmail || targets.has(cleanEmail)) continue;
    try {
      const dec = verifyAuthToken(token);
      targets.set(cleanEmail, dec.provider);
    } catch {
      // Ignore expired or invalid linked account tokens
    }
  }

  for (const [targetEmail, provider] of targets.entries()) {
    await applyProfileMetaForAccount({
      email: targetEmail,
      provider,
      ...meta,
    });
  }
  return targets.size;
}

export async function GET(req: NextRequest) {
  const session = getSessionFromRequest(req);
  if (!session) {
    return NextResponse.json(
      { ok: false, error: "Authentication required." },
      { status: 401 }
    );
  }

  let displayName =
    session.displayName || session.email.split("@")[0] || "User";
  let avatarUrl: string | null = session.avatarUrl || null;
  let quotaMb = session.provider === "stalwart" ? 5120 : 15360;
  let createdAt: string | null = null;
  let domainName = session.email.split("@")[1] || "";
  let labelsCount = 0;
  let scheduledCount = 0;

  if (session.provider !== "stalwart") {
    const oauthMeta = await getStoredGoogleOAuthAccount(session.email).catch(
      () => null
    );
    if (oauthMeta) {
      if (oauthMeta.avatarUrl !== undefined) avatarUrl = oauthMeta.avatarUrl;
      if (oauthMeta.displayName) displayName = oauthMeta.displayName;
    }
  }

  if (isDatabaseConfigured() && session.provider === "stalwart") {
    try {
      await ensureAvatarColumn();
      const [uRes, lRes, sRes] = await Promise.all([
        query<{
          display_name: string | null;
          avatar_url: string | null;
          domain_logo_url: string | null;
          quota_mb: number;
          created_at: string;
          domain_name: string;
        }>(
          `SELECT u.display_name, u.avatar_url, d.logo_url AS domain_logo_url, u.quota_mb, u.created_at, d.name AS domain_name
           FROM virtual_users u
           JOIN virtual_domains d ON d.id = u.domain_id
           WHERE LOWER(u.email) = $1
           LIMIT 1`,
          [session.email.toLowerCase()]
        ),
        query<{ count: string }>(
          `SELECT COUNT(*)::text AS count FROM user_labels WHERE user_email = $1`,
          [session.email]
        ).catch(() => ({ rows: [{ count: "0" }] })),
        query<{ count: string }>(
          `SELECT COUNT(*)::text AS count FROM scheduled_emails WHERE user_email = $1 AND status = 'pending'`,
          [session.email]
        ).catch(() => ({ rows: [{ count: "0" }] })),
      ]);

      if (uRes.rows[0]) {
        displayName = uRes.rows[0].display_name || displayName;
        avatarUrl = uRes.rows[0].avatar_url || uRes.rows[0].domain_logo_url || null;
        quotaMb = uRes.rows[0].quota_mb || 5120;
        createdAt = uRes.rows[0].created_at;
        domainName = uRes.rows[0].domain_name || domainName;
      }
      labelsCount = Number(lRes.rows[0]?.count || 0);
      scheduledCount = Number(sRes.rows[0]?.count || 0);
    } catch {
      // Non-fatal fallback
    }
  }

  let usedMb = 0;
  try {
    const creds = await resolveSessionMailCreds(session);
    if (creds.pass || creds.accessToken) {
      const quota = await fetchImapQuota({
        host: creds.imapHost,
        port: creds.imapPort,
        secure: creds.imapSecure,
        user: creds.user,
        pass: creds.pass,
        accessToken: creds.accessToken,
      }).catch(() => null);
      if (quota) {
        usedMb = Number((quota.usedBytes / (1024 * 1024)).toFixed(2));
        if (session.provider !== "stalwart" && quota.limitBytes > 0) {
          quotaMb = Math.round(quota.limitBytes / (1024 * 1024));
        }
      }
    }
  } catch {
    // Non-fatal
  }

  return NextResponse.json({
    ok: true,
    profile: {
      email: session.email,
      role: session.role,
      displayName,
      avatarUrl,
      quotaMb,
      usedMb,
      domainName,
      createdAt,
      labelsCount,
      scheduledCount,
    },
  });
}

export async function PATCH(req: NextRequest) {
  const session = getSessionFromRequest(req);
  if (!session) {
    return NextResponse.json(
      { ok: false, error: "Authentication required." },
      { status: 401 }
    );
  }
  if (!isDatabaseConfigured()) {
    return NextResponse.json(
      { ok: false, error: "DATABASE_URL is not configured." },
      { status: 503 }
    );
  }

  try {
    await ensureAvatarColumn();
    const body = await req.json();
    const applyToAllLinked = body.applyToAllLinked === true;

    if (body.syncCurrentToAll === true) {
      let currentAvatarUrl: string | null = session.avatarUrl || null;
      let currentDisplayName =
        session.displayName || session.email.split("@")[0] || "User";

      if (session.provider !== "stalwart") {
        const oauthMeta = await getStoredGoogleOAuthAccount(session.email).catch(
          () => null
        );
        if (oauthMeta) {
          if (oauthMeta.avatarUrl !== undefined) currentAvatarUrl = oauthMeta.avatarUrl;
          if (oauthMeta.displayName) currentDisplayName = oauthMeta.displayName;
        }
      } else {
        const uRes = await query<{
          display_name: string | null;
          avatar_url: string | null;
        }>(
          `SELECT display_name, avatar_url FROM virtual_users WHERE LOWER(email) = $1 LIMIT 1`,
          [session.email.toLowerCase()]
        );
        if (uRes.rows[0]) {
          currentDisplayName = uRes.rows[0].display_name || currentDisplayName;
          currentAvatarUrl = uRes.rows[0].avatar_url || null;
        }
      }

      const syncedCount = await applyProfileMetaToLinkedAccounts(req, session, {
        avatarUrl: currentAvatarUrl,
        displayName: currentDisplayName,
      });
      return NextResponse.json({ ok: true, syncedCount });
    }

    if ("avatarUrl" in body) {
      const rawAvatar = body.avatarUrl;
      if (rawAvatar === null || rawAvatar === "") {
        const syncedCount = applyToAllLinked
          ? await applyProfileMetaToLinkedAccounts(req, session, { avatarUrl: null })
          : (await applyProfileMetaForAccount({
              email: session.email,
              provider: session.provider,
              avatarUrl: null,
            }),
            1);
        return NextResponse.json({ ok: true, avatarUrl: null, syncedCount });
      }
      if (typeof rawAvatar !== "string") {
        return NextResponse.json(
          { ok: false, error: "Invalid profile image format." },
          { status: 400 }
        );
      }
      const imgCheck = validateImageDataUrl(rawAvatar, 550 * 1024);
      if (!imgCheck.ok) {
        return NextResponse.json(
          { ok: false, error: imgCheck.error },
          { status: 400 }
        );
      }
      const trimmed = imgCheck.url;
      const syncedCount = applyToAllLinked
        ? await applyProfileMetaToLinkedAccounts(req, session, { avatarUrl: trimmed })
        : (await applyProfileMetaForAccount({
            email: session.email,
            provider: session.provider,
            avatarUrl: trimmed,
          }),
          1);
      return NextResponse.json({ ok: true, avatarUrl: trimmed, syncedCount });
    }

    if (typeof body.displayName === "string") {
      const cleanName = body.displayName.trim().slice(0, 120);
      if (!cleanName) {
        return NextResponse.json(
          { ok: false, error: "Display name cannot be empty." },
          { status: 400 }
        );
      }
      const syncedCount = applyToAllLinked
        ? await applyProfileMetaToLinkedAccounts(req, session, { displayName: cleanName })
        : (await applyProfileMetaForAccount({
            email: session.email,
            provider: session.provider,
            displayName: cleanName,
          }),
          1);
      return NextResponse.json({ ok: true, displayName: cleanName, syncedCount });
    }

    if (typeof body.newPassword === "string") {
      const currentPassword = String(body.currentPassword || "");
      const newPassword = String(body.newPassword || "");

      if (newPassword.length < 6) {
        return NextResponse.json(
          { ok: false, error: "New password must be at least 6 characters." },
          { status: 400 }
        );
      }

      const uRes = await query<{ id: number; password: string }>(
        `SELECT id, password FROM virtual_users WHERE LOWER(email) = $1 LIMIT 1`,
        [session.email.toLowerCase()]
      );

      if (uRes.rows[0]) {
        const dbMatch = await verifyPassword(
          currentPassword,
          uRes.rows[0].password
        );
        const sessionMatch =
          Boolean(session.password) && currentPassword === session.password;
        if (!dbMatch && !sessionMatch) {
          return NextResponse.json(
            { ok: false, error: "Current password is incorrect." },
            { status: 400 }
          );
        }

        const passwordHash = await hashPassword(newPassword);
        await query(`UPDATE virtual_users SET password = $1 WHERE id = $2`, [
          passwordHash,
          uRes.rows[0].id,
        ]);
      } else if (session.password && currentPassword !== session.password) {
        return NextResponse.json(
          { ok: false, error: "Current password is incorrect." },
          { status: 400 }
        );
      }

      const sync = await updateStalwartPassword(session.email, newPassword);

      const newToken = signAuthToken({
        userId: uRes.rows[0]?.id || 0,
        email: session.email,
        role: session.role,
        encryptedPass: encryptMailSecret(newPassword),
      });

      const res = NextResponse.json({
        ok: true,
        stalwartSynced: sync.synced,
      });
      res.cookies.set("smpt_token", newToken, {
        httpOnly: true,
        sameSite: "lax",
        path: "/",
        maxAge: 60 * 60 * 24 * 7,
      });

      const tokens = readAccountTokensCookie(req);
      tokens[session.email.toLowerCase()] = newToken;
      res.cookies.set("onebox_accounts", signAccountTokensCookie(tokens), {
        httpOnly: true,
        sameSite: "lax",
        path: "/",
        maxAge: 60 * 60 * 24 * 7,
      });

      return res;
    }

    return NextResponse.json(
      { ok: false, error: "No valid update fields provided." },
      { status: 400 }
    );
  } catch (err) {
    return NextResponse.json(
      {
        ok: false,
        error:
          err instanceof Error ? err.message : "Failed to update profile.",
      },
      { status: 500 }
    );
  }
}
