import { NextRequest, NextResponse } from "next/server";
import { isDatabaseConfigured, query } from "@/lib/config/db";
import { requireAdmin } from "@/lib/services/auth.service";
import { syncStalwartDomain } from "@/lib/services/stalwart.service";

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
    await query(
      `ALTER TABLE virtual_domains ADD COLUMN IF NOT EXISTS is_default_signup BOOLEAN NOT NULL DEFAULT FALSE`
    ).catch(() => null);
    const res = await query(
      "SELECT id, name, is_verified, is_default_signup, created_at FROM virtual_domains ORDER BY id DESC"
    );
    return NextResponse.json({ ok: true, domains: res.rows });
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
  const auth = requireAdmin(req);
  if (!auth.ok) return auth.response;
  if (!isDatabaseConfigured()) {
    return NextResponse.json(
      { ok: false, error: "DATABASE_URL is not configured." },
      { status: 503 }
    );
  }

  try {
    const { name } = await req.json();
    const clean = typeof name === "string" ? name.trim().toLowerCase() : "";
    if (!clean || !clean.includes(".")) {
      return NextResponse.json(
        { ok: false, error: "Valid domain name is required (e.g. company.com)." },
        { status: 400 }
      );
    }

    const res = await query(
      `INSERT INTO virtual_domains (name)
       VALUES ($1)
       ON CONFLICT (name) DO NOTHING
       RETURNING id, name, is_verified, created_at`,
      [clean]
    );

    if (res.rowCount === 0) {
      return NextResponse.json(
        { ok: false, error: "Domain already exists." },
        { status: 409 }
      );
    }

    const sync = await syncStalwartDomain(clean);

    return NextResponse.json(
      {
        ok: true,
        domain: res.rows[0],
        stalwartSynced: sync.synced,
        stalwartNote: sync.reason,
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
  const auth = requireAdmin(req);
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
    const { defaultDomainId } = await req.json();
    if (!defaultDomainId) {
      return NextResponse.json(
        { ok: false, error: "defaultDomainId is required." },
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
