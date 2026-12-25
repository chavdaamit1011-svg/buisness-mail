import crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { isDatabaseConfigured, query } from "@/lib/config/db";
import { requireApiSession } from "@/lib/services/api-key.service";
import {
  getUserPermissions,
  readAccountTokensCookie,
} from "@/lib/services/auth.service";
import {
  getWhatsAppState,
  hasSavedWhatsAppSession,
} from "@/lib/services/whatsapp.service";

function getUnifiedEnvScope(req: NextRequest): "local" | "live" {
  const rawHost = (
    req.headers.get("x-forwarded-host") ||
    req.headers.get("host") ||
    ""
  )
    .split(",")[0]
    .trim()
    .toLowerCase();
  const hostOnly = rawHost.split(":")[0];
  if (
    !hostOnly ||
    hostOnly === "localhost" ||
    hostOnly === "127.0.0.1" ||
    hostOnly === "::1" ||
    hostOnly.startsWith("192.168.") ||
    hostOnly.startsWith("10.")
  ) {
    return "local";
  }
  return "live";
}

function resolveWhatsAppUserKey(
  req: NextRequest,
  primaryEmail: string,
  profileId = "default"
): string {
  if (profileId !== "default") {
    return `${primaryEmail}::${profileId}`;
  }
  if (hasSavedWhatsAppSession(primaryEmail)) return primaryEmail;
  const linked = readAccountTokensCookie(req);
  for (const linkedEmail of Object.keys(linked)) {
    if (
      linkedEmail.toLowerCase() !== primaryEmail.toLowerCase() &&
      hasSavedWhatsAppSession(linkedEmail)
    ) {
      return linkedEmail;
    }
  }
  return primaryEmail;
}

async function ensureUnifiedContactsTable() {
  if (!isDatabaseConfigured()) return;
  await query(`
    CREATE TABLE IF NOT EXISTS unified_contacts (
      id TEXT PRIMARY KEY,
      owner_email TEXT NOT NULL,
      display_name TEXT NOT NULL,
      email TEXT NOT NULL,
      emails JSONB NOT NULL DEFAULT '[]'::jsonb,
      whatsapp_jid TEXT NOT NULL,
      whatsapp_phone TEXT,
      whatsapp_profile_id TEXT NOT NULL DEFAULT 'default',
      env_scope TEXT NOT NULL DEFAULT 'live',
      verified BOOLEAN NOT NULL DEFAULT TRUE,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    ALTER TABLE unified_contacts
      ADD COLUMN IF NOT EXISTS emails JSONB NOT NULL DEFAULT '[]'::jsonb;
    ALTER TABLE unified_contacts
      ADD COLUMN IF NOT EXISTS env_scope TEXT NOT NULL DEFAULT 'live';
    ALTER TABLE unified_contacts
      DROP CONSTRAINT IF EXISTS unified_contacts_owner_email_whatsapp_jid_key;
    CREATE UNIQUE INDEX IF NOT EXISTS idx_unified_contacts_scope_owner_jid
      ON unified_contacts (env_scope, LOWER(owner_email), whatsapp_jid);
    CREATE INDEX IF NOT EXISTS idx_unified_contacts_owner
      ON unified_contacts (env_scope, LOWER(owner_email), updated_at DESC);
  `).catch(() => null);
}

function getOwnerEmails(req: NextRequest, primaryEmail: string): string[] {
  const linked = readAccountTokensCookie(req);
  return Array.from(
    new Set([
      primaryEmail.toLowerCase(),
      ...Object.keys(linked).map((e) => e.trim().toLowerCase()),
    ])
  ).filter(Boolean);
}

async function detectOneBoxEmails(emails: string[]): Promise<string[]> {
  if (!isDatabaseConfigured() || emails.length === 0) return [];
  const clean = Array.from(new Set(emails.map((e) => e.trim().toLowerCase()).filter(Boolean)));
  const domains = Array.from(
    new Set(clean.map((e) => e.split("@")[1] || "").filter(Boolean))
  );
  const [usersRes, domainsRes] = await Promise.all([
    query<{ email: string }>(
      `SELECT LOWER(email) AS email FROM virtual_users WHERE LOWER(email) = ANY($1)`,
      [clean]
    ).catch(() => null),
    domains.length > 0
      ? query<{ name: string }>(
          `SELECT LOWER(name) AS name FROM virtual_domains WHERE LOWER(name) = ANY($1)`,
          [domains]
        ).catch(() => null)
      : Promise.resolve(null),
  ]);
  const userSet = new Set((usersRes?.rows || []).map((r) => r.email));
  const domainSet = new Set((domainsRes?.rows || []).map((r) => r.name));
  return clean.filter((e) => {
    const dom = e.split("@")[1] || "";
    return userSet.has(e) || domainSet.has(dom);
  });
}

export async function GET(req: NextRequest) {
  const auth = await requireApiSession(req, "unified");
  if (!auth.ok) return auth.response;
  const session = auth.session;
  const perms = await getUserPermissions(session.email, session.role);
  if (!perms.allowUnified) {
    return NextResponse.json(
      { ok: false, error: "Unified Messenger access is disabled for this account." },
      { status: 403 }
    );
  }
  if (!isDatabaseConfigured()) {
    return NextResponse.json({ ok: true, contacts: [], oneboxDomains: [] });
  }

  await ensureUnifiedContactsTable();
  const envScope = getUnifiedEnvScope(req);
  const waUserKey = resolveWhatsAppUserKey(req, session.email);
  const whatsappConnected = getWhatsAppState(waUserKey).status === "connected";
  const owners = getOwnerEmails(req, session.email);
  const [res, domainsRes] = await Promise.all([
    query<{
      id: string;
      owner_email: string;
      display_name: string;
      email: string;
      emails: string[] | null;
      whatsapp_jid: string;
      whatsapp_phone: string | null;
      whatsapp_profile_id: string;
      verified: boolean;
      created_at: string;
      updated_at: string;
    }>(
      `SELECT id, owner_email, display_name, email, emails, whatsapp_jid, whatsapp_phone,
              whatsapp_profile_id, verified, created_at, updated_at
       FROM unified_contacts
       WHERE env_scope = $1 AND LOWER(owner_email) = ANY($2)
       ORDER BY updated_at DESC`,
      [envScope, owners]
    ).catch(() => null),
    query<{ name: string }>(`SELECT LOWER(name) AS name FROM virtual_domains`).catch(() => null),
  ]);

  const allLinkedEmails: string[] = [];
  const rows = res?.rows || [];
  for (const r of rows) {
    const list = Array.isArray(r.emails) && r.emails.length > 0 ? r.emails : [r.email];
    for (const em of list) {
      if (em) allLinkedEmails.push(em.toLowerCase());
    }
  }
  const oneboxEmailSet = new Set(await detectOneBoxEmails(allLinkedEmails));

  return NextResponse.json({
    ok: true,
    whatsappConnected,
    oneboxDomains: (domainsRes?.rows || []).map((d) => d.name),
    contacts: rows.map((r) => {
      const emailsList = Array.from(
        new Set(
          (Array.isArray(r.emails) && r.emails.length > 0 ? r.emails : [r.email])
            .map((e) => String(e || "").trim().toLowerCase())
            .filter(Boolean)
        )
      );
      return {
        id: r.id,
        ownerEmail: r.owner_email,
        displayName: r.display_name,
        email: emailsList[0] || r.email,
        emails: emailsList,
        oneboxEmails: emailsList.filter((e) => oneboxEmailSet.has(e)),
        whatsappJid: r.whatsapp_jid,
        whatsappPhone: r.whatsapp_phone,
        whatsappProfileId: r.whatsapp_profile_id || "default",
        verified: r.verified,
        createdAt: r.created_at,
        updatedAt: r.updated_at,
      };
    }),
  });
}

export async function POST(req: NextRequest) {
  const auth = await requireApiSession(req, "unified");
  if (!auth.ok) return auth.response;
  const session = auth.session;
  const perms = await getUserPermissions(session.email, session.role);
  if (!perms.allowUnified) {
    return NextResponse.json(
      { ok: false, error: "Unified Messenger access is disabled for this account." },
      { status: 403 }
    );
  }
  if (!isDatabaseConfigured()) {
    return NextResponse.json({ ok: false, error: "Database unavailable" }, { status: 503 });
  }

  const body = await req.json().catch(() => ({}));
  const rawEmails: string[] = Array.isArray(body?.emails)
    ? body.emails.map((e: unknown) => String(e || "").trim().toLowerCase())
    : body?.email
    ? [String(body.email).trim().toLowerCase()]
    : [];
  const emails = Array.from(
    new Set(rawEmails.filter((e) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e)))
  );

  const rawWhatsappJid = String(body?.whatsappJid || "").trim();
  const whatsappPhone = body?.whatsappPhone
    ? String(body.whatsappPhone).replace(/\D/g, "")
    : null;
  const whatsappProfileId = String(body?.whatsappProfileId || "default").trim() || "default";
  const displayName = String(body?.displayName || "").trim();

  if (emails.length === 0) {
    return NextResponse.json(
      { ok: false, error: "At least one valid email address is required." },
      { status: 400 }
    );
  }

  const envScope = getUnifiedEnvScope(req);
  const waUserKey = resolveWhatsAppUserKey(req, session.email, whatsappProfileId);
  const whatsappConnected = getWhatsAppState(waUserKey).status === "connected";
  const isRealWhatsAppJid =
    Boolean(rawWhatsappJid) && rawWhatsappJid.includes("@") && !rawWhatsappJid.startsWith("email:");

  if (isRealWhatsAppJid && !whatsappConnected) {
    return NextResponse.json(
      {
        ok: false,
        error:
          "Connect WhatsApp in the WhatsApp tab first to link a WhatsApp number + email. Without WhatsApp connected, you can save Multi-Email contacts only.",
      },
      { status: 400 }
    );
  }

  const primaryEmail = emails[0];
  const whatsappJid = isRealWhatsAppJid
    ? rawWhatsappJid
    : `email:${crypto
        .createHash("sha1")
        .update(emails.slice().sort().join(","))
        .digest("hex")
        .slice(0, 16)}`;

  await ensureUnifiedContactsTable();
  const id = crypto.randomUUID();
  const ownerEmail = session.email.toLowerCase();
  const finalName = displayName || primaryEmail.split("@")[0];

  const existingRes = await query<{ id: string }>(
    `SELECT id FROM unified_contacts WHERE env_scope = $1 AND LOWER(owner_email) = $2 AND whatsapp_jid = $3 LIMIT 1`,
    [envScope, ownerEmail, whatsappJid]
  ).catch(() => null);
  const existingId = existingRes?.rows[0]?.id;

  let row;
  if (existingId) {
    const upd = await query<{
      id: string;
      owner_email: string;
      display_name: string;
      email: string;
      emails: string[];
      whatsapp_jid: string;
      whatsapp_phone: string | null;
      whatsapp_profile_id: string;
      verified: boolean;
      created_at: string;
      updated_at: string;
    }>(
      `UPDATE unified_contacts
       SET display_name = $2,
           email = $3,
           emails = $4::jsonb,
           whatsapp_phone = COALESCE($5, whatsapp_phone),
           whatsapp_profile_id = $6,
           verified = $7,
           updated_at = NOW()
       WHERE id = $1
       RETURNING id, owner_email, display_name, email, emails, whatsapp_jid, whatsapp_phone,
                 whatsapp_profile_id, verified, created_at, updated_at`,
      [
        existingId,
        finalName,
        primaryEmail,
        JSON.stringify(emails),
        isRealWhatsAppJid ? whatsappPhone : null,
        whatsappProfileId,
        isRealWhatsAppJid,
      ]
    );
    row = upd.rows[0];
  } else {
    const ins = await query<{
      id: string;
      owner_email: string;
      display_name: string;
      email: string;
      emails: string[];
      whatsapp_jid: string;
      whatsapp_phone: string | null;
      whatsapp_profile_id: string;
      verified: boolean;
      created_at: string;
      updated_at: string;
    }>(
      `INSERT INTO unified_contacts
         (id, owner_email, display_name, email, emails, whatsapp_jid, whatsapp_phone, whatsapp_profile_id, env_scope, verified)
       VALUES ($1, $2, $3, $4, $5::jsonb, $6, $7, $8, $9, $10)
       RETURNING id, owner_email, display_name, email, emails, whatsapp_jid, whatsapp_phone,
                 whatsapp_profile_id, verified, created_at, updated_at`,
      [
        id,
        ownerEmail,
        finalName,
        primaryEmail,
        JSON.stringify(emails),
        whatsappJid,
        isRealWhatsAppJid ? whatsappPhone : null,
        whatsappProfileId,
        envScope,
        isRealWhatsAppJid,
      ]
    );
    row = ins.rows[0];
  }

  const oneboxEmails = await detectOneBoxEmails(emails);
  return NextResponse.json({
    ok: true,
    contact: {
      id: row.id,
      ownerEmail: row.owner_email,
      displayName: row.display_name,
      email: primaryEmail,
      emails,
      oneboxEmails,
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
  const auth = await requireApiSession(req, "unified");
  if (!auth.ok) return auth.response;
  const session = auth.session;
  const id = req.nextUrl.searchParams.get("id")?.trim() || "";
  if (!id) {
    return NextResponse.json({ ok: false, error: "Contact id is required" }, { status: 400 });
  }
  if (isDatabaseConfigured()) {
    await ensureUnifiedContactsTable();
    const envScope = getUnifiedEnvScope(req);
    const owners = getOwnerEmails(req, session.email);
    await query(
      `DELETE FROM unified_contacts WHERE id = $1 AND env_scope = $2 AND LOWER(owner_email) = ANY($3)`,
      [id, envScope, owners]
    );
  }
  return NextResponse.json({ ok: true });
}
