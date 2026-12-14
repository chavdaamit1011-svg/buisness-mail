import { NextRequest, NextResponse } from "next/server";
import { isDatabaseConfigured, query } from "@/lib/config/db";
import { requireAdmin } from "@/lib/services/auth.service";
import { verifyDomainDns } from "@/lib/services/dns.service";

export async function POST(req: NextRequest) {
  const auth = requireAdmin(req);
  if (!auth.ok) return auth.response;
  try {
    const { domain, selector } = await req.json();
    if (!domain || typeof domain !== "string") {
      return NextResponse.json(
        { ok: false, error: "Domain is required." },
        { status: 400 }
      );
    }

    if (auth.role === "admin" && domain.trim().toLowerCase() !== auth.domain) {
      return NextResponse.json(
        { ok: false, error: "Forbidden: You can only verify your own domain." },
        { status: 403 }
      );
    }

    const status = await verifyDomainDns(domain, selector || "mail");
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
