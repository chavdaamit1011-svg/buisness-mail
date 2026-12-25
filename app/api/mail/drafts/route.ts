import { NextRequest, NextResponse } from "next/server";
import { isDatabaseConfigured, query } from "@/lib/config/db";
import { requireApiSession } from "@/lib/services/api-key.service";

async function ensureDraftsTable() {
  await query(`
    CREATE TABLE IF NOT EXISTS email_drafts (
      id VARCHAR(120) PRIMARY KEY,
      user_email VARCHAR(255) NOT NULL,
      from_email VARCHAR(255) NOT NULL DEFAULT '',
      to_email TEXT NOT NULL DEFAULT '',
      cc_email TEXT NOT NULL DEFAULT '',
      bcc_email TEXT NOT NULL DEFAULT '',
      subject TEXT NOT NULL DEFAULT '',
      body TEXT NOT NULL DEFAULT '',
      html TEXT NOT NULL DEFAULT '',
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `);
  await query(`
    CREATE INDEX IF NOT EXISTS idx_email_drafts_user_updated
    ON email_drafts (user_email, updated_at DESC)
  `);
  await query(`
    ALTER TABLE email_drafts
    ADD COLUMN IF NOT EXISTS folder VARCHAR(32) NOT NULL DEFAULT 'drafts'
  `);
}

export async function GET(req: NextRequest) {
  const auth = await requireApiSession(req, "mail_drafts");
  if (!auth.ok) {
    if (!req.headers.get("x-api-key") && !req.headers.get("authorization")) {
      return NextResponse.json({ ok: true, drafts: [] });
    }
    return auth.response;
  }
  const session = auth.session;
  if (!isDatabaseConfigured()) {
    return NextResponse.json({ ok: true, drafts: [] });
  }

  try {
    await ensureDraftsTable();
    const res = await query<{
      id: string;
      from_email: string;
      to_email: string;
      cc_email: string;
      bcc_email: string;
      subject: string;
      body: string;
      html: string;
      folder: string;
      updated_at: string;
    }>(
      `SELECT id, from_email, to_email, cc_email, bcc_email, subject, body, html, folder, updated_at
       FROM email_drafts
       WHERE LOWER(user_email) = LOWER($1)
       ORDER BY updated_at DESC
       LIMIT 100`,
      [session.email]
    );
    return NextResponse.json({ ok: true, drafts: res.rows });
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : "Failed to load drafts" },
      { status: 500 }
    );
  }
}

export async function PUT(req: NextRequest) {
  const auth = await requireApiSession(req, "mail_drafts");
  if (!auth.ok) return auth.response;
  const session = auth.session;
  if (!isDatabaseConfigured()) {
    return NextResponse.json({ ok: true, stored: "memory" });
  }

  try {
    const body = await req.json();
    const id = String(body?.id || "").trim();
    if (!id) {
      return NextResponse.json({ ok: false, error: "Draft id is required" }, { status: 400 });
    }
    await ensureDraftsTable();
    await query(
      `INSERT INTO email_drafts (id, user_email, from_email, to_email, cc_email, bcc_email, subject, body, html, updated_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, NOW())
       ON CONFLICT (id) DO UPDATE SET
         from_email = EXCLUDED.from_email,
         to_email = EXCLUDED.to_email,
         cc_email = EXCLUDED.cc_email,
         bcc_email = EXCLUDED.bcc_email,
         subject = EXCLUDED.subject,
         body = EXCLUDED.body,
         html = EXCLUDED.html,
         updated_at = NOW()
       WHERE LOWER(email_drafts.user_email) = LOWER($2)`,
      [
        id,
        session.email,
        String(body?.from || session.email || ""),
        String(body?.to || ""),
        String(body?.cc || ""),
        String(body?.bcc || ""),
        String(body?.subject || ""),
        String(body?.body || ""),
        String(body?.html || ""),
      ]
    );
    return NextResponse.json({ ok: true, id });
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : "Failed to save draft" },
      { status: 500 }
    );
  }
}

export async function PATCH(req: NextRequest) {
  const auth = await requireApiSession(req, "mail_drafts");
  if (!auth.ok) return auth.response;
  const session = auth.session;
  if (!isDatabaseConfigured()) {
    return NextResponse.json({ ok: true });
  }

  try {
    const body = await req.json();
    const id = String(body?.id || "").trim();
    const folder = body?.folder === "trash" ? "trash" : "drafts";
    if (!id) {
      return NextResponse.json({ ok: false, error: "Draft id is required" }, { status: 400 });
    }
    await ensureDraftsTable();
    await query(
      `UPDATE email_drafts SET folder = $3, updated_at = NOW() WHERE id = $1 AND LOWER(user_email) = LOWER($2)`,
      [id, session.email, folder]
    );
    return NextResponse.json({ ok: true, id, folder });
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : "Failed to update draft folder" },
      { status: 500 }
    );
  }
}

export async function DELETE(req: NextRequest) {
  const auth = await requireApiSession(req, "mail_drafts");
  if (!auth.ok) return auth.response;
  const session = auth.session;
  if (!isDatabaseConfigured()) {
    return NextResponse.json({ ok: true });
  }

  try {
    const id = String(req.nextUrl.searchParams.get("id") || "").trim();
    if (!id) {
      return NextResponse.json({ ok: false, error: "Draft id is required" }, { status: 400 });
    }
    await ensureDraftsTable();
    await query(
      `DELETE FROM email_drafts WHERE id = $1 AND LOWER(user_email) = LOWER($2)`,
      [id, session.email]
    );
    return NextResponse.json({ ok: true, id });
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : "Failed to delete draft" },
      { status: 500 }
    );
  }
}
