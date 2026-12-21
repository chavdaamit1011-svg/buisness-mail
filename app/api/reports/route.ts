import { NextRequest, NextResponse } from "next/server";
import { isDatabaseConfigured, query } from "@/lib/config/db";
import { getSessionFromRequest, requirePortalAccess } from "@/lib/services/auth.service";

async function ensureUserReportsTable() {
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
  const auth = await requirePortalAccess(req, "owner");
  if (!auth.ok) return auth.response;
  if (!isDatabaseConfigured()) {
    return NextResponse.json({ ok: true, reports: [] });
  }

  try {
    await ensureUserReportsTable();
    const res = auth.perms.canAccessAdmin
      ? await query(
          `SELECT id, report_type, reported_by, reported_sender, subject, snippet, created_at
           FROM user_reports
           ORDER BY created_at DESC
           LIMIT 50`
        )
      : await query(
          `SELECT id, report_type, reported_by, reported_sender, subject, snippet, created_at
           FROM user_reports
           WHERE reported_by ILIKE $1 OR reported_sender ILIKE $1
           ORDER BY created_at DESC
           LIMIT 50`,
          [`%@${auth.perms.domain}`]
        );
    return NextResponse.json({ ok: true, reports: res.rows });
  } catch (err) {
    return NextResponse.json(
      {
        ok: false,
        error: err instanceof Error ? err.message : "Failed to load reports.",
      },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  if (!isDatabaseConfigured()) {
    return NextResponse.json(
      { ok: false, error: "DATABASE_URL is not configured." },
      { status: 503 }
    );
  }

  try {
    const session = getSessionFromRequest(req);
    if (!session) {
      return NextResponse.json(
        { ok: false, error: "Sign in required to submit reports." },
        { status: 401 }
      );
    }
    const { reportType, reportedSender, subject, snippet } = await req.json();

    const cleanType =
      reportType === "phishing" || reportType === "block"
        ? reportType
        : "spam";
    const cleanSender =
      typeof reportedSender === "string" ? reportedSender.trim() : "";

    if (!cleanSender) {
      return NextResponse.json(
        { ok: false, error: "reportedSender is required." },
        { status: 400 }
      );
    }

    await ensureUserReportsTable();

    const inserted = await query(
      `INSERT INTO user_reports (report_type, reported_by, reported_sender, subject, snippet)
       VALUES ($1, $2, $3, $4, $5)
       RETURNING id, report_type, reported_by, reported_sender, subject, snippet, created_at`,
      [
        cleanType,
        session?.email || "webmail-user",
        cleanSender,
        typeof subject === "string" ? subject : "(No subject)",
        typeof snippet === "string" ? snippet : "",
      ]
    );

    return NextResponse.json({ ok: true, report: inserted.rows[0] }, { status: 201 });
  } catch (err) {
    return NextResponse.json(
      {
        ok: false,
        error: err instanceof Error ? err.message : "Failed to submit report.",
      },
      { status: 500 }
    );
  }
}
