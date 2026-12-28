import { randomBytes } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { isDatabaseConfigured, query } from "@/lib/config/db";
import { hashPassword, requirePortalAccess } from "@/lib/services/auth.service";
import {
  deleteStalwartPrincipal,
  syncStalwartDomain,
  syncStalwartMailbox,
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
    await query(
      `ALTER TABLE virtual_domains ADD COLUMN IF NOT EXISTS is_default_signup BOOLEAN NOT NULL DEFAULT FALSE`
    ).catch(() => null);
    await query(
      `ALTER TABLE virtual_domains ADD COLUMN IF NOT EXISTS storage_limit_mb INTEGER NOT NULL DEFAULT 10240`
    ).catch(() => null);
    await query(
      `ALTER TABLE virtual_domains ADD COLUMN IF NOT EXISTS max_users INTEGER NOT NULL DEFAULT 10`
    ).catch(() => null);
    await query(
      `ALTER TABLE virtual_domains ADD COLUMN IF NOT EXISTS logo_url TEXT`
    ).catch(() => null);
    await query(
      `ALTER TABLE virtual_domains ADD COLUMN IF NOT EXISTS bimi_vmc_url TEXT`
    ).catch(() => null);

    // Ensure primary mail domain and any domains already present in virtual_users appear in virtual_domains
    const primaryDomain = (
      process.env.MAIL_DOMAIN || "test.kalpitevolution.in"
    )
      .trim()
      .toLowerCase();
    if (primaryDomain) {
      await query(
        `INSERT INTO virtual_domains (name) VALUES ($1) ON CONFLICT (name) DO NOTHING`,
        [primaryDomain]
      ).catch(() => null);
    }
    await query(
      `INSERT INTO virtual_domains (name)
       SELECT DISTINCT LOWER(SPLIT_PART(email, '@', 2))
       FROM virtual_users
       WHERE POSITION('@' IN email) > 1
       ON CONFLICT (name) DO NOTHING`
    ).catch(() => null);

    // If no domain is marked as default signup yet, default to primaryDomain (or first domain)
    const defCheck = await query(
      "SELECT id FROM virtual_domains WHERE is_default_signup = TRUE LIMIT 1"
    );
    if (defCheck.rows.length === 0) {
      await query(
        `UPDATE virtual_domains
         SET is_default_signup = TRUE
         WHERE id = COALESCE(
           (SELECT id FROM virtual_domains WHERE name = $1 LIMIT 1),
           (SELECT id FROM virtual_domains ORDER BY id ASC LIMIT 1)
         )`,
        [primaryDomain || "test.kalpitevolution.in"]
      ).catch(() => null);
    }

    const res = auth.perms.canAccessAdmin
      ? await query(
          `SELECT d.id, d.name, d.is_verified, d.is_default_signup, d.storage_limit_mb, d.max_users, d.logo_url, d.bimi_vmc_url, d.created_at,
                  COUNT(u.id)::int AS mailbox_count,
                  COALESCE(SUM(u.quota_mb), 0)::int AS allocated_quota_mb
           FROM virtual_domains d
           LEFT JOIN virtual_users u ON u.domain_id = d.id
           GROUP BY d.id
           ORDER BY d.id DESC`
        )
      : await query(
          `SELECT d.id, d.name, d.is_verified, d.is_default_signup, d.storage_limit_mb, d.max_users, d.logo_url, d.bimi_vmc_url, d.created_at,
                  COUNT(u.id)::int AS mailbox_count,
                  COALESCE(SUM(u.quota_mb), 0)::int AS allocated_quota_mb
           FROM virtual_domains d
           LEFT JOIN virtual_users u ON u.domain_id = d.id
           WHERE LOWER(d.name) = $1
           GROUP BY d.id
           ORDER BY d.id DESC`,
          [auth.perms.domain]
        );
    return NextResponse.json({
      ok: true,
      role: auth.perms.role,
      canAccessAdmin: auth.perms.canAccessAdmin,
      isSuperOwner: auth.perms.isSuperOwner,
      domains: res.rows,
    });
  } catch (err) {
    return NextResponse.json(
      {
        ok: false,
        error: err instanceof Error ? err.message : "Failed to fetch domains.",
      },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  const auth = await requirePortalAccess(req, "admin");
  if (!auth.ok) return auth.response;
  if (!isDatabaseConfigured()) {
    return NextResponse.json(
      { ok: false, error: "DATABASE_URL is not configured." },
      { status: 503 }
    );
  }

  try {
    await query(
      `ALTER TABLE virtual_domains ADD COLUMN IF NOT EXISTS storage_limit_mb INTEGER NOT NULL DEFAULT 10240`
    ).catch(() => null);
    await query(
      `ALTER TABLE virtual_domains ADD COLUMN IF NOT EXISTS max_users INTEGER NOT NULL DEFAULT 10`
    ).catch(() => null);
    const { name, storageLimitMb, maxUsers } = await req.json();
    const clean = typeof name === "string" ? name.trim().toLowerCase() : "";
    const parsedStorageMb = Math.max(512, Number(storageLimitMb || 10240));
    const parsedMaxUsers = Math.max(1, Math.round(Number(maxUsers || 10)));
    if (!clean || !clean.includes(".")) {
      return NextResponse.json(
        { ok: false, error: "Valid domain name is required (e.g. company.com)." },
        { status: 400 }
      );
    }

    const res = await query(
      `INSERT INTO virtual_domains (name, storage_limit_mb, max_users)
       VALUES ($1, $2, $3)
       ON CONFLICT (name) DO NOTHING
       RETURNING id, name, is_verified, storage_limit_mb, max_users, created_at`,
      [clean, parsedStorageMb, parsedMaxUsers]
    );

    if (res.rowCount === 0) {
      return NextResponse.json(
        { ok: false, error: "Domain already exists." },
        { status: 409 }
      );
    }

    const sync = await syncStalwartDomain(clean);

    const createdDomain = res.rows[0] as { id: number; name: string };
    const complianceMailboxes: string[] = [];
    for (const localPart of ["postmaster", "abuse"]) {
      const email = `${localPart}@${clean}`;
      const randomPass = randomBytes(18).toString("base64url");
      const passwordHash = await hashPassword(randomPass);
      const inserted = await query(
        `INSERT INTO virtual_users
           (domain_id, email, password, display_name, quota_mb, role, can_access_admin, can_access_owner, allow_whatsapp, allow_unified)
         VALUES ($1, $2, $3, $4, $5, 'user', FALSE, FALSE, FALSE, FALSE)
         ON CONFLICT (email) DO NOTHING
         RETURNING email`,
        [createdDomain.id, email, passwordHash, `${localPart.toUpperCase()} (${clean})`, 512]
      ).catch(() => null);
      if (inserted && inserted.rows.length > 0) {
        complianceMailboxes.push(email);
        await syncStalwartMailbox({
          email,
          password: randomPass,
          displayName: `${localPart.toUpperCase()} (${clean})`,
          quotaMb: 512,
        }).catch(() => null);
      }
    }

    return NextResponse.json(
      {
        ok: true,
        domain: res.rows[0],
        stalwartSynced: sync.synced,
        stalwartNote: sync.reason,
        complianceMailboxes,
      },
      { status: 201 }
    );
  } catch (err) {
    return NextResponse.json(
      {
        ok: false,
        error: err instanceof Error ? err.message : "Failed to create domain.",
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
    await query(
      `ALTER TABLE virtual_domains ADD COLUMN IF NOT EXISTS is_default_signup BOOLEAN NOT NULL DEFAULT FALSE`
    ).catch(() => null);
    await query(
      `ALTER TABLE virtual_domains ADD COLUMN IF NOT EXISTS storage_limit_mb INTEGER NOT NULL DEFAULT 10240`
    ).catch(() => null);
    await query(
      `ALTER TABLE virtual_domains ADD COLUMN IF NOT EXISTS max_users INTEGER NOT NULL DEFAULT 10`
    ).catch(() => null);
    await query(
      `ALTER TABLE virtual_domains ADD COLUMN IF NOT EXISTS logo_url TEXT`
    ).catch(() => null);
    await query(
      `ALTER TABLE virtual_domains ADD COLUMN IF NOT EXISTS bimi_vmc_url TEXT`
    ).catch(() => null);
    const body = await req.json();
    const { defaultDomainId, domainId, storageLimitMb, maxUsers, logoUrl, bimiVmcUrl } = body;

    if (domainId && ("logoUrl" in body || "bimiVmcUrl" in body)) {
      if (!auth.perms.canAccessAdmin) {
        const ownCheck = await query<{ id: number }>(
          `SELECT id FROM virtual_domains WHERE id = $1 AND LOWER(name) = LOWER($2) LIMIT 1`,
          [Number(domainId), auth.perms.domain]
        );
        if (ownCheck.rows.length === 0) {
          return NextResponse.json(
            { ok: false, error: "You can only update branding for your assigned domain." },
            { status: 403 }
          );
        }
      }

      if ("logoUrl" in body) {
        const rawLogo = logoUrl;
        if (rawLogo === null || rawLogo === "") {
          await query(`UPDATE virtual_domains SET logo_url = NULL WHERE id = $1`, [
            Number(domainId),
          ]);
        } else if (typeof rawLogo === "string") {
          const trimmed = rawLogo.trim();
          const isValidData = /^data:image\/(svg\+xml|png|jpeg|jpg|webp|gif);base64,/i.test(trimmed);
          const isValidHttp = /^https:\/\/[^\s]+$/i.test(trimmed);
          if ((!isValidData && !isValidHttp) || trimmed.length > 750_000) {
            return NextResponse.json(
              { ok: false, error: "Logo must be SVG/PNG/JPG/WebP under 500 KB or an https:// URL." },
              { status: 400 }
            );
          }
          await query(`UPDATE virtual_domains SET logo_url = $1 WHERE id = $2`, [
            trimmed,
            Number(domainId),
          ]);
        } else {
          return NextResponse.json(
            { ok: false, error: "Invalid logo format." },
            { status: 400 }
          );
        }
      }

      if ("bimiVmcUrl" in body) {
        const rawVmc = bimiVmcUrl;
        if (rawVmc === null || rawVmc === "") {
          await query(`UPDATE virtual_domains SET bimi_vmc_url = NULL WHERE id = $1`, [
            Number(domainId),
          ]);
        } else if (typeof rawVmc === "string" && /^https:\/\/[^\s]+$/i.test(rawVmc.trim())) {
          await query(`UPDATE virtual_domains SET bimi_vmc_url = $1 WHERE id = $2`, [
            rawVmc.trim(),
            Number(domainId),
          ]);
        } else {
          return NextResponse.json(
            { ok: false, error: "VMC URL must start with https://" },
            { status: 400 }
          );
        }
      }

      return NextResponse.json({ ok: true });
    }

    if (!auth.perms.canAccessAdmin) {
      return NextResponse.json(
        { ok: false, error: "Super Admin permission required for quota/default domain settings." },
        { status: 403 }
      );
    }

    if (domainId && (storageLimitMb !== undefined || maxUsers !== undefined)) {
      const nextLimit =
        storageLimitMb !== undefined ? Math.max(512, Number(storageLimitMb)) : null;
      const nextMaxUsers =
        maxUsers !== undefined ? Math.max(1, Math.round(Number(maxUsers))) : null;
      if (
        (nextLimit !== null && !Number.isFinite(nextLimit)) ||
        (nextMaxUsers !== null && !Number.isFinite(nextMaxUsers))
      ) {
        return NextResponse.json(
          { ok: false, error: "Valid storageLimitMb / maxUsers is required." },
          { status: 400 }
        );
      }
      await query(
        `UPDATE virtual_domains
         SET storage_limit_mb = COALESCE($1, storage_limit_mb),
             max_users = COALESCE($2, max_users)
         WHERE id = $3`,
        [nextLimit, nextMaxUsers, Number(domainId)]
      );
      return NextResponse.json({
        ok: true,
        storageLimitMb: nextLimit,
        maxUsers: nextMaxUsers,
      });
    }

    if (!defaultDomainId) {
      return NextResponse.json(
        { ok: false, error: "domainId + storageLimitMb or defaultDomainId is required." },
        { status: 400 }
      );
    }

    await query("UPDATE virtual_domains SET is_default_signup = FALSE");
    await query(
      "UPDATE virtual_domains SET is_default_signup = TRUE WHERE id = $1",
      [Number(defaultDomainId)]
    );

    return NextResponse.json({ ok: true });
  } catch (err) {
    return NextResponse.json(
      {
        ok: false,
        error:
          err instanceof Error
            ? err.message
            : "Failed to update default signup domain.",
      },
      { status: 500 }
    );
  }
}

export async function DELETE(req: NextRequest) {
  const auth = await requirePortalAccess(req, "admin");
  if (!auth.ok) return auth.response;
  if (!isDatabaseConfigured()) {
    return NextResponse.json(
      { ok: false, error: "DATABASE_URL is not configured." },
      { status: 503 }
    );
  }

  try {
    const body = await req.json().catch(() => ({}));
    const domainId = Number(body?.id || 0);
    const domainNameInput =
      typeof body?.name === "string" ? body.name.trim().toLowerCase() : "";

    if (!domainId && !domainNameInput) {
      return NextResponse.json(
        { ok: false, error: "Domain id or name is required." },
        { status: 400 }
      );
    }

    const domRes = domainId
      ? await query<{ id: number; name: string }>(
          `SELECT id, LOWER(name) AS name FROM virtual_domains WHERE id = $1 LIMIT 1`,
          [domainId]
        )
      : await query<{ id: number; name: string }>(
          `SELECT id, LOWER(name) AS name FROM virtual_domains WHERE LOWER(name) = $1 LIMIT 1`,
          [domainNameInput]
        );

    const target = domRes.rows[0];
    if (!target) {
      return NextResponse.json(
        { ok: false, error: "Domain not found." },
        { status: 404 }
      );
    }

    const primaryDomain = (process.env.MAIL_DOMAIN || "test.kalpitevolution.in")
      .trim()
      .toLowerCase();
    if (target.name === primaryDomain || target.name === auth.perms.domain) {
      return NextResponse.json(
        {
          ok: false,
          error: `Cannot delete primary/active admin domain '${target.name}'.`,
        },
        { status: 400 }
      );
    }

    const domainPattern = `%@${target.name}`;
    const usersRes = await query<{ id: number; email: string }>(
      `SELECT id, email FROM virtual_users WHERE domain_id = $1 OR LOWER(email) LIKE $2`,
      [target.id, domainPattern]
    );

    // 1. Delete all mailboxes and domain principal from Stalwart
    for (const u of usersRes.rows) {
      await deleteStalwartPrincipal(u.email).catch(() => null);
    }
    await deleteStalwartPrincipal(target.name).catch(() => null);

    // 2. Cascade delete all domain-related records in PostgreSQL
    await Promise.all([
      query(
        `DELETE FROM mail_extras WHERE LOWER(user_email) LIKE $1`,
        [domainPattern]
      ).catch(() => null),
      query(
        `DELETE FROM sent_mail_tracking WHERE LOWER(sender_email) LIKE $1`,
        [domainPattern]
      ).catch(() => null),
      query(
        `DELETE FROM unified_contacts WHERE LOWER(owner_email) LIKE $1`,
        [domainPattern]
      ).catch(() => null),
      query(
        `DELETE FROM user_reports WHERE LOWER(reported_by) LIKE $1`,
        [domainPattern]
      ).catch(() => null),
    ]);

    await query(
      `DELETE FROM virtual_users WHERE domain_id = $1 OR LOWER(email) LIKE $2`,
      [target.id, domainPattern]
    );
    await query(`DELETE FROM virtual_domains WHERE id = $1`, [target.id]);

    return NextResponse.json({
      ok: true,
      deletedDomain: target.name,
      deletedMailboxes: usersRes.rows.length,
    });
  } catch (err) {
    return NextResponse.json(
      {
        ok: false,
        error: err instanceof Error ? err.message : "Failed to delete domain.",
      },
      { status: 500 }
    );
  }
}
