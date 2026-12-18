import { NextRequest, NextResponse } from "next/server";
import { isDatabaseConfigured, query } from "@/lib/config/db";
import { getSessionFromRequest } from "@/lib/services/auth.service";

async function ensureMailExtrasTable() {
  await query(`
    CREATE TABLE IF NOT EXISTS mail_extras (
      id SERIAL PRIMARY KEY,
      user_email VARCHAR(255) NOT NULL,
      message_id VARCHAR(255) NOT NULL,
      snoozed_until TIMESTAMPTZ,
      is_important BOOLEAN NOT NULL DEFAULT FALSE,
      is_muted BOOLEAN NOT NULL DEFAULT FALSE,
      message_snapshot JSONB,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      UNIQUE (user_email, message_id)
    );
    ALTER TABLE mail_extras
      ADD COLUMN IF NOT EXISTS is_muted BOOLEAN NOT NULL DEFAULT FALSE;
  `);
}

export async function GET(req: NextRequest) {
  const session = getSessionFromRequest(req);
  if (!session || !isDatabaseConfigured()) {
    return NextResponse.json({
      ok: true,
      snoozed: {},
      importantIds: [],
      mutedIds: [],
      snapshots: [],
    });
  }

  try {
    await ensureMailExtrasTable();

    // Auto-unsnooze expired snoozes
    await query(
      `UPDATE mail_extras
       SET snoozed_until = NULL, updated_at = NOW()
       WHERE user_email = $1 AND snoozed_until IS NOT NULL AND snoozed_until <= NOW()`,
      [session.email]
    );

    const res = await query<{
      message_id: string;
      snoozed_until: string | null;
      is_important: boolean;
      is_muted: boolean;
      message_snapshot: Record<string, unknown> | null;
    }>(
      `SELECT message_id, snoozed_until, is_important, is_muted, message_snapshot
       FROM mail_extras
       WHERE user_email = $1`,
      [session.email]
    );

    const snoozed: Record<string, string> = {};
    const importantIds: string[] = [];
    const mutedIds: string[] = [];
    const snapshots: Record<string, unknown>[] = [];

    for (const row of res.rows) {
      if (row.snoozed_until) {
        snoozed[row.message_id] = row.snoozed_until;
      }
      if (row.is_important) {
        importantIds.push(row.message_id);
      }
      if (row.is_muted) {
        mutedIds.push(row.message_id);
      }
      if (
        (row.snoozed_until || row.is_important) &&
        row.message_snapshot &&
        typeof row.message_snapshot === "object"
      ) {
        snapshots.push({
          ...row.message_snapshot,
          id: row.message_id,
          isImportant: row.is_important,
          snoozedUntil: row.snoozed_until,
          folder: row.snoozed_until
            ? "snoozed"
            : (row.message_snapshot.folder as string) || "inbox",
        });
      }
    }

    return NextResponse.json({
      ok: true,
      snoozed,
      importantIds,
      mutedIds,
      snapshots,
    });
  } catch (err) {
    return NextResponse.json(
      {
        ok: false,
        error: err instanceof Error ? err.message : "Failed to load mail extras.",
      },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  const session = getSessionFromRequest(req);
  if (!session) {
    return NextResponse.json(
      { ok: false, error: "Sign in required." },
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
    await ensureMailExtrasTable();
    const body = await req.json();
    const messageId = String(body.messageId || "");
    if (!messageId) {
      return NextResponse.json(
        { ok: false, error: "messageId is required." },
        { status: 400 }
      );
    }

    const snapshot =
      body.messageSnapshot && typeof body.messageSnapshot === "object"
        ? JSON.stringify(body.messageSnapshot)
        : null;

    if (body.action === "snooze") {
      const snoozedUntil = body.snoozedUntil ? String(body.snoozedUntil) : "";
      if (!snoozedUntil) {
        return NextResponse.json(
          { ok: false, error: "snoozedUntil is required." },
          { status: 400 }
        );
      }
      await query(
        `INSERT INTO mail_extras (user_email, message_id, snoozed_until, message_snapshot, updated_at)
         VALUES ($1, $2, $3::timestamptz, $4::jsonb, NOW())
         ON CONFLICT (user_email, message_id)
         DO UPDATE SET
           snoozed_until = EXCLUDED.snoozed_until,
           message_snapshot = COALESCE(EXCLUDED.message_snapshot, mail_extras.message_snapshot),
           updated_at = NOW()`,
        [session.email, messageId, snoozedUntil, snapshot]
      );
      return NextResponse.json({ ok: true });
    }

    if (body.action === "unsnooze") {
      await query(
        `UPDATE mail_extras
         SET snoozed_until = NULL, updated_at = NOW()
         WHERE user_email = $1 AND message_id = $2`,
        [session.email, messageId]
      );
      return NextResponse.json({ ok: true });
    }

    if (body.action === "important") {
      const isImportant = Boolean(body.isImportant);
      await query(
        `INSERT INTO mail_extras (user_email, message_id, is_important, message_snapshot, updated_at)
         VALUES ($1, $2, $3, $4::jsonb, NOW())
         ON CONFLICT (user_email, message_id)
         DO UPDATE SET
           is_important = EXCLUDED.is_important,
           message_snapshot = COALESCE(EXCLUDED.message_snapshot, mail_extras.message_snapshot),
           updated_at = NOW()`,
        [session.email, messageId, isImportant, snapshot]
      );
      return NextResponse.json({ ok: true });
    }

    if (body.action === "mute") {
      const isMuted = Boolean(body.isMuted);
      await query(
        `INSERT INTO mail_extras (user_email, message_id, is_muted, message_snapshot, updated_at)
         VALUES ($1, $2, $3, $4::jsonb, NOW())
         ON CONFLICT (user_email, message_id)
         DO UPDATE SET
           is_muted = EXCLUDED.is_muted,
           message_snapshot = COALESCE(EXCLUDED.message_snapshot, mail_extras.message_snapshot),
           updated_at = NOW()`,
        [session.email, messageId, isMuted, snapshot]
      );
      return NextResponse.json({ ok: true });
    }

    return NextResponse.json(
      { ok: false, error: "Unsupported action." },
      { status: 400 }
    );
  } catch (err) {
    return NextResponse.json(
      {
        ok: false,
        error: err instanceof Error ? err.message : "Failed to update mail extra.",
      },
      { status: 500 }
    );
  }
}
