import crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { isDatabaseConfigured, query } from "@/lib/config/db";
import { serverError } from "@/lib/config/api-error";
import {
  checkAuthBackoff,
  clearAuthFailures,
  enforceRateLimit,
  recordAuthFailure,
} from "@/lib/config/rate-limit";
import { parseJsonObject, validateLoginInput } from "@/lib/validation/schemas";
import {
  encryptMailSecret,
  hashPassword,
  isAdminEmail,
  type MailAccountProvider,
  readAccountTokensCookie,
  signAccountTokensCookie,
  signAuthToken,
  verifyPassword,
} from "@/lib/services/auth.service";
import { verifyImapCredentials } from "@/lib/services/imap.service";
import {
  ensureSecurityTables,
  getClientIp,
  parseDeviceLabel,
  recordLoginActivity,
  upsertDeviceSession,
} from "@/lib/services/totp.service";

export async function POST(req: NextRequest) {
  try {
    const ipLimitRes = await enforceRateLimit(req, "auth", "login");
    if (ipLimitRes) return ipLimitRes;

    const parsedBody = await parseJsonObject(req);
    if (!parsedBody.ok) return parsedBody.response;
    const validated = validateLoginInput(parsedBody.data);
    if (!validated.ok) return validated.response;

    const {
      email: cleanEmail,
      password,
      providerHint,
      customImapHost,
      customImapPort,
      customSmtpHost,
      customSmtpPort,
    } = validated.data;
    const ipAddress = getClientIp(req);
    const userAgent = req.headers.get("user-agent") || "unknown";

    const rateKey = cleanEmail;
    const backoff = await checkAuthBackoff(rateKey);
    if (!backoff.allowed) {
      return NextResponse.json(
        {
          ok: false,
          error: `Too many failed login attempts. Try again in ${backoff.retryAfterSeconds} second(s).`,
        },
        {
          status: 429,
          headers: { "Retry-After": String(backoff.retryAfterSeconds) },
        }
      );
    }

    const domainPart = cleanEmail.split("@")[1] || "";
    const detectedProvider: MailAccountProvider =
      providerHint && providerHint !== "auto"
        ? (providerHint as MailAccountProvider)
        : domainPart === "gmail.com" || domainPart === "googlemail.com"
        ? "gmail-app"
        : domainPart.startsWith("yahoo.") ||
          domainPart === "ymail.com" ||
          domainPart === "rocketmail.com"
        ? "yahoo-app"
        : domainPart.startsWith("zoho.") || domainPart.startsWith("zohomail.")
        ? "zoho-app"
        : domainPart.startsWith("outlook.") ||
          domainPart.startsWith("hotmail.") ||
          domainPart.startsWith("live.") ||
          domainPart === "msn.com"
        ? "outlook-app"
        : "stalwart";

    if (detectedProvider !== "stalwart") {
      const cleanPass =
        detectedProvider === "gmail-app"
          ? String(password).replace(/\s+/g, "")
          : String(password);

      let imapHost = "";
      let imapPort = 993;
      let smtpHost = "";
      let smtpPort = 465;

      if (detectedProvider === "gmail-app") {
        imapHost = "imap.gmail.com";
        smtpHost = "smtp.gmail.com";
      } else if (detectedProvider === "yahoo-app") {
        imapHost = "imap.mail.yahoo.com";
        smtpHost = "smtp.mail.yahoo.com";
      } else if (detectedProvider === "zoho-app") {
        const isIn = cleanEmail.endsWith(".in");
        imapHost = isIn ? "imap.zoho.in" : "imap.zoho.com";
        smtpHost = isIn ? "smtp.zoho.in" : "smtp.zoho.com";
      } else if (detectedProvider === "outlook-app") {
        imapHost = "outlook.office365.com";
        smtpHost = "smtp.office365.com";
        smtpPort = 587;
      } else if (detectedProvider === "custom-imap") {
        imapHost = String(customImapHost || "").trim();
        imapPort = Number(customImapPort || 993);
        smtpHost = String(customSmtpHost || imapHost).trim();
        smtpPort = Number(customSmtpPort || 465);
        if (!imapHost) {
          return NextResponse.json(
            { ok: false, error: "IMAP host is required for Custom IMAP login." },
            { status: 400 }
          );
        }
      }

      let verified = await verifyImapCredentials({
        host: imapHost,
        port: imapPort,
        secure: imapPort === 993,
        user: cleanEmail,
        pass: cleanPass,
      }).catch(() => false);

      // Zoho region fallback (.in <-> .com)
      if (!verified && detectedProvider === "zoho-app") {
        const altImap = imapHost === "imap.zoho.in" ? "imap.zoho.com" : "imap.zoho.in";
        const altSmtp = smtpHost === "smtp.zoho.in" ? "smtp.zoho.com" : "smtp.zoho.in";
        verified = await verifyImapCredentials({
          host: altImap,
          port: 993,
          secure: true,
          user: cleanEmail,
          pass: cleanPass,
        }).catch(() => false);
        if (verified) {
          imapHost = altImap;
          smtpHost = altSmtp;
        }
      }

      if (!verified) {
        const helpMap: Record<string, string> = {
          "gmail-app":
            "Gmail login failed. Enter a valid 16-character Google App Password or use Sign in with Google.",
          "yahoo-app":
            "Yahoo login failed. Generate a Yahoo App Password in Yahoo Account Security and use it here.",
          "zoho-app":
            "Zoho login failed. Enable IMAP access in Zoho Mail Settings and use an App-Specific Password if 2FA is enabled.",
          "outlook-app":
            "Outlook login failed. Note that Microsoft personal accounts may require an App Password with IMAP enabled.",
          "custom-imap":
            "Custom IMAP login failed. Verify your IMAP host, port, email, and password.",
        };
        await recordAuthFailure(rateKey);
        return NextResponse.json(
          { ok: false, error: helpMap[detectedProvider] || "Login failed." },
          { status: 401 }
        );
      }

      await clearAuthFailures(rateKey);
      const sid = crypto.randomUUID();
      await Promise.all([
        recordLoginActivity({
          email: cleanEmail,
          ipAddress,
          userAgent,
          provider: detectedProvider,
          status: "success",
        }),
        upsertDeviceSession({
          sessionId: sid,
          email: cleanEmail,
          ipAddress,
          userAgent,
          provider: detectedProvider,
        }),
      ]);

      const token = signAuthToken({
        userId: 0,
        email: cleanEmail,
        role: "user",
        sid,
        provider: detectedProvider,
        ...(detectedProvider === "zoho-app" || detectedProvider === "custom-imap"
          ? {
              customImapHost: imapHost,
              customImapPort: imapPort,
              customSmtpHost: smtpHost,
              customSmtpPort: smtpPort,
            }
          : {}),
        encryptedPass: encryptMailSecret(cleanPass),
      });

      const response = NextResponse.json({
        ok: true,
        token,
        user: {
          id: 0,
          email: cleanEmail,
          displayName: cleanEmail.split("@")[0],
          role: "user",
          provider: detectedProvider,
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
            await recordAuthFailure(rateKey);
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
        await recordAuthFailure(rateKey);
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
      await recordAuthFailure(rateKey);
      return NextResponse.json(
        { ok: false, error: "Invalid email or password." },
        { status: 401 }
      );
    }

    await clearAuthFailures(rateKey);
    const sid = crypto.randomUUID();
    const token = signAuthToken({
      userId,
      email: cleanEmail,
      role,
      sid,
      encryptedPass: encryptMailSecret(String(password)),
    });

    const existingTokens = readAccountTokensCookie(req);
    const alreadySignedInHere = Boolean(existingTokens[cleanEmail]);

    if (isDatabaseConfigured()) {
      await ensureSecurityTables();

      // If this account already has an active session on another device/browser,
      // require Gmail-style number-matching approval from that signed-in device.
      if (!alreadySignedInHere) {
        const activeOtherRes = await query<{ session_id: string }>(
          `SELECT session_id
           FROM user_sessions
           WHERE LOWER(email) = $1 AND revoked = FALSE
           LIMIT 1`,
          [cleanEmail]
        ).catch(() => null);

        if (activeOtherRes?.rows?.[0]) {
          const targetNum = crypto.randomInt(10, 99);
          const pool = new Set<number>([targetNum]);
          while (pool.size < 3) {
            pool.add(crypto.randomInt(10, 99));
          }
          const options = Array.from(pool).sort(() => crypto.randomInt(0, 3) - 1);
          const challengeId = crypto.randomUUID();
          const newDeviceLabel = parseDeviceLabel(userAgent);

          await query(
            `INSERT INTO login_approval_challenges (
               challenge_id, email, target_number, options_json, status,
               new_device_label, new_ip, new_user_agent, new_provider, payload_token, expires_at
             )
             VALUES ($1, $2, $3, $4::jsonb, 'pending', $5, $6, $7, 'stalwart', $8, NOW() + INTERVAL '3 minutes')`,
            [
              challengeId,
              cleanEmail,
              targetNum,
              JSON.stringify(options),
              newDeviceLabel,
              ipAddress.slice(0, 120),
              userAgent.slice(0, 300),
              token,
            ]
          );

          return NextResponse.json({
            ok: true,
            requiresDeviceApproval: true,
            challengeId,
            verificationNumber: targetNum,
            email: cleanEmail,
            deviceLabel: newDeviceLabel,
          });
        }
      }

      await Promise.all([
        recordLoginActivity({
          email: cleanEmail,
          ipAddress,
          userAgent,
          provider: "stalwart",
          status: "success",
        }),
        upsertDeviceSession({
          sessionId: sid,
          email: cleanEmail,
          ipAddress,
          userAgent,
          provider: "stalwart",
        }),
      ]);
    }

    const response = NextResponse.json({
      ok: true,
      token,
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
    return serverError("auth/login:POST", err, "Login failed. Please try again.");
  }
}
