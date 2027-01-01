import { NextRequest, NextResponse } from "next/server";
import { isDatabaseConfigured, query } from "@/lib/config/db";
import { serverError } from "@/lib/config/api-error";
import { enforceRateLimit } from "@/lib/config/rate-limit";
import { getSessionFromRequest } from "@/lib/services/auth.service";
import {
  assertEmail,
  assertEnum,
  assertString,
  parseJsonObject,
  validationError,
} from "@/lib/validation/schemas";
import { validateImageDataUrl } from "@/lib/validation/upload-safety";

export interface MailGroupMemberDetail {
  email: string;
  role: "admin" | "member";
}

export interface MailGroupItem {
  id: number;
  name: string;
  description: string;
  imageUrl: string | null;
  createdBy: string;
  isAdmin: boolean;
  isNew?: boolean;
  members: string[];
  memberDetails: MailGroupMemberDetail[];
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
      role VARCHAR(16) NOT NULL DEFAULT 'member',
      added_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      PRIMARY KEY (group_id, member_email)
    );
    ALTER TABLE mail_group_members ADD COLUMN IF NOT EXISTS role VARCHAR(16) NOT NULL DEFAULT 'member';
    ALTER TABLE mail_group_members ADD COLUMN IF NOT EXISTS seen_at TIMESTAMPTZ;
    CREATE INDEX IF NOT EXISTS idx_mail_groups_owner
      ON mail_groups (LOWER(created_by), created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_mail_group_members_email
      ON mail_group_members (LOWER(member_email), group_id);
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

async function loadGroupById(groupId: number, viewerEmail: string): Promise<MailGroupItem | null> {
  const gRes = await query<{
    id: number;
    created_by: string;
    name: string;
    description: string;
    image_url: string | null;
    created_at: string;
  }>(
    `SELECT id, created_by, name, description, image_url, created_at
     FROM mail_groups
     WHERE id = $1
     LIMIT 1`,
    [groupId]
  );
  const g = gRes.rows[0];
  if (!g) return null;

  const mRes = await query<{ member_email: string; role: string; seen_at: string | null }>(
    `SELECT member_email, role, seen_at
     FROM mail_group_members
     WHERE group_id = $1
     ORDER BY CASE WHEN role = 'admin' THEN 0 ELSE 1 END, added_at ASC, member_email ASC`,
    [groupId]
  );

  const creator = g.created_by.toLowerCase();
  const viewerLower = viewerEmail.toLowerCase();
  const memberDetails: MailGroupMemberDetail[] = mRes.rows.map((r) => ({
    email: r.member_email.toLowerCase(),
    role: r.role === "admin" || r.member_email.toLowerCase() === creator ? "admin" : "member",
  }));
  const viewerRow = mRes.rows.find((r) => r.member_email.toLowerCase() === viewerLower);
  const isNew = Boolean(viewerRow && !viewerRow.seen_at && viewerLower !== creator);
  const isAdmin =
    creator === viewerLower ||
    memberDetails.some((m) => m.email === viewerLower && m.role === "admin");

  return {
    id: g.id,
    name: g.name,
    description: g.description || "",
    imageUrl: g.image_url || null,
    createdBy: creator,
    isAdmin,
    isNew,
    members: memberDetails.map((m) => m.email),
    memberDetails,
    createdAt: g.created_at,
  };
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
    const viewer = session.email.toLowerCase();
    const groupsRes = await query<{
      id: number;
      created_by: string;
      name: string;
      description: string;
      image_url: string | null;
      created_at: string;
    }>(
      `SELECT DISTINCT g.id, g.created_by, g.name, g.description, g.image_url, g.created_at
       FROM mail_groups g
       LEFT JOIN mail_group_members m ON m.group_id = g.id
       WHERE LOWER(g.created_by) = $1 OR LOWER(m.member_email) = $1
       ORDER BY g.created_at DESC`,
      [viewer]
    );

    const ids = groupsRes.rows.map((g) => g.id);
    const detailsByGroup = new Map<
      number,
      (MailGroupMemberDetail & { seenAt: string | null })[]
    >();
    if (ids.length > 0) {
      const memRes = await query<{
        group_id: number;
        member_email: string;
        role: string;
        seen_at: string | null;
      }>(
        `SELECT group_id, member_email, role, seen_at
         FROM mail_group_members
         WHERE group_id = ANY($1)
         ORDER BY CASE WHEN role = 'admin' THEN 0 ELSE 1 END, added_at ASC, member_email ASC`,
        [ids]
      );
      for (const row of memRes.rows) {
        const list = detailsByGroup.get(row.group_id) || [];
        list.push({
          email: row.member_email.toLowerCase(),
          role: row.role === "admin" ? "admin" : "member",
          seenAt: row.seen_at,
        });
        detailsByGroup.set(row.group_id, list);
      }
    }

    const groups: MailGroupItem[] = groupsRes.rows.map((g) => {
      const creator = g.created_by.toLowerCase();
      const rawDetails = detailsByGroup.get(g.id) || [];
      const memberDetails: MailGroupMemberDetail[] = rawDetails.map((d) => ({
        email: d.email,
        role: d.email === creator ? "admin" : d.role,
      }));
      const viewerRow = rawDetails.find((d) => d.email === viewer);
      const isNew = Boolean(viewerRow && !viewerRow.seenAt && viewer !== creator);
      const isAdmin =
        creator === viewer ||
        memberDetails.some((m) => m.email === viewer && m.role === "admin");

      return {
        id: g.id,
        name: g.name,
        description: g.description || "",
        imageUrl: g.image_url || null,
        createdBy: creator,
        isAdmin,
        isNew,
        members: memberDetails.map((m) => m.email),
        memberDetails,
        createdAt: g.created_at,
      };
    });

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
    const creator = session.email.toLowerCase();
    const allMembers = Array.from(new Set([creator, ...members]));

    const inserted = await query<{ id: number }>(
      `INSERT INTO mail_groups (created_by, name, description, image_url)
       VALUES ($1, $2, $3, $4)
       RETURNING id`,
      [creator, name, description, imageUrl]
    );
    const groupId = inserted.rows[0].id;

    for (const em of allMembers) {
      await query(
        `INSERT INTO mail_group_members (group_id, member_email, role, seen_at)
         VALUES ($1, $2, $3, $4)
         ON CONFLICT (group_id, member_email) DO UPDATE SET role = EXCLUDED.role`,
        [groupId, em, em === creator ? "admin" : "member", em === creator ? new Date().toISOString() : null]
      );
    }

    const group = await loadGroupById(groupId, creator);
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

  try {
    await ensureGroupsTables();
    const actor = session.email.toLowerCase();
    const existing = await loadGroupById(groupId, actor);
    if (!existing) {
      return NextResponse.json({ ok: false, error: "Group not found." }, { status: 404 });
    }

    // Any member can mark a group as seen
    if (body.action === "mark_seen") {
      await query(
        `UPDATE mail_group_members
         SET seen_at = COALESCE(seen_at, NOW())
         WHERE group_id = $1 AND LOWER(member_email) = $2`,
        [groupId, actor]
      );
      return NextResponse.json({ ok: true });
    }

    // Any member can leave a group (except sole admin when other members exist)
    if (body.action === "leave") {
      if (!existing.members.includes(actor)) {
        return NextResponse.json(
          { ok: false, error: "You are not a member of this group." },
          { status: 403 }
        );
      }

      const remaining = existing.memberDetails.filter((m) => m.email !== actor);
      const admins = existing.memberDetails.filter(
        (m) => m.role === "admin" || m.email === existing.createdBy
      );
      const actorIsAdmin = admins.some((a) => a.email === actor);

      if (actorIsAdmin && remaining.length > 0 && admins.length <= 1) {
        return validationError(
          "You are the only admin. Make another member an admin before exiting, or delete the group."
        );
      }

      if (actor === existing.createdBy) {
        if (remaining.length === 0) {
          await query(`DELETE FROM mail_groups WHERE id = $1`, [groupId]);
          return NextResponse.json({ ok: true, leftGroupId: groupId, deleted: true });
        }
        const nextOwner =
          remaining.find((m) => m.role === "admin")?.email || remaining[0].email;
        await query(
          `UPDATE mail_groups SET created_by = $1, updated_at = NOW() WHERE id = $2`,
          [nextOwner, groupId]
        );
        await query(
          `UPDATE mail_group_members SET role = 'admin' WHERE group_id = $1 AND LOWER(member_email) = $2`,
          [groupId, nextOwner]
        );
      }

      await query(
        `DELETE FROM mail_group_members WHERE group_id = $1 AND LOWER(member_email) = $2`,
        [groupId, actor]
      );
      return NextResponse.json({ ok: true, leftGroupId: groupId });
    }

    if (!existing.isAdmin) {
      return NextResponse.json(
        { ok: false, error: "Only group admins can modify this group." },
        { status: 403 }
      );
    }

    // Role promotion / demotion action
    if (body.action === "set_role") {
      let targetEmail: string;
      let nextRole: "admin" | "member";
      try {
        targetEmail = assertEmail(body.memberEmail, "memberEmail", true)!;
        nextRole = assertEnum(body.role, "role", ["admin", "member"] as const, true)!;
      } catch (err) {
        return validationError(err instanceof Error ? err.message : "Invalid role update.");
      }

      if (targetEmail === existing.createdBy && nextRole !== "admin") {
        return validationError("The group creator cannot be removed as admin.");
      }

      const upd = await query(
        `UPDATE mail_group_members
         SET role = $1
         WHERE group_id = $2 AND LOWER(member_email) = $3
         RETURNING member_email`,
        [nextRole, groupId, targetEmail]
      );
      if (upd.rows.length === 0) {
        return NextResponse.json({ ok: false, error: "Member not found in group." }, { status: 404 });
      }

      const updatedGroup = await loadGroupById(groupId, actor);
      return NextResponse.json({ ok: true, group: updatedGroup });
    }

    // Full group edit (name, description, members, imageUrl)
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

    await query(
      `UPDATE mail_groups
       SET name = $1, description = $2, image_url = $3, updated_at = NOW()
       WHERE id = $4`,
      [name, description, imageUrl, groupId]
    );

    const existingRoles = new Map(
      existing.memberDetails.map((m) => [m.email.toLowerCase(), m.role])
    );
    const seenRes = await query<{ member_email: string; seen_at: string | null }>(
      `SELECT member_email, seen_at FROM mail_group_members WHERE group_id = $1`,
      [groupId]
    );
    const existingSeenMap = new Map(
      seenRes.rows.map((r) => [r.member_email.toLowerCase(), r.seen_at])
    );
    const finalMembers = Array.from(new Set([existing.createdBy, ...members]));

    await query(`DELETE FROM mail_group_members WHERE group_id = $1`, [groupId]);
    for (const em of finalMembers) {
      const role =
        em === existing.createdBy
          ? "admin"
          : existingRoles.get(em) === "admin"
          ? "admin"
          : "member";
      const seenAt =
        em === actor
          ? new Date().toISOString()
          : existingSeenMap.has(em)
          ? existingSeenMap.get(em) ?? null
          : null;
      await query(
        `INSERT INTO mail_group_members (group_id, member_email, role, seen_at)
         VALUES ($1, $2, $3, $4)`,
        [groupId, em, role, seenAt]
      );
    }

    const updatedGroup = await loadGroupById(groupId, actor);
    return NextResponse.json({ ok: true, group: updatedGroup });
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
    const actor = session.email.toLowerCase();
    const existing = await loadGroupById(groupId, actor);
    if (!existing) {
      return NextResponse.json({ ok: false, error: "Group not found." }, { status: 404 });
    }
    if (!existing.isAdmin) {
      return NextResponse.json(
        { ok: false, error: "Only group admins can delete this group." },
        { status: 403 }
      );
    }

    await query(`DELETE FROM mail_groups WHERE id = $1`, [groupId]);
    return NextResponse.json({ ok: true });
  } catch (err) {
    return serverError("groups:DELETE", err, "Failed to delete group.");
  }
}
