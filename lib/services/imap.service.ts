import { ImapFlow } from "imapflow";

export interface ImapCredentials {
  host?: string;
  port?: number;
  secure?: boolean;
  user: string;
  pass: string;
}

export interface FetchedMailItem {
  uid: number;
  subject: string;
  fromName: string;
  from: string;
  to: string;
  date: string;
  seen: boolean;
  flagged: boolean;
  snippet: string;
  body: string;
}

function extractBodyFromRaw(raw: string): string {
  // Split headers and body at first blank line
  const splitIdx = raw.search(/\r?\n\r?\n/);
  if (splitIdx === -1) return raw.trim();
  let body = raw.slice(splitIdx).trim();

  // If multipart, try to extract text/plain part
  const plainMatch = body.match(
    /Content-Type:\s*text\/plain[^\r\n]*[\r\n]+(?:Content-Transfer-Encoding:[^\r\n]*[\r\n]+)?[\r\n]+([\s\S]*?)(?:\r?\n--|\s*$)/i
  );
  if (plainMatch && plainMatch[1]) {
    body = plainMatch[1].trim();
  }

  // Strip basic HTML tags if only HTML is present
  if (/<[a-z][\s\S]*>/i.test(body)) {
    body = body
      .replace(/<style[\s\S]*?<\/style>/gi, "")
      .replace(/<script[\s\S]*?<\/script>/gi, "")
      .replace(/<br\s*\/?>/gi, "\n")
      .replace(/<\/p>/gi, "\n\n")
      .replace(/<[^>]+>/g, "")
      .trim();
  }

  return body.slice(0, 8000);
}

export async function fetchImapInbox(
  creds: ImapCredentials,
  mailbox = "INBOX",
  limit = 25
): Promise<FetchedMailItem[]> {
  const client = new ImapFlow({
    host: creds.host || process.env.IMAP_HOST || "localhost",
    port: Number(creds.port || process.env.IMAP_PORT || 993),
    secure: creds.secure ?? process.env.IMAP_SECURE !== "false",
    auth: {
      user: creds.user,
      pass: creds.pass,
    },
    logger: false,
  });

  await client.connect();
  const lock = await client.getMailboxLock(mailbox);
  const items: FetchedMailItem[] = [];

  try {
    const status = await client.status(mailbox, { messages: true });
    const total =
      status && typeof status.messages === "number" ? status.messages : 0;
    if (total === 0) return [];

    const start = Math.max(1, total - limit + 1);
    const range = `${start}:${total}`;

    for await (const msg of client.fetch(range, {
      uid: true,
      envelope: true,
      flags: true,
      source: true,
    })) {
      const fromObj = msg.envelope?.from?.[0];
      const fromAddr = fromObj?.address || "";
      const fromName = fromObj?.name || fromAddr.split("@")[0] || "Unknown";
      const toAddr = msg.envelope?.to?.[0]?.address || "";
      const rawDate = msg.envelope?.date;
      const dateStr =
        rawDate instanceof Date ? rawDate.toISOString() : String(rawDate || "");

      const rawText = msg.source ? msg.source.toString("utf8") : "";
      const body = rawText ? extractBodyFromRaw(rawText) : "";
      const snippet = body.replace(/\s+/g, " ").slice(0, 120);

      items.push({
        uid: msg.uid,
        subject: msg.envelope?.subject || "(No subject)",
        fromName,
        from: fromAddr,
        to: toAddr,
        date: dateStr,
        seen: msg.flags?.has("\\Seen") ?? false,
        flagged: msg.flags?.has("\\Flagged") ?? false,
        snippet,
        body: body || "(Empty message body)",
      });
    }
  } finally {
    lock.release();
    await client.logout();
  }

  return items.reverse();
}
