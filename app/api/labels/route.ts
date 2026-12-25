import { NextRequest, NextResponse } from "next/server";
import { isDatabaseConfigured, query } from "@/lib/config/db";
import { requireApiSession } from "@/lib/services/api-key.service";

async function ensureLabelsTables() {
  await query(`
    CREATE TABLE IF NOT EXISTS user_labels (
      id SERIAL PRIMARY KEY,
      user_email VARCHAR(255) NOT NULL,
      name VARCHAR(120) NOT NULL,
      color VARCHAR(32) NOT NULL DEFAULT '#475569',
      parent_id INTEGER REFERENCES user_labels(id) ON DELETE CASCADE,
      show_in_list VARCHAR(24) NOT NULL DEFAULT 'show',
      show_in_message_list VARCHAR(24) NOT NULL DEFAULT 'show',
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `);
  await query(`
    CREATE TABLE IF NOT EXISTS message_labels (
      id SERIAL PRIMARY KEY,
      user_email VARCHAR(255) NOT NULL,
      message_id VARCHAR(255) NOT NULL,
      label_id INTEGER NOT NULL REFERENCES user_labels(id) ON DELETE CASCADE,
      message_snapshot JSONB,
      UNIQUE (user_email, message_id, label_id)
    )
  `);
  await query(`
    ALTER TABLE message_labels
    ADD COLUMN IF NOT EXISTS message_snapshot JSONB
  `);
}

function mapLabelRow(row: {
  id: number;
  name: string;
  color: string;
  parent_id: number | null;
  show_in_list: string;
  show_in_message_list: string;
}) {
  return {
    id: String(row.id),
    name: row.name,
    color: row.color || "#475569",
    bgColor: "bg-[#f2f3ef]",
    textColor: "text-[#181c1a]",
    parentId: row.parent_id ? String(row.parent_id) : null,
    showInList:
      row.show_in_list === "show_if_unread" || row.show_in_list === "hide"
        ? row.show_in_list
        : "show",
    showInMessageList:
      row.show_in_message_list === "hide" ? "hide" : "show",
  };
}

export async function GET(req: NextRequest) {
  const auth = await requireApiSession(req, "labels");
  if (!auth.ok) {
    if (!req.headers.get("x-api-key") && !req.headers.get("authorization")) {
      return NextResponse.json({ ok: true, labels: [], assignments: {} });
    }
    return auth.response;
  }
  const session = auth.session;
  if (!isDatabaseConfigured()) {
    return NextResponse.json({ ok: true, labels: [], assignments: {} });
  }

  try {
    await ensureLabelsTables();
    const [lblRes, msgRes] = await Promise.all([
      query<{
        id: number;
        name: string;
        color: string;
        parent_id: number | null;
        show_in_list: string;
        show_in_message_list: string;
      }>(
        `SELECT id, name, color, parent_id, show_in_list, show_in_message_list
         FROM user_labels
         WHERE user_email = $1
         ORDER BY id ASC`,
        [session.email]
      ),
      query<{
        message_id: string;
        label_id: number;
        message_snapshot: Record<string, unknown> | null;
      }>(
        `SELECT message_id, label_id, message_snapshot
         FROM message_labels
         WHERE user_email = $1`,
        [session.email]
      ),
    ]);

    const assignments: Record<string, string[]> = {};
    const snapshotById = new Map<string, Record<string, unknown>>();
    for (const r of msgRes.rows) {
      if (!assignments[r.message_id]) assignments[r.message_id] = [];
      assignments[r.message_id].push(String(r.label_id));
      if (r.message_snapshot && !snapshotById.has(r.message_id)) {
        snapshotById.set(r.message_id, r.message_snapshot);
      }
    }

    const labeledMessages = Array.from(snapshotById.entries()).map(
      ([msgId, snap]) => ({
        ...snap,
        id: msgId,
        labels: assignments[msgId] || [],
      })
    );

    return NextResponse.json({
      ok: true,
      labels: lblRes.rows.map(mapLabelRow),
      assignments,
      labeledMessages,
    });
  } catch (err) {
    return NextResponse.json(
      {
        ok: false,
        error: err instanceof Error ? err.message : "Failed to load labels.",
      },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  const auth = await requireApiSession(req, "labels");
  if (!auth.ok) return auth.response;
  const session = auth.session;
  if (!isDatabaseConfigured()) {
    return NextResponse.json(
      { ok: false, error: "DATABASE_URL is not configured." },
      { status: 503 }
    );
  }

  try {
    await ensureLabelsTables();
    const body = await req.json();

    if (body.action === "assign" || body.action === "unassign") {
      const messageId = String(body.messageId || "");
      const labelId = Number(body.labelId);
      if (!messageId || !Number.isFinite(labelId)) {
        return NextResponse.json(
          { ok: false, error: "messageId and labelId are required." },
          { status: 400 }
        );
      }

      if (body.action === "assign") {
        const snapshot =
          body.messageSnapshot && typeof body.messageSnapshot === "object"
            ? JSON.stringify(body.messageSnapshot)
            : null;
        await query(
          `INSERT INTO message_labels (user_email, message_id, label_id, message_snapshot)
           VALUES ($1, $2, $3, $4::jsonb)
           ON CONFLICT (user_email, message_id, label_id)
           DO UPDATE SET message_snapshot = COALESCE(EXCLUDED.message_snapshot, message_labels.message_snapshot)`,
          [session.email, messageId, labelId, snapshot]
        );
      } else {
        await query(
          `DELETE FROM message_labels
           WHERE user_email = $1 AND message_id = $2 AND label_id = $3`,
          [session.email, messageId, labelId]
        );
      }
      return NextResponse.json({ ok: true });
    }

    const name = typeof body.name === "string" ? body.name.trim() : "";
    if (!name) {
      return NextResponse.json(
        { ok: false, error: "Label name is required." },
        { status: 400 }
      );
    }

    const color =
      typeof body.color === "string" && body.color.trim()
        ? body.color.trim()
        : "#475569";
    const parentId = body.parentId ? Number(body.parentId) : null;

    const inserted = await query<{
      id: number;
      name: string;
      color: string;
      parent_id: number | null;
      show_in_list: string;
      show_in_message_list: string;
    }>(
      `INSERT INTO user_labels (user_email, name, color, parent_id)
       VALUES ($1, $2, $3, $4)
       RETURNING id, name, color, parent_id, show_in_list, show_in_message_list`,
      [session.email, name, color, parentId]
    );

    return NextResponse.json(
      { ok: true, label: mapLabelRow(inserted.rows[0]) },
      { status: 201 }
    );
  } catch (err) {
    return NextResponse.json(
      {
        ok: false,
        error: err instanceof Error ? err.message : "Failed to save label.",
      },
      { status: 500 }
    );
  }
}

export async function PATCH(req: NextRequest) {
  const auth = await requireApiSession(req, "labels");
  if (!auth.ok) return auth.response;
  const session = auth.session;
  if (!isDatabaseConfigured()) {
    return NextResponse.json(
      { ok: false, error: "DATABASE_URL is not configured." },
      { status: 503 }
    );
  }

  try {
    await ensureLabelsTables();
    const body = await req.json();
    const id = Number(body.id);
    if (!Number.isFinite(id)) {
      return NextResponse.json(
        { ok: false, error: "Valid label id is required." },
        { status: 400 }
      );
    }

    if (typeof body.name === "string" && body.name.trim()) {
      await query(
        `UPDATE user_labels SET name = $1, parent_id = $2 WHERE id = $3 AND user_email = $4`,
        [
          body.name.trim(),
          body.parentId ? Number(body.parentId) : null,
          id,
          session.email,
        ]
      );
    }
    if (typeof body.color === "string" && body.color.trim()) {
      await query(
        `UPDATE user_labels SET color = $1 WHERE id = $2 AND user_email = $3`,
        [body.color.trim(), id, session.email]
      );
    }
    if (
      body.showInList === "show" ||
      body.showInList === "show_if_unread" ||
      body.showInList === "hide"
    ) {
      await query(
        `UPDATE user_labels SET show_in_list = $1 WHERE id = $2 AND user_email = $3`,
        [body.showInList, id, session.email]
      );
    }
    if (
      body.showInMessageList === "show" ||
      body.showInMessageList === "hide"
    ) {
      await query(
        `UPDATE user_labels SET show_in_message_list = $1 WHERE id = $2 AND user_email = $3`,
        [body.showInMessageList, id, session.email]
      );
    }

    const updated = await query<{
      id: number;
      name: string;
      color: string;
      parent_id: number | null;
      show_in_list: string;
      show_in_message_list: string;
    }>(
      `SELECT id, name, color, parent_id, show_in_list, show_in_message_list
       FROM user_labels
       WHERE id = $1 AND user_email = $2`,
      [id, session.email]
    );

    if (updated.rowCount === 0) {
      return NextResponse.json(
        { ok: false, error: "Label not found." },
        { status: 404 }
      );
    }

    return NextResponse.json({ ok: true, label: mapLabelRow(updated.rows[0]) });
  } catch (err) {
    return NextResponse.json(
      {
        ok: false,
        error: err instanceof Error ? err.message : "Failed to update label.",
      },
      { status: 500 }
    );
  }
}

export async function DELETE(req: NextRequest) {
  const auth = await requireApiSession(req, "labels");
  if (!auth.ok) return auth.response;
  const session = auth.session;
  if (!isDatabaseConfigured()) {
    return NextResponse.json(
      { ok: false, error: "DATABASE_URL is not configured." },
      { status: 503 }
    );
  }

  try {
    await ensureLabelsTables();
    const { id } = await req.json();
    const numId = Number(id);
    if (!Number.isFinite(numId)) {
      return NextResponse.json(
        { ok: false, error: "Valid label id is required." },
        { status: 400 }
      );
    }

    await query(`DELETE FROM user_labels WHERE id = $1 AND user_email = $2`, [
      numId,
      session.email,
    ]);
    return NextResponse.json({ ok: true });
  } catch (err) {
    return NextResponse.json(
      {
        ok: false,
        error: err instanceof Error ? err.message : "Failed to delete label.",
      },
      { status: 500 }
    );
  }
}
