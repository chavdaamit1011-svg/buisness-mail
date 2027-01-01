"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import DOMPurify from "dompurify";
import { AnimatePresence, motion } from "framer-motion";
import {
  ArrowLeft,
  Archive,
  Trash2,
  Mail,
  Star,
  ShieldCheck,
  ShieldAlert,
  Paperclip,
  Download,
  Reply,
  Forward,
  Send,
  Lock,
  MoreHorizontal,
  Bold,
  Italic,
  Underline,
  List,
  Undo2,
  Redo2,
  X,
  Smile,
  MoreVertical,
  Filter,
  AlertOctagon,
  Ban,
  Tag,
  Check,
  Printer,
  Eye,
  Pin,
  VolumeX,
  Sparkles,
  Pencil,
  FileCode,
  ChevronDown,
  Copy,
  KeyRound,
  Users,
  Info,
  LogOut,
  Shield,
} from "lucide-react";
import { BusinessLabel, EmailAttachment, EmailMessage } from "../types/mail";
import { OutgoingAttachment } from "./ComposeModal";
import type { MailGroupItem } from "./SettingsModal";
import { hoverScaleProps, paneVariants } from "../../lib/motion";
import Tooltip from "./ui/Tooltip";

export interface InlineSendPayload {
  fromAccount?: string;
  to: string;
  cc?: string;
  subject: string;
  body: string;
  html: string;
  attachments: OutgoingAttachment[];
}

interface EmailDetailProps {
  email: EmailMessage;
  threadEmails?: EmailMessage[];
  labels: BusinessLabel[];
  groups?: MailGroupItem[];
  currentUserEmail?: string;
  onLeaveGroup?: (groupId: number) => Promise<void>;
  onDeleteGroup?: (groupId: number) => Promise<void>;
  onUpdateGroupRole?: (
    groupId: number,
    memberEmail: string,
    role: "admin" | "member"
  ) => Promise<void>;
  onBack: () => void;
  onToggleStar: (id: string) => void;
  onDelete: (id: string) => void;
  onArchive: (id: string) => void;
  onMarkUnread: (id: string) => void;
  onToggleMessageLabel?: (messageId: string, labelId: string) => void;
  onSendReply: (payload: InlineSendPayload) => Promise<void>;
  onReportMessage?: (
    msg: EmailMessage,
    reportType: "spam" | "phishing" | "block"
  ) => Promise<void> | void;
  onFilterSender?: (senderEmail: string) => void;
  onDownloadAttachment: (fileName: string) => void;
  onTogglePin?: (id: string) => void;
  onToggleMute?: (id: string) => void;
  isSafeSender?: boolean;
  onTrustSender?: (senderEmail: string) => void;
  onEditSentEmail?: (
    msg: EmailMessage,
    newBody: string
  ) => Promise<void>;
  blockExternalImages?: boolean;
  isSplitPane: boolean;
}

const REACTION_EMOJIS = ["👍", "❤️", "😆", "🎉", "🙏", "🔥"];

interface ParsedBody {
  main: string;
  quoted: string | null;
}

const MAX_TOTAL_BYTES = 25 * 1024 * 1024;

function cleanQuoteArtifacts(text: string): string {
  return text
    .split("\n")
    .filter((line) => !/^\s*>+\s*$/.test(line))
    .map((line) => line.replace(/^>+\s?/, ""))
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function cleanSnippetPreview(text: string): string {
  return text
    .replace(/On\s+.+?wrote:\s*/gi, "")
    .replace(/(^|\s)>+\s*/g, " ")
    .replace(/\*([^*\n]+)\*/g, "$1")
    .replace(/\s+/g, " ")
    .trim();
}

function splitQuotedBody(rawBody: string): ParsedBody {
  const normalized = rawBody.replace(/\r\n/g, "\n").trim();
  const lines = normalized.split("\n");

  let splitIdx = -1;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    if (
      /^On .+wrote:\s*$/i.test(line) ||
      (/^On .+at .+$/i.test(line) &&
        i + 1 < lines.length &&
        /^wrote:\s*$/i.test(lines[i + 1].trim())) ||
      /^-{5,}\s*Forwarded message\s*-{5,}$/i.test(line) ||
      line.startsWith(">")
    ) {
      splitIdx = i;
      break;
    }
  }

  if (splitIdx === -1) {
    return { main: cleanQuoteArtifacts(normalized), quoted: null };
  }

  const mainRaw = lines.slice(0, splitIdx).join("\n").trim();
  const quotedRaw = lines.slice(splitIdx).join("\n").trim();
  const main = cleanQuoteArtifacts(mainRaw);
  const quoted = quotedRaw
    .split("\n")
    .filter((l) => !/^\s*>+\s*$/.test(l))
    .join("\n")
    .trim();

  if (!main && quoted) {
    // If reply body only had quoted history, show cleaned text without raw '>' arrows
    return { main: cleanQuoteArtifacts(quoted), quoted: null };
  }
  return { main, quoted: quoted || null };
}

function LinkifiedText({ text }: { text: string }) {
  const parts = text.split(/(https?:\/\/[^\s<>()]+[^\s<>().,;:!?"')\]])/gi);
  return (
    <div className="whitespace-pre-line break-words [overflow-wrap:anywhere]">
      {parts.map((part, idx) =>
        /^https?:\/\//i.test(part) ? (
          <a
            key={idx}
            href={part}
            target="_blank"
            rel="noopener noreferrer"
            className="text-[#2a7de1] hover:underline break-all"
          >
            {part}
          </a>
        ) : (
          <React.Fragment key={idx}>{part}</React.Fragment>
        )
      )}
    </div>
  );
}

let domPurifyHookReady = false;

function ensureDomPurifyLinkHook() {
  if (domPurifyHookReady || typeof window === "undefined") return;
  DOMPurify.addHook("afterSanitizeAttributes", (node) => {
    if (node.tagName === "A") {
      const href = (node.getAttribute("href") || "").trim();
      if (href && !/^(javascript|vbscript|data):/i.test(href)) {
        node.setAttribute("target", "_blank");
        node.setAttribute("rel", "noopener noreferrer");
      }
    }
  });
  domPurifyHookReady = true;
}

function detectPhishingWarnings(msg: EmailMessage): string[] {
  const warnings: string[] = [];
  const raw = `${msg.bodyHtml || ""} ${msg.body || ""}`;
  if (/https?:\/\/\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3}/i.test(raw)) {
    warnings.push("Contains direct IP-address link");
  }
  if (/https?:\/\/[^\s"']*xn--/i.test(raw)) {
    warnings.push("Contains punycode (lookalike) domain");
  }
  if (
    msg.securityStatus &&
    (msg.securityStatus.spf === "FAIL" || msg.securityStatus.dmarc === "NONE")
  ) {
    if (msg.securityStatus.spf === "FAIL") {
      warnings.push("Sender failed SPF authentication");
    }
  }
  const dangerousAtt = (msg.attachments || []).find((a) =>
    /\.(exe|bat|cmd|scr|vbs|js|msi|ps1)$/i.test(a.name)
  );
  if (dangerousAtt) {
    warnings.push(`Potentially unsafe attachment: ${dangerousAtt.name}`);
  }
  return warnings;
}

function EmailHtmlFrame({
  html,
  blockImages = false,
  stripTrackingPixel = false,
}: {
  html: string;
  blockImages?: boolean;
  stripTrackingPixel?: boolean;
}) {
  const iframeRef = useRef<HTMLIFrameElement | null>(null);
  const [height, setHeight] = useState(48);

  const safeHtml = useMemo(() => {
    if (typeof window === "undefined") return html;
    ensureDomPurifyLinkHook();
    const sanitized = DOMPurify.sanitize(html, {
      WHOLE_DOCUMENT: true,
      ADD_TAGS: ["style"],
      ADD_ATTR: [
        "target",
        "bgcolor",
        "align",
        "valign",
        "cellpadding",
        "cellspacing",
        "border",
        "width",
        "height",
      ],
      FORBID_TAGS: ["script", "iframe", "object", "embed", "form", "meta", "base"],
    });
    // Never fire our own read-tracking pixel when the sender views their own email inside OneBox
    return stripTrackingPixel
      ? sanitized.replace(/<img\b[^>]*\/api\/mail\/track[^>]*>/gi, "")
      : sanitized;
  }, [html, stripTrackingPixel]);

  const cspMeta = `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src ${
    blockImages ? "data:" : "https: http: data:"
  }; font-src https: http: data:;" />`;
  // Keep the email's own document styles authoritative. In particular, marketing
  // mail commonly uses fixed-width nested tables for alignment; forcing every
  // table to max-width:100% changes the layout before the browser can render it.
  // The iframe itself is allowed to scroll horizontally when a message is wider
  // than the available reading pane.
  const injectedHead = `<meta charset="utf-8" />${cspMeta}<style>html { height: auto !important; } html, body { margin: 0; padding: 0; background: transparent; color: #181c1a; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Arial, sans-serif; font-size: 14px; line-height: 1.55; overflow-wrap: anywhere; word-break: break-word; overflow-x: auto; } body { display: flow-root; height: auto !important; } img { max-width: 100%; height: auto; } :where(a) { color: #2a7de1; } pre, code { white-space: pre-wrap; word-break: break-word; }</style>`;
  const srcDoc = /<head[\s>]/i.test(safeHtml)
    ? safeHtml.replace(/<head([^>]*)>/i, `<head$1>${injectedHead}`)
    : /<html[\s>]/i.test(safeHtml)
    ? safeHtml.replace(/<html([^>]*)>/i, `<html$1><head>${injectedHead}</head>`)
    : `<!doctype html><html><head>${injectedHead}</head><body>${safeHtml}</body></html>`;

  const syncHeight = () => {
    const doc = iframeRef.current?.contentDocument;
    if (!doc) return;
    const bodyHeight = doc.body?.scrollHeight || 0;
    const rectHeight = doc.body?.getBoundingClientRect().height || 0;
    const h = Math.max(bodyHeight, Math.ceil(rectHeight));
    if (h > 0) setHeight(Math.max(32, h + 8));
  };

  return (
    <iframe
      ref={iframeRef}
      title="Email message content"
      sandbox="allow-same-origin allow-popups allow-popups-to-escape-sandbox"
      srcDoc={srcDoc}
      onLoad={() => {
        syncHeight();
        setTimeout(syncHeight, 250);
        setTimeout(syncHeight, 800);
      }}
      style={{ height: `${height}px` }}
      className="w-full border-0 bg-transparent block"
    />
  );
}

function QuotedBlock({ text }: { text: string }) {
  const lines = text
    .split("\n")
    .filter((rawLine) => !/^\s*>+\s*$/.test(rawLine));
  return (
    <div className="mt-3 pl-3 border-l-2 border-[#d5d9d2] space-y-0.5 text-[13px] text-[#5a655e]">
      {lines.map((rawLine, idx) => {
        const match = rawLine.match(/^(>+)\s?(.*)$/);
        if (match) {
          const depth = Math.min(3, match[1].length);
          const content = match[2];
          return (
            <div
              key={idx}
              style={{ marginLeft: `${(depth - 1) * 12}px` }}
              className={depth > 1 ? "pl-3 border-l-2 border-[#e5e7e2]" : ""}
            >
              {content || "\u00A0"}
            </div>
          );
        }
        return <div key={idx}>{rawLine || "\u00A0"}</div>;
      })}
    </div>
  );
}

function getInitials(nameOrEmail: string): string {
  return (nameOrEmail || "U")
    .split(/[\s@._-]+/)
    .filter(Boolean)
    .map((n) => n[0])
    .slice(0, 2)
    .join("")
    .toUpperCase();
}

export default function EmailDetail({
  email,
  threadEmails,
  labels,
  groups = [],
  currentUserEmail,
  onLeaveGroup,
  onDeleteGroup,
  onUpdateGroupRole,
  onBack,
  onToggleStar,
  onDelete,
  onArchive,
  onMarkUnread,
  onToggleMessageLabel,
  onSendReply,
  onReportMessage,
  onFilterSender,
  onDownloadAttachment,
  onTogglePin,
  onToggleMute,
  isSafeSender = false,
  onTrustSender,
  onEditSentEmail,
  blockExternalImages = false,
  isSplitPane,
}: EmailDetailProps) {
  const messages = useMemo(
    () => (threadEmails && threadEmails.length > 0 ? threadEmails : [email]),
    [threadEmails, email]
  );

  const latestId = messages[messages.length - 1]?.id || email.id;
  const latestMsg = messages[messages.length - 1] || email;

  const [expandedIds, setExpandedIds] = useState<Record<string, boolean>>({});
  const [shownQuotes, setShownQuotes] = useState<Record<string, boolean>>({});
  const [groupInfoOpen, setGroupInfoOpen] = useState(false);
  const [confirmExitGroup, setConfirmExitGroup] = useState(false);
  const [leavingGroup, setLeavingGroup] = useState(false);
  const [confirmDeleteGroup, setConfirmDeleteGroup] = useState(false);
  const [deletingGroup, setDeletingGroup] = useState(false);
  const [updatingRoleEmail, setUpdatingRoleEmail] = useState<string | null>(null);
  const [emojiMenuForId, setEmojiMenuForId] = useState<string | null>(null);
  const [moreMenuForId, setMoreMenuForId] = useState<string | null>(null);
  const [labelMenuOpen, setLabelMenuOpen] = useState(false);
  const [allowImagesMap, setAllowImagesMap] = useState<Record<string, boolean>>({});
  const [timelineByTrackingId, setTimelineByTrackingId] = useState<
    Record<
      string,
      {
        open: boolean;
        loading: boolean;
        events: {
          eventId: string;
          eventType: string;
          source: string;
          classification: string;
          occurredAt: string;
          metadata?: Record<string, unknown>;
        }[];
      }
    >
  >({});

  const toggleTimeline = async (trackingId: string) => {
    const current = timelineByTrackingId[trackingId];
    if (current?.open) {
      setTimelineByTrackingId((prev) => ({
        ...prev,
        [trackingId]: { ...prev[trackingId], open: false },
      }));
      return;
    }
    setTimelineByTrackingId((prev) => ({
      ...prev,
      [trackingId]: { open: true, loading: true, events: prev[trackingId]?.events || [] },
    }));
    const res = await fetch(
      `/api/mail/track?action=events&id=${encodeURIComponent(trackingId)}`,
      { cache: "no-store" }
    ).catch(() => null);
    const data = res?.ok ? await res.json().catch(() => null) : null;
    setTimelineByTrackingId((prev) => ({
      ...prev,
      [trackingId]: {
        open: true,
        loading: false,
        events: Array.isArray(data?.events) ? data.events : [],
      },
    }));
  };
  const [previewAtt, setPreviewAtt] = useState<EmailAttachment | null>(null);
  const [detailsOpenForId, setDetailsOpenForId] = useState<string | null>(null);

  useEffect(() => {
    if (!detailsOpenForId) return;
    const handleOutside = (e: MouseEvent) => {
      const target = e.target as HTMLElement | null;
      if (target?.closest?.("[data-details-popover]")) return;
      setDetailsOpenForId(null);
    };
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setDetailsOpenForId(null);
    };
    document.addEventListener("mousedown", handleOutside);
    document.addEventListener("keydown", handleKey);
    return () => {
      document.removeEventListener("mousedown", handleOutside);
      document.removeEventListener("keydown", handleKey);
    };
  }, [detailsOpenForId]);

  const openShowOriginal = (targetMsg: EmailMessage) => {
    const uidMatch = targetMsg.id.startsWith("imap-")
      ? targetMsg.id.match(/-(\d+)$/)
      : null;
    const uid = uidMatch?.[1];
    if (!uid) return;
    const params = new URLSearchParams({
      folder: targetMsg.sourceFolder || targetMsg.folder || "INBOX",
      uid,
    });
    if (targetMsg.accountEmail) params.set("account", targetMsg.accountEmail);
    window.open(
      `/mail/original?${params.toString()}`,
      "_blank",
      "noopener,noreferrer"
    );
  };
  const [reactionsByMsg, setReactionsByMsg] = useState<Record<string, Record<string, number>>>({});

  // Inline Reply / Forward composer state
  const [composeMode, setComposeMode] = useState<"reply" | "forward" | null>(null);
  const [inlineTo, setInlineTo] = useState("");
  const [inlineCc, setInlineCc] = useState("");
  const [showCc, setShowCc] = useState(false);
  const [attachments, setAttachments] = useState<OutgoingAttachment[]>([]);
  const [sending, setSending] = useState(false);
  const [inlineError, setInlineError] = useState("");
  const [editingMsgId, setEditingMsgId] = useState<string | null>(null);
  const [editBodyText, setEditBodyText] = useState("");
  const [savingEdit, setSavingEdit] = useState(false);

  const replyFormRef = useRef<HTMLFormElement | null>(null);
  const editorRef = useRef<HTMLDivElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!composeMode) return;
    const id = setTimeout(() => {
      replyFormRef.current?.scrollIntoView({
        behavior: "smooth",
        block: "end",
      });
      editorRef.current?.focus();
    }, 60);
    return () => clearTimeout(id);
  }, [composeMode]);

  const isExpanded = (id: string) =>
    expandedIds[id] !== undefined ? expandedIds[id] : id === latestId;

  const toggleExpand = (id: string) => {
    setExpandedIds((prev) => ({
      ...prev,
      [id]: !isExpanded(id),
    }));
  };

  const toggleQuote = (id: string) => {
    setShownQuotes((prev) => ({
      ...prev,
      [id]: !prev[id],
    }));
  };

  const handleReact = async (msg: EmailMessage, emoji: string) => {
    setEmojiMenuForId(null);
    setReactionsByMsg((prev) => {
      const current = prev[msg.id] || {};
      const nextCount = (current[emoji] || 0) + 1;
      return {
        ...prev,
        [msg.id]: { ...current, [emoji]: nextCount },
      };
    });

    const target =
      msg.folder === "sent" ? msg.recipientEmail : msg.senderEmail;
    const subject = msg.subject.startsWith("Re:")
      ? msg.subject
      : `Re: ${msg.subject}`;
    try {
      await onSendReply({
        fromAccount: msg.accountEmail || email.accountEmail,
        to: target,
        subject,
        body: `${emoji} Reacted via OneBox\n\nOn ${msg.timestamp}, ${msg.senderName} <${msg.senderEmail}> wrote:\n> ${msg.snippet}`,
        html: `<p style="font-size:15px;">${emoji} <strong>Reacted via OneBox</strong></p><blockquote style="border-left:2px solid #d5d9d2;padding-left:10px;color:#5a655e;">${msg.snippet}</blockquote>`,
        attachments: [],
      });
    } catch {
      // Optimistic badge remains visible; error toast handled by parent if needed
    }
  };

  const openInlineComposer = (mode: "reply" | "forward") => {
    setInlineError("");
    setAttachments([]);
    setInlineCc("");
    setShowCc(false);

    if (mode === "reply") {
      const target =
        latestMsg.folder === "sent"
          ? latestMsg.recipientEmail
          : latestMsg.senderEmail;
      setInlineTo(target);
      setComposeMode("reply");
      setTimeout(() => {
        if (editorRef.current) {
          editorRef.current.innerText = "";
        }
      }, 0);
    } else {
      setInlineTo("");
      setComposeMode("forward");
      const fwdHeader = `\n\n---------- Forwarded message ---------\nFrom: ${latestMsg.senderName} <${latestMsg.senderEmail}>\nDate: ${latestMsg.timestamp}\nSubject: ${latestMsg.subject}\nTo: <${latestMsg.recipientEmail}>\n\n${latestMsg.body}`;
      setTimeout(() => {
        if (editorRef.current) {
          editorRef.current.innerText = fwdHeader;
        }
      }, 0);
    }
  };

  const applyFormat = (cmd: string) => {
    editorRef.current?.focus();
    document.execCommand(cmd, false);
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    if (files.length === 0) return;

    const existingSize = attachments.reduce((sum, a) => sum + a.sizeBytes, 0);
    const addedSize = files.reduce((sum, f) => sum + f.size, 0);
    if (existingSize + addedSize > MAX_TOTAL_BYTES) {
      setInlineError("Total attachment size cannot exceed 25 MB.");
      return;
    }

    const encoded = await Promise.all(
      files.map(
        (file) =>
          new Promise<OutgoingAttachment>((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = () => {
              const result = String(reader.result || "");
              const base64 = result.includes(",") ? result.split(",")[1] : result;
              resolve({
                filename: file.name,
                content: base64,
                contentType: file.type || "application/octet-stream",
                sizeBytes: file.size,
              });
            };
            reader.onerror = () => reject(new Error(`Failed to read ${file.name}`));
            reader.readAsDataURL(file);
          })
      )
    );

    setInlineError("");
    setAttachments((prev) => [...prev, ...encoded]);
    e.target.value = "";
  };

  const handleInlineSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setInlineError("");

    const text = (editorRef.current?.innerText || "").trim();
    const html = (editorRef.current?.innerHTML || "").trim();

    if (!inlineTo.trim()) {
      setInlineError("Recipient email is required.");
      return;
    }
    if (!text && attachments.length === 0) {
      setInlineError("Write a message or attach a file before sending.");
      return;
    }

    const subject =
      composeMode === "forward"
        ? latestMsg.subject.startsWith("Fwd:")
          ? latestMsg.subject
          : `Fwd: ${latestMsg.subject}`
        : latestMsg.subject.startsWith("Re:")
        ? latestMsg.subject
        : `Re: ${latestMsg.subject}`;

    setSending(true);
    try {
      await onSendReply({
        fromAccount: latestMsg.accountEmail || email.accountEmail,
        to: inlineTo.trim(),
        cc: inlineCc.trim() || undefined,
        subject,
        body: text,
        html,
        attachments,
      });
      setComposeMode(null);
      setAttachments([]);
    } catch (err) {
      setInlineError(err instanceof Error ? err.message : "Failed to send.");
    } finally {
      setSending(false);
    }
  };

  const displaySubject = email.subject.replace(/^(re:\s*)+/i, "") || email.subject;
  const [otpCopied, setOtpCopied] = useState(false);

  const detectedOtp = useMemo(() => {
    const plainBody = (latestMsg.body || latestMsg.snippet || "")
      .replace(/<[^>]+>/g, " ")
      .replace(/&nbsp;/gi, " ");
    const combined = `${latestMsg.subject || ""} ${plainBody}`;
    const hasOtpIntent =
      /\b(otp|one[- ]time|verification|verify|security\s+code|passcode|login\s+code|auth(?:entication)?\s+code|2fa|mfa|pin\s+code|confirmation\s+code|confirm\s+your)\b/i.test(
        combined
      );
    if (!hasOtpIntent) return null;

    const extractClean = (raw: string) => raw.replace(/[\s-]/g, "");
    const hasDigit = (s: string) => /\d/.test(s);

    // 1. Explicit code label: "security code: 974814", "OTP is 123456", "code: 123-456"
    const labeled = combined.match(
      /(?:security\s+code|verification\s+code|confirmation\s+code|login\s+code|passcode|otp|code|pin)\s*(?:is|:|-|–)?\s*([A-Z0-9]{4,8}|[0-9]{3}[-\s][0-9]{3})\b/i
    );
    if (labeled?.[1]) {
      const cleaned = extractClean(labeled[1]);
      if (hasDigit(cleaned) && cleaned.length >= 4 && cleaned.length <= 8) {
        return cleaned;
      }
    }

    // 2. Standalone code on its own line (e.g. Vercel / GitHub / Google emails)
    for (const line of plainBody.split(/\r?\n/)) {
      const m = line.trim().match(/^([0-9]{4,8}|[0-9]{3}[-\s][0-9]{3})$/);
      if (m?.[1]) {
        return extractClean(m[1]);
      }
    }

    // 3. Fallback 5-8 digit numeric token (avoids 4-digit years like 2026)
    const fallback = combined.match(/\b([0-9]{5,8})\b/);
    if (fallback?.[1]) return fallback[1];

    return null;
  }, [latestMsg.body, latestMsg.snippet, latestMsg.subject]);

  return (
    <motion.div
      key={email.id}
      variants={paneVariants}
      initial="initial"
      animate="animate"
      exit="exit"
      className="relative flex flex-col h-full bg-white/90 backdrop-blur-xl rounded-3xl border border-[#e5e7e2]/90 shadow-[0_8px_32px_rgba(24,28,26,0.05)] overflow-hidden"
    >
      {/* Spatial Top Action Bar */}
      <div className="h-14 px-4 flex items-center justify-between border-b border-[#e5e7e2]/70 bg-white/70 backdrop-blur-md shrink-0">
        <div className="flex items-center gap-1">
          {!isSplitPane && (
            <Tooltip content="Back to list" side="bottom">
              <motion.button
                {...hoverScaleProps}
                onClick={onBack}
                className="p-2 rounded-full hover:bg-[#f2f3ef] text-[#2a7de1] cursor-pointer"
              >
                <ArrowLeft className="w-4 h-4" />
              </motion.button>
            </Tooltip>
          )}
          <Tooltip content="Archive" side="bottom">
            <motion.button
              {...hoverScaleProps}
              onClick={() => onArchive(latestMsg.id)}
              className="p-2 rounded-full hover:bg-[#f2f3ef] text-[#046638] cursor-pointer"
            >
              <Archive className="w-4 h-4" />
            </motion.button>
          </Tooltip>
          <Tooltip content="Delete" side="bottom">
            <motion.button
              {...hoverScaleProps}
              onClick={() => onDelete(latestMsg.id)}
              className="p-2 rounded-full hover:bg-[#f2f3ef] text-[#4a007e] cursor-pointer"
            >
              <Trash2 className="w-4 h-4" />
            </motion.button>
          </Tooltip>
          <Tooltip content="Mark as unread" side="bottom">
            <motion.button
              {...hoverScaleProps}
              onClick={() => onMarkUnread(latestMsg.id)}
              className="p-2 rounded-full hover:bg-[#f2f3ef] text-[#2a7de1] cursor-pointer"
            >
              <Mail className="w-4 h-4" />
            </motion.button>
          </Tooltip>
          {onTogglePin && (
            <Tooltip content={latestMsg.isPinned ? "Unpin" : "Pin to top"} side="bottom">
              <motion.button
                {...hoverScaleProps}
                onClick={() => onTogglePin(latestMsg.id)}
                className={`p-2 rounded-full hover:bg-[#f2f3ef] cursor-pointer ${
                  latestMsg.isPinned ? "text-[#2a7de1] bg-[#2a7de1]/10" : "text-[#5a655e]"
                }`}
              >
                <Pin className="w-4 h-4" />
              </motion.button>
            </Tooltip>
          )}
          {onToggleMute && (
            <Tooltip content={latestMsg.isMuted ? "Unmute thread" : "Mute conversation"} side="bottom">
              <motion.button
                {...hoverScaleProps}
                onClick={() => onToggleMute(latestMsg.id)}
                className={`p-2 rounded-full hover:bg-[#f2f3ef] cursor-pointer ${
                  latestMsg.isMuted ? "text-[#4a007e] bg-[#4a007e]/10" : "text-[#5a655e]"
                }`}
              >
                <VolumeX className="w-4 h-4" />
              </motion.button>
            </Tooltip>
          )}
          <Tooltip content="Print email" side="bottom">
            <motion.button
              {...hoverScaleProps}
              onClick={() => {
                const win = window.open("", "_blank", "width=840,height=700");
                if (!win) return;
                win.document.write(
                  `<html><head><title>${latestMsg.subject}</title><style>body{font-family:Arial,sans-serif;padding:24px;color:#181c1a;}h2{margin:0 0 8px;} .meta{color:#5a655e;font-size:13px;margin-bottom:18px;border-bottom:1px solid #e5e7e2;padding-bottom:12px;}</style></head><body><h2>${latestMsg.subject}</h2><div class="meta"><strong>From:</strong> ${latestMsg.senderName} &lt;${latestMsg.senderEmail}&gt;<br/><strong>To:</strong> ${latestMsg.recipientEmail}<br/><strong>Date:</strong> ${latestMsg.timestamp}</div>${latestMsg.bodyHtml || `<pre style="white-space:pre-wrap;font-family:inherit;">${latestMsg.body}</pre>`}</body></html>`
                );
                win.document.close();
                win.focus();
                setTimeout(() => win.print(), 300);
              }}
              className="p-2 rounded-full hover:bg-[#f2f3ef] text-[#5a655e] cursor-pointer"
            >
              <Printer className="w-4 h-4" />
            </motion.button>
          </Tooltip>
          {onToggleMessageLabel && labels.length > 0 && (
            <div className="relative">
              <Tooltip content="Labels" side="bottom">
                <motion.button
                  {...hoverScaleProps}
                  onClick={() => setLabelMenuOpen((v) => !v)}
                  className="p-2 rounded-full hover:bg-[#f2f3ef] text-[#181c1a] cursor-pointer"
                >
                  <Tag className="w-4 h-4" />
                </motion.button>
              </Tooltip>
              {labelMenuOpen && (
                <div className="absolute left-0 top-10 z-40 w-52 bg-white rounded-2xl shadow-xl border border-[#e5e7e2] py-1.5">
                  <div className="px-3 py-1 text-[11px] font-medium text-[#5a655e] border-b border-[#e5e7e2]/70">
                    Label as:
                  </div>
                  <div className="max-h-56 overflow-y-auto py-1">
                    {labels.map((lbl) => {
                      const hasLabel = email.labels.includes(lbl.id);
                      return (
                        <button
                          key={lbl.id}
                          type="button"
                          onClick={() => onToggleMessageLabel(email.id, lbl.id)}
                          className="w-full px-3 py-1.5 flex items-center justify-between text-xs text-[#181c1a] hover:bg-[#f2f3ef] cursor-pointer"
                        >
                          <span className="flex items-center gap-2 truncate">
                            <span
                              className="w-2.5 h-2.5 rounded-full shrink-0"
                              style={{ backgroundColor: lbl.color }}
                            />
                            <span className="truncate">{lbl.name}</span>
                          </span>
                          {hasLabel && (
                            <Check className="w-3.5 h-3.5 text-[#2a7de1] shrink-0" />
                          )}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>

        <Tooltip content={latestMsg.isStarred ? "Unstar" : "Star"} side="bottom">
          <motion.button
            {...hoverScaleProps}
            onClick={() => onToggleStar(latestMsg.id)}
            className="p-2 rounded-full hover:bg-[#f2f3ef] cursor-pointer"
          >
            <Star
              className={`w-4 h-4 ${
                latestMsg.isStarred
                  ? "fill-[#4a007e] text-[#4a007e]"
                  : "text-[#5a655e]"
              }`}
            />
          </motion.button>
        </Tooltip>
      </div>

      {/* Scrollable Conversation Thread */}
      <div className="flex-1 overflow-y-auto p-5 sm:p-7 space-y-4">
        {/* Subject + Folder Pill + Labels */}
        <div className="flex flex-wrap items-center gap-2.5 pb-1">
          <h1 className="text-[20px] sm:text-[22px] font-medium text-[#181c1a] leading-snug">
            {displaySubject}
          </h1>
          <span className="px-2.5 py-0.5 rounded-lg text-[11px] font-medium bg-[#f2f3ef] text-[#5a655e] capitalize">
            {email.folder}
          </span>
          {email.labels.map((lblId) => {
            const lbl = labels.find((b) => b.id === lblId);
            if (!lbl) return null;
            return (
              <span
                key={lbl.id}
                className={`px-2 py-0.5 rounded-md text-xs font-medium ${lbl.bgColor} ${lbl.textColor}`}
              >
                {lbl.name}
              </span>
            );
          })}
        </div>

        {/* OneBox Group Mail Banner */}
        {(() => {
          const groupMsg =
            messages.find((m) => m.groupName) ||
            (email.groupName ? email : null);
          if (!groupMsg?.groupName) return null;
          const matchedGroup = groups.find(
            (g) =>
              (groupMsg.groupId && g.id === groupMsg.groupId) ||
              g.name.toLowerCase() === groupMsg.groupName?.toLowerCase()
          );
          const resolvedGroupName = matchedGroup?.name || groupMsg.groupName;
          const resolvedMemberCount =
            matchedGroup?.members?.length ?? groupMsg.groupMemberCount;
          const groupInitials = resolvedGroupName
            .split(/\s+/)
            .filter(Boolean)
            .slice(0, 2)
            .map((w) => w[0]?.toUpperCase() || "")
            .join("");
          const senderEmailShown =
            groupMsg.groupSenderEmail || groupMsg.senderEmail;
          const senderDisplayName =
            groupMsg.senderName &&
            groupMsg.senderName.toLowerCase() !== senderEmailShown.toLowerCase()
              ? groupMsg.senderName
              : senderEmailShown.split("@")[0];
          const senderInitial = (
            senderDisplayName[0] ||
            senderEmailShown[0] ||
            "?"
          ).toUpperCase();
          return (
            <>
              <div className="rounded-2xl border border-[#2a7de1]/20 bg-[#2a7de1]/[0.05] px-4 py-3 flex items-center justify-between gap-3">
                <button
                  type="button"
                  onClick={() => {
                    setConfirmExitGroup(false);
                    setGroupInfoOpen(true);
                  }}
                  className="flex items-center gap-3 min-w-0 text-left cursor-pointer group"
                >
                  {matchedGroup?.imageUrl ? (
                    /* eslint-disable-next-line @next/next/no-img-element */
                    <img
                      src={matchedGroup.imageUrl}
                      alt={resolvedGroupName}
                      className="w-10 h-10 rounded-xl object-cover border border-[#2a7de1]/25 shrink-0"
                    />
                  ) : (
                    <span className="w-10 h-10 rounded-xl bg-[#2a7de1]/12 text-[#2a7de1] border border-[#2a7de1]/20 flex items-center justify-center text-xs font-bold shrink-0">
                      {groupInitials || <Users className="w-4 h-4" />}
                    </span>
                  )}
                  <div className="min-w-0 space-y-0.5">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-sm font-bold text-[#181c1a] group-hover:text-[#2a7de1] transition-colors truncate">
                        {resolvedGroupName}
                      </span>
                      {typeof resolvedMemberCount === "number" &&
                        resolvedMemberCount > 0 && (
                          <span className="text-[10px] px-2 py-0.5 rounded-full bg-white border border-[#2a7de1]/20 text-[#2a7de1] font-semibold">
                            {resolvedMemberCount} members
                          </span>
                        )}
                    </div>
                    <div className="flex items-center gap-1.5 text-[11px] text-[#5a655e] min-w-0">
                      {groupMsg.senderAvatarUrl ? (
                        /* eslint-disable-next-line @next/next/no-img-element */
                        <img
                          src={groupMsg.senderAvatarUrl}
                          alt={senderDisplayName}
                          className="w-4 h-4 rounded-full object-cover shrink-0"
                        />
                      ) : (
                        <span className="w-4 h-4 rounded-full bg-[#2a7de1] text-white text-[9px] font-bold flex items-center justify-center shrink-0">
                          {senderInitial}
                        </span>
                      )}
                      <span className="truncate">
                        Sent by{" "}
                        <span className="font-semibold text-[#181c1a]">
                          {senderDisplayName}
                        </span>{" "}
                        <span className="text-[#5a655e]">
                          ({senderEmailShown})
                        </span>
                      </span>
                    </div>
                  </div>
                </button>

                <Tooltip content="Group info & members" side="left">
                  <button
                    type="button"
                    onClick={() => {
                      setConfirmExitGroup(false);
                      setGroupInfoOpen(true);
                    }}
                    aria-label="Group info"
                    className="w-9 h-9 rounded-full bg-white border border-[#e5e7e2] hover:border-[#2a7de1]/40 hover:bg-[#2a7de1]/10 text-[#2a7de1] flex items-center justify-center transition-colors cursor-pointer shrink-0 shadow-2xs"
                  >
                    <Info className="w-4 h-4" />
                  </button>
                </Tooltip>
              </div>

              {/* WhatsApp-style Group Info inside Inbox Pane */}
              {groupInfoOpen && (
                  <div className="absolute inset-0 z-30 bg-[#f8f8f6] flex flex-col">
                    {/* Full-Screen Header */}
                    <div className="px-4 sm:px-6 py-3.5 bg-white border-b border-[#e5e7e2] flex items-center justify-between shrink-0">
                      <div className="flex items-center gap-3">
                        <button
                          type="button"
                          onClick={() => setGroupInfoOpen(false)}
                          className="p-2 rounded-full hover:bg-[#f2f3ef] text-[#181c1a] cursor-pointer"
                          aria-label="Back"
                        >
                          <ArrowLeft className="w-4 h-4" />
                        </button>
                        <h3 className="text-base font-bold text-[#181c1a]">
                          Group info
                        </h3>
                      </div>
                      <button
                        type="button"
                        onClick={() => setGroupInfoOpen(false)}
                        className="p-2 rounded-full hover:bg-[#f2f3ef] text-[#5a655e] cursor-pointer"
                        aria-label="Close group info"
                      >
                        <X className="w-4 h-4" />
                      </button>
                    </div>

                    <div className="flex-1 overflow-y-auto">
                      <div className="max-w-2xl w-full mx-auto p-4 sm:p-6 space-y-4">
                      {/* Profile + Name Card */}
                      <div className="bg-white rounded-2xl border border-[#e5e7e2] p-5 flex flex-col items-center text-center">
                        {matchedGroup?.imageUrl ? (
                          /* eslint-disable-next-line @next/next/no-img-element */
                          <img
                            src={matchedGroup.imageUrl}
                            alt={resolvedGroupName}
                            className="w-20 h-20 rounded-2xl object-cover border border-[#e5e7e2] shadow-sm mb-3"
                          />
                        ) : (
                          <div className="w-20 h-20 rounded-2xl bg-[#2a7de1]/12 text-[#2a7de1] border border-[#2a7de1]/20 flex items-center justify-center text-2xl font-bold mb-3">
                            {groupInitials || <Users className="w-8 h-8" />}
                          </div>
                        )}
                        <h4 className="text-base font-bold text-[#181c1a]">
                          {resolvedGroupName}
                        </h4>
                        <p className="text-xs text-[#5a655e] mt-0.5">
                          Group •{" "}
                          {typeof resolvedMemberCount === "number" &&
                          resolvedMemberCount > 0
                            ? `${resolvedMemberCount} member${resolvedMemberCount === 1 ? "" : "s"}`
                            : "Group Mail"}
                        </p>
                      </div>

                      {/* Description Card (if present) */}
                      {matchedGroup?.description?.trim() && (
                        <div className="bg-white rounded-2xl border border-[#e5e7e2] px-4 py-3">
                          <p className="text-[11px] font-semibold uppercase tracking-wider text-[#5a655e] mb-1">
                            Description
                          </p>
                          <p className="text-xs text-[#181c1a] leading-relaxed whitespace-pre-wrap">
                            {matchedGroup.description}
                          </p>
                        </div>
                      )}

                      {/* Members & Admins Card */}
                      <div className="bg-white rounded-2xl border border-[#e5e7e2] overflow-hidden">
                        <div className="px-4 py-2.5 border-b border-[#f2f3ef] flex items-center justify-between">
                          <span className="text-xs font-semibold text-[#5a655e]">
                            {matchedGroup
                              ? `${matchedGroup.members.length} member${matchedGroup.members.length === 1 ? "" : "s"}`
                              : "Members"}
                          </span>
                        </div>
                        {matchedGroup ? (
                          <div className="divide-y divide-[#f2f3ef]">
                            {(matchedGroup.memberDetails &&
                            matchedGroup.memberDetails.length > 0
                              ? matchedGroup.memberDetails
                              : matchedGroup.members.map((em) => ({
                                  email: em,
                                  role:
                                    matchedGroup.createdBy?.toLowerCase() ===
                                    em.toLowerCase()
                                      ? ("admin" as const)
                                      : ("member" as const),
                                }))
                            ).map((member) => {
                              const isSelf =
                                currentUserEmail &&
                                member.email.toLowerCase() ===
                                  currentUserEmail.toLowerCase();
                              const isAdmin =
                                member.role === "admin" ||
                                matchedGroup.createdBy?.toLowerCase() ===
                                  member.email.toLowerCase();
                              const mInitial = (
                                member.email[0] || "?"
                              ).toUpperCase();
                              return (
                                <div
                                  key={member.email}
                                  className="px-4 py-2.5 flex items-center justify-between gap-2"
                                >
                                  <div className="flex items-center gap-2.5 min-w-0">
                                    <span className="w-8 h-8 rounded-full bg-[#2a7de1]/12 text-[#2a7de1] text-xs font-bold flex items-center justify-center shrink-0">
                                      {mInitial}
                                    </span>
                                    <div className="min-w-0">
                                      <p className="text-xs font-medium text-[#181c1a] truncate">
                                        {member.email}
                                        {isSelf && (
                                          <span className="ml-1.5 text-[10px] text-[#5a655e] font-normal">
                                            (You)
                                          </span>
                                        )}
                                      </p>
                                    </div>
                                  </div>
                                  <div className="flex items-center gap-2 shrink-0">
                                    {isAdmin && (
                                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#046638]/10 text-[#046638] text-[10px] font-semibold">
                                        <Shield className="w-2.5 h-2.5" />
                                        Admin
                                      </span>
                                    )}
                                    {matchedGroup.isAdmin &&
                                      onUpdateGroupRole &&
                                      !isSelf &&
                                      matchedGroup.createdBy?.toLowerCase() !==
                                        member.email.toLowerCase() && (
                                        <button
                                          type="button"
                                          disabled={updatingRoleEmail === member.email}
                                          onClick={async () => {
                                            setUpdatingRoleEmail(member.email);
                                            try {
                                              await onUpdateGroupRole(
                                                matchedGroup.id,
                                                member.email,
                                                isAdmin ? "member" : "admin"
                                              );
                                            } finally {
                                              setUpdatingRoleEmail(null);
                                            }
                                          }}
                                          className="px-2.5 py-1 rounded-full text-[10px] font-semibold border border-[#e5e7e2] bg-white hover:bg-[#f2f3ef] text-[#2a7de1] cursor-pointer disabled:opacity-50"
                                        >
                                          {updatingRoleEmail === member.email
                                            ? "Saving..."
                                            : isAdmin
                                            ? "Remove admin"
                                            : "Make admin"}
                                        </button>
                                      )}
                                  </div>
                                </div>
                              );
                            })}
                          </div>
                        ) : (
                          <div className="px-4 py-3 text-xs text-[#5a655e]">
                            Sent by{" "}
                            <span className="font-semibold text-[#181c1a]">
                              {senderEmailShown}
                            </span>
                          </div>
                        )}
                      </div>

                      {/* Exit Group & Delete Group Actions */}
                      {matchedGroup && (onLeaveGroup || (matchedGroup.isAdmin && onDeleteGroup)) && (() => {
                        const memberRows =
                          matchedGroup.memberDetails &&
                          matchedGroup.memberDetails.length > 0
                            ? matchedGroup.memberDetails
                            : matchedGroup.members.map((em) => ({
                                email: em,
                                role:
                                  matchedGroup.createdBy?.toLowerCase() ===
                                  em.toLowerCase()
                                    ? ("admin" as const)
                                    : ("member" as const),
                              }));
                        const adminCount = memberRows.filter(
                          (m) =>
                            m.role === "admin" ||
                            matchedGroup.createdBy?.toLowerCase() ===
                              m.email.toLowerCase()
                        ).length;
                        const isSoleAdminWithOthers =
                          Boolean(matchedGroup.isAdmin) &&
                          adminCount <= 1 &&
                          memberRows.length > 1;

                        return (
                          <div className="bg-white rounded-2xl border border-[#e5e7e2] overflow-hidden divide-y divide-[#f2f3ef]">
                            {onLeaveGroup && (
                              <div>
                                {isSoleAdminWithOthers ? (
                                  <div className="px-4 py-3 space-y-1">
                                    <div className="flex items-center gap-2 text-xs font-semibold text-[#5a655e]">
                                      <LogOut className="w-4 h-4 text-[#5a655e]" />
                                      <span>Exit group</span>
                                    </div>
                                    <p className="text-[11px] text-amber-700 leading-relaxed">
                                      You are the only admin. Make another member an admin above before exiting, or delete the group below.
                                    </p>
                                  </div>
                                ) : !confirmExitGroup ? (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setConfirmDeleteGroup(false);
                                      setConfirmExitGroup(true);
                                    }}
                                    className="w-full px-4 py-3 flex items-center gap-2.5 text-xs font-semibold text-rose-600 hover:bg-rose-50/70 transition-colors cursor-pointer"
                                  >
                                    <LogOut className="w-4 h-4" />
                                    <span>Exit group</span>
                                  </button>
                                ) : (
                                  <div className="px-4 py-3 flex items-center justify-between gap-2 bg-rose-50/60">
                                    <span className="text-xs font-medium text-rose-700">
                                      Exit &ldquo;{resolvedGroupName}&rdquo;?
                                    </span>
                                    <div className="flex items-center gap-2">
                                      <button
                                        type="button"
                                        disabled={leavingGroup}
                                        onClick={() => setConfirmExitGroup(false)}
                                        className="px-3 py-1 rounded-full text-xs font-medium bg-white border border-[#e5e7e2] text-[#181c1a] hover:bg-[#f2f3ef] cursor-pointer"
                                      >
                                        Cancel
                                      </button>
                                      <button
                                        type="button"
                                        disabled={leavingGroup}
                                        onClick={async () => {
                                          setLeavingGroup(true);
                                          try {
                                            await onLeaveGroup(matchedGroup.id);
                                            setGroupInfoOpen(false);
                                            setConfirmExitGroup(false);
                                          } finally {
                                            setLeavingGroup(false);
                                          }
                                        }}
                                        className="px-3 py-1 rounded-full text-xs font-semibold bg-rose-600 hover:bg-rose-700 text-white cursor-pointer disabled:opacity-60"
                                      >
                                        {leavingGroup ? "Exiting..." : "Exit"}
                                      </button>
                                    </div>
                                  </div>
                                )}
                              </div>
                            )}

                            {matchedGroup.isAdmin && onDeleteGroup && (
                              <div>
                                {!confirmDeleteGroup ? (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setConfirmExitGroup(false);
                                      setConfirmDeleteGroup(true);
                                    }}
                                    className="w-full px-4 py-3 flex items-center gap-2.5 text-xs font-semibold text-rose-600 hover:bg-rose-50/70 transition-colors cursor-pointer"
                                  >
                                    <Trash2 className="w-4 h-4" />
                                    <span>Delete group for everyone</span>
                                  </button>
                                ) : (
                                  <div className="px-4 py-3 flex items-center justify-between gap-2 bg-rose-50/60">
                                    <span className="text-xs font-medium text-rose-700">
                                      Delete &ldquo;{resolvedGroupName}&rdquo; and remove all members?
                                    </span>
                                    <div className="flex items-center gap-2 shrink-0">
                                      <button
                                        type="button"
                                        disabled={deletingGroup}
                                        onClick={() => setConfirmDeleteGroup(false)}
                                        className="px-3 py-1 rounded-full text-xs font-medium bg-white border border-[#e5e7e2] text-[#181c1a] hover:bg-[#f2f3ef] cursor-pointer"
                                      >
                                        Cancel
                                      </button>
                                      <button
                                        type="button"
                                        disabled={deletingGroup}
                                        onClick={async () => {
                                          setDeletingGroup(true);
                                          try {
                                            await onDeleteGroup(matchedGroup.id);
                                            setGroupInfoOpen(false);
                                            setConfirmDeleteGroup(false);
                                          } finally {
                                            setDeletingGroup(false);
                                          }
                                        }}
                                        className="px-3 py-1 rounded-full text-xs font-semibold bg-rose-600 hover:bg-rose-700 text-white cursor-pointer disabled:opacity-60"
                                      >
                                        {deletingGroup ? "Deleting..." : "Delete"}
                                      </button>
                                    </div>
                                  </div>
                                )}
                              </div>
                            )}
                          </div>
                        );
                      })()}
                      </div>
                    </div>
                  </div>
                )}
            </>
          );
        })()}

        {/* OneBox Smart Verification Code Card */}
        {detectedOtp && (
          <div className="rounded-2xl border border-[#2a7de1]/20 bg-gradient-to-r from-[#2a7de1]/[0.06] via-[#f8f8f6] to-[#046638]/[0.05] px-4 py-3.5 flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-3 min-w-0">
              <div className="flex items-center gap-2">
                <span className="w-8 h-8 rounded-xl bg-[#2a7de1]/12 text-[#2a7de1] flex items-center justify-center shrink-0">
                  <KeyRound className="w-4 h-4" />
                </span>
                <div>
                  <p className="text-[11px] font-semibold uppercase tracking-wider text-[#2a7de1]">
                    Verification Code
                  </p>
                  <p className="text-[11px] text-[#5a655e]">
                    Detected from this email
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-1.5" aria-label={`Code ${detectedOtp}`}>
                {detectedOtp.split("").map((ch, idx) => (
                  <span
                    key={`${idx}-${ch}`}
                    className="w-8 h-9 rounded-xl bg-white border border-[#e5e7e2] shadow-2xs flex items-center justify-center font-mono text-base font-bold text-[#181c1a]"
                  >
                    {ch}
                  </span>
                ))}
              </div>
            </div>

            <button
              type="button"
              onClick={async () => {
                try {
                  await navigator.clipboard.writeText(detectedOtp);
                  setOtpCopied(true);
                  setTimeout(() => setOtpCopied(false), 2000);
                } catch {
                  // ignore clipboard restrictions
                }
              }}
              className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-full text-xs font-semibold transition-all cursor-pointer shrink-0 ${
                otpCopied
                  ? "bg-[#046638] text-white shadow-xs"
                  : "bg-[#2a7de1] hover:bg-[#1e64c2] text-white shadow-xs"
              }`}
            >
              {otpCopied ? (
                <>
                  <Check className="w-3.5 h-3.5" />
                  <span>Copied!</span>
                </>
              ) : (
                <>
                  <Copy className="w-3.5 h-3.5" />
                  <span>Copy code</span>
                </>
              )}
            </button>
          </div>
        )}

        {/* Thread Messages */}
        <div className="space-y-3">
          {messages.map((msg) => {
            const expanded = isExpanded(msg.id);
            const { main, quoted } = splitQuotedBody(msg.body);
            const quoteOpen = Boolean(shownQuotes[msg.id]);
            const sec = msg.securityStatus;
            const isVerified =
              sec && sec.spf === "PASS" && sec.dkim === "PASS" && sec.dmarc === "PASS";
            const isMe = msg.folder === "sent";

            if (!expanded) {
              return (
                <div
                  key={msg.id}
                  onClick={() => toggleExpand(msg.id)}
                  className="flex items-center justify-between gap-3 px-4 py-3 rounded-2xl bg-[#f8f8f6]/90 border border-[#e5e7e2]/80 hover:bg-white hover:border-[#2a7de1]/25 cursor-pointer transition-colors"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <div
                      className={`w-9 h-9 rounded-full text-white flex items-center justify-center text-xs font-semibold shrink-0 overflow-hidden ${
                        isMe ? "bg-[#046638]" : "bg-[#2a7de1]"
                      }`}
                    >
                      {msg.senderAvatarUrl ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          src={msg.senderAvatarUrl}
                          alt={msg.senderName || msg.senderEmail}
                          referrerPolicy="no-referrer"
                          className="w-full h-full object-cover"
                        />
                      ) : (
                        getInitials(msg.senderName || msg.senderEmail)
                      )}
                    </div>
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-[#181c1a] truncate">
                        {msg.senderName || msg.senderEmail}
                      </p>
                      <p className="text-xs text-[#5a655e] truncate">
                        {cleanSnippetPreview(main || msg.snippet)}
                      </p>
                    </div>
                  </div>
                  <div
                    className="flex items-center gap-2 shrink-0"
                    onClick={(e) => e.stopPropagation()}
                  >
                    <span className="text-xs text-[#5a655e] whitespace-nowrap">
                      {msg.timestamp}
                    </span>
                    <Tooltip content={msg.isStarred ? "Unstar" : "Star"} side="top">
                      <button
                        type="button"
                        onClick={() => onToggleStar(msg.id)}
                        className="p-1 rounded-full hover:bg-[#e5e7e2]/70 cursor-pointer"
                      >
                        <Star
                          className={`w-3.5 h-3.5 ${
                            msg.isStarred
                              ? "fill-[#4a007e] text-[#4a007e]"
                              : "text-[#5a655e]/60"
                          }`}
                        />
                      </button>
                    </Tooltip>
                  </div>
                </div>
              );
            }

            return (
              <div
                key={msg.id}
                className="rounded-2xl bg-white border border-[#e5e7e2]/90 shadow-xs p-4 sm:p-5"
              >
                {/* Sender Row */}
                <div
                  onClick={() => messages.length > 1 && toggleExpand(msg.id)}
                  className={`flex flex-wrap items-start justify-between gap-3 pb-4 border-b border-[#f2f3ef] ${
                    messages.length > 1 ? "cursor-pointer" : ""
                  }`}
                >
                  <div className="flex items-start gap-3">
                    <div
                      className={`w-10 h-10 rounded-full text-white flex items-center justify-center text-sm font-semibold shrink-0 overflow-hidden ${
                        isMe ? "bg-[#046638]" : "bg-[#2a7de1]"
                      }`}
                    >
                      {msg.senderAvatarUrl ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          src={msg.senderAvatarUrl}
                          alt={msg.senderName || msg.senderEmail}
                          referrerPolicy="no-referrer"
                          className="w-full h-full object-cover"
                        />
                      ) : (
                        getInitials(msg.senderName || msg.senderEmail)
                      )}
                    </div>
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-sm font-semibold text-[#181c1a]">
                          {msg.senderName}
                        </span>
                        <span className="text-xs text-[#5a655e]">
                          &lt;{msg.senderEmail}&gt;
                        </span>
                        {msg.senderCompany && (
                          <span className="text-[11px] px-2 py-0.5 rounded-full bg-[#f2f3ef] text-[#4a007e] font-medium">
                            {msg.senderCompany}
                          </span>
                        )}
                        {!isMe && isSafeSender && (
                          <span className="text-[11px] px-2 py-0.5 rounded-full bg-[#046638]/10 text-[#046638] font-semibold">
                            Safe Sender
                          </span>
                        )}
                        {!isMe && !isSafeSender && onTrustSender && msg.senderEmail && (
                          <button
                            type="button"
                            onClick={() => onTrustSender(msg.senderEmail)}
                            className="text-[11px] px-2 py-0.5 rounded-full border border-[#e5e7e2] hover:border-[#046638]/40 text-[#5a655e] hover:text-[#046638] font-medium cursor-pointer"
                          >
                            Trust sender
                          </button>
                        )}
                      </div>
                      <div
                        data-details-popover
                        className="relative mt-0.5 inline-block"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <button
                          type="button"
                          onClick={() =>
                            setDetailsOpenForId((prev) =>
                              prev === msg.id ? null : msg.id
                            )
                          }
                          className="inline-flex items-center gap-1 text-xs text-[#5a655e] hover:text-[#181c1a] rounded px-1 -ml-1 py-0.5 hover:bg-[#f2f3ef] cursor-pointer transition-colors"
                          title="Show details"
                        >
                          <span>
                            to {msg.recipientName || msg.recipientEmail}
                            {msg.cc && msg.cc.length > 0
                              ? ` • cc ${msg.cc.join(", ")}`
                              : ""}
                          </span>
                          <ChevronDown className="w-3.5 h-3.5 shrink-0" />
                        </button>

                        {detailsOpenForId === msg.id && (
                          <div className="absolute left-0 top-full mt-1 z-40 w-[min(28rem,calc(100vw-3rem))] rounded-xl bg-white border border-[#e5e7e2] shadow-xl p-3.5 text-xs text-[#181c1a]">
                            <table className="w-full">
                              <tbody className="align-top">
                                <tr>
                                  <td className="w-20 pr-3 py-1 text-right text-[#5a655e] whitespace-nowrap">
                                    from:
                                  </td>
                                  <td className="py-1 break-all">
                                    <span className="font-semibold">
                                      {msg.senderName}
                                    </span>{" "}
                                    {msg.senderEmail && (
                                      <span className="text-[#5a655e]">
                                        &lt;{msg.senderEmail}&gt;
                                      </span>
                                    )}
                                  </td>
                                </tr>
                                <tr>
                                  <td className="pr-3 py-1 text-right text-[#5a655e] whitespace-nowrap">
                                    to:
                                  </td>
                                  <td className="py-1 break-all">
                                    {msg.recipientEmail}
                                  </td>
                                </tr>
                                {msg.cc && msg.cc.length > 0 && (
                                  <tr>
                                    <td className="pr-3 py-1 text-right text-[#5a655e] whitespace-nowrap">
                                      cc:
                                    </td>
                                    <td className="py-1 break-all">
                                      {msg.cc.join(", ")}
                                    </td>
                                  </tr>
                                )}
                                <tr>
                                  <td className="pr-3 py-1 text-right text-[#5a655e] whitespace-nowrap">
                                    date:
                                  </td>
                                  <td className="py-1">{msg.timestamp}</td>
                                </tr>
                                <tr>
                                  <td className="pr-3 py-1 text-right text-[#5a655e] whitespace-nowrap">
                                    subject:
                                  </td>
                                  <td className="py-1 break-words">
                                    {msg.subject}
                                  </td>
                                </tr>
                                {msg.senderEmail?.includes("@") && (
                                  <tr>
                                    <td className="pr-3 py-1 text-right text-[#5a655e] whitespace-nowrap">
                                      mailed-by:
                                    </td>
                                    <td className="py-1 break-all">
                                      {msg.senderEmail.split("@")[1]}
                                    </td>
                                  </tr>
                                )}
                                {sec && (
                                  <tr>
                                    <td className="pr-3 py-1 text-right text-[#5a655e] whitespace-nowrap">
                                      security:
                                    </td>
                                    <td className="py-1 text-[#046638] font-medium">
                                      SPF: {sec.spf} · DKIM: {sec.dkim} · DMARC:{" "}
                                      {sec.dmarc}
                                      {sec.tls ? " · Standard encryption (TLS)" : ""}
                                    </td>
                                  </tr>
                                )}
                              </tbody>
                            </table>
                          </div>
                        )}
                      </div>
                    </div>
                  </div>

                  <div
                    className="flex flex-col items-end gap-1.5 shrink-0"
                    onClick={(e) => e.stopPropagation()}
                  >
                    <div className="flex items-center gap-1.5">
                      <span className="text-xs text-[#5a655e] whitespace-nowrap mr-1">
                        {msg.timestamp}
                      </span>
                      {(isMe || msg.folder === "sent") && (
                        <span
                          title={
                            msg.deliveryStatus === "bounced"
                              ? `Bounced${msg.bounceReason ? `: ${msg.bounceReason}` : ""}`
                              : msg.deliveryStatus === "failed"
                              ? `Failed${msg.bounceReason ? `: ${msg.bounceReason}` : ""}`
                              : msg.deliveryStatus === "deferred"
                              ? "Deferred — temporary delivery delay"
                              : msg.deliveryStatus === "read_receipt"
                              ? `Read Receipt Received${msg.mdnReceivedAt ? ` at ${new Date(msg.mdnReceivedAt).toLocaleString()}` : ""}`
                              : msg.deliveryStatus === "clicked"
                              ? `Clicked (${msg.clickCount || 1}x)`
                              : msg.deliveryStatus === "opened" || msg.deliveryStatus === "read"
                              ? `Opened — tracking pixel detected${msg.readAt ? ` at ${new Date(msg.readAt).toLocaleString()}` : ""}`
                              : msg.deliveryStatus === "delivered"
                              ? "Delivered — remote server acceptance confirmed"
                              : "Sent"
                          }
                          className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold mr-1 ${
                            msg.deliveryStatus === "bounced" || msg.deliveryStatus === "failed"
                              ? "bg-[#fef3f2] text-[#b42318]"
                              : msg.deliveryStatus === "deferred"
                              ? "bg-amber-50 text-amber-700"
                              : msg.deliveryStatus === "read_receipt"
                              ? "bg-[#046638]/10 text-[#046638]"
                              : msg.deliveryStatus === "opened" ||
                                msg.deliveryStatus === "read" ||
                                msg.deliveryStatus === "clicked"
                              ? "bg-[#2a7de1]/10 text-[#2a7de1]"
                              : "bg-[#f2f3ef] text-[#5a655e]"
                          }`}
                        >
                          <span>
                            {msg.deliveryStatus === "bounced" || msg.deliveryStatus === "failed"
                              ? "!"
                              : msg.deliveryStatus === "deferred"
                              ? "◷"
                              : !msg.deliveryStatus || msg.deliveryStatus === "sent"
                              ? "✓"
                              : "✓✓"}
                          </span>
                          <span>
                            {msg.deliveryStatus === "bounced"
                              ? "Bounced"
                              : msg.deliveryStatus === "failed"
                              ? "Failed"
                              : msg.deliveryStatus === "deferred"
                              ? "Deferred"
                              : msg.deliveryStatus === "read_receipt"
                              ? "Read Receipt"
                              : msg.deliveryStatus === "clicked"
                              ? "Clicked"
                              : msg.deliveryStatus === "opened" || msg.deliveryStatus === "read"
                              ? "Opened"
                              : msg.deliveryStatus === "delivered"
                              ? "Delivered"
                              : "Sent"}
                          </span>
                        </span>
                      )}
                      {(isMe || msg.folder === "sent") && onEditSentEmail && (
                        <Tooltip content="Edit sent message" side="top">
                          <button
                            type="button"
                            onClick={() => {
                              setEditingMsgId(msg.id);
                              setEditBodyText(msg.body || "");
                            }}
                            className="p-1.5 rounded-full hover:bg-[#f2f3ef] text-[#5a655e] hover:text-[#2a7de1] cursor-pointer transition-colors"
                          >
                            <Pencil className="w-3.5 h-3.5" />
                          </button>
                        </Tooltip>
                      )}
                      <Tooltip content={msg.isStarred ? "Unstar" : "Star"} side="top">
                        <button
                          type="button"
                          onClick={() => onToggleStar(msg.id)}
                          className="p-1.5 rounded-full hover:bg-[#f2f3ef] cursor-pointer transition-colors"
                        >
                          <Star
                            className={`w-3.5 h-3.5 ${
                              msg.isStarred
                                ? "fill-[#4a007e] text-[#4a007e]"
                                : "text-[#5a655e]/65"
                            }`}
                          />
                        </button>
                      </Tooltip>
                      <Tooltip content="Add reaction" side="top">
                        <div className="relative">
                          <button
                            type="button"
                            onClick={() => {
                              setMoreMenuForId(null);
                              setEmojiMenuForId((prev) =>
                                prev === msg.id ? null : msg.id
                              );
                            }}
                            className="p-1.5 rounded-full hover:bg-[#f2f3ef] text-[#5a655e] hover:text-[#4a007e] cursor-pointer transition-colors"
                          >
                            <Smile className="w-3.5 h-3.5" />
                          </button>

                          <AnimatePresence>
                            {emojiMenuForId === msg.id && (
                              <motion.div
                                initial={{ opacity: 0, scale: 0.92, y: -4 }}
                                animate={{ opacity: 1, scale: 1, y: 0 }}
                                exit={{ opacity: 0, scale: 0.94, y: -4 }}
                                transition={{ duration: 0.14 }}
                                className="absolute right-0 top-9 z-40 flex items-center gap-1 px-2 py-1.5 rounded-full bg-white border border-[#e5e7e2] shadow-xl"
                              >
                                {REACTION_EMOJIS.map((emoji) => (
                                  <button
                                    key={emoji}
                                    type="button"
                                    onClick={() => handleReact(msg, emoji)}
                                    className="w-7 h-7 rounded-full hover:bg-[#f2f3ef] hover:scale-115 transition-transform flex items-center justify-center text-base cursor-pointer"
                                  >
                                    {emoji}
                                  </button>
                                ))}
                              </motion.div>
                            )}
                          </AnimatePresence>
                        </div>
                      </Tooltip>
                      <Tooltip content="Reply" side="top">
                        <button
                          type="button"
                          onClick={() => openInlineComposer("reply")}
                          className="p-1.5 rounded-full hover:bg-[#f2f3ef] text-[#2a7de1] cursor-pointer transition-colors"
                        >
                          <Reply className="w-3.5 h-3.5" />
                        </button>
                      </Tooltip>
                      <Tooltip content="More actions" side="top">
                        <div className="relative">
                          <button
                            type="button"
                            onClick={() => {
                              setEmojiMenuForId(null);
                              setMoreMenuForId((prev) =>
                                prev === msg.id ? null : msg.id
                              );
                            }}
                            className="p-1.5 rounded-full hover:bg-[#f2f3ef] text-[#5a655e] hover:text-[#181c1a] cursor-pointer transition-colors"
                          >
                            <MoreVertical className="w-3.5 h-3.5" />
                          </button>

                          <AnimatePresence>
                            {moreMenuForId === msg.id && (
                              <motion.div
                                initial={{ opacity: 0, scale: 0.95, y: -6 }}
                                animate={{ opacity: 1, scale: 1, y: 0 }}
                                exit={{ opacity: 0, scale: 0.95, y: -6 }}
                                transition={{ duration: 0.15 }}
                                className="absolute right-0 top-9 z-40 w-52 py-1.5 rounded-2xl bg-white border border-[#e5e7e2] shadow-xl text-xs text-[#181c1a]"
                              >
                                <button
                                  type="button"
                                  onClick={() => {
                                    setMoreMenuForId(null);
                                    openInlineComposer("reply");
                                  }}
                                  className="w-full px-3.5 py-2 flex items-center gap-2.5 hover:bg-[#f2f3ef] text-left cursor-pointer"
                                >
                                  <Reply className="w-3.5 h-3.5 text-[#2a7de1]" />
                                  <span>Reply</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setMoreMenuForId(null);
                                    openInlineComposer("forward");
                                  }}
                                  className="w-full px-3.5 py-2 flex items-center gap-2.5 hover:bg-[#f2f3ef] text-left cursor-pointer"
                                >
                                  <Forward className="w-3.5 h-3.5 text-[#4a007e]" />
                                  <span>Forward</span>
                                </button>
                                <div className="my-1 border-t border-[#f2f3ef]" />
                                <button
                                  type="button"
                                  onClick={() => {
                                    setMoreMenuForId(null);
                                    onDelete(msg.id);
                                  }}
                                  className="w-full px-3.5 py-2 flex items-center gap-2.5 hover:bg-[#f2f3ef] text-left cursor-pointer"
                                >
                                  <Trash2 className="w-3.5 h-3.5 text-[#4a007e]" />
                                  <span>Delete this message</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setMoreMenuForId(null);
                                    onMarkUnread(msg.id);
                                  }}
                                  className="w-full px-3.5 py-2 flex items-center gap-2.5 hover:bg-[#f2f3ef] text-left cursor-pointer"
                                >
                                  <Mail className="w-3.5 h-3.5 text-[#2a7de1]" />
                                  <span>Mark as unread</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setMoreMenuForId(null);
                                    onArchive(msg.id);
                                  }}
                                  className="w-full px-3.5 py-2 flex items-center gap-2.5 hover:bg-[#f2f3ef] text-left cursor-pointer"
                                >
                                  <Archive className="w-3.5 h-3.5 text-[#046638]" />
                                  <span>Archive</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setMoreMenuForId(null);
                                    openShowOriginal(msg);
                                  }}
                                  className="w-full px-3.5 py-2 flex items-center gap-2.5 hover:bg-[#f2f3ef] text-left cursor-pointer"
                                >
                                  <FileCode className="w-3.5 h-3.5 text-[#5a655e]" />
                                  <span>Show original</span>
                                </button>
                                {onReportMessage && (
                                  <>
                                    <div className="my-1 border-t border-[#f2f3ef]" />
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setMoreMenuForId(null);
                                        void onReportMessage(msg, "spam");
                                      }}
                                      className="w-full px-3.5 py-2 flex items-center gap-2.5 hover:bg-[#f2f3ef] text-left cursor-pointer"
                                    >
                                      <AlertOctagon className="w-3.5 h-3.5 text-[#4a007e]" />
                                      <span>Report spam</span>
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setMoreMenuForId(null);
                                        void onReportMessage(msg, "phishing");
                                      }}
                                      className="w-full px-3.5 py-2 flex items-center gap-2.5 hover:bg-[#f2f3ef] text-left cursor-pointer"
                                    >
                                      <ShieldAlert className="w-3.5 h-3.5 text-[#4a007e]" />
                                      <span>Report phishing</span>
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setMoreMenuForId(null);
                                        void onReportMessage(msg, "block");
                                      }}
                                      className="w-full px-3.5 py-2 flex items-center gap-2.5 hover:bg-[#f2f3ef] text-left cursor-pointer"
                                    >
                                      <Ban className="w-3.5 h-3.5 text-[#4a007e]" />
                                      <span>Block sender</span>
                                    </button>
                                  </>
                                )}
                                {onFilterSender && (
                                  <>
                                    <div className="my-1 border-t border-[#f2f3ef]" />
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setMoreMenuForId(null);
                                        onFilterSender(msg.senderEmail);
                                      }}
                                      className="w-full px-3.5 py-2 flex items-center gap-2.5 hover:bg-[#f2f3ef] text-left cursor-pointer"
                                    >
                                      <Filter className="w-3.5 h-3.5 text-[#5a655e]" />
                                      <span>Filter messages like this</span>
                                    </button>
                                  </>
                                )}
                              </motion.div>
                            )}
                          </AnimatePresence>
                        </div>
                      </Tooltip>
                    </div>
                    {sec && (
                      <div
                        className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-medium ${
                          isVerified
                            ? "bg-[#046638]/10 text-[#046638] border border-[#046638]/30"
                            : "bg-[#4a007e]/10 text-[#4a007e] border border-[#4a007e]/30"
                        }`}
                      >
                        {isVerified ? (
                          <ShieldCheck className="w-3.5 h-3.5" />
                        ) : (
                          <ShieldAlert className="w-3.5 h-3.5" />
                        )}
                        <span>
                          SPF: {sec.spf} • DKIM: {sec.dkim} • DMARC: {sec.dmarc}
                        </span>
                        {sec.tls && <Lock className="w-3 h-3 ml-0.5" />}
                      </div>
                    )}
                  </div>
                </div>

                {/* Phishing, Image Blocking & Unsubscribe Banners */}
                {(() => {
                  const warnings = detectPhishingWarnings(msg);
                  const hasRemoteImgs = Boolean(
                    msg.bodyHtml && /<img[^>]+src=["']https?:/i.test(msg.bodyHtml)
                  );
                  const imagesBlocked =
                    blockExternalImages && hasRemoteImgs && !allowImagesMap[msg.id];
                  return (
                    <>
                      {(((isMe || msg.folder === "sent") &&
                        (msg.deliveryStatus || msg.editedAt)) ||
                        Boolean(msg.editedAt)) && (
                          <div className="mt-3 rounded-xl bg-[#f8f8f6] border border-[#e5e7e2] text-[11px] text-[#5a655e] overflow-hidden">
                            <div className="px-3.5 py-2 flex flex-wrap items-center justify-between gap-2">
                              <div className="flex flex-wrap items-center gap-3">
                                {(isMe || msg.folder === "sent") && msg.deliveryStatus && (
                                  <span className="inline-flex items-center gap-1 font-medium text-[#181c1a]">
                                    <span
                                      className={
                                        msg.deliveryStatus === "bounced" || msg.deliveryStatus === "failed"
                                          ? "text-[#b42318] font-bold"
                                          : msg.deliveryStatus === "read_receipt"
                                          ? "text-[#046638] font-bold"
                                          : msg.deliveryStatus === "opened" ||
                                            msg.deliveryStatus === "read" ||
                                            msg.deliveryStatus === "clicked"
                                          ? "text-[#2a7de1] font-bold"
                                          : "text-[#667781] font-bold"
                                      }
                                    >
                                      {msg.deliveryStatus === "bounced" || msg.deliveryStatus === "failed"
                                        ? "!"
                                        : msg.deliveryStatus === "sent"
                                        ? "✓"
                                        : "✓✓"}
                                    </span>
                                    <span>
                                      {msg.deliveryStatus === "bounced"
                                        ? `Bounced${msg.bounceReason ? ` · ${msg.bounceReason}` : ""}`
                                        : msg.deliveryStatus === "failed"
                                        ? `Failed${msg.bounceReason ? ` · ${msg.bounceReason}` : ""}`
                                        : msg.deliveryStatus === "deferred"
                                        ? "Deferred (temporary delay)"
                                        : msg.deliveryStatus === "read_receipt"
                                        ? `Read Receipt Received${
                                            msg.mdnReceivedAt
                                              ? ` at ${new Date(msg.mdnReceivedAt).toLocaleString()}`
                                              : ""
                                          }`
                                        : msg.deliveryStatus === "clicked"
                                        ? `Link Clicked (${msg.clickCount || 1}x)${
                                            msg.lastClickedAt
                                              ? ` at ${new Date(msg.lastClickedAt).toLocaleTimeString()}`
                                              : ""
                                          }`
                                        : msg.deliveryStatus === "opened" || msg.deliveryStatus === "read"
                                        ? `Opened (Pixel${
                                            msg.openClassification
                                              ? ` · ${msg.openClassification.replace("_", " ")}`
                                              : ""
                                          })${
                                            msg.readAt
                                              ? ` at ${new Date(msg.readAt).toLocaleString()}`
                                              : ""
                                          }${
                                            msg.readCount && msg.readCount > 1
                                              ? ` (${msg.readCount}x)`
                                              : ""
                                          }`
                                        : msg.deliveryStatus === "delivered"
                                        ? `Delivered${
                                            msg.deliveredAt
                                              ? ` at ${new Date(msg.deliveredAt).toLocaleTimeString()}`
                                              : ""
                                          }`
                                        : "Sent"}
                                    </span>
                                  </span>
                                )}
                                {msg.sentAt && (
                                  <span>
                                    Sent {new Date(msg.sentAt).toLocaleString()}
                                  </span>
                                )}
                              </div>
                              <div className="flex items-center gap-2">
                                {msg.editedAt && (
                                  <span className="px-2 py-0.5 rounded-full bg-[#2a7de1]/10 text-[#2a7de1] font-medium">
                                    Edited {new Date(msg.editedAt).toLocaleTimeString()}
                                  </span>
                                )}
                                {msg.trackingId && (
                                  <button
                                    type="button"
                                    onClick={() => void toggleTimeline(msg.trackingId!)}
                                    className="px-2.5 py-0.5 rounded-full bg-white border border-[#e5e7e2] hover:border-[#2a7de1]/40 text-[#2a7de1] font-medium cursor-pointer transition-colors"
                                  >
                                    {timelineByTrackingId[msg.trackingId]?.open
                                      ? "Hide timeline"
                                      : "Timeline"}
                                  </button>
                                )}
                              </div>
                            </div>
                            {msg.trackingId && timelineByTrackingId[msg.trackingId]?.open && (
                              <div className="px-3.5 py-2.5 border-t border-[#e5e7e2] bg-white space-y-1.5">
                                {timelineByTrackingId[msg.trackingId]?.loading ? (
                                  <p className="text-[11px] text-[#5a655e]">Loading tracking events...</p>
                                ) : timelineByTrackingId[msg.trackingId]?.events.length === 0 ? (
                                  <p className="text-[11px] text-[#5a655e]">
                                    No detailed events recorded yet.
                                  </p>
                                ) : (
                                  timelineByTrackingId[msg.trackingId]?.events.map((ev) => (
                                    <div
                                      key={ev.eventId}
                                      className="flex flex-wrap items-center justify-between gap-2 text-[11px]"
                                    >
                                      <div className="flex items-center gap-2">
                                        <span className="px-2 py-0.5 rounded-full bg-[#f2f3ef] text-[#181c1a] font-semibold capitalize">
                                          {ev.eventType.replace("_", " ")}
                                        </span>
                                        <span className="text-[#5a655e]">
                                          via {ev.source} · {ev.classification.replace("_", " ")}
                                        </span>
                                      </div>
                                      <span className="text-[#5a655e]">
                                        {new Date(ev.occurredAt).toLocaleString()}
                                      </span>
                                    </div>
                                  ))
                                )}
                              </div>
                            )}
                          </div>
                        )}
                      {editingMsgId === msg.id && onEditSentEmail && (
                        <div className="mt-3 p-3.5 rounded-2xl bg-[#f8f8f6] border border-[#2a7de1]/30 space-y-2.5">
                          <p className="text-xs font-semibold text-[#181c1a]">
                            Edit Sent Message
                          </p>
                          <textarea
                            rows={4}
                            value={editBodyText}
                            onChange={(e) => setEditBodyText(e.target.value)}
                            className="w-full px-3 py-2 text-xs text-[#181c1a] rounded-xl border border-[#e5e7e2] bg-white focus:border-[#2a7de1] focus:outline-none"
                          />
                          <div className="flex items-center justify-end gap-2">
                            <button
                              type="button"
                              onClick={() => setEditingMsgId(null)}
                              className="px-3 py-1.5 rounded-full text-xs text-[#5a655e] hover:bg-[#e5e7e2] cursor-pointer"
                            >
                              Cancel
                            </button>
                            <button
                              type="button"
                              disabled={savingEdit || !editBodyText.trim()}
                              onClick={async () => {
                                setSavingEdit(true);
                                try {
                                  await onEditSentEmail(msg, editBodyText.trim());
                                  setEditingMsgId(null);
                                } finally {
                                  setSavingEdit(false);
                                }
                              }}
                              className="px-4 py-1.5 rounded-full bg-[#2a7de1] hover:bg-[#1e64c2] disabled:opacity-50 text-white text-xs font-semibold cursor-pointer"
                            >
                              {savingEdit ? "Saving..." : "Save Edit"}
                            </button>
                          </div>
                        </div>
                      )}
                      {warnings.length > 0 && (
                        <div className="mt-3 px-3.5 py-2.5 rounded-xl bg-[#b42318]/10 border border-[#b42318]/30 text-xs text-[#b42318] flex items-start gap-2">
                          <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" />
                          <div>
                            <p className="font-semibold">
                              Security Warning — Be careful with this message
                            </p>
                            <p className="text-[11px] mt-0.5">
                              {warnings.join(" • ")}
                            </p>
                          </div>
                        </div>
                      )}
                      {imagesBlocked && (
                        <div className="mt-3 px-3.5 py-2 rounded-xl bg-[#f8f8f6] border border-[#e5e7e2] text-xs text-[#5a655e] flex flex-wrap items-center justify-between gap-2">
                          <span>
                            External images are hidden to protect your privacy.
                          </span>
                          <button
                            type="button"
                            onClick={() =>
                              setAllowImagesMap((p) => ({ ...p, [msg.id]: true }))
                            }
                            className="font-semibold text-[#2a7de1] hover:underline cursor-pointer"
                          >
                            Display images below
                          </button>
                        </div>
                      )}
                      {msg.unsubscribeUrl && (
                        <div className="mt-2 flex justify-end">
                          <button
                            type="button"
                            onClick={() => {
                              if (msg.unsubscribeUrl?.startsWith("http")) {
                                window.open(
                                  msg.unsubscribeUrl,
                                  "_blank",
                                  "noopener,noreferrer"
                                );
                              } else if (msg.unsubscribeUrl) {
                                window.location.assign(msg.unsubscribeUrl);
                              }
                            }}
                            className="text-[11px] font-medium text-[#2a7de1] hover:underline cursor-pointer"
                          >
                            Unsubscribe
                          </button>
                        </div>
                      )}
                      {/* Clean Message Body */}
                      <div className="pt-4 text-[14px] leading-relaxed text-[#181c1a]">
                        {msg.bodyHtml ? (
                          <EmailHtmlFrame
                            html={msg.bodyHtml}
                            blockImages={imagesBlocked}
                            stripTrackingPixel={isMe || msg.folder === "sent"}
                          />
                        ) : (
                          <LinkifiedText text={main} />
                        )}
                      </div>
                    </>
                  );
                })()}

                {/* Emoji Reaction Badges */}
                {reactionsByMsg[msg.id] &&
                  Object.keys(reactionsByMsg[msg.id]).length > 0 && (
                    <div className="mt-3 flex flex-wrap items-center gap-1.5">
                      {Object.entries(reactionsByMsg[msg.id]).map(([emoji, count]) => (
                        <button
                          key={emoji}
                          type="button"
                          onClick={() => handleReact(msg, emoji)}
                          className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[#f8f8f6] border border-[#2a7de1]/25 hover:bg-[#2a7de1]/10 text-xs font-semibold text-[#2a7de1] cursor-pointer transition-colors"
                        >
                          <span className="text-sm leading-none">{emoji}</span>
                          <span>{count}</span>
                        </button>
                      ))}
                    </div>
                  )}

                {/* Gmail-style ••• Toggle for Quoted History */}
                {quoted && (
                  <div className="mt-3">
                    <Tooltip
                      content={quoteOpen ? "Hide trimmed content" : "Show trimmed content"}
                      side="right"
                    >
                      <button
                        type="button"
                        onClick={() => toggleQuote(msg.id)}
                        className="inline-flex items-center justify-center px-2 py-0.5 rounded-md bg-[#f2f3ef] hover:bg-[#e5e7e2] text-[#5a655e] transition-colors cursor-pointer"
                      >
                        <MoreHorizontal className="w-4 h-4" />
                      </button>
                    </Tooltip>

                    <AnimatePresence>
                      {quoteOpen && (
                        <motion.div
                          initial={{ opacity: 0, height: 0 }}
                          animate={{ opacity: 1, height: "auto" }}
                          exit={{ opacity: 0, height: 0 }}
                          className="overflow-hidden"
                        >
                          <QuotedBlock text={quoted} />
                        </motion.div>
                      )}
                    </AnimatePresence>
                  </div>
                )}

                {/* Attachments */}
                {msg.attachments && msg.attachments.length > 0 && (
                  <div className="pt-4 mt-4 border-t border-[#f2f3ef]">
                    <div className="flex items-center gap-1.5 text-xs font-semibold text-[#5a655e] mb-3">
                      <Paperclip className="w-3.5 h-3.5 text-[#046638]" />
                      <span>{msg.attachments.length} Attachment(s)</span>
                    </div>
                    <div className="flex flex-wrap gap-3">
                      {msg.attachments.map((att) => {
                        const isPreviewable =
                          Boolean(att.downloadUrl) &&
                          /^(PDF|PNG|JPG|JPEG|WEBP|GIF)$/i.test(att.type);
                        return att.downloadUrl ? (
                          <div
                            key={att.id}
                            className="flex items-center gap-2 px-3.5 py-2.5 rounded-xl border border-[#e5e7e2] bg-[#f8f8f6] hover:bg-[#f2f3ef] hover:border-[#2a7de1]/40 transition-colors"
                          >
                            <div className="w-8 h-8 rounded-lg bg-[#2a7de1]/10 text-[#2a7de1] flex items-center justify-center text-[10px] font-bold uppercase shrink-0">
                              {att.type}
                            </div>
                            <div className="min-w-0">
                              <p className="text-xs font-medium text-[#181c1a] truncate max-w-[180px]">
                                {att.name}
                              </p>
                              <p className="text-[11px] text-[#5a655e]">{att.size}</p>
                            </div>
                            {isPreviewable && (
                              <button
                                type="button"
                                onClick={() => setPreviewAtt(att)}
                                title="Preview attachment"
                                className="p-1.5 rounded-lg hover:bg-white text-[#2a7de1] cursor-pointer"
                              >
                                <Eye className="w-4 h-4" />
                              </button>
                            )}
                            <a
                              href={att.downloadUrl}
                              download={att.name}
                              title="Download attachment"
                              className="p-1.5 rounded-lg hover:bg-white text-[#046638]"
                            >
                              <Download className="w-4 h-4" />
                            </a>
                          </div>
                        ) : (
                          <motion.button
                            key={att.id}
                            {...hoverScaleProps}
                            onClick={() => onDownloadAttachment(att.name)}
                            className="flex items-center gap-3 px-3.5 py-2.5 rounded-xl border border-[#e5e7e2] bg-[#f8f8f6] hover:bg-[#f2f3ef] hover:border-[#2a7de1]/40 transition-colors text-left cursor-pointer"
                          >
                            <div className="w-8 h-8 rounded-lg bg-[#2a7de1]/10 text-[#2a7de1] flex items-center justify-center text-[10px] font-bold uppercase shrink-0">
                              {att.type}
                            </div>
                            <div>
                              <p className="text-xs font-medium text-[#181c1a]">
                                {att.name}
                              </p>
                              <p className="text-[11px] text-[#5a655e]">{att.size}</p>
                            </div>
                            <Download className="w-4 h-4 text-[#046638] ml-2" />
                          </motion.button>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>

        {/* Reply / Forward Actions + Smart Reply Chips */}
        {!composeMode ? (
          <div className="space-y-2.5 pt-2">
            <div className="flex flex-wrap items-center gap-2">
              <Sparkles className="w-3.5 h-3.5 text-[#2a7de1]" />
              {[
                "Got it, thank you!",
                "I'll review this and get back to you shortly.",
                "Sounds good, please proceed.",
              ].map((quick) => (
                <button
                  key={quick}
                  type="button"
                  onClick={() => {
                    openInlineComposer("reply");
                    setTimeout(() => {
                      if (editorRef.current) {
                        editorRef.current.innerText = quick;
                      }
                    }, 50);
                  }}
                  className="px-3 py-1.5 rounded-full border border-[#e5e7e2] bg-[#f8f8f6] hover:border-[#2a7de1]/40 hover:bg-[#2a7de1]/5 text-xs text-[#181c1a] cursor-pointer transition-colors"
                >
                  {quick}
                </button>
              ))}
            </div>
            <div className="flex flex-wrap items-center gap-3">
              <motion.button
                {...hoverScaleProps}
                onClick={() => openInlineComposer("reply")}
                className="inline-flex items-center gap-2 px-5 py-2 rounded-full border border-[#2a7de1]/30 bg-[#2a7de1]/5 text-sm font-medium text-[#2a7de1] hover:bg-[#2a7de1] hover:text-white transition-colors cursor-pointer"
              >
                <Reply className="w-4 h-4" />
                <span>Reply</span>
              </motion.button>
              <motion.button
                {...hoverScaleProps}
                onClick={() => openInlineComposer("forward")}
                className="inline-flex items-center gap-2 px-5 py-2 rounded-full border border-[#4a007e]/30 bg-[#4a007e]/5 text-sm font-medium text-[#4a007e] hover:bg-[#4a007e] hover:text-white transition-colors cursor-pointer"
              >
                <Forward className="w-4 h-4" />
                <span>Forward</span>
              </motion.button>
            </div>
          </div>
        ) : (
          <motion.form
            ref={replyFormRef}
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            onSubmit={handleInlineSubmit}
            className="mt-4 rounded-2xl border border-[#e5e7e2] bg-white shadow-[0_8px_28px_rgba(24,28,26,0.07)] overflow-hidden"
          >
            {/* Header Row (Reply recipient or Forward To + Cc) */}
            <div className="px-4 py-2.5 bg-[#f8f8f6] border-b border-[#e5e7e2] flex items-center justify-between gap-2 text-xs">
              <div className="flex items-center gap-2 flex-1 min-w-0">
                {composeMode === "reply" ? (
                  <Reply className="w-4 h-4 text-[#2a7de1] shrink-0" />
                ) : (
                  <Forward className="w-4 h-4 text-[#4a007e] shrink-0" />
                )}
                {composeMode === "reply" ? (
                  <span className="text-[#181c1a] font-medium truncate">
                    {inlineTo}
                  </span>
                ) : (
                  <div className="flex items-center gap-2 flex-1 min-w-0">
                    <span className="text-[#5a655e] shrink-0">To</span>
                    <input
                      type="email"
                      value={inlineTo}
                      onChange={(e) => setInlineTo(e.target.value)}
                      placeholder="recipient@company.com"
                      className="flex-1 bg-transparent text-[13px] text-[#181c1a] focus:outline-none"
                      autoFocus
                    />
                  </div>
                )}
              </div>

              <div className="flex items-center gap-2 shrink-0">
                {!showCc && (
                  <button
                    type="button"
                    onClick={() => setShowCc(true)}
                    className="text-xs text-[#5a655e] hover:text-[#2a7de1] cursor-pointer"
                  >
                    Cc
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setComposeMode(null)}
                  className="text-xs text-[#4a007e] hover:underline cursor-pointer"
                >
                  Cancel
                </button>
              </div>
            </div>

            {showCc && (
              <div className="px-4 py-2 border-b border-[#f2f3ef] flex items-center gap-2 text-xs">
                <span className="text-[#5a655e] shrink-0">Cc</span>
                <input
                  type="text"
                  value={inlineCc}
                  onChange={(e) => setInlineCc(e.target.value)}
                  placeholder="cc@company.com"
                  className="flex-1 text-[13px] text-[#181c1a] focus:outline-none"
                />
              </div>
            )}

            {inlineError && (
              <div className="px-4 py-2 bg-[#4a007e]/8 text-[#4a007e] text-xs border-b border-[#4a007e]/20">
                {inlineError}
              </div>
            )}

            {/* Rich Text Editor */}
            <div
              ref={editorRef}
              contentEditable
              suppressContentEditableWarning
              data-placeholder={
                composeMode === "reply"
                  ? "Write your reply..."
                  : "Add a note before forwarding..."
              }
              className="min-h-[140px] max-h-[320px] overflow-y-auto p-4 text-[14px] leading-relaxed text-[#181c1a] focus:outline-none whitespace-pre-wrap"
            />

            {/* Attachment Preview Chips */}
            {attachments.length > 0 && (
              <div className="px-4 py-2 border-t border-[#f2f3ef] flex flex-wrap gap-2 bg-[#f8f8f6]">
                {attachments.map((att, idx) => (
                  <div
                    key={`${att.filename}-${idx}`}
                    className="inline-flex items-center gap-2 px-2.5 py-1 rounded-lg bg-white border border-[#e5e7e2] text-xs"
                  >
                    <span className="font-medium text-[#181c1a] truncate max-w-[160px]">
                      {att.filename}
                    </span>
                    <span className="text-[#5a655e]">
                      ({Math.max(1, Math.round(att.sizeBytes / 1024))} KB)
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        setAttachments((prev) => prev.filter((_, i) => i !== idx))
                      }
                      className="text-[#5a655e] hover:text-[#4a007e] cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            )}

            {/* Gmail-style Formatting & Send Toolbar */}
            <div className="px-4 py-2.5 bg-[#f8f8f6] border-t border-[#e5e7e2] flex items-center justify-between gap-2 flex-wrap">
              <div className="flex items-center gap-1 flex-wrap">
                <motion.button
                  {...hoverScaleProps}
                  type="submit"
                  disabled={sending}
                  className="inline-flex items-center gap-2 px-5 py-2 rounded-full bg-[#2a7de1] hover:bg-[#1e64c2] disabled:opacity-50 text-white text-xs font-medium transition-colors cursor-pointer mr-1.5 shadow-xs"
                >
                  <Send className="w-3.5 h-3.5" />
                  <span>{sending ? "Sending..." : "Send"}</span>
                </motion.button>

                <div className="flex items-center gap-0.5 px-1.5 py-1 rounded-full bg-white border border-[#e5e7e2]">
                  <Tooltip content="Bold" side="top">
                    <button
                      type="button"
                      onClick={() => applyFormat("bold")}
                      className="p-1.5 rounded-full hover:bg-[#f2f3ef] text-[#181c1a] cursor-pointer"
                    >
                      <Bold className="w-3.5 h-3.5" />
                    </button>
                  </Tooltip>
                  <Tooltip content="Italic" side="top">
                    <button
                      type="button"
                      onClick={() => applyFormat("italic")}
                      className="p-1.5 rounded-full hover:bg-[#f2f3ef] text-[#181c1a] cursor-pointer"
                    >
                      <Italic className="w-3.5 h-3.5" />
                    </button>
                  </Tooltip>
                  <Tooltip content="Underline" side="top">
                    <button
                      type="button"
                      onClick={() => applyFormat("underline")}
                      className="p-1.5 rounded-full hover:bg-[#f2f3ef] text-[#181c1a] cursor-pointer"
                    >
                      <Underline className="w-3.5 h-3.5" />
                    </button>
                  </Tooltip>
                  <Tooltip content="Bulleted list" side="top">
                    <button
                      type="button"
                      onClick={() => applyFormat("insertUnorderedList")}
                      className="p-1.5 rounded-full hover:bg-[#f2f3ef] text-[#181c1a] cursor-pointer"
                    >
                      <List className="w-3.5 h-3.5" />
                    </button>
                  </Tooltip>
                  <Tooltip content="Undo" side="top">
                    <button
                      type="button"
                      onClick={() => applyFormat("undo")}
                      className="p-1.5 rounded-full hover:bg-[#f2f3ef] text-[#5a655e] cursor-pointer"
                    >
                      <Undo2 className="w-3.5 h-3.5" />
                    </button>
                  </Tooltip>
                  <Tooltip content="Redo" side="top">
                    <button
                      type="button"
                      onClick={() => applyFormat("redo")}
                      className="p-1.5 rounded-full hover:bg-[#f2f3ef] text-[#5a655e] cursor-pointer"
                    >
                      <Redo2 className="w-3.5 h-3.5" />
                    </button>
                  </Tooltip>
                </div>

                <input
                  ref={fileInputRef}
                  type="file"
                  multiple
                  onChange={handleFileChange}
                  className="hidden"
                />
                <Tooltip content="Attach files (max 25 MB)" side="top">
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="p-2 rounded-full hover:bg-white border border-transparent hover:border-[#e5e7e2] text-[#2a7de1] cursor-pointer transition-colors"
                  >
                    <Paperclip className="w-4 h-4" />
                  </button>
                </Tooltip>
              </div>

              <Tooltip content="Discard draft" side="top">
                <button
                  type="button"
                  onClick={() => setComposeMode(null)}
                  className="p-2 rounded-full hover:bg-white text-[#4a007e] cursor-pointer transition-colors"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </Tooltip>
            </div>
          </motion.form>
        )}
      </div>

      {/* Attachment Preview Modal */}
      {previewAtt && previewAtt.downloadUrl && (
        <div
          className="fixed inset-0 z-[120] bg-black/60 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setPreviewAtt(null)}
        >
          <div
            className="bg-white rounded-3xl border border-[#e5e7e2] shadow-2xl w-full max-w-4xl max-h-[88vh] flex flex-col overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-3.5 border-b border-[#e5e7e2] flex items-center justify-between gap-3">
              <div className="min-w-0">
                <p className="text-sm font-semibold text-[#181c1a] truncate">
                  {previewAtt.name}
                </p>
                <p className="text-xs text-[#5a655e]">
                  {previewAtt.type} · {previewAtt.size}
                </p>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <a
                  href={previewAtt.downloadUrl}
                  download={previewAtt.name}
                  className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-[#2a7de1] text-white text-xs font-medium hover:bg-[#1e64c2]"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Download</span>
                </a>
                <button
                  type="button"
                  onClick={() => setPreviewAtt(null)}
                  className="p-1.5 rounded-full hover:bg-[#f2f3ef] text-[#5a655e] cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>
            <div className="flex-1 bg-[#f8f8f6] overflow-auto flex items-center justify-center p-4 min-h-[360px]">
              {/^PDF$/i.test(previewAtt.type) ? (
                <iframe
                  title={previewAtt.name}
                  src={previewAtt.downloadUrl}
                  className="w-full h-[70vh] rounded-xl border border-[#e5e7e2] bg-white"
                />
              ) : (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={previewAtt.downloadUrl}
                  alt={previewAtt.name}
                  className="max-w-full max-h-[70vh] rounded-xl object-contain shadow-sm"
                />
              )}
            </div>
          </div>
        </div>
      )}
    </motion.div>
  );
}
