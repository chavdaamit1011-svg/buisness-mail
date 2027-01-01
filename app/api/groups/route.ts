import { NextRequest, NextResponse } from "next/server";
import { isDatabaseConfigured, query } from "@/lib/config/db";
import { serverError } from "@/lib/config/api-error";
import { enforceRateLimit } from "@/lib/config/rate-limit";
import { getSessionFromRequest } from "@/lib/services/auth.service";
import {
  assertEmail,
  assertString,
  parseJsonObject,
  validationError,
} from "@/lib/validation/schemas";
import { validateImageDataUrl } from "@/lib/validation/upload-safety";

export interface MailGroupItem {
  id: number;
  name: string;
  description: string;
  imageUrl: string | null;
  members: string[];
  createdAt: string;
}

async function ensureGroupsTables() {
  await query(`
    CREATE TABLE IF NOT EXISTS mail_groups (
      id SERIAL PRIMARY KEY,
      created_by VARCHAR(255) NOT NULL,
      name VARCHAR(120) NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      image_url TEXT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE TABLE IF NOT EXISTS mail_group_members (
      group_id INTEGER NOT NULL REFERENCES mail_groups(id) ON DELETE CASCADE,
      member_email VARCHAR(255) NOT NULL,
      added_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      PRIMARY KEY (group_id, member_email)
    );
    CREATE INDEX IF NOT EXISTS idx_mail_groups_owner
      ON mail_groups (LOWER(created_by), created_at DESC);
  `);
}

function normalizeMembers(raw: unknown): string[] {
  if (!Array.isArray(raw) || raw.length === 0) {
    throw new Error("At least one member email is required.");
  }
  if (raw.length > 100) {
    throw new Error("A group can have at most 100 members.");
  }
  const unique = new Set<string>();
  for (const item of raw) {
    const email = assertEmail(item, "member email", true);
    if (email) unique.add(email);
  }
  if (unique.size === 0) {
    throw new Error("At least one valid member email is required.");
  }
  return Array.from(unique);
}

export async function GET(req: NextRequest) {
  const session = getSessionFromRequest(req);
  if (!session?.email) {
    return NextResponse.json({ ok: false, error: "Unauthorized" }, { status: 401 });
  }
  if (!isDatabaseConfigured()) {
    return NextResponse.json({ ok: true, groups: [] });
  }

  try {
    await ensureGroupsTables();
    const owner = session.email.toLowerCase();
    const groupsRes = await query<{
      id: number;
      name: string;
      description: string;
      image_url: string | null;
      created_at: string;
    }>(
      `SELECT id, name, description, image_url, created_at
       FROM mail_groups
       WHERE LOWER(created_by) = $1
       ORDER BY created_at DESC`,
      [owner]
    );

    const ids = groupsRes.rows.map((g) => g.id);
    const membersByGroup = new Map<number, string[]>();
    if (ids.length > 0) {
      const memRes = await query<{ group_id: number; member_email: string }>(
        `SELECT group_id, member_email
         FROM mail_group_members
         WHERE group_id = ANY($1)
         ORDER BY added_at ASC, member_email ASC`,
        [ids]
      );
      for (const row of memRes.rows) {
        const list = membersByGroup.get(row.group_id) || [];
        list.push(row.member_email);
        membersByGroup.set(row.group_id, list);
      }
    }

    const groups: MailGroupItem[] = groupsRes.rows.map((g) => ({
      id: g.id,
      name: g.name,
      description: g.description || "",
      imageUrl: g.image_url || null,
      members: membersByGroup.get(g.id) || [],
      createdAt: g.created_at,
    }));

    return NextResponse.json({ ok: true, groups });
  } catch (err) {
    return serverError("groups:GET", err, "Failed to load groups.");
  }
}

export async function POST(req: NextRequest) {
  const limitRes = await enforceRateLimit(req, "api", "groups");
  if (limitRes) return limitRes;

  const session = getSessionFromRequest(req);
  if (!session?.email) {
    return NextResponse.json({ ok: false, error: "Unauthorized" }, { status: 401 });
  }
  if (!isDatabaseConfigured()) {
    return NextResponse.json(
      { ok: false, error: "Database is not configured." },
      { status: 503 }
    );
  }

  const parsed = await parseJsonObject(req);
  if (!parsed.ok) return parsed.response;
  const body = parsed.data;

  let name: string;
  let description: string;
  let members: string[];
  let imageUrl: string | null = null;

  try {
    name = assertString(body.name, "name", { min: 1, max: 80, required: true })!;
    description =
      assertString(body.description, "description", {
        max: 300,
        allowNewlines: true,
      }) || "";
    members = normalizeMembers(body.members);

    if (typeof body.imageUrl === "string" && body.imageUrl.trim()) {
      const imgCheck = validateImageDataUrl(body.imageUrl, 500 * 1024);
      if (!imgCheck.ok) return validationError(imgCheck.error);
      imageUrl = imgCheck.url;
    }
  } catch (err) {
    return validationError(err instanceof Error ? err.message : "Invalid group data.");
  }

  try {
    await ensureGroupsTables();
    const owner = session.email.toLowerCase();
    const inserted = await query<{
      id: number;
      name: string;
      description: string;
      image_url: string | null;
      created_at: string;
    }>(
      `INSERT INTO mail_groups (created_by, name, description, image_url)
       VALUES ($1, $2, $3, $4)
       RETURNING id, name, description, image_url, created_at`,
      [owner, name, description, imageUrl]
    );
    const groupRow = inserted.rows[0];

    await query(
      `INSERT INTO mail_group_members (group_id, member_email)
       SELECT $1, UNNEST($2::text[])
       ON CONFLICT DO NOTHING`,
      [groupRow.id, members]
    );

    const group: MailGroupItem = {
      id: groupRow.id,
      name: groupRow.name,
      description: groupRow.description,
      imageUrl: groupRow.image_url,
      members,
      createdAt: groupRow.created_at,
    };

    return NextResponse.json({ ok: true, group }, { status: 201 });
  } catch (err) {
    return serverError("groups:POST", err, "Failed to create group.");
  }
}

export async function PATCH(req: NextRequest) {
  const limitRes = await enforceRateLimit(req, "api", "groups");
  if (limitRes) return limitRes;

  const session = getSessionFromRequest(req);
  if (!session?.email) {
    return NextResponse.json({ ok: false, error: "Unauthorized" }, { status: 401 });
  }
  if (!isDatabaseConfigured()) {
    return NextResponse.json(
      { ok: false, error: "Database is not configured." },
      { status: 503 }
    );
  }

  const parsed = await parseJsonObject(req);
  if (!parsed.ok) return parsed.response;
  const body = parsed.data;

  const groupId = Number(body.id);
  if (!Number.isInteger(groupId) || groupId <= 0) {
    return validationError("Valid group id is required.");
  }

  let name: string;
  let description: string;
  let members: string[];
  let imageUrl: string | null = null;

  try {
    name = assertString(body.name, "name", { min: 1, max: 80, required: true })!;
    description =
      assertString(body.description, "description", {
        max: 300,
        allowNewlines: true,
      }) || "";
    members = normalizeMembers(body.members);

    if (typeof body.imageUrl === "string" && body.imageUrl.trim()) {
      const imgCheck = validateImageDataUrl(body.imageUrl, 500 * 1024);
      if (!imgCheck.ok) return validationError(imgCheck.error);
      imageUrl = imgCheck.url;
    }
  } catch (err) {
    return validationError(err instanceof Error ? err.message : "Invalid group data.");
  }

  try {
    await ensureGroupsTables();
    const owner = session.email.toLowerCase();
    const updated = await query<{
      id: number;
      name: string;
      description: string;
      image_url: string | null;
      created_at: string;
    }>(
      `UPDATE mail_groups
       SET name = $1, description = $2, image_url = $3, updated_at = NOW()
       WHERE id = $4 AND LOWER(created_by) = $5
       RETURNING id, name, description, image_url, created_at`,
      [name, description, imageUrl, groupId, owner]
    );
    const groupRow = updated.rows[0];
    if (!groupRow) {
      return NextResponse.json({ ok: false, error: "Group not found." }, { status: 404 });
    }

    await query(`DELETE FROM mail_group_members WHERE group_id = $1`, [groupId]);
    await query(
      `INSERT INTO mail_group_members (group_id, member_email)
       SELECT $1, UNNEST($2::text[])
       ON CONFLICT DO NOTHING`,
      [groupId, members]
    );

    const group: MailGroupItem = {
      id: groupRow.id,
      name: groupRow.name,
      description: groupRow.description,
      imageUrl: groupRow.image_url,
      members,
      createdAt: groupRow.created_at,
    };

    return NextResponse.json({ ok: true, group });
  } catch (err) {
    return serverError("groups:PATCH", err, "Failed to update group.");
  }
}

export async function DELETE(req: NextRequest) {
  const limitRes = await enforceRateLimit(req, "api", "groups");
  if (limitRes) return limitRes;

  const session = getSessionFromRequest(req);
  if (!session?.email) {
    return NextResponse.json({ ok: false, error: "Unauthorized" }, { status: 401 });
  }
  if (!isDatabaseConfigured()) {
    return NextResponse.json({ ok: true });
  }

  const parsed = await parseJsonObject(req);
  if (!parsed.ok) return parsed.response;
  const groupId = Number(parsed.data.id);
  if (!Number.isInteger(groupId) || groupId <= 0) {
    return validationError("Valid group id is required.");
  }

  try {
    await ensureGroupsTables();
    const res = await query(
      `DELETE FROM mail_groups WHERE id = $1 AND LOWER(created_by) = $2 RETURNING id`,
      [groupId, session.email.toLowerCase()]
    );
    if (res.rows.length === 0) {
      return NextResponse.json({ ok: false, error: "Group not found." }, { status: 404 });
    }
    return NextResponse.json({ ok: true });
  } catch (err) {
    return serverError("groups:DELETE", err, "Failed to delete group.");
  }
}
