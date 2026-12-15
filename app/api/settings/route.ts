import { NextRequest, NextResponse } from "next/server";
import { isDatabaseConfigured, query } from "@/lib/config/db";
import { getSessionFromRequest } from "@/lib/services/auth.service";

export interface UserSettingsData {
  language: string;
  pageSize: number;
  themeId: string;
  wallpaperUrl: string;
  wallpaperTextTone?: "auto" | "light" | "dark";
}

const DEFAULT_SETTINGS: UserSettingsData = {
  language: "en-US",
  pageSize: 50,
  themeId: "classic",
  wallpaperUrl: "",
  wallpaperTextTone: "auto",
};

async function ensureSettingsTables() {
  await query(`
    CREATE TABLE IF NOT EXISTS user_preferences (
      user_email VARCHAR(255) PRIMARY KEY,
      language VARCHAR(32) NOT NULL DEFAULT 'en-US',
      page_size INTEGER NOT NULL DEFAULT 25,
      theme_id VARCHAR(32) NOT NULL DEFAULT 'classic',
      wallpaper_url TEXT NOT NULL DEFAULT '',
      wallpaper_text_tone VARCHAR(16) NOT NULL DEFAULT 'auto',
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `);
  await query(
    `ALTER TABLE user_preferences ADD COLUMN IF NOT EXISTS wallpaper_text_tone VARCHAR(16) NOT NULL DEFAULT 'auto'`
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
    const [prefRes, blockRes] = await Promise.all([
      query<{
        language: string;
        page_size: number;
        theme_id: string;
        wallpaper_url: string;
        wallpaper_text_tone: string | null;
      }>(
        `SELECT language, page_size, theme_id, wallpaper_url, wallpaper_text_tone
         FROM user_preferences
         WHERE LOWER(user_email) = $1
         LIMIT 1`,
        [session.email.toLowerCase()]
      ),
      query<{ id: number; email: string; created_at: string }>(
        `SELECT DISTINCT ON (LOWER(reported_sender))
                id, reported_sender AS email, created_at
         FROM user_reports
         WHERE report_type = 'block' AND LOWER(reported_by) = $1
         ORDER BY LOWER(reported_sender), id DESC`,
        [session.email.toLowerCase()]
      ),
    ]);

    const row = prefRes.rows[0];
    const toneRaw = row?.wallpaper_text_tone;
    const wallpaperTextTone: "auto" | "light" | "dark" =
      toneRaw === "light" || toneRaw === "dark" ? toneRaw : "auto";
    const settings: UserSettingsData = row
      ? {
          language: row.language || "en-US",
          pageSize: Number(row.page_size || 50),
          themeId: row.theme_id || "classic",
          wallpaperUrl: row.wallpaper_url || "",
          wallpaperTextTone,
        }
      : DEFAULT_SETTINGS;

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
    await ensureSettingsTables();
    const body = await req.json();
    const language =
      typeof body?.language === "string" && body.language.trim()
        ? body.language.trim()
        : "en-US";
    const allowedSizes = [10, 25, 50, 100];
    const rawSize = Number(body?.pageSize || 50);
    const pageSize = allowedSizes.includes(rawSize) ? rawSize : 50;
    const themeId =
      typeof body?.themeId === "string" && body.themeId.trim()
        ? body.themeId.trim()
        : "classic";
    const wallpaperUrl =
      typeof body?.wallpaperUrl === "string" ? body.wallpaperUrl : "";
    const wallpaperTextTone: "auto" | "light" | "dark" =
      body?.wallpaperTextTone === "light" || body?.wallpaperTextTone === "dark"
        ? body.wallpaperTextTone
        : "auto";

    await query(
      `INSERT INTO user_preferences (user_email, language, page_size, theme_id, wallpaper_url, wallpaper_text_tone, updated_at)
       VALUES ($1, $2, $3, $4, $5, $6, NOW())
       ON CONFLICT (user_email) DO UPDATE SET
         language = EXCLUDED.language,
         page_size = EXCLUDED.page_size,
         theme_id = EXCLUDED.theme_id,
         wallpaper_url = EXCLUDED.wallpaper_url,
         wallpaper_text_tone = EXCLUDED.wallpaper_text_tone,
         updated_at = NOW()`,
      [session.email.toLowerCase(), language, pageSize, themeId, wallpaperUrl, wallpaperTextTone]
    );

    return NextResponse.json({
      ok: true,
      settings: { language, pageSize, themeId, wallpaperUrl, wallpaperTextTone },
    });
  } catch (err) {
    return NextResponse.json(
      {
        ok: false,
        error: err instanceof Error ? err.message : "Failed to save settings.",
      },
      { status: 500 }
    );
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
