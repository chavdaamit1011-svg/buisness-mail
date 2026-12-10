import { NextRequest, NextResponse } from "next/server";
import { getSessionFromRequest } from "@/lib/services/auth.service";
import { performImapAction } from "@/lib/services/imap.service";

export async function POST(req: NextRequest) {
  try {
    const session = getSessionFromRequest(req);
    const user =
      session?.email || process.env.IMAP_USER || process.env.SMTP_USER || "";
    const pass =
      session?.password || process.env.IMAP_PASS || process.env.SMTP_PASS || "";

    if (!user || !pass) {
      return NextResponse.json(
        { ok: false, error: "Not authenticated with mailbox." },
        { status: 401 }
      );
    }

    const { folder, uids, action } = await req.json();
    if (!Array.isArray(uids) || uids.length === 0 || !action) {
      return NextResponse.json(
        { ok: false, error: "uids array and action are required." },
        { status: 400 }
      );
    }

    const numericUids = uids
      .map((id: string | number) => Number(String(id).replace(/^imap-/, "")))
      .filter((n: number) => Number.isFinite(n) && n > 0);

    if (numericUids.length > 0) {
      await performImapAction({ user, pass }, folder || "inbox", numericUids, action);
    }

    return NextResponse.json({ ok: true });
  } catch (err) {
    return NextResponse.json(
      {
        ok: false,
        error: err instanceof Error ? err.message : "IMAP action failed.",
      },
      { status: 502 }
    );
  }
}
