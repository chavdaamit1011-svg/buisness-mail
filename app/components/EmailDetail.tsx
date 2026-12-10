"use client";

import React, { useState } from "react";
import { motion } from "framer-motion";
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
} from "lucide-react";
import { BusinessLabel, EmailMessage } from "../types/mail";
import { hoverScaleProps, paneVariants } from "../../lib/motion";
import Tooltip from "./ui/Tooltip";

interface EmailDetailProps {
  email: EmailMessage;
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

export default function EmailDetail({
  email,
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
  const [replyOpen, setReplyOpen] = useState(false);
  const [replyText, setReplyText] = useState("");
  const [sending, setSending] = useState(false);

  const initials = (email.senderName || email.senderEmail || "U")
    .split(" ")
    .map((n) => n[0])
    .slice(0, 2)
    .join("")
    .toUpperCase();

  const handleReplySubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!replyText.trim()) return;
    setSending(true);
    try {
      await onSendReply(
        email.senderEmail,
        email.subject.startsWith("Re:") ? email.subject : `Re: ${email.subject}`,
        replyText
      );
      setReplyText("");
      setReplyOpen(false);
    } finally {
      setSending(false);
    }
  };

  const sec = email.securityStatus;
  const isVerified =
    sec && sec.spf === "PASS" && sec.dkim === "PASS" && sec.dmarc === "PASS";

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
              onClick={() => onArchive(email.id)}
              className="p-2 rounded-full hover:bg-[#f2f3ef] text-[#046638] cursor-pointer"
            >
              <Archive className="w-4 h-4" />
            </motion.button>
          </Tooltip>
          <Tooltip content="Delete" side="bottom">
            <motion.button
              {...hoverScaleProps}
              onClick={() => onDelete(email.id)}
              className="p-2 rounded-full hover:bg-[#f2f3ef] text-[#4a007e] cursor-pointer"
            >
              <Trash2 className="w-4 h-4" />
            </motion.button>
          </Tooltip>
          <Tooltip content="Mark as unread" side="bottom">
            <motion.button
              {...hoverScaleProps}
              onClick={() => onMarkUnread(email.id)}
              className="p-2 rounded-full hover:bg-[#f2f3ef] text-[#003298] cursor-pointer"
            >
              <Mail className="w-4 h-4" />
            </motion.button>
          </Tooltip>
        </div>

        <Tooltip content={email.isStarred ? "Unstar" : "Star"} side="bottom">
          <motion.button
            {...hoverScaleProps}
            onClick={() => onToggleStar(email.id)}
            className="p-2 rounded-full hover:bg-[#f2f3ef] cursor-pointer"
          >
            <Star
              className={`w-4 h-4 ${
                email.isStarred ? "fill-[#4a007e] text-[#4a007e]" : "text-[#5a655e]"
              }`}
            />
          </motion.button>
        </Tooltip>
      </div>

      {/* Scrollable Email Content */}
      <div className="flex-1 overflow-y-auto p-5 sm:p-7">
        {/* Subject + Labels */}
        <div className="flex flex-wrap items-center gap-2.5 mb-5">
          <h1 className="text-[20px] sm:text-[22px] font-medium text-[#181c1a] leading-snug">
            {email.subject}
          </h1>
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

        {/* Sender Info Spatial Card + SMTP Auth Badge */}
        <div className="flex flex-wrap items-start justify-between gap-4 p-4 rounded-2xl bg-[#f8f8f6]/90 border border-[#e5e7e2]/80">
          <div className="flex items-start gap-3">
            <div className="w-10 h-10 rounded-full bg-[#003298] text-white flex items-center justify-center text-sm font-semibold shrink-0">
              {initials}
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-sm font-semibold text-[#181c1a]">
                  {email.senderName}
                </span>
                <span className="text-xs text-[#5a655e]">
                  &lt;{email.senderEmail}&gt;
                </span>
                {email.senderCompany && (
                  <span className="text-[11px] px-2 py-0.5 rounded-full bg-[#f2f3ef] text-[#4a007e] font-medium">
                    {email.senderCompany}
                  </span>
                )}
              </div>
              <p className="text-xs text-[#5a655e] mt-0.5">
                to {email.recipientEmail}
                {email.cc && email.cc.length > 0 && (
                  <span> • cc {email.cc.join(", ")}</span>
                )}
              </p>
            </div>
          </div>

          <div className="flex flex-col items-end gap-1.5">
            <span className="text-xs text-[#5a655e]">{email.timestamp}</span>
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

        {/* Message Body */}
        <div className="py-6 text-[14px] leading-relaxed text-[#181c1a] whitespace-pre-line">
          {email.body}
        </div>

        {/* Attachments */}
        {email.attachments && email.attachments.length > 0 && (
          <div className="pt-4 border-t border-[#f2f3ef] mb-6">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-[#5a655e] mb-3">
              <Paperclip className="w-3.5 h-3.5 text-[#046638]" />
              <span>{email.attachments.length} Attachment(s)</span>
            </div>
            <div className="flex flex-wrap gap-3">
              {email.attachments.map((att) => (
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
              onClick={() => onForward(email)}
              className="inline-flex items-center gap-2 px-5 py-2 rounded-full border border-[#4a007e]/30 bg-[#4a007e]/5 text-sm font-medium text-[#4a007e] hover:bg-[#4a007e] hover:text-white transition-colors cursor-pointer"
            >
              <Forward className="w-4 h-4" />
              <span>Forward</span>
            </motion.button>
          </div>
        ) : (
          <motion.form
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            onSubmit={handleReplySubmit}
            className="mt-4 rounded-2xl border border-[#e5e7e2] bg-white shadow-sm overflow-hidden"
          >
            <div className="px-4 py-2.5 bg-[#f8f8f6] border-b border-[#e5e7e2] text-xs text-[#5a655e] flex items-center justify-between">
              <span>
                Replying to <strong className="text-[#181c1a]">{email.senderEmail}</strong>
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
