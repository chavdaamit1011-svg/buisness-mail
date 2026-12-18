import crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { isDatabaseConfigured, query } from "@/lib/config/db";
import {
  getSessionFromRequest,
  readAccountTokensCookie,
} from "@/lib/services/auth.service";

async function ensureUnifiedContactsTable() {
  if (!isDatabaseConfigured()) return;
  await query(`
    CREATE TABLE IF NOT EXISTS unified_contacts (
      id TEXT PRIMARY KEY,
      owner_email TEXT NOT NULL,
      display_name TEXT NOT NULL,
      email TEXT NOT NULL,
      whatsapp_jid TEXT NOT NULL,
      whatsapp_phone TEXT,
      whatsapp_profile_id TEXT NOT NULL DEFAULT 'default',
      verified BOOLEAN NOT NULL DEFAULT TRUE,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      UNIQUE (owner_email, email, whatsapp_jid)
    );
    CREATE INDEX IF NOT EXISTS idx_unified_contacts_owner
      ON unified_contacts (LOWER(owner_email), updated_at DESC);
  `).catch(() => null);
}

function getOwnerEmails(req: NextRequest): string[] {
  const session = getSessionFromRequest(req);
  if (!session?.email) return [];
  const linked = readAccountTokensCookie(req);
  return Array.from(
    new Set([
      session.email.toLowerCase(),
      ...Object.keys(linked).map((e) => e.trim().toLowerCase()),
    ])
  ).filter(Boolean);
}

export async function GET(req: NextRequest) {
  const session = getSessionFromRequest(req);
  if (!session?.email) {
    return NextResponse.json({ ok: false, error: "Unauthorized" }, { status: 401 });
  }
  if (!isDatabaseConfigured()) {
    return NextResponse.json({ ok: true, contacts: [] });
  }

  await ensureUnifiedContactsTable();
  const owners = getOwnerEmails(req);
  const res = await query<{
    id: string;
    owner_email: string;
    display_name: string;
    email: string;
    whatsapp_jid: string;
    whatsapp_phone: string | null;
    whatsapp_profile_id: string;
    verified: boolean;
    created_at: string;
    updated_at: string;
  }>(
    `SELECT id, owner_email, display_name, email, whatsapp_jid, whatsapp_phone,
            whatsapp_profile_id, verified, created_at, updated_at
     FROM unified_contacts
     WHERE LOWER(owner_email) = ANY($1)
     ORDER BY updated_at DESC`,
    [owners]
  ).catch(() => null);

  return NextResponse.json({
    ok: true,
    contacts: (res?.rows || []).map((r) => ({
      id: r.id,
      ownerEmail: r.owner_email,
      displayName: r.display_name,
      email: r.email,
      whatsappJid: r.whatsapp_jid,
      whatsappPhone: r.whatsapp_phone,
      whatsappProfileId: r.whatsapp_profile_id || "default",
      verified: r.verified,
      createdAt: r.created_at,
      updatedAt: r.updated_at,
    })),
  });
}

export async function POST(req: NextRequest) {
  const session = getSessionFromRequest(req);
  if (!session?.email) {
    return NextResponse.json({ ok: false, error: "Unauthorized" }, { status: 401 });
  }
  if (!isDatabaseConfigured()) {
    return NextResponse.json({ ok: false, error: "Database unavailable" }, { status: 503 });
  }

  const body = await req.json().catch(() => ({}));
  const email = String(body?.email || "").trim().toLowerCase();
  const whatsappJid = String(body?.whatsappJid || "").trim();
  const whatsappPhone = body?.whatsappPhone
    ? String(body.whatsappPhone).replace(/\D/g, "")
    : null;
  const whatsappProfileId = String(body?.whatsappProfileId || "default").trim() || "default";
  const displayName = String(body?.displayName || "").trim();

  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return NextResponse.json(
      { ok: false, error: "Valid real email address is required." },
      { status: 400 }
    );
  }
  if (!whatsappJid || !whatsappJid.includes("@")) {
    return NextResponse.json(
      { ok: false, error: "Valid WhatsApp contact JID is required." },
      { status: 400 }
    );
  }

  await ensureUnifiedContactsTable();
  const id = crypto.randomUUID();
  const ownerEmail = session.email.toLowerCase();
  const finalName = displayName || email.split("@")[0];

  const upserted = await query<{
    id: string;
    owner_email: string;
    display_name: string;
    email: string;
    whatsapp_jid: string;
    whatsapp_phone: string | null;
    whatsapp_profile_id: string;
    verified: boolean;
    created_at: string;
    updated_at: string;
  }>(
    `INSERT INTO unified_contacts
       (id, owner_email, display_name, email, whatsapp_jid, whatsapp_phone, whatsapp_profile_id, verified)
     VALUES ($1, $2, $3, $4, $5, $6, $7, TRUE)
     ON CONFLICT (owner_email, email, whatsapp_jid) DO UPDATE
       SET display_name = EXCLUDED.display_name,
           whatsapp_phone = COALESCE(EXCLUDED.whatsapp_phone, unified_contacts.whatsapp_phone),
           whatsapp_profile_id = EXCLUDED.whatsapp_profile_id,
           updated_at = NOW()
     RETURNING id, owner_email, display_name, email, whatsapp_jid, whatsapp_phone,
               whatsapp_profile_id, verified, created_at, updated_at`,
    [id, ownerEmail, finalName, email, whatsappJid, whatsappPhone, whatsappProfileId]
  );

  const row = upserted.rows[0];
  return NextResponse.json({
    ok: true,
    contact: {
      id: row.id,
      ownerEmail: row.owner_email,
      displayName: row.display_name,
      email: row.email,
      whatsappJid: row.whatsapp_jid,
      whatsappPhone: row.whatsapp_phone,
      whatsappProfileId: row.whatsapp_profile_id,
      verified: row.verified,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    },
  });
}

export async function DELETE(req: NextRequest) {
  const session = getSessionFromRequest(req);
  if (!session?.email) {
    return NextResponse.json({ ok: false, error: "Unauthorized" }, { status: 401 });
  }
  const id = req.nextUrl.searchParams.get("id")?.trim() || "";
  if (!id) {
    return NextResponse.json({ ok: false, error: "Contact id is required" }, { status: 400 });
  }
  if (isDatabaseConfigured()) {
    await ensureUnifiedContactsTable();
    const owners = getOwnerEmails(req);
    await query(
      `DELETE FROM unified_contacts WHERE id = $1 AND LOWER(owner_email) = ANY($2)`,
      [id, owners]
    );
  }
  return NextResponse.json({ ok: true });
}
