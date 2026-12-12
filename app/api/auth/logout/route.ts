import { NextRequest, NextResponse } from "next/server";
import {
  getSessionFromRequest,
  readAccountTokensCookie,
  signAccountTokensCookie,
} from "@/lib/services/auth.service";

export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => ({}));
  const signOutAll = Boolean(body?.all);
  const res = NextResponse.json({ ok: true });

  if (signOutAll) {
    res.cookies.set("smpt_token", "", {
      httpOnly: true,
      sameSite: "lax",
      path: "/",
      maxAge: 0,
    });
    res.cookies.set("onebox_accounts", "", {
      httpOnly: true,
      sameSite: "lax",
      path: "/",
      maxAge: 0,
    });
    return res;
  }

  const active = getSessionFromRequest(req);
  const tokens = readAccountTokensCookie(req);
  if (active?.email) {
    delete tokens[active.email.toLowerCase()];
  }

  const remaining = Object.entries(tokens);
  if (remaining.length > 0) {
    const [, nextToken] = remaining[0];
    res.cookies.set("smpt_token", nextToken, {
      httpOnly: true,
      sameSite: "lax",
      path: "/",
      maxAge: 60 * 60 * 24 * 7,
    });
    res.cookies.set("onebox_accounts", signAccountTokensCookie(tokens), {
      httpOnly: true,
      sameSite: "lax",
      path: "/",
      maxAge: 60 * 60 * 24 * 7,
    });
  } else {
    res.cookies.set("smpt_token", "", {
      httpOnly: true,
      sameSite: "lax",
      path: "/",
      maxAge: 0,
    });
    res.cookies.set("onebox_accounts", "", {
      httpOnly: true,
      sameSite: "lax",
      path: "/",
      maxAge: 0,
    });
  }

  return res;
}
