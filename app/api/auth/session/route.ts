import { NextRequest, NextResponse } from "next/server";
import { getSessionFromRequest } from "@/lib/services/auth.service";

export async function GET(req: NextRequest) {
  const session = getSessionFromRequest(req);
  if (!session) {
    return NextResponse.json({ ok: true, authenticated: false, user: null });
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
