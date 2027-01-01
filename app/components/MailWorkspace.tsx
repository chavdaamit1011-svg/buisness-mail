"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import { AnimatePresence, motion } from "framer-motion";
import { CheckCircle2, Pencil, Send, Undo2, X } from "lucide-react";
import TopBar from "./TopBar";
import Sidebar from "./Sidebar";
import EmailList from "./EmailList";
import EmailDetail from "./EmailDetail";
import ComposeModal, { OutgoingAttachment } from "./ComposeModal";
import SettingsModal, {
  BlockedAddressItem,
  MailGroupItem,
  ONEBOX_THEMES,
  WorkspacePreferences,
} from "./SettingsModal";
import LabelModal from "./LabelModal";
import DeviceApprovalPrompt from "./DeviceApprovalPrompt";
import { type ContactSuggestionItem } from "./ui/EmailSuggestDropdown";
import { sendPwaSystemNotification } from "../../lib/notifications/pwa-notify";
import OneBoxLoader from "./ui/OneBoxLoader";
import { pageVariants } from "../../lib/motion";
import {
  BusinessLabel,
  CategoryTab,
  DeliveryStatusType,
  EMPTY_SMTP_CONFIG,
  EmailMessage,
  FolderId,
  SmtpConfig,
} from "../types/mail";

interface ImapApiMessage {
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
  attachments?: {
    id: string;
    name: string;
    size: string;
    type: string;
    attIndex: number;
  }[];
  accountEmail?: string;
  senderAvatarUrl?: string;
  recipientAvatarUrl?: string;
  recipientName?: string;
  groupId?: number;
  groupName?: string;
  groupSenderEmail?: string;
  groupMemberCount?: number;
}

function getImapIdentityKey(
  msg: Pick<EmailMessage, "id" | "accountEmail">,
  fallbackAccount?: string | null
): string | null {
  if (!msg.id.startsWith("imap-")) return null;
  const uidMatch = msg.id.match(/-(\d+)$/);
  if (!uidMatch) return null;
  const uid = uidMatch[1];
  const emailFromId = msg.id.match(/^imap-([^@]+@[^-]+)-/)?.[1];
  const accountScope = (
    msg.accountEmail ||
    emailFromId ||
    fallbackAccount ||
    ""
  )
    .trim()
    .toLowerCase();
  return `${accountScope}::${uid}`;
}

function normalizeThreadSubject(subject: string): string {
  return (
    subject
      .replace(/^(?:re|fwd|fw):\s*/gi, "")
      .trim()
      .toLowerCase() || "(no subject)"
  );
}

function classifyEmailCategory(m: {
  from?: string;
  fromName?: string;
  subject?: string;
  snippet?: string;
  body?: string;
  unsubscribeUrl?: string;
}): CategoryTab {
  const sender = `${m.fromName || ""} ${m.from || ""}`.toLowerCase();
  const subject = (m.subject || "").toLowerCase();
  const content = `${subject} ${m.snippet || ""} ${(m.body || "").slice(0, 800)}`.toLowerCase();

  // 1. Social networks & community notifications
  const socialSenders =
    /(facebook|instagram|linkedin|twitter|x\.com|youtube|pinterest|snapchat|reddit|discord|quora|medium\.com|tiktok|threads\.net|meetup|github\.com|twitch|dribbble|behance|producthunt|stackoverflow|telegram|slack)/i;
  const socialKeywords =
    /(sent you a message|friend request|tagged you|new follower|followed you|liked your|commented on|replied to your|upvoted|connection request|mentioned you|invited you to connect|subscribed to your channel|\br\/[a-z0-9_]+)/i;
  if (socialSenders.test(sender) || socialKeywords.test(content)) {
    return "social";
  }

  // 2. Updates: OTPs, security alerts, invoices, receipts, shipping, bank alerts, bounces
  const updatesSenders =
    /(mailer-daemon|postmaster|security@|verify@|otp@|billing@|invoice@|receipts@|alerts@|notifications@|updates@|hdfc|icici|sbi|axis|kotak|razorpay|stripe|paypal|paytm|phonepe|irctc|aws\.amazon|accounts\.google|accountprotection\.microsoft|vercel|cloudflare|uber|ola)/i;
  const updatesKeywords =
    /(\botp\b|one-time password|verification code|verify your|security alert|new sign-in|login alert|password reset|reset your password|invoice|receipt|payment received|debited|credited|transaction alert|bank statement|order confirmed|has shipped|out for delivery|delivered|tracking number|flight|booking confirmed|delivery status notification|undelivered mail|mail delivery subsystem)/i;
  if (updatesSenders.test(sender) || updatesKeywords.test(content)) {
    return "updates";
  }

  // 3. Promotions: Deals, marketing, newsletters, coupons, shopping offers
  const promoSenders =
    /(newsletter|marketing@|promo@|promotions@|offers@|deals@|sales@|campaigns@|digest@|store@|shop@|zomato|swiggy|amazon\.|flipkart|myntra|nykaa|ajio|meesho|makemytrip|goibibo|bookmyshow|substack|mailchimp|sendgrid|hubspot|coursera|udemy|epicgames|ollama|jitter|ngrok|canva|figma|notion)/i;
  const promoKeywords =
    /(%\s*off|flat\s+\d+|discount|coupon|promo code|limited time|special offer|exclusive deal|flash sale|mega sale|shop now|buy now|order now|cashback|gift card|free trial|upgrade today|webinar|unsubscribe|opt out|manage preferences|view in browser|now available|half price|save big|gift a |registration is open|holiday present)/i;
  if (
    promoSenders.test(sender) ||
    promoKeywords.test(content) ||
    Boolean(m.unsubscribeUrl)
  ) {
    return "promotions";
  }

  // 4. Primary: Direct personal & business emails
  return "primary";
}

function mapImapMessages(
  messages: ImapApiMessage[],
  folder: FolderId
): EmailMessage[] {
  const mappedFolder: FolderId = folder === "starred" ? "inbox" : folder;
  return messages.map((m) => {
    const parsedTime = m.date ? new Date(m.date).getTime() : 0;
    return {
      id: m.accountEmail
        ? `imap-${m.accountEmail}-${mappedFolder}-${m.uid}`
        : `imap-${mappedFolder}-${m.uid}`,
      senderName: m.fromName || m.from || "Unknown",
      senderEmail: m.from,
      senderAvatarUrl: m.senderAvatarUrl,
      recipientAvatarUrl: m.recipientAvatarUrl,
      recipientName: m.recipientName,
      recipientEmail: m.to,
      accountEmail: m.accountEmail,
      sourceFolder: m.sourceFolder,
      subject: m.subject,
      snippet: m.snippet,
      body: m.body,
      bodyHtml: m.bodyHtml,
      attachments: Array.isArray(m.attachments)
        ? m.attachments.map((att) => ({
            id: att.id,
            name: att.name,
            size: att.size,
            type: att.type,
            downloadUrl: `/api/mail/attachment?folder=${encodeURIComponent(
              m.sourceFolder || mappedFolder
            )}&uid=${m.uid}&attIndex=${att.attIndex}${
              m.accountEmail
                ? `&account=${encodeURIComponent(m.accountEmail)}`
                : ""
            }`,
          }))
        : undefined,
      timestamp: m.date
        ? new Date(m.date).toLocaleString([], {
            month: "short",
            day: "numeric",
            hour: "2-digit",
            minute: "2-digit",
          })
        : "",
      dateMs: Number.isNaN(parsedTime) ? 0 : parsedTime,
      folder: mappedFolder,
      category: classifyEmailCategory({
        from: m.from,
        fromName: m.fromName,
        subject: m.subject,
        snippet: m.snippet,
        body: m.body,
      }),
      isRead: m.seen,
      isStarred: folder === "starred" ? true : m.flagged,
      isImportant: false,
      labels: [],
      ...(m.groupName ? { groupName: m.groupName } : {}),
      ...(m.groupId ? { groupId: m.groupId } : {}),
      ...(m.groupSenderEmail ? { groupSenderEmail: m.groupSenderEmail } : {}),
      ...(m.groupMemberCount ? { groupMemberCount: m.groupMemberCount } : {}),
    };
  });
}

const BASE62 = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz";

function toBase62(num: number, len: number): string {
  let n = num >>> 0;
  let out = "";
  for (let i = 0; i < len; i += 1) {
    out = BASE62[n % 62] + out;
    n = Math.floor(n / 62);
  }
  return out;
}

function toMailUrlToken(id: string, userScope = ""): string {
  const input = `${userScope.trim().toLowerCase()}::${id}`;
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  let h3 = 0x243f6a88;
  for (let i = 0; i < input.length; i += 1) {
    const ch = input.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 0x01000193);
    h2 = Math.imul(h2 ^ (ch + i), 0x85ebca6b);
    h3 = Math.imul(h3 ^ (ch * 31 + i), 0xc2b2ae35);
  }
  return `${toBase62(h1, 6)}${toBase62(h2, 5)}${toBase62(h3, 5)}`;
}

const VALID_FOLDERS: FolderId[] = [
  "all-inboxes",
  "inbox",
  "starred",
  "snoozed",
  "sent",
  "drafts",
  "important",
  "scheduled",
  "all",
  "spam",
  "trash",
];

export default function MailWorkspace({
  initialFolder = "inbox",
}: {
  initialFolder?: FolderId;
}) {
  const router = useRouter();
  const params = useParams<{ folder?: string; messageId?: string }>();
  const [mounted, setMounted] = useState(false);
  const [emails, setEmails] = useState<EmailMessage[]>([]);
  const [labels, setLabels] = useState<BusinessLabel[]>([]);
  const [labelsLoaded, setLabelsLoaded] = useState(false);
  const [labelAssignments, setLabelAssignments] = useState<Record<string, string[]>>({});
  const labelAssignmentsRef = useRef<Record<string, string[]>>({});
  const [folderTotals, setFolderTotals] = useState<Record<string, number>>({});

  useEffect(() => {
    const id = setTimeout(() => {
      try {
        const raw = sessionStorage.getItem("kalpit_mail_cache_v1");
        if (raw) {
          const parsed = JSON.parse(raw);
          if (Array.isArray(parsed?.labels) && parsed.labels.length > 0) {
            setLabels(parsed.labels);
            setLabelsLoaded(true);
          }
          // Do not restore mailbox rows from sessionStorage. The cache can
          // belong to a previous account/page and causes a visible 1050 -> 681
          // flash before the authoritative live IMAP response arrives.
          if (parsed?.assignments && typeof parsed.assignments === "object") {
            labelAssignmentsRef.current = parsed.assignments;
            setLabelAssignments(parsed.assignments);
          }
          if (parsed?.folderTotals && typeof parsed.folderTotals === "object") {
            setFolderTotals(parsed.folderTotals);
          }
        }
      } catch {
        // Ignore corrupt cache
      }
      setMounted(true);
    }, 0);
    return () => clearTimeout(id);
  }, []);
  const [labelModalState, setLabelModalState] = useState<{
    mode: "create" | "edit";
    label?: BusinessLabel | null;
    parentId?: string | null;
  } | null>(null);
  const [loadedFolders, setLoadedFolders] = useState<Record<string, boolean>>({});
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);
  const activeFolder: FolderId = VALID_FOLDERS.includes(params?.folder as FolderId)
    ? (params.folder as FolderId)
    : initialFolder;
  const [activeCategory, setActiveCategory] = useState<CategoryTab>("primary");
const [categoryCounts, setCategoryCounts] = useState<Partial<Record<CategoryTab, number>>>({});
  const [activeLabel, setActiveLabel] = useState<string | null>(null);
  const [activeGroupId, setActiveGroupId] = useState<number | null>(null);
  const [groupsViewOpen, setGroupsViewOpen] = useState(false);

  const [searchQuery, setSearchQuery] = useState("");
  const [onlyUnread, setOnlyUnread] = useState(false);
  const [onlyAttachments, setOnlyAttachments] = useState(false);

  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [localActiveEmailId, setLocalActiveEmailId] = useState<string | null>(null);
  const [splitPane, setSplitPane] = useState(false);

  const [composeOpen, setComposeOpen] = useState(false);
  const [composeDraft, setComposeDraft] = useState<{
    draftId?: string;
    to?: string;
    cc?: string;
    bcc?: string;
    subject?: string;
    body?: string;
  }>({});

  const [smtpConfig, setSmtpConfig] = useState<SmtpConfig>(EMPTY_SMTP_CONFIG);
  const [smtpModalOpen, setSmtpModalOpen] = useState(false);
  const [settingsInitialTab, setSettingsInitialTab] = useState<
    "general" | "labels" | "groups" | "blocked" | "themes" | "smtp"
  >("general");
  const [preferences, setPreferences] = useState<WorkspacePreferences>({
    language: "en-US",
    pageSize: 50,
    themeId: "classic",
    wallpaperUrl: "",
    wallpaperTextTone: "auto",
  });
  const preferencesRef = useRef<WorkspacePreferences>({
    language: "en-US",
    pageSize: 50,
    themeId: "classic",
    wallpaperUrl: "",
    wallpaperTextTone: "auto",
  });
  const [currentPage, setCurrentPage] = useState(1);
  const currentPageRef = useRef(1);
  const [totalMessages, setTotalMessages] = useState(0);
  const [serverUnreadCounts, setServerUnreadCounts] = useState<Partial<Record<FolderId, number>>>({});
  const [blockedAddresses, setBlockedAddresses] = useState<BlockedAddressItem[]>([]);
  const [groups, setGroups] = useState<MailGroupItem[]>([]);
  const [hiddenFolders, setHiddenFolders] = useState<FolderId[]>(() => {
    if (typeof window !== "undefined") {
      try {
        const saved = localStorage.getItem("onebox_hidden_folders");
        if (saved) {
          const parsed = JSON.parse(saved);
          if (Array.isArray(parsed)) return parsed as FolderId[];
        }
      } catch {
        // ignore
      }
    }
    return ["archive"];
  });

  useEffect(() => {
    try {
      localStorage.setItem("onebox_hidden_folders", JSON.stringify(hiddenFolders));
    } catch {
      // ignore
    }
  }, [hiddenFolders]);
  const [loggedInEmail, setLoggedInEmail] = useState<string | null>(null);
  const contactsByAccount = useMemo(() => {
    const map: Record<string, ContactSuggestionItem[]> = {};
    const buckets = new Map<
      string,
      Map<string, { email: string; name?: string; score: number }>
    >();

    const addContact = (
      acct: string,
      rawEmail: string | undefined,
      rawName: string | undefined,
      dateMs: number
    ) => {
      if (!acct || !rawEmail) return;
      const email = rawEmail.trim().toLowerCase();
      if (!email.includes("@") || /^(mailer-daemon|postmaster)@/i.test(email)) return;
      if (email === acct) return;

      let acctMap = buckets.get(acct);
      if (!acctMap) {
        acctMap = new Map();
        buckets.set(acct, acctMap);
      }
      const existing = acctMap.get(email);
      const cleanName = rawName?.trim();
      const recencyBoost = dateMs ? dateMs / 1e12 : 0;
      if (existing) {
        existing.score += 1 + recencyBoost * 0.01;
        if (!existing.name && cleanName && cleanName.toLowerCase() !== email) {
          existing.name = cleanName;
        }
      } else {
        acctMap.set(email, {
          email,
          name: cleanName && cleanName.toLowerCase() !== email ? cleanName : undefined,
          score: 1 + recencyBoost * 0.01,
        });
      }
    };

    for (const m of emails) {
      const acct = (m.accountEmail || loggedInEmail || "").trim().toLowerCase();
      if (!acct) continue;
      const ts = m.dateMs || 0;
      addContact(acct, m.senderEmail, m.senderName, ts);
      addContact(acct, m.recipientEmail, m.recipientName, ts);
      if (Array.isArray(m.cc)) {
        for (const c of m.cc) {
          addContact(acct, c, undefined, ts);
        }
      }
    }

    for (const [acct, acctMap] of buckets.entries()) {
      map[acct] = Array.from(acctMap.values())
        .sort((a, b) => b.score - a.score)
        .map(({ email, name }) => ({ email, name }));
    }
    return map;
  }, [emails, loggedInEmail]);

  const activeAccountContacts = useMemo(() => {
    const key = (loggedInEmail || "").trim().toLowerCase();
    return key ? contactsByAccount[key] || [] : [];
  }, [contactsByAccount, loggedInEmail]);

  const routeMessageId = useMemo(() => {
    const token = typeof params?.messageId === "string" ? params.messageId : "";
    if (!token || !loggedInEmail) return null;
    const direct = emails.find((m) => {
      if (
        activeFolder !== "all-inboxes" &&
        m.accountEmail &&
        m.accountEmail.toLowerCase() !== loggedInEmail.toLowerCase()
      ) {
        return false;
      }
      return toMailUrlToken(m.id, loggedInEmail) === token;
    });
    return direct ? direct.id : null;
  }, [params, emails, loggedInEmail, activeFolder]);
  const activeEmailId = routeMessageId ?? localActiveEmailId;
  const setActiveEmailId = setLocalActiveEmailId;

  useEffect(() => {
    if (
      typeof params?.messageId === "string" &&
      params.messageId &&
      loggedInEmail &&
      loadedFolders[activeFolder] &&
      !routeMessageId
    ) {
      router.replace(`/${activeFolder}`);
    }
  }, [params?.messageId, loggedInEmail, loadedFolders, activeFolder, routeMessageId, router]);
  const [loggedInRole, setLoggedInRole] = useState<"admin" | "owner" | "user" | null>(null);
  const [userAccess, setUserAccess] = useState({
    canAccessAdmin: false,
    canAccessOwner: false,
    allowWhatsapp: true,
    allowUnified: true,
  });
  const [accounts, setAccounts] = useState<{
    email: string;
    role: string;
    provider?: string;
    displayName?: string | null;
    avatarUrl?: string | null;
  }[]>([]);
  const [authLoading, setAuthLoading] = useState(true);
  const [isSyncing, setIsSyncing] = useState(false);
  const [toast, setToast] = useState<string | null>(null);

  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const syncingRef = useRef(false);
  const autoCleanedIdsRef = useRef<Set<string>>(new Set());
  const mailRuleAppliedRef = useRef<Set<string>>(new Set());
  const vacationCheckedIdsRef = useRef<Set<string>>(new Set());
  const forwardCheckedIdsRef = useRef<Set<string>>(new Set());
  const knownInboxIdsRef = useRef<Set<string>>(new Set());
  const inboxBaselineReadyRef = useRef(false);
  const undoSendTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [undoAction, setUndoAction] = useState<{ label: string; onUndo: () => void } | null>(null);
  const [isOffline, setIsOffline] = useState(
    typeof navigator !== "undefined" ? !navigator.onLine : false
  );
  const [pinnedIds, setPinnedIds] = useState<string[]>(() => {
    if (typeof window === "undefined") return [];
    try {
      return JSON.parse(localStorage.getItem("onebox_pinned_ids") || "[]");
    } catch {
      return [];
    }
  });
  const [mutedIds, setMutedIds] = useState<string[]>(() => {
    if (typeof window === "undefined") return [];
    try {
      return JSON.parse(localStorage.getItem("onebox_muted_ids") || "[]");
    } catch {
      return [];
    }
  });
  const [starColors] = useState<Record<string, "gold" | "blue" | "green" | "purple">>(() => {
    if (typeof window === "undefined") return {};
    try {
      return JSON.parse(localStorage.getItem("onebox_star_colors") || "{}");
    } catch {
      return {};
    }
  });
  const [sentTrackingItems, setSentTrackingItems] = useState<
    {
      trackingId: string;
      messageId?: string | null;
      recipientEmail: string;
      subject: string;
      status: DeliveryStatusType;
      sentAt?: string;
      deliveredAt?: string;
      readAt?: string;
      readCount?: number;
      openedAt?: string;
      lastOpenedAt?: string;
      openCount?: number;
      openClassification?: string;
      clickCount?: number;
      firstClickedAt?: string;
      lastClickedAt?: string;
      mdnReceivedAt?: string;
      bounceReason?: string;
      smtpResponse?: string;
      editedBody?: string;
      editedAt?: string;
    }[]
  >([]);
  const [sentTrackingMap, setSentTrackingMap] = useState<
    Record<string, (typeof sentTrackingItems)[number]>
  >({});
  const [receivedEdits, setReceivedEdits] = useState<
    {
      trackingId: string;
      messageId?: string | null;
      senderEmail: string;
      recipientEmail: string;
      subject: string;
      editedBody: string;
      editedAt: string;
      sentAt?: string;
    }[]
  >([]);

  useEffect(() => {
    if (!loggedInEmail) return;
    let cancelled = false;
    const loadTracking = () => {
      fetch("/api/mail/track?action=list", { cache: "no-store" })
        .then((r) => (r.ok ? r.json() : null))
        .then((d) => {
          if (cancelled || !d?.ok || !Array.isArray(d.items)) return;
          setSentTrackingItems(d.items);
          const next: typeof sentTrackingMap = {};
          for (const it of d.items) {
            if (it.trackingId && !next[it.trackingId]) next[it.trackingId] = it;
            if (it.messageId && !next[it.messageId]) next[it.messageId] = it;
            if (it.recipientEmail && it.subject) {
              const cleanRec = (
                String(it.recipientEmail).match(/<([^>]+)>/)?.[1] ||
                String(it.recipientEmail)
              )
                .trim()
                .toLowerCase();
              const cleanSubj = String(it.subject).trim().toLowerCase();
              if (!next[`${cleanRec}::${cleanSubj}`]) {
                next[`${cleanRec}::${cleanSubj}`] = it;
              }
              const normKey = `${cleanRec}::${normalizeThreadSubject(cleanSubj)}`;
              if (!next[normKey]) {
                next[normKey] = it;
              }
            }
          }
          setSentTrackingMap(next);
          if (Array.isArray(d.receivedEdits)) {
            setReceivedEdits(d.receivedEdits);
          }
        })
        .catch(() => null);
    };
    loadTracking();
    const onFocus = () => loadTracking();
    const onVisibility = () => {
      if (document.visibilityState === "visible") loadTracking();
    };
    window.addEventListener("focus", onFocus);
    document.addEventListener("visibilitychange", onVisibility);

    let es: EventSource | null = null;
    if (typeof EventSource !== "undefined") {
      es = new EventSource("/api/mail/track/stream");
      es.addEventListener("tracking:updated", () => {
        loadTracking();
      });
    }

    const t = setInterval(loadTracking, 15000);
    return () => {
      cancelled = true;
      window.removeEventListener("focus", onFocus);
      document.removeEventListener("visibilitychange", onVisibility);
      es?.close();
      clearInterval(t);
    };
  }, [loggedInEmail, activeFolder]);

  useEffect(() => {
    const onOnline = () => {
      setIsOffline(false);
      // Flush queued outbox emails when back online
      try {
        const raw = localStorage.getItem("onebox_outbox_queue");
        if (!raw) return;
        const queued = JSON.parse(raw) as Array<Record<string, unknown>>;
        if (!Array.isArray(queued) || queued.length === 0) return;
        localStorage.removeItem("onebox_outbox_queue");
        Promise.all(
          queued.map((item) =>
            fetch("/api/send-mail", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify(item),
            })
          )
        ).then(() => {
          setToast(`Sent ${queued.length} queued Outbox email(s)`);
        });
      } catch {
        // ignore
      }
    };
    const onOffline = () => setIsOffline(true);
    window.addEventListener("online", onOnline);
    window.addEventListener("offline", onOffline);
    return () => {
      window.removeEventListener("online", onOnline);
      window.removeEventListener("offline", onOffline);
    };
  }, []);
  const loadRequestIdRef = useRef(0);
  const loadAbortRef = useRef<AbortController | null>(null);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
  }, []);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 6000);
    return () => clearTimeout(t);
  }, [toast]);

  const loadHealthAndInbox = useCallback(
    async (
      folder: FolderId = "inbox",
      showSyncToast = false,
      pageOverride?: number,
      isBackground = false
    ) => {
      // Only background/focus pollers should skip when a sync is already in flight.
      // Folder switches, account switches, page changes, and manual refreshes must always run.
      if (syncingRef.current && isBackground) return;
      const requestId = ++loadRequestIdRef.current;
      loadAbortRef.current?.abort();
      const controller = new AbortController();
      loadAbortRef.current = controller;
      syncingRef.current = true;
      setIsSyncing(true);
      try {
        const imapFolderToFetch: FolderId =
          folder === "important" || folder === "scheduled" || folder === "all"
            ? "inbox"
            : folder;
        const activePage = pageOverride ?? currentPageRef.current ?? 1;
        const pageSize = preferencesRef.current.pageSize || 50;
        const activeLimit =
          imapFolderToFetch === "inbox" ? Math.max(pageSize * 5, 250) : pageSize;

        const [
          settingsRes,
          sessionRes,
          healthRes,
          inboxRes,
          labelsRes,
          extrasRes,
          schedRes,
          draftsRes,
          accountsRes,
          groupsRes,
        ] = await Promise.all([
          fetch("/api/settings", { cache: "no-store", signal: controller.signal }),
          fetch("/api/auth/session", { cache: "no-store", signal: controller.signal }),
          fetch("/api/health", { signal: controller.signal }),
          fetch(
            `/api/mail/inbox?folder=${encodeURIComponent(imapFolderToFetch)}&limit=${activeLimit}&page=${activePage}&includeCategoryCounts=1`,
            { cache: "no-store", signal: controller.signal }
          ),
          fetch("/api/labels", { signal: controller.signal }),
          fetch("/api/mail/extras", { signal: controller.signal }),
          fetch("/api/mail/schedule", { signal: controller.signal }),
          fetch("/api/mail/drafts", { cache: "no-store", signal: controller.signal }),
          fetch("/api/auth/accounts", { cache: "no-store", signal: controller.signal }),
          fetch("/api/groups", { cache: "no-store", signal: controller.signal }),
        ]);

        if (requestId !== loadRequestIdRef.current) return;

        const settingsData = settingsRes.ok
          ? await settingsRes.json().catch(() => null)
          : null;
        if (settingsData?.settings) {
          preferencesRef.current = settingsData.settings;
          setPreferences(settingsData.settings);
          const relay = settingsData.settings.smtpRelay;
          if (relay?.host) {
            setSmtpConfig((prev) => ({
              ...prev,
              host: relay.host,
              port: Number(relay.port) || 587,
              security: relay.security || "STARTTLS",
              senderDomain: relay.senderDomain || prev.senderDomain,
              connected: true,
            }));
          }
        }
        if (Array.isArray(settingsData?.blockedAddresses)) {
          setBlockedAddresses(settingsData.blockedAddresses);
        }

        if (accountsRes.ok) {
          const accData = await accountsRes.json().catch(() => null);
          if (Array.isArray(accData?.accounts)) {
            setAccounts(accData.accounts);
          }
        }
        if (groupsRes.ok) {
          const grpData = await groupsRes.json().catch(() => null);
          if (Array.isArray(grpData?.groups)) {
            setGroups(grpData.groups);
          }
        }

        const extrasData = extrasRes.ok
          ? await extrasRes.json().catch(() => null)
          : null;
        const snoozedMap: Record<string, string> = extrasData?.snoozed || {};
        const importantSet = new Set<string>(
          Array.isArray(extrasData?.importantIds) ? extrasData.importantIds : []
        );
        if (Array.isArray(extrasData?.mutedIds) && extrasData.mutedIds.length > 0) {
          setMutedIds((prev) => {
            const merged = Array.from(new Set([...prev, ...extrasData.mutedIds]));
            try {
              localStorage.setItem("onebox_muted_ids", JSON.stringify(merged));
            } catch {
              // ignore
            }
            return merged;
          });
        }
        const extrasSnapshots: EmailMessage[] = Array.isArray(
          extrasData?.snapshots
        )
          ? extrasData.snapshots
          : [];
        const schedData = schedRes.ok
          ? await schedRes.json().catch(() => null)
          : null;
        const scheduledMessages: EmailMessage[] = Array.isArray(
          schedData?.scheduled
        )
          ? schedData.scheduled
          : [];

        const draftsData = draftsRes.ok
          ? await draftsRes.json().catch(() => null)
          : null;
        const dbDraftMessages: EmailMessage[] = Array.isArray(draftsData?.drafts)
          ? draftsData.drafts.map(
              (d: {
                id: string;
                from_email?: string;
                to_email?: string;
                cc_email?: string;
                subject?: string;
                body?: string;
                html?: string;
                folder?: string;
                updated_at?: string;
              }) => {
                const updatedMs = d.updated_at ? Date.parse(d.updated_at) : Date.now();
                const draftFolder: FolderId = d.folder === "trash" ? "trash" : "drafts";
                return {
                  id: d.id,
                  senderName: d.from_email || "Draft",
                  senderEmail: d.from_email || "",
                  recipientEmail: d.to_email || "(No recipient)",
                  cc: d.cc_email
                    ? d.cc_email.split(",").map((s) => s.trim()).filter(Boolean)
                    : undefined,
                  subject: d.subject || "(No subject)",
                  snippet: (d.body || "").slice(0, 110) || "Draft message...",
                  body: d.body || "",
                  timestamp: Number.isNaN(updatedMs)
                    ? "Just now"
                    : new Date(updatedMs).toLocaleTimeString([], {
                        hour: "numeric",
                        minute: "2-digit",
                      }),
                  dateMs: Number.isNaN(updatedMs) ? Date.now() : updatedMs,
                  folder: draftFolder,
                  category: "primary" as const,
                  isRead: true,
                  isStarred: false,
                  isImportant: false,
                  labels: [],
                };
              }
            )
          : [];

        let labeledMessagesFromApi: EmailMessage[] = [];
        if (labelsRes.ok) {
          const lData = await labelsRes.json().catch(() => null);
          if (lData?.ok) {
            setLabels(Array.isArray(lData.labels) ? lData.labels : []);
            const nextAssignments: Record<string, string[]> =
              lData.assignments && typeof lData.assignments === "object"
                ? lData.assignments
                : {};
            labelAssignmentsRef.current = nextAssignments;
            setLabelAssignments(nextAssignments);
            if (Array.isArray(lData.labeledMessages)) {
              labeledMessagesFromApi = lData.labeledMessages as EmailMessage[];
            }
          }
        }
        setLabelsLoaded(true);

        let activeSessionEmail: string | null = null;
        if (sessionRes.ok) {
          const s = await sessionRes.json();
          if (s?.revoked) {
            try {
              sessionStorage.removeItem("kalpit_mail_cache_v1");
            } catch {
              // ignore
            }
            setLoggedInEmail(null);
            setLoggedInRole(null);
            setAccounts([]);
            setEmails([]);
            setAuthLoading(false);
            window.location.replace("/login");
            return;
          }
          if (s?.switchedTo) {
            try {
              sessionStorage.removeItem("kalpit_mail_cache_v1");
            } catch {
              // ignore
            }
            window.location.reload();
            return;
          }
          activeSessionEmail = s?.authenticated ? s.user?.email || null : null;
          if (!activeSessionEmail) {
            setLoggedInEmail(null);
            setLoggedInRole(null);
            setAuthLoading(false);
            window.location.replace("/login");
            return;
          }
          setLoggedInEmail(activeSessionEmail);
          setLoggedInRole(s?.authenticated ? s.user?.role || "user" : null);
          if (s?.authenticated && s?.user) {
            setUserAccess({
              canAccessAdmin: Boolean(s.user.canAccessAdmin),
              canAccessOwner: Boolean(s.user.canAccessOwner),
              allowWhatsapp: s.user.allowWhatsapp !== false,
              allowUnified: s.user.allowUnified !== false,
            });
          }
          if (activeSessionEmail) {
            setSmtpConfig((prev) => ({
              ...prev,
              username: activeSessionEmail || prev.username,
              senderDomain:
                activeSessionEmail?.split("@")[1] || prev.senderDomain,
            }));
          }
        }
        setAuthLoading(false);

        if (healthRes.ok) {
          const h = await healthRes.json();
          if (h?.services) {
            setSmtpConfig((prev) => ({
              ...prev,
              host: h.services.smtpHost || prev.host,
              port: h.services.smtpPort || prev.port,
              connected: h.services.smtpHost !== "localhost" || prev.connected,
            }));
          }
        }

        if (inboxRes.ok) {
          const data = await inboxRes.json();
          if (
            showSyncToast &&
            Array.isArray(data?.accountStatus) &&
            data.accountStatus.some((account: { ok?: boolean }) => !account.ok)
          ) {
            showToast("Some connected accounts could not be synced");
          }
          const resolvedAccount = activeSessionEmail || data?.account;
          if (resolvedAccount) {
            setLoggedInEmail((prev) => prev || resolvedAccount);
            setSmtpConfig((prev) => ({
              ...prev,
              username: resolvedAccount,
              senderDomain: resolvedAccount.split("@")[1] || prev.senderDomain,
              connected: true,
            }));
          }
          if (Array.isArray(data?.messages)) {
            if (data?.categoryCounts && typeof data.categoryCounts === "object") {
              setCategoryCounts(data.categoryCounts);
            }
            const nextTotal = Number(data?.total ?? data.messages.length);
            setTotalMessages(nextTotal);
            setFolderTotals((prev) => ({
              ...prev,
              [imapFolderToFetch]: nextTotal,
              [folder]: nextTotal,
            }));
            if (typeof data?.unread === "number") {
              setServerUnreadCounts((prev) => ({
                ...prev,
                [imapFolderToFetch]: data.unread,
              }));
            }
            const assignments = labelAssignmentsRef.current;
            const mapped = mapImapMessages(data.messages, imapFolderToFetch).map((m) => ({
              ...m,
              labels: assignments[m.id] || m.labels,
              isImportant: importantSet.has(m.id) || m.isImportant,
              snoozedUntil: snoozedMap[m.id] || null,
              folder: snoozedMap[m.id] ? ("snoozed" as FolderId) : m.folder,
            }));
            setEmails((prev) => {
              let base: EmailMessage[];
              if (imapFolderToFetch === "starred") {
                const byId = new Map(prev.map((e) => [e.id, e]));
                for (const item of mapped) byId.set(item.id, item);
                base = Array.from(byId.values());
              } else {
                const otherFolders = prev.filter(
                  (e) =>
                    e.folder !== imapFolderToFetch && e.folder !== "scheduled"
                );
                base = [...mapped, ...otherFolders];
              }
              const extraPool = [
                ...labeledMessagesFromApi,
                ...extrasSnapshots,
                ...scheduledMessages,
                ...dbDraftMessages,
              ];
              if (extraPool.length > 0) {
                const existingIds = new Set(base.map((e) => e.id));
                const existingImapKeys = new Set(
                  base
                    .map((e) => getImapIdentityKey(e, resolvedAccount))
                    .filter((k): k is string => Boolean(k))
                );
                const missingExtras = extraPool
                  .filter((ex) => {
                    if (existingIds.has(ex.id)) return false;
                    const exKey = getImapIdentityKey(ex, resolvedAccount);
                    if (exKey && existingImapKeys.has(exKey)) return false;
                    return true;
                  })
                  .map((ex) => ({
                    ...ex,
                    labels: assignments[ex.id] || ex.labels || [],
                    isImportant: importantSet.has(ex.id) || ex.isImportant,
                    snoozedUntil: snoozedMap[ex.id] || ex.snoozedUntil || null,
                  }));
                base = [...base, ...missingExtras];
              }
              return base;
            });
            if ((folder === "inbox" || folder === "all") && data?.account) {
              const extraFolders: ("sent" | "drafts")[] =
                folder === "all" ? ["sent", "drafts"] : ["sent"];
              for (const extraFolder of extraFolders) {
                fetch(`/api/mail/inbox?folder=${extraFolder}`, { signal: controller.signal })
                  .then((r) => (r.ok ? r.json() : null))
                  .then((extraData) => {
                    if (
                      requestId === loadRequestIdRef.current &&
                      Array.isArray(extraData?.messages)
                    ) {
                      const extraMapped = mapImapMessages(extraData.messages, extraFolder).map(
                        (m) => ({
                          ...m,
                          labels: labelAssignmentsRef.current[m.id] || m.labels,
                        })
                      );
                      setEmails((prev) => [
                        ...prev.filter((e) => e.folder !== extraFolder),
                        ...extraMapped,
                      ]);
                    }
                  })
                  .catch(() => null);
              }
            }
            if (showSyncToast) {
              showToast(`Synced ${mapped.length} message(s) from ${folder}`);
            }
          }
        } else {
          const err = await inboxRes.json().catch(() => ({}));
          if (showSyncToast) {
            showToast(err.error || "Failed to sync IMAP folder");
          }
        }
      } catch (err) {
        if (
          requestId === loadRequestIdRef.current &&
          !(err instanceof DOMException && err.name === "AbortError") &&
          showSyncToast
        ) {
          showToast("Network error while syncing inbox");
        }
      } finally {
        if (requestId === loadRequestIdRef.current) {
          syncingRef.current = false;
          setAuthLoading(false);
          setLabelsLoaded(true);
          setIsSyncing(false);
          setLoadedFolders((prev) => ({ ...prev, [folder]: true }));
        }
      }
    },
    [showToast]
  );

  useEffect(() => {
    const timer = setTimeout(() => {
      void loadHealthAndInbox(activeFolder, false);
    }, 0);
    return () => clearTimeout(timer);
  }, [activeFolder, loadHealthAndInbox]);

  // Live background auto-sync every 15s + on tab focus/visibility change
  useEffect(() => {
    if (!loggedInEmail) return;

    const syncIfVisible = () => {
      if (document.visibilityState === "visible") {
        void loadHealthAndInbox(activeFolder, false, undefined, true);
      }
    };

    const intervalId = setInterval(syncIfVisible, 8000);
    window.addEventListener("focus", syncIfVisible);
    document.addEventListener("visibilitychange", syncIfVisible);

    return () => {
      clearInterval(intervalId);
      window.removeEventListener("focus", syncIfVisible);
      document.removeEventListener("visibilitychange", syncIfVisible);
    };
  }, [loggedInEmail, activeFolder, loadHealthAndInbox]);

  useEffect(() => {
    if (!mounted || !loggedInEmail) return;
    try {
      sessionStorage.setItem(
        "kalpit_mail_cache_v1",
        JSON.stringify({
          labels,
          emails: emails.slice(0, 120),
          assignments: labelAssignments,
          folderTotals,
        })
      );
    } catch {
      // Ignore storage quota errors
    }
  }, [mounted, loggedInEmail, labels, emails, labelAssignments, folderTotals]);

  const handleLogout = async (all = true) => {
    try {
      sessionStorage.removeItem("kalpit_mail_cache_v1");
    } catch {
      // Ignore
    }
    await fetch("/api/auth/logout", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ all }),
    }).catch(() => null);

    if (!all) {
      setEmails([]);
      setLabels([]);
      setActiveLabel(null);
      setActiveEmailId(null);
      setSelectedIds([]);
      setLoadedFolders({});
      await loadHealthAndInbox(activeFolder, false, currentPageRef.current);
      showToast("Switched / signed out of current account");
      return;
    }

    setLoggedInEmail(null);
    setLoggedInRole(null);
    setAccounts([]);
    setLabels([]);
    setLabelAssignments({});
    labelAssignmentsRef.current = {};
    setActiveLabel(null);
    setEmails([]);
    setActiveEmailId(null);
    setSelectedIds([]);
    setSmtpConfig((prev) => ({
      ...prev,
      username: "",
      connected: false,
    }));
    showToast("Signed out of OneBox");
    window.location.replace("/login");
  };

  const handleRemoveAccount = async (targetEmail: string) => {
    try {
      sessionStorage.removeItem("kalpit_mail_cache_v1");
    } catch {
      // Ignore
    }
    const res = await fetch("/api/auth/accounts", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "remove", email: targetEmail }),
    }).catch(() => null);
    if (!res?.ok) {
      showToast(`Failed to remove ${targetEmail}`);
      return;
    }
    const data = await res.json().catch(() => null);
    const remainingCount = Number(data?.remainingCount ?? 0);
    const nextActiveEmail =
      typeof data?.activeEmail === "string" ? data.activeEmail : null;

    setAccounts((prev) =>
      prev.filter((a) => a.email.toLowerCase() !== targetEmail.toLowerCase())
    );

    if (remainingCount === 0 || !nextActiveEmail) {
      window.location.replace("/login");
      return;
    }

    if (loggedInEmail && loggedInEmail.toLowerCase() === targetEmail.toLowerCase()) {
      setEmails([]);
      setServerUnreadCounts({});
      setLabels([]);
      setLabelAssignments({});
      labelAssignmentsRef.current = {};
      setActiveLabel(null);
      setActiveEmailId(null);
      setSelectedIds([]);
      setCurrentPage(1);
      currentPageRef.current = 1;
      setLoggedInEmail(nextActiveEmail);
      setLoadedFolders({});
      await loadHealthAndInbox(activeFolder, false, 1);
      showToast(`Signed out ${targetEmail} · Switched to ${nextActiveEmail}`);
      return;
    }

    showToast(`Removed ${targetEmail}`);
  };

  const handleSwitchAccount = async (targetEmail: string) => {
    try {
      sessionStorage.removeItem("kalpit_mail_cache_v1");
    } catch {
      // Ignore
    }
    const res = await fetch("/api/auth/accounts", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "switch", email: targetEmail }),
    });
    if (!res.ok) {
      showToast("Session expired — please sign in again");
      router.push("/login");
      return;
    }
    setEmails([]);
    setServerUnreadCounts({});
    setLabels([]);
    setLabelAssignments({});
    labelAssignmentsRef.current = {};
    setActiveLabel(null);
    setActiveEmailId(null);
    setSelectedIds([]);
    setCurrentPage(1);
    currentPageRef.current = 1;
    setLoggedInEmail(targetEmail);
    setLoadedFolders({});
    await loadHealthAndInbox(activeFolder, false, 1);
    showToast(`Switched to ${targetEmail}`);
  };

  const runImapAction = useCallback(
    async (
      folder: FolderId,
      ids: string[],
      action: "read" | "unread" | "star" | "unstar" | "trash" | "archive" | "spam" | "delete"
    ) => {
      if (!loggedInEmail) return;
      const groups = new Map<
        string,
        { folder: string; accountEmail?: string; uids: string[] }
      >();

      for (const id of ids) {
        const msg = emails.find((m) => m.id === id);
        const uid =
          id.match(/-(\d+)$/)?.[1] || id.replace(/^imap-(?:[a-z]+-)?/, "");
        if (!/^\d+$/.test(uid)) continue;

        const accEmail =
          msg?.accountEmail ||
          id.match(/^imap-([^@]+@[^-]+)-/)?.[1] ||
          undefined;
        const targetFolder = msg?.sourceFolder || msg?.folder || folder;
        const groupKey = `${accEmail || ""}::${targetFolder}`;
        const existing = groups.get(groupKey);
        if (existing) {
          existing.uids.push(uid);
        } else {
          groups.set(groupKey, {
            folder: targetFolder,
            accountEmail: accEmail,
            uids: [uid],
          });
        }
      }

      if (groups.size === 0) return;

      try {
        await Promise.all(
          Array.from(groups.values()).map(async (group) => {
            const res = await fetch("/api/mail/action", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                folder: group.folder,
                uids: group.uids,
                action,
                accountEmail: group.accountEmail,
              }),
            });
            if (!res.ok) {
              const err = await res.json().catch(() => ({}));
              showToast(err.error || `Failed to ${action} on mail server`);
            }
          })
        );
      } catch {
        showToast(`Network error while syncing ${action}`);
      }
    },
    [loggedInEmail, emails, showToast]
  );

  useEffect(() => {
    if (!loggedInEmail || preferences.autoCleanEnabled === false) return;
    const defaultRules = [
      {
        id: "otp-24h",
        name: "OTP & Verification Codes",
        keywords: ["otp", "verification code", "one-time password", "security code", "2fa code"],
        expireAfterHours: 24,
        action: "trash" as const,
        scope: "onebox" as const,
        enabled: true,
      },
      {
        id: "promo-7d",
        name: "Promotions & Newsletters",
        keywords: ["unsubscribe", "discount", "% off", "promo code", "newsletter", "limited time offer"],
        expireAfterHours: 168,
        action: "trash" as const,
        scope: "onebox" as const,
        enabled: true,
      },
      {
        id: "alerts-30d",
        name: "Delivery & Bank Alerts",
        keywords: ["out for delivery", "dispatched", "order delivered", "debited", "credited", "transaction alert"],
        expireAfterHours: 720,
        action: "trash" as const,
        scope: "onebox" as const,
        enabled: true,
      },
    ];
    const rules = (
      preferences.autoExpiryRules && preferences.autoExpiryRules.length > 0
        ? preferences.autoExpiryRules
        : defaultRules
    ).filter((r) => r.enabled && r.keywords.length > 0);
    if (rules.length === 0) return;

    const now = Date.now();
    const trashIds: string[] = [];
    const deleteIds: string[] = [];

    for (const m of emails) {
      if (m.folder !== "inbox" || m.isStarred || m.isPinned) continue;
      if (!m.dateMs || m.dateMs <= 0) continue;
      if (autoCleanedIdsRef.current.has(m.id)) continue;

      const ownerEmail = (m.accountEmail || loggedInEmail).toLowerCase();
      const matchedAcc = accounts.find((a) => a.email.toLowerCase() === ownerEmail);
      const isExternalMail =
        (matchedAcc?.provider && matchedAcc.provider !== "stalwart") ||
        /@(gmail\.com|googlemail\.com|yahoo\.|ymail\.com|rocketmail\.com|zoho\.|zohomail\.|outlook\.com|hotmail\.com|live\.com|msn\.com)$/i.test(
          ownerEmail
        );

      const hay = `${m.subject} ${m.snippet} ${m.senderName} ${m.senderEmail}`.toLowerCase();
      const matchedRule = rules.find((rule) => {
        if (rule.scope === "onebox" && isExternalMail) return false;
        if (now - (m.dateMs || 0) < rule.expireAfterHours * 3600_000) return false;
        return rule.keywords.some((kw) => kw && hay.includes(kw.toLowerCase()));
      });

      if (matchedRule) {
        autoCleanedIdsRef.current.add(m.id);
        if (matchedRule.action === "delete") {
          deleteIds.push(m.id);
        } else {
          trashIds.push(m.id);
        }
      }
    }

    if (trashIds.length === 0 && deleteIds.length === 0) return;
    const trashSet = new Set(trashIds);
    const deleteSet = new Set(deleteIds);

    let cancelled = false;
    const applyCleanup = async () => {
      if (trashIds.length > 0) await runImapAction("inbox", trashIds, "trash");
      if (deleteIds.length > 0) await runImapAction("inbox", deleteIds, "delete");
      if (cancelled) return;
      setEmails((prev) =>
        prev
          .filter((e) => !deleteSet.has(e.id))
          .map((e) => (trashSet.has(e.id) ? { ...e, folder: "trash" as FolderId } : e))
      );
      showToast(`Auto-cleaned ${trashIds.length + deleteIds.length} expired email(s)`);
    };
    void applyCleanup();
    return () => {
      cancelled = true;
    };
  }, [
    emails,
    accounts,
    loggedInEmail,
    preferences.autoCleanEnabled,
    preferences.autoExpiryRules,
    runImapAction,
    showToast,
  ]);

  // Execute user-defined Inbox Filters & Automated Rules (mailRules)
  useEffect(() => {
    if (!loggedInEmail) return;
    const rules = (preferences.mailRules || []).filter(
      (r) => r.enabled && typeof r.contains === "string" && r.contains.trim().length > 0
    );
    if (rules.length === 0) return;

    const starIds: string[] = [];
    const readIds: string[] = [];
    const archiveIds: string[] = [];
    const trashIds: string[] = [];
    const labelTasks: { messageId: string; labelId: string; snapshot: EmailMessage }[] = [];
    const touchedIds = new Set<string>();

    for (const m of emails) {
      if (m.folder !== "inbox") continue;
      for (const rule of rules) {
        const execKey = `${m.id}::${rule.id}`;
        if (mailRuleAppliedRef.current.has(execKey)) continue;

        const needle = rule.contains.trim().toLowerCase();
        let hay = "";
        if (rule.field === "from") {
          hay = `${m.senderName || ""} ${m.senderEmail || ""}`.toLowerCase();
        } else if (rule.field === "body") {
          hay = `${m.snippet || ""} ${m.body || ""}`.toLowerCase();
        } else {
          hay = (m.subject || "").toLowerCase();
        }
        if (!hay.includes(needle)) continue;

        mailRuleAppliedRef.current.add(execKey);

        if (rule.action === "star") {
          if (!m.isStarred) {
            starIds.push(m.id);
            touchedIds.add(m.id);
          }
        } else if (rule.action === "mark_read") {
          if (!m.isRead) {
            readIds.push(m.id);
            touchedIds.add(m.id);
          }
        } else if (rule.action === "archive") {
          archiveIds.push(m.id);
          touchedIds.add(m.id);
        } else if (rule.action === "trash") {
          trashIds.push(m.id);
          touchedIds.add(m.id);
        } else if (rule.action === "label" && rule.labelId) {
          if (!m.labels.includes(rule.labelId)) {
            labelTasks.push({ messageId: m.id, labelId: rule.labelId, snapshot: m });
            touchedIds.add(m.id);
          }
        }
      }
    }

    if (touchedIds.size === 0) return;

    const starSet = new Set(starIds);
    const readSet = new Set(readIds);
    const archiveSet = new Set(archiveIds);
    const trashSet = new Set(trashIds);
    const labelMap = new Map<string, string[]>();
    for (const t of labelTasks) {
      const curr = labelMap.get(t.messageId) || [];
      curr.push(t.labelId);
      labelMap.set(t.messageId, curr);
    }

    let cancelled = false;
    const applyRules = async () => {
      if (starIds.length > 0) await runImapAction("inbox", starIds, "star");
      if (readIds.length > 0) await runImapAction("inbox", readIds, "read");
      if (archiveIds.length > 0) await runImapAction("inbox", archiveIds, "archive");
      if (trashIds.length > 0) await runImapAction("inbox", trashIds, "trash");

      if (labelTasks.length > 0) {
        await Promise.all(
          labelTasks.map((t) =>
            fetch("/api/labels", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                action: "assign",
                messageId: t.messageId,
                labelId: t.labelId,
                messageSnapshot: t.snapshot,
              }),
            }).catch(() => null)
          )
        );
      }

      if (cancelled) return;

      if (labelTasks.length > 0) {
        const nextAssignments = { ...labelAssignmentsRef.current };
        for (const t of labelTasks) {
          const curr = nextAssignments[t.messageId] || [];
          nextAssignments[t.messageId] = Array.from(new Set([...curr, t.labelId]));
        }
        labelAssignmentsRef.current = nextAssignments;
        setLabelAssignments(nextAssignments);
      }

      setEmails((prev) =>
        prev.map((m) => {
          if (!touchedIds.has(m.id)) return m;
          const addedLabels = labelMap.get(m.id);
          return {
            ...m,
            isStarred: starSet.has(m.id) ? true : m.isStarred,
            isRead: readSet.has(m.id) ? true : m.isRead,
            folder: trashSet.has(m.id)
              ? ("trash" as FolderId)
              : archiveSet.has(m.id)
              ? ("archive" as FolderId)
              : m.folder,
            labels: addedLabels
              ? Array.from(new Set([...m.labels, ...addedLabels]))
              : m.labels,
          };
        })
      );

      showToast(`Applied filter rules to ${touchedIds.size} email(s)`);
    };

    void applyRules();
    return () => {
      cancelled = true;
    };
  }, [
    emails,
    loggedInEmail,
    preferences.mailRules,
    runImapAction,
    showToast,
  ]);

  // Execute Vacation Auto-Responder for new unread inbox emails (last 24h)
  useEffect(() => {
    if (!loggedInEmail || !preferences.vacationResponder?.enabled) return;
    if (!preferences.vacationResponder?.message?.trim()) return;

    const now = Date.now();
    const pending = emails.filter((m) => {
      if (m.folder !== "inbox" || m.isRead) return false;
      if (vacationCheckedIdsRef.current.has(m.id)) return false;
      const owner = (m.accountEmail || loggedInEmail).toLowerCase();
      if (owner !== loggedInEmail.toLowerCase()) return false;
      if (!m.senderEmail || m.senderEmail.toLowerCase() === loggedInEmail.toLowerCase()) {
        return false;
      }
      if (m.dateMs && now - m.dateMs > 86400_000) return false;
      return true;
    });

    if (pending.length === 0) return;
    for (const m of pending) {
      vacationCheckedIdsRef.current.add(m.id);
    }

    let cancelled = false;
    fetch("/api/mail/auto-respond", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        messages: pending.map((m) => ({
          id: m.id,
          senderEmail: m.senderEmail,
          subject: m.subject,
          dateMs: m.dateMs,
        })),
      }),
    })
      .then((r) => r.json().catch(() => null))
      .then((data) => {
        if (!cancelled && Array.isArray(data?.repliedTo) && data.repliedTo.length > 0) {
          showToast(`Vacation auto-reply sent to ${data.repliedTo.join(", ")}`);
        }
      })
      .catch(() => null);

    return () => {
      cancelled = true;
    };
  }, [emails, loggedInEmail, preferences.vacationResponder, showToast]);

  // Execute Auto-Forwarding for new unread inbox emails (last 24h)
  useEffect(() => {
    if (!loggedInEmail || !preferences.autoForwarding?.enabled) return;
    const forwardTo = (preferences.autoForwarding.forwardTo || "").trim().toLowerCase();
    if (!forwardTo || !forwardTo.includes("@") || forwardTo === loggedInEmail.toLowerCase()) {
      return;
    }

    const now = Date.now();
    const pending = emails.filter((m) => {
      if (m.folder !== "inbox" || m.isRead) return false;
      if (forwardCheckedIdsRef.current.has(m.id)) return false;
      const owner = (m.accountEmail || loggedInEmail).toLowerCase();
      if (owner !== loggedInEmail.toLowerCase()) return false;
      if (m.senderEmail?.toLowerCase() === forwardTo) return false;
      if (m.dateMs && now - m.dateMs > 86400_000) return false;
      return true;
    });

    if (pending.length === 0) return;
    for (const m of pending) {
      forwardCheckedIdsRef.current.add(m.id);
    }

    let cancelled = false;
    fetch("/api/mail/auto-forward", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        messages: pending.map((m) => ({
          id: m.id,
          senderName: m.senderName,
          senderEmail: m.senderEmail,
          subject: m.subject,
          body: m.body,
          snippet: m.snippet,
          timestamp: m.timestamp,
          dateMs: m.dateMs,
        })),
      }),
    })
      .then((r) => r.json().catch(() => null))
      .then(async (data) => {
        if (cancelled || !Array.isArray(data?.forwardedIds) || data.forwardedIds.length === 0) {
          return;
        }
        const fwdSet = new Set<string>(data.forwardedIds);
        if (data.keepCopy === false) {
          await runImapAction("inbox", data.forwardedIds, "archive");
          if (!cancelled) {
            setEmails((prev) =>
              prev.map((m) =>
                fwdSet.has(m.id) ? { ...m, folder: "archive" as FolderId } : m
              )
            );
          }
        }
        if (!cancelled) {
          showToast(
            `Auto-forwarded ${data.forwardedIds.length} email(s) to ${data.forwardTo || forwardTo}`
          );
        }
      })
      .catch(() => null);

    return () => {
      cancelled = true;
    };
  }, [emails, loggedInEmail, preferences.autoForwarding, runImapAction, showToast]);

  // Fire native OS / Mobile PWA notifications for newly arrived unread emails
  useEffect(() => {
    if (!loggedInEmail || !loadedFolders.inbox) return;
    const inboxEmails = emails.filter((m) => m.folder === "inbox");
    if (!inboxBaselineReadyRef.current) {
      for (const m of inboxEmails) {
        knownInboxIdsRef.current.add(m.id);
      }
      inboxBaselineReadyRef.current = true;
      return;
    }

    const newlyArrived = inboxEmails.filter(
      (m) => !knownInboxIdsRef.current.has(m.id)
    );
    for (const m of newlyArrived) {
      knownInboxIdsRef.current.add(m.id);
    }

    const unreadNew = newlyArrived.filter((m) => !m.isRead);
    if (unreadNew.length === 0) return;

    if (unreadNew.length === 1) {
      const m = unreadNew[0];
      void sendPwaSystemNotification({
        title: m.senderName || m.senderEmail || "New Email",
        body: m.subject || m.snippet || "New message in OneBox",
        tag: `onebox-mail-${m.id}`,
        url: `/inbox/${encodeURIComponent(m.id)}`,
      });
    } else {
      void sendPwaSystemNotification({
        title: `${unreadNew.length} New Emails in OneBox`,
        body: unreadNew
          .slice(0, 3)
          .map((m) => m.senderName || m.senderEmail)
          .join(", "),
        tag: "onebox-mail-batch",
        url: "/inbox",
      });
    }
  }, [emails, loadedFolders.inbox, loggedInEmail]);

  // Keyboard shortcuts: 'c' to compose, '/' to focus search, 'Escape' to close modals
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isTyping =
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT" ||
          target.isContentEditable);

      if (e.key === "Escape") {
        setComposeOpen(false);
        setSmtpModalOpen(false);
        return;
      }

      if (isTyping || e.ctrlKey || e.metaKey || e.altKey) return;

      if (e.key === "c" || e.key === "C") {
        e.preventDefault();
        setComposeDraft({});
        setComposeOpen(true);
      } else if (e.key === "/") {
        e.preventDefault();
        searchInputRef.current?.focus();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, []);

  const unreadCounts = useMemo(() => {
    const counts: Record<FolderId, number> = {
      "all-inboxes": 0,
      inbox: 0,
      starred: 0,
      snoozed: 0,
      sent: 0,
      drafts: 0,
      important: 0,
      scheduled: 0,
      archive: 0,
      all: 0,
      spam: 0,
      trash: 0,
    };
    for (const m of emails) {
      if (!m.isRead) {
        counts[m.folder] = (counts[m.folder] || 0) + 1;
      }
      if (m.isStarred && !m.isRead && m.folder !== "trash") {
        counts.starred += 1;
      }
      if (m.isImportant && !m.isRead && m.folder !== "trash") {
        counts.important += 1;
      }
      if (m.folder === "drafts") {
        counts.drafts += 1;
      }
      if (m.folder === "snoozed") {
        counts.snoozed += 1;
      }
      if (m.folder === "scheduled") {
        counts.scheduled += 1;
      }
    }
    for (const folder of ["inbox", "all-inboxes"] as const) {
      if (typeof serverUnreadCounts[folder] === "number") {
        counts[folder] = serverUnreadCounts[folder] as number;
      }
    }
    return counts;
  }, [emails, serverUnreadCounts]);

  const labelCounts = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const m of emails) {
      if (m.folder === "trash") continue;
      const ids = new Set<string>([
        ...(m.labels || []),
        ...(labelAssignments[m.id] || []),
      ]);
      for (const lblId of ids) {
        counts[lblId] = (counts[lblId] || 0) + 1;
      }
    }
    return counts;
  }, [emails, labelAssignments]);

  const isSafeSenderAddress = (senderEmail: string, safeList?: string[]): boolean => {
    if (!senderEmail || !safeList || safeList.length === 0) return false;
    const clean = senderEmail.trim().toLowerCase();
    const domain = clean.includes("@") ? clean.split("@")[1] : "";
    return safeList.some((entry) => {
      const e = entry.trim().toLowerCase();
      if (!e) return false;
      if (e.startsWith("@")) return domain === e.slice(1);
      if (!e.includes("@")) return domain === e;
      return clean === e;
    });
  };

  const mutedThreadKeys = useMemo(() => {
    const keys = new Set<string>();
    const mutedSet = new Set(mutedIds);
    for (const em of emails) {
      if (mutedSet.has(em.id) && em.subject) {
        keys.add(normalizeThreadSubject(em.subject));
      }
    }
    return keys;
  }, [emails, mutedIds]);

  const enrichWithTracking = useCallback(
    (m: EmailMessage): EmailMessage => {
      const isMutedItem =
        mutedIds.includes(m.id) ||
        (Boolean(m.subject) && mutedThreadKeys.has(normalizeThreadSubject(m.subject)));
      const isOwnSender =
        m.folder === "sent" ||
        (loggedInEmail &&
          m.senderEmail?.toLowerCase() === loggedInEmail.toLowerCase()) ||
        accounts.some(
          (a) => a.email.toLowerCase() === m.senderEmail?.toLowerCase()
        );
      if (!isOwnSender) {
        if (receivedEdits.length > 0 && m.senderEmail) {
          const cleanSender = (
            m.senderEmail.match(/<([^>]+)>/)?.[1] || m.senderEmail
          )
            .trim()
            .toLowerCase();
          const normSubj = m.subject ? normalizeThreadSubject(m.subject) : "";
          const matchedEdit = receivedEdits.find((ed) => {
            if (ed.senderEmail.toLowerCase() !== cleanSender) return false;
            if (normalizeThreadSubject(ed.subject || "") !== normSubj) return false;
            if (ed.sentAt && m.dateMs) {
              const diff = Math.abs(Date.parse(ed.sentAt) - m.dateMs);
              if (!Number.isNaN(diff) && diff > 15 * 60 * 1000) return false;
            }
            return true;
          });
          if (matchedEdit) {
            return {
              ...m,
              isMuted: isMutedItem || Boolean(m.isMuted),
              body: matchedEdit.editedBody,
              bodyHtml: undefined,
              snippet: matchedEdit.editedBody.slice(0, 110),
              editedAt: matchedEdit.editedAt,
            };
          }
        }
        return isMutedItem ? { ...m, isMuted: true } : m;
      }

      const cleanRecipient = (
        m.recipientEmail?.match(/<([^>]+)>/)?.[1] ||
        m.recipientEmail ||
        ""
      )
        .trim()
        .toLowerCase();
      const normSubj = m.subject ? normalizeThreadSubject(m.subject) : "";

      let tr =
        (m.trackingId ? sentTrackingMap[m.trackingId] : undefined) ||
        sentTrackingMap[m.id];

      if (!tr && cleanRecipient && normSubj && m.dateMs) {
        let bestDiff = Infinity;
        for (const item of sentTrackingItems) {
          const itemRec = (
            String(item.recipientEmail || "").match(/<([^>]+)>/)?.[1] ||
            String(item.recipientEmail || "")
          )
            .trim()
            .toLowerCase();
          if (itemRec !== cleanRecipient) continue;
          if (normalizeThreadSubject(String(item.subject || "")) !== normSubj) continue;
          const itemMs = item.sentAt ? Date.parse(item.sentAt) : NaN;
          if (!Number.isNaN(itemMs)) {
            const diff = Math.abs(itemMs - m.dateMs);
            if (diff < bestDiff && diff <= 10 * 60 * 1000) {
              bestDiff = diff;
              tr = item;
            }
          }
        }
      }

      if (!tr && cleanRecipient && m.subject) {
        const fallbackTrackKey = `${cleanRecipient}::${m.subject.trim().toLowerCase()}`;
        const normTrackKey = `${cleanRecipient}::${normSubj}`;
        tr = sentTrackingMap[fallbackTrackKey] || sentTrackingMap[normTrackKey];
      }

      if (!tr) return isMutedItem ? { ...m, isMuted: true } : m;
      return {
        ...m,
        isMuted: isMutedItem || Boolean(m.isMuted),
        trackingId: tr.trackingId,
        deliveryStatus: tr.status,
        sentAt: tr.sentAt,
        deliveredAt: tr.deliveredAt,
        readAt: tr.readAt,
        readCount: tr.readCount,
        openedAt: tr.openedAt || tr.readAt,
        lastOpenedAt: tr.lastOpenedAt,
        openCount: tr.openCount ?? tr.readCount,
        openClassification: tr.openClassification,
        clickCount: tr.clickCount,
        firstClickedAt: tr.firstClickedAt,
        lastClickedAt: tr.lastClickedAt,
        mdnReceivedAt: tr.mdnReceivedAt,
        bounceReason: tr.bounceReason,
        smtpResponse: tr.smtpResponse,
        editedAt: tr.editedAt,
        ...(tr.editedBody
          ? {
              body: tr.editedBody,
              bodyHtml: undefined,
              snippet: tr.editedBody.slice(0, 110),
            }
          : {}),
      };
    },
    [accounts, loggedInEmail, sentTrackingItems, sentTrackingMap, receivedEdits, mutedIds, mutedThreadKeys]
  );

  const searchPrefetchedRef = useRef<Set<string>>(new Set());
  useEffect(() => {
    if (!loggedInEmail || !searchQuery.trim()) return;
    const toFetch = (["sent", "drafts", "inbox"] as FolderId[]).filter(
      (f) => f !== activeFolder && !loadedFolders[f] && !searchPrefetchedRef.current.has(f)
    );
    if (toFetch.length === 0) return;
    for (const f of toFetch) {
      searchPrefetchedRef.current.add(f);
      fetch(`/api/mail/inbox?folder=${encodeURIComponent(f)}`)
        .then((r) => (r.ok ? r.json() : null))
        .then((resData) => {
          if (!Array.isArray(resData?.messages)) return;
          const mapped = mapImapMessages(resData.messages, f).map((m) => ({
            ...m,
            labels: labelAssignmentsRef.current[m.id] || m.labels,
          }));
          setEmails((prev) => {
            const existingIds = new Set(prev.map((e) => e.id));
            const additions = mapped.filter((m) => !existingIds.has(m.id));
            return additions.length > 0 ? [...prev, ...additions] : prev;
          });
        })
        .catch(() => null);
    }
  }, [loggedInEmail, searchQuery, activeFolder, loadedFolders]);

  const filteredEmails = useMemo(() => {
    const rawQ = searchQuery.trim();
    const isSearching = Boolean(rawQ || onlyUnread || onlyAttachments);
    const phrases: string[] = [];
    const strippedQ = rawQ.replace(/"([^"]+)"/g, (_, p: string) => {
      const clean = p.trim().toLowerCase();
      if (clean) phrases.push(clean);
      return " ";
    });
    const tokens = strippedQ.trim() ? strippedQ.trim().split(/\s+/) : [];
    const operators: {
      from?: string;
      to?: string;
      subject?: string;
      inFolder?: string;
      hasAttachment?: boolean;
      isUnread?: boolean;
      isStarred?: boolean;
      beforeMs?: number;
      afterMs?: number;
      freeText: string[];
    } = { freeText: [] };

    for (const tok of tokens) {
      const lower = tok.toLowerCase();
      if (lower.startsWith("from:")) operators.from = lower.slice(5);
      else if (lower.startsWith("to:")) operators.to = lower.slice(3);
      else if (lower.startsWith("subject:")) operators.subject = lower.slice(8);
      else if (lower.startsWith("in:")) operators.inFolder = lower.slice(3);
      else if (lower === "has:attachment") operators.hasAttachment = true;
      else if (lower === "is:unread") operators.isUnread = true;
      else if (lower === "is:starred") operators.isStarred = true;
      else if (lower.startsWith("before:")) {
        const ms = Date.parse(lower.slice(7));
        if (!Number.isNaN(ms)) operators.beforeMs = ms;
      } else if (lower.startsWith("after:")) {
        const ms = Date.parse(lower.slice(6));
        if (!Number.isNaN(ms)) operators.afterMs = ms;
      } else {
        operators.freeText.push(lower);
      }
    }

    const pinnedSet = new Set(pinnedIds);
    const mutedSet = new Set(mutedIds);

    const matched = emails.filter((m) => {
      const effectiveFolder =
        m.folder === "spam" && isSafeSenderAddress(m.senderEmail, preferences.safeSenders)
          ? "inbox"
          : m.folder;
      if (
        (activeFolder === "inbox" || activeFolder === "all-inboxes") &&
        (mutedSet.has(m.id) ||
          (Boolean(m.subject) && mutedThreadKeys.has(normalizeThreadSubject(m.subject))))
      ) {
        return false;
      }
      if (operators.inFolder) {
        if (effectiveFolder !== operators.inFolder) return false;
      } else if (activeGroupId) {
        const selectedGrp = groups.find((g) => g.id === activeGroupId);
        const matchesGroup =
          m.groupId === activeGroupId ||
          (selectedGrp?.name &&
            m.groupName?.toLowerCase() === selectedGrp.name.toLowerCase());
        if (!matchesGroup || effectiveFolder === "trash" || effectiveFolder === "spam") {
          return false;
        }
      } else if (activeLabel) {
        if (!m.labels.includes(activeLabel) || effectiveFolder === "trash") return false;
      } else if (isSearching && activeFolder !== "trash" && activeFolder !== "spam") {
        // When searching, include Inbox, Sent, Drafts, Archive, etc. (exclude Trash & Spam)
        if (effectiveFolder === "trash" || effectiveFolder === "spam") return false;
      } else if (activeFolder === "starred") {
        if (!m.isStarred || effectiveFolder === "trash") return false;
      } else if (activeFolder === "important") {
        if (!m.isImportant || effectiveFolder === "trash") return false;
      } else if (activeFolder === "all") {
        if (
          effectiveFolder === "trash" ||
          effectiveFolder === "spam" ||
          effectiveFolder === "all-inboxes"
        ) {
          return false;
        }
        if (
          loggedInEmail &&
          m.accountEmail &&
          m.accountEmail.toLowerCase() !== loggedInEmail.toLowerCase()
        ) {
          return false;
        }
      } else if (activeFolder === "all-inboxes") {
        if (effectiveFolder !== "all-inboxes" && effectiveFolder !== "archive") return false;
      } else {
        if (effectiveFolder !== activeFolder) return false;
        if (activeFolder === "inbox" && !rawQ) {
          const emailCat = classifyEmailCategory({
            from: m.senderEmail,
            fromName: m.senderName,
            subject: m.subject,
            snippet: m.snippet,
            body: m.body,
          });
          if (emailCat !== activeCategory) return false;
        }
      }

      if ((onlyUnread || operators.isUnread) && m.isRead) return false;
      if (operators.isStarred && !m.isStarred) return false;
      if (
        (onlyAttachments || operators.hasAttachment) &&
        (!m.attachments || m.attachments.length === 0)
      ) {
        return false;
      }
      if (operators.from) {
        const sender = `${m.senderName} ${m.senderEmail}`.toLowerCase();
        if (!sender.includes(operators.from)) return false;
      }
      if (operators.to) {
        const rec = (m.recipientEmail || "").toLowerCase();
        if (!rec.includes(operators.to)) return false;
      }
      if (operators.subject && !m.subject.toLowerCase().includes(operators.subject)) {
        return false;
      }
      if (operators.beforeMs && (m.dateMs ?? 0) > operators.beforeMs) return false;
      if (operators.afterMs && (m.dateMs ?? 0) < operators.afterMs) return false;

      if (operators.freeText.length > 0 || phrases.length > 0) {
        const htmlText = m.bodyHtml
          ? m.bodyHtml.replace(/<style[\s\S]*?<\/style>/gi, " ").replace(/<[^>]+>/g, " ")
          : "";
        const attNames = (m.attachments || []).map((a) => a.name).join(" ");
        const ccText = (m.cc || []).join(" ");
        const hay = `${m.senderName} ${m.senderEmail} ${m.senderCompany || ""} ${m.recipientEmail || ""} ${ccText} ${m.subject} ${m.snippet} ${m.body} ${htmlText} ${attNames}`.toLowerCase();
        for (const phrase of phrases) {
          if (!hay.includes(phrase)) return false;
        }
        for (const word of operators.freeText) {
          if (!hay.includes(word)) return false;
        }
      }

      return true;
    });

    // Group into Gmail-style conversation threads by normalized subject
    const threadCounts = new Map<string, number>();
    for (const m of emails) {
      if (m.folder === "trash" || m.folder === "spam") continue;
      const key = normalizeThreadSubject(m.subject);
      threadCounts.set(key, (threadCounts.get(key) || 0) + 1);
    }

    const blockedSet = new Set(
      blockedAddresses.map((b) => b.email.trim().toLowerCase())
    );
    const seenThreads = new Set<string>();
    const threaded: EmailMessage[] = [];
    for (const m of matched) {
      if (
        activeFolder !== "spam" &&
        !isSafeSenderAddress(m.senderEmail, preferences.safeSenders) &&
        blockedSet.has((m.senderEmail || "").trim().toLowerCase())
      ) {
        continue;
      }
      const key = normalizeThreadSubject(m.subject);
      if (seenThreads.has(key)) continue;
      seenThreads.add(key);
      const enriched = enrichWithTracking(m);
      threaded.push({
        ...enriched,
        isPinned: pinnedSet.has(m.id) || Boolean(m.isPinned),
        isMuted: mutedSet.has(m.id) || Boolean(m.isMuted),
        starColor: starColors[m.id] || m.starColor,
        threadCount: threadCounts.get(key) || 1,
      });
    }
    threaded.sort((a, b) => Number(Boolean(b.isPinned)) - Number(Boolean(a.isPinned)));
    return threaded.slice(0, preferences.pageSize || 50);
  }, [
    emails,
    activeFolder,
    activeCategory,
    activeLabel,
    activeGroupId,
    groups,
    searchQuery,
    onlyUnread,
    onlyAttachments,
    blockedAddresses,
    preferences.pageSize,
    preferences.safeSenders,
    pinnedIds,
    mutedIds,
    mutedThreadKeys,
    starColors,
    enrichWithTracking,
    loggedInEmail,
  ]);

  const activeEmail = useMemo(
    () => emails.find((m) => m.id === activeEmailId) || null,
    [emails, activeEmailId]
  );

  const activeThreadEmails = useMemo(() => {
    if (!activeEmail) return [];
    if (activeEmail.folder === "trash" || activeEmail.folder === "spam") {
      return [enrichWithTracking(activeEmail)];
    }
    const key = normalizeThreadSubject(activeEmail.subject);
    const activeAccount = (activeEmail.accountEmail || "").trim().toLowerCase();
    const activeParticipants = new Set(
      [activeEmail.senderEmail, activeEmail.recipientEmail]
        .map((e) => (e || "").trim().toLowerCase())
        .filter(Boolean)
    );

    const candidates = emails
      .filter((m) => {
        if (m.id === activeEmail.id) return true;
        if (m.folder === "trash" || m.folder === "spam") return false;
        if (activeFolder === "sent" && m.folder !== "sent") return false;
        if (normalizeThreadSubject(m.subject) !== key) return false;
        const mAccount = (m.accountEmail || "").trim().toLowerCase();
        if (activeAccount && mAccount && activeAccount !== mAccount) return false;
        const mSender = (m.senderEmail || "").trim().toLowerCase();
        const mRecipient = (m.recipientEmail || "").trim().toLowerCase();
        return (
          activeParticipants.has(mSender) || activeParticipants.has(mRecipient)
        );
      })
      .map(enrichWithTracking)
      .sort((a, b) => (a.dateMs || 0) - (b.dateMs || 0));

    // Deduplicate by id and collapse optimistic + IMAP-synced duplicates of the same send
    const deduped: EmailMessage[] = [];
    const seenIds = new Set<string>();
    for (const msg of candidates) {
      if (seenIds.has(msg.id)) continue;
      const isDup = deduped.some(
        (existing) =>
          (existing.senderEmail || "").toLowerCase() ===
            (msg.senderEmail || "").toLowerCase() &&
          (existing.recipientEmail || "").toLowerCase() ===
            (msg.recipientEmail || "").toLowerCase() &&
          (existing.subject || "").trim() === (msg.subject || "").trim() &&
          (existing.body || "").trim() === (msg.body || "").trim() &&
          Math.abs((existing.dateMs || 0) - (msg.dateMs || 0)) < 15000
      );
      if (isDup) continue;
      seenIds.add(msg.id);
      deduped.push(msg);
    }
    return deduped;
  }, [emails, activeEmail, activeFolder, enrichWithTracking]);

  const handleSelectFolder = (folder: FolderId) => {
    setActiveLabel(null);
    setActiveGroupId(null);
    setGroupsViewOpen(false);
    setSelectedIds([]);
    setCurrentPage(1);
    currentPageRef.current = 1;
    if (!splitPane) setActiveEmailId(null);
    router.push(`/${folder}`);
  };

  const handleSelectLabel = (labelId: string) => {
    setActiveLabel(labelId);
    setActiveGroupId(null);
    setGroupsViewOpen(false);
    setSelectedIds([]);
    setCurrentPage(1);
    currentPageRef.current = 1;
    if (!splitPane) {
      setActiveEmailId(null);
      if (params?.messageId) {
        router.push(`/${activeFolder}`);
      }
    }
  };

  const handleOpenGroupsTab = () => {
    setGroupsViewOpen(true);
    setActiveGroupId(null);
    setActiveLabel(null);
    setSmtpModalOpen(false);
    setSelectedIds([]);
    setActiveEmailId(null);
    if (params?.messageId) {
      router.push(`/${activeFolder}`);
    }
  };

  const handleSelectGroup = (grp: MailGroupItem) => {
    setGroupsViewOpen(true);
    setActiveGroupId(grp.id);
    setActiveLabel(null);
    setSelectedIds([]);
    setCurrentPage(1);
    currentPageRef.current = 1;
    if (!splitPane) {
      setActiveEmailId(null);
      if (params?.messageId) {
        router.push(`/${activeFolder}`);
      }
    }
    if (grp.isNew) {
      setGroups((prev) =>
        prev.map((g) => (g.id === grp.id ? { ...g, isNew: false } : g))
      );
      void fetch("/api/groups", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: grp.id, action: "mark_seen" }),
      }).catch(() => {});
    }
  };

  const handleOpenEmail = (id: string) => {
    const target = emails.find((m) => m.id === id);
    if (target?.folder === "drafts") {
      setComposeDraft({
        draftId: target.id,
        to:
          target.recipientEmail && target.recipientEmail !== "(No recipient)"
            ? target.recipientEmail
            : "",
        cc: target.cc ? target.cc.join(", ") : "",
        subject:
          target.subject && target.subject !== "(No subject)"
            ? target.subject
            : "",
        body: target.body || "",
      });
      setComposeOpen(true);
      return;
    }
    setActiveEmailId(id);
    const nextUrl = `/${activeFolder}/${toMailUrlToken(id, loggedInEmail || "")}`;
    router.push(nextUrl);
    setEmails((prev) =>
      prev.map((m) => (m.id === id ? { ...m, isRead: true } : m))
    );
    if (target && !target.isRead) {
      setServerUnreadCounts((prev) => {
        const next = { ...prev };
        const fKey = target.folder || activeFolder;
        if (typeof next[activeFolder] === "number") {
          next[activeFolder] = Math.max(0, (next[activeFolder] as number) - 1);
        }
        if (fKey !== activeFolder && typeof next[fKey] === "number") {
          next[fKey] = Math.max(0, (next[fKey] as number) - 1);
        }
        return next;
      });
      void runImapAction(target.folder || activeFolder, [id], "read");
    }
    if (target && target.folder !== "sent" && target.senderEmail) {
      void fetch("/api/mail/track", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "mark_read",
          senderEmail: target.senderEmail,
          recipientEmail: target.accountEmail || loggedInEmail || "",
          subject: target.subject,
        }),
      }).catch(() => null);
    }
  };

  const handleToggleStar = (id: string, e?: React.MouseEvent) => {
    e?.stopPropagation();
    const target = emails.find((m) => m.id === id);
    const nextStarred = !(target?.isStarred ?? false);
    setEmails((prev) =>
      prev.map((m) => (m.id === id ? { ...m, isStarred: nextStarred } : m))
    );
    void runImapAction(
      target?.folder || activeFolder,
      [id],
      nextStarred ? "star" : "unstar"
    );
  };

  const handleToggleSelect = (id: string) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  const handleToggleSelectAll = () => {
    if (
      filteredEmails.length > 0 &&
      selectedIds.length === filteredEmails.length
    ) {
      setSelectedIds([]);
    } else {
      setSelectedIds(filteredEmails.map((m) => m.id));
    }
  };

  const resolveAutoAdvance = (removedIds: string[]) => {
    if (!activeEmailId || !removedIds.includes(activeEmailId)) return;
    if (preferences.autoAdvance) {
      const idx = filteredEmails.findIndex((m) => m.id === activeEmailId);
      const next =
        filteredEmails.slice(idx + 1).find((m) => !removedIds.includes(m.id)) ||
        filteredEmails.slice(0, Math.max(0, idx)).reverse().find((m) => !removedIds.includes(m.id));
      setActiveEmailId(next ? next.id : null);
      if (params?.messageId) {
        router.replace(
          next
            ? `/${activeFolder}/${toMailUrlToken(next.id, loggedInEmail || "")}`
            : `/${activeFolder}`
        );
      }
    } else {
      setActiveEmailId(null);
      if (params?.messageId) {
        router.replace(`/${activeFolder}`);
      }
    }
  };

  const handleDeleteEmails = (ids: string[]) => {
    const idSet = new Set(ids);
    const targetMsgs = emails.filter((m) => idSet.has(m.id));
    const isPermanent =
      activeFolder === "trash" ||
      (targetMsgs.length > 0 && targetMsgs.every((m) => m.folder === "trash"));

    const draftIds = ids.filter((id) => id.startsWith("draft-"));
    const imapIds = ids.filter((id) => !id.startsWith("draft-"));

    if (isPermanent) {
      setEmails((prev) => prev.filter((m) => !idSet.has(m.id)));
      setSelectedIds((prev) => prev.filter((id) => !idSet.has(id)));
      resolveAutoAdvance(ids);
      if (imapIds.length > 0) {
        void runImapAction("trash", imapIds, "delete");
      }
      for (const did of draftIds) {
        void fetch(`/api/mail/drafts?id=${encodeURIComponent(did)}`, {
          method: "DELETE",
        }).catch(() => null);
      }
      showToast(`Permanently deleted ${ids.length} conversation(s)`);
      return;
    }

    setEmails((prev) =>
      prev.map((m) =>
        idSet.has(m.id) ? { ...m, folder: "trash", isRead: true } : m
      )
    );
    setSelectedIds((prev) => prev.filter((id) => !idSet.has(id)));
    resolveAutoAdvance(ids);
    if (imapIds.length > 0) {
      void runImapAction(activeFolder, imapIds, "trash");
    }
    for (const did of draftIds) {
      void fetch("/api/mail/drafts", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: did, folder: "trash" }),
      }).catch(() => null);
    }
    showToast(`Moved ${ids.length} conversation(s) to Trash`);
  };

  const handleArchiveEmails = (ids: string[]) => {
    setEmails((prev) =>
      prev.map((m) => (ids.includes(m.id) ? { ...m, folder: "archive" } : m))
    );
    setSelectedIds((prev) => prev.filter((id) => !ids.includes(id)));
    if (activeFolder !== "all-inboxes") {
      resolveAutoAdvance(ids);
    }
    void runImapAction(activeFolder, ids, "archive");
    showToast(`Archived ${ids.length} conversation(s)`);
  };

  const handleTogglePin = (id: string) => {
    setPinnedIds((prev) => {
      const next = prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id];
      try {
        localStorage.setItem("onebox_pinned_ids", JSON.stringify(next));
      } catch {
        // ignore
      }
      showToast(next.includes(id) ? "Pinned to top" : "Unpinned");
      return next;
    });
  };

  const handleToggleMute = (id: string) => {
    const target = emails.find((m) => m.id === id);
    const targetKey = target?.subject ? normalizeThreadSubject(target.subject) : "";
    const threadIds = targetKey
      ? emails
          .filter((m) => m.subject && normalizeThreadSubject(m.subject) === targetKey)
          .map((m) => m.id)
      : [id];
    const currentlyMuted =
      mutedIds.includes(id) || (Boolean(targetKey) && mutedThreadKeys.has(targetKey));
    const nextMuted = !currentlyMuted;

    setMutedIds((prev) => {
      const idSet = new Set(threadIds);
      const next = nextMuted
        ? Array.from(new Set([...prev, ...threadIds]))
        : prev.filter((x) => !idSet.has(x));
      try {
        localStorage.setItem("onebox_muted_ids", JSON.stringify(next));
      } catch {
        // ignore
      }
      return next;
    });

    showToast(
      nextMuted
        ? "Conversation muted — hidden from Inbox"
        : "Conversation unmuted — restored to Inbox"
    );

    for (const tid of threadIds) {
      void fetch("/api/mail/extras", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "mute",
          messageId: tid,
          isMuted: nextMuted,
        }),
      }).catch(() => null);
    }
  };

  const handleSweepSender = (senderEmail: string) => {
    const targetIds = emails
      .filter(
        (m) =>
          m.senderEmail.toLowerCase() === senderEmail.toLowerCase() &&
          m.folder !== "trash" &&
          m.folder !== "archive"
      )
      .map((m) => m.id);
    if (targetIds.length === 0) return;
    handleArchiveEmails(targetIds);
    showToast(`Swept ${targetIds.length} email(s) from ${senderEmail}`);
  };

  const handleDropMessages = (
    messageIds: string[],
    target: { folder?: FolderId; labelId?: string }
  ) => {
    if (target.labelId) {
      void handleMoveToLabel(messageIds, target.labelId);
      return;
    }
    if (target.folder === "trash" || target.folder === "spam") {
      void handleMoveToFolder(messageIds, target.folder);
    } else if (target.folder === "archive") {
      handleArchiveEmails(messageIds);
    } else if (target.folder === "starred") {
      messageIds.forEach((id) => handleToggleStar(id));
    } else if (target.folder === "important") {
      messageIds.forEach((id) => void handleToggleImportant(id));
    }
  };

  const handleMarkRead = (ids: string[], read: boolean) => {
    const idSet = new Set(ids);
    const selectedThreads = new Set(
      emails
        .filter((m) => idSet.has(m.id))
        .map((m) => `${m.folder}::${normalizeThreadSubject(m.subject)}`)
    );
    const expandedIds = emails
      .filter(
        (m) =>
          idSet.has(m.id) ||
          selectedThreads.has(`${m.folder}::${normalizeThreadSubject(m.subject)}`)
      )
      .map((m) => m.id);
    const expandedSet = new Set(expandedIds);

    const changedTargets = emails.filter(
      (m) => expandedSet.has(m.id) && m.isRead !== read
    );
    const delta = changedTargets.length;
    if (delta > 0) {
      setServerUnreadCounts((prev) => {
        const next = { ...prev };
        if (typeof next[activeFolder] === "number") {
          next[activeFolder] = Math.max(
            0,
            (next[activeFolder] as number) + (read ? -delta : delta)
          );
        }
        return next;
      });
    }
    setEmails((prev) =>
      prev.map((m) => (expandedSet.has(m.id) ? { ...m, isRead: read } : m))
    );
    setSelectedIds((prev) => prev.filter((id) => !idSet.has(id)));
    if (!read && activeEmailId && expandedSet.has(activeEmailId) && !splitPane) {
      setActiveEmailId(null);
    }
    const imapIds = changedTargets.map((m) => m.id);
    if (imapIds.length > 0) {
      void runImapAction(activeFolder, imapIds, read ? "read" : "unread");
    }
    showToast(
      `Marked ${expandedIds.length} conversation${expandedIds.length === 1 ? "" : "s"} as ${read ? "read" : "unread"}`
    );
  };

  const handleAddSafeSender = async (senderEmail: string) => {
    const clean = senderEmail.trim().toLowerCase();
    if (!clean) return;
    const current = preferences.safeSenders || [];
    if (!current.includes(clean)) {
      const nextPref = {
        ...preferences,
        safeSenders: [clean, ...current],
      };
      preferencesRef.current = nextPref;
      setPreferences(nextPref);
      await fetch("/api/settings", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(nextPref),
      }).catch(() => null);
    }
    const spamIds = emails
      .filter(
        (m) =>
          m.folder === "spam" &&
          m.senderEmail.trim().toLowerCase() === clean
      )
      .map((m) => m.id);
    if (spamIds.length > 0) {
      setEmails((prev) =>
        prev.map((m) =>
          spamIds.includes(m.id) ? { ...m, folder: "inbox" } : m
        )
      );
    }
    showToast(`${clean} added to Safe Senders`);
  };

  const handleReportMessage = async (
    msg: EmailMessage,
    reportType: "spam" | "phishing" | "block"
  ) => {
    if (
      (reportType === "spam" || reportType === "block") &&
      isSafeSenderAddress(msg.senderEmail, preferences.safeSenders)
    ) {
      showToast(
        `${msg.senderEmail} is in Safe Senders — remove from Whitelist in Settings first.`
      );
      return;
    }
    try {
      const res = await fetch("/api/reports", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          reportType,
          reportedSender: msg.senderEmail,
          subject: msg.subject,
          snippet: msg.snippet,
        }),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        showToast(err.error || "Failed to submit report");
        return;
      }

      if (reportType === "spam" || reportType === "phishing") {
        setEmails((prev) =>
          prev.map((m) => (m.id === msg.id ? { ...m, folder: "spam" } : m))
        );
        if (activeEmailId === msg.id) {
          setActiveEmailId(null);
        }
        void runImapAction(msg.folder || activeFolder, [msg.id], "spam");
        showToast(
          reportType === "spam"
            ? `Reported spam from ${msg.senderEmail} & moved to Spam`
            : `Reported phishing from ${msg.senderEmail} to Admin`
        );
      } else {
        showToast(`Blocked sender ${msg.senderEmail} & logged for Admin`);
      }
    } catch {
      showToast("Network error while submitting report");
    }
  };

  const dispatchEmail = async (payload: {
    draftId?: string;
    from: string;
    to: string;
    cc?: string;
    bcc?: string;
    subject: string;
    body: string;
    html?: string;
    attachments?: OutgoingAttachment[];
    confidentialExpiresAt?: string;
    requestReadReceipt?: boolean;
    trackingEnabled?: boolean;
    groupMeta?: {
      id?: number;
      name: string;
      memberCount?: number;
    };
  }) => {
    const bodyPayload = {
      from: payload.from,
      to: payload.to,
      cc: payload.cc,
      bcc: payload.bcc,
      subject: payload.subject,
      text: payload.body,
      html: payload.html,
      confidentialExpiresAt: payload.confidentialExpiresAt,
      requestReadReceipt: payload.requestReadReceipt,
      trackingEnabled: payload.trackingEnabled,
      ...(payload.groupMeta ? { groupMeta: payload.groupMeta } : {}),
      attachments: payload.attachments?.map((a) => ({
        filename: a.filename,
        content: a.content,
        contentType: a.contentType,
      })),
      ...(preferences.smtpRelay?.host &&
      !(
        payload.from &&
        /@(gmail\.com|googlemail\.com)$/i.test(payload.from.trim())
      )
        ? {
            smtpHost: smtpConfig.host,
            smtpPort: smtpConfig.port,
            smtpSecure: smtpConfig.security === "SSL/TLS",
            ...(smtpConfig.password
              ? { smtpUser: smtpConfig.username, smtpPass: smtpConfig.password }
              : {}),
          }
        : {}),
    };

    if (typeof navigator !== "undefined" && !navigator.onLine) {
      try {
        const raw = localStorage.getItem("onebox_outbox_queue");
        const prev = raw ? (JSON.parse(raw) as unknown[]) : [];
        localStorage.setItem(
          "onebox_outbox_queue",
          JSON.stringify([...prev, bodyPayload])
        );
      } catch {
        // ignore
      }
      showToast("Offline: Email saved to Outbox and will send automatically when online.");
      return;
    }

    const undoDelay = preferences.undoSendSeconds ?? 0;
    const executeSend = async () => {
      const res = await fetch("/api/send-mail", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(bodyPayload),
      });

      const data = await res.json();
      if (!res.ok || !data.ok) {
        throw new Error(data.error || "SMTP dispatch failed");
      }

      const newMsg: EmailMessage = {
        id: `msg-${Date.now()}`,
        senderName: payload.from || smtpConfig.username || "Me",
        senderEmail: payload.from || smtpConfig.username,
        recipientEmail: payload.to,
        cc: payload.cc ? payload.cc.split(",").map((s) => s.trim()) : undefined,
        subject: payload.subject,
        snippet: payload.body.slice(0, 110),
        body: payload.body,
        attachments: payload.attachments?.map((a, idx) => ({
          id: `att-${Date.now()}-${idx}`,
          name: a.filename,
          size: `${Math.max(1, Math.round(a.sizeBytes / 1024))} KB`,
          type: a.contentType,
        })),
        timestamp: "Just now",
        dateMs: Date.now(),
        folder: "sent",
        category: "primary",
        isRead: true,
        isStarred: false,
        ...(payload.groupMeta
          ? {
              groupId: payload.groupMeta.id,
              groupName: payload.groupMeta.name,
              groupSenderEmail: payload.from || smtpConfig.username,
              groupMemberCount: payload.groupMeta.memberCount,
            }
          : {}),
        isImportant: false,
        labels: [],
        trackingId: data.trackingId,
        deliveryStatus: data.deliveryStatus || "delivered",
        sentAt: data.sentAt,
        deliveredAt: data.deliveredAt,
      };

      setEmails((prev) => [
        newMsg,
        ...prev.filter((e) => !payload.draftId || e.id !== payload.draftId),
      ]);
      if (payload.draftId) {
        void fetch(`/api/mail/drafts?id=${encodeURIComponent(payload.draftId)}`, {
          method: "DELETE",
        }).catch(() => null);
      }
      if (data.warmup) {
        setSmtpConfig((prev) => ({
          ...prev,
          sentToday: data.warmup.sentToday ?? prev.sentToday + 1,
          dailyLimit: data.warmup.limit ?? prev.dailyLimit,
        }));
      }
      showToast(`Email sent to ${payload.to}`);
    };

    if (undoDelay > 0) {
      await new Promise<void>((resolve, reject) => {
        if (undoSendTimerRef.current) clearTimeout(undoSendTimerRef.current);
        setUndoAction({
          label: `Sending to ${payload.to}...`,
          onUndo: () => {
            if (undoSendTimerRef.current) clearTimeout(undoSendTimerRef.current);
            setUndoAction(null);
            setComposeDraft({
              to: payload.to,
              subject: payload.subject,
              body: payload.body,
            });
            setComposeOpen(true);
            showToast("Send cancelled");
            resolve();
          },
        });
        undoSendTimerRef.current = setTimeout(async () => {
          setUndoAction(null);
          try {
            await executeSend();
            resolve();
          } catch (err) {
            reject(err);
          }
        }, undoDelay * 1000);
      });
      return;
    }

    await executeSend();
  };

  const handleSaveDraft = async (payload: {
    id: string;
    from: string;
    to: string;
    cc: string;
    bcc: string;
    subject: string;
    body: string;
    html: string;
  }) => {
    const draftMsg: EmailMessage = {
      id: payload.id,
      senderName: payload.from || "Draft",
      senderEmail: payload.from,
      recipientEmail: payload.to || "(No recipient)",
      cc: payload.cc
        ? payload.cc.split(",").map((s) => s.trim()).filter(Boolean)
        : undefined,
      subject: payload.subject || "(No subject)",
      snippet: payload.body.slice(0, 110) || "Draft message...",
      body: payload.body,
      timestamp: "Just now",
      dateMs: Date.now(),
      folder: "drafts",
      category: "primary",
      isRead: true,
      isStarred: false,
      isImportant: false,
      labels: [],
      accountEmail: loggedInEmail || undefined,
    };
    setEmails((prev) => [draftMsg, ...prev.filter((e) => e.id !== payload.id)]);
    void fetch("/api/mail/drafts", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    }).catch(() => null);
  };

  const handleDiscardDraft = async (draftId: string) => {
    setEmails((prev) => prev.filter((e) => e.id !== draftId));
    await fetch(`/api/mail/drafts?id=${encodeURIComponent(draftId)}`, {
      method: "DELETE",
    }).catch(() => null);
    showToast("Draft discarded");
  };

  const handleSaveLabel = async (payload: {
    id?: string;
    name: string;
    parentId: string | null;
  }) => {
    if (payload.id) {
      const res = await fetch("/api/labels", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          id: payload.id,
          name: payload.name,
          parentId: payload.parentId,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data?.ok) {
        throw new Error(data?.error || "Failed to update label");
      }
      setLabels((prev) =>
        prev.map((l) => (l.id === payload.id ? { ...l, ...data.label } : l))
      );
      showToast(`Label "${payload.name}" updated`);
    } else {
      const res = await fetch("/api/labels", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: payload.name,
          parentId: payload.parentId,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data?.ok) {
        throw new Error(data?.error || "Failed to create label");
      }
      setLabels((prev) => [...prev, data.label]);
      showToast(`Label "${payload.name}" created`);
    }
  };

  const handleDeleteLabel = async (labelId: string) => {
    const res = await fetch("/api/labels", {
      method: "DELETE",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id: labelId }),
    });
    if (!res.ok) {
      showToast("Failed to remove label");
      return;
    }
    const removedIds = new Set(
      labels
        .filter((l) => l.id === labelId || l.parentId === labelId)
        .map((l) => l.id)
    );
    removedIds.add(labelId);
    setLabels((prev) => prev.filter((l) => !removedIds.has(l.id)));
    if (activeLabel && removedIds.has(activeLabel)) {
      setActiveLabel(null);
    }
    setEmails((prev) =>
      prev.map((m) => ({
        ...m,
        labels: m.labels.filter((id) => !removedIds.has(id)),
      }))
    );
    showToast("Label removed");
  };

  const handleUpdateLabel = async (
    labelId: string,
    patch: Partial<Pick<BusinessLabel, "color" | "showInList" | "showInMessageList">>
  ) => {
    setLabels((prev) =>
      prev.map((l) => (l.id === labelId ? { ...l, ...patch } : l))
    );
    await fetch("/api/labels", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id: labelId, ...patch }),
    }).catch(() => null);
  };

  const handleToggleMessageLabel = async (
    messageIds: string[],
    labelId: string
  ) => {
    if (messageIds.length === 0) return;
    const allHaveLabel = messageIds.every((id) => {
      const msg = emails.find((e) => e.id === id);
      return msg?.labels.includes(labelId);
    });
    const action = allHaveLabel ? "unassign" : "assign";

    setEmails((prev) =>
      prev.map((m) => {
        if (!messageIds.includes(m.id)) return m;
        const nextLabels =
          action === "assign"
            ? Array.from(new Set([...m.labels, labelId]))
            : m.labels.filter((id) => id !== labelId);
        return { ...m, labels: nextLabels };
      })
    );

    const nextAssignments = { ...labelAssignmentsRef.current };
    for (const id of messageIds) {
      const curr = nextAssignments[id] || [];
      nextAssignments[id] =
        action === "assign"
          ? Array.from(new Set([...curr, labelId]))
          : curr.filter((x) => x !== labelId);
    }
    labelAssignmentsRef.current = nextAssignments;
    setLabelAssignments(nextAssignments);

    await Promise.all(
      messageIds.map((messageId) => {
        const snap = emails.find((e) => e.id === messageId);
        return fetch("/api/labels", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            action,
            messageId,
            labelId,
            messageSnapshot: action === "assign" ? snap : undefined,
          }),
        });
      })
    ).catch(() => null);

    const lblName = labels.find((l) => l.id === labelId)?.name || "Label";
    showToast(
      action === "assign"
        ? `Applied "${lblName}"`
        : `Removed "${lblName}"`
    );
  };

  const handleMoveToLabel = async (messageIds: string[], labelId: string) => {
    if (messageIds.length === 0) return;

    setEmails((prev) =>
      prev.map((m) => {
        if (!messageIds.includes(m.id)) return m;
        const nextLabels = Array.from(new Set([...m.labels, labelId]));
        return {
          ...m,
          labels: nextLabels,
          folder: m.folder === "inbox" ? "snoozed" : m.folder,
        };
      })
    );

    const nextAssignments = { ...labelAssignmentsRef.current };
    for (const id of messageIds) {
      const curr = nextAssignments[id] || [];
      nextAssignments[id] = Array.from(new Set([...curr, labelId]));
    }
    labelAssignmentsRef.current = nextAssignments;
    setLabelAssignments(nextAssignments);

    setSelectedIds([]);
    if (activeEmailId && messageIds.includes(activeEmailId)) {
      setActiveEmailId(null);
    }

    await Promise.all([
      ...messageIds.map((messageId) => {
        const snap = emails.find((e) => e.id === messageId);
        return fetch("/api/labels", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            action: "assign",
            messageId,
            labelId,
            messageSnapshot: snap
              ? { ...snap, folder: snap.folder === "inbox" ? "snoozed" : snap.folder }
              : undefined,
          }),
        });
      }),
      activeFolder === "inbox"
        ? fetch("/api/mail/action", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              folder: "inbox",
              uids: messageIds,
              action: "archive",
            }),
          })
        : Promise.resolve(),
    ]).catch(() => null);

    const lblName = labels.find((l) => l.id === labelId)?.name || "label";
    showToast(`Moved ${messageIds.length} conversation(s) to "${lblName}"`);
  };

  const handleMoveToFolder = async (
    messageIds: string[],
    targetFolder: "spam" | "trash"
  ) => {
    if (targetFolder === "trash") {
      await handleDeleteEmails(messageIds);
      return;
    }

    setEmails((prev) =>
      prev.map((m) =>
        messageIds.includes(m.id) ? { ...m, folder: "spam" } : m
      )
    );
    setSelectedIds([]);
    if (activeEmailId && messageIds.includes(activeEmailId)) {
      setActiveEmailId(null);
    }
    await fetch("/api/mail/action", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        folder: activeFolder,
        uids: messageIds,
        action: "spam",
      }),
    }).catch(() => null);
    showToast(`Moved ${messageIds.length} conversation(s) to Spam`);
  };

  const handleSnoozeEmails = async (ids: string[], snoozedUntil: string) => {
    setEmails((prev) =>
      prev.map((m) =>
        ids.includes(m.id) ? { ...m, folder: "snoozed", snoozedUntil } : m
      )
    );
    setSelectedIds((prev) => prev.filter((id) => !ids.includes(id)));
    if (activeEmailId && ids.includes(activeEmailId)) {
      setActiveEmailId(null);
    }
    await Promise.all(
      ids.map((messageId) => {
        const snap = emails.find((e) => e.id === messageId);
        return fetch("/api/mail/extras", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            action: "snooze",
            messageId,
            snoozedUntil,
            messageSnapshot: snap,
          }),
        });
      })
    ).catch(() => null);
    showToast(`Snoozed ${ids.length} conversation(s)`);
  };

  const handleUnsnoozeEmails = async (ids: string[]) => {
    setEmails((prev) =>
      prev.map((m) =>
        ids.includes(m.id) ? { ...m, folder: "inbox", snoozedUntil: null } : m
      )
    );
    await Promise.all(
      ids.map((messageId) =>
        fetch("/api/mail/extras", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action: "unsnooze", messageId }),
        })
      )
    ).catch(() => null);
    showToast("Moved back to Inbox");
  };

  const handleToggleImportant = async (id: string) => {
    const target = emails.find((e) => e.id === id);
    const nextVal = !(target?.isImportant ?? false);
    setEmails((prev) =>
      prev.map((m) => (m.id === id ? { ...m, isImportant: nextVal } : m))
    );
    await fetch("/api/mail/extras", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "important",
        messageId: id,
        isImportant: nextVal,
        messageSnapshot: target,
      }),
    }).catch(() => null);
    showToast(nextVal ? "Marked as important" : "Removed important");
  };

  const handleScheduleSend = async (payload: {
    draftId?: string;
    to: string;
    cc: string;
    subject: string;
    body: string;
    html: string;
    attachments: OutgoingAttachment[];
    scheduledAt: string;
  }) => {
    const res = await fetch("/api/mail/schedule", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    const data = await res.json();
    if (!res.ok || !data?.ok) {
      throw new Error(data?.error || "Failed to schedule email.");
    }
    setEmails((prev) => {
      const withoutDraft = payload.draftId
        ? prev.filter((e) => e.id !== payload.draftId)
        : prev;
      return data.scheduledEmail
        ? [data.scheduledEmail as EmailMessage, ...withoutDraft]
        : withoutDraft;
    });
    if (payload.draftId) {
      void fetch(`/api/mail/drafts?id=${encodeURIComponent(payload.draftId)}`, {
        method: "DELETE",
      }).catch(() => null);
    }
    showToast(
      `Scheduled for ${new Date(payload.scheduledAt).toLocaleString("en-US", {
        month: "short",
        day: "numeric",
        hour: "numeric",
        minute: "2-digit",
      })}`
    );
  };

  const handleCancelSchedule = async (id: string) => {
    setEmails((prev) => prev.filter((m) => m.id !== id));
    await fetch("/api/mail/schedule", {
      method: "DELETE",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id }),
    }).catch(() => null);
    showToast("Scheduled send cancelled");
  };

  if (!mounted || authLoading || !loggedInEmail) {
    return <OneBoxLoader label="Loading your mailbox..." />;
  }

  const activeTheme =
    ONEBOX_THEMES.find((t) => t.id === preferences.themeId) || ONEBOX_THEMES[0];
  const hasWallpaper = Boolean(preferences.wallpaperUrl);
  const isImageWallpaper =
    preferences.wallpaperUrl.startsWith("data:") ||
    preferences.wallpaperUrl.startsWith("http") ||
    preferences.wallpaperUrl.startsWith("/");
  const effectiveLightText =
    preferences.wallpaperTextTone === "light"
      ? true
      : preferences.wallpaperTextTone === "dark"
      ? false
      : isImageWallpaper || Boolean(activeTheme.dark);
  const workspaceBgStyle: React.CSSProperties = preferences.wallpaperUrl
    ? isImageWallpaper
      ? {
          backgroundImage: `url(${preferences.wallpaperUrl})`,
          backgroundSize: "cover",
          backgroundPosition: "center",
        }
      : { background: preferences.wallpaperUrl }
    : preferences.darkMode
    ? { backgroundColor: "#0f1419", color: "#e6edf3" }
    : { backgroundColor: activeTheme.bg };

  return (
    <motion.div
      variants={pageVariants}
      initial={false}
      animate="animate"
      style={workspaceBgStyle}
      className={`${preferences.darkMode ? "dark " : ""}h-screen w-screen flex flex-col overflow-hidden transition-colors duration-300`}
    >
      <TopBar
        sidebarCollapsed={sidebarCollapsed}
        onToggleSidebar={() => {
          if (typeof window !== "undefined" && window.innerWidth < 768) {
            setMobileSidebarOpen((v) => !v);
          } else {
            setSidebarCollapsed((v) => !v);
          }
        }}
        searchQuery={searchQuery}
        onSearchChange={setSearchQuery}
        onlyUnread={onlyUnread}
        onToggleOnlyUnread={() => setOnlyUnread((v) => !v)}
        onlyAttachments={onlyAttachments}
        onToggleOnlyAttachments={() => setOnlyAttachments((v) => !v)}
        smtpConfig={smtpConfig}
        onOpenSmtpSettings={() => setSmtpModalOpen(true)}
        searchInputRef={searchInputRef}
        loggedInEmail={loggedInEmail}
        accounts={accounts}
        onSwitchAccount={handleSwitchAccount}
        onRemoveAccount={handleRemoveAccount}
        isAdmin={userAccess.canAccessAdmin || loggedInRole === "admin"}
        isOwner={userAccess.canAccessOwner || loggedInRole === "owner"}
        allowWhatsapp={userAccess.allowWhatsapp}
        allowUnified={userAccess.allowUnified}
        authLoading={authLoading}
        hasWallpaper={hasWallpaper}
        lightText={effectiveLightText}
        onLogout={handleLogout}
        searchResults={filteredEmails}
        onSelectSearchResult={handleOpenEmail}
      />

      <div className="flex-1 flex min-h-0 px-2 sm:pr-4 pb-3.5 pt-1 gap-3 relative">
        <div className="hidden md:flex h-full shrink-0">
          <Sidebar
            collapsed={sidebarCollapsed}
            onToggleCollapse={() => setSidebarCollapsed((v) => !v)}
            activeFolder={activeFolder}
            activeLabel={activeLabel}
            labels={labels}
            labelsLoading={!labelsLoaded}
            loggedInEmail={loggedInEmail}
            onSelectFolder={(f) => {
              setSmtpModalOpen(false);
              handleSelectFolder(f);
            }}
            onSelectLabel={(l) => {
              setSmtpModalOpen(false);
              handleSelectLabel(l);
            }}
            onCompose={() => {
              setComposeDraft({});
              setComposeOpen(true);
            }}
            onOpenGroups={() => {
              setSettingsInitialTab("groups");
              setSmtpModalOpen(true);
            }}
            groups={groups}
            activeGroupId={activeGroupId}
            groupsTabActive={groupsViewOpen}
            onOpenGroupsTab={handleOpenGroupsTab}
            onSelectGroup={(grp) => {
              setSmtpModalOpen(false);
              handleSelectGroup(grp);
            }}
            unreadCounts={unreadCounts}
            labelCounts={labelCounts}
            hiddenFolders={hiddenFolders}
            hasWallpaper={hasWallpaper}
            lightText={effectiveLightText}
            smtpConfig={smtpConfig}
            onOpenSmtpSettings={() => setSmtpModalOpen(true)}
            onDropMessages={handleDropMessages}
            onCreateLabel={(parentId) =>
              setLabelModalState({ mode: "create", parentId: parentId ?? null })
            }
            onEditLabel={(label) =>
              setLabelModalState({ mode: "edit", label })
            }
            onDeleteLabel={(labelId) => handleDeleteLabel(labelId)}
            onUpdateLabel={(labelId, patch) =>
              handleUpdateLabel(labelId, patch)
            }
          />
        </div>

        <AnimatePresence>
          {mobileSidebarOpen && (
            <div className="md:hidden fixed inset-0 z-50 flex">
              <motion.div
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.2 }}
                className="fixed inset-0 bg-black/35 backdrop-blur-[1px]"
                onClick={() => setMobileSidebarOpen(false)}
              />
              <motion.div
                initial={{ x: -280 }}
                animate={{ x: 0 }}
                exit={{ x: -280 }}
                transition={{ type: "spring", stiffness: 380, damping: 34 }}
                className="relative z-10 h-full bg-[#f8f8f6] p-2 shadow-2xl overflow-y-auto"
              >
                <Sidebar
                  collapsed={false}
                  onToggleCollapse={() => setMobileSidebarOpen(false)}
                  activeFolder={activeFolder}
                  activeLabel={activeLabel}
                  labels={labels}
                  labelsLoading={!labelsLoaded}
                  loggedInEmail={loggedInEmail}
                  onSelectFolder={(f) => {
                    setMobileSidebarOpen(false);
                    setSmtpModalOpen(false);
                    handleSelectFolder(f);
                  }}
                  onSelectLabel={(l) => {
                    setMobileSidebarOpen(false);
                    setSmtpModalOpen(false);
                    handleSelectLabel(l);
                  }}
                  onCompose={() => {
                    setMobileSidebarOpen(false);
                    setComposeDraft({});
                    setComposeOpen(true);
                  }}
                  onOpenGroups={() => {
                    setMobileSidebarOpen(false);
                    setSettingsInitialTab("groups");
                    setSmtpModalOpen(true);
                  }}
                  groups={groups}
                  activeGroupId={activeGroupId}
                  groupsTabActive={groupsViewOpen}
                  onOpenGroupsTab={() => {
                    setMobileSidebarOpen(false);
                    handleOpenGroupsTab();
                  }}
                  onSelectGroup={(grp) => {
                    setMobileSidebarOpen(false);
                    setSmtpModalOpen(false);
                    handleSelectGroup(grp);
                  }}
                  unreadCounts={unreadCounts}
                  labelCounts={labelCounts}
                  hiddenFolders={hiddenFolders}
                  hasWallpaper={false}
                  lightText={false}
                  smtpConfig={smtpConfig}
                  onOpenSmtpSettings={() => {
                    setMobileSidebarOpen(false);
                    setSmtpModalOpen(true);
                  }}
                  onDropMessages={handleDropMessages}
                  onCreateLabel={(parentId) => {
                    setMobileSidebarOpen(false);
                    setLabelModalState({ mode: "create", parentId: parentId ?? null });
                  }}
                  onEditLabel={(label) => {
                    setMobileSidebarOpen(false);
                    setLabelModalState({ mode: "edit", label });
                  }}
                  onDeleteLabel={(labelId) => handleDeleteLabel(labelId)}
                  onUpdateLabel={(labelId, patch) =>
                    handleUpdateLabel(labelId, patch)
                  }
                />
              </motion.div>
            </div>
          )}
        </AnimatePresence>

        {/* Main Workspace Area */}
        <main className="flex-1 min-w-0 flex gap-3 min-h-0">
          {smtpModalOpen ? (
            <SettingsModal
              key={settingsInitialTab}
              preferences={preferences}
              blockedAddresses={blockedAddresses}
              labels={labels}
              hiddenFolders={hiddenFolders}
              onToggleFolderVisibility={(f, hide) => {
                setHiddenFolders((prev) =>
                  hide
                    ? prev.includes(f)
                      ? prev
                      : [...prev, f]
                    : prev.filter((item) => item !== f)
                );
              }}
              onCreateLabel={() =>
                setLabelModalState({ mode: "create", parentId: null })
              }
              onEditLabel={(lbl) =>
                setLabelModalState({ mode: "edit", label: lbl })
              }
              onDeleteLabel={handleDeleteLabel}
              onUpdateLabel={handleUpdateLabel}
              smtpConfig={smtpConfig}
              initialTab={settingsInitialTab}
              groups={groups}
              contactSuggestions={activeAccountContacts}
              onGroupsChange={setGroups}
              onSavePreferences={async (next) => {
                const pageChanged = next.pageSize !== preferences.pageSize;
                preferencesRef.current = next;
                setPreferences(next);
                await fetch("/api/settings", {
                  method: "PATCH",
                  headers: { "Content-Type": "application/json" },
                  body: JSON.stringify(next),
                }).catch(() => null);
                showToast("Settings updated");
                if (pageChanged) {
                  void loadHealthAndInbox(activeFolder, false, currentPageRef.current);
                }
              }}
              onBlockAddress={async (emailAddr) => {
                const res = await fetch("/api/settings", {
                  method: "POST",
                  headers: { "Content-Type": "application/json" },
                  body: JSON.stringify({ email: emailAddr }),
                });
                const data = await res.json().catch(() => null);
                if (res.ok && data?.blocked) {
                  setBlockedAddresses((prev) => [data.blocked, ...prev]);
                }
              }}
              onUnblockAddress={async (emailAddr) => {
                const res = await fetch("/api/settings", {
                  method: "DELETE",
                  headers: { "Content-Type": "application/json" },
                  body: JSON.stringify({ email: emailAddr }),
                });
                if (res.ok) {
                  setBlockedAddresses((prev) =>
                    prev.filter((b) => b.email.toLowerCase() !== emailAddr.toLowerCase())
                  );
                }
              }}
              onSaveSmtp={async (updated) => {
                setSmtpConfig(updated);
                const nextPref: WorkspacePreferences = {
                  ...preferencesRef.current,
                  smtpRelay: {
                    host: updated.host.trim(),
                    port: Number(updated.port) || 587,
                    security: updated.security || "STARTTLS",
                    senderDomain: updated.senderDomain.trim(),
                  },
                };
                preferencesRef.current = nextPref;
                setPreferences(nextPref);
                await fetch("/api/settings", {
                  method: "PATCH",
                  headers: { "Content-Type": "application/json" },
                  body: JSON.stringify(nextPref),
                }).catch(() => null);
                showToast(
                  updated.host
                    ? `SMTP settings saved (${updated.host}:${updated.port})`
                    : "SMTP settings cleared"
                );
              }}
              onClose={() => {
                setSmtpModalOpen(false);
                setSettingsInitialTab("general");
              }}
            />
          ) : groupsViewOpen && !activeGroupId && !activeEmail ? (
            <div className="w-full h-full bg-white/95 backdrop-blur-xl rounded-3xl border border-[#e5e7e2] shadow-sm flex flex-col overflow-hidden">
              <div className="px-6 py-4 border-b border-[#e5e7e2] flex items-center justify-between">
                <div>
                  <h2 className="text-base font-bold text-[#181c1a]">Groups</h2>
                  <p className="text-xs text-[#5a655e]">
                    {groups.length} group{groups.length === 1 ? "" : "s"}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setSettingsInitialTab("groups");
                    setSmtpModalOpen(true);
                  }}
                  className="px-4 py-2 rounded-full bg-[#2a7de1] hover:bg-[#1e64c2] text-white text-xs font-semibold cursor-pointer transition-colors"
                >
                  Create / Manage Groups
                </button>
              </div>
              <div className="flex-1 overflow-y-auto p-4 sm:p-6">
                {groups.length === 0 ? (
                  <div className="h-full flex flex-col items-center justify-center text-center py-12">
                    <p className="text-sm font-semibold text-[#181c1a]">
                      No groups yet
                    </p>
                    <p className="text-xs text-[#5a655e] mt-1 max-w-xs">
                      Create a group or ask a teammate to add you to a group.
                    </p>
                  </div>
                ) : (
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3 max-w-4xl">
                    {groups.map((grp) => (
                      <button
                        key={grp.id}
                        type="button"
                        onClick={() => handleSelectGroup(grp)}
                        className="p-4 rounded-2xl border border-[#e5e7e2] bg-white hover:border-[#2a7de1]/40 hover:shadow-sm text-left flex items-center gap-3.5 transition-all cursor-pointer"
                      >
                        {grp.imageUrl ? (
                          /* eslint-disable-next-line @next/next/no-img-element */
                          <img
                            src={grp.imageUrl}
                            alt={grp.name}
                            className="w-12 h-12 rounded-xl object-cover border border-[#e5e7e2] shrink-0"
                          />
                        ) : (
                          <span className="w-12 h-12 rounded-xl bg-[#2a7de1]/12 text-[#2a7de1] text-sm font-bold flex items-center justify-center shrink-0">
                            {grp.name.slice(0, 2).toUpperCase()}
                          </span>
                        )}
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-2">
                            <span className="text-sm font-bold text-[#181c1a] truncate">
                              {grp.name}
                            </span>
                            {grp.isNew && (
                              <span className="px-1.5 py-0.5 rounded-full bg-[#2a7de1] text-white text-[9px] font-bold shrink-0">
                                New
                              </span>
                            )}
                          </div>
                          <p className="text-xs text-[#5a655e] mt-0.5">
                            {grp.members.length} member{grp.members.length === 1 ? "" : "s"}
                          </p>
                          {grp.description && (
                            <p className="text-[11px] text-[#5a655e] truncate mt-0.5">
                              {grp.description}
                            </p>
                          )}
                        </div>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </div>
          ) : (
          <>
          {(splitPane || !activeEmail) && (
            <div
              className={
                splitPane
                  ? activeEmail
                    ? "hidden lg:flex lg:flex-col lg:gap-2 lg:w-1/2 lg:min-w-[340px] h-full"
                    : "flex flex-col gap-2 w-full lg:w-1/2 lg:min-w-[340px] h-full"
                  : "flex flex-col gap-2 w-full h-full"
              }
            >
              {activeGroupId && (() => {
                const selectedGrp = groups.find((g) => g.id === activeGroupId);
                if (!selectedGrp) return null;
                return (
                  <div className="px-4 py-2.5 rounded-2xl bg-white/95 border border-[#e5e7e2] shadow-2xs flex items-center justify-between gap-3 shrink-0">
                    <div className="flex items-center gap-3 min-w-0">
                      {selectedGrp.imageUrl ? (
                        /* eslint-disable-next-line @next/next/no-img-element */
                        <img
                          src={selectedGrp.imageUrl}
                          alt={selectedGrp.name}
                          className="w-9 h-9 rounded-xl object-cover border border-[#e5e7e2] shrink-0"
                        />
                      ) : (
                        <span className="w-9 h-9 rounded-xl bg-[#2a7de1]/12 text-[#2a7de1] text-xs font-bold flex items-center justify-center shrink-0">
                          {selectedGrp.name.slice(0, 2).toUpperCase()}
                        </span>
                      )}
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="text-sm font-bold text-[#181c1a] truncate">
                            {selectedGrp.name}
                          </span>
                          <span className="text-[10px] px-2 py-0.5 rounded-full bg-[#2a7de1]/10 text-[#2a7de1] font-semibold shrink-0">
                            {selectedGrp.members.length} members
                          </span>
                        </div>
                        {selectedGrp.description && (
                          <p className="text-[11px] text-[#5a655e] truncate">
                            {selectedGrp.description}
                          </p>
                        )}
                      </div>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => {
                          setSettingsInitialTab("groups");
                          setSmtpModalOpen(true);
                        }}
                        className="px-3 py-1.5 rounded-full text-xs font-semibold border border-[#e5e7e2] bg-white hover:bg-[#f2f3ef] text-[#181c1a] cursor-pointer"
                      >
                        Group Info
                      </button>
                      <button
                        type="button"
                        onClick={() => setActiveGroupId(null)}
                        className="px-3 py-1.5 rounded-full text-xs font-medium text-[#5a655e] hover:bg-[#f2f3ef] cursor-pointer"
                      >
                        All Mails
                      </button>
                    </div>
                  </div>
                );
              })()}
              <div className="flex-1 min-h-0">
              <EmailList
                emails={filteredEmails}
                allInboxEmails={emails
                  .filter((m) =>
                    activeFolder === "all-inboxes"
                      ? m.folder === "all-inboxes" || m.folder === "archive"
                      : m.folder === "inbox"
                  )
                  .map((m) => ({
                    ...m,
                    category: classifyEmailCategory({
                      from: m.senderEmail,
                      fromName: m.senderName,
                      subject: m.subject,
                      snippet: m.snippet,
                      body: m.body,
                    }),
                  }))}
                categoryCounts={categoryCounts}
                labels={labels}
                activeFolder={activeFolder}
                activeCategory={activeCategory}
                onSelectCategory={setActiveCategory}
                selectedIds={selectedIds}
                onToggleSelect={handleToggleSelect}
                onToggleSelectAll={handleToggleSelectAll}
                activeEmailId={activeEmailId}
                onOpenEmail={handleOpenEmail}
                onToggleStar={handleToggleStar}
                onDeleteEmails={handleDeleteEmails}
                onArchiveEmails={handleArchiveEmails}
                onMarkRead={handleMarkRead}
                onToggleMessageLabel={handleToggleMessageLabel}
                onReplyEmail={(msg) => {
                  const target =
                    msg.folder === "sent" ? msg.recipientEmail : msg.senderEmail;
                  setComposeDraft({
                    to: target,
                    subject: msg.subject.startsWith("Re:")
                      ? msg.subject
                      : `Re: ${msg.subject}`,
                    body: `\n\nOn ${msg.timestamp}, ${msg.senderName} <${msg.senderEmail}> wrote:\n> ${msg.snippet}`,
                  });
                  setComposeOpen(true);
                }}
                onForwardEmail={(msg) => {
                  setComposeDraft({
                    to: "",
                    subject: msg.subject.startsWith("Fwd:")
                      ? msg.subject
                      : `Fwd: ${msg.subject}`,
                    body: `\n\n---------- Forwarded message ---------\nFrom: ${msg.senderName} <${msg.senderEmail}>\nDate: ${msg.timestamp}\nSubject: ${msg.subject}\nTo: <${msg.recipientEmail}>\n\n${msg.body}`,
                  });
                  setComposeOpen(true);
                }}
                onMoveToLabel={handleMoveToLabel}
                onMoveToFolder={handleMoveToFolder}
                onCreateLabel={() =>
                  setLabelModalState({ mode: "create", parentId: null })
                }
                onFindFromSender={(senderEmail) => setSearchQuery(senderEmail)}
                onSnoozeEmails={handleSnoozeEmails}
                onUnsnoozeEmails={handleUnsnoozeEmails}
                onToggleImportant={handleToggleImportant}
                onTogglePin={handleTogglePin}
                onSweepSender={handleSweepSender}
                density={preferences.density || "comfortable"}
                onCancelSchedule={handleCancelSchedule}
                onRefresh={() =>
                  loadHealthAndInbox(activeFolder, true, currentPageRef.current)
                }
                onCompose={() => {
                  setComposeDraft({});
                  setComposeOpen(true);
                }}
                isLoading={!loadedFolders[activeFolder] || !labelsLoaded}
                isSyncing={isSyncing}
                splitPane={splitPane}
                onToggleSplitPane={() => setSplitPane((v) => !v)}
                currentPage={currentPage}
                pageSize={preferences.pageSize || 50}
                totalCount={folderTotals[activeFolder] || totalMessages}
                onPageChange={(nextPage) => {
                  setCurrentPage(nextPage);
                  currentPageRef.current = nextPage;
                  void loadHealthAndInbox(activeFolder, false, nextPage);
                }}
              />
              </div>
            </div>
          )}

          {activeEmail ? (
            <div className={splitPane ? "w-full lg:w-1/2 h-full" : "w-full h-full"}>
              <EmailDetail
                  email={activeEmail}
                  threadEmails={activeThreadEmails}
                  labels={labels}
                  groups={groups}
                  currentUserEmail={activeEmail.accountEmail || smtpConfig.username || ""}
                  onLeaveGroup={async (groupId) => {
                    const res = await fetch("/api/groups", {
                      method: "PATCH",
                      headers: { "Content-Type": "application/json" },
                      body: JSON.stringify({ id: groupId, action: "leave" }),
                    });
                    const data = await res.json().catch(() => ({}));
                    if (!res.ok || !data.ok) {
                      showToast(data.error || "Could not leave group.");
                      return;
                    }
                    setGroups((prev) => prev.filter((g) => g.id !== groupId));
                    showToast("You exited the group.");
                  }}
                  onDeleteGroup={async (groupId) => {
                    const res = await fetch("/api/groups", {
                      method: "DELETE",
                      headers: { "Content-Type": "application/json" },
                      body: JSON.stringify({ id: groupId }),
                    });
                    const data = await res.json().catch(() => ({}));
                    if (!res.ok || !data.ok) {
                      showToast(data.error || "Could not delete group.");
                      return;
                    }
                    setGroups((prev) => prev.filter((g) => g.id !== groupId));
                    showToast("Group deleted for all members.");
                  }}
                  onUpdateGroupRole={async (groupId, memberEmail, role) => {
                    const res = await fetch("/api/groups", {
                      method: "PATCH",
                      headers: { "Content-Type": "application/json" },
                      body: JSON.stringify({
                        id: groupId,
                        action: "set_role",
                        memberEmail,
                        role,
                      }),
                    });
                    const data = await res.json().catch(() => ({}));
                    if (!res.ok || !data.ok || !data.group) {
                      showToast(data.error || "Could not update member role.");
                      return;
                    }
                    setGroups((prev) =>
                      prev.map((g) => (g.id === groupId ? data.group : g))
                    );
                    showToast(
                      role === "admin"
                        ? `${memberEmail} is now a group admin.`
                        : `${memberEmail} is no longer a group admin.`
                    );
                  }}
                  onBack={() => {
                    setActiveEmailId(null);
                    if (params?.messageId) {
                      router.push(`/${activeFolder}`);
                    }
                  }}
                  onToggleStar={(id) => handleToggleStar(id)}
                  onDelete={(id) => handleDeleteEmails([id])}
                  onArchive={(id) => handleArchiveEmails([id])}
                  onMarkUnread={(id) => handleMarkRead([id], false)}
                  onToggleMessageLabel={(id, labelId) =>
                    handleToggleMessageLabel([id], labelId)
                  }
                  onSendReply={async (payload) => {
                    await dispatchEmail({
                      from:
                        payload.fromAccount ||
                        activeEmail.accountEmail ||
                        smtpConfig.username ||
                        "",
                      to: payload.to,
                      cc: payload.cc,
                      subject: payload.subject,
                      body: payload.body,
                      html: payload.html,
                      attachments: payload.attachments,
                    });
                  }}
                  onFilterSender={(senderEmail) => {
                    setSearchQuery(senderEmail);
                    setActiveEmailId(null);
                  }}
                  onReportMessage={handleReportMessage}
                  onTogglePin={handleTogglePin}
                  onToggleMute={handleToggleMute}
                  isSafeSender={isSafeSenderAddress(
                    activeEmail.senderEmail,
                    preferences.safeSenders
                  )}
                  onTrustSender={handleAddSafeSender}
                  onEditSentEmail={async (msg, newBody) => {
                    const res = await fetch("/api/mail/track", {
                      method: "POST",
                      headers: { "Content-Type": "application/json" },
                      body: JSON.stringify({
                        action: "edit",
                        trackingId: msg.trackingId || msg.id,
                        messageId: msg.id,
                        recipientEmail: msg.recipientEmail,
                        subject: msg.subject,
                        editedBody: newBody,
                      }),
                    });
                    const d = await res.json().catch(() => null);
                    const editedAt = d?.editedAt || new Date().toISOString();
                    const savedTrackingId = d?.trackingId || msg.trackingId || msg.id;
                    setEmails((prev) =>
                      prev.map((m) =>
                        m.id === msg.id
                          ? {
                              ...m,
                              trackingId: savedTrackingId,
                              body: newBody,
                              bodyHtml: undefined,
                              snippet: newBody.slice(0, 110),
                              editedAt,
                            }
                          : m
                      )
                    );
                    setSentTrackingMap((prev) => ({
                      ...prev,
                      [savedTrackingId]: {
                        ...(prev[savedTrackingId] || {
                          trackingId: savedTrackingId,
                          recipientEmail: msg.recipientEmail || "",
                          subject: msg.subject,
                          status: msg.deliveryStatus || "delivered",
                        }),
                        editedBody: newBody,
                        editedAt,
                      },
                    }));
                    if (d?.isOneBoxRecipient) {
                      showToast("Email edited live for OneBox recipient");
                    } else if (msg.recipientEmail) {
                      await dispatchEmail({
                        from: smtpConfig.username || msg.senderEmail || "",
                        to: msg.recipientEmail,
                        subject: msg.subject.startsWith("Updated:")
                          ? msg.subject
                          : `Updated: ${msg.subject}`,
                        body: newBody,
                      });
                    } else {
                      showToast("Sent email updated");
                    }
                  }}
                  blockExternalImages={preferences.blockExternalImages ?? true}
                  onDownloadAttachment={(fileName) =>
                    showToast(`Downloading ${fileName}...`)
                  }
                isSplitPane={splitPane}
              />
            </div>
          ) : (
            splitPane && (
              <div className="hidden lg:flex lg:w-1/2 h-full bg-white/85 backdrop-blur-xl rounded-3xl border border-[#e5e7e2]/90 shadow-[0_8px_32px_rgba(24,28,26,0.05)] flex-col items-center justify-center text-center p-8">
                <p className="text-sm font-semibold text-[#181c1a]">
                  {!loadedFolders[activeFolder] ? "Loading..." : "No message selected"}
                </p>
                <p className="text-xs text-[#5a655e] mt-1">
                  Select an email from the list to read it here.
                </p>
              </div>
            )
          )}
          </>
          )}
        </main>
      </div>

      {/* Floating Compose Window */}
      <AnimatePresence>
        {composeOpen && (
          <ComposeModal
            key={composeDraft.draftId || "new-compose"}
            initialDraftId={composeDraft.draftId}
            initialTo={composeDraft.to}
            initialCc={composeDraft.cc}
            initialBcc={composeDraft.bcc}
            initialSubject={composeDraft.subject}
            initialBody={composeDraft.body}
            smtpConfig={smtpConfig}
            signatures={preferences.signatures || []}
            cannedResponses={preferences.cannedResponses || []}
            groups={groups}
            contactsByAccount={contactsByAccount}
            onSaveTemplate={async (title, body) => {
              const nextTpl = {
                id: `tpl-${Date.now()}`,
                title,
                body,
              };
              const nextPref: WorkspacePreferences = {
                ...preferencesRef.current,
                cannedResponses: [
                  ...(preferencesRef.current.cannedResponses || []),
                  nextTpl,
                ],
              };
              preferencesRef.current = nextPref;
              setPreferences(nextPref);
              await fetch("/api/settings", {
                method: "PATCH",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify(nextPref),
              }).catch(() => null);
              showToast(`Saved template "${title}"`);
            }}
            onClose={() => setComposeOpen(false)}
            onSend={dispatchEmail}
            onSaveDraft={handleSaveDraft}
            onDiscardDraft={handleDiscardDraft}
            onScheduleSend={handleScheduleSend}
          />
        )}
      </AnimatePresence>

      {/* Label Create / Edit Modal */}
      <AnimatePresence>
        {labelModalState && (
          <LabelModal
            mode={labelModalState.mode}
            existingLabels={labels}
            initialLabel={labelModalState.label}
            initialParentId={labelModalState.parentId}
            onSave={handleSaveLabel}
            onClose={() => setLabelModalState(null)}
          />
        )}
      </AnimatePresence>

      {/* Mobile Floating Compose Button */}
      {!composeOpen && !activeEmail && !smtpModalOpen && (
        <motion.button
          type="button"
          whileHover={{ scale: 1.05 }}
          whileTap={{ scale: 0.92 }}
          onClick={() => {
            setComposeDraft({});
            setComposeOpen(true);
          }}
          aria-label="Compose email"
          className="md:hidden fixed bottom-5 right-5 z-40 w-14 h-14 rounded-2xl bg-[#2a7de1] hover:bg-[#1e64c2] text-white shadow-xl flex items-center justify-center cursor-pointer"
        >
          <Pencil className="w-5 h-5" />
        </motion.button>
      )}

      {/* Undo Send / Offline Banner & Bottom-Left Toast */}
      {isOffline && (
        <div className="fixed bottom-5 right-5 z-50 bg-amber-600 text-white text-xs px-3.5 py-2 rounded-xl shadow-lg font-medium">
          Offline mode — showing cached mail
        </div>
      )}
      <AnimatePresence>
        {(undoAction || toast) && (
          <motion.div
            initial={{ opacity: 0, y: 16, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 12, scale: 0.96 }}
            transition={{ type: "spring", stiffness: 420, damping: 32 }}
            className="fixed bottom-5 right-4 sm:right-5 z-[90] bg-white/95 backdrop-blur-md text-[#181c1a] px-3.5 py-2.5 rounded-2xl shadow-[0_12px_32px_rgba(24,28,26,0.12)] border border-[#e5e7e2] flex items-center gap-3 max-w-[calc(100vw-2rem)] sm:max-w-md"
          >
            {undoAction ? (
              <span className="w-8 h-8 rounded-full bg-[#2a7de1]/10 text-[#2a7de1] flex items-center justify-center shrink-0">
                <Send className="w-4 h-4" />
              </span>
            ) : (
              <span className="w-8 h-8 rounded-full bg-[#046638]/10 text-[#046638] flex items-center justify-center shrink-0">
                <CheckCircle2 className="w-4 h-4" />
              </span>
            )}
            <span className="text-xs sm:text-[13px] font-medium text-[#181c1a] truncate min-w-0">
              {undoAction ? undoAction.label : toast}
            </span>
            {undoAction ? (
              <button
                type="button"
                onClick={undoAction.onUndo}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-[#2a7de1] hover:bg-[#1e64c2] text-white text-xs font-semibold shadow-xs cursor-pointer transition-colors shrink-0"
              >
                <Undo2 className="w-3.5 h-3.5" />
                <span>Undo</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={() => setToast(null)}
                aria-label="Dismiss"
                className="p-1.5 rounded-full hover:bg-[#f2f3ef] text-[#5a655e] hover:text-[#181c1a] cursor-pointer transition-colors shrink-0"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </motion.div>
        )}
      </AnimatePresence>
      <DeviceApprovalPrompt
        activeEmail={loggedInEmail}
        onStatusToast={(m) => showToast(m)}
      />
    </motion.div>
  );
}
