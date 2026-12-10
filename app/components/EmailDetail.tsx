"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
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
} from "lucide-react";
import { BusinessLabel, EmailMessage } from "../types/mail";
import { hoverScaleProps, paneVariants } from "../../lib/motion";
import Tooltip from "./ui/Tooltip";

interface EmailDetailProps {
  email: EmailMessage;
  threadEmails?: EmailMessage[];
  labels: BusinessLabel[];
  onBack: () => void;
  onToggleStar: (id: string) => void;
  onDelete: (id: string) => void;
  onArchive: (id: string) => void;
  onMarkUnread: (id: string) => void;
  onSendReply: (to: string, subject: string, body: string) => Promise<void>;
  onForward: (email: EmailMessage) => void;
  onDownloadAttachment: (fileName: string) => void;
  isSplitPane: boolean;
}

interface ParsedBody {
  main: string;
  quoted: string | null;
}

function splitQuotedBody(rawBody: string): ParsedBody {
  const normalized = rawBody.replace(/\r\n/g, "\n").trim();
  const lines = normalized.split("\n");

  let splitIdx = -1;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    if (
      /^On .+wrote:\s*$/i.test(line) ||
      /^On .+at .+$/i.test(line) && i + 1 < lines.length && /^wrote:\s*$/i.test(lines[i + 1].trim()) ||
      /^-{5,}\s*Forwarded message\s*-{5,}$/i.test(line) ||
      (i > 0 && line.startsWith(">"))
    ) {
      splitIdx = i;
      break;
    }
  }

  if (splitIdx === -1) {
    return { main: normalized, quoted: null };
  }

  const main = lines.slice(0, splitIdx).join("\n").trim();
  const quoted = lines.slice(splitIdx).join("\n").trim();
  if (!main) {
    return { main: normalized, quoted: null };
  }
  return { main, quoted: quoted || null };
}

function QuotedBlock({ text }: { text: string }) {
  const lines = text.split("\n");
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
  onBack,
  onToggleStar,
  onDelete,
  onArchive,
  onMarkUnread,
  onSendReply,
  onForward,
  onDownloadAttachment,
  isSplitPane,
}: EmailDetailProps) {
  const messages = useMemo(
    () => (threadEmails && threadEmails.length > 0 ? threadEmails : [email]),
    [threadEmails, email]
  );

  const latestId = messages[messages.length - 1]?.id || email.id;
  const [expandedIds, setExpandedIds] = useState<Record<string, boolean>>({});
  const [shownQuotes, setShownQuotes] = useState<Record<string, boolean>>({});
  const [replyOpen, setReplyOpen] = useState(false);
  const [replyText, setReplyText] = useState("");
  const [sending, setSending] = useState(false);
  const replyFormRef = useRef<HTMLFormElement | null>(null);

  useEffect(() => {
    if (!replyOpen) return;
    const id = setTimeout(() => {
      replyFormRef.current?.scrollIntoView({
        behavior: "smooth",
        block: "end",
      });
    }, 60);
    return () => clearTimeout(id);
  }, [replyOpen]);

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

  const latestMsg = messages[messages.length - 1] || email;

  const handleReplySubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!replyText.trim()) return;
    setSending(true);
    try {
      const targetEmail =
        latestMsg.folder === "sent"
          ? latestMsg.recipientEmail
          : latestMsg.senderEmail;
      await onSendReply(
        targetEmail,
        latestMsg.subject.startsWith("Re:")
          ? latestMsg.subject
          : `Re: ${latestMsg.subject}`,
        replyText
      );
      setReplyText("");
      setReplyOpen(false);
    } finally {
      setSending(false);
    }
  };

  const displaySubject = email.subject.replace(/^(re:\s*)+/i, "") || email.subject;

  return (
    <motion.div
      key={email.id}
      variants={paneVariants}
      initial="initial"
      animate="animate"
      exit="exit"
      className="flex flex-col h-full bg-white/90 backdrop-blur-xl rounded-3xl border border-[#e5e7e2]/90 shadow-[0_8px_32px_rgba(24,28,26,0.05)] overflow-hidden"
    >
      {/* Spatial Top Action Bar */}
      <div className="h-14 px-4 flex items-center justify-between border-b border-[#e5e7e2]/70 bg-white/70 backdrop-blur-md shrink-0">
        <div className="flex items-center gap-1">
          {!isSplitPane && (
            <Tooltip content="Back to list" side="bottom">
              <motion.button
                {...hoverScaleProps}
                onClick={onBack}
                className="p-2 rounded-full hover:bg-[#f2f3ef] text-[#003298] cursor-pointer"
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
              className="p-2 rounded-full hover:bg-[#f2f3ef] text-[#003298] cursor-pointer"
            >
              <Mail className="w-4 h-4" />
            </motion.button>
          </Tooltip>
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
                  className="flex items-center justify-between gap-3 px-4 py-3 rounded-2xl bg-[#f8f8f6]/90 border border-[#e5e7e2]/80 hover:bg-white hover:border-[#003298]/25 cursor-pointer transition-colors"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <div
                      className={`w-9 h-9 rounded-full text-white flex items-center justify-center text-xs font-semibold shrink-0 ${
                        isMe ? "bg-[#046638]" : "bg-[#003298]"
                      }`}
                    >
                      {getInitials(msg.senderName || msg.senderEmail)}
                    </div>
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-[#181c1a] truncate">
                        {msg.senderName || msg.senderEmail}
                      </p>
                      <p className="text-xs text-[#5a655e] truncate">
                        {msg.snippet}
                      </p>
                    </div>
                  </div>
                  <span className="text-xs text-[#5a655e] whitespace-nowrap shrink-0">
                    {msg.timestamp}
                  </span>
                </div>
              );
            }

            return (
              <div
                key={msg.id}
                className="rounded-2xl bg-white border border-[#e5e7e2]/90 shadow-xs p-4 sm:p-5"
              >
                {/* Sender Row (click header to collapse when multiple messages) */}
                <div
                  onClick={() => messages.length > 1 && toggleExpand(msg.id)}
                  className={`flex flex-wrap items-start justify-between gap-3 pb-4 border-b border-[#f2f3ef] ${
                    messages.length > 1 ? "cursor-pointer" : ""
                  }`}
                >
                  <div className="flex items-start gap-3">
                    <div
                      className={`w-10 h-10 rounded-full text-white flex items-center justify-center text-sm font-semibold shrink-0 ${
                        isMe ? "bg-[#046638]" : "bg-[#003298]"
                      }`}
                    >
                      {getInitials(msg.senderName || msg.senderEmail)}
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
                      </div>
                      <p className="text-xs text-[#5a655e] mt-0.5">
                        to {msg.recipientEmail}
                        {msg.cc && msg.cc.length > 0 && (
                          <span> • cc {msg.cc.join(", ")}</span>
                        )}
                      </p>
                    </div>
                  </div>

                  <div className="flex flex-col items-end gap-1.5">
                    <span className="text-xs text-[#5a655e]">
                      {msg.timestamp}
                    </span>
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

                {/* Clean Message Body */}
                <div className="pt-4 text-[14px] leading-relaxed text-[#181c1a] whitespace-pre-line">
                  {main}
                </div>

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
                      {msg.attachments.map((att) => (
                        <motion.button
                          key={att.id}
                          {...hoverScaleProps}
                          onClick={() => onDownloadAttachment(att.name)}
                          className="flex items-center gap-3 px-3.5 py-2.5 rounded-xl border border-[#e5e7e2] bg-[#f8f8f6] hover:bg-[#f2f3ef] hover:border-[#003298]/40 transition-colors text-left cursor-pointer"
                        >
                          <div className="w-8 h-8 rounded-lg bg-[#003298]/10 text-[#003298] flex items-center justify-center text-[10px] font-bold uppercase">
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
                      ))}
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>

        {/* Reply / Forward Actions */}
        {!replyOpen ? (
          <div className="flex flex-wrap items-center gap-3 pt-2">
            <motion.button
              {...hoverScaleProps}
              onClick={() => setReplyOpen(true)}
              className="inline-flex items-center gap-2 px-5 py-2 rounded-full border border-[#003298]/30 bg-[#003298]/5 text-sm font-medium text-[#003298] hover:bg-[#003298] hover:text-white transition-colors cursor-pointer"
            >
              <Reply className="w-4 h-4" />
              <span>Reply</span>
            </motion.button>
            <motion.button
              {...hoverScaleProps}
              onClick={() => onForward(latestMsg)}
              className="inline-flex items-center gap-2 px-5 py-2 rounded-full border border-[#4a007e]/30 bg-[#4a007e]/5 text-sm font-medium text-[#4a007e] hover:bg-[#4a007e] hover:text-white transition-colors cursor-pointer"
            >
              <Forward className="w-4 h-4" />
              <span>Forward</span>
            </motion.button>
          </div>
        ) : (
          <motion.form
            ref={replyFormRef}
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            onSubmit={handleReplySubmit}
            className="mt-4 rounded-2xl border border-[#e5e7e2] bg-white shadow-sm overflow-hidden"
          >
            <div className="px-4 py-2.5 bg-[#f8f8f6] border-b border-[#e5e7e2] text-xs text-[#5a655e] flex items-center justify-between">
              <span>
                Replying to{" "}
                <strong className="text-[#181c1a]">
                  {latestMsg.folder === "sent"
                    ? latestMsg.recipientEmail
                    : latestMsg.senderEmail}
                </strong>
              </span>
              <button
                type="button"
                onClick={() => setReplyOpen(false)}
                className="text-[#4a007e] hover:underline cursor-pointer"
              >
                Cancel
              </button>
            </div>
            <textarea
              rows={5}
              value={replyText}
              onChange={(e) => setReplyText(e.target.value)}
              placeholder="Write your business reply..."
              className="w-full p-4 text-sm text-[#181c1a] focus:outline-none resize-none"
              autoFocus
            />
            <div className="px-4 py-3 bg-[#f8f8f6] border-t border-[#e5e7e2] flex items-center justify-between">
              <span className="text-[11px] text-[#046638] font-medium">
                Reply via SMTP
              </span>
              <motion.button
                {...hoverScaleProps}
                type="submit"
                disabled={sending || !replyText.trim()}
                className="inline-flex items-center gap-2 px-5 py-2 rounded-full bg-[#003298] hover:bg-[#4a007e] disabled:opacity-50 text-white text-sm font-medium transition-colors cursor-pointer"
              >
                <Send className="w-3.5 h-3.5" />
                <span>{sending ? "Sending..." : "Send"}</span>
              </motion.button>
            </div>
          </motion.form>
        )}
      </div>
    </motion.div>
  );
}
