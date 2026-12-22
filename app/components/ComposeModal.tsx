"use client";

import React, { useEffect, useRef, useState } from "react";
import { motion } from "framer-motion";
import {
  X,
  ArrowLeft,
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
  ChevronDown,
  CalendarClock,
  FileSignature,
  FileText,
  ShieldCheck,
  Sparkles,
} from "lucide-react";
import { SmtpConfig } from "../types/mail";
import { CannedResponseItem, SignatureItem } from "./SettingsModal";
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
  signatures?: SignatureItem[];
  cannedResponses?: CannedResponseItem[];
  onClose: () => void;
  onSend: (payload: {
    from: string;
    to: string;
    cc: string;
    bcc?: string;
    subject: string;
    body: string;
    html: string;
    attachments: OutgoingAttachment[];
    confidentialExpiresAt?: string;
    requestReadReceipt?: boolean;
    trackingEnabled?: boolean;
  }) => Promise<void>;
  onSaveDraft: (payload: {
    from: string;
    to: string;
    subject: string;
    body: string;
  }) => void;
  onScheduleSend?: (payload: {
    to: string;
    cc: string;
    subject: string;
    body: string;
    html: string;
    attachments: OutgoingAttachment[];
    scheduledAt: string;
  }) => Promise<void>;
}

const MAX_TOTAL_BYTES = 25 * 1024 * 1024;

export default function ComposeModal({
  initialTo = "",
  initialSubject = "",
  initialBody = "",
  smtpConfig,
  signatures = [],
  cannedResponses = [],
  onClose,
  onSend,
  onSaveDraft,
  onScheduleSend,
}: ComposeModalProps) {
  const [from, setFrom] = useState(smtpConfig.username || "");
  const [to, setTo] = useState(initialTo);
  const [cc, setCc] = useState("");
  const [bcc, setBcc] = useState("");
  const [showCc, setShowCc] = useState(false);
  const [showBcc, setShowBcc] = useState(false);
  const [subject, setSubject] = useState(initialSubject);
  const [attachments, setAttachments] = useState<OutgoingAttachment[]>([]);
  const [minimized, setMinimized] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [sending, setSending] = useState(false);
  const [scheduleMenuOpen, setScheduleMenuOpen] = useState(false);
  const [sigMenuOpen, setSigMenuOpen] = useState(false);
  const [tplMenuOpen, setTplMenuOpen] = useState(false);
  const [confidentialMode, setConfidentialMode] = useState(false);
  const [readReceipt, setReadReceipt] = useState(false);
  const [trackingEnabled, setTrackingEnabled] = useState(true);
  const [mailMergeMode, setMailMergeMode] = useState(false);
  const [mailMergeList, setMailMergeList] = useState("");
  const [draftSavedLabel, setDraftSavedLabel] = useState<string | null>(null);
  const [dragOver, setDragOver] = useState(false);
  const [customDate, setCustomDate] = useState(() => {
    const d = new Date(Date.now() + 24 * 60 * 60 * 1000);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  });
  const [customTime, setCustomTime] = useState("09:00");
  const [scheduleOpenedAt, setScheduleOpenedAt] = useState(() => Date.now());
  const [error, setError] = useState("");

  const editorRef = useRef<HTMLDivElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const schedulePopoverRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!scheduleMenuOpen) return;
    const handleClickOutside = (e: MouseEvent) => {
      if (
        schedulePopoverRef.current &&
        !schedulePopoverRef.current.contains(e.target as Node)
      ) {
        setScheduleMenuOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setScheduleMenuOpen(false);
    };
    document.addEventListener("mousedown", handleClickOutside);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("mousedown", handleClickOutside);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [scheduleMenuOpen]);

  useEffect(() => {
    const timer = setInterval(() => {
      const bodyText = editorRef.current?.innerText?.trim() || "";
      if (!to.trim() && !subject.trim() && !bodyText) return;
      onSaveDraft({
        from: from.trim(),
        to: to.trim(),
        subject: subject.trim() || "(No subject)",
        body: bodyText,
      });
      setDraftSavedLabel("Draft saved");
    }, 3500);
    return () => clearInterval(timer);
  }, [from, to, subject, onSaveDraft]);

  const attachFilesList = async (files: File[]) => {
    if (files.length === 0) return;
    const existingSize = attachments.reduce((sum, a) => sum + a.sizeBytes, 0);
    const addedSize = files.reduce((sum, f) => sum + f.size, 0);
    if (existingSize + addedSize > MAX_TOTAL_BYTES) {
      setError(
        "Total attachment size exceeds 25 MB. Share a cloud drive link instead for files larger than 25 MB."
      );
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
  };

  const applyFormat = (cmd: string) => {
    editorRef.current?.focus();
    document.execCommand(cmd, false);
  };

  const insertTextIntoEditor = (textToInsert: string) => {
    if (!editorRef.current) return;
    editorRef.current.focus();
    const current = editorRef.current.innerText.trim();
    editorRef.current.innerText = current
      ? `${current}\n\n${textToInsert}`
      : textToInsert;
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    await attachFilesList(files);
    e.target.value = "";
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    if (!mailMergeMode && (!to.trim() || !to.includes("@"))) {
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
      if (mailMergeMode) {
        const rows = mailMergeList
          .split(/\r?\n/)
          .map((l) => l.trim())
          .filter(Boolean)
          .map((line) => {
            const [emailPart, ...nameParts] = line.split(",");
            return {
              email: (emailPart || "").trim(),
              name: nameParts.join(",").trim() || (emailPart || "").split("@")[0],
            };
          })
          .filter((r) => r.email.includes("@"));
        if (rows.length === 0) {
          throw new Error("Add at least one valid email line (e.g. user@domain.com, Name).");
        }
        for (const r of rows) {
          await onSend({
            from: from.trim(),
            to: r.email,
            cc: cc.trim(),
            bcc: bcc.trim() || undefined,
            subject: subject.trim().replace(/\{\{name\}\}/gi, r.name),
            body: text.replace(/\{\{name\}\}/gi, r.name),
            html: html.replace(/\{\{name\}\}/gi, r.name),
            attachments,
            ...(readReceipt ? { requestReadReceipt: true } : {}),
          });
        }
        onClose();
        return;
      }

      await onSend({
        from: from.trim(),
        to: to.trim(),
        cc: cc.trim(),
        bcc: bcc.trim() || undefined,
        subject: subject.trim(),
        body: text,
        html,
        attachments,
        ...(confidentialMode
          ? {
              confidentialExpiresAt: new Date(
                Date.now() + 7 * 24 * 60 * 60 * 1000
              ).toISOString(),
            }
          : {}),
        ...(readReceipt ? { requestReadReceipt: true } : {}),
        trackingEnabled,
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
      className={`fixed z-50 bg-white shadow-2xl flex flex-col ${
        expanded
          ? "inset-0 sm:inset-12 rounded-none sm:rounded-2xl border-0 sm:border border-[#e5e7e2]"
          : minimized
          ? "bottom-0 right-4 sm:right-6 w-72 rounded-t-xl border border-[#e5e7e2]"
          : "inset-0 sm:inset-auto sm:bottom-0 sm:right-8 w-full h-full sm:w-[560px] sm:h-[540px] rounded-none sm:rounded-t-2xl border-0 sm:border border-[#e5e7e2]"
      }`}
    >
      {/* Header Bar */}
      <div
        onClick={() => minimized && setMinimized(false)}
        className="h-14 sm:h-11 px-3 sm:px-4 bg-[#f8f8f6] rounded-none sm:rounded-t-2xl flex items-center justify-between border-b border-[#e5e7e2] cursor-pointer shrink-0"
      >
        <div className="flex items-center gap-2 min-w-0">
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              const text = editorRef.current?.innerText || "";
              if (to || subject || text.trim()) {
                onSaveDraft({ from, to, subject, body: text });
              }
              onClose();
            }}
            aria-label="Back to inbox"
            className="sm:hidden p-1.5 -ml-1 rounded-full hover:bg-[#e5e7e2] text-[#181c1a] cursor-pointer shrink-0"
          >
            <ArrowLeft className="w-5 h-5" />
          </button>
          <span className="text-sm sm:text-[13px] font-semibold text-[#181c1a] truncate">
            {subject || "New Message"}
          </span>
        </div>
        <div
          className="flex items-center gap-1 shrink-0"
          onClick={(e) => e.stopPropagation()}
        >
          <Tooltip content={minimized ? "Restore" : "Minimize"} side="top">
            <button
              type="button"
              onClick={() => setMinimized((v) => !v)}
              className="hidden sm:inline-flex p-1.5 rounded hover:bg-[#e5e7e2] text-[#5a655e] cursor-pointer"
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
              className="hidden sm:inline-flex p-1.5 rounded hover:bg-[#e5e7e2] text-[#5a655e] cursor-pointer"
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
            <div className="flex items-center gap-1.5">
              {!showCc && (
                <button
                  type="button"
                  onClick={() => setShowCc(true)}
                  className="text-xs text-[#5f6368] hover:text-[#1f1f1f] cursor-pointer"
                >
                  Cc
                </button>
              )}
              {!showBcc && (
                <button
                  type="button"
                  onClick={() => setShowBcc(true)}
                  className="text-xs text-[#5f6368] hover:text-[#1f1f1f] cursor-pointer"
                >
                  Bcc
                </button>
              )}
              <button
                type="button"
                onClick={() => setMailMergeMode((v) => !v)}
                className={`text-xs px-1.5 py-0.5 rounded cursor-pointer ${
                  mailMergeMode
                    ? "bg-[#2a7de1]/15 text-[#2a7de1] font-semibold"
                    : "text-[#5f6368] hover:text-[#1f1f1f]"
                }`}
              >
                Merge
              </button>
              {draftSavedLabel && (
                <span className="text-[10px] text-[#046638] font-medium ml-1">
                  {draftSavedLabel}
                </span>
              )}
            </div>
          </div>

          {/* Mail Merge Recipients */}
          {mailMergeMode && (
            <div className="px-4 py-2 border-b border-[#f1f3f4] bg-[#f8f8f6] space-y-1">
              <div className="flex items-center justify-between text-[11px] text-[#2a7de1] font-semibold">
                <span>Mail Merge (one per line: email, Name — use {"{{name}}"} in subject/body)</span>
              </div>
              <textarea
                rows={2}
                value={mailMergeList}
                onChange={(e) => setMailMergeList(e.target.value)}
                placeholder={"alice@company.com, Alice\nbob@company.com, Bob"}
                className="w-full px-2.5 py-1.5 text-xs text-[#181c1a] rounded-lg border border-[#e5e7e2] bg-white focus:outline-none"
              />
            </div>
          )}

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

          {/* Bcc */}
          {showBcc && (
            <div className="px-4 py-2 border-b border-[#f1f3f4] flex items-center gap-2 text-sm">
              <span className="text-xs text-[#5f6368] w-10 shrink-0">Bcc</span>
              <input
                type="text"
                value={bcc}
                onChange={(e) => setBcc(e.target.value)}
                placeholder="bcc@company.com"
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

          {/* Rich Text Editor with Drag & Drop File Upload */}
          <div
            onDragOver={(e) => {
              e.preventDefault();
              setDragOver(true);
            }}
            onDragLeave={() => setDragOver(false)}
            onDrop={(e) => {
              e.preventDefault();
              setDragOver(false);
              const dropped = Array.from(e.dataTransfer.files || []);
              void attachFilesList(dropped);
            }}
            className={`flex-1 flex flex-col min-h-0 relative ${
              dragOver ? "ring-2 ring-inset ring-[#2a7de1] bg-[#2a7de1]/5" : ""
            }`}
          >
            {confidentialMode && (
              <div className="px-4 py-1.5 bg-[#4a007e]/8 border-b border-[#4a007e]/20 text-[11px] text-[#4a007e] flex items-center justify-between">
                <span>
                  Confidential mode enabled — expires in 7 days (no forward/copy notice).
                </span>
                <button
                  type="button"
                  onClick={() => setConfidentialMode(false)}
                  className="underline cursor-pointer"
                >
                  Turn off
                </button>
              </div>
            )}
            <div
              ref={editorRef}
              contentEditable
              suppressContentEditableWarning
              data-placeholder="Write your business message..."
              className="flex-1 p-4 text-[13px] leading-relaxed text-[#1f1f1f] focus:outline-none overflow-y-auto whitespace-pre-wrap"
            >
              {initialBody}
            </div>
            <div className="px-4 py-1 border-t border-[#f1f3f4] flex flex-wrap items-center gap-1.5 bg-[#fafaf9]">
              <Sparkles className="w-3 h-3 text-[#2a7de1]" />
              {[
                "Please find the attached document.",
                "Thank you for your quick response!",
                "Let me know if you need any further details.",
              ].map((phrase) => (
                <button
                  key={phrase}
                  type="button"
                  onClick={() => insertTextIntoEditor(phrase)}
                  className="px-2 py-0.5 rounded-full bg-white border border-[#e5e7e2] hover:border-[#2a7de1]/40 text-[10px] text-[#5a655e] hover:text-[#2a7de1] cursor-pointer"
                >
                  + {phrase}
                </button>
              ))}
            </div>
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
          <div className="px-3 sm:px-4 py-2.5 border-t border-[#f1f3f4] flex items-center justify-between gap-2 bg-white">
            <div className="flex items-center gap-1 sm:gap-1.5 flex-wrap min-w-0 relative">
              <div
                ref={schedulePopoverRef}
                className="relative shrink-0 inline-flex items-center rounded-full shadow-sm mr-1"
              >
                <motion.button
                  {...hoverScaleProps}
                  type="submit"
                  disabled={sending}
                  className={`inline-flex items-center gap-1.5 pl-4 py-2 bg-[#2a7de1] hover:bg-[#1e64c2] disabled:opacity-50 text-white text-[13px] font-medium transition-colors cursor-pointer whitespace-nowrap ${
                    onScheduleSend ? "pr-3 rounded-l-full" : "pr-4 rounded-full"
                  }`}
                >
                  <Send className="w-3.5 h-3.5 shrink-0" />
                  <span>{sending ? "Sending..." : "Send"}</span>
                </motion.button>
                {onScheduleSend && (
                  <button
                    type="button"
                    disabled={sending}
                    onClick={() => {
                      if (!scheduleMenuOpen) {
                        setScheduleOpenedAt(Date.now());
                      }
                      setScheduleMenuOpen((v) => !v);
                    }}
                    title="Schedule send"
                    aria-label="Schedule send options"
                    aria-expanded={scheduleMenuOpen}
                    className="inline-flex items-center justify-center pl-2 pr-3 py-2 rounded-r-full bg-[#2a7de1] hover:bg-[#1e64c2] border-l border-white/25 disabled:opacity-50 text-white cursor-pointer transition-colors"
                  >
                    <ChevronDown
                      className={`w-3.5 h-3.5 shrink-0 transition-transform duration-150 ${
                        scheduleMenuOpen ? "rotate-180" : ""
                      }`}
                    />
                  </button>
                )}

                {scheduleMenuOpen && onScheduleSend && (
                  <div className="absolute left-0 bottom-12 z-50 w-72 sm:w-80 max-w-[calc(100vw-2rem)] bg-white rounded-2xl shadow-2xl border border-[#e5e7e2] overflow-hidden text-xs text-[#181c1a]">
                    <div className="px-3.5 py-2.5 flex items-center justify-between bg-[#f8fafd] border-b border-[#eef0eb]">
                      <div className="flex items-center gap-2 font-semibold text-[#1f1f1f]">
                        <CalendarClock className="w-4 h-4 text-[#2a7de1]" />
                        <span>Schedule send</span>
                      </div>
                      <button
                        type="button"
                        onClick={() => setScheduleMenuOpen(false)}
                        className="p-1 rounded-full hover:bg-[#e8eaed] text-[#5f6368] cursor-pointer transition-colors"
                        aria-label="Close schedule menu"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                    <div className="p-1.5 space-y-0.5">
                      {[
                        {
                          label: "In 1 hour",
                          getDate: () => new Date(scheduleOpenedAt + 60 * 60 * 1000),
                        },
                        {
                          label: "Tomorrow morning",
                          getDate: () => {
                            const d = new Date(scheduleOpenedAt);
                            d.setDate(d.getDate() + 1);
                            d.setHours(9, 0, 0, 0);
                            return d;
                          },
                        },
                        {
                          label: "Tomorrow afternoon",
                          getDate: () => {
                            const d = new Date(scheduleOpenedAt);
                            d.setDate(d.getDate() + 1);
                            d.setHours(14, 0, 0, 0);
                            return d;
                          },
                        },
                        {
                          label: "Monday morning",
                          getDate: () => {
                            const d = new Date(scheduleOpenedAt);
                            const day = d.getDay();
                            const daysUntilMon = day === 0 ? 1 : 8 - day;
                            d.setDate(d.getDate() + daysUntilMon);
                            d.setHours(9, 0, 0, 0);
                            return d;
                          },
                        },
                      ].map((preset) => {
                        const targetDate = preset.getDate();
                        const timeLabel = targetDate.toLocaleTimeString([], {
                          hour: "numeric",
                          minute: "2-digit",
                        });
                        return (
                          <button
                            key={preset.label}
                            type="button"
                            onClick={async () => {
                              if (!to.trim()) {
                                setError("Recipient email is required.");
                                setScheduleMenuOpen(false);
                                return;
                              }
                              setScheduleMenuOpen(false);
                              setSending(true);
                              try {
                                await onScheduleSend({
                                  to: to.trim(),
                                  cc: cc.trim(),
                                  subject: subject.trim() || "(No subject)",
                                  body: editorRef.current?.innerText || "",
                                  html: editorRef.current?.innerHTML || "",
                                  attachments,
                                  scheduledAt: targetDate.toISOString(),
                                });
                                onClose();
                              } catch (err) {
                                setError(
                                  err instanceof Error
                                    ? err.message
                                    : "Failed to schedule."
                                );
                              } finally {
                                setSending(false);
                              }
                            }}
                            className="w-full px-3 py-2 rounded-xl hover:bg-[#f2f5fa] flex items-center justify-between text-left cursor-pointer transition-colors"
                          >
                            <span className="font-medium text-[#1f1f1f]">
                              {preset.label}
                            </span>
                            <span className="text-[11px] text-[#5f6368]">
                              {timeLabel}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                    <div className="p-3 border-t border-[#eef0eb] bg-[#fafbfa] space-y-2.5">
                      <p className="text-[11px] font-medium text-[#5a655e]">
                        Pick date &amp; time
                      </p>
                      <div className="grid grid-cols-2 gap-2">
                        <input
                          type="date"
                          value={customDate}
                          min={new Date(scheduleOpenedAt).toISOString().split("T")[0]}
                          onChange={(e) => setCustomDate(e.target.value)}
                          className="w-full px-2.5 py-1.5 rounded-lg border border-[#dadce0] bg-white text-[11px] text-[#1f1f1f] focus:outline-none focus:border-[#2a7de1]"
                        />
                        <input
                          type="time"
                          value={customTime}
                          onChange={(e) => setCustomTime(e.target.value)}
                          className="w-full px-2.5 py-1.5 rounded-lg border border-[#dadce0] bg-white text-[11px] text-[#1f1f1f] focus:outline-none focus:border-[#2a7de1]"
                        />
                      </div>
                      <button
                        type="button"
                        disabled={!customDate || !customTime}
                        onClick={async () => {
                          if (!to.trim()) {
                            setError("Recipient email is required.");
                            setScheduleMenuOpen(false);
                            return;
                          }
                          if (!customDate || !customTime) {
                            setError("Please select both date and time.");
                            return;
                          }
                          const chosen = new Date(`${customDate}T${customTime}`);
                          if (Number.isNaN(chosen.getTime()) || chosen.getTime() <= Date.now()) {
                            setError("Please choose a future date and time.");
                            return;
                          }
                          setScheduleMenuOpen(false);
                          setSending(true);
                          try {
                            await onScheduleSend({
                              to: to.trim(),
                              cc: cc.trim(),
                              subject: subject.trim() || "(No subject)",
                              body: editorRef.current?.innerText || "",
                              html: editorRef.current?.innerHTML || "",
                              attachments,
                              scheduledAt: chosen.toISOString(),
                            });
                            onClose();
                          } catch (err) {
                            setError(
                              err instanceof Error
                                ? err.message
                                : "Failed to schedule."
                            );
                          } finally {
                            setSending(false);
                          }
                        }}
                        className="w-full py-2 rounded-full bg-[#2a7de1] hover:bg-[#1e64c2] disabled:opacity-40 text-white text-xs font-medium cursor-pointer transition-colors shadow-sm"
                      >
                        Schedule send
                      </button>
                    </div>
                  </div>
                )}
              </div>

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
                  className="p-1.5 rounded hover:bg-[#f2f3ef] text-[#2a7de1] cursor-pointer"
                >
                  <Paperclip className="w-4 h-4" />
                </button>
              </Tooltip>

              <Tooltip content="Insert signature" side="top">
                <div className="relative">
                  <button
                    type="button"
                    onClick={() => {
                      setTplMenuOpen(false);
                      setSigMenuOpen((v) => !v);
                    }}
                    className="p-1.5 rounded hover:bg-[#f2f3ef] text-[#5a655e] cursor-pointer"
                  >
                    <FileSignature className="w-4 h-4" />
                  </button>
                  {sigMenuOpen && (
                    <div className="absolute bottom-9 left-0 z-50 w-52 bg-white rounded-2xl shadow-xl border border-[#e5e7e2] p-1.5 text-xs">
                      <p className="px-2.5 py-1 text-[10px] font-semibold text-[#5a655e] uppercase">
                        Signatures
                      </p>
                      {signatures.length === 0 ? (
                        <p className="px-2.5 py-1.5 text-[11px] text-[#5a655e]">
                          Add signatures in Settings
                        </p>
                      ) : (
                        signatures.map((s) => (
                          <button
                            key={s.id}
                            type="button"
                            onClick={() => {
                              insertTextIntoEditor(`--\n${s.content}`);
                              setSigMenuOpen(false);
                            }}
                            className="w-full text-left px-2.5 py-1.5 rounded-lg hover:bg-[#f2f3ef] text-[#181c1a] cursor-pointer truncate"
                          >
                            {s.name}
                          </button>
                        ))
                      )}
                    </div>
                  )}
                </div>
              </Tooltip>

              <Tooltip content="Insert template" side="top">
                <div className="relative">
                  <button
                    type="button"
                    onClick={() => {
                      setSigMenuOpen(false);
                      setTplMenuOpen((v) => !v);
                    }}
                    className="p-1.5 rounded hover:bg-[#f2f3ef] text-[#5a655e] cursor-pointer"
                  >
                    <FileText className="w-4 h-4" />
                  </button>
                  {tplMenuOpen && (
                    <div className="absolute bottom-9 left-0 z-50 w-56 bg-white rounded-2xl shadow-xl border border-[#e5e7e2] p-1.5 text-xs">
                      <p className="px-2.5 py-1 text-[10px] font-semibold text-[#5a655e] uppercase">
                        Templates
                      </p>
                      {cannedResponses.length === 0 ? (
                        <p className="px-2.5 py-1.5 text-[11px] text-[#5a655e]">
                          Save templates in Settings
                        </p>
                      ) : (
                        cannedResponses.map((t) => (
                          <button
                            key={t.id}
                            type="button"
                            onClick={() => {
                              insertTextIntoEditor(t.body);
                              setTplMenuOpen(false);
                            }}
                            className="w-full text-left px-2.5 py-1.5 rounded-lg hover:bg-[#f2f3ef] text-[#181c1a] cursor-pointer truncate"
                          >
                            {t.title}
                          </button>
                        ))
                      )}
                    </div>
                  )}
                </div>
              </Tooltip>

              <Tooltip content="Toggle Confidential mode" side="top">
                <button
                  type="button"
                  onClick={() => setConfidentialMode((v) => !v)}
                  className={`p-1.5 rounded cursor-pointer ${
                    confidentialMode
                      ? "bg-[#4a007e]/15 text-[#4a007e]"
                      : "hover:bg-[#f2f3ef] text-[#5a655e]"
                  }`}
                >
                  <ShieldCheck className="w-4 h-4" />
                </button>
              </Tooltip>

              <Tooltip content="Request read receipt" side="top">
                <button
                  type="button"
                  onClick={() => setReadReceipt((v) => !v)}
                  className={`px-2 py-1 rounded text-[10px] font-medium cursor-pointer ${
                    readReceipt
                      ? "bg-[#046638]/15 text-[#046638]"
                      : "hover:bg-[#f2f3ef] text-[#5a655e]"
                  }`}
                >
                  Receipt
                </button>
              </Tooltip>

              <Tooltip content="Track opens & link clicks" side="top">
                <button
                  type="button"
                  onClick={() => setTrackingEnabled((v) => !v)}
                  className={`px-2 py-1 rounded text-[10px] font-medium cursor-pointer ${
                    trackingEnabled
                      ? "bg-[#2a7de1]/15 text-[#2a7de1]"
                      : "hover:bg-[#f2f3ef] text-[#5a655e]"
                  }`}
                >
                  {trackingEnabled ? "Track: On" : "Track: Off"}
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
                className="shrink-0 p-2 rounded-full hover:bg-[#f2f3ef] text-[#4a007e] cursor-pointer"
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
