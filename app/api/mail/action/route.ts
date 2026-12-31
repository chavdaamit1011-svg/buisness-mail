import { NextRequest, NextResponse } from "next/server";
import { enforceRateLimit } from "@/lib/config/rate-limit";
import { parseJsonObject, validateMailActionInput } from "@/lib/validation/schemas";
import { requireApiSession } from "@/lib/services/api-key.service";
import {
  decryptMailSecret,
  readAccountTokensCookie,
  verifyAuthToken,
} from "@/lib/services/auth.service";
import { resolveSessionMailCreds } from "@/lib/services/google-oauth.service";
import { performImapAction } from "@/lib/services/imap.service";

export async function POST(req: NextRequest) {
  try {
    const limitRes = await enforceRateLimit(req, "api", "mail-action");
    if (limitRes) return limitRes;

    const auth = await requireApiSession(req, "mail_send");
    if (!auth.ok) return auth.response;
    const session = auth.session;

    const parsedBody = await parseJsonObject(req);
    if (!parsedBody.ok) return parsedBody.response;
    const validated = validateMailActionInput(parsedBody.data);
    if (!validated.ok) return validated.response;

    const { folder, uids, action, accountEmail } = validated.data;
    const targetAccount = accountEmail || "";

    let resolved: Awaited<ReturnType<typeof resolveSessionMailCreds>> | null = null;
    if (targetAccount && targetAccount !== session?.email?.toLowerCase()) {
      const tokens = readAccountTokensCookie(req);
      const tok = tokens[targetAccount];
      if (tok) {
        try {
          const decoded = verifyAuthToken(tok);
          const pass = decoded.encryptedPass
            ? decryptMailSecret(decoded.encryptedPass)
            : "";
          const refreshToken = decoded.encryptedRefreshToken
            ? decryptMailSecret(decoded.encryptedRefreshToken)
            : undefined;
          const accessToken = decoded.encryptedAccessToken
            ? decryptMailSecret(decoded.encryptedAccessToken)
            : undefined;
          resolved = await resolveSessionMailCreds({
            email: decoded.email,
            password: pass,
            provider: decoded.provider || "stalwart",
            refreshToken,
            accessToken,
            accessTokenExpiresAt: decoded.accessTokenExpiresAt,
          }).catch(() => null);
        } catch {
          resolved = null;
        }
      }
    }

    if (!resolved && session) {
      resolved = await resolveSessionMailCreds(session);
    }

    const user =
      resolved?.user || process.env.IMAP_USER || process.env.SMTP_USER || "";
    const pass =
      resolved?.pass || process.env.IMAP_PASS || process.env.SMTP_PASS || "";
    const accessToken = resolved?.accessToken;

    if (!user || (!pass && !accessToken)) {
      return NextResponse.json(
        { ok: false, error: "Not authenticated with mailbox." },
        { status: 401 }
      );
    }

    if (!Array.isArray(uids) || uids.length === 0 || !action) {
      return NextResponse.json(
        { ok: false, error: "uids array and action are required." },
        { status: 400 }
      );
    }

    const rawFolder = String(folder || "inbox").trim();
    const isGmailProvider =
      resolved?.provider === "gmail-app" || resolved?.provider === "gmail-oauth";
    const resolvedFolder =
      rawFolder.toLowerCase() === "all-inboxes"
        ? isGmailProvider
          ? "all-mail"
          : "INBOX"
        : rawFolder;

    const numericUids = uids
      .map((id: string | number) => {
        const str = String(id);
        const match = str.match(/-(\d+)$/);
        return Number(match ? match[1] : str.replace(/^imap-/, ""));
      })
      .filter((n: number) => Number.isFinite(n) && n > 0);

    if (numericUids.length > 0) {
      await performImapAction(
        {
          host: resolved?.imapHost,
          port: resolved?.imapPort,
          secure: resolved?.imapSecure,
          user,
          pass,
          accessToken,
        },
        resolvedFolder,
        numericUids,
        action
      );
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
