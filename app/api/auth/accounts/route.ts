import { NextRequest, NextResponse } from "next/server";
import { isDatabaseConfigured, query } from "@/lib/config/db";
import {
  getSessionFromRequest,
  getStoredAccounts,
  readAccountTokensCookie,
  signAccountTokensCookie,
} from "@/lib/services/auth.service";

export async function GET(req: NextRequest) {
  const active = getSessionFromRequest(req);
  const stored = getStoredAccounts(req);

  // Ensure active session is included in list even if logged in before multi-account cookie existed
  const byEmail = new Map<
    string,
    { email: string; role: string; provider: string }
  >();
  for (const acc of stored) {
    byEmail.set(acc.email.toLowerCase(), {
      email: acc.email,
      role: acc.role,
      provider: acc.provider,
    });
  }
  if (active && !byEmail.has(active.email.toLowerCase())) {
    byEmail.set(active.email.toLowerCase(), {
      email: active.email,
      role: active.role,
      provider: active.provider,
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

  return NextResponse.json({
    ok: true,
    activeEmail,
    accounts: Array.from(byEmail.values()),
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
      const res = NextResponse.json({ ok: true });
      const remaining = Object.entries(tokens);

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
