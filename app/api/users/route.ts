import { NextRequest, NextResponse } from "next/server";
import { isDatabaseConfigured, query } from "@/lib/config/db";
import {
  ensureUserPermissionColumns,
  hashPassword,
  requirePortalAccess,
} from "@/lib/services/auth.service";
import {
  deleteStalwartPrincipal,
  isStalwartApiConfigured,
  syncStalwartMailbox,
  updateStalwartPassword,
  updateStalwartQuota,
} from "@/lib/services/stalwart.service";

export async function GET(req: NextRequest) {
  const auth = await requirePortalAccess(req, "owner");
  if (!auth.ok) return auth.response;
  if (!isDatabaseConfigured()) {
    return NextResponse.json(
      { ok: false, error: "DATABASE_URL is not configured." },
      { status: 503 }
    );
  }

  try {
    await ensureUserPermissionColumns();
    const res = auth.perms.canAccessAdmin
      ? await query(
          `SELECT u.id, u.email, u.display_name, u.quota_mb, u.is_active, u.role,
                  u.can_access_admin, u.can_access_owner, u.allow_whatsapp, u.allow_unified,
                  d.name AS domain_name, u.created_at
           FROM virtual_users u
           JOIN virtual_domains d ON d.id = u.domain_id
           ORDER BY u.id DESC`
        )
      : await query(
          `SELECT u.id, u.email, u.display_name, u.quota_mb, u.is_active, u.role,
                  u.can_access_admin, u.can_access_owner, u.allow_whatsapp, u.allow_unified,
                  d.name AS domain_name, u.created_at
           FROM virtual_users u
           JOIN virtual_domains d ON d.id = u.domain_id
           WHERE LOWER(d.name) = $1
           ORDER BY u.id DESC`,
          [auth.perms.domain]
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
  const auth = await requirePortalAccess(req, "owner");
  if (!auth.ok) return auth.response;
  if (!isDatabaseConfigured()) {
    return NextResponse.json(
      { ok: false, error: "DATABASE_URL is not configured." },
      { status: 503 }
    );
  }

  try {
    await ensureUserPermissionColumns();
    const {
      email,
      password,
      displayName,
      quotaMb,
      role,
      canAccessAdmin,
      canAccessOwner,
      allowWhatsapp,
      allowUnified,
    } = await req.json();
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
    if (!auth.perms.canAccessAdmin && domainName !== auth.perms.domain) {
      return NextResponse.json(
        {
          ok: false,
          error: `Forbidden: You can only create mailboxes under @${auth.perms.domain}.`,
        },
        { status: 403 }
      );
    }
    const domainRes = await query<{
      id: number;
      storage_limit_mb: number;
      max_users: number;
    }>(
      "SELECT id, COALESCE(storage_limit_mb, 10240) AS storage_limit_mb, COALESCE(max_users, 10) AS max_users FROM virtual_domains WHERE name = $1",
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

    const requestedQuotaMb = Math.max(100, Number(quotaMb || 1024));
    const usageRes = await query<{ user_count: number; used_mb: number }>(
      "SELECT COUNT(*)::int AS user_count, COALESCE(SUM(quota_mb), 0)::int AS used_mb FROM virtual_users WHERE domain_id = $1",
      [domainRes.rows[0].id]
    );
    const currentUserCount = usageRes.rows[0]?.user_count || 0;
    const maxUsers = domainRes.rows[0].max_users || 10;
    const usedMb = usageRes.rows[0]?.used_mb || 0;
    const limitMb = domainRes.rows[0].storage_limit_mb || 10240;

    if (currentUserCount >= maxUsers) {
      return NextResponse.json(
        {
          ok: false,
          error: `Mailbox limit reached for '${domainName}' (${currentUserCount}/${maxUsers} emails created). Ask OneBox Owner to increase the email limit.`,
        },
        { status: 400 }
      );
    }

    if (usedMb + requestedQuotaMb > limitMb) {
      return NextResponse.json(
        {
          ok: false,
          error: `Domain storage limit exceeded (${(usedMb / 1024).toFixed(1)} / ${(limitMb / 1024).toFixed(1)} GB used). Ask OneBox Owner to increase storage.`,
        },
        { status: 400 }
      );
    }

    const nextRole =
      auth.perms.canAccessAdmin && (role === "admin" || role === "owner" || role === "user")
        ? role
        : "user";
    const nextAdmin = auth.perms.canAccessAdmin
      ? Boolean(canAccessAdmin ?? nextRole === "admin")
      : false;
    const nextOwner = auth.perms.canAccessAdmin
      ? Boolean(canAccessOwner ?? (nextRole === "owner" || nextRole === "admin"))
      : false;
    const nextWa = allowWhatsapp !== undefined ? Boolean(allowWhatsapp) : true;
    const nextUnified = allowUnified !== undefined ? Boolean(allowUnified) : true;

    const passwordHash = await hashPassword(String(password));
    const userRes = await query(
      `INSERT INTO virtual_users
         (domain_id, email, password, display_name, quota_mb, role, can_access_admin, can_access_owner, allow_whatsapp, allow_unified)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
       RETURNING id, email, display_name, quota_mb, is_active, role, can_access_admin, can_access_owner, allow_whatsapp, allow_unified, created_at`,
      [
        domainRes.rows[0].id,
        cleanEmail,
        passwordHash,
        displayName || cleanEmail.split("@")[0],
        requestedQuotaMb,
        nextRole,
        nextAdmin,
        nextOwner,
        nextWa,
        nextUnified,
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
  const auth = await requirePortalAccess(req, "owner");
  if (!auth.ok) return auth.response;
  if (!isDatabaseConfigured()) {
    return NextResponse.json(
      { ok: false, error: "DATABASE_URL is not configured." },
      { status: 503 }
    );
  }

  try {
    await ensureUserPermissionColumns();
    const {
      id,
      email,
      newPassword,
      isActive,
      role,
      quotaMb,
      canAccessAdmin,
      canAccessOwner,
      allowWhatsapp,
      allowUnified,
    } = await req.json();
    if (!id) {
      return NextResponse.json(
        { ok: false, error: "User id is required." },
        { status: 400 }
      );
    }

    if (!auth.perms.canAccessAdmin) {
      const targetCheck = await query<{ domain_name: string }>(
        `SELECT LOWER(d.name) AS domain_name
         FROM virtual_users u
         JOIN virtual_domains d ON d.id = u.domain_id
         WHERE u.id = $1`,
        [Number(id)]
      );
      if (targetCheck.rows[0]?.domain_name !== auth.perms.domain) {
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

    if (auth.perms.canAccessAdmin) {
      if (role === "admin" || role === "owner" || role === "user") {
        await query("UPDATE virtual_users SET role = $1 WHERE id = $2", [
          role,
          Number(id),
        ]);
      }
      if (typeof canAccessAdmin === "boolean") {
        await query("UPDATE virtual_users SET can_access_admin = $1 WHERE id = $2", [
          canAccessAdmin,
          Number(id),
        ]);
      }
      if (typeof canAccessOwner === "boolean") {
        await query("UPDATE virtual_users SET can_access_owner = $1 WHERE id = $2", [
          canAccessOwner,
          Number(id),
        ]);
      }
      if (typeof allowWhatsapp === "boolean") {
        await query("UPDATE virtual_users SET allow_whatsapp = $1 WHERE id = $2", [
          allowWhatsapp,
          Number(id),
        ]);
      }
      if (typeof allowUnified === "boolean") {
        await query("UPDATE virtual_users SET allow_unified = $1 WHERE id = $2", [
          allowUnified,
          Number(id),
        ]);
      }
    }

    if (typeof quotaMb === "number" && Number.isFinite(quotaMb)) {
      const nextQuotaMb = Math.max(100, Math.round(quotaMb));
      const userDomRes = await query<{
        domain_id: number;
        old_quota_mb: number;
        storage_limit_mb: number;
        email: string;
      }>(
        `SELECT u.domain_id, u.quota_mb AS old_quota_mb, COALESCE(d.storage_limit_mb, 10240) AS storage_limit_mb, u.email
         FROM virtual_users u
         JOIN virtual_domains d ON d.id = u.domain_id
         WHERE u.id = $1`,
        [Number(id)]
      );
      if (userDomRes.rows[0]) {
        const info = userDomRes.rows[0];
        const sumRes = await query<{ total_mb: number }>(
          `SELECT COALESCE(SUM(quota_mb), 0)::int AS total_mb FROM virtual_users WHERE domain_id = $1 AND id <> $2`,
          [info.domain_id, Number(id)]
        );
        const otherUsedMb = sumRes.rows[0]?.total_mb || 0;
        if (otherUsedMb + nextQuotaMb > info.storage_limit_mb) {
          return NextResponse.json(
            {
              ok: false,
              error: `Domain storage limit exceeded (${((otherUsedMb + nextQuotaMb) / 1024).toFixed(1)} / ${(info.storage_limit_mb / 1024).toFixed(1)} GB).`,
            },
            { status: 400 }
          );
        }
        await query("UPDATE virtual_users SET quota_mb = $1 WHERE id = $2", [
          nextQuotaMb,
          Number(id),
        ]);
        const targetEmail = typeof email === "string" && email ? email : info.email;
        if (targetEmail) {
          const sync = await updateStalwartQuota(targetEmail, nextQuotaMb);
          stalwartSynced = stalwartSynced || sync.synced;
        }
      }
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
  const auth = await requirePortalAccess(req, "owner");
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

    if (!auth.perms.canAccessAdmin) {
      const targetCheck = await query<{ domain_name: string }>(
        `SELECT LOWER(d.name) AS domain_name
         FROM virtual_users u
         JOIN virtual_domains d ON d.id = u.domain_id
         WHERE u.id = $1`,
        [Number(id)]
      );
      if (targetCheck.rows[0]?.domain_name !== auth.perms.domain) {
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
