import { NextRequest, NextResponse } from "next/server";
import { isDatabaseConfigured, query } from "@/lib/config/db";
import {
  getSessionFromRequest,
  readAccountTokensCookie,
  signAccountTokensCookie,
} from "@/lib/services/auth.service";

export async function GET(req: NextRequest) {
  const session = getSessionFromRequest(req);
  if (!session) {
    return NextResponse.json({ ok: true, authenticated: false, user: null });
  }

  if (isDatabaseConfigured()) {
    try {
      const check = await query<{ id: number; role: string }>(
        `SELECT id, role FROM virtual_users WHERE LOWER(email) = $1 LIMIT 1`,
        [session.email.toLowerCase()]
      );
      if (!check.rows[0]) {
        const res = NextResponse.json({
          ok: true,
          authenticated: false,
          revoked: true,
          user: null,
        });
        res.cookies.set("smpt_token", "", {
          httpOnly: true,
          sameSite: "lax",
          path: "/",
          maxAge: 0,
        });
        const tokens = readAccountTokensCookie(req);
        if (tokens[session.email.toLowerCase()]) {
          delete tokens[session.email.toLowerCase()];
          const remaining = Object.keys(tokens);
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
        }
        return res;
      }
    } catch {
      // Keep session if DB temporarily unreachable
    }
  }

  return NextResponse.json({
    ok: true,
    authenticated: true,
    user: {
      email: session.email,
      role: session.role,
    },
  });
}
