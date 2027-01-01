import { ImapFlow } from "imapflow";
import { simpleParser } from "mailparser";

export interface ImapCredentials {
  host?: string;
  port?: number;
  secure?: boolean;
  user: string;
  pass?: string;
  accessToken?: string;
}

export interface FetchedAttachmentMeta {
  id: string;
  name: string;
  size: string;
  type: string;
  attIndex: number;
}

export interface FetchedMailItem {
  uid: number;
  sourceFolder?: string;
  subject: string;
  fromName: string;
  from: string;
  to: string;
  date: string;
  seen: boolean;
  flagged: boolean;
  snippet: string;
  body: string;
  bodyHtml?: string;
  unsubscribeUrl?: string;
  attachments?: FetchedAttachmentMeta[];
  groupId?: number;
  groupName?: string;
  groupSenderEmail?: string;
  groupMemberCount?: number;
}

function escapeRegExp(val: string): string {
  return val.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function formatAttachmentSize(bytes: number): string {
  if (!bytes || bytes <= 0) return "0 KB";
  const kb = bytes / 1024;
  if (kb < 1024) return `${kb < 10 ? kb.toFixed(1) : Math.round(kb)} KB`;
  return `${(kb / 1024).toFixed(2)} MB`;
}

function sanitizeEmailHtml(rawHtml: string): string {
  return rawHtml
    .replace(/<script[\s\S]*?>[\s\S]*?<\/script>/gi, "")
    .replace(/<iframe[\s\S]*?>[\s\S]*?<\/iframe>/gi, "")
    .replace(/<object[\s\S]*?>[\s\S]*?<\/object>/gi, "")
    .replace(/<embed[\s\S]*?>/gi, "")
    .replace(/\son[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, "")
    .replace(/(href|src)\s*=\s*(["'])\s*javascript:[\s\S]*?\2/gi, '$1=$2#$2');
}

function createImapClient(creds: ImapCredentials) {
  const host = creds.host || process.env.IMAP_HOST || "mail.kalpitevolution.in";
  const isInternalHost =
    host === "stalwart" || host === "127.0.0.1" || host === "localhost";
  return new ImapFlow({
    host,
    port: Number(creds.port || process.env.IMAP_PORT || 993),
    secure: creds.secure ?? process.env.IMAP_SECURE !== "false",
    ...(isInternalHost
      ? {
          tls: {
            rejectUnauthorized: false,
            servername: "mail.kalpitevolution.in",
          },
        }
      : {}),
    auth: creds.accessToken
      ? {
          user: creds.user,
          accessToken: creds.accessToken,
        }
      : {
          user: creds.user,
          pass: creds.pass || "",
        },
    logger: false,
  });
}

function decodeQuotedPrintable(input: string): string {
  const unwrapped = input.replace(/=\r?\n/g, "");
  const bytes: number[] = [];
  for (let i = 0; i < unwrapped.length; i++) {
    if (
      unwrapped[i] === "=" &&
      i + 2 < unwrapped.length &&
      /^[0-9A-Fa-f]{2}$/.test(unwrapped.slice(i + 1, i + 3))
    ) {
      bytes.push(parseInt(unwrapped.slice(i + 1, i + 3), 16));
      i += 2;
    } else {
      const chunk = Buffer.from(unwrapped[i], "utf8");
      for (const b of chunk) bytes.push(b);
    }
  }
  return Buffer.from(bytes).toString("utf8");
}

function decodeTransferEncoding(rawBody: string, encodingHeader: string): string {
  const enc = encodingHeader.toLowerCase();
  if (enc.includes("quoted-printable")) {
    return decodeQuotedPrintable(rawBody);
  }
  if (enc.includes("base64")) {
    try {
      return Buffer.from(rawBody.replace(/\s+/g, ""), "base64").toString("utf8");
    } catch {
      return rawBody;
    }
  }
  return rawBody;
}

function htmlToPlainText(rawHtml: string): string {
  return rawHtml
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<br\s*\/?\s*>/gi, "\n")
    .replace(/<\/p\s*>/gi, "\n\n")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&#x([0-9a-f]+);/gi, (_, hex: string) =>
      String.fromCodePoint(parseInt(hex, 16))
    )
    .replace(/&#(\d+);/g, (_, dec: string) =>
      String.fromCodePoint(Number(dec))
    )
    .replace(/[ \t]+/g, " ")
    .replace(/\n[ \t]+/g, "\n")
    .trim();
}

function extractBodyFromRaw(raw: string): string {
  const splitIdx = raw.search(/\r?\n\r?\n/);
  if (splitIdx === -1) return raw.trim();
  const topHeaders = raw.slice(0, splitIdx);
  let body = raw.slice(splitIdx).trim();

  const plainMatch = body.match(
    /Content-Type:\s*text\/plain[^\r\n]*([\r\n]+(?:(?!\r?\n\r?\n)[\s\S])*?)\r?\n\r?\n([\s\S]*?)(?:\r?\n--|\s*$)/i
  );
  if (plainMatch && plainMatch[2]) {
    const partHeaders = plainMatch[1] || "";
    body = decodeTransferEncoding(plainMatch[2].trim(), partHeaders);
  } else {
    const encMatch = topHeaders.match(/Content-Transfer-Encoding:\s*([^\r\n]+)/i);
    if (encMatch && encMatch[1]) {
      body = decodeTransferEncoding(body, encMatch[1]);
    }
  }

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

async function resolveFolderPath(
  client: ImapFlow,
  folder: string
): Promise<string | null> {
  const lower = folder.toLowerCase();
  if (lower === "inbox" || lower === "starred") return "INBOX";

  const list = await client.list();
  if (lower === "archive") {
    const archiveBox = list.find((box) => {
      const path = box.path.toLowerCase();
      const name = box.name.toLowerCase();
      return (
        box.flags?.has("\\Archive") ||
        name === "archive" ||
        path === "archive"
      );
    });
    if (archiveBox) return archiveBox.path;
    const allMailFallback = list.find((box) => {
      const path = box.path.toLowerCase();
      const name = box.name.toLowerCase();
      return (
        box.flags?.has("\\All") ||
        name === "all mail" ||
        path === "[gmail]/all mail"
      );
    });
    return allMailFallback?.path || null;
  }
  if (lower === "all-mail" || lower === "all" || lower === "all-inboxes") {
    const allMailbox = list.find((box) => {
      const path = box.path.toLowerCase();
      const name = box.name.toLowerCase();
      return (
        box.flags?.has("\\All") ||
        name === "all mail" ||
        path === "[gmail]/all mail" ||
        name === "archive"
      );
    });
    return allMailbox?.path || "INBOX";
  }
  const candidates: Record<string, string[]> = {
    sent: ["sent items", "sent", "sent messages"],
    drafts: ["drafts", "draft"],
    spam: ["junk mail", "junk", "spam", "junk e-mail"],
    trash: ["deleted items", "trash", "deleted"],
    snoozed: ["archive", "snoozed"],
  };

  const targets = candidates[lower] || [lower];
  for (const box of list) {
    const pathLower = box.path.toLowerCase();
    const nameLower = box.name.toLowerCase();
    if (targets.includes(pathLower) || targets.includes(nameLower)) {
      return box.path;
    }
  }
  return null;
}

export async function verifyImapCredentials(
  creds: ImapCredentials
): Promise<boolean> {
  const client = createImapClient(creds);
  try {
    await client.connect();
    await client.logout();
    return true;
  } catch {
    return false;
  }
}

function buildCleanSnippet(rawBody: string): string {
  const textBody = /<[a-z][^>]*>/i.test(rawBody)
    ? rawBody
        .replace(/<style[\s\S]*?<\/style>/gi, " ")
        .replace(/<script[\s\S]*?<\/script>/gi, " ")
        .replace(/<br\s*\/?>(?=\s*)/gi, "\n")
        .replace(/<\/p\s*>/gi, "\n\n")
        .replace(/<[^>]+>/g, " ")
    : rawBody;
  const lines = textBody.replace(/\r\n/g, "\n").split("\n");
  let splitIdx = -1;
  for (let i = 0; i < lines.length; i++) {
    const trimmed = lines[i].trim();
    if (
      /^On .+wrote:\s*$/i.test(trimmed) ||
      (/^On .+at .+$/i.test(trimmed) &&
        i + 1 < lines.length &&
        /^wrote:\s*$/i.test(lines[i + 1].trim())) ||
      /^-{5,}\s*Forwarded message\s*-{5,}$/i.test(trimmed) ||
      trimmed.startsWith(">")
    ) {
      splitIdx = i;
      break;
    }
  }

  const primary =
    splitIdx > 0 ? lines.slice(0, splitIdx).join(" ").trim() : "";
  const sourceText =
    primary ||
    lines
      .filter((l) => !/^On .+wrote:\s*$/i.test(l.trim()) && !/^wrote:\s*$/i.test(l.trim()))
      .map((l) => l.replace(/^\s*>+\s?/g, ""))
      .join(" ");

  return sourceText
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&#x([0-9a-f]+);/gi, (_, hex: string) =>
      String.fromCodePoint(parseInt(hex, 16))
    )
    .replace(/&#(\d+);/g, (_, dec: string) =>
      String.fromCodePoint(Number(dec))
    )
    .replace(/\*([^*\n]+)\*/g, "$1")
    .replace(/\s*>+\s*$/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 120);
}

export interface PagedImapResult {
  messages: FetchedMailItem[];
  total: number;
  unread: number;
  page: number;
  pageSize: number;
}

export interface ImapCategoryCounts {
  primary: number;
  promotions: number;
  social: number;
  updates: number;
}

function classifyCategoryFromEnvelope(from: string, subject: string): keyof ImapCategoryCounts {
  const sender = `${from} ${subject}`.toLowerCase();
  if (/(facebook|instagram|linkedin|twitter|x\.com|youtube|pinterest|snapchat|reddit|discord|quora|tiktok|threads\.net|github\.com|telegram|slack)/i.test(sender)) {
    return "social";
  }
  if (/(mailer-daemon|postmaster|security@|verify@|otp@|billing@|invoice@|receipts@|alerts@|notifications@|updates@|hdfc|icici|sbi|axis|kotak|razorpay|stripe|paypal|paytm|phonepe|irctc|aws\.amazon|accounts\.google|vercel|cloudflare|uber|ola|\botp\b|verification code|security alert|login alert|password reset|invoice|receipt|payment received|debited|credited|transaction alert|order confirmed|has shipped|delivered|tracking number|booking confirmed)/i.test(sender)) {
    return "updates";
  }
  if (/(newsletter|marketing@|promo@|promotions@|offers@|deals@|sales@|campaigns@|digest@|store@|shop@|zomato|swiggy|amazon\.|flipkart|myntra|nykaa|ajio|meesho|makemytrip|goibibo|bookmyshow|substack|mailchimp|sendgrid|hubspot|coursera|udemy|epicgames|ollama|canva|figma|notion|%\s*off|flat\s+\d+|discount|coupon|promo code|limited time|special offer|exclusive deal|flash sale|mega sale|shop now|buy now|cashback|gift card|free trial|upgrade today|webinar|unsubscribe|opt out|manage preferences|view in browser|now available|half price|save big|registration is open)/i.test(sender)) {
    return "promotions";
  }
  return "primary";
}

export async function fetchImapCategoryCounts(
  creds: ImapCredentials,
  folder = "INBOX"
): Promise<ImapCategoryCounts> {
  const counts: ImapCategoryCounts = { primary: 0, promotions: 0, social: 0, updates: 0 };
  const client = createImapClient(creds);
  await client.connect();
  let lock;
  try {
    const resolved = await resolveFolderPath(client, folder);
    if (!resolved) return counts;
    lock = await client.getMailboxLock(resolved, { readOnly: true });
    for await (const msg of client.fetch("1:*", { envelope: true })) {
      const from = msg.envelope?.from?.[0]?.address || "";
      const subject = msg.envelope?.subject || "";
      counts[classifyCategoryFromEnvelope(from, subject)] += 1;
    }
    return counts;
  } finally {
    lock?.release();
    await client.logout().catch(() => {});
  }
}

export async function fetchImapInboxPage(
  creds: ImapCredentials,
  folder = "INBOX",
  limit = 50,
  page = 1
): Promise<PagedImapResult> {
  const safeLimit = Math.max(1, Math.min(200, limit));
  const safePage = Math.max(1, page);
  const client = createImapClient(creds);
  await client.connect();

  try {
    const resolved = await resolveFolderPath(client, folder);
    if (!resolved) {
      return { messages: [], total: 0, unread: 0, page: safePage, pageSize: safeLimit };
    }

    const lock = await client.getMailboxLock(resolved);
    const items: FetchedMailItem[] = [];
    let total = 0;
    let unread = 0;

    try {
      const status = await client.status(resolved, { messages: true, unseen: true });
      total =
        status && typeof status.messages === "number" ? status.messages : 0;
      unread =
        status && typeof status.unseen === "number" ? status.unseen : 0;
      if (total === 0) {
        return { messages: [], total: 0, unread, page: safePage, pageSize: safeLimit };
      }

      const endSeq = Math.max(0, total - (safePage - 1) * safeLimit);
      if (endSeq < 1) {
        return { messages: [], total, unread, page: safePage, pageSize: safeLimit };
      }
      const startSeq = Math.max(1, endSeq - safeLimit + 1);
      const range = `${startSeq}:${endSeq}`;

      const pendingParses: Promise<FetchedMailItem | null>[] = [];
      const flushParses = async () => {
        if (pendingParses.length === 0) return;
        const parsedItems = await Promise.all(pendingParses.splice(0));
        items.push(
          ...parsedItems.filter(
            (item): item is FetchedMailItem => item !== null
          )
        );
      };

      for await (const msg of client.fetch(range, {
        uid: true,
        envelope: true,
        flags: true,
        source: true,
      })) {
        pendingParses.push(
          (async (): Promise<FetchedMailItem | null> => {
        const fromObj = msg.envelope?.from?.[0];
        const fromAddr = fromObj?.address || "";
        const fromName = fromObj?.name || fromAddr.split("@")[0] || "Unknown";
        const toAddr = msg.envelope?.to?.[0]?.address || "";
        const rawDate = msg.envelope?.date;
        const dateStr =
          rawDate instanceof Date ? rawDate.toISOString() : String(rawDate || "");

        let body = "";
        let bodyHtml: string | undefined;
        let unsubscribeUrl: string | undefined;
        let groupId: number | undefined;
        let groupName: string | undefined;
        let groupSenderEmail: string | undefined;
        let groupMemberCount: number | undefined;
        const attachmentsMeta: FetchedAttachmentMeta[] = [];
        if (msg.source) {
          try {
            const parsed = await simpleParser(msg.source);
            const readHeaderText = (key: string): string | undefined => {
              const val = parsed.headers?.get(key);
              if (!val) return undefined;
              if (typeof val === "string") return val.trim() || undefined;
              if (Array.isArray(val)) return val.map(String).join(",").trim() || undefined;
              const obj = val as { text?: string };
              return obj?.text?.trim() || undefined;
            };
            groupName = readHeaderText("x-onebox-group-name");
            const rawGid = readHeaderText("x-onebox-group-id");
            if (rawGid && /^\d+$/.test(rawGid)) groupId = Number(rawGid);
            groupSenderEmail = readHeaderText("x-onebox-group-sender");
            const rawGCount = readHeaderText("x-onebox-group-members-count");
            if (rawGCount && /^\d+$/.test(rawGCount)) groupMemberCount = Number(rawGCount);
            const rawUnsub = parsed.headers?.get("list-unsubscribe");
            if (rawUnsub) {
              const unsubStr =
                typeof rawUnsub === "string"
                  ? rawUnsub
                  : Array.isArray(rawUnsub)
                  ? rawUnsub.join(",")
                  : String((rawUnsub as { text?: string })?.text || "");
              const httpMatch = unsubStr.match(/<(https?:\/\/[^>]+)>/i);
              const mailMatch = unsubStr.match(/<(mailto:[^>]+)>/i);
              unsubscribeUrl = httpMatch?.[1] || mailMatch?.[1] || undefined;
            }
            const rawHtml =
              typeof parsed.html === "string" && parsed.html.trim()
                ? parsed.html
                : typeof parsed.textAsHtml === "string" && parsed.textAsHtml.trim()
                ? parsed.textAsHtml
                : "";
            const inlineUsedIdx = new Set<number>();
            if (rawHtml) {
              let resolvedHtml = rawHtml;
              if (Array.isArray(parsed.attachments)) {
                parsed.attachments.forEach((att, idx) => {
                  const rawCid = (att.contentId || "").replace(/^<|>$/g, "").trim();
                  if (rawCid && att.content && att.contentType?.startsWith("image/")) {
                    const dataUri = `data:${att.contentType};base64,${att.content.toString("base64")}`;
                    const cidRegex = new RegExp(
                      `cid:${escapeRegExp(rawCid)}`,
                      "gi"
                    );
                    const encodedCidRegex = new RegExp(
                      `cid:${escapeRegExp(encodeURIComponent(rawCid))}`,
                      "gi"
                    );
                    if (
                      cidRegex.test(resolvedHtml) ||
                      encodedCidRegex.test(resolvedHtml)
                    ) {
                      inlineUsedIdx.add(idx);
                      resolvedHtml = resolvedHtml
                        .replace(cidRegex, dataUri)
                        .replace(encodedCidRegex, dataUri);
                    }
                  }
                });
              }
              bodyHtml = sanitizeEmailHtml(resolvedHtml);
            }
            if (Array.isArray(parsed.attachments)) {
              parsed.attachments.forEach((att, idx) => {
                if (inlineUsedIdx.has(idx)) return;
                if (att.contentDisposition === "inline" && att.contentId) return;
                const fname = (att.filename || `attachment-${idx + 1}`).trim();
                const ext = fname.includes(".")
                  ? fname.split(".").pop()?.slice(0, 6).toUpperCase() || "FILE"
                  : (att.contentType?.split("/")[1] || "FILE")
                      .slice(0, 6)
                      .toUpperCase();
                attachmentsMeta.push({
                  id: `${msg.uid}-att-${idx}`,
                  name: fname,
                  size: formatAttachmentSize(att.size || att.content?.length || 0),
                  type: ext,
                  attIndex: idx,
                });
              });
            }
            // For HTML mail, mailparser's `text` can contain the contents of a
            // <style> block as plain text. Build the preview from the decoded
            // HTML instead so CSS selectors never leak into the inbox snippet.
            const parsedText = (parsed.text || "").trim();
            const htmlText = rawHtml ? htmlToPlainText(rawHtml) : "";
            body =
              htmlText ||
              parsedText ||
              (rawHtml ? extractBodyFromRaw(rawHtml) : "") ||
              "";
          } catch {
            const rawText = msg.source.toString("utf8");
            body = rawText ? extractBodyFromRaw(rawText) : "";
          }
        }
        const snippet = body ? buildCleanSnippet(body) : "";

        const item: FetchedMailItem = {
          uid: msg.uid,
          sourceFolder: resolved,
          subject: msg.envelope?.subject || "(No subject)",
          fromName,
          from: fromAddr,
          to: toAddr,
          date: dateStr,
          seen: msg.flags?.has("\\Seen") ?? false,
          flagged: msg.flags?.has("\\Flagged") ?? false,
          snippet,
          body: body || "(Empty message body)",
          ...(bodyHtml ? { bodyHtml } : {}),
          ...(unsubscribeUrl ? { unsubscribeUrl } : {}),
          ...(attachmentsMeta.length > 0 ? { attachments: attachmentsMeta } : {}),
          ...(groupName ? { groupName } : {}),
          ...(groupId ? { groupId } : {}),
          ...(groupSenderEmail ? { groupSenderEmail } : {}),
          ...(groupMemberCount ? { groupMemberCount } : {}),
        };

        if (folder.toLowerCase() === "starred" && !item.flagged) return null;
        return item;
          })()
        );

        // Parse a small bounded batch concurrently. This keeps 100-message
        // pages responsive without creating an unbounded CPU/memory spike.
        if (pendingParses.length >= 8) await flushParses();
      }
      await flushParses();
    } finally {
      lock.release();
    }

    return {
      messages: items.reverse(),
      total,
      unread,
      page: safePage,
      pageSize: safeLimit,
    };
  } finally {
    await client.logout().catch(() => {});
  }
}

export async function fetchImapInbox(
  creds: ImapCredentials,
  folder = "INBOX",
  limit = 50,
  page = 1
): Promise<FetchedMailItem[]> {
  const res = await fetchImapInboxPage(creds, folder, limit, page);
  return res.messages;
}

export async function performImapAction(
  creds: ImapCredentials,
  folder: string,
  uids: number[],
  action: "read" | "unread" | "star" | "unstar" | "trash" | "archive" | "spam" | "delete"
): Promise<void> {
  if (uids.length === 0) return;
  const client = createImapClient(creds);
  await client.connect();

  try {
    const sourceBox = (await resolveFolderPath(client, folder)) || "INBOX";
    const lock = await client.getMailboxLock(sourceBox);

    try {
      const uidRange = uids.join(",");
      if (action === "read") {
        await client.messageFlagsAdd(uidRange, ["\\Seen"], { uid: true });
      } else if (action === "unread") {
        await client.messageFlagsRemove(uidRange, ["\\Seen"], { uid: true });
      } else if (action === "star") {
        await client.messageFlagsAdd(uidRange, ["\\Flagged"], { uid: true });
      } else if (action === "unstar") {
        await client.messageFlagsRemove(uidRange, ["\\Flagged"], { uid: true });
      } else if (action === "delete") {
        await client.messageDelete(uidRange, { uid: true });
      } else if (action === "trash" || action === "archive" || action === "spam") {
        const target = await resolveFolderPath(
          client,
          action === "trash" ? "trash" : action === "spam" ? "spam" : "archive"
        );
        if (target && target !== sourceBox) {
          await client.messageMove(uidRange, target, { uid: true });
        }
      }
    } finally {
      lock.release();
    }
  } finally {
    await client.logout().catch(() => {});
  }
}

export async function appendSentMessage(
  creds: ImapCredentials,
  rawMime: string | Buffer
): Promise<void> {
  const client = createImapClient(creds);
  await client.connect();
  try {
    const sentPath = (await resolveFolderPath(client, "sent")) || "Sent Items";
    await client.append(sentPath, rawMime, ["\\Seen"]);
  } finally {
    await client.logout().catch(() => {});
  }
}

export async function fetchImapQuota(
  creds: ImapCredentials
): Promise<{ usedBytes: number; limitBytes: number } | null> {
  const client = createImapClient(creds);
  await client.connect();
  try {
    const quota = await client.getQuota("INBOX");
    if (quota && quota.storage) {
      return {
        usedBytes: Number(quota.storage.usage || 0),
        limitBytes: Number(quota.storage.limit || 0),
      };
    }
    return null;
  } catch {
    return null;
  } finally {
    await client.logout().catch(() => {});
  }
}

export interface StorageCategoryStats {
  bytes: number;
  count: number;
}

export interface StorageFolderStats {
  path: string;
  name: string;
  messages: number;
  bytes: number;
}

export type StorageCategoryKey =
  | "documents"
  | "images"
  | "media"
  | "otherAttachments"
  | "emailsText";

export interface StorageItem {
  id: string;
  category: StorageCategoryKey;
  name: string;
  mime: string;
  bytes: number;
  folder: string;
  folderPath: string;
  uid: number;
  part?: string;
  subject: string;
  from: string;
  date: string;
}

export interface ImapStorageBreakdown {
  usedBytes: number;
  limitBytes: number | null;
  totalMessages: number;
  categories: {
    documents: StorageCategoryStats;
    images: StorageCategoryStats;
    media: StorageCategoryStats;
    otherAttachments: StorageCategoryStats;
    emailsText: StorageCategoryStats;
  };
  folders: StorageFolderStats[];
  items: StorageItem[];
}

interface BodyNodeLike {
  part?: string;
  type?: string;
  disposition?: string;
  size?: number;
  dispositionParameters?: { filename?: string };
  parameters?: { name?: string };
  childNodes?: BodyNodeLike[];
}

function classifyBodyNode(
  node: BodyNodeLike
): "documents" | "images" | "media" | "otherAttachments" | null {
  const mime = (node.type || "").toLowerCase();
  const disp = (node.disposition || "").toLowerCase();
  const filename = (
    node.dispositionParameters?.filename ||
    node.parameters?.name ||
    ""
  ).toLowerCase();

  const isTextBody =
    (mime === "text/plain" || mime === "text/html") && disp !== "attachment";
  if (!mime || mime.startsWith("multipart/") || isTextBody) {
    return null;
  }
  if (mime.startsWith("image/") || /\.(png|jpe?g|gif|webp|svg|bmp|ico|heic)$/.test(filename)) {
    return "images";
  }
  if (
    mime.startsWith("video/") ||
    mime.startsWith("audio/") ||
    /\.(mp4|mov|avi|mkv|webm|mp3|wav|ogg|m4a)$/.test(filename)
  ) {
    return "media";
  }
  if (
    mime === "application/pdf" ||
    mime.includes("word") ||
    mime.includes("excel") ||
    mime.includes("spreadsheet") ||
    mime.includes("powerpoint") ||
    mime.includes("presentation") ||
    mime.includes("opendocument") ||
    mime === "text/csv" ||
    mime === "application/zip" ||
    mime === "application/x-rar-compressed" ||
    /\.(pdf|docx?|xlsx?|pptx?|csv|txt|rtf|odt|ods|zip|rar|7z)$/.test(filename)
  ) {
    return "documents";
  }
  if (disp === "attachment" || mime.startsWith("application/")) {
    return "otherAttachments";
  }
  return null;
}

export async function fetchImapStorageBreakdown(
  creds: ImapCredentials
): Promise<ImapStorageBreakdown> {
  const client = createImapClient(creds);
  await client.connect();

  const categories = {
    documents: { bytes: 0, count: 0 },
    images: { bytes: 0, count: 0 },
    media: { bytes: 0, count: 0 },
    otherAttachments: { bytes: 0, count: 0 },
    emailsText: { bytes: 0, count: 0 },
  };
  const folders: StorageFolderStats[] = [];
  const items: StorageItem[] = [];
  let scannedBytes = 0;
  let totalMessages = 0;
  let quotaUsedBytes = 0;
  let limitBytes: number | null = null;

  try {
    try {
      const quota = await client.getQuota("INBOX");
      if (quota && typeof quota !== "boolean" && quota.storage) {
        quotaUsedBytes = Number(quota.storage.usage || 0);
        const lbytes = Number(quota.storage.limit || 0);
        if (lbytes > 0) limitBytes = lbytes;
      }
    } catch {
      // Quota extension optional
    }

    const boxes = await client.list();
    for (const box of boxes) {
      if (!box.path || box.flags?.has("\\Noselect")) continue;
      const folderDisplayName = box.name || box.path;
      let lock;
      try {
        lock = await client.getMailboxLock(box.path, { readOnly: true });
        const status = client.mailbox;
        const exists = status && typeof status !== "boolean" ? status.exists : 0;
        let folderBytes = 0;
        let folderMsgs = 0;

        if (exists > 0) {
          const startSeq = Math.max(1, exists - 499);
          for await (const msg of client.fetch(`${startSeq}:*`, {
            uid: true,
            size: true,
            envelope: true,
            bodyStructure: true,
          })) {
            const msgSize = Number(msg.size || 0);
            folderBytes += msgSize;
            folderMsgs += 1;
            scannedBytes += msgSize;
            totalMessages += 1;

            const subject = msg.envelope?.subject || "(No subject)";
            const firstFrom = msg.envelope?.from?.[0];
            const fromLabel =
              firstFrom?.name || firstFrom?.address || "Unknown sender";
            const msgDate = msg.envelope?.date
              ? new Date(msg.envelope.date).toISOString()
              : "";

            let attachmentBytes = 0;
            const walk = (node?: BodyNodeLike, idx = 0) => {
              if (!node) return;
              if (Array.isArray(node.childNodes) && node.childNodes.length > 0) {
                node.childNodes.forEach((child, cIdx) => walk(child, cIdx));
                return;
              }
              const cat = classifyBodyNode(node);
              if (cat) {
                const partSize = Math.max(0, Number(node.size || 0));
                categories[cat].bytes += partSize;
                categories[cat].count += 1;
                attachmentBytes += partSize;

                const fileName =
                  node.dispositionParameters?.filename ||
                  node.parameters?.name ||
                  `attachment-${msg.uid}-${idx}`;
                items.push({
                  id: `${box.path}:${msg.uid}:${node.part || idx}`,
                  category: cat,
                  name: fileName,
                  mime: node.type || "application/octet-stream",
                  bytes: partSize,
                  folder: folderDisplayName,
                  folderPath: box.path,
                  uid: msg.uid,
                  part: node.part,
                  subject,
                  from: fromLabel,
                  date: msgDate,
                });
              }
            };
            walk(msg.bodyStructure as BodyNodeLike | undefined);

            const textBytes = Math.max(0, msgSize - attachmentBytes);
            categories.emailsText.bytes += textBytes;
            categories.emailsText.count += 1;
            items.push({
              id: `${box.path}:${msg.uid}:email`,
              category: "emailsText",
              name: subject,
              mime: "message/rfc822",
              bytes: textBytes,
              folder: folderDisplayName,
              folderPath: box.path,
              uid: msg.uid,
              subject,
              from: fromLabel,
              date: msgDate,
            });
          }
        }

        folders.push({
          path: box.path,
          name: folderDisplayName,
          messages: folderMsgs,
          bytes: folderBytes,
        });
      } catch {
        // Skip inaccessible folder
      } finally {
        lock?.release();
      }
    }
  } finally {
    await client.logout().catch(() => {});
  }

  folders.sort((a, b) => b.bytes - a.bytes);
  items.sort((a, b) => b.bytes - a.bytes);

  return {
    usedBytes: Math.max(quotaUsedBytes, scannedBytes),
    limitBytes,
    totalMessages,
    categories,
    folders,
    items: items.slice(0, 500),
  };
}

export async function fetchImapRawMessage(params: {
  creds: ImapCredentials;
  folder: string;
  uid: number;
}): Promise<{ raw: string; headers: string; subject: string } | null> {
  const client = createImapClient(params.creds);
  await client.connect();
  let lock;
  try {
    const resolved =
      (await resolveFolderPath(client, params.folder)) || "INBOX";
    lock = await client.getMailboxLock(resolved, { readOnly: true });
    for await (const msg of client.fetch(
      String(params.uid),
      { source: true, envelope: true },
      { uid: true }
    )) {
      if (!msg.source) return null;
      const raw = msg.source.toString("utf8");
      const splitIdx = raw.search(/\r?\n\r?\n/);
      const headers = splitIdx > 0 ? raw.slice(0, splitIdx) : raw;
      return {
        raw: raw.slice(0, 250_000),
        headers: headers.slice(0, 40_000),
        subject: msg.envelope?.subject || "email",
      };
    }
    return null;
  } finally {
    lock?.release();
    await client.logout().catch(() => {});
  }
}

export async function downloadImapAttachmentByIndex(params: {
  creds: ImapCredentials;
  folder: string;
  uid: number;
  attIndex: number;
}): Promise<{ buffer: Buffer; contentType: string; filename: string } | null> {
  const client = createImapClient(params.creds);
  await client.connect();
  let lock;
  try {
    const resolved =
      (await resolveFolderPath(client, params.folder)) || "INBOX";
    lock = await client.getMailboxLock(resolved, { readOnly: true });
    for await (const msg of client.fetch(
      String(params.uid),
      { source: true },
      { uid: true }
    )) {
      if (!msg.source) return null;
      const parsed = await simpleParser(msg.source);
      const att = parsed.attachments?.[params.attIndex];
      if (!att || !att.content) return null;
      return {
        buffer: Buffer.isBuffer(att.content)
          ? att.content
          : Buffer.from(att.content),
        contentType: att.contentType || "application/octet-stream",
        filename: att.filename || `attachment-${params.uid}-${params.attIndex}`,
      };
    }
    return null;
  } finally {
    lock?.release();
    await client.logout().catch(() => {});
  }
}

export async function downloadImapAttachment(params: {
  creds: ImapCredentials;
  folderPath: string;
  uid: number;
  part: string;
}): Promise<{ buffer: Buffer; contentType: string; filename: string } | null> {
  const client = createImapClient(params.creds);
  await client.connect();
  let lock;
  try {
    lock = await client.getMailboxLock(params.folderPath, { readOnly: true });
    const res = await client.download(String(params.uid), params.part, {
      uid: true,
    });
    if (!res?.content) return null;
    const chunks: Buffer[] = [];
    for await (const chunk of res.content) {
      chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
    }
    return {
      buffer: Buffer.concat(chunks),
      contentType: res.meta?.contentType || "application/octet-stream",
      filename: res.meta?.filename || `attachment-${params.uid}`,
    };
  } finally {
    lock?.release();
    await client.logout().catch(() => {});
  }
}
