import { NextRequest, NextResponse } from "next/server";
import { isDatabaseConfigured, query } from "@/lib/config/db";
import { requireApiSession } from "@/lib/services/api-key.service";
import {
  decryptMailSecret,
  readAccountTokensCookie,
  verifyAuthToken,
} from "@/lib/services/auth.service";
import { resolveSessionMailCreds } from "@/lib/services/google-oauth.service";
import {
  fetchImapCategoryCounts,
  fetchImapInbox,
  fetchImapInboxPage,
  type ImapCategoryCounts,
} from "@/lib/services/imap.service";

function extractSenderEmail(raw?: string): string {
  const s = (raw || "").trim();
  const m = s.match(/<([^>]+)>/);
  return (m ? m[1] : s).trim().toLowerCase();
}

const GENERIC_MAIL_DOMAINS = new Set([
  "gmail.com",
  "googlemail.com",
  "yahoo.com",
  "yahoo.in",
  "outlook.com",
  "hotmail.com",
  "live.com",
  "icloud.com",
  "me.com",
  "aol.com",
  "proton.me",
  "protonmail.com",
  "localhost",
  "onebox.local",
]);

function getBrandRootDomain(domain: string): string {
  const parts = domain.toLowerCase().split(".").filter(Boolean);
  if (parts.length <= 2) return domain.toLowerCase();
  const lastTwo = parts.slice(-2).join(".");
  if (["co.in", "co.uk", "com.au", "org.in", "net.in"].includes(lastTwo) && parts.length >= 3) {
    return parts.slice(-3).join(".");
  }
  return lastTwo;
}

async function attachSenderAvatars<
  T extends { from?: string; fromName?: string; to?: string }
>(
  messages: T[]
): Promise<
  Array<
    T & {
      senderAvatarUrl?: string;
      recipientAvatarUrl?: string;
      recipientName?: string;
    }
  >
> {
  if (!isDatabaseConfigured() || messages.length === 0) return messages;
  const senderEmails = Array.from(
    new Set(
      messages
        .flatMap((m) => [extractSenderEmail(m.from), extractSenderEmail(m.to)])
        .filter((e) => e.includes("@"))
    )
  );
  if (senderEmails.length === 0) return messages;

  const senderDomains = Array.from(
    new Set(
      senderEmails
        .map((e) => e.split("@")[1] || "")
        .filter((d) => d.includes("."))
    )
  );

  const [localRes, oauthRes, domainRes] = await Promise.all([
    query<{ email: string; avatar_url: string | null; display_name: string | null }>(
      `SELECT LOWER(email) AS email, avatar_url, display_name
       FROM virtual_users
       WHERE LOWER(email) = ANY($1)
         AND ((avatar_url IS NOT NULL AND avatar_url <> '') OR (display_name IS NOT NULL AND display_name <> ''))`,
      [senderEmails]
    ).catch(() => ({
      rows: [] as { email: string; avatar_url: string | null; display_name: string | null }[],
    })),
    query<{ email: string; avatar_url: string }>(
      `SELECT LOWER(email) AS email, avatar_url
       FROM oauth_mail_accounts
       WHERE LOWER(email) = ANY($1) AND avatar_url IS NOT NULL AND avatar_url <> ''`,
      [senderEmails]
    ).catch(() => ({ rows: [] as { email: string; avatar_url: string }[] })),
    senderDomains.length > 0
      ? query<{ domain: string; logo_url: string }>(
          `SELECT LOWER(name) AS domain, logo_url
           FROM virtual_domains
           WHERE LOWER(name) = ANY($1) AND logo_url IS NOT NULL AND logo_url <> ''`,
          [senderDomains]
        ).catch(() => ({ rows: [] as { domain: string; logo_url: string }[] }))
      : Promise.resolve({ rows: [] as { domain: string; logo_url: string }[] }),
  ]);

  const avatarMap = new Map<string, string>();
  const nameMap = new Map<string, string>();
  const domainLogoMap = new Map<string, string>();
  for (const row of domainRes.rows) {
    if (row.logo_url) domainLogoMap.set(row.domain, row.logo_url);
  }
  for (const row of oauthRes.rows) {
    if (row.avatar_url) avatarMap.set(row.email, row.avatar_url);
  }
  for (const row of localRes.rows) {
    if (row.avatar_url) avatarMap.set(row.email, row.avatar_url);
    if (row.display_name) nameMap.set(row.email, row.display_name);
  }
  const resolveParty = (emailAddr: string) => {
    const dom = emailAddr.split("@")[1] || "";
    const rootDom = dom ? getBrandRootDomain(dom) : "";
    const brandFallback =
      rootDom && rootDom.includes(".") && !GENERIC_MAIL_DOMAINS.has(rootDom)
        ? `https://www.google.com/s2/favicons?domain=${encodeURIComponent(rootDom)}&sz=64`
        : undefined;
    const avatar =
      (emailAddr ? avatarMap.get(emailAddr) : undefined) ||
      (dom ? domainLogoMap.get(dom) : undefined) ||
      brandFallback;
    const profileName = emailAddr ? nameMap.get(emailAddr) : undefined;
    return { avatar, profileName };
  };

  return messages.map((m) => {
    const senderKey = extractSenderEmail(m.from);
    const senderInfo = resolveParty(senderKey);
    const recipientKey = extractSenderEmail(m.to);
    const recipientInfo = resolveParty(recipientKey);
    const parsedToName =
      m.to?.match(/^"?([^"<]+)"?\s*</)?.[1]?.trim() || undefined;
    const recipientName = recipientInfo.profileName || parsedToName;
    if (
      !senderInfo.avatar &&
      !senderInfo.profileName &&
      !recipientInfo.avatar &&
      !recipientName
    ) {
      return m;
    }
    return {
      ...m,
      ...(senderInfo.avatar ? { senderAvatarUrl: senderInfo.avatar } : {}),
      ...(senderInfo.profileName ? { fromName: senderInfo.profileName } : {}),
      ...(recipientInfo.avatar
        ? { recipientAvatarUrl: recipientInfo.avatar }
        : {}),
      ...(recipientName ? { recipientName } : {}),
    };
  });
}

export async function GET(req: NextRequest) {
  try {
    const auth = await requireApiSession(req, "mail_read");
    if (!auth.ok) return auth.response;
    const session = auth.session;
    const folder = req.nextUrl.searchParams.get("folder") || "INBOX";
    const limit = Math.max(1, Number(req.nextUrl.searchParams.get("limit") || 50));
    const page = Math.max(1, Number(req.nextUrl.searchParams.get("page") || 1));
    const includeCategoryCounts = req.nextUrl.searchParams.get("includeCategoryCounts") === "1";

    if (folder.toLowerCase() === "all-inboxes") {
      const accountCredsMap = new Map<
        string,
        Awaited<ReturnType<typeof resolveSessionMailCreds>>
      >();
      const tokens = readAccountTokensCookie(req);
      for (const [, tok] of Object.entries(tokens)) {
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
          if (
            decoded.email &&
            (pass || refreshToken || accessToken || decoded.provider === "gmail-oauth")
          ) {
            const resolved = await resolveSessionMailCreds({
              email: decoded.email,
              password: pass,
              provider: decoded.provider || "stalwart",
              refreshToken,
              accessToken,
              accessTokenExpiresAt: decoded.accessTokenExpiresAt,
            }).catch(() => null);
            if (resolved) {
              accountCredsMap.set(decoded.email.toLowerCase(), resolved);
            }
          }
        } catch {
          // skip invalid token
        }
      }
      if (
        session?.email &&
        (session.password ||
          session.refreshToken ||
          session.accessToken ||
          session.provider === "gmail-oauth")
      ) {
        const resolvedActive = await resolveSessionMailCreds(session).catch(() => null);
        if (resolvedActive) {
          accountCredsMap.set(session.email.toLowerCase(), resolvedActive);
        }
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
          const fetchFolder = acc.provider === "gmail-app" || acc.provider === "gmail-oauth"
            ? "all-mail"
            : "INBOX";
          const [paged, categoryCounts] = await Promise.all([
            fetchImapInboxPage(
            {
              host: acc.imapHost,
              port: acc.imapPort,
              secure: acc.imapSecure,
              user: acc.user,
              pass: acc.pass,
              accessToken: acc.accessToken,
            },
            fetchFolder,
            limit,
            page
            ),
            includeCategoryCounts
              ? fetchImapCategoryCounts(
                  {
                    host: acc.imapHost,
                    port: acc.imapPort,
                    secure: acc.imapSecure,
                    user: acc.user,
                    pass: acc.pass,
                    accessToken: acc.accessToken,
                  },
                  fetchFolder
                )
              : Promise.resolve(null),
          ]);
          return {
            total: paged.total,
            unread: paged.unread,
            messages: paged.messages.map((m) => ({
              ...m,
              accountEmail: acc.user,
            })),
            categoryCounts,
          };
        })
      );

      let totalAll = 0;
      let unreadAll = 0;
      const categoryCounts: ImapCategoryCounts = { primary: 0, promotions: 0, social: 0, updates: 0 };
      const accountStatus = results.map((result, index) => ({
        email: accountsList[index].user,
        ok: result.status === "fulfilled",
        total: result.status === "fulfilled" ? result.value.total : 0,
        unread: result.status === "fulfilled" ? result.value.unread : 0,
      }));
      const merged = results
        .flatMap((r) => {
          if (r.status !== "fulfilled") return [];
          totalAll += r.value.total;
          unreadAll += r.value.unread;
          if (r.value.categoryCounts) {
            for (const key of Object.keys(categoryCounts) as Array<keyof ImapCategoryCounts>) {
              categoryCounts[key] += r.value.categoryCounts[key];
            }
          }
          return r.value.messages;
        })
        .sort((a, b) => {
          const ta = a.date ? new Date(a.date).getTime() : 0;
          const tb = b.date ? new Date(b.date).getTime() : 0;
          return tb - ta;
        });

      const enrichedMerged = await attachSenderAvatars(merged);

      return NextResponse.json({
        ok: true,
        configured: true,
        authenticated: Boolean(session),
        account: "all-inboxes",
        accountsCount: accountsList.length,
        accountStatus,
        folder,
        total: totalAll,
        unread: unreadAll,
        categoryCounts: includeCategoryCounts ? categoryCounts : undefined,
        page,
        pageSize: limit,
        messages: enrichedMerged,
      });
    }

    if (session) {
      const creds = await resolveSessionMailCreds(session);
      if (!creds.user || (!creds.pass && !creds.accessToken)) {
        return NextResponse.json({
          ok: true,
          configured: false,
          authenticated: true,
          messages: [],
        });
      }
      const [paged, categoryCounts] = await Promise.all([
        fetchImapInboxPage(
        {
          host: creds.imapHost,
          port: creds.imapPort,
          secure: creds.imapSecure,
          user: creds.user,
          pass: creds.pass,
          accessToken: creds.accessToken,
        },
        folder,
        limit,
        page
        ),
        includeCategoryCounts
          ? fetchImapCategoryCounts(
              {
                host: creds.imapHost,
                port: creds.imapPort,
                secure: creds.imapSecure,
                user: creds.user,
                pass: creds.pass,
                accessToken: creds.accessToken,
              },
              folder
            )
          : Promise.resolve(null),
      ]);
      const enrichedMessages = await attachSenderAvatars(paged.messages);
      return NextResponse.json({
        ok: true,
        configured: true,
        authenticated: true,
        account: creds.user,
        folder,
        total: paged.total,
        unread: paged.unread,
        categoryCounts: categoryCounts || undefined,
        page: paged.page,
        pageSize: paged.pageSize,
        messages: enrichedMessages,
      });
    }

    const user = process.env.IMAP_USER || process.env.SMTP_USER || "";
    const pass = process.env.IMAP_PASS || process.env.SMTP_PASS || "";

    if (!user || !pass) {
      return NextResponse.json({
        ok: true,
        configured: false,
        authenticated: false,
        messages: [],
      });
    }

    const paged = await fetchImapInboxPage({ user, pass }, folder, limit, page);
    const enrichedMessages = await attachSenderAvatars(paged.messages);
    return NextResponse.json({
      ok: true,
      configured: true,
      authenticated: false,
      account: user,
      folder,
      total: paged.total,
      unread: paged.unread,
      page: paged.page,
      pageSize: paged.pageSize,
      messages: enrichedMessages,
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
    const auth = await requireApiSession(req, "mail_read");
    if (!auth.ok) return auth.response;
    const session = auth.session;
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
