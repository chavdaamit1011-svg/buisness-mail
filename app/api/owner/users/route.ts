import { NextRequest, NextResponse } from "next/server";
import { isDatabaseConfigured, query } from "@/lib/config/db";
import { hashPassword, requireOwnerOrAdmin } from "@/lib/services/auth.service";
import {
  deleteStalwartPrincipal,
  syncStalwartMailbox,
  updateStalwartPassword,
} from "@/lib/services/stalwart.service";

export async function POST(req: NextRequest) {
  const auth = requireOwnerOrAdmin(req);
  if (!auth.ok) return auth.response;

  if (!isDatabaseConfigured()) {
    return NextResponse.json(
      { ok: false, error: "DATABASE_URL is not configured." },
      { status: 503 }
    );
  }

  try {
    const { localPart, email, password, displayName, quotaMb } = await req.json();
    const rawPrefix =
      typeof localPart === "string" && localPart.trim()
        ? localPart.trim().toLowerCase().split("@")[0]
        : typeof email === "string"
        ? email.trim().toLowerCase().split("@")[0]
        : "";

    const cleanPrefix = rawPrefix.replace(/[^a-z0-9._-]/g, "");
    if (!cleanPrefix || !password || String(password).length < 6) {
      return NextResponse.json(
        {
          ok: false,
          error: "Valid username and password (min 6 chars) are required.",
        },
        { status: 400 }
      );
    }

    const fullEmail = `${cleanPrefix}@${auth.domain}`;

    const domainRes = await query<{ id: number }>(
      "SELECT id FROM virtual_domains WHERE name = $1",
      [auth.domain]
    );
    if (domainRes.rowCount === 0) {
      return NextResponse.json(
        {
          ok: false,
          error: `Domain '${auth.domain}' is not registered yet. Contact platform admin.`,
        },
        { status: 404 }
      );
    }

    const passwordHash = await hashPassword(String(password));
    const userRes = await query(
      `INSERT INTO virtual_users (domain_id, email, password, display_name, quota_mb, role)
       VALUES ($1, $2, $3, $4, $5, 'user')
       RETURNING id, email, display_name, quota_mb, is_active, role, created_at`,
      [
        domainRes.rows[0].id,
        fullEmail,
        passwordHash,
        displayName || cleanPrefix,
        Number(quotaMb || 5120),
      ]
    );

    const sync = await syncStalwartMailbox({
      email: fullEmail,
      password: String(password),
      displayName: displayName || cleanPrefix,
      quotaMb: Number(quotaMb || 5120),
    });

    return NextResponse.json(
      {
        ok: true,
        user: userRes.rows[0],
        stalwartSynced: sync.synced,
        stalwartNote: sync.reason,
      },
      { status: 201 }
    );
  } catch (err) {
    return NextResponse.json(
      {
        ok: false,
        error: err instanceof Error ? err.message : "Failed to create mailbox.",
      },
      { status: 500 }
    );
  }
}

export async function PATCH(req: NextRequest) {
  const auth = requireOwnerOrAdmin(req);
  if (!auth.ok) return auth.response;

  if (!isDatabaseConfigured()) {
    return NextResponse.json(
      { ok: false, error: "DATABASE_URL is not configured." },
      { status: 503 }
    );
  }

  try {
    const { id, newPassword } = await req.json();
    if (!id || typeof newPassword !== "string" || newPassword.length < 6) {
      return NextResponse.json(
        {
          ok: false,
          error: "Mailbox id and new password (min 6 chars) are required.",
        },
        { status: 400 }
      );
    }

    const targetRes = await query<{ email: string }>(
      `SELECT u.email
       FROM virtual_users u
       JOIN virtual_domains d ON d.id = u.domain_id
       WHERE u.id = $1 AND d.name = $2`,
      [Number(id), auth.domain]
    );

    if (targetRes.rowCount === 0) {
      return NextResponse.json(
        { ok: false, error: "Mailbox not found in your domain." },
        { status: 404 }
      );
    }

    const targetEmail = targetRes.rows[0].email;
    const passwordHash = await hashPassword(newPassword);
    await query("UPDATE virtual_users SET password = $1 WHERE id = $2", [
      passwordHash,
      Number(id),
    ]);

    const sync = await updateStalwartPassword(targetEmail, newPassword);
    return NextResponse.json({ ok: true, stalwartSynced: sync.synced });
  } catch (err) {
    return NextResponse.json(
      {
        ok: false,
        error: err instanceof Error ? err.message : "Failed to reset password.",
      },
      { status: 500 }
    );
  }
}

export async function DELETE(req: NextRequest) {
  const auth = requireOwnerOrAdmin(req);
  if (!auth.ok) return auth.response;

  if (!isDatabaseConfigured()) {
    return NextResponse.json(
      { ok: false, error: "DATABASE_URL is not configured." },
      { status: 503 }
    );
  }

  try {
    const { id } = await req.json();
    if (!id) {
      return NextResponse.json(
        { ok: false, error: "Mailbox id is required." },
        { status: 400 }
      );
    }

    const targetRes = await query<{ email: string }>(
      `SELECT u.email
       FROM virtual_users u
       JOIN virtual_domains d ON d.id = u.domain_id
       WHERE u.id = $1 AND d.name = $2`,
      [Number(id), auth.domain]
    );

    if (targetRes.rowCount === 0) {
      return NextResponse.json(
        { ok: false, error: "Mailbox not found in your domain." },
        { status: 404 }
      );
    }

    const targetEmail = targetRes.rows[0].email;
    if (targetEmail.toLowerCase() === auth.email.toLowerCase()) {
      return NextResponse.json(
        { ok: false, error: "You cannot delete your own owner account." },
        { status: 400 }
      );
    }

    await query("DELETE FROM virtual_users WHERE id = $1", [Number(id)]);
    const sync = await deleteStalwartPrincipal(targetEmail);
    return NextResponse.json({ ok: true, stalwartSynced: sync.synced });
  } catch (err) {
    return NextResponse.json(
      {
        ok: false,
        error: err instanceof Error ? err.message : "Failed to delete mailbox.",
      },
      { status: 500 }
    );
  }
}
