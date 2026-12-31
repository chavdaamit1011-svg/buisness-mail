import { NextRequest, NextResponse } from "next/server";
import { isDatabaseConfigured, query } from "@/lib/config/db";
import { cacheDel, cacheGet, cacheSet } from "@/lib/config/cache";
import { serverError } from "@/lib/config/api-error";
import { enforceRateLimit } from "@/lib/config/rate-limit";
import { validateImageDataUrl } from "@/lib/validation/upload-safety";
import { getSessionFromRequest } from "@/lib/services/auth.service";
import {
  assertEmail,
  assertEnum,
  parseJsonObject,
  validationError,
} from "@/lib/validation/schemas";

export interface SignatureItem {
  id: string;
  name: string;
  content: string;
  imageUrl?: string;
  isDefaultNew?: boolean;
  isDefaultReply?: boolean;
}

export interface CannedResponseItem {
  id: string;
  title: string;
  body: string;
}

export interface MailRuleItem {
  id: string;
  name: string;
  field: "from" | "subject" | "body";
  contains: string;
  action: "label" | "star" | "mark_read" | "archive" | "trash";
  labelId?: string;
  enabled: boolean;
}

export interface AutoExpiryRuleItem {
  id: string;
  name: string;
  keywords: string[];
  expireAfterHours: number;
  action: "trash" | "delete";
  scope: "onebox" | "all";
  enabled: boolean;
}

const DEFAULT_AUTO_EXPIRY_RULES: AutoExpiryRuleItem[] = [
  {
    id: "otp-24h",
    name: "OTP & Verification Codes",
    keywords: ["otp", "verification code", "one-time password", "security code", "2fa code"],
    expireAfterHours: 24,
    action: "trash",
    scope: "onebox",
    enabled: true,
  },
  {
    id: "promo-7d",
    name: "Promotions & Newsletters",
    keywords: ["unsubscribe", "discount", "% off", "promo code", "newsletter", "limited time offer"],
    expireAfterHours: 168,
    action: "trash",
    scope: "onebox",
    enabled: true,
  },
  {
    id: "alerts-30d",
    name: "Delivery & Bank Alerts",
    keywords: ["out for delivery", "dispatched", "order delivered", "debited", "credited", "transaction alert"],
    expireAfterHours: 720,
    action: "trash",
    scope: "onebox",
    enabled: true,
  },
];

export interface UserSettingsData {
  language: string;
  pageSize: number;
  themeId: string;
  wallpaperUrl: string;
  wallpaperTextTone?: "auto" | "light" | "dark";
  undoSendSeconds?: number;
  autoAdvance?: boolean;
  density?: "comfortable" | "cozy" | "compact";
  blockExternalImages?: boolean;
  darkMode?: boolean;
  signatures?: SignatureItem[];
  cannedResponses?: CannedResponseItem[];
  vacationResponder?: {
    enabled: boolean;
    subject: string;
    message: string;
    startDate?: string;
    endDate?: string;
  };
  autoForwarding?: {
    enabled: boolean;
    forwardTo: string;
    keepCopy: boolean;
  };
  mailRules?: MailRuleItem[];
  safeSenders?: string[];
  autoCleanEnabled?: boolean;
  autoExpiryRules?: AutoExpiryRuleItem[];
  smtpRelay?: {
    host: string;
    port: number;
    security: "STARTTLS" | "SSL/TLS" | "NONE";
    senderDomain: string;
  };
}

const DEFAULT_SETTINGS: UserSettingsData = {
  language: "en-US",
  pageSize: 50,
  themeId: "classic",
  wallpaperUrl: "",
  wallpaperTextTone: "auto",
  undoSendSeconds: 5,
  autoAdvance: true,
  density: "comfortable",
  blockExternalImages: false,
  darkMode: false,
  signatures: [],
  cannedResponses: [],
  vacationResponder: { enabled: false, subject: "Out of Office", message: "" },
  autoForwarding: { enabled: false, forwardTo: "", keepCopy: true },
  mailRules: [],
  safeSenders: [],
  autoCleanEnabled: true,
  autoExpiryRules: DEFAULT_AUTO_EXPIRY_RULES,
};

async function ensureSettingsTables() {
  await query(`
    CREATE TABLE IF NOT EXISTS user_preferences (
      user_email VARCHAR(255) PRIMARY KEY,
      language VARCHAR(32) NOT NULL DEFAULT 'en-US',
      page_size INTEGER NOT NULL DEFAULT 50,
      theme_id VARCHAR(32) NOT NULL DEFAULT 'classic',
      wallpaper_url TEXT NOT NULL DEFAULT '',
      wallpaper_text_tone VARCHAR(16) NOT NULL DEFAULT 'auto',
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `);
  await query(
    `ALTER TABLE user_preferences ALTER COLUMN page_size SET DEFAULT 50`
  ).catch(() => null);
  await query(
    `ALTER TABLE user_preferences ADD COLUMN IF NOT EXISTS page_size_migrated BOOLEAN NOT NULL DEFAULT FALSE`
  ).catch(() => null);
  await query(
    `UPDATE user_preferences SET page_size = 50, page_size_migrated = TRUE WHERE page_size_migrated = FALSE AND page_size = 25`
  ).catch(() => null);
  await query(
    `UPDATE user_preferences SET page_size_migrated = TRUE WHERE page_size_migrated = FALSE`
  ).catch(() => null);
  await query(
    `ALTER TABLE user_preferences ADD COLUMN IF NOT EXISTS wallpaper_text_tone VARCHAR(16) NOT NULL DEFAULT 'auto'`
  ).catch(() => null);
  await query(
    `ALTER TABLE user_preferences ADD COLUMN IF NOT EXISTS extra_json JSONB NOT NULL DEFAULT '{}'::jsonb`
  ).catch(() => null);
  await query(`
    CREATE TABLE IF NOT EXISTS user_reports (
      id SERIAL PRIMARY KEY,
      report_type VARCHAR(32) NOT NULL,
      reported_by VARCHAR(255) NOT NULL,
      reported_sender VARCHAR(255) NOT NULL,
      subject TEXT,
      snippet TEXT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `);
}

export async function GET(req: NextRequest) {
  const session = getSessionFromRequest(req);
  if (!session) {
    return NextResponse.json({
      ok: true,
      settings: DEFAULT_SETTINGS,
      blockedAddresses: [],
    });
  }

  if (!isDatabaseConfigured()) {
    return NextResponse.json({
      ok: true,
      settings: DEFAULT_SETTINGS,
      blockedAddresses: [],
    });
  }

  try {
    await ensureSettingsTables();
    const userKey = session.email.toLowerCase();
    const prefsCacheKey = `cache:prefs:${userKey}`;
    const cachedPrefs = await cacheGet<UserSettingsData>(prefsCacheKey);

    const [prefRes, blockRes] = await Promise.all([
      cachedPrefs
        ? Promise.resolve(null)
        : query<{
            language: string;
            page_size: number;
            theme_id: string;
            wallpaper_url: string;
            wallpaper_text_tone: string | null;
            extra_json: Partial<UserSettingsData> | null;
          }>(
            `SELECT language, page_size, theme_id, wallpaper_url, wallpaper_text_tone, extra_json
             FROM user_preferences
             WHERE LOWER(user_email) = $1
             LIMIT 1`,
            [userKey]
          ),
      query<{ id: number; email: string; created_at: string }>(
        `SELECT DISTINCT ON (LOWER(reported_sender))
                id, reported_sender AS email, created_at
         FROM user_reports
         WHERE report_type = 'block' AND LOWER(reported_by) = $1
         ORDER BY LOWER(reported_sender), id DESC`,
        [userKey]
      ),
    ]);

    let settings: UserSettingsData;
    if (cachedPrefs) {
      settings = cachedPrefs;
    } else {
      const row = prefRes?.rows[0];
      const toneRaw = row?.wallpaper_text_tone;
      const wallpaperTextTone: "auto" | "light" | "dark" =
        toneRaw === "light" || toneRaw === "dark" ? toneRaw : "auto";
      const extra = row?.extra_json && typeof row.extra_json === "object" ? row.extra_json : {};
      settings = row
        ? {
            ...DEFAULT_SETTINGS,
            ...extra,
            language: row.language || "en-US",
            pageSize: Number(row.page_size || 50),
            themeId: row.theme_id || "classic",
            wallpaperUrl: row.wallpaper_url || "",
            wallpaperTextTone,
          }
        : DEFAULT_SETTINGS;
      await cacheSet(prefsCacheKey, settings, 120);
    }

    return NextResponse.json({
      ok: true,
      settings,
      blockedAddresses: blockRes.rows,
    });
  } catch (err) {
    return NextResponse.json(
      {
        ok: false,
        error: err instanceof Error ? err.message : "Failed to load settings.",
      },
      { status: 500 }
    );
  }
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
    return NextResponse.json({ ok: true });
  }

  try {
    const limitRes = await enforceRateLimit(req, "api", "settings");
    if (limitRes) return limitRes;

    await ensureSettingsTables();
    const parsedBody = await parseJsonObject(req);
    if (!parsedBody.ok) return parsedBody.response;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const body = parsedBody.data as Record<string, any>;

    const allowedSizes = [10, 25, 50, 100];
    if (body.pageSize !== undefined && !allowedSizes.includes(Number(body.pageSize))) {
      return validationError("pageSize must be 10, 25, 50, or 100.");
    }
    const allowedUndo = [0, 5, 10, 20, 30];
    if (
      body.undoSendSeconds !== undefined &&
      !allowedUndo.includes(Number(body.undoSendSeconds))
    ) {
      return validationError("undoSendSeconds must be 0, 5, 10, 20, or 30.");
    }
    try {
      assertEnum(body.density, "density", ["comfortable", "cozy", "compact"] as const);
      assertEnum(body.wallpaperTextTone, "wallpaperTextTone", [
        "auto",
        "light",
        "dark",
      ] as const);
      const fwd = body.autoForwarding as Record<string, unknown> | undefined;
      if (fwd?.enabled && fwd?.forwardTo) {
        assertEmail(fwd.forwardTo, "autoForwarding.forwardTo", true);
      }
    } catch (err) {
      return validationError(
        err instanceof Error ? err.message : "Invalid settings value."
      );
    }

    const language =
      typeof body?.language === "string" && body.language.trim()
        ? body.language.trim()
        : "en-US";
    const rawSize = Number(body?.pageSize || 50);
    const pageSize = allowedSizes.includes(rawSize) ? rawSize : 50;
    const themeId =
      typeof body?.themeId === "string" && body.themeId.trim()
        ? body.themeId.trim()
        : "classic";
    const wallpaperUrl =
      typeof body?.wallpaperUrl === "string" ? body.wallpaperUrl : "";
    if (wallpaperUrl.startsWith("data:")) {
      const wpCheck = validateImageDataUrl(wallpaperUrl, 2 * 1024 * 1024);
      if (!wpCheck.ok) {
        return validationError(wpCheck.error);
      }
    }
    if (Array.isArray(body?.signatures)) {
      for (const sig of body.signatures) {
        if (sig && typeof sig === "object" && typeof (sig as { imageUrl?: unknown }).imageUrl === "string") {
          const sigImg = String((sig as { imageUrl: string }).imageUrl).trim();
          if (sigImg) {
            const sigCheck = validateImageDataUrl(sigImg, 1024 * 1024);
            if (!sigCheck.ok) {
              return validationError(sigCheck.error);
            }
          }
        }
      }
    }
    const wallpaperTextTone: "auto" | "light" | "dark" =
      body?.wallpaperTextTone === "light" || body?.wallpaperTextTone === "dark"
        ? body.wallpaperTextTone
        : "auto";

    const extraJson = {
      undoSendSeconds: [0, 5, 10, 20, 30].includes(Number(body?.undoSendSeconds))
        ? Number(body.undoSendSeconds)
        : 5,
      autoAdvance: typeof body?.autoAdvance === "boolean" ? body.autoAdvance : true,
      density:
        body?.density === "compact" || body?.density === "cozy"
          ? body.density
          : "comfortable",
      blockExternalImages: Boolean(body?.blockExternalImages),
      darkMode: Boolean(body?.darkMode),
      signatures: Array.isArray(body?.signatures) ? body.signatures.slice(0, 20) : [],
      cannedResponses: Array.isArray(body?.cannedResponses)
        ? body.cannedResponses.slice(0, 30)
        : [],
      vacationResponder:
        body?.vacationResponder && typeof body.vacationResponder === "object"
          ? body.vacationResponder
          : DEFAULT_SETTINGS.vacationResponder,
      autoForwarding:
        body?.autoForwarding && typeof body.autoForwarding === "object"
          ? body.autoForwarding
          : DEFAULT_SETTINGS.autoForwarding,
      mailRules: Array.isArray(body?.mailRules) ? body.mailRules.slice(0, 50) : [],
      safeSenders: Array.isArray(body?.safeSenders)
        ? body.safeSenders
            .map((s: unknown) => String(s || "").trim().toLowerCase())
            .filter(Boolean)
            .slice(0, 200)
        : [],
      autoCleanEnabled:
        typeof body?.autoCleanEnabled === "boolean"
          ? body.autoCleanEnabled
          : true,
      autoExpiryRules: Array.isArray(body?.autoExpiryRules)
        ? body.autoExpiryRules.slice(0, 30)
        : DEFAULT_AUTO_EXPIRY_RULES,
      smtpRelay:
        body?.smtpRelay && typeof body.smtpRelay === "object"
          ? {
              host: String(body.smtpRelay.host || "").trim(),
              port: Number(body.smtpRelay.port) || 587,
              security:
                body.smtpRelay.security === "SSL/TLS" ||
                body.smtpRelay.security === "NONE"
                  ? body.smtpRelay.security
                  : "STARTTLS",
              senderDomain: String(body.smtpRelay.senderDomain || "").trim(),
            }
          : undefined,
    };

    await query(
      `INSERT INTO user_preferences (user_email, language, page_size, theme_id, wallpaper_url, wallpaper_text_tone, extra_json, updated_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb, NOW())
       ON CONFLICT (user_email) DO UPDATE SET
         language = EXCLUDED.language,
         page_size = EXCLUDED.page_size,
         theme_id = EXCLUDED.theme_id,
         wallpaper_url = EXCLUDED.wallpaper_url,
         wallpaper_text_tone = EXCLUDED.wallpaper_text_tone,
         extra_json = EXCLUDED.extra_json,
         updated_at = NOW()`,
      [
        session.email.toLowerCase(),
        language,
        pageSize,
        themeId,
        wallpaperUrl,
        wallpaperTextTone,
        JSON.stringify(extraJson),
      ]
    );

    await cacheDel(`cache:prefs:${session.email.toLowerCase()}`);

    return NextResponse.json({
      ok: true,
      settings: {
        language,
        pageSize,
        themeId,
        wallpaperUrl,
        wallpaperTextTone,
        ...extraJson,
      },
    });
  } catch (err) {
    return serverError("settings:PATCH", err, "Failed to save settings.");
  }
}

export async function POST(req: NextRequest) {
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
    await ensureSettingsTables();
    const { email } = await req.json();
    const cleanEmail = typeof email === "string" ? email.trim().toLowerCase() : "";
    if (!cleanEmail || !cleanEmail.includes("@")) {
      return NextResponse.json(
        { ok: false, error: "Valid email address is required." },
        { status: 400 }
      );
    }

    const res = await query<{ id: number; email: string; created_at: string }>(
      `INSERT INTO user_reports (report_type, reported_by, reported_sender, subject, snippet)
       VALUES ('block', $1, $2, 'Blocked from Settings', '')
       RETURNING id, reported_sender AS email, created_at`,
      [session.email.toLowerCase(), cleanEmail]
    );

    return NextResponse.json({ ok: true, blocked: res.rows[0] }, { status: 201 });
  } catch (err) {
    return NextResponse.json(
      {
        ok: false,
        error: err instanceof Error ? err.message : "Failed to block address.",
      },
      { status: 500 }
    );
  }
}

export async function DELETE(req: NextRequest) {
  const session = getSessionFromRequest(req);
  if (!session) {
    return NextResponse.json(
      { ok: false, error: "Authentication required." },
      { status: 401 }
    );
  }
  if (!isDatabaseConfigured()) {
    return NextResponse.json({ ok: true });
  }

  try {
    await ensureSettingsTables();
    const { email } = await req.json();
    const cleanEmail = typeof email === "string" ? email.trim().toLowerCase() : "";
    if (!cleanEmail) {
      return NextResponse.json(
        { ok: false, error: "Email is required." },
        { status: 400 }
      );
    }

    await query(
      `DELETE FROM user_reports
       WHERE report_type = 'block'
         AND LOWER(reported_by) = $1
         AND LOWER(reported_sender) = $2`,
      [session.email.toLowerCase(), cleanEmail]
    );

    return NextResponse.json({ ok: true });
  } catch (err) {
    return NextResponse.json(
      {
        ok: false,
        error: err instanceof Error ? err.message : "Failed to unblock address.",
      },
      { status: 500 }
    );
  }
}
