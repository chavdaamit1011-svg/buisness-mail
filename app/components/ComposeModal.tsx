"use client";

import React, { useRef, useState } from "react";
import { motion } from "framer-motion";
import {
  X,
  Minus,
  Maximize2,
  Minimize2,
  Send,
  Paperclip,
  Trash2,
  Lock,
  Bold,
  Italic,
  Underline,
  List,
} from "lucide-react";
import { SmtpConfig } from "../types/mail";
import { hoverScaleProps, modalVariants, springTransition } from "../../lib/motion";
import Tooltip from "./ui/Tooltip";

export interface OutgoingAttachment {
  filename: string;
  content: string; // base64
  contentType: string;
  sizeBytes: number;
}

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
    html: string;
    attachments: OutgoingAttachment[];
  }) => Promise<void>;
  onSaveDraft: (payload: {
    from: string;
    to: string;
    subject: string;
    body: string;
  }) => void;
}

const MAX_TOTAL_BYTES = 25 * 1024 * 1024;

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
  const [attachments, setAttachments] = useState<OutgoingAttachment[]>([]);
  const [minimized, setMinimized] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");

  const editorRef = useRef<HTMLDivElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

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
      setError("Total attachment size cannot exceed 25 MB.");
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
            reader.onerror = () => reject(new Error("Failed to read file"));
            reader.readAsDataURL(file);
          })
      )
    );

    setAttachments((prev) => [...prev, ...encoded]);
    e.target.value = "";
  };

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

    const html = editorRef.current?.innerHTML || "";
    const text = editorRef.current?.innerText || "";

    setSending(true);
    try {
      await onSend({
        from: from.trim(),
        to: to.trim(),
        cc: cc.trim(),
        subject: subject.trim(),
        body: text,
        html,
        attachments,
      });
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to send email.");
    } finally {
      setSending(false);
    }
  };

  return (
    <motion.div
      variants={modalVariants}
      initial="initial"
      animate="animate"
      exit="exit"
      layout
      transition={springTransition}
      className={`fixed z-50 bg-white shadow-2xl border border-[#e5e7e2] flex flex-col ${
        expanded
          ? "inset-6 sm:inset-12 rounded-2xl"
          : minimized
          ? "bottom-0 right-6 w-72 rounded-t-xl"
          : "bottom-0 right-4 sm:right-8 w-[calc(100%-2rem)] sm:w-[560px] h-[540px] rounded-t-2xl"
      }`}
    >
      {/* Header Bar */}
      <div
        onClick={() => minimized && setMinimized(false)}
        className="h-11 px-4 bg-[#f8f8f6] rounded-t-2xl flex items-center justify-between border-b border-[#e5e7e2] cursor-pointer shrink-0"
      >
        <span className="text-[13px] font-semibold text-[#181c1a] truncate">
          {subject || "New Message"}
        </span>
        <div
          className="flex items-center gap-1"
          onClick={(e) => e.stopPropagation()}
        >
          <Tooltip content={minimized ? "Restore" : "Minimize"} side="top">
            <button
              type="button"
              onClick={() => setMinimized((v) => !v)}
              className="p-1.5 rounded hover:bg-[#e5e7e2] text-[#5a655e] cursor-pointer"
            >
              <Minus className="w-3.5 h-3.5" />
            </button>
          </Tooltip>
          <Tooltip content={expanded ? "Exit full screen" : "Full screen"} side="top">
            <button
              type="button"
              onClick={() => {
                setMinimized(false);
                setExpanded((v) => !v);
              }}
              className="p-1.5 rounded hover:bg-[#e5e7e2] text-[#5a655e] cursor-pointer"
            >
              {expanded ? (
                <Minimize2 className="w-3.5 h-3.5" />
              ) : (
                <Maximize2 className="w-3.5 h-3.5" />
              )}
            </button>
          </Tooltip>
          <Tooltip content="Save & Close" side="top">
            <button
              type="button"
              onClick={() => {
                const text = editorRef.current?.innerText || "";
                if (to || subject || text.trim()) {
                  onSaveDraft({ from, to, subject, body: text });
                }
                onClose();
              }}
              className="p-1.5 rounded hover:bg-[#e5e7e2] text-[#4a007e] cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </Tooltip>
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

          {/* Rich Text Editor */}
          <div
            ref={editorRef}
            contentEditable
            suppressContentEditableWarning
            data-placeholder="Write your business message..."
            className="flex-1 p-4 text-[13px] leading-relaxed text-[#1f1f1f] focus:outline-none overflow-y-auto whitespace-pre-wrap"
          >
            {initialBody}
          </div>

          {/* Attachments Preview Chips */}
          {attachments.length > 0 && (
            <div className="px-4 py-2 border-t border-[#f1f3f4] flex flex-wrap gap-2 bg-[#f8f9fa]">
              {attachments.map((att, idx) => (
                <div
                  key={`${att.filename}-${idx}`}
                  className="inline-flex items-center gap-2 px-2.5 py-1 rounded-lg bg-white border border-[#dadce0] text-xs"
                >
                  <span className="font-medium text-[#1f1f1f] truncate max-w-[160px]">
                    {att.filename}
                  </span>
                  <span className="text-[#5f6368]">
                    ({Math.max(1, Math.round(att.sizeBytes / 1024))} KB)
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      setAttachments((prev) => prev.filter((_, i) => i !== idx))
                    }
                    className="text-[#5f6368] hover:text-rose-600 cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}
            </div>
          )}

          {/* Formatting & Footer Toolbar */}
          <div className="px-4 py-2.5 border-t border-[#f1f3f4] flex items-center justify-between bg-white">
            <div className="flex items-center gap-1.5">
              <motion.button
                {...hoverScaleProps}
                type="submit"
                disabled={sending}
                className="inline-flex items-center gap-2 px-5 py-2 rounded-full bg-[#003298] hover:bg-[#4a007e] disabled:opacity-50 text-white text-[13px] font-medium shadow-sm transition-colors cursor-pointer mr-1"
              >
                <Send className="w-3.5 h-3.5" />
                <span>{sending ? "Sending..." : "Send"}</span>
              </motion.button>

              <Tooltip content="Bold" side="top">
                <button
                  type="button"
                  onClick={() => applyFormat("bold")}
                  className="p-1.5 rounded hover:bg-[#f2f3ef] text-[#181c1a] cursor-pointer"
                >
                  <Bold className="w-4 h-4" />
                </button>
              </Tooltip>
              <Tooltip content="Italic" side="top">
                <button
                  type="button"
                  onClick={() => applyFormat("italic")}
                  className="p-1.5 rounded hover:bg-[#f2f3ef] text-[#181c1a] cursor-pointer"
                >
                  <Italic className="w-4 h-4" />
                </button>
              </Tooltip>
              <Tooltip content="Underline" side="top">
                <button
                  type="button"
                  onClick={() => applyFormat("underline")}
                  className="p-1.5 rounded hover:bg-[#f2f3ef] text-[#181c1a] cursor-pointer"
                >
                  <Underline className="w-4 h-4" />
                </button>
              </Tooltip>
              <Tooltip content="Bulleted list" side="top">
                <button
                  type="button"
                  onClick={() => applyFormat("insertUnorderedList")}
                  className="p-1.5 rounded hover:bg-[#f2f3ef] text-[#181c1a] cursor-pointer"
                >
                  <List className="w-4 h-4" />
                </button>
              </Tooltip>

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
                  className="p-1.5 rounded hover:bg-[#f2f3ef] text-[#003298] cursor-pointer"
                >
                  <Paperclip className="w-4 h-4" />
                </button>
              </Tooltip>

              {smtpConfig.host && (
                <span className="hidden sm:inline-flex items-center gap-1 text-[11px] text-[#046638] ml-1">
                  <Lock className="w-3 h-3 text-[#046638]" />
                  {smtpConfig.host}:{smtpConfig.port}
                </span>
              )}
            </div>

            <Tooltip content="Discard draft" side="top">
              <button
                type="button"
                onClick={onClose}
                className="p-2 rounded-full hover:bg-[#f2f3ef] text-[#4a007e] cursor-pointer"
              >
                <Trash2 className="w-4 h-4" />
              </button>
            </Tooltip>
          </div>
        </form>
      )}
    </motion.div>
  );
}
