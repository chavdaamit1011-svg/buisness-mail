import { NextRequest, NextResponse } from "next/server";
import { isDatabaseConfigured, query } from "@/lib/config/db";
import {
  encryptMailSecret,
  hashPassword,
  isAdminEmail,
  readAccountTokensCookie,
  signAccountTokensCookie,
  signAuthToken,
  verifyPassword,
} from "@/lib/services/auth.service";
import { verifyImapCredentials } from "@/lib/services/imap.service";
import {
  ensureSecurityTables,
  recordLoginActivity,
  verifyTotpCode,
} from "@/lib/services/totp.service";

export async function POST(req: NextRequest) {
  try {
    const { email, password, totpCode } = await req.json();
    const cleanEmail = typeof email === "string" ? email.trim().toLowerCase() : "";
    const ipAddress =
      req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
      req.headers.get("x-real-ip") ||
      "127.0.0.1";
    const userAgent = req.headers.get("user-agent") || "unknown";

    if (!cleanEmail || !password) {
      return NextResponse.json(
        { ok: false, error: "Email and password are required." },
        { status: 400 }
      );
    }

    const isGmailDomain =
      cleanEmail.endsWith("@gmail.com") || cleanEmail.endsWith("@googlemail.com");

    if (isGmailDomain) {
      const appPassword = String(password).replace(/\s+/g, "");
      const gmailVerified = await verifyImapCredentials({
        host: "imap.gmail.com",
        port: 993,
        secure: true,
        user: cleanEmail,
        pass: appPassword,
      }).catch(() => false);

      if (!gmailVerified) {
        return NextResponse.json(
          {
            ok: false,
            error:
              "Gmail login failed. Enter a valid 16-character Google App Password (with 2-Step Verification enabled) or use Sign in with Google.",
          },
          { status: 401 }
        );
      }

      const token = signAuthToken({
        userId: 0,
        email: cleanEmail,
        role: "user",
        provider: "gmail-app",
        encryptedPass: encryptMailSecret(appPassword),
      });

      const response = NextResponse.json({
        ok: true,
        user: {
          id: 0,
          email: cleanEmail,
          displayName: cleanEmail.split("@")[0],
          role: "user",
          provider: "gmail-app",
        },
      });

      response.cookies.set("smpt_token", token, {
        httpOnly: true,
        sameSite: "lax",
        path: "/",
        maxAge: 60 * 60 * 24 * 7,
      });

      const existingTokens = readAccountTokensCookie(req);
      existingTokens[cleanEmail] = token;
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

    // 1. Try verifying against live Stalwart IMAP server (mail.kalpitevolution.in:993)
    let imapVerified = false;
    try {
      imapVerified = await verifyImapCredentials({
        user: cleanEmail,
        pass: String(password),
      });
    } catch {
      imapVerified = false;
    }

    let userId = 0;
    let displayName: string | null = cleanEmail.split("@")[0];
    let role: "admin" | "owner" | "user" =
      cleanEmail.startsWith("admin@")
        ? "admin"
        : isAdminEmail(cleanEmail)
        ? "owner"
        : "user";

    // 2. Fallback / metadata lookup in PostgreSQL virtual_users if configured
    if (isDatabaseConfigured()) {
      const res = await query<{
        id: number;
        email: string;
        password: string;
        display_name: string | null;
        is_active: boolean;
        role: "admin" | "owner" | "user";
      }>(
        `SELECT id, email, password, display_name, is_active, role
         FROM virtual_users
         WHERE email = $1`,
        [cleanEmail]
      ).catch(() => null);

      if (res && res.rowCount && res.rowCount > 0) {
        const dbUser = res.rows[0];
        if (!dbUser.is_active) {
          return NextResponse.json(
            { ok: false, error: "Mailbox is disabled." },
            { status: 403 }
          );
        }
        if (!imapVerified) {
          const validDb = await verifyPassword(String(password), dbUser.password);
          if (!validDb) {
            return NextResponse.json(
              { ok: false, error: "Invalid email or password." },
              { status: 401 }
            );
          }
        }
        userId = dbUser.id;
        displayName = dbUser.display_name || displayName;
        role = isAdminEmail(cleanEmail)
          ? "owner"
          : dbUser.role === "owner"
          ? "owner"
          : dbUser.role === "admin"
          ? "admin"
          : "user";
      } else if (!imapVerified) {
        return NextResponse.json(
          { ok: false, error: "Invalid email or password." },
          { status: 401 }
        );
      } else if (imapVerified) {
        // Ensure IMAP-verified account also exists in virtual_users so session & switcher checks stay valid
        const domainName = cleanEmail.split("@")[1];
        if (domainName) {
          const domRes = await query<{ id: number }>(
            `INSERT INTO virtual_domains (name)
             VALUES ($1)
             ON CONFLICT (name) DO UPDATE SET name = EXCLUDED.name
             RETURNING id`,
            [domainName]
          ).catch(() => null);
          const domainId = domRes?.rows[0]?.id;
          if (domainId) {
            const passHash = await hashPassword(String(password));
            const insUser = await query<{ id: number }>(
              `INSERT INTO virtual_users (domain_id, email, password, display_name, quota_mb, role)
               VALUES ($1, $2, $3, $4, 5120, $5)
               ON CONFLICT (email) DO UPDATE SET email = EXCLUDED.email
               RETURNING id`,
              [domainId, cleanEmail, passHash, displayName, role]
            ).catch(() => null);
            if (insUser?.rows[0]?.id) {
              userId = insUser.rows[0].id;
            }
          }
        }
      }
    } else if (!imapVerified) {
      await recordLoginActivity({
        email: cleanEmail,
        ipAddress,
        userAgent,
        provider: "password",
        status: "failed",
      });
      return NextResponse.json(
        { ok: false, error: "Invalid email or password." },
        { status: 401 }
      );
    }

    if (isDatabaseConfigured()) {
      await ensureSecurityTables();
      const tfaRes = await query<{ secret: string; enabled: boolean }>(
        `SELECT secret, enabled FROM user_2fa WHERE LOWER(email) = $1 LIMIT 1`,
        [cleanEmail]
      ).catch(() => null);
      const tfaRow = tfaRes?.rows[0];
      if (tfaRow?.enabled) {
        const code = typeof totpCode === "string" ? totpCode.trim() : "";
        if (!code) {
          return NextResponse.json(
            {
              ok: false,
              requires2fa: true,
              error: "Two-factor authentication code is required.",
            },
            { status: 401 }
          );
        }
        if (!verifyTotpCode(tfaRow.secret, code)) {
          await recordLoginActivity({
            email: cleanEmail,
            ipAddress,
            userAgent,
            provider: "2fa",
            status: "failed",
          });
          return NextResponse.json(
            { ok: false, requires2fa: true, error: "Invalid 6-digit 2FA code." },
            { status: 401 }
          );
        }
      }
      await recordLoginActivity({
        email: cleanEmail,
        ipAddress,
        userAgent,
        provider: tfaRow?.enabled ? "password+2fa" : "password",
        status: "success",
      });
    }

    const token = signAuthToken({
      userId,
      email: cleanEmail,
      role,
      encryptedPass: encryptMailSecret(String(password)),
    });

    const response = NextResponse.json({
      ok: true,
      user: {
        id: userId,
        email: cleanEmail,
        displayName,
        role,
      },
    });

    response.cookies.set("smpt_token", token, {
      httpOnly: true,
      sameSite: "lax",
      path: "/",
      maxAge: 60 * 60 * 24 * 7,
    });

    const existingTokens = readAccountTokensCookie(req);
    existingTokens[cleanEmail] = token;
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
  } catch (err) {
    return NextResponse.json(
      {
        ok: false,
        error: err instanceof Error ? err.message : "Login failed.",
      },
      { status: 500 }
    );
  }
}
