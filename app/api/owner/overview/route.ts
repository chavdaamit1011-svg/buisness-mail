import { NextRequest, NextResponse } from "next/server";
import { isDatabaseConfigured, query } from "@/lib/config/db";
import { requireOwnerOrAdmin } from "@/lib/services/auth.service";
import { verifyDomainDns } from "@/lib/services/dns.service";
import { isStalwartApiConfigured } from "@/lib/services/stalwart.service";

export async function GET(req: NextRequest) {
  const auth = requireOwnerOrAdmin(req);
  if (!auth.ok) return auth.response;

  if (!isDatabaseConfigured()) {
    return NextResponse.json(
      { ok: false, error: "DATABASE_URL is not configured." },
      { status: 503 }
    );
  }

  try {
    const [domainRes, usersRes, reportsRes] = await Promise.all([
      query<{
        id: number;
        name: string;
        is_verified: boolean;
        created_at: string;
      }>(
        `SELECT id, name, is_verified, created_at
         FROM virtual_domains
         WHERE name = $1
         LIMIT 1`,
        [auth.domain]
      ),
      query<{
        id: number;
        email: string;
        display_name: string | null;
        quota_mb: number;
        is_active: boolean;
        role: string;
        created_at: string;
      }>(
        `SELECT u.id, u.email, u.display_name, u.quota_mb, u.is_active, u.role, u.created_at
         FROM virtual_users u
         JOIN virtual_domains d ON d.id = u.domain_id
         WHERE d.name = $1
         ORDER BY u.id DESC`,
        [auth.domain]
      ),
      query<{
        id: number;
        report_type: string;
        reported_sender: string;
        reporter_email: string;
        subject: string | null;
        snippet: string | null;
        created_at: string;
      }>(
        `SELECT id, report_type, reported_sender, reporter_email, subject, snippet, created_at
         FROM mail_reports
         WHERE reported_sender ILIKE $1 OR reporter_email ILIKE $1
         ORDER BY id DESC
         LIMIT 50`,
        [`%@${auth.domain}`]
      ).catch(() => ({ rows: [] })),
    ]);

    return NextResponse.json({
      ok: true,
      ownerEmail: auth.email,
      domainName: auth.domain,
      domain: domainRes.rows[0] || null,
      users: usersRes.rows,
      reports: reportsRes.rows,
      stalwartApiConfigured: isStalwartApiConfigured(),
    });
  } catch (err) {
    return NextResponse.json(
      {
        ok: false,
        error:
          err instanceof Error ? err.message : "Failed to load owner overview.",
      },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  const auth = requireOwnerOrAdmin(req);
  if (!auth.ok) return auth.response;

  try {
    const body = await req.json().catch(() => ({}));
    const selector =
      typeof body?.selector === "string" && body.selector.trim()
        ? body.selector.trim()
        : "mail";

    const status = await verifyDomainDns(auth.domain, selector);
    const allValid = status.mx.valid && status.spf.valid && status.dmarc.valid;

    if (isDatabaseConfigured()) {
      await query(
        "UPDATE virtual_domains SET is_verified = $1 WHERE name = $2",
        [allValid, status.domain]
      ).catch(() => {});
    }

    return NextResponse.json({ ok: true, verified: allValid, dns: status });
  } catch (err) {
    return NextResponse.json(
      {
        ok: false,
        error: err instanceof Error ? err.message : "DNS verification failed.",
      },
      { status: 500 }
    );
  }
}
