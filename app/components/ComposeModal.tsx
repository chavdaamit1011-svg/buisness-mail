"use client";

import React, { useState } from "react";
import {
  X,
  Minus,
  Maximize2,
  Minimize2,
  Send,
  Paperclip,
  Trash2,
  Lock,
} from "lucide-react";
import { SmtpConfig } from "../types/mail";

interface ComposeModalProps {
  initialTo?: string;
  initialSubject?: string;
  initialBody?: string;
  smtpConfig: SmtpConfig;
  onClose: () => void;
  onSend: (payload: {
    from: string;
    to: string;
    cc: string;
    subject: string;
    body: string;
  }) => Promise<void>;
  onSaveDraft: (payload: {
    from: string;
    to: string;
    subject: string;
    body: string;
  }) => void;
}

export default function ComposeModal({
  initialTo = "",
  initialSubject = "",
  initialBody = "",
  smtpConfig,
  onClose,
  onSend,
  onSaveDraft,
}: ComposeModalProps) {
  const [from, setFrom] = useState(smtpConfig.username || "");
  const [to, setTo] = useState(initialTo);
  const [cc, setCc] = useState("");
  const [showCc, setShowCc] = useState(false);
  const [subject, setSubject] = useState(initialSubject);
  const [body, setBody] = useState(initialBody);
  const [minimized, setMinimized] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    if (!to.trim() || !to.includes("@")) {
      setError("Please enter a valid recipient email address.");
      return;
    }
    if (!subject.trim()) {
      setError("Please enter a subject.");
      return;
    }
    setSending(true);
    try {
      await onSend({
        from: from.trim(),
        to: to.trim(),
        cc: cc.trim(),
        subject: subject.trim(),
        body,
      });
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to send email.");
    } finally {
      setSending(false);
    }
  };

  return (
    <div
      className={`fixed z-50 bg-white shadow-2xl border border-[#dadce0] flex flex-col transition-all ${
        expanded
          ? "inset-6 sm:inset-12 rounded-2xl"
          : minimized
          ? "bottom-0 right-6 w-72 rounded-t-xl"
          : "bottom-0 right-4 sm:right-8 w-[calc(100%-2rem)] sm:w-[540px] h-[520px] rounded-t-2xl"
      }`}
    >
      {/* Header Bar */}
      <div
        onClick={() => minimized && setMinimized(false)}
        className="h-11 px-4 bg-[#f2f6fc] rounded-t-2xl flex items-center justify-between border-b border-[#e1e3e1] cursor-pointer shrink-0"
      >
        <span className="text-[13px] font-semibold text-[#1f1f1f] truncate">
          {subject || "New Message"}
        </span>
        <div
          className="flex items-center gap-1"
          onClick={(e) => e.stopPropagation()}
        >
          <button
            type="button"
            onClick={() => setMinimized((v) => !v)}
            title={minimized ? "Restore" : "Minimize"}
            className="p-1.5 rounded hover:bg-[#e1e5ea] text-[#444746] cursor-pointer"
          >
            <Minus className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => {
              setMinimized(false);
              setExpanded((v) => !v);
            }}
            title={expanded ? "Exit full screen" : "Full screen"}
            className="p-1.5 rounded hover:bg-[#e1e5ea] text-[#444746] cursor-pointer"
          >
            {expanded ? (
              <Minimize2 className="w-3.5 h-3.5" />
            ) : (
              <Maximize2 className="w-3.5 h-3.5" />
            )}
          </button>
          <button
            type="button"
            onClick={() => {
              if (to || subject || body) {
                onSaveDraft({ from, to, subject, body });
              }
              onClose();
            }}
            title="Save & Close"
            className="p-1.5 rounded hover:bg-[#e1e5ea] text-[#444746] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Form Body */}
      {!minimized && (
        <form onSubmit={handleSubmit} className="flex-1 flex flex-col min-h-0">
          {/* From */}
          <div className="px-4 py-2 border-b border-[#f1f3f4] flex items-center gap-2 text-xs">
            <span className="text-[#5f6368] w-10 shrink-0">From</span>
            <input
              type="email"
              value={from}
              onChange={(e) => setFrom(e.target.value)}
              placeholder="sender@yourdomain.com"
              className="flex-1 text-[13px] text-[#1f1f1f] focus:outline-none"
            />
          </div>

          {/* To */}
          <div className="px-4 py-2 border-b border-[#f1f3f4] flex items-center gap-2 text-sm">
            <span className="text-xs text-[#5f6368] w-10 shrink-0">To</span>
            <input
              type="email"
              value={to}
              onChange={(e) => setTo(e.target.value)}
              placeholder="recipient@company.com"
              className="flex-1 text-[13px] text-[#1f1f1f] focus:outline-none"
              autoFocus
            />
            {!showCc && (
              <button
                type="button"
                onClick={() => setShowCc(true)}
                className="text-xs text-[#5f6368] hover:text-[#1f1f1f] cursor-pointer"
              >
                Cc
              </button>
            )}
          </div>

          {/* Cc */}
          {showCc && (
            <div className="px-4 py-2 border-b border-[#f1f3f4] flex items-center gap-2 text-sm">
              <span className="text-xs text-[#5f6368] w-10 shrink-0">Cc</span>
              <input
                type="text"
                value={cc}
                onChange={(e) => setCc(e.target.value)}
                placeholder="cc@company.com"
                className="flex-1 text-[13px] text-[#1f1f1f] focus:outline-none"
              />
            </div>
          )}

          {/* Subject */}
          <div className="px-4 py-2 border-b border-[#f1f3f4] flex items-center gap-2 text-sm">
            <input
              type="text"
              value={subject}
              onChange={(e) => setSubject(e.target.value)}
              placeholder="Subject"
              className="w-full text-[13px] font-medium text-[#1f1f1f] focus:outline-none"
            />
          </div>

          {error && (
            <div className="px-4 py-1.5 bg-rose-50 text-rose-700 text-xs border-b border-rose-100">
              {error}
            </div>
          )}

          {/* Message Body */}
          <textarea
            value={body}
            onChange={(e) => setBody(e.target.value)}
            placeholder="Write your business message..."
            className="flex-1 p-4 text-[13px] leading-relaxed text-[#1f1f1f] focus:outline-none resize-none"
          />

          {/* Footer Toolbar */}
          <div className="px-4 py-3 border-t border-[#f1f3f4] flex items-center justify-between bg-white">
            <div className="flex items-center gap-3">
              <button
                type="submit"
                disabled={sending}
                className="inline-flex items-center gap-2 px-5 py-2 rounded-full bg-[#0b57d0] hover:bg-[#0842a0] disabled:opacity-50 text-white text-[13px] font-medium shadow-sm transition-colors cursor-pointer"
              >
                <Send className="w-3.5 h-3.5" />
                <span>{sending ? "Sending..." : "Send"}</span>
              </button>
              <button
                type="button"
                title="Attach file"
                className="p-2 rounded-full hover:bg-[#f1f3f4] text-[#444746] cursor-pointer"
              >
                <Paperclip className="w-4 h-4" />
              </button>
              {smtpConfig.host && (
                <span className="hidden sm:inline-flex items-center gap-1 text-[11px] text-[#5f6368]">
                  <Lock className="w-3 h-3 text-emerald-600" />
                  {smtpConfig.host}:{smtpConfig.port}
                </span>
              )}
            </div>

            <button
              type="button"
              onClick={onClose}
              title="Discard draft"
              className="p-2 rounded-full hover:bg-[#f1f3f4] text-[#444746] cursor-pointer"
            >
              <Trash2 className="w-4 h-4" />
            </button>
          </div>
        </form>
      )}
    </div>
  );
}
