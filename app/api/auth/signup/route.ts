import { NextRequest, NextResponse } from "next/server";
import { isDatabaseConfigured, query } from "@/lib/config/db";
import {
  encryptMailSecret,
  hashPassword,
  readAccountTokensCookie,
  signAccountTokensCookie,
  signAuthToken,
} from "@/lib/services/auth.service";
import { syncStalwartMailbox } from "@/lib/services/stalwart.service";

async function ensureSignupColumns() {
  await query(
    `ALTER TABLE virtual_domains ADD COLUMN IF NOT EXISTS is_default_signup BOOLEAN NOT NULL DEFAULT FALSE`
  ).catch(() => null);
  await query(
    `ALTER TABLE virtual_users ADD COLUMN IF NOT EXISTS recovery_email VARCHAR(255)`
  ).catch(() => null);
}

async function resolveDefaultSignupDomain(): Promise<{
  id: number | null;
  name: string;
}> {
  if (!isDatabaseConfigured()) {
    return {
      id: null,
      name: process.env.DEFAULT_SIGNUP_DOMAIN || "test.kalpitevolution.in",
    };
  }

  await ensureSignupColumns();

  const defRes = await query<{ id: number; name: string }>(
    `SELECT id, name FROM virtual_domains WHERE is_default_signup = TRUE LIMIT 1`
  );
  if (defRes.rows[0]) {
    return defRes.rows[0];
  }

  const testRes = await query<{ id: number; name: string }>(
    `SELECT id, name FROM virtual_domains WHERE name = 'test.kalpitevolution.in' LIMIT 1`
  );
  if (testRes.rows[0]) {
    return testRes.rows[0];
  }

  const firstRes = await query<{ id: number; name: string }>(
    `SELECT id, name FROM virtual_domains ORDER BY id ASC LIMIT 1`
  );
  if (firstRes.rows[0]) {
    return firstRes.rows[0];
  }

  return {
    id: null,
    name: process.env.DEFAULT_SIGNUP_DOMAIN || "test.kalpitevolution.in",
  };
}

export async function GET(req: NextRequest) {
  try {
    const domain = await resolveDefaultSignupDomain();
    const rawUser = (req.nextUrl.searchParams.get("username") || "").trim();

    if (!rawUser) {
      return NextResponse.json({
        ok: true,
        defaultDomain: domain.name,
        valid: true,
        available: null,
        suggestions: [],
      });
    }

    const isValidFormat =
      /^[a-z0-9]+(\.[a-z0-9]+)*$/.test(rawUser) &&
      rawUser.length >= 3 &&
      rawUser.length <= 30;

    // Build clean lowercase candidate(s) for suggestions
    const dotBase = rawUser
      .toLowerCase()
      .replace(/[\s_-]+/g, ".")
      .replace(/[^a-z0-9.]/g, "")
      .replace(/\.{2,}/g, ".")
      .replace(/^\.+|\.+$/g, "");
    const flatBase = dotBase.replace(/\./g, "");

    const candidateList: string[] = [];
    const pushCandidate = (val: string) => {
      if (
        val.length >= 3 &&
        val.length <= 30 &&
        /^[a-z0-9]+(\.[a-z0-9]+)*$/.test(val) &&
        !candidateList.includes(val)
      ) {
        candidateList.push(val);
      }
    };

    if (!isValidFormat) {
      pushCandidate(flatBase);
      pushCandidate(dotBase);
    }
    if (flatBase.length >= 2) {
      pushCandidate(`${flatBase}${Math.floor(100 + Math.random() * 900)}`);
      pushCandidate(`${flatBase}.${Math.floor(10 + Math.random() * 89)}`);
    }

    let taken = false;
    let availableSuggestions: string[] = candidateList.slice(0, 2);

    if (isDatabaseConfigured()) {
      if (isValidFormat) {
        const exists = await query<{ id: number }>(
          `SELECT id FROM virtual_users WHERE email = $1 LIMIT 1`,
          [`${rawUser}@${domain.name}`]
        );
        taken = Boolean(exists.rowCount && exists.rowCount > 0);
      }

      if ((!isValidFormat || taken) && candidateList.length > 0) {
        const checkEmails = candidateList.map((u) => `${u}@${domain.name}`);
        const takenRes = await query<{ email: string }>(
          `SELECT email FROM virtual_users WHERE email = ANY($1)`,
          [checkEmails]
        );
        const takenSet = new Set(takenRes.rows.map((r) => r.email));
        availableSuggestions = candidateList
          .filter((u) => !takenSet.has(`${u}@${domain.name}`))
          .slice(0, 2);
      } else if (isValidFormat && !taken) {
        availableSuggestions = [];
      }
    } else if (isValidFormat) {
      availableSuggestions = [];
    }

    return NextResponse.json({
      ok: true,
      defaultDomain: domain.name,
      valid: isValidFormat,
      available: isValidFormat ? !taken : false,
      suggestions: availableSuggestions,
    });
  } catch (err) {
    return NextResponse.json(
      {
        ok: false,
        error:
          err instanceof Error ? err.message : "Failed to check username.",
      },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  if (!isDatabaseConfigured()) {
    return NextResponse.json(
      { ok: false, error: "DATABASE_URL is not configured." },
      { status: 503 }
    );
  }

  try {
    await ensureSignupColumns();
    const body = await req.json();
    const firstName = String(body.firstName || "").trim();
    const lastName = String(body.lastName || "").trim();
    const rawUsername = String(body.username || "").trim().toLowerCase();
    const cleanUsername = rawUsername.replace(/[^a-z0-9.]/g, "");
    const password = String(body.password || "");
    const recoveryEmail = String(body.recoveryEmail || "").trim().toLowerCase();

    if (!firstName) {
      return NextResponse.json(
        { ok: false, error: "First name is required." },
        { status: 400 }
      );
    }
    if (!cleanUsername || cleanUsername.length < 3) {
      return NextResponse.json(
        {
          ok: false,
          error:
            "Username must be at least 3 characters (letters, numbers, periods).",
        },
        { status: 400 }
      );
    }
    if (password.length < 6) {
      return NextResponse.json(
        { ok: false, error: "Password must be at least 6 characters." },
        { status: 400 }
      );
    }

    const domain = await resolveDefaultSignupDomain();
    let domainId = domain.id;

    if (!domainId) {
      const insertedDom = await query<{ id: number }>(
        `INSERT INTO virtual_domains (name, is_default_signup)
         VALUES ($1, TRUE)
         ON CONFLICT (name) DO UPDATE SET is_default_signup = TRUE
         RETURNING id`,
        [domain.name]
      );
      domainId = insertedDom.rows[0].id;
    }

    const fullEmail = `${cleanUsername}@${domain.name}`;
    const existing = await query<{ id: number }>(
      `SELECT id FROM virtual_users WHERE email = $1 LIMIT 1`,
      [fullEmail]
    );
    if (existing.rowCount && existing.rowCount > 0) {
      return NextResponse.json(
        { ok: false, error: "That username is taken. Try another." },
        { status: 409 }
      );
    }

    const displayName = [firstName, lastName].filter(Boolean).join(" ");
    const passwordHash = await hashPassword(password);

    const userRes = await query<{ id: number }>(
      `INSERT INTO virtual_users (domain_id, email, password, display_name, quota_mb, role, recovery_email)
       VALUES ($1, $2, $3, $4, 5120, 'user', $5)
       RETURNING id`,
      [domainId, fullEmail, passwordHash, displayName, recoveryEmail || null]
    );

    const userId = userRes.rows[0].id;

    await syncStalwartMailbox({
      email: fullEmail,
      password,
      displayName,
      quotaMb: 5120,
    }).catch(() => null);

    const token = signAuthToken({
      userId,
      email: fullEmail,
      role: "user",
      encryptedPass: encryptMailSecret(password),
    });

    const response = NextResponse.json(
      {
        ok: true,
        user: {
          id: userId,
          email: fullEmail,
          displayName,
          role: "user",
        },
      },
      { status: 201 }
    );

    response.cookies.set("smpt_token", token, {
      httpOnly: true,
      sameSite: "lax",
      path: "/",
      maxAge: 60 * 60 * 24 * 7,
    });

    const existingTokens = readAccountTokensCookie(req);
    existingTokens[fullEmail] = token;
    response.cookies.set(
      "onebox_accounts",
      signAccountTokensCookie(existingTokens),
      {
        httpOnly: true,
        sameSite: "lax",
        path: "/",
        maxAge: 60 * 60 * 24 * 7,
      }
    );

    return response;
  } catch (err) {
    return NextResponse.json(
      {
        ok: false,
        error:
          err instanceof Error ? err.message : "Failed to create account.",
      },
      { status: 500 }
    );
  }
}
