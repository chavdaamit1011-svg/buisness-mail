import { NextRequest, NextResponse } from "next/server";
import { isDatabaseConfigured, query } from "@/lib/config/db";
import {
  getSessionFromRequest,
  getStoredAccounts,
  readAccountTokensCookie,
  signAccountTokensCookie,
} from "@/lib/services/auth.service";
import { getStoredGoogleOAuthAccount } from "@/lib/services/google-oauth.service";

export async function GET(req: NextRequest) {
  const active = getSessionFromRequest(req);
  const stored = getStoredAccounts(req);

  // Ensure active session is included in list even if logged in before multi-account cookie existed
  const byEmail = new Map<
    string,
    {
      email: string;
      role: string;
      provider: string;
      displayName?: string | null;
      avatarUrl?: string | null;
    }
  >();
  for (const acc of stored) {
    byEmail.set(acc.email.toLowerCase(), {
      email: acc.email,
      role: acc.role,
      provider: acc.provider,
      displayName: undefined,
      avatarUrl: undefined,
    });
  }
  if (active && !byEmail.has(active.email.toLowerCase())) {
    byEmail.set(active.email.toLowerCase(), {
      email: active.email,
      role: active.role,
      provider: active.provider,
      displayName: active.displayName,
      avatarUrl: active.avatarUrl,
    });
  }

  let activeEmail: string | null = active?.email || null;
  const stalwartEmails = Array.from(byEmail.entries())
    .filter(([, meta]) => meta.provider === "stalwart")
    .map(([em]) => em);

  if (isDatabaseConfigured() && stalwartEmails.length > 0) {
    try {
      const existingRes = await query<{ email: string }>(
        `SELECT LOWER(email) AS email FROM virtual_users WHERE LOWER(email) = ANY($1)`,
        [stalwartEmails]
      );
      const validSet = new Set(existingRes.rows.map((r) => r.email));
      let pruned = false;
      const tokens = readAccountTokensCookie(req);

      for (const em of stalwartEmails) {
        if (!validSet.has(em)) {
          byEmail.delete(em);
          if (tokens[em]) {
            delete tokens[em];
            pruned = true;
          }
          if (activeEmail && activeEmail.toLowerCase() === em) {
            activeEmail = null;
          }
        }
      }

      if (pruned || (active && !activeEmail)) {
        const remaining = Object.keys(tokens);
        if (active && !activeEmail && remaining.length > 0) {
          activeEmail = remaining[0];
        }

        const res = NextResponse.json({
          ok: true,
          activeEmail,
          accounts: Array.from(byEmail.values()),
        });
        res.cookies.set(
          "onebox_accounts",
          remaining.length > 0 ? signAccountTokensCookie(tokens) : "",
          {
            httpOnly: true,
            sameSite: "lax",
            path: "/",
            maxAge: remaining.length > 0 ? 60 * 60 * 24 * 7 : 0,
          }
        );
        if (active && remaining.length > 0 && activeEmail && tokens[activeEmail]) {
          res.cookies.set("smpt_token", tokens[activeEmail], {
            httpOnly: true,
            sameSite: "lax",
            path: "/",
            maxAge: 60 * 60 * 24 * 7,
          });
        } else if (active && !activeEmail) {
          res.cookies.set("smpt_token", "", {
            httpOnly: true,
            sameSite: "lax",
            path: "/",
            maxAge: 0,
          });
        }
        return res;
      }
    } catch {
      // Keep existing accounts if DB check fails transiently
    }
  }

  if (isDatabaseConfigured()) {
    const stalwartEmails = Array.from(byEmail.entries())
      .filter(([, meta]) => meta.provider === "stalwart")
      .map(([email]) => email);
    if (stalwartEmails.length > 0) {
      const profileRes = await query<{
        email: string;
        display_name: string | null;
        avatar_url: string | null;
      }>(
        `SELECT LOWER(u.email) AS email, u.display_name, COALESCE(NULLIF(u.avatar_url, ''), d.logo_url) AS avatar_url
         FROM virtual_users u
         LEFT JOIN virtual_domains d ON d.id = u.domain_id
         WHERE LOWER(u.email) = ANY($1)`,
        [stalwartEmails]
      ).catch(() => null);
      for (const profile of profileRes?.rows || []) {
        const account = byEmail.get(profile.email);
        if (account) {
          account.displayName = profile.display_name;
          account.avatarUrl = profile.avatar_url;
        }
      }
    }
  }

  const accounts = await Promise.all(
    Array.from(byEmail.values()).map(async (account) => {
      if (account.provider === "gmail-oauth") {
        const profile = await getStoredGoogleOAuthAccount(account.email).catch(
          () => null
        );
        if (profile) {
          account.displayName = profile.displayName || account.displayName;
          account.avatarUrl = profile.avatarUrl ?? account.avatarUrl;
        }
      }
      return account;
    })
  );

  return NextResponse.json({
    ok: true,
    activeEmail,
    accounts,
  });
}

export async function POST(req: NextRequest) {
  try {
    const { action, email } = await req.json();
    const targetEmail = typeof email === "string" ? email.trim().toLowerCase() : "";
    if (!targetEmail) {
      return NextResponse.json(
        { ok: false, error: "Account email is required." },
        { status: 400 }
      );
    }

    const tokens = readAccountTokensCookie(req);

    if (action === "switch") {
      const targetToken = tokens[targetEmail];
      if (!targetToken) {
        return NextResponse.json(
          { ok: false, error: "Session expired. Please sign in again." },
          { status: 401 }
        );
      }

      const res = NextResponse.json({ ok: true, email: targetEmail });
      res.cookies.set("smpt_token", targetToken, {
        httpOnly: true,
        sameSite: "lax",
        path: "/",
        maxAge: 60 * 60 * 24 * 7,
      });
      return res;
    }

    if (action === "remove") {
      delete tokens[targetEmail];
      const active = getSessionFromRequest(req);
      const remaining = Object.entries(tokens);
      const nextActiveEmail =
        active?.email.toLowerCase() === targetEmail
          ? remaining[0]?.[0] || null
          : active?.email.toLowerCase() || remaining[0]?.[0] || null;
      const res = NextResponse.json({
        ok: true,
        activeEmail: nextActiveEmail,
        remainingCount: remaining.length,
      });

      if (remaining.length > 0) {
        res.cookies.set("onebox_accounts", signAccountTokensCookie(tokens), {
          httpOnly: true,
          sameSite: "lax",
          path: "/",
          maxAge: 60 * 60 * 24 * 7,
        });
        if (active?.email.toLowerCase() === targetEmail) {
          res.cookies.set("smpt_token", remaining[0][1], {
            httpOnly: true,
            sameSite: "lax",
            path: "/",
            maxAge: 60 * 60 * 24 * 7,
          });
        }
      } else {
        res.cookies.set("onebox_accounts", "", {
          httpOnly: true,
          sameSite: "lax",
          path: "/",
          maxAge: 0,
        });
        if (active?.email.toLowerCase() === targetEmail) {
          res.cookies.set("smpt_token", "", {
            httpOnly: true,
            sameSite: "lax",
            path: "/",
            maxAge: 0,
          });
        }
      }
      return res;
    }

    return NextResponse.json(
      { ok: false, error: "Unsupported action." },
      { status: 400 }
    );
  } catch (err) {
    return NextResponse.json(
      {
        ok: false,
        error: err instanceof Error ? err.message : "Account switch failed.",
      },
      { status: 500 }
    );
  }
}
