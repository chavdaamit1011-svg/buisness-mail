import { NextRequest, NextResponse } from "next/server";
import { isDatabaseConfigured, query } from "@/lib/config/db";
import { signAuthToken, verifyPassword } from "@/lib/services/auth.service";

export async function POST(req: NextRequest) {
  if (!isDatabaseConfigured()) {
    return NextResponse.json(
      { ok: false, error: "DATABASE_URL is not configured." },
      { status: 503 }
    );
  }

  try {
    const { email, password } = await req.json();
    const cleanEmail = typeof email === "string" ? email.trim().toLowerCase() : "";

    if (!cleanEmail || !password) {
      return NextResponse.json(
        { ok: false, error: "Email and password are required." },
        { status: 400 }
      );
    }

    const res = await query<{
      id: number;
      email: string;
      password: string;
      display_name: string | null;
      is_active: boolean;
      role: "admin" | "user";
    }>(
      `SELECT id, email, password, display_name, is_active, role
       FROM virtual_users
       WHERE email = $1`,
      [cleanEmail]
    );

    if (res.rowCount === 0) {
      return NextResponse.json(
        { ok: false, error: "Invalid email or password." },
        { status: 401 }
      );
    }

    const user = res.rows[0];
    if (!user.is_active) {
      return NextResponse.json(
        { ok: false, error: "Mailbox is disabled." },
        { status: 403 }
      );
    }

    const valid = await verifyPassword(String(password), user.password);
    if (!valid) {
      return NextResponse.json(
        { ok: false, error: "Invalid email or password." },
        { status: 401 }
      );
    }

    const token = signAuthToken({
      userId: user.id,
      email: user.email,
      role: user.role,
    });

    const response = NextResponse.json({
      ok: true,
      user: {
        id: user.id,
        email: user.email,
        displayName: user.display_name,
        role: user.role,
      },
      token,
    });

    response.cookies.set("smpt_token", token, {
      httpOnly: true,
      sameSite: "lax",
      path: "/",
      maxAge: 60 * 60 * 24 * 7,
    });

    return response;
  } catch (err) {
    return NextResponse.json(
      {
        ok: false,
        error: err instanceof Error ? err.message : "Login failed.",
      },
      { status: 500 }
    );
  }
}
