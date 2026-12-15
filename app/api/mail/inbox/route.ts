import { NextRequest, NextResponse } from "next/server";
import {
  decryptMailSecret,
  getSessionFromRequest,
  readAccountTokensCookie,
  verifyAuthToken,
} from "@/lib/services/auth.service";
import { fetchImapInbox } from "@/lib/services/imap.service";

export async function GET(req: NextRequest) {
  try {
    const session = getSessionFromRequest(req);
    const folder = req.nextUrl.searchParams.get("folder") || "INBOX";
    const limit = Number(req.nextUrl.searchParams.get("limit") || 25);

    if (folder.toLowerCase() === "all-inboxes") {
      const accountCredsMap = new Map<string, { email: string; pass: string }>();
      const tokens = readAccountTokensCookie(req);
      for (const [, tok] of Object.entries(tokens)) {
        try {
          const decoded = verifyAuthToken(tok);
          const pass = decoded.encryptedPass
            ? decryptMailSecret(decoded.encryptedPass)
            : "";
          if (decoded.email && pass) {
            accountCredsMap.set(decoded.email.toLowerCase(), {
              email: decoded.email,
              pass,
            });
          }
        } catch {
          // skip invalid token
        }
      }
      if (session?.email && session?.password) {
        accountCredsMap.set(session.email.toLowerCase(), {
          email: session.email,
          pass: session.password,
        });
      }

      const accountsList = Array.from(accountCredsMap.values());
      if (accountsList.length === 0) {
        return NextResponse.json({
          ok: true,
          configured: false,
          authenticated: false,
          messages: [],
        });
      }

      const results = await Promise.allSettled(
        accountsList.map(async (acc) => {
          const msgs = await fetchImapInbox(
            { user: acc.email, pass: acc.pass },
            "INBOX",
            limit
          );
          return msgs.map((m) => ({
            ...m,
            accountEmail: acc.email,
          }));
        })
      );

      const merged = results
        .flatMap((r) => (r.status === "fulfilled" ? r.value : []))
        .sort((a, b) => {
          const ta = a.date ? new Date(a.date).getTime() : 0;
          const tb = b.date ? new Date(b.date).getTime() : 0;
          return tb - ta;
        });

      return NextResponse.json({
        ok: true,
        configured: true,
        authenticated: Boolean(session),
        account: "all-inboxes",
        accountsCount: accountsList.length,
        folder,
        messages: merged,
      });
    }

    const user =
      session?.email || process.env.IMAP_USER || process.env.SMTP_USER || "";
    const pass =
      session?.password || process.env.IMAP_PASS || process.env.SMTP_PASS || "";

    if (!user || !pass) {
      return NextResponse.json({
        ok: true,
        configured: false,
        authenticated: Boolean(session),
        messages: [],
      });
    }

    const messages = await fetchImapInbox({ user, pass }, folder, limit);
    return NextResponse.json({
      ok: true,
      configured: true,
      authenticated: Boolean(session),
      account: user,
      folder,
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
    const session = getSessionFromRequest(req);
    const body = await req.json();
    const { host, port, secure, user, pass, mailbox, limit } = body ?? {};

    const resolvedUser =
      user || session?.email || process.env.IMAP_USER || process.env.SMTP_USER;
    const resolvedPass =
      pass || session?.password || process.env.IMAP_PASS || process.env.SMTP_PASS;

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
