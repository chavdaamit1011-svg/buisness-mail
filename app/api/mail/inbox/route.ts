import { NextRequest, NextResponse } from "next/server";
import { fetchImapInbox } from "@/lib/services/imap.service";

export async function GET(req: NextRequest) {
  try {
    const user = process.env.IMAP_USER || process.env.SMTP_USER || "";
    const pass = process.env.IMAP_PASS || process.env.SMTP_PASS || "";

    if (!user || !pass) {
      return NextResponse.json({
        ok: true,
        configured: false,
        messages: [],
      });
    }

    const mailbox = req.nextUrl.searchParams.get("mailbox") || "INBOX";
    const limit = Number(req.nextUrl.searchParams.get("limit") || 25);

    const messages = await fetchImapInbox({ user, pass }, mailbox, limit);
    return NextResponse.json({
      ok: true,
      configured: true,
      account: user,
      messages,
    });
  } catch (err) {
    return NextResponse.json(
      {
        ok: false,
        error:
          err instanceof Error
            ? err.message
            : "Failed to fetch IMAP inbox.",
      },
      { status: 502 }
    );
  }
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const { host, port, secure, user, pass, mailbox, limit } = body ?? {};

    const resolvedUser = user || process.env.IMAP_USER || process.env.SMTP_USER;
    const resolvedPass = pass || process.env.IMAP_PASS || process.env.SMTP_PASS;

    if (!resolvedUser || !resolvedPass) {
      return NextResponse.json(
        { ok: false, error: "IMAP user and password are required." },
        { status: 400 }
      );
    }

    const messages = await fetchImapInbox(
      { host, port, secure, user: resolvedUser, pass: resolvedPass },
      mailbox || "INBOX",
      Number(limit || 25)
    );

    return NextResponse.json({ ok: true, configured: true, messages });
  } catch (err) {
    return NextResponse.json(
      {
        ok: false,
        error:
          err instanceof Error
            ? err.message
            : "Failed to connect to IMAP server.",
      },
      { status: 502 }
    );
  }
}
