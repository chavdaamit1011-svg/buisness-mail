"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import DOMPurify from "dompurify";
import Link from "next/link";
import {
  ArrowLeft,
  CheckCircle2,
  Link2,
  Loader2,
  Mail,
  MessageSquare,
  Pencil,
  Phone,
  Plus,
  RefreshCw,
  Search,
  Send,
  Trash2,
  UserPlus,
  X,
} from "lucide-react";
import BrandLogo from "./ui/BrandLogo";
import OneBoxLoader from "./ui/OneBoxLoader";

interface UnifiedContact {
  id: string;
  ownerEmail: string;
  displayName: string;
  email: string;
  emails: string[];
  oneboxEmails?: string[];
  whatsappJid: string;
  whatsappPhone: string | null;
  whatsappProfileId: string;
  verified: boolean;
}

type EmailDeliveryStatus =
  | "queued"
  | "sending"
  | "sent"
  | "delivered"
  | "opened"
  | "read"
  | "read_receipt"
  | "clicked"
  | "deferred"
  | "bounced"
  | "failed";

interface MailTrackingRecord {
  trackingId: string;
  messageId?: string | null;
  recipientEmail: string;
  subject: string;
  status: EmailDeliveryStatus;
  openClassification?: string;
  clickCount?: number;
  readAt?: string;
  mdnReceivedAt?: string;
  bounceReason?: string;
}

interface RealEmailItem {
  id: string;
  from: string;
  fromName: string;
  to: string;
  subject: string;
  snippet: string;
  body: string;
  bodyHtml?: string;
  date: string;
  dateMs: number;
  folder: "inbox" | "sent" | "spam";
  seen?: boolean;
  accountEmail?: string;
  trackingId?: string;
  messageId?: string;
  deliveryStatus?: EmailDeliveryStatus;
  openClassification?: string;
  clickCount?: number;
  readAt?: string;
  mdnReceivedAt?: string;
  bounceReason?: string;
}

interface RealWaChat {
  jid: string;
  name: string;
  phone?: string;
  avatarUrl?: string | null;
  isGroup: boolean;
  unreadCount?: number;
  lastMessageText: string;
  lastMessageAt: number;
}

interface RealWaMessage {
  id: string;
  jid: string;
  fromMe: boolean;
  text: string;
  timestamp: number;
  status?: number;
  mediaType?: string;
  fileName?: string;
  mimeType?: string;
  hasMedia?: boolean;
  thumbnailDataUrl?: string;
}

type TimelineItem =
  | {
      kind: "email";
      id: string;
      timeMs: number;
      fromMe: boolean;
      subject: string;
      text: string;
      html?: string;
      peerEmail: string;
      meta: string;
      deliveryStatus?: RealEmailItem["deliveryStatus"];
      openClassification?: string;
      clickCount?: number;
      readAt?: string;
      mdnReceivedAt?: string;
      bounceReason?: string;
    }
  | {
      kind: "whatsapp";
      id: string;
      timeMs: number;
      fromMe: boolean;
      text: string;
      meta: string;
      status?: number;
      jid?: string;
      mediaType?: string;
      fileName?: string;
      mimeType?: string;
      hasMedia?: boolean;
      thumbnailDataUrl?: string;
    };

function extractCleanEmail(raw: string): string {
  const m = (raw || "").match(/<([^>]+)>/);
  return (m ? m[1] : raw || "").trim().toLowerCase();
}

function UnifiedEmailHtml({ html }: { html: string }) {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const shadowRef = useRef<ShadowRoot | null>(null);
  const safeHtml = useMemo(
    () =>
      DOMPurify.sanitize(html, {
        WHOLE_DOCUMENT: false,
        ADD_TAGS: ["style"],
        ADD_ATTR: ["target", "bgcolor", "align", "valign", "cellpadding", "cellspacing", "border", "width", "height"],
        FORBID_TAGS: ["script", "iframe", "object", "embed", "form", "meta", "base", "title"],
      }),
    [html]
  );

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    if (!shadowRef.current) {
      shadowRef.current = host.attachShadow({ mode: "open" });
    }
    const shadow = shadowRef.current;
    shadow.innerHTML = `<style>:host{display:block;width:100%;font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,Arial,sans-serif;font-size:13px;line-height:1.55;color:#181c1a;overflow-wrap:anywhere;word-break:break-word}img{max-width:100%;height:auto;border-radius:8px}a{color:#146dcc;text-decoration:underline}blockquote,.gmail_quote{margin:8px 0 0 0;padding-left:10px;border-left:2px solid #d0d7de;color:#5a655e}p{margin:0 0 6px 0}p:last-child{margin-bottom:0}</style>${safeHtml}`;
    shadow.querySelectorAll("a").forEach((anchor) => {
      anchor.setAttribute("target", "_blank");
      anchor.setAttribute("rel", "noopener noreferrer");
    });
  }, [safeHtml]);

  return (
    <div
      ref={hostRef}
      className="w-full max-w-full overflow-x-auto text-[13px] leading-relaxed text-[#181c1a]"
    />
  );
}

function UnifiedEmailTextBody({ text }: { text: string }) {
  const [showQuoted, setShowQuoted] = useState(false);
  const { mainText, quotedText } = useMemo(() => {
    const raw = text || "";
    const match = raw.match(/\n\s*(On .+wrote:|-----Original Message-----|From:\s.+)/i);
    if (!match || match.index === undefined) {
      return { mainText: raw, quotedText: "" };
    }
    return {
      mainText: raw.slice(0, match.index).trimEnd(),
      quotedText: raw.slice(match.index).trim(),
    };
  }, [text]);

  return (
    <div className="space-y-2">
      <p className="text-[13px] text-[#181c1a] whitespace-pre-wrap break-words leading-relaxed">
        {mainText ? <UnifiedLinkifiedText text={mainText} /> : "(No text)"}
      </p>
      {quotedText && (
        <div>
          <button
            type="button"
            onClick={() => setShowQuoted((v) => !v)}
            title={showQuoted ? "Hide quoted text" : "Show trimmed content"}
            className="inline-flex items-center px-2 py-0.5 rounded-md bg-[#f2f3ef] hover:bg-[#e5e7e2] text-[11px] font-semibold text-[#5a655e] cursor-pointer transition-colors"
          >
            {showQuoted ? "Hide quoted" : "···"}
          </button>
          {showQuoted && (
            <div className="mt-2 pl-3 border-l-2 border-[#d0d7de] text-xs text-[#5a655e] whitespace-pre-wrap break-words leading-relaxed">
              <UnifiedLinkifiedText text={quotedText} />
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function UnifiedLinkifiedText({ text }: { text: string }) {
  const parts = text.split(/(https?:\/\/[^\s<>()]+[\s<>().,;:!?"')\]])/gi);
  return (
    <>
      {parts.map((part, index) =>
        /^https?:\/\//i.test(part) ? (
          <a
            key={`${part}-${index}`}
            href={part}
            target="_blank"
            rel="noopener noreferrer"
            className="break-all text-[#146dcc] underline underline-offset-2 hover:text-[#0d4f9e]"
          >
            {part}
          </a>
        ) : (
          <React.Fragment key={`${part}-${index}`}>{part}</React.Fragment>
        )
      )}
    </>
  );
}

function formatPhoneLabel(phone?: string | null, jid?: string): string {
  const raw = (phone || jid?.split("@")[0] || "").trim();
  if (!raw) return "";
  return raw.startsWith("+") ? raw : `+${raw}`;
}

function getEmailProviderBadge(
  email: string,
  oneboxDomains: string[],
  oneboxEmails?: string[]
): { label: string; isOneBox: boolean } {
  const clean = email.trim().toLowerCase();
  const domain = clean.split("@")[1] || "";
  if (oneboxEmails?.includes(clean) || oneboxDomains.includes(domain)) {
    return { label: "OneBox", isOneBox: true };
  }
  if (domain === "gmail.com" || domain === "googlemail.com") {
    return { label: "Gmail", isOneBox: false };
  }
  if (domain.includes("zoho")) {
    return { label: "Zoho", isOneBox: false };
  }
  if (domain.includes("yahoo")) {
    return { label: "Yahoo", isOneBox: false };
  }
  if (domain.includes("outlook") || domain.includes("hotmail") || domain.includes("live.com")) {
    return { label: "Outlook", isOneBox: false };
  }
  return { label: "External", isOneBox: false };
}

function dedupeUnifiedEmails(items: RealEmailItem[]): RealEmailItem[] {
  const messageFingerprint = (item: RealEmailItem) =>
    [
      extractCleanEmail(item.from),
      extractCleanEmail(item.to),
      item.subject.trim().toLowerCase(),
      String(item.dateMs || 0),
      item.body.trim().slice(0, 160),
    ].join("|");
  const sentFromAddresses = new Set(
    items
      .filter((item) => item.folder === "sent")
      .map((item) => extractCleanEmail(item.from))
      .filter(Boolean)
  );
  const sentFingerprints = new Set(
    items
      .filter((item) => item.folder === "sent")
      .map(messageFingerprint)
  );
  const normalized = items.map((item) =>
    item.folder === "inbox" &&
    ((item.accountEmail &&
      extractCleanEmail(item.from) === extractCleanEmail(item.accountEmail)) ||
      sentFromAddresses.has(extractCleanEmail(item.from)) ||
      sentFingerprints.has(messageFingerprint(item)))
      ? { ...item, folder: "sent" as const }
      : item
  );
  const sentKeys = new Set(
    normalized
      .filter((item) => item.folder === "sent")
      .map((item) => item.id.replace(/^(?:in|sent|spam)-/, ""))
  );
  const seen = new Set<string>();
  return normalized.filter((item) => {
    const key = item.id.replace(/^(?:in|sent|spam)-/, "");
    const fingerprint = messageFingerprint(item);
    // Gmail all-mail can return a sent message in the inbox response too.
    if (item.folder === "inbox" && sentKeys.has(key)) return false;
    if (seen.has(`${item.folder}:${key}`) || seen.has(`${item.folder}:${fingerprint}`)) {
      return false;
    }
    seen.add(`${item.folder}:${key}`);
    seen.add(`${item.folder}:${fingerprint}`);
    return true;
  });
}

export default function UnifiedWorkspace() {
  const [accessDenied, setAccessDenied] = useState(false);
  const [loading, setLoading] = useState(true);
  const [contacts, setContacts] = useState<UnifiedContact[]>([]);
  const [oneboxDomains, setOneboxDomains] = useState<string[]>([]);
  const [activeContactId, setActiveContactId] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState("");

  const [allEmails, setAllEmails] = useState<RealEmailItem[]>([]);
  const [trackingMap, setTrackingMap] = useState<Record<string, MailTrackingRecord>>({});
  const [waChats, setWaChats] = useState<RealWaChat[]>([]);
  const [waProfileId, setWaProfileId] = useState("default");
  const [waConnected, setWaConnected] = useState(false);
  const [waMessages, setWaMessages] = useState<RealWaMessage[]>([]);
  const [loadingTimeline, setLoadingTimeline] = useState(false);

  // Link modal state (Step 1: WhatsApp number -> Step 2: Multi-email)
  const [linkModalOpen, setLinkModalOpen] = useState(false);
  const [phoneInput, setPhoneInput] = useState("");
  const [checkingPhone, setCheckingPhone] = useState(false);
  const [waPickerOpen, setWaPickerOpen] = useState(false);
  const [waPickerSearch, setWaPickerSearch] = useState("");
  const [verifiedWa, setVerifiedWa] = useState<{
    jid: string;
    phone: string;
    name: string;
  } | null>(null);
  const [emailInput, setEmailInput] = useState("");
  const [linkedEmails, setLinkedEmails] = useState<string[]>([]);
  const [linkDisplayName, setLinkDisplayName] = useState("");
  const [savingLink, setSavingLink] = useState(false);
  const [linkError, setLinkError] = useState("");

  // Reply bar state
  const [replyChannel, setReplyChannel] = useState<"whatsapp" | "email">("whatsapp");
  const [timelineChannel, setTimelineChannel] = useState<"all" | "whatsapp" | "email">("whatsapp");
  const [previewImage, setPreviewImage] = useState<string | null>(null);
  const [previewThumbUrl, setPreviewThumbUrl] = useState<string | null>(null);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const [retryingPreview, setRetryingPreview] = useState(false);
  const [emailRecipientOpen, setEmailRecipientOpen] = useState(false);
  const [replyTargetEmail, setReplyTargetEmail] = useState("");
  const [replySubject, setReplySubject] = useState("");
  const [replyText, setReplyText] = useState("");
  const [sending, setSending] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  const timelineEndRef = useRef<HTMLDivElement | null>(null);
  const emailRecipientRef = useRef<HTMLDivElement | null>(null);
  const replyTargetEmailRef = useRef("");
  const waLoadIdRef = useRef(0);

  useEffect(() => {
    if (!emailRecipientOpen) return;
    const close = (event: MouseEvent) => {
      if (!emailRecipientRef.current?.contains(event.target as Node)) {
        setEmailRecipientOpen(false);
      }
    };
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, [emailRecipientOpen]);

  const loadBaseData = useCallback(async () => {
    setLoading(true);
    try {
      const [contactsRes, inboxRes, sentRes, spamRes, waRes, trackRes] = await Promise.all([
        fetch("/api/unified/contacts", { cache: "no-store" }),
        fetch("/api/mail/inbox?folder=all-inboxes&limit=100", { cache: "no-store" }),
        fetch("/api/mail/inbox?folder=sent&limit=100", { cache: "no-store" }),
        fetch("/api/mail/inbox?folder=spam&limit=100", { cache: "no-store" }),
        fetch("/api/whatsapp?action=chats", { cache: "no-store" }),
        fetch("/api/mail/track?action=list", { cache: "no-store" }),
      ]);

      if (contactsRes.status === 403) {
        setAccessDenied(true);
        return;
      }
      if (contactsRes.ok) {
        const cData = await contactsRes.json().catch(() => null);
        if (Array.isArray(cData?.contacts)) {
          setContacts(cData.contacts);
        }
        if (Array.isArray(cData?.oneboxDomains)) {
          setOneboxDomains(cData.oneboxDomains);
        }
        if (typeof cData?.whatsappConnected === "boolean") {
          setWaConnected(cData.whatsappConnected);
        }
      }

      const combinedEmails: RealEmailItem[] = [];
      if (inboxRes.ok) {
        const iData = await inboxRes.json().catch(() => null);
        for (const m of iData?.messages || []) {
          combinedEmails.push({
            id: `in-${m.uid}-${m.accountEmail || ""}`,
            from: m.from || "",
            fromName: m.fromName || m.from || "",
            to: m.to || "",
            subject: m.subject || "(No subject)",
            snippet: m.snippet || "",
            body: m.body || m.snippet || "",
            bodyHtml: m.bodyHtml || undefined,
            date: m.date || "",
            dateMs: m.date ? new Date(m.date).getTime() : 0,
            folder: "inbox",
            seen: typeof m.seen === "boolean" ? m.seen : true,
            accountEmail: m.accountEmail || "",
          });
        }
      }
      if (sentRes.ok) {
        const sData = await sentRes.json().catch(() => null);
        for (const m of sData?.messages || []) {
          combinedEmails.push({
            id: `sent-${m.uid}-${m.accountEmail || ""}`,
            from: m.from || "",
            fromName: m.fromName || m.from || "",
            to: m.to || "",
            subject: m.subject || "(No subject)",
            snippet: m.snippet || "",
            body: m.body || m.snippet || "",
            bodyHtml: m.bodyHtml || undefined,
            date: m.date || "",
            dateMs: m.date ? new Date(m.date).getTime() : 0,
            folder: "sent",
            accountEmail: m.accountEmail || "",
            messageId: m.messageId || undefined,
            trackingId: m.trackingId || undefined,
          });
        }
      }
      if (trackRes.ok) {
        const tData = await trackRes.json().catch(() => null);
        if (tData?.ok && Array.isArray(tData.items)) {
          const nextMap: Record<string, MailTrackingRecord> = {};
          for (const it of tData.items as MailTrackingRecord[]) {
            if (it.trackingId && !nextMap[it.trackingId]) nextMap[it.trackingId] = it;
            if (it.messageId && !nextMap[it.messageId]) nextMap[it.messageId] = it;
            if (it.recipientEmail && it.subject) {
              const cleanRec = extractCleanEmail(it.recipientEmail);
              const cleanSubj = String(it.subject).trim().toLowerCase();
              const normSubj = cleanSubj.replace(/^(re|fwd|fw)\s*:\s*/i, "");
              if (!nextMap[`${cleanRec}::${cleanSubj}`]) {
                nextMap[`${cleanRec}::${cleanSubj}`] = it;
              }
              if (!nextMap[`${cleanRec}::${normSubj}`]) {
                nextMap[`${cleanRec}::${normSubj}`] = it;
              }
            }
          }
          setTrackingMap(nextMap);
        }
      }
      if (spamRes.ok) {
        const sData = await spamRes.json().catch(() => null);
        for (const m of sData?.messages || []) {
          combinedEmails.push({
            id: `spam-${m.uid}-${m.accountEmail || ""}`,
            from: m.from || "",
            fromName: m.fromName || m.from || "",
            to: m.to || "",
            subject: m.subject || "(No subject)",
            snippet: m.snippet || "",
            body: m.body || m.snippet || "",
            bodyHtml: m.bodyHtml || undefined,
            date: m.date || "",
            dateMs: m.date ? new Date(m.date).getTime() : 0,
            folder: "spam",
            seen: typeof m.seen === "boolean" ? m.seen : true,
            accountEmail: m.accountEmail || "",
          });
        }
      }
      setAllEmails(dedupeUnifiedEmails(combinedEmails));

      if (waRes.ok) {
        const wData = await waRes.json().catch(() => null);
        if (wData?.profileId) setWaProfileId(wData.profileId);
        if (wData?.status) setWaConnected(wData.status === "connected");
        if (Array.isArray(wData?.chats)) {
          setWaChats(wData.chats.filter((c: RealWaChat) => !c.isGroup));
        }
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const id = setTimeout(() => {
      void loadBaseData();
    }, 0);
    return () => clearTimeout(id);
  }, [loadBaseData]);

  useEffect(() => {
    let es: EventSource | null = null;
    try {
      es = new EventSource("/api/mail/track/stream");
      es.addEventListener("tracking_update", (ev) => {
        try {
          const payload = JSON.parse((ev as MessageEvent).data) as MailTrackingRecord;
          if (!payload?.trackingId) return;
          setTrackingMap((prev) => {
            const next = { ...prev, [payload.trackingId]: payload };
            if (payload.messageId) next[payload.messageId] = payload;
            if (payload.recipientEmail && payload.subject) {
              const cleanRec = extractCleanEmail(payload.recipientEmail);
              const cleanSubj = String(payload.subject).trim().toLowerCase();
              next[`${cleanRec}::${cleanSubj}`] = payload;
            }
            return next;
          });
        } catch {
          // ignore malformed SSE event
        }
      });
    } catch {
      // ignore SSE setup errors
    }
    return () => {
      es?.close();
    };
  }, []);

    const unreadStatsByContact = useMemo(() => {
    const map = new Map<
      string,
      {
        waUnread: number;
        totalEmailUnread: number;
        emailUnreadMap: Record<string, number>;
      }
    >();
    for (const c of contacts) {
      let waUnread = 0;
      if (c.whatsappJid && !c.whatsappJid.startsWith("email:")) {
        const cleanPhone = (c.whatsappPhone || c.whatsappJid.split("@")[0] || "").replace(/\D/g, "");
        const matchedChat = waChats.find((wc) => {
          if (wc.jid === c.whatsappJid) return true;
          const wcDigits = (wc.phone || wc.jid.split("@")[0] || "").replace(/\D/g, "");
          return Boolean(cleanPhone && wcDigits && (wcDigits === cleanPhone || wcDigits.endsWith(cleanPhone) || cleanPhone.endsWith(wcDigits)));
        });
        waUnread = matchedChat?.unreadCount || 0;
      }

      const emailList = (c.emails?.length ? c.emails : [c.email])
        .map((e) => e.trim().toLowerCase())
        .filter(Boolean);
      const emailUnreadMap: Record<string, number> = {};
      for (const em of emailList) emailUnreadMap[em] = 0;

      for (const m of allEmails) {
        if ((m.folder !== "inbox" && m.folder !== "spam") || m.seen !== false) continue;
        const fromAddr = extractCleanEmail(m.from);
        const toAddr = extractCleanEmail(m.to);
        for (const em of emailList) {
          if (fromAddr === em || toAddr === em) {
            emailUnreadMap[em] = (emailUnreadMap[em] || 0) + 1;
          }
        }
      }

      const totalEmailUnread = Object.values(emailUnreadMap).reduce((sum, n) => sum + n, 0);
      map.set(c.id, { waUnread, totalEmailUnread, emailUnreadMap });
    }
    return map;
  }, [contacts, waChats, allEmails]);

  const activeContact = useMemo(
    () => contacts.find((c) => c.id === activeContactId) || null,
    [contacts, activeContactId]
  );

  const activeContactUnread = activeContact
    ? unreadStatsByContact.get(activeContact.id) || {
        waUnread: 0,
        totalEmailUnread: 0,
        emailUnreadMap: {} as Record<string, number>,
      }
    : {
        waUnread: 0,
        totalEmailUnread: 0,
        emailUnreadMap: {} as Record<string, number>,
      };

  const loadWhatsAppForContact = useCallback(async (contact: UnifiedContact) => {
    if (!contact.whatsappJid || contact.whatsappJid.startsWith("email:")) {
      setWaMessages([]);
      setLoadingTimeline(false);
      return;
    }
    const loadId = ++waLoadIdRef.current;
    setLoadingTimeline(true);
    try {
      const res = await fetch(
        `/api/whatsapp?action=messages&jid=${encodeURIComponent(
          contact.whatsappJid
        )}&profileId=${encodeURIComponent(contact.whatsappProfileId || "default")}`,
        { cache: "no-store" }
      );
      if (res.ok) {
        const data = await res.json().catch(() => null);
        if (loadId === waLoadIdRef.current && Array.isArray(data?.messages)) {
          setWaMessages(data.messages);
        }
      }
    } finally {
      if (loadId === waLoadIdRef.current) setLoadingTimeline(false);
    }
  }, []);

  useEffect(() => {
    if (!activeContact) return;
    const syncBoth = () => {
      if (document.visibilityState !== "visible") return;
      void loadWhatsAppForContact(activeContact);
      Promise.all([
        fetch("/api/mail/inbox?folder=all-inboxes&limit=100", { cache: "no-store" }),
        fetch("/api/mail/inbox?folder=sent&limit=100", { cache: "no-store" }),
        fetch("/api/mail/inbox?folder=spam&limit=100", { cache: "no-store" }),
      ])
        .then(async ([inboxRes, sentRes, spamRes]) => {
          const next: RealEmailItem[] = [];
          if (inboxRes.ok) {
            const iData = await inboxRes.json().catch(() => null);
            for (const m of iData?.messages || []) {
              next.push({
                id: `in-${m.uid}-${m.accountEmail || ""}`,
                from: m.from || "",
                fromName: m.fromName || m.from || "",
                to: m.to || "",
                subject: m.subject || "(No subject)",
                snippet: m.snippet || "",
                body: m.body || m.snippet || "",
                bodyHtml: m.bodyHtml || undefined,
                date: m.date || "",
                dateMs: m.date ? new Date(m.date).getTime() : 0,
                folder: "inbox",
                seen: typeof m.seen === "boolean" ? m.seen : true,
                accountEmail: m.accountEmail || "",
              });
            }
          }
          if (sentRes.ok) {
            const sData = await sentRes.json().catch(() => null);
            for (const m of sData?.messages || []) {
              next.push({
                id: `sent-${m.uid}-${m.accountEmail || ""}`,
                from: m.from || "",
                fromName: m.fromName || m.from || "",
                to: m.to || "",
                subject: m.subject || "(No subject)",
                snippet: m.snippet || "",
                body: m.body || m.snippet || "",
                bodyHtml: m.bodyHtml || undefined,
                date: m.date || "",
                dateMs: m.date ? new Date(m.date).getTime() : 0,
                folder: "sent",
                accountEmail: m.accountEmail || "",
              });
            }
          }
          if (spamRes.ok) {
            const sData = await spamRes.json().catch(() => null);
            for (const m of sData?.messages || []) {
              next.push({
                id: `spam-${m.uid}-${m.accountEmail || ""}`,
                from: m.from || "",
                fromName: m.fromName || m.from || "",
                to: m.to || "",
                subject: m.subject || "(No subject)",
                snippet: m.snippet || "",
                body: m.body || m.snippet || "",
                bodyHtml: m.bodyHtml || undefined,
                date: m.date || "",
                dateMs: m.date ? new Date(m.date).getTime() : 0,
                folder: "spam",
                accountEmail: m.accountEmail || "",
              });
            }
          }
          if (next.length > 0) setAllEmails(dedupeUnifiedEmails(next));
        })
        .catch(() => null);
    };

    const contactEmails = (activeContact.emails?.length
      ? activeContact.emails
      : [activeContact.email]
    ).filter(Boolean);
    setReplyTargetEmail((current) => {
      const stillAvailable = current && contactEmails.some(
        (email) => email.toLowerCase() === current.toLowerCase()
      );
      const next = stillAvailable ? current : contactEmails[0] || "";
      replyTargetEmailRef.current = next;
      return next;
    });
    void loadWhatsAppForContact(activeContact);
    const t = setInterval(syncBoth, 8000);
    return () => {
      clearInterval(t);
    };
  }, [activeContact, loadWhatsAppForContact]);

  // Unique real email contacts extracted from actual Inbox + Sent emails
  const realEmailDirectory = useMemo(() => {
    const byEmail = new Map<string, { email: string; name: string }>();
    for (const m of allEmails) {
      const candidates =
        m.folder === "sent"
          ? [{ raw: m.to, name: "" }]
          : [{ raw: m.from, name: m.fromName }];
      for (const c of candidates) {
        const clean = extractCleanEmail(c.raw);
        if (!clean || !clean.includes("@")) continue;
        if (!byEmail.has(clean)) {
          byEmail.set(clean, {
            email: clean,
            name: c.name && c.name !== clean ? c.name : clean.split("@")[0],
          });
        }
      }
    }
    return Array.from(byEmail.values()).sort((a, b) => a.email.localeCompare(b.email));
  }, [allEmails]);

  const filteredEmailDirectory = useMemo(() => {
    const q = emailInput.trim().toLowerCase();
    const list = q
      ? realEmailDirectory.filter(
          (e) => e.email.includes(q) || e.name.toLowerCase().includes(q)
        )
      : realEmailDirectory;
    return list.slice(0, 30);
  }, [realEmailDirectory, emailInput]);

  const filteredWaChats = useMemo(() => {
    const q = waPickerSearch.trim().toLowerCase();
    const qDigits = waPickerSearch.replace(/\D/g, "");
    const list = q
      ? waChats.filter(
          (c) =>
            c.name.toLowerCase().includes(q) ||
            (qDigits && (c.phone || "").replace(/\D/g, "").includes(qDigits)) ||
            c.jid.toLowerCase().includes(q)
        )
      : waChats;
    return list;
  }, [waChats, waPickerSearch]);

  const filteredContacts = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return contacts;
    return contacts.filter(
      (c) =>
        c.displayName.toLowerCase().includes(q) ||
        (c.emails || [c.email]).some((em) => em.toLowerCase().includes(q)) ||
        (c.whatsappPhone || "").includes(q)
    );
  }, [contacts, searchQuery]);

  const timelineItems = useMemo<TimelineItem[]>(() => {
    if (!activeContact) return [];
    const targetSet = new Set(
      (activeContact.emails && activeContact.emails.length > 0
        ? activeContact.emails
        : [activeContact.email]
      ).map((e) => e.toLowerCase())
    );
    const selectedEmail = (
      replyTargetEmail || activeContact.emails?.[0] || activeContact.email
    ).toLowerCase();

    const emailItems: TimelineItem[] = allEmails
      .filter((m) => {
        const fromClean = extractCleanEmail(m.from);
        const toClean = extractCleanEmail(m.to);
        const belongsToSelectedMailbox =
          !selectedEmail || selectedEmail === fromClean || selectedEmail === toClean;
        return (
          (targetSet.has(fromClean) || targetSet.has(toClean)) &&
          belongsToSelectedMailbox
        );
      })
      .map((m) => {
        const fromClean = extractCleanEmail(m.from);
        const toClean = extractCleanEmail(m.to);
        const peer = m.folder === "sent" ? toClean : fromClean;
        const cleanSubj = (m.subject || "").trim().toLowerCase();
        const normSubj = cleanSubj.replace(/^(re|fwd|fw)\s*:\s*/i, "");
        const tracked =
          m.folder === "sent"
            ? (m.trackingId && trackingMap[m.trackingId]) ||
              (m.messageId && trackingMap[m.messageId]) ||
              trackingMap[`${toClean}::${cleanSubj}`] ||
              trackingMap[`${toClean}::${normSubj}`] ||
              null
            : null;
        return {
          kind: "email",
          id: m.id,
          timeMs: m.dateMs || 0,
          fromMe: m.folder === "sent",
          subject: m.subject,
          text: (m.body || m.snippet || "").trim(),
          html: m.bodyHtml,
          peerEmail: peer,
          meta: m.folder === "sent" ? `Email Sent` : `Email Received`,
          deliveryStatus: tracked?.status || m.deliveryStatus || (m.folder === "sent" ? "sent" : undefined),
          openClassification: tracked?.openClassification || m.openClassification,
          clickCount: tracked?.clickCount ?? m.clickCount,
          readAt: tracked?.readAt || m.readAt,
          mdnReceivedAt: tracked?.mdnReceivedAt || m.mdnReceivedAt,
          bounceReason: tracked?.bounceReason || m.bounceReason,
        };
      });

    const waItems: TimelineItem[] = waMessages.map((w) => ({
      kind: "whatsapp",
      id: `wa-${w.id}`,
      timeMs: w.timestamp > 1_000_000_000_000 ? w.timestamp : (w.timestamp || 0) * 1000,
      fromMe: w.fromMe,
      text:
        w.text ||
        (w.mediaType ? `[${w.mediaType}${w.fileName ? `: ${w.fileName}` : ""}]` : ""),
      meta: w.fromMe ? "WhatsApp Sent" : "WhatsApp Received",
      status: w.status,
      jid: w.jid,
      mediaType: w.mediaType,
      fileName: w.fileName,
      mimeType: w.mimeType,
      hasMedia: w.hasMedia,
      thumbnailDataUrl: w.thumbnailDataUrl,
    }));

    return [...emailItems, ...waItems].sort((a, b) => a.timeMs - b.timeMs);
  }, [activeContact, allEmails, replyTargetEmail, waMessages, trackingMap]);

  const visibleTimelineItems = useMemo(
    () =>
      timelineChannel === "all"
        ? timelineItems
        : timelineItems.filter((item) => item.kind === timelineChannel),
    [timelineChannel, timelineItems]
  );

  useEffect(() => {
    if (timelineItems.length > 0) {
      timelineEndRef.current?.scrollIntoView({ behavior: "smooth" });
    }
  }, [timelineItems.length, activeContactId]);

  const openNewLinkModal = () => {
    setPhoneInput("");
    setVerifiedWa(null);
    setWaPickerOpen(false);
    setEmailInput("");
    setLinkedEmails([]);
    setLinkDisplayName("");
    setLinkError("");
    setLinkModalOpen(true);
  };

  const openEditLinkModal = (contact: UnifiedContact) => {
    setPhoneInput(formatPhoneLabel(contact.whatsappPhone, contact.whatsappJid));
    setVerifiedWa({
      jid: contact.whatsappJid,
      phone: contact.whatsappPhone || contact.whatsappJid.split("@")[0],
      name: contact.displayName,
    });
    setWaPickerOpen(false);
    setEmailInput("");
    setLinkedEmails(
      contact.emails && contact.emails.length > 0 ? contact.emails : [contact.email]
    );
    setLinkDisplayName(contact.displayName);
    setLinkError("");
    setLinkModalOpen(true);
  };

  const handleVerifyPhone = async () => {
    setLinkError("");
    if (phoneInput.replace(/\D/g, "").length < 7) {
      setLinkError("Enter a valid phone number (with country code, e.g. 919870083301).");
      return;
    }
    setCheckingPhone(true);
    try {
      const res = await fetch("/api/whatsapp", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "check_number",
          phone: phoneInput,
          profileId: waProfileId,
        }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.exists || !data?.jid) {
        setVerifiedWa(null);
        setLinkError(data?.error || "This number does not have an active WhatsApp account.");
        return;
      }
      setVerifiedWa({
        jid: data.jid,
        phone: data.phone || phoneInput.replace(/\D/g, ""),
        name: data.name || data.phone || phoneInput,
      });
      if (!linkDisplayName) setLinkDisplayName(data.name || "");
    } finally {
      setCheckingPhone(false);
    }
  };

  const addEmailToList = (candidateRaw?: string) => {
    const clean = (candidateRaw ?? emailInput).trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(clean)) {
      setLinkError("Enter a valid email address.");
      return;
    }
    setLinkError("");
    setLinkedEmails((prev) => (prev.includes(clean) ? prev : [...prev, clean]));
    if (!candidateRaw) setEmailInput("");
  };

  const handleSaveLink = async (e: React.FormEvent) => {
    e.preventDefault();
    setLinkError("");

    const pendingEmail = emailInput.trim().toLowerCase();
    const finalEmails =
      /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(pendingEmail) &&
      !linkedEmails.includes(pendingEmail)
        ? [...linkedEmails, pendingEmail]
        : linkedEmails;

    if (waConnected && phoneInput.trim() && !verifiedWa) {
      setLinkError("Verify or select the WhatsApp number first, or clear the phone field to save Multi-Email only.");
      return;
    }
    if (finalEmails.length === 0) {
      setLinkError("Add at least one email address for this contact.");
      return;
    }

    const useWhatsApp = Boolean(waConnected && verifiedWa);
    setSavingLink(true);
    try {
      const res = await fetch("/api/unified/contacts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          displayName:
            linkDisplayName.trim() ||
            (useWhatsApp ? verifiedWa?.name : undefined) ||
            finalEmails[0].split("@")[0],
          emails: finalEmails,
          whatsappJid: useWhatsApp ? verifiedWa!.jid : "",
          whatsappPhone: useWhatsApp ? verifiedWa!.phone : null,
          whatsappProfileId: waProfileId,
        }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.ok) {
        setLinkError(data?.error || "Failed to link contact.");
        return;
      }
      setContacts((prev) => {
        const filtered = prev.filter((p) => p.id !== data.contact.id);
        return [data.contact, ...filtered];
      });
      setActiveContactId(data.contact.id);
      setLinkModalOpen(false);
      setNotice(`Saved ${data.contact.displayName} (${finalEmails.length} email${useWhatsApp ? " + WhatsApp" : ""})`);
      setTimeout(() => setNotice(null), 6000);
    } finally {
      setSavingLink(false);
    }
  };

  const handleDeleteLink = async (id: string) => {
    await fetch(`/api/unified/contacts?id=${encodeURIComponent(id)}`, {
      method: "DELETE",
    }).catch(() => null);
    setContacts((prev) => prev.filter((c) => c.id !== id));
    if (activeContactId === id) setActiveContactId(null);
  };

  const handleSendReply = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeContact || !replyText.trim() || sending) return;
    setSending(true);
    try {
      if (replyChannel === "whatsapp") {
        const res = await fetch("/api/whatsapp", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            action: "send_text",
            jid: activeContact.whatsappJid,
            text: replyText.trim(),
            profileId: activeContact.whatsappProfileId || waProfileId,
          }),
        });
        if (res.ok) {
          setReplyText("");
          await loadWhatsAppForContact(activeContact);
          setNotice("WhatsApp message sent");
        }
      } else {
        const toAddress = (
          replyTargetEmailRef.current ||
          replyTargetEmail ||
          activeContact.emails?.[0] ||
          activeContact.email
        ).trim();
        const lastEmail = [...allEmails]
          .reverse()
          .find(
            (m) =>
              extractCleanEmail(m.from) === toAddress.toLowerCase() ||
              extractCleanEmail(m.to) === toAddress.toLowerCase()
          );
        const subj =
          replySubject.trim() ||
          (lastEmail?.subject
            ? lastEmail.subject.startsWith("Re:")
              ? lastEmail.subject
              : `Re: ${lastEmail.subject}`
            : `Message for ${activeContact.displayName}`);
        const res = await fetch("/api/send-mail", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            to: toAddress,
            subject: subj,
            text: replyText.trim(),
            trackingEnabled: true,
            requestReadReceipt: true,
          }),
        });
        const result = await res.json().catch(() => null);
        if (res.ok && result?.ok !== false) {
          setAllEmails((prev) => [
            ...prev,
            {
              id: `local-sent-${Date.now()}`,
              from: "Me",
              fromName: "Me",
              to: toAddress,
              subject: subj,
              snippet: replyText.trim().slice(0, 110),
              body: replyText.trim(),
              date: new Date().toISOString(),
              dateMs: Date.now(),
              folder: "sent",
              accountEmail: "",
              trackingId: result.trackingId,
              deliveryStatus: result.deliveryStatus || "delivered",
            },
          ]);
          setReplyText("");
          setReplySubject("");
          setNotice(`Email sent to ${toAddress}`);
        } else {
          throw new Error(result?.error || "Email could not be sent");
        }
      }
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "Message could not be sent");
      setTimeout(() => setNotice(null), 3000);
    } finally {
      setSending(false);
    }
  };

  if (accessDenied) {
    return (
      <div className="h-[100dvh] w-full bg-[#f8f8f6] flex items-center justify-center p-6">
        <div className="max-w-sm w-full bg-white rounded-3xl border border-[#e5e7e2] p-6 text-center space-y-3 shadow-sm">
          <p className="text-base font-semibold text-[#181c1a]">
            Mail & WhatsApp Access Disabled
          </p>
          <p className="text-xs text-[#5a655e]">
            Your administrator has not enabled Mail & WhatsApp access for this account.
          </p>
          <Link
            href="/inbox"
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-[#2a7de1] text-white text-xs font-medium"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Back to Mail</span>
          </Link>
        </div>
      </div>
    );
  }

  if (loading) {
    return (
      <div className="h-[100dvh] w-full bg-[#f8f8f6] flex items-center justify-center">
        <OneBoxLoader label="Loading Mail & WhatsApp..." />
      </div>
    );
  }

  return (
    <div className="h-[100dvh] w-full bg-[#f8f8f6] flex flex-col overflow-hidden">
      {/* Top Header */}
      <header className="h-14 sm:h-16 px-2.5 sm:px-5 bg-white border-b border-[#e5e7e2] flex items-center justify-between gap-2 sm:gap-3 shrink-0">
        <div className="flex items-center gap-2 sm:gap-3 min-w-0">
          <BrandLogo size="sm" />
          <div className="hidden md:flex items-center gap-2 pl-3 border-l border-[#e5e7e2]">
            <span className="px-2.5 py-0.5 rounded-full bg-gradient-to-r from-[#2a7de1]/12 to-[#25D366]/15 text-[#181c1a] text-xs font-semibold">
              Mail & WhatsApp
            </span>
            <span className="text-xs text-[#5a655e]">
              WhatsApp + Multi-Email Timeline
            </span>
          </div>
        </div>

        <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
          <button
            type="button"
            onClick={openNewLinkModal}
            className="inline-flex items-center gap-1.5 px-2.5 sm:px-3.5 py-1.5 rounded-full bg-[#181c1a] hover:bg-[#2c332f] text-white text-xs font-medium cursor-pointer transition-colors"
          >
            <UserPlus className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Link Contact</span>
            <span className="sm:hidden">Link</span>
          </button>
          <button
            type="button"
            onClick={() => void loadBaseData()}
            title="Refresh contacts & messages"
            className="p-2 rounded-full hover:bg-[#f2f3ef] text-[#5a655e] cursor-pointer"
          >
            <RefreshCw className="w-4 h-4" />
          </button>
          <Link
            href="/inbox"
            className="inline-flex items-center gap-1 px-2.5 sm:px-3.5 py-1.5 rounded-full bg-[#2a7de1] hover:bg-[#1e64c2] text-white text-xs font-medium transition-colors"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Back to Mail</span>
            <span className="sm:hidden">Mail</span>
          </Link>
        </div>
      </header>

      {notice && (
        <div className="fixed bottom-5 right-4 sm:right-5 z-[90] bg-white/95 backdrop-blur-md text-[#181c1a] px-3.5 py-2.5 rounded-2xl shadow-[0_12px_32px_rgba(24,28,26,0.12)] border border-[#e5e7e2] flex items-center gap-3 max-w-[calc(100vw-2rem)] sm:max-w-md">
          <span className="w-8 h-8 rounded-full bg-[#046638]/10 text-[#046638] flex items-center justify-center shrink-0">
            <CheckCircle2 className="w-4 h-4" />
          </span>
          <span className="text-xs sm:text-[13px] font-medium text-[#181c1a] truncate min-w-0">
            {notice}
          </span>
          <button
            type="button"
            onClick={() => setNotice(null)}
            aria-label="Dismiss"
            className="p-1.5 rounded-full hover:bg-[#f2f3ef] text-[#5a655e] hover:text-[#181c1a] cursor-pointer transition-colors shrink-0"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Main Split Workspace */}
      <div className="flex-1 flex min-h-0">
        {/* Left Contacts List */}
        <aside
          className={`${
            activeContact ? "hidden md:flex" : "flex"
          } w-full md:w-80 lg:w-96 bg-white border-r border-[#e5e7e2] flex-col shrink-0`}
        >
          <div className="p-3.5 border-b border-[#f2f3ef] space-y-2.5">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold text-[#181c1a]">
                Linked Contacts ({contacts.length})
              </h2>
              <button
                type="button"
                onClick={openNewLinkModal}
                className="inline-flex items-center gap-1 text-xs font-medium text-[#2a7de1] hover:underline cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Add</span>
              </button>
            </div>
            <div className="flex items-center gap-2 px-3 py-1.5 rounded-full bg-[#f8f8f6] border border-[#e5e7e2]">
              <Search className="w-3.5 h-3.5 text-[#5a655e]" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search contacts, numbers, emails..."
                className="w-full bg-transparent text-xs text-[#181c1a] placeholder-[#5a655e] focus:outline-none"
              />
            </div>
          </div>

          <div className="flex-1 overflow-y-auto divide-y divide-[#f2f3ef]">
            {filteredContacts.length === 0 ? (
              <div className="p-8 text-center space-y-3">
                <div className="w-11 h-11 rounded-full bg-[#2a7de1]/10 text-[#2a7de1] flex items-center justify-center mx-auto">
                  <Link2 className="w-5 h-5" />
                </div>
                <p className="text-sm font-semibold text-[#181c1a]">
                  No unified contacts yet
                </p>
                <p className="text-xs text-[#5a655e]">
                  Add a verified WhatsApp number and link one or more email addresses (OneBox, Gmail, Zoho, etc.).
                </p>
                <button
                  type="button"
                  onClick={openNewLinkModal}
                  className="px-4 py-2 rounded-full bg-[#2a7de1] text-white text-xs font-medium cursor-pointer"
                >
                  Link First Contact
                </button>
              </div>
            ) : (
              filteredContacts.map((c) => {
                const isActive = c.id === activeContactId;
                const emailsList = c.emails?.length ? c.emails : [c.email];
                const hasOneBox = (c.oneboxEmails?.length || 0) > 0;
                const stats = unreadStatsByContact.get(c.id) || {
                  waUnread: 0,
                  totalEmailUnread: 0,
                  emailUnreadMap: {} as Record<string, number>,
                };
                return (
                  <div
                    key={c.id}
                    className={`flex items-center justify-between gap-2 px-3.5 py-3 cursor-pointer transition-colors ${
                      isActive ? "bg-[#2a7de1]/8" : "hover:bg-[#f8f8f6]"
                    }`}
                    onClick={() => {
                      setActiveContactId(c.id);
                      if (!c.whatsappJid || c.whatsappJid.startsWith("email:")) {
                        setReplyChannel("email");
                        setTimelineChannel("email");
                      }
                    }}
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="w-10 h-10 rounded-full bg-gradient-to-tr from-[#2a7de1] to-[#128C7E] text-white flex items-center justify-center text-xs font-semibold shrink-0">
                        {c.displayName.slice(0, 2).toUpperCase()}
                      </div>
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <p className="text-xs font-semibold text-[#181c1a] truncate">
                            {c.displayName}
                          </p>
                          {hasOneBox && (
                            <span className="px-1.5 py-0.5 rounded-full bg-[#2a7de1]/12 text-[#2a7de1] text-[9px] font-semibold shrink-0">
                              OneBox
                            </span>
                          )}
                        </div>
                        <div className="flex items-center gap-1.5 min-w-0">
                          <p className="text-[11px] text-[#2a7de1] truncate">
                            {emailsList[0]}
                            {emailsList.length > 1 ? ` +${emailsList.length - 1} more` : ""}
                          </p>
                          {stats.totalEmailUnread > 0 && (
                            <span className="px-1.5 py-0.5 rounded-full bg-[#2a7de1] text-white text-[9px] font-semibold leading-none shrink-0">
                              {stats.totalEmailUnread}
                            </span>
                          )}
                        </div>
                        <div className="flex items-center gap-1.5 min-w-0">
                          <p className="text-[10px] text-[#128C7E] truncate">
                            {c.whatsappJid && !c.whatsappJid.startsWith("email:")
                              ? `WhatsApp: ${formatPhoneLabel(c.whatsappPhone, c.whatsappJid)}`
                              : "Multi-Email Only"}
                          </p>
                          {stats.waUnread > 0 && (
                            <span className="px-1.5 py-0.5 rounded-full bg-[#25D366] text-white text-[9px] font-semibold leading-none shrink-0">
                              {stats.waUnread}
                            </span>
                          )}
                        </div>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        void handleDeleteLink(c.id);
                      }}
                      title="Unlink contact"
                      className="p-1.5 rounded-full text-[#5a655e] hover:bg-[#fee4e2] hover:text-[#b42318] cursor-pointer shrink-0"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                );
              })
            )}
          </div>
        </aside>

        {/* Right Unified Timeline */}
        <section
          className={`${
            activeContact ? "flex" : "hidden md:flex"
          } flex-1 flex-col min-w-0 bg-[#f8f8f6]`}
        >
          {!activeContact ? (
            <div className="flex-1 flex flex-col items-center justify-center text-center p-8 space-y-3">
              <div className="w-14 h-14 rounded-2xl bg-white border border-[#e5e7e2] shadow-xs flex items-center justify-center gap-1">
                <Mail className="w-5 h-5 text-[#2a7de1]" />
                <MessageSquare className="w-5 h-5 text-[#128C7E]" />
              </div>
              <h3 className="text-base font-semibold text-[#181c1a]">
                Select a Unified Contact
              </h3>
              <p className="text-xs text-[#5a655e] max-w-sm">
                View all Emails (OneBox, Gmail, Zoho, etc.) and WhatsApp messages for a verified contact in one chronological timeline.
              </p>
            </div>
          ) : (
            <>
              {/* Contact Header */}
              <div className="px-4 py-3 bg-white border-b border-[#e5e7e2] flex items-center justify-between gap-3 shrink-0">
                <div className="flex items-center gap-3 min-w-0">
                  <button
                    type="button"
                    onClick={() => setActiveContactId(null)}
                    className="md:hidden p-1.5 rounded-full hover:bg-[#f2f3ef] text-[#181c1a] cursor-pointer"
                  >
                    <ArrowLeft className="w-4 h-4" />
                  </button>
                  <div className="w-9 h-9 rounded-full bg-gradient-to-tr from-[#2a7de1] to-[#128C7E] text-white flex items-center justify-center text-xs font-semibold shrink-0">
                    {activeContact.displayName.slice(0, 2).toUpperCase()}
                  </div>
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <h3 className="text-sm font-semibold text-[#181c1a] truncate">
                        {activeContact.displayName}
                      </h3>
                      {activeContact.whatsappJid && !activeContact.whatsappJid.startsWith("email:") && (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#25D366]/12 text-[#128C7E] text-[10px] font-medium">
                          <Phone className="w-2.5 h-2.5" />
                          {formatPhoneLabel(
                            activeContact.whatsappPhone,
                            activeContact.whatsappJid
                          )}
                        </span>
                      )}
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5 mt-1">
                      {(activeContact.emails?.length
                        ? activeContact.emails
                        : [activeContact.email]
                      ).map((em) => {
                        const badge = getEmailProviderBadge(
                          em,
                          oneboxDomains,
                          activeContact.oneboxEmails
                        );
                        const cleanEm = em.trim().toLowerCase();
                        const emUnread = activeContactUnread.emailUnreadMap[cleanEm] || 0;
                        return (
                          <span
                            key={em}
                            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-medium border ${
                              badge.isOneBox
                                ? "bg-[#2a7de1]/10 border-[#2a7de1]/30 text-[#2a7de1]"
                                : "bg-[#f8f8f6] border-[#e5e7e2] text-[#181c1a]"
                            }`}
                          >
                            <Mail className="w-2.5 h-2.5" />
                            <span>{em}</span>
                            <span className="opacity-70">({badge.label})</span>
                            {emUnread > 0 && (
                              <span className="ml-0.5 px-1.5 py-0.5 rounded-full bg-[#2a7de1] text-white text-[9px] font-semibold leading-none">
                                {emUnread}
                              </span>
                            )}
                          </span>
                        );
                      })}
                    </div>
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  {loadingTimeline && (
                    <span className="text-[11px] text-[#5a655e]">Syncing...</span>
                  )}
                  <div className="hidden sm:inline-flex items-center p-0.5 rounded-full bg-[#f2f3ef] border border-[#e5e7e2]">
                    {(
                      [
                        { id: "all", label: "All" },
                        { id: "whatsapp", label: "WhatsApp" },
                        { id: "email", label: "Email" },
                      ] as const
                    ).map((tab) => (
                      <button
                        key={tab.id}
                        type="button"
                        onClick={() => {
                          setTimelineChannel(tab.id);
                          if (tab.id === "whatsapp" || tab.id === "email") {
                            setReplyChannel(tab.id);
                          }
                        }}
                        className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-medium cursor-pointer transition-colors ${
                          timelineChannel === tab.id
                            ? "bg-white text-[#181c1a] shadow-xs"
                            : "text-[#5a655e] hover:text-[#181c1a]"
                        }`}
                      >
                        <span>{tab.label}</span>
                        {tab.id === "whatsapp" && activeContactUnread.waUnread > 0 && (
                          <span className="px-1.5 py-0.5 rounded-full bg-[#25D366] text-white text-[9px] font-semibold leading-none">
                            {activeContactUnread.waUnread}
                          </span>
                        )}
                        {tab.id === "email" && activeContactUnread.totalEmailUnread > 0 && (
                          <span className="px-1.5 py-0.5 rounded-full bg-[#2a7de1] text-white text-[9px] font-semibold leading-none">
                            {activeContactUnread.totalEmailUnread}
                          </span>
                        )}
                      </button>
                    ))}
                  </div>
                  <button
                    type="button"
                    onClick={() => openEditLinkModal(activeContact)}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full border border-[#e5e7e2] bg-white hover:bg-[#f8f8f6] text-[11px] font-medium text-[#181c1a] cursor-pointer shrink-0"
                  >
                    <Pencil className="w-3 h-3" />
                    <span className="hidden sm:inline">Edit Emails</span>
                    <span className="sm:hidden">Edit</span>
                  </button>
                </div>
              </div>

              {/* Combined Timeline */}
              <div className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-3">
                {visibleTimelineItems.length === 0 ? (
                  <div className="py-16 text-center text-xs text-[#5a655e]">
                    No Email or WhatsApp history found for this contact yet.
                  </div>
                ) : (
                  visibleTimelineItems.map((item) => {
                    const badge =
                      item.kind === "email"
                        ? getEmailProviderBadge(
                            item.peerEmail,
                            oneboxDomains,
                            activeContact.oneboxEmails
                          )
                        : null;
                    const mediaUrl =
                      item.kind === "whatsapp" && item.hasMedia && item.jid
                        ? `/api/whatsapp?profileId=${encodeURIComponent(
                            activeContact.whatsappProfileId || "default"
                          )}&downloadJid=${encodeURIComponent(item.jid)}&messageId=${encodeURIComponent(item.id.replace(/^wa-/, ""))}`
                        : null;
                    if (item.kind === "email") {
                      return (
                        <div
                          key={item.id}
                          className={`flex ${item.fromMe ? "justify-end" : "justify-start"}`}
                        >
                          <div className="w-full max-w-[92%] sm:max-w-[78%] rounded-2xl bg-white border border-[#e5e7e2] shadow-xs overflow-hidden">
                            {/* Email Header */}
                            <div
                              className={`px-4 py-2.5 border-b border-[#eef0eb] ${
                                item.fromMe ? "bg-[#f4f8ff]" : "bg-[#f8fafd]"
                              }`}
                            >
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                                  <span
                                    className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold ${
                                      item.fromMe
                                        ? "bg-[#2a7de1] text-white"
                                        : "bg-[#2a7de1]/12 text-[#2a7de1]"
                                    }`}
                                  >
                                    <Mail className="w-2.5 h-2.5" />
                                    <span>{item.meta}</span>
                                  </span>
                                  {badge && (
                                    <span
                                      className={`px-2 py-0.5 rounded-full text-[10px] font-medium ${
                                        badge.isOneBox
                                          ? "bg-[#046638]/10 text-[#046638]"
                                          : "bg-white border border-[#e5e7e2] text-[#5a655e]"
                                      }`}
                                    >
                                      {badge.label} · {item.peerEmail}
                                    </span>
                                  )}
                                  {item.fromMe && item.deliveryStatus && (
                                    <span
                                      title={
                                        item.deliveryStatus === "bounced"
                                          ? `Bounced${item.bounceReason ? `: ${item.bounceReason}` : ""}`
                                          : item.deliveryStatus === "failed"
                                          ? `Failed${item.bounceReason ? `: ${item.bounceReason}` : ""}`
                                          : item.deliveryStatus === "deferred"
                                          ? "Deferred — temporary delivery delay"
                                          : item.deliveryStatus === "read_receipt"
                                          ? `Read Receipt Received${item.mdnReceivedAt ? ` at ${new Date(item.mdnReceivedAt).toLocaleString()}` : ""}`
                                          : item.deliveryStatus === "clicked"
                                          ? `Link Clicked (${item.clickCount || 1}x)`
                                          : item.deliveryStatus === "opened" || item.deliveryStatus === "read"
                                          ? `Opened (Pixel${item.openClassification ? ` · ${item.openClassification}` : ""})${item.readAt ? ` at ${new Date(item.readAt).toLocaleString()}` : ""}`
                                          : item.deliveryStatus === "delivered"
                                          ? "Delivered — SMTP acceptance confirmed"
                                          : "Sent"
                                      }
                                      className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-white border text-[10px] font-semibold ${
                                        item.deliveryStatus === "bounced" || item.deliveryStatus === "failed"
                                          ? "border-[#b42318]/25 text-[#b42318]"
                                          : item.deliveryStatus === "deferred"
                                          ? "border-amber-500/30 text-amber-600"
                                          : item.deliveryStatus === "read_receipt"
                                          ? "border-[#046638]/25 text-[#046638]"
                                          : item.deliveryStatus === "opened" ||
                                            item.deliveryStatus === "read" ||
                                            item.deliveryStatus === "clicked"
                                          ? "border-[#2a7de1]/25 text-[#2a7de1]"
                                          : "border-[#e5e7e2] text-[#667781]"
                                      }`}
                                    >
                                      <span className="font-bold leading-none">
                                        {item.deliveryStatus === "bounced" || item.deliveryStatus === "failed"
                                          ? "!"
                                          : item.deliveryStatus === "deferred"
                                          ? "◷"
                                          : item.deliveryStatus === "sent" ||
                                            item.deliveryStatus === "queued" ||
                                            item.deliveryStatus === "sending"
                                          ? "✓"
                                          : "✓✓"}
                                      </span>
                                      <span>
                                        {item.deliveryStatus === "bounced"
                                          ? "Bounced"
                                          : item.deliveryStatus === "failed"
                                          ? "Failed"
                                          : item.deliveryStatus === "deferred"
                                          ? "Deferred"
                                          : item.deliveryStatus === "read_receipt"
                                          ? "Read Receipt"
                                          : item.deliveryStatus === "clicked"
                                          ? "Clicked"
                                          : item.deliveryStatus === "opened" || item.deliveryStatus === "read"
                                          ? "Read"
                                          : item.deliveryStatus === "delivered"
                                          ? "Delivered"
                                          : "Sent"}
                                      </span>
                                    </span>
                                  )}
                                </div>
                                <span className="text-[11px] text-[#5a655e] whitespace-nowrap">
                                  {item.timeMs ? new Date(item.timeMs).toLocaleString() : ""}
                                </span>
                              </div>
                              <p className="text-[13px] font-semibold text-[#181c1a] mt-1.5 leading-snug">
                                {item.subject || "(No subject)"}
                              </p>
                              <p className="text-[11px] text-[#5a655e] mt-0.5">
                                {item.fromMe ? `To: ${item.peerEmail}` : `From: ${item.peerEmail}`}
                              </p>
                            </div>

                            {/* Email Body (auto-sized to content) */}
                            <div className="px-4 py-3 bg-white">
                              {item.html ? (
                                <UnifiedEmailHtml html={item.html} />
                              ) : (
                                <UnifiedEmailTextBody text={item.text} />
                              )}
                            </div>
                          </div>
                        </div>
                      );
                    }

                    return (
                      <div
                        key={item.id}
                        className={`flex ${item.fromMe ? "justify-end" : "justify-start"}`}
                      >
                        <div
                          className={`max-w-[85%] sm:max-w-[70%] rounded-2xl px-4 py-2.5 shadow-xs border ${
                            item.fromMe
                              ? "bg-[#e7ffdb] border-[#25D366]/30 text-[#181c1a]"
                              : "bg-white border-[#e5e7e2] text-[#181c1a]"
                          }`}
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2 mb-1 select-none">
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-[#25D366]/15 text-[#128C7E]">
                              <MessageSquare className="w-2.5 h-2.5" />
                              <span>{item.meta}</span>
                            </span>
                            <span className="inline-flex items-center gap-1 text-[10px] text-[#5a655e]">
                              <span>{item.timeMs ? new Date(item.timeMs).toLocaleString() : ""}</span>
                              {item.fromMe && (
                                <span
                                  title={
                                    (item.status ?? 1) >= 4
                                      ? "Read"
                                      : (item.status ?? 1) === 3
                                      ? "Delivered"
                                      : (item.status ?? 1) === 0
                                      ? "Sending"
                                      : "Sent"
                                  }
                                  className={`font-bold leading-none ${
                                    (item.status ?? 1) >= 4 ? "text-[#53bdeb]" : "text-[#667781]"
                                  }`}
                                >
                                  {(item.status ?? 1) >= 3
                                    ? "✓✓"
                                    : (item.status ?? 1) === 0
                                    ? "◷"
                                    : "✓"}
                                </span>
                              )}
                            </span>
                          </div>
                          {item.mediaType === "image" &&
                            (item.thumbnailDataUrl || mediaUrl) && (
                              <button
                                type="button"
                                onClick={() => {
                                  if (!mediaUrl) return;
                                  setPreviewLoading(true);
                                  setPreviewError(null);
                                  setPreviewThumbUrl(item.thumbnailDataUrl || null);
                                  setPreviewImage(mediaUrl);
                                }}
                                className="mb-2 block cursor-zoom-in rounded-xl focus:outline-none"
                              >
                                {/* eslint-disable-next-line @next/next/no-img-element */}
                                <img
                                  src={item.thumbnailDataUrl || mediaUrl || ""}
                                  alt={item.fileName || "WhatsApp image"}
                                  className="max-w-[260px] max-h-[260px] w-auto h-auto rounded-xl object-contain bg-black/5"
                                  loading="lazy"
                                  decoding="async"
                                  onError={(event) => {
                                    if (
                                      item.thumbnailDataUrl &&
                                      event.currentTarget.src !== item.thumbnailDataUrl
                                    ) {
                                      event.currentTarget.src = item.thumbnailDataUrl;
                                    }
                                  }}
                                />
                              </button>
                            )}
                          {item.mediaType === "video" && mediaUrl && (
                            <video controls src={mediaUrl} className="mb-2 max-h-80 max-w-full rounded-xl" />
                          )}
                          {item.mediaType === "audio" && mediaUrl && (
                            <audio controls src={mediaUrl} className="mb-2 max-w-full" />
                          )}
                          {item.mediaType === "document" && mediaUrl && (
                            <a
                              href={mediaUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="mb-2 block rounded-xl bg-[#f2f3ef] px-3 py-2 text-xs font-medium text-[#146dcc] hover:underline"
                            >
                              Download {item.fileName || "WhatsApp document"}
                            </a>
                          )}
                          {!(item.mediaType === "image" && mediaUrl && /^\[image/i.test(item.text || "")) && (
                            <p className="text-xs sm:text-[13px] whitespace-pre-wrap break-words leading-relaxed">
                              {item.text ? <UnifiedLinkifiedText text={item.text} /> : "(No text)"}
                            </p>
                          )}
                        </div>
                      </div>
                    );
                  })
                )}
                <div ref={timelineEndRef} />
              </div>

              {/* Dual-Channel Reply Composer */}
              <form
                onSubmit={handleSendReply}
                className="p-2.5 sm:p-4 pb-[max(0.625rem,env(safe-area-inset-bottom))] bg-white border-t border-[#e5e7e2] space-y-2 shrink-0"
              >
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-[11px] font-medium text-[#5a655e]">Reply via:</span>
                  {activeContact.whatsappJid && !activeContact.whatsappJid.startsWith("email:") && (
                    <button
                      type="button"
                      onClick={() => {
                        setReplyChannel("whatsapp");
                        setTimelineChannel("whatsapp");
                      }}
                      className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-medium cursor-pointer transition-colors ${
                        replyChannel === "whatsapp"
                          ? "bg-[#128C7E] text-white"
                          : "bg-[#f2f3ef] text-[#5a655e]"
                      }`}
                    >
                      <MessageSquare className="w-3 h-3" />
                      <span>WhatsApp</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      setReplyChannel("email");
                      setTimelineChannel("email");
                    }}
                    className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-medium cursor-pointer transition-colors ${
                      replyChannel === "email"
                        ? "bg-[#2a7de1] text-white"
                        : "bg-[#f2f3ef] text-[#5a655e]"
                    }`}
                  >
                    <Mail className="w-3 h-3" />
                    <span>Email</span>
                  </button>
                  {replyChannel === "email" &&
                    (activeContact.emails?.length || 0) > 1 && (
                      <div ref={emailRecipientRef} className="relative ml-auto">
                        <button
                          type="button"
                          aria-haspopup="listbox"
                          aria-expanded={emailRecipientOpen}
                          onClick={() => setEmailRecipientOpen((open) => !open)}
                          className="inline-flex max-w-[260px] items-center gap-2 rounded-full border border-[#e5e7e2] bg-[#f8f8f6] px-3 py-1.5 text-[11px] text-[#181c1a] shadow-xs hover:bg-white"
                        >
                          <span className="truncate">To: {replyTargetEmail || activeContact.emails[0]}</span>
                          <span className="text-[10px] text-[#5a655e]">⌄</span>
                        </button>
                        <div
                          className={`absolute right-0 bottom-full z-50 mb-2 w-[min(19rem,calc(100vw-2rem))] origin-bottom-right overflow-hidden rounded-2xl border border-[#e5e7e2] bg-white p-1.5 shadow-xl transition duration-150 ${
                            emailRecipientOpen
                              ? "visible translate-y-0 scale-100 opacity-100"
                              : "invisible translate-y-1 scale-95 opacity-0 pointer-events-none"
                          }`}
                        >
                          <p className="px-3 py-2 text-[10px] font-semibold uppercase tracking-wider text-[#5a655e]">
                            Send email to
                          </p>
                          {activeContact.emails.map((em) => (
                            <button
                              key={em}
                              type="button"
                              onClick={() => {
                                replyTargetEmailRef.current = em;
                                setReplyTargetEmail(em);
                                setEmailRecipientOpen(false);
                              }}
                              className={`flex w-full items-center rounded-xl px-3 py-2 text-left text-xs transition-colors ${
                                (replyTargetEmail || activeContact.emails[0]) === em
                                  ? "bg-[#2a7de1]/10 font-semibold text-[#2a7de1]"
                                  : "text-[#181c1a] hover:bg-[#f8f8f6]"
                              }`}
                            >
                              <span className="truncate">{em}</span>
                              {(replyTargetEmail || activeContact.emails[0]) === em && (
                                <span className="ml-auto">✓</span>
                              )}
                            </button>
                          ))}
                        </div>
                      </div>
                    )}
                </div>

                {replyChannel === "email" && (
                  <input
                    type="text"
                    value={replySubject}
                    onChange={(e) => setReplySubject(e.target.value)}
                    placeholder="Subject (optional — auto-threads Re:)"
                    className="w-full px-3.5 py-1.5 rounded-xl border border-[#e5e7e2] text-xs text-[#181c1a] focus:border-[#2a7de1] focus:outline-none"
                  />
                )}

                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    value={replyText}
                    onChange={(e) => setReplyText(e.target.value)}
                    placeholder={
                      replyChannel === "whatsapp"
                        ? `Message ${activeContact.displayName} on WhatsApp...`
                        : `Email ${replyTargetEmail || activeContact.email}...`
                    }
                    className="flex-1 min-w-0 px-4 py-2.5 rounded-full bg-[#f8f8f6] border border-[#e5e7e2] text-xs sm:text-sm text-[#181c1a] focus:border-[#2a7de1] focus:bg-white focus:outline-none"
                  />
                  <button
                    type="submit"
                    disabled={sending || !replyText.trim()}
                    className={`px-4 py-2.5 rounded-full text-white text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-50 cursor-pointer transition-colors ${
                      replyChannel === "whatsapp"
                        ? "bg-[#128C7E] hover:bg-[#0e7266]"
                        : "bg-[#2a7de1] hover:bg-[#1e64c2]"
                    }`}
                  >
                    <Send className="w-3.5 h-3.5" />
                    <span>{sending ? "Sending..." : "Send"}</span>
                  </button>
                </div>
              </form>
            </>
          )}
        </section>
      </div>

      {previewImage && (
        <div
          className="fixed inset-0 z-[120] flex items-center justify-center bg-black/85 backdrop-blur-xs p-4"
          role="dialog"
          aria-modal="true"
          onClick={() => {
            setPreviewImage(null);
            setPreviewThumbUrl(null);
            setPreviewLoading(false);
            setPreviewError(null);
          }}
        >
          <button
            type="button"
            aria-label="Close image preview"
            onClick={() => {
              setPreviewImage(null);
              setPreviewThumbUrl(null);
              setPreviewLoading(false);
              setPreviewError(null);
            }}
            className="fixed right-5 top-5 z-10 p-1 text-white/90 hover:text-white cursor-pointer transition-opacity"
          >
            <X className="w-7 h-7 drop-shadow" />
          </button>
          {previewLoading && !previewError && (
            <div className="flex flex-col items-center gap-2 text-white/90 text-xs">
              <Loader2 className="w-7 h-7 animate-spin" />
              <span>Loading original image...</span>
            </div>
          )}
          {previewError ? (
            <div
              onClick={(event) => event.stopPropagation()}
              className="max-w-md rounded-2xl bg-[#181c1a] border border-white/15 px-5 py-4 text-center text-white space-y-3 shadow-2xl"
            >
              {previewThumbUrl && (
                <div className="flex flex-col items-center gap-2">
                  <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-medium bg-amber-500/20 text-amber-300 border border-amber-400/30">
                    Preview Thumbnail Only (Low Resolution)
                  </span>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={previewThumbUrl}
                    alt="Low-resolution chat preview thumbnail"
                    className="max-h-[45vh] max-w-full w-auto h-auto rounded-lg object-contain border border-white/10"
                  />
                </div>
              )}
              <p className="text-sm font-medium">Original image unavailable</p>
              <p className="text-xs text-white/70">{previewError}</p>
              <button
                type="button"
                disabled={retryingPreview}
                onClick={async () => {
                  if (retryingPreview || !previewImage) return;
                  setRetryingPreview(true);
                  setPreviewError(null);
                  setPreviewLoading(true);
                  try {
                    const base = previewImage.split("&_retry=")[0];
                    const nextUrl = `${base}&_retry=${Date.now()}`;
                    const res = await fetch(nextUrl, { cache: "no-store" });
                    if (res.ok) {
                      setPreviewImage(nextUrl);
                      if (activeContact) {
                        void loadWhatsAppForContact(activeContact);
                      }
                    } else {
                      const data = await res.json().catch(() => null);
                      setPreviewLoading(false);
                      setPreviewError(
                        data?.error ||
                          "WhatsApp did not return the full-resolution media for this message. Only the chat preview thumbnail is available."
                      );
                    }
                  } catch {
                    setPreviewLoading(false);
                    setPreviewError("Network error while retrying original image download.");
                  } finally {
                    setRetryingPreview(false);
                  }
                }}
                className="px-3.5 py-1.5 rounded-lg bg-[#128C7E] hover:bg-[#0e7266] disabled:opacity-60 text-xs font-medium cursor-pointer"
              >
                {retryingPreview ? "Retrying..." : "Retry"}
              </button>
            </div>
          ) : (
            /* eslint-disable-next-line @next/next/no-img-element */
            <img
              src={previewImage}
              alt="WhatsApp original media preview"
              onClick={(event) => event.stopPropagation()}
              onLoad={() => {
                setPreviewLoading(false);
                setPreviewError(null);
              }}
              onError={() => {
                setPreviewLoading(false);
                setPreviewError(
                  "WhatsApp did not return the full-resolution media for this message. Only the chat preview thumbnail is available."
                );
              }}
              className={`max-h-[88vh] max-w-[92vw] w-auto h-auto rounded-xl object-contain shadow-2xl ${
                previewLoading ? "hidden" : "block"
              }`}
            />
          )}
        </div>
      )}

      {/* Step 1: Verified WhatsApp Number -> Step 2: Multi-Email + Auto-Detect OneBox Modal */}
      {linkModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/40 backdrop-blur-[1px] flex items-end sm:items-center justify-center p-0 sm:p-4">
          <form
            onSubmit={handleSaveLink}
            className="w-full max-w-lg bg-white rounded-t-3xl sm:rounded-3xl border border-[#e5e7e2] shadow-2xl p-4 sm:p-6 space-y-4 max-h-[92dvh] overflow-y-auto"
          >
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-base font-semibold text-[#181c1a]">
                  {waConnected ? "Link WhatsApp Number + Multi-Email" : "Add Multi-Email Contact"}
                </h3>
                <p className="text-xs text-[#5a655e]">
                  {waConnected
                    ? "Link a WhatsApp number with one or more emails, or add Multi-Email only."
                    : "WhatsApp is not connected. Connect WhatsApp in the WhatsApp tab first to link a number + email."}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setLinkModalOpen(false)}
                className="p-1.5 rounded-full hover:bg-[#f2f3ef] text-[#5a655e] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {linkError && (
              <div className="px-3 py-2 rounded-xl bg-red-50 border border-red-200 text-xs text-red-700">
                {linkError}
              </div>
            )}

            {!waConnected ? (
              <div className="px-3.5 py-2.5 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-800 flex items-center justify-between gap-2">
                <span>
                  WhatsApp inbox me connect karne ke baad hi WhatsApp number + email link kar sakte ho. Abhi sirf Multi-Email add ho sakta hai.
                </span>
                <Link
                  href="/whatsapp"
                  className="px-2.5 py-1 rounded-lg bg-[#128C7E] text-white text-[11px] font-semibold shrink-0 hover:bg-[#0e7266]"
                >
                  Connect WhatsApp
                </Link>
              </div>
            ) : (
            <div className="space-y-1.5 relative">
              <label className="text-xs font-semibold text-[#181c1a]">
                1. WhatsApp Contact Number (optional for Multi-Email only)
              </label>
              <div className="flex gap-2">
                <input
                  type="text"
                  value={phoneInput}
                  onChange={(e) => {
                    setPhoneInput(e.target.value);
                    setVerifiedWa(null);
                  }}
                  placeholder="Enter phone (e.g. +919870083301)"
                  className="flex-1 min-w-0 px-3.5 py-2 rounded-xl border border-[#e5e7e2] text-xs text-[#181c1a] focus:border-[#128C7E] focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => setWaPickerOpen((v) => !v)}
                  title="Pick from connected WhatsApp contacts"
                  aria-label="Pick from WhatsApp contacts"
                  className={`px-3 py-2 rounded-xl border text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer shrink-0 transition-colors ${
                    waPickerOpen
                      ? "bg-[#25D366]/15 border-[#128C7E] text-[#128C7E]"
                      : "bg-[#f8f8f6] border-[#e5e7e2] text-[#128C7E] hover:bg-[#25D366]/10"
                  }`}
                >
                  <svg viewBox="0 0 24 24" className="w-4 h-4" fill="currentColor" aria-hidden="true">
                    <path d="M12.04 2C6.58 2 2.13 6.45 2.13 11.91c0 1.75.46 3.45 1.32 4.95L2 22l5.25-1.38c1.45.79 3.08 1.21 4.79 1.21 5.46 0 9.91-4.45 9.91-9.91C21.95 6.45 17.5 2 12.04 2zm5.79 14.02c-.24.68-1.41 1.3-1.95 1.38-.5.07-1.13.1-1.82-.12-.42-.13-.96-.31-1.65-.61-2.91-1.26-4.81-4.2-4.96-4.4-.14-.2-1.18-1.57-1.18-3 0-1.43.75-2.13 1.02-2.42.27-.29.59-.36.79-.36.2 0 .39 0 .56.01.18.01.42-.07.66.5.24.58.83 2.02.9 2.17.07.15.12.32.02.52-.1.2-.15.32-.3.5-.15.17-.31.39-.45.52-.15.15-.3.31-.13.61.17.3.76 1.25 1.63 2.03 1.12 1 2.06 1.31 2.36 1.46.3.15.47.12.65-.08.17-.2.75-.87.95-1.17.2-.3.4-.25.67-.15.27.1 1.74.82 2.04.97.3.15.5.22.57.35.07.13.07.75-.17 1.43z" />
                  </svg>
                </button>
                <button
                  type="button"
                  disabled={checkingPhone}
                  onClick={() => void handleVerifyPhone()}
                  className="px-3.5 py-2 rounded-xl bg-[#128C7E] hover:bg-[#0e7266] disabled:opacity-50 text-white text-xs font-semibold cursor-pointer shrink-0"
                >
                  {checkingPhone ? "Checking..." : "Verify"}
                </button>
              </div>

              {verifiedWa && (
                <div className="px-3 py-2 rounded-xl bg-[#25D366]/12 border border-[#25D366]/30 flex items-center justify-between text-xs text-[#128C7E]">
                  <span className="inline-flex items-center gap-1.5 font-semibold">
                    <CheckCircle2 className="w-4 h-4" />
                    WhatsApp Linked: {verifiedWa.name} ({formatPhoneLabel(verifiedWa.phone, verifiedWa.jid)})
                  </span>
                </div>
              )}
            </div>
            )}

            {/* Step 2: Clean Multi-Email Input + Subtle Typeahead */}
            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-[#181c1a]">
                2. Email Addresses (Add 1 or more: OneBox, Gmail, Zoho, etc.)
              </label>
              <div className="flex gap-2">
                <input
                  type="email"
                  value={emailInput}
                  onChange={(e) => setEmailInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      addEmailToList();
                    }
                  }}
                  placeholder="Type email address & click Add..."
                  className="flex-1 min-w-0 px-3.5 py-2 rounded-xl border border-[#e5e7e2] text-xs text-[#181c1a] focus:border-[#2a7de1] focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => addEmailToList()}
                  className="px-3.5 py-2 rounded-xl bg-[#2a7de1] hover:bg-[#1e64c2] text-white text-xs font-semibold cursor-pointer shrink-0"
                >
                  Add
                </button>
              </div>

              {linkedEmails.length > 0 && (
                <div className="flex flex-wrap gap-1.5 pt-1">
                  {linkedEmails.map((em) => {
                    const badge = getEmailProviderBadge(em, oneboxDomains);
                    return (
                      <span
                        key={em}
                        className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-medium border ${
                          badge.isOneBox
                            ? "bg-[#2a7de1]/10 border-[#2a7de1]/30 text-[#2a7de1]"
                            : "bg-[#f8f8f6] border-[#e5e7e2] text-[#181c1a]"
                        }`}
                      >
                        <span>{em}</span>
                        <span className="text-[9px] font-semibold opacity-75">
                          ({badge.label})
                        </span>
                        <button
                          type="button"
                          onClick={() =>
                            setLinkedEmails((prev) => prev.filter((x) => x !== em))
                          }
                          className="hover:text-[#b42318] cursor-pointer"
                        >
                          <X className="w-3 h-3" />
                        </button>
                      </span>
                    );
                  })}
                </div>
              )}

              {emailInput.trim().length >= 2 && filteredEmailDirectory.length > 0 && (
                <div className="max-h-28 overflow-y-auto rounded-xl border border-[#e5e7e2] divide-y divide-[#f2f3ef]">
                  {filteredEmailDirectory.slice(0, 6).map((item) => {
                    const added = linkedEmails.includes(item.email);
                    const badge = getEmailProviderBadge(item.email, oneboxDomains);
                    return (
                      <button
                        key={item.email}
                        type="button"
                        onClick={() => {
                          addEmailToList(item.email);
                          if (!linkDisplayName) setLinkDisplayName(item.name);
                        }}
                        className={`w-full px-3 py-1.5 text-left text-xs flex items-center justify-between cursor-pointer ${
                          added
                            ? "bg-[#2a7de1]/10 text-[#2a7de1] font-semibold"
                            : "hover:bg-[#f8f8f6] text-[#181c1a]"
                        }`}
                      >
                        <span className="truncate">{item.name}</span>
                        <span className="text-[11px] text-[#5a655e] truncate ml-2">
                          {item.email} · {badge.label}
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-[#181c1a]">
                Contact Display Name
              </label>
              <input
                type="text"
                value={linkDisplayName}
                onChange={(e) => setLinkDisplayName(e.target.value)}
                placeholder="Enter contact name..."
                className="w-full px-3.5 py-2 rounded-xl border border-[#e5e7e2] text-xs text-[#181c1a] focus:border-[#2a7de1] focus:outline-none"
              />
            </div>

            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setLinkModalOpen(false)}
                className="px-4 py-2 rounded-full text-xs font-medium text-[#5a655e] hover:bg-[#f2f3ef] cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={savingLink}
                className="px-5 py-2 rounded-full bg-[#2a7de1] hover:bg-[#1e64c2] text-white text-xs font-semibold disabled:opacity-50 cursor-pointer"
              >
                {savingLink ? "Saving..." : "Save Unified Contact"}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* WhatsApp Forward-Style Contact Picker Popup */}
      {waPickerOpen && (
        <div
          className="fixed inset-0 z-[60] bg-black/45 backdrop-blur-[1px] flex items-center justify-center p-4"
          onClick={() => setWaPickerOpen(false)}
        >
          <div
            className="w-full max-w-md bg-white rounded-3xl border border-[#e5e7e2] shadow-2xl overflow-hidden flex flex-col max-h-[80vh]"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-3.5 bg-[#128C7E] text-white flex items-center justify-between">
              <div className="flex items-center gap-2">
                <MessageSquare className="w-4 h-4" />
                <h4 className="text-sm font-semibold">Select WhatsApp Contact</h4>
              </div>
              <button
                type="button"
                onClick={() => setWaPickerOpen(false)}
                className="p-1 rounded-full hover:bg-white/15 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-3 border-b border-[#f2f3ef] bg-[#f8f8f6]">
              <div className="flex items-center gap-2 px-3 py-2 rounded-full bg-white border border-[#e5e7e2]">
                <Search className="w-3.5 h-3.5 text-[#5a655e]" />
                <input
                  type="text"
                  autoFocus
                  value={waPickerSearch}
                  onChange={(e) => setWaPickerSearch(e.target.value)}
                  placeholder="Search WhatsApp name or number..."
                  className="w-full bg-transparent text-xs text-[#181c1a] placeholder-[#5a655e] focus:outline-none"
                />
                {waPickerSearch && (
                  <button
                    type="button"
                    onClick={() => setWaPickerSearch("")}
                    className="text-[#5a655e] hover:text-[#181c1a] cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            </div>

            <div className="flex-1 overflow-y-auto divide-y divide-[#f2f3ef]">
              {filteredWaChats.length === 0 ? (
                <div className="p-8 text-center text-xs text-[#5a655e]">
                  No WhatsApp contacts found. Make sure WhatsApp is connected.
                </div>
              ) : (
                filteredWaChats.map((chat) => (
                  <button
                    key={chat.jid}
                    type="button"
                    onClick={() => {
                      const phone = chat.phone || chat.jid.split("@")[0];
                      setVerifiedWa({ jid: chat.jid, phone, name: chat.name });
                      setPhoneInput(formatPhoneLabel(chat.phone, chat.jid));
                      if (!linkDisplayName) setLinkDisplayName(chat.name);
                      setWaPickerOpen(false);
                      setWaPickerSearch("");
                      setLinkError("");
                    }}
                    className={`w-full px-4 py-3 flex items-center gap-3 text-left cursor-pointer transition-colors ${
                      verifiedWa?.jid === chat.jid
                        ? "bg-[#25D366]/12"
                        : "hover:bg-[#f8f8f6]"
                    }`}
                  >
                    {chat.avatarUrl ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={chat.avatarUrl}
                        alt=""
                        referrerPolicy="no-referrer"
                        onError={(e) => {
                          e.currentTarget.style.display = "none";
                        }}
                        className="w-9 h-9 rounded-full object-cover shrink-0"
                      />
                    ) : (
                      <div className="w-9 h-9 rounded-full bg-[#128C7E] text-white flex items-center justify-center text-xs font-semibold shrink-0">
                        {(chat.name || "W").slice(0, 1).toUpperCase()}
                      </div>
                    )}
                    <div className="min-w-0 flex-1">
                      <p className="text-xs font-semibold text-[#181c1a] truncate">
                        {chat.name}
                      </p>
                      <p className="text-[11px] text-[#5a655e] truncate">
                        {formatPhoneLabel(chat.phone, chat.jid)}
                      </p>
                    </div>
                    {verifiedWa?.jid === chat.jid && (
                      <CheckCircle2 className="w-4 h-4 text-[#128C7E] shrink-0" />
                    )}
                  </button>
                ))
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
