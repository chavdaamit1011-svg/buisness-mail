"use client";

import React, { useState } from "react";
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
    <div className="flex flex-col h-full bg-white rounded-2xl border border-[#e1e3e1] overflow-hidden">
      {/* Top Action Bar */}
      <div className="h-12 px-3 flex items-center justify-between border-b border-[#f1f3f4] shrink-0">
        <div className="flex items-center gap-1">
          {!isSplitPane && (
            <button
              onClick={onBack}
              title="Back to list"
              className="p-2 rounded-full hover:bg-[#f1f3f4] text-[#444746] cursor-pointer"
            >
              <ArrowLeft className="w-4 h-4" />
            </button>
          )}
          <button
            onClick={() => onArchive(email.id)}
            title="Archive"
            className="p-2 rounded-full hover:bg-[#f1f3f4] text-[#444746] cursor-pointer"
          >
            <Archive className="w-4 h-4" />
          </button>
          <button
            onClick={() => onDelete(email.id)}
            title="Delete"
            className="p-2 rounded-full hover:bg-[#f1f3f4] text-[#444746] cursor-pointer"
          >
            <Trash2 className="w-4 h-4" />
          </button>
          <button
            onClick={() => onMarkUnread(email.id)}
            title="Mark as unread"
            className="p-2 rounded-full hover:bg-[#f1f3f4] text-[#444746] cursor-pointer"
          >
            <Mail className="w-4 h-4" />
          </button>
        </div>

        <button
          onClick={() => onToggleStar(email.id)}
          title={email.isStarred ? "Unstar" : "Star"}
          className="p-2 rounded-full hover:bg-[#f1f3f4] cursor-pointer"
        >
          <Star
            className={`w-4 h-4 ${
              email.isStarred ? "fill-[#f4b400] text-[#f4b400]" : "text-[#5f6368]"
            }`}
          />
        </button>
      </div>

      {/* Scrollable Email Content */}
      <div className="flex-1 overflow-y-auto p-5 sm:p-7">
        {/* Subject + Labels */}
        <div className="flex flex-wrap items-center gap-2.5 mb-5">
          <h1 className="text-[20px] sm:text-[22px] font-normal text-[#1f1f1f] leading-snug">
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

        {/* Sender Info + SMTP Auth Badge */}
        <div className="flex flex-wrap items-start justify-between gap-4 pb-5 border-b border-[#f1f3f4]">
          <div className="flex items-start gap-3">
            <div className="w-10 h-10 rounded-full bg-[#1a73e8] text-white flex items-center justify-center text-sm font-semibold shrink-0">
              {initials}
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-sm font-semibold text-[#1f1f1f]">
                  {email.senderName}
                </span>
                <span className="text-xs text-[#5f6368]">
                  &lt;{email.senderEmail}&gt;
                </span>
                {email.senderCompany && (
                  <span className="text-[11px] px-2 py-0.5 rounded-full bg-[#f1f3f4] text-[#444746] font-medium">
                    {email.senderCompany}
                  </span>
                )}
              </div>
              <p className="text-xs text-[#5f6368] mt-0.5">
                to {email.recipientEmail}
                {email.cc && email.cc.length > 0 && (
                  <span> • cc {email.cc.join(", ")}</span>
                )}
              </p>
            </div>
          </div>

          <div className="flex flex-col items-end gap-1.5">
            <span className="text-xs text-[#5f6368]">{email.timestamp}</span>
            {sec && (
              <div
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-medium ${
                  isVerified
                    ? "bg-emerald-50 text-emerald-700 border border-emerald-200"
                    : "bg-rose-50 text-rose-700 border border-rose-200"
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
        <div className="py-6 text-[14px] leading-relaxed text-[#1f1f1f] whitespace-pre-line">
          {email.body}
        </div>

        {/* Attachments */}
        {email.attachments && email.attachments.length > 0 && (
          <div className="pt-4 border-t border-[#f1f3f4] mb-6">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-[#5f6368] mb-3">
              <Paperclip className="w-3.5 h-3.5" />
              <span>{email.attachments.length} Attachment(s)</span>
            </div>
            <div className="flex flex-wrap gap-3">
              {email.attachments.map((att) => (
                <button
                  key={att.id}
                  onClick={() => onDownloadAttachment(att.name)}
                  className="flex items-center gap-3 px-3.5 py-2.5 rounded-xl border border-[#dadce0] bg-[#f8f9fa] hover:bg-[#eef2f8] hover:border-[#1a73e8]/40 transition-colors text-left cursor-pointer"
                >
                  <div className="w-8 h-8 rounded-lg bg-[#e8f0fe] text-[#1967d2] flex items-center justify-center text-[10px] font-bold uppercase">
                    {att.type}
                  </div>
                  <div>
                    <p className="text-xs font-medium text-[#1f1f1f]">
                      {att.name}
                    </p>
                    <p className="text-[11px] text-[#5f6368]">{att.size}</p>
                  </div>
                  <Download className="w-4 h-4 text-[#5f6368] ml-2" />
                </button>
              ))}
            </div>
          </div>
        )}

        {/* Reply / Forward Actions */}
        {!replyOpen ? (
          <div className="flex flex-wrap items-center gap-3 pt-2">
            <button
              onClick={() => setReplyOpen(true)}
              className="inline-flex items-center gap-2 px-5 py-2 rounded-full border border-[#747775] text-sm font-medium text-[#444746] hover:bg-[#f1f3f4] transition-colors cursor-pointer"
            >
              <Reply className="w-4 h-4" />
              <span>Reply</span>
            </button>
            <button
              onClick={() => onForward(email)}
              className="inline-flex items-center gap-2 px-5 py-2 rounded-full border border-[#747775] text-sm font-medium text-[#444746] hover:bg-[#f1f3f4] transition-colors cursor-pointer"
            >
              <Forward className="w-4 h-4" />
              <span>Forward</span>
            </button>
          </div>
        ) : (
          <form
            onSubmit={handleReplySubmit}
            className="mt-4 rounded-2xl border border-[#dadce0] bg-white shadow-sm overflow-hidden"
          >
            <div className="px-4 py-2.5 bg-[#f8f9fa] border-b border-[#e1e3e1] text-xs text-[#5f6368] flex items-center justify-between">
              <span>
                Replying to <strong className="text-[#1f1f1f]">{email.senderEmail}</strong>
              </span>
              <button
                type="button"
                onClick={() => setReplyOpen(false)}
                className="text-[#5f6368] hover:text-[#1f1f1f] cursor-pointer"
              >
                Cancel
              </button>
            </div>
            <textarea
              rows={5}
              value={replyText}
              onChange={(e) => setReplyText(e.target.value)}
              placeholder="Write your business reply..."
              className="w-full p-4 text-sm text-[#1f1f1f] focus:outline-none resize-none"
              autoFocus
            />
            <div className="px-4 py-3 bg-[#f8f9fa] border-t border-[#f1f3f4] flex items-center justify-between">
              <span className="text-[11px] text-[#5f6368]">
                Reply via SMTP
              </span>
              <button
                type="submit"
                disabled={sending || !replyText.trim()}
                className="inline-flex items-center gap-2 px-5 py-2 rounded-full bg-[#0b57d0] hover:bg-[#0842a0] disabled:opacity-50 text-white text-sm font-medium transition-colors cursor-pointer"
              >
                <Send className="w-3.5 h-3.5" />
                <span>{sending ? "Sending..." : "Send"}</span>
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
