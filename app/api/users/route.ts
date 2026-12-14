import { NextRequest, NextResponse } from "next/server";
import { isDatabaseConfigured, query } from "@/lib/config/db";
import { hashPassword, requireAdmin } from "@/lib/services/auth.service";
import {
  deleteStalwartPrincipal,
  isStalwartApiConfigured,
  syncStalwartMailbox,
  updateStalwartPassword,
} from "@/lib/services/stalwart.service";

export async function GET(req: NextRequest) {
  const auth = requireAdmin(req);
  if (!auth.ok) return auth.response;
  if (!isDatabaseConfigured()) {
    return NextResponse.json(
      { ok: false, error: "DATABASE_URL is not configured." },
      { status: 503 }
    );
  }

  try {
    const res =
      auth.role === "owner"
        ? await query(
            `SELECT u.id, u.email, u.display_name, u.quota_mb, u.is_active, u.role, d.name AS domain_name, u.created_at
             FROM virtual_users u
             JOIN virtual_domains d ON d.id = u.domain_id
             ORDER BY u.id DESC`
          )
        : await query(
            `SELECT u.id, u.email, u.display_name, u.quota_mb, u.is_active, u.role, d.name AS domain_name, u.created_at
             FROM virtual_users u
             JOIN virtual_domains d ON d.id = u.domain_id
             WHERE d.name = $1
             ORDER BY u.id DESC`,
            [auth.domain]
          );
    return NextResponse.json({
      ok: true,
      stalwartApiConfigured: isStalwartApiConfigured(),
      users: res.rows,
    });
  } catch (err) {
    return NextResponse.json(
      {
        ok: false,
        error: err instanceof Error ? err.message : "Failed to fetch users.",
      },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  const auth = requireAdmin(req);
  if (!auth.ok) return auth.response;
  if (!isDatabaseConfigured()) {
    return NextResponse.json(
      { ok: false, error: "DATABASE_URL is not configured." },
      { status: 503 }
    );
  }

  try {
    const { email, password, displayName, quotaMb, role } = await req.json();
    const cleanEmail = typeof email === "string" ? email.trim().toLowerCase() : "";

    if (!cleanEmail.includes("@") || !password || String(password).length < 6) {
      return NextResponse.json(
        {
          ok: false,
          error: "Valid email and password (min 6 chars) are required.",
        },
        { status: 400 }
      );
    }

    const domainName = cleanEmail.split("@")[1];
    if (auth.role === "admin" && domainName !== auth.domain) {
      return NextResponse.json(
        { ok: false, error: `Forbidden: You can only create mailboxes under @${auth.domain}.` },
        { status: 403 }
      );
    }
    const domainRes = await query<{ id: number; storage_limit_mb: number }>(
      "SELECT id, COALESCE(storage_limit_mb, 10240) AS storage_limit_mb FROM virtual_domains WHERE name = $1",
      [domainName]
    );

    if (domainRes.rowCount === 0) {
      return NextResponse.json(
        {
          ok: false,
          error: `Domain '${domainName}' is not registered in virtual_domains.`,
        },
        { status: 404 }
      );
    }

    const requestedQuotaMb = Math.max(100, Number(quotaMb || 5120));
    const usageRes = await query<{ used_mb: number }>(
      "SELECT COALESCE(SUM(quota_mb), 0)::int AS used_mb FROM virtual_users WHERE domain_id = $1",
      [domainRes.rows[0].id]
    );
    const usedMb = usageRes.rows[0]?.used_mb || 0;
    const limitMb = domainRes.rows[0].storage_limit_mb || 10240;

    if (usedMb + requestedQuotaMb > limitMb) {
      return NextResponse.json(
        {
          ok: false,
          error: `Domain storage limit exceeded (${(usedMb / 1024).toFixed(1)} / ${(limitMb / 1024).toFixed(1)} GB used). Ask OneBox Owner to increase storage.`,
        },
        { status: 400 }
      );
    }

    const passwordHash = await hashPassword(String(password));
    const userRes = await query(
      `INSERT INTO virtual_users (domain_id, email, password, display_name, quota_mb, role)
       VALUES ($1, $2, $3, $4, $5, $6)
       RETURNING id, email, display_name, quota_mb, is_active, role, created_at`,
      [
        domainRes.rows[0].id,
        cleanEmail,
        passwordHash,
        displayName || cleanEmail.split("@")[0],
        requestedQuotaMb,
        auth.role === "owner" && role === "owner"
          ? "owner"
          : role === "admin"
          ? "admin"
          : "user",
      ]
    );

    const sync = await syncStalwartMailbox({
      email: cleanEmail,
      password: String(password),
      displayName: displayName || cleanEmail.split("@")[0],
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
  const auth = requireAdmin(req);
  if (!auth.ok) return auth.response;
  if (!isDatabaseConfigured()) {
    return NextResponse.json(
      { ok: false, error: "DATABASE_URL is not configured." },
      { status: 503 }
    );
  }

  try {
    const { id, email, newPassword, isActive, role } = await req.json();
    if (!id) {
      return NextResponse.json(
        { ok: false, error: "User id is required." },
        { status: 400 }
      );
    }

    if (auth.role === "admin") {
      const targetCheck = await query<{ domain_name: string }>(
        `SELECT d.name AS domain_name
         FROM virtual_users u
         JOIN virtual_domains d ON d.id = u.domain_id
         WHERE u.id = $1`,
        [Number(id)]
      );
      if (targetCheck.rows[0]?.domain_name !== auth.domain) {
        return NextResponse.json(
          { ok: false, error: "Forbidden: User belongs to another domain." },
          { status: 403 }
        );
      }
    }

    let stalwartSynced = false;

    if (typeof newPassword === "string" && newPassword.length > 0) {
      if (newPassword.length < 6) {
        return NextResponse.json(
          { ok: false, error: "New password must be at least 6 characters." },
          { status: 400 }
        );
      }
      const passwordHash = await hashPassword(newPassword);
      await query("UPDATE virtual_users SET password = $1 WHERE id = $2", [
        passwordHash,
        Number(id),
      ]);
      if (typeof email === "string" && email) {
        const sync = await updateStalwartPassword(email, newPassword);
        stalwartSynced = sync.synced;
      }
    }

    if (typeof isActive === "boolean") {
      await query("UPDATE virtual_users SET is_active = $1 WHERE id = $2", [
        isActive,
        Number(id),
      ]);
    }

    if (role === "admin" || (auth.role === "owner" && role === "owner") || role === "user") {
      await query("UPDATE virtual_users SET role = $1 WHERE id = $2", [
        role,
        Number(id),
      ]);
    }

    return NextResponse.json({ ok: true, stalwartSynced });
  } catch (err) {
    return NextResponse.json(
      {
        ok: false,
        error: err instanceof Error ? err.message : "Failed to update mailbox.",
      },
      { status: 500 }
    );
  }
}

export async function DELETE(req: NextRequest) {
  const auth = requireAdmin(req);
  if (!auth.ok) return auth.response;
  if (!isDatabaseConfigured()) {
    return NextResponse.json(
      { ok: false, error: "DATABASE_URL is not configured." },
      { status: 503 }
    );
  }

  try {
    const { id, email } = await req.json();
    if (!id) {
      return NextResponse.json(
        { ok: false, error: "User id is required." },
        { status: 400 }
      );
    }

    if (auth.role === "admin") {
      const targetCheck = await query<{ domain_name: string }>(
        `SELECT d.name AS domain_name
         FROM virtual_users u
         JOIN virtual_domains d ON d.id = u.domain_id
         WHERE u.id = $1`,
        [Number(id)]
      );
      if (targetCheck.rows[0]?.domain_name !== auth.domain) {
        return NextResponse.json(
          { ok: false, error: "Forbidden: User belongs to another domain." },
          { status: 403 }
        );
      }
    }

    await query("DELETE FROM virtual_users WHERE id = $1", [Number(id)]);
    let stalwartSynced = false;
    if (typeof email === "string" && email) {
      const sync = await deleteStalwartPrincipal(email);
      stalwartSynced = sync.synced;
    }

    return NextResponse.json({ ok: true, stalwartSynced });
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
