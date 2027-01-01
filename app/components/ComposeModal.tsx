"use client";

import React, { useEffect, useRef, useState } from "react";
import { motion } from "framer-motion";
import {
  X,
  ArrowLeft,
  Minus,
  Maximize2,
  Minimize2,
  Paperclip,
  Trash2,
  Bold,
  Italic,
  Underline,
  List,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Calendar,
  FileSignature,
  FileText,
  ShieldCheck,
  Sparkles,
  Users,
} from "lucide-react";
import { SmtpConfig } from "../types/mail";
import {
  CannedResponseItem,
  MailGroupItem,
  SignatureItem,
} from "./SettingsModal";
import { modalVariants, springTransition } from "../../lib/motion";
import Tooltip from "./ui/Tooltip";
import EmailSuggestDropdown, {
  filterSuggestMatches,
  type ContactSuggestionItem,
  type SuggestGroupItem,
} from "./ui/EmailSuggestDropdown";

export interface OutgoingAttachment {
  filename: string;
  content: string; // base64
  contentType: string;
  sizeBytes: number;
}

interface ComposeModalProps {
  initialDraftId?: string;
  initialTo?: string;
  initialCc?: string;
  initialBcc?: string;
  initialSubject?: string;
  initialBody?: string;
  smtpConfig: SmtpConfig;
  signatures?: SignatureItem[];
  cannedResponses?: CannedResponseItem[];
  groups?: MailGroupItem[];
  contactsByAccount?: Record<string, ContactSuggestionItem[]>;
  onSaveTemplate?: (title: string, body: string) => void;
  onClose: () => void;
  onSend: (payload: {
    draftId?: string;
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
    groupMeta?: {
      id?: number;
      name: string;
      memberCount?: number;
    };
  }) => Promise<void>;
  onSaveDraft: (payload: {
    id: string;
    from: string;
    to: string;
    cc: string;
    bcc: string;
    subject: string;
    body: string;
    html: string;
  }) => void | Promise<void>;
  onDiscardDraft?: (draftId: string) => void | Promise<void>;
  onScheduleSend?: (payload: {
    draftId?: string;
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
  initialDraftId,
  initialTo = "",
  initialCc = "",
  initialBcc = "",
  initialSubject = "",
  initialBody = "",
  smtpConfig,
  signatures = [],
  cannedResponses = [],
  groups = [],
  contactsByAccount = {},
  onSaveTemplate,
  onClose,
  onSend,
  onSaveDraft,
  onDiscardDraft,
  onScheduleSend,
}: ComposeModalProps) {
  const [from, setFrom] = useState(smtpConfig.username || "");
  const [to, setTo] = useState(initialTo);
  const [cc, setCc] = useState(initialCc);
  const [bcc, setBcc] = useState(initialBcc);
  const [showCc, setShowCc] = useState(Boolean(initialCc));
  const [showBcc, setShowBcc] = useState(Boolean(initialBcc));
  const [subject, setSubject] = useState(initialSubject);
  const [attachments, setAttachments] = useState<OutgoingAttachment[]>([]);
  const [minimized, setMinimized] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [sending, setSending] = useState(false);
  const [scheduleMenuOpen, setScheduleMenuOpen] = useState(false);
  const [sigMenuOpen, setSigMenuOpen] = useState(false);
  const [tplMenuOpen, setTplMenuOpen] = useState(false);
  const [groupMenuOpen, setGroupMenuOpen] = useState(false);
  const [focusedField, setFocusedField] = useState<"to" | "cc" | "bcc" | null>(null);
  const [suggestIndex, setSuggestIndex] = useState(0);
  const [selectedGroups, setSelectedGroups] = useState<{
    to: MailGroupItem[];
    cc: MailGroupItem[];
    bcc: MailGroupItem[];
  }>({ to: [], cc: [], bcc: [] });

  const activeFromKey = (from || smtpConfig.username || "").trim().toLowerCase();
  const activeContacts = contactsByAccount[activeFromKey] || [];
  const getLastToken = (val: string) => {
    const parts = val.split(",");
    return parts[parts.length - 1] || "";
  };
  const applyPickedEmail = (currentVal: string, pickedEmail: string) => {
    const parts = currentVal
      .split(",")
      .slice(0, -1)
      .map((s) => s.trim())
      .filter(Boolean);
    const next = Array.from(new Set([...parts, pickedEmail]));
    return `${next.join(", ")}, `;
  };
  const removeLastToken = (currentVal: string) => {
    const parts = currentVal
      .split(",")
      .slice(0, -1)
      .map((s) => s.trim())
      .filter(Boolean);
    return parts.length > 0 ? `${parts.join(", ")}, ` : "";
  };
  const getFieldSetter = (field: "to" | "cc" | "bcc") =>
    field === "to" ? setTo : field === "cc" ? setCc : setBcc;

  const addGroupToField = (
    field: "to" | "cc" | "bcc",
    grp: SuggestGroupItem | MailGroupItem
  ) => {
    const fullGroup =
      groups.find((g) => g.id === grp.id) || (grp as MailGroupItem);
    setSelectedGroups((prev) => {
      if (prev[field].some((g) => g.id === fullGroup.id)) return prev;
      return { ...prev, [field]: [...prev[field], fullGroup] };
    });
    const setter = getFieldSetter(field);
    setter((prev) => removeLastToken(prev));
    setSuggestIndex(0);
    setFocusedField(null);
    setGroupMenuOpen(false);
  };

  const removeGroupFromField = (field: "to" | "cc" | "bcc", groupId: number) => {
    setSelectedGroups((prev) => ({
      ...prev,
      [field]: prev[field].filter((g) => g.id !== groupId),
    }));
  };

  const mergeFieldRecipients = (
    textVal: string,
    fieldGroups: MailGroupItem[]
  ) => {
    const typed = textVal
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
    const fromGroups = fieldGroups.flatMap((g) => g.members || []);
    return Array.from(new Set([...typed, ...fromGroups])).join(", ");
  };

  const handleRecipientKeyDown = (
    e: React.KeyboardEvent<HTMLInputElement>,
    field: "to" | "cc" | "bcc",
    value: string,
    setter: React.Dispatch<React.SetStateAction<string>>
  ) => {
    if (e.key === "Backspace" && !value && selectedGroups[field].length > 0) {
      e.preventDefault();
      const last = selectedGroups[field][selectedGroups[field].length - 1];
      removeGroupFromField(field, last.id);
      return;
    }
    if (focusedField !== field) return;
    const matches = filterSuggestMatches(
      getLastToken(value),
      activeContacts,
      value.split(",").map((s) => s.trim()),
      groups,
      selectedGroups[field].map((g) => g.id)
    );
    if (matches.length === 0) return;

    if (e.key === "ArrowDown") {
      e.preventDefault();
      setSuggestIndex((prev) => (prev + 1) % matches.length);
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setSuggestIndex((prev) => (prev - 1 + matches.length) % matches.length);
    } else if (e.key === "Enter") {
      e.preventDefault();
      const picked = matches[suggestIndex] || matches[0];
      if (!picked) return;
      if (picked.kind === "group") {
        addGroupToField(field, picked.group);
      } else {
        setter((prev) => applyPickedEmail(prev, picked.contact.email));
        setSuggestIndex(0);
        setFocusedField(null);
      }
    } else if (e.key === "Escape") {
      e.preventDefault();
      setFocusedField(null);
    }
  };
  const [confidentialMode, setConfidentialMode] = useState(false);
  const [readReceipt] = useState(false);
  const [trackingEnabled] = useState(true);
  const [mailMergeMode, setMailMergeMode] = useState(false);
  const [mailMergeList, setMailMergeList] = useState("");
  const [draftSavedLabel, setDraftSavedLabel] = useState<string | null>(null);
  const [dragOver, setDragOver] = useState(false);
  const [scheduleStep, setScheduleStep] = useState<"presets" | "custom">("presets");
  const [calMonth, setCalMonth] = useState(() => {
    const d = new Date();
    return { year: d.getFullYear(), month: d.getMonth() };
  });
  const [customDate, setCustomDate] = useState(() => {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  });
  const [customTime, setCustomTime] = useState("11:17");
  const [scheduleOpenedAt, setScheduleOpenedAt] = useState(() => Date.now());
  const [error, setError] = useState("");
  const [scheduleErrorModal, setScheduleErrorModal] = useState<string | null>(null);

  const defaultSig = React.useMemo(() => {
    if (initialDraftId) return null;
    const isReplyOrForward =
      /^(re|fwd):/i.test(initialSubject.trim()) || Boolean(initialBody.trim());
    return isReplyOrForward
      ? signatures.find((s) => s.isDefaultReply) ||
          signatures.find((s) => s.isDefaultNew) ||
          null
      : signatures.find((s) => s.isDefaultNew) || null;
  }, [initialDraftId, initialSubject, initialBody, signatures]);

  const composedInitialBody = React.useMemo(() => {
    if (!defaultSig || defaultSig.imageUrl) return initialBody;
    if (!defaultSig.content) return initialBody;
    if (initialBody.includes(defaultSig.content)) return initialBody;
    const sigBlock = `--\n${defaultSig.content}`;
    return initialBody.trim()
      ? `${sigBlock}\n\n${initialBody}`
      : `\n\n${sigBlock}`;
  }, [initialBody, defaultSig]);

  const editorRef = useRef<HTMLDivElement | null>(null);
  const sigImgInitRef = useRef(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const schedulePopoverRef = useRef<HTMLDivElement | null>(null);
  const [activeDraftId] = useState<string>(
    () => initialDraftId || `draft-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`
  );
  const lastSavedHashRef = useRef<string>(
    initialDraftId
      ? JSON.stringify({
          to: initialTo.trim(),
          cc: initialCc.trim(),
          bcc: initialBcc.trim(),
          subject: initialSubject.trim(),
          body: initialBody.trim(),
        })
      : ""
  );

  const saveDraftIfChanged = React.useCallback(
    (force = false) => {
      const bodyText = editorRef.current?.innerText?.trim() || "";
      const bodyHtml = editorRef.current?.innerHTML || "";
      if (!to.trim() && !cc.trim() && !bcc.trim() && !subject.trim() && !bodyText) {
        return;
      }
      const nextHash = JSON.stringify({
        to: to.trim(),
        cc: cc.trim(),
        bcc: bcc.trim(),
        subject: subject.trim(),
        body: bodyText,
      });
      if (!force && nextHash === lastSavedHashRef.current) return;
      lastSavedHashRef.current = nextHash;
      void onSaveDraft({
        id: activeDraftId,
        from: from.trim(),
        to: to.trim(),
        cc: cc.trim(),
        bcc: bcc.trim(),
        subject: subject.trim() || "(No subject)",
        body: bodyText,
        html: bodyHtml,
      });
      setDraftSavedLabel("Draft saved");
    },
    [activeDraftId, from, to, cc, bcc, subject, onSaveDraft]
  );

  const handleScheduleAt = async (targetDate: Date) => {
    if (!to.trim()) {
      setError("Recipient email is required.");
      setScheduleMenuOpen(false);
      return;
    }
    if (!onScheduleSend) return;
    setScheduleMenuOpen(false);
    setSending(true);
    try {
      await onScheduleSend({
        draftId: activeDraftId,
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
      setError(err instanceof Error ? err.message : "Failed to schedule.");
    } finally {
      setSending(false);
    }
  };

  const schedulePresets = React.useMemo(() => {
    const base = new Date(scheduleOpenedAt);
    const tomorrowMorning = new Date(base);
    tomorrowMorning.setDate(tomorrowMorning.getDate() + 1);
    tomorrowMorning.setHours(8, 0, 0, 0);

    const afternoon = new Date(base);
    afternoon.setHours(13, 0, 0, 0);
    const isPastAfternoon = afternoon.getTime() <= scheduleOpenedAt;
    if (isPastAfternoon) {
      afternoon.setDate(afternoon.getDate() + 1);
    }

    const mondayMorning = new Date(base);
    const day = mondayMorning.getDay();
    const daysUntilMon = day === 0 ? 1 : 8 - day;
    mondayMorning.setDate(mondayMorning.getDate() + daysUntilMon);
    mondayMorning.setHours(8, 0, 0, 0);

    return [
      { label: "Tomorrow morning", date: tomorrowMorning },
      {
        label: isPastAfternoon ? "Tomorrow afternoon" : "This afternoon",
        date: afternoon,
      },
      { label: "Monday morning", date: mondayMorning },
    ];
  }, [scheduleOpenedAt]);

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
      saveDraftIfChanged(false);
    }, 2000);
    return () => clearInterval(timer);
  }, [saveDraftIfChanged]);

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

  const escapeHtml = (str: string) =>
    str
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");

  const buildSignatureHtml = React.useCallback((sig: SignatureItem) => {
    const textHtml = sig.content
      ? `<div>--<br/>${escapeHtml(sig.content).replace(/\n/g, "<br/>")}</div>`
      : `<div>--</div>`;
    const imgHtml = sig.imageUrl
      ? `<div style="margin-top:6px;"><img src="${sig.imageUrl}" alt="${escapeHtml(sig.name)}" style="max-height:72px;width:auto;display:block;" /></div>`
      : "";
    return `${textHtml}${imgHtml}`;
  }, []);

  useEffect(() => {
    if (sigImgInitRef.current || !editorRef.current || !defaultSig?.imageUrl) return;
    if (editorRef.current.innerText.trim().length > 0 && initialBody.trim().length === 0) {
      return; // user already started typing before preferences loaded
    }
    sigImgInitRef.current = true;
    const sigHtml = buildSignatureHtml(defaultSig);
    const bodyHtml = initialBody.trim()
      ? `${sigHtml}<br/><br/><div>${escapeHtml(initialBody).replace(/\n/g, "<br/>")}</div>`
      : `<br/><br/>${sigHtml}`;
    editorRef.current.innerHTML = bodyHtml;
  }, [defaultSig, initialBody, buildSignatureHtml]);

  const insertTextIntoEditor = (textToInsert: string) => {
    if (!editorRef.current) return;
    editorRef.current.focus();
    const current = editorRef.current.innerText.trim();
    editorRef.current.innerText = current
      ? `${current}\n\n${textToInsert}`
      : textToInsert;
  };

  const insertSignatureIntoEditor = (sig: SignatureItem) => {
    if (!editorRef.current) return;
    if (!sig.imageUrl) {
      insertTextIntoEditor(`--\n${sig.content}`);
      return;
    }
    editorRef.current.focus();
    const sigHtml = buildSignatureHtml(sig);
    const existing = editorRef.current.innerHTML.trim();
    editorRef.current.innerHTML = existing
      ? `${existing}<br/><br/>${sigHtml}`
      : sigHtml;
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    await attachFilesList(files);
    e.target.value = "";
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    const finalTo = mergeFieldRecipients(to, selectedGroups.to);
    const finalCc = mergeFieldRecipients(cc, selectedGroups.cc);
    const finalBcc = mergeFieldRecipients(bcc, selectedGroups.bcc);
    const primaryGroup =
      selectedGroups.to[0] || selectedGroups.cc[0] || selectedGroups.bcc[0];

    if (!mailMergeMode && (!finalTo || !finalTo.includes("@"))) {
      setError("Please enter a valid recipient email address or select a group.");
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
        draftId: activeDraftId,
        from: from.trim(),
        to: finalTo,
        cc: finalCc,
        bcc: finalBcc || undefined,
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
        ...(primaryGroup
          ? {
              groupMeta: {
                id: primaryGroup.id,
                name: primaryGroup.name,
                memberCount: primaryGroup.members.length,
              },
            }
          : {}),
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
              saveDraftIfChanged(false);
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
                saveDraftIfChanged(false);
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
          <div className="px-4 py-2 border-b border-[#f1f3f4] flex items-center gap-2 text-sm relative">
            <span className="text-xs text-[#5f6368] w-10 shrink-0">To</span>
            <div className="flex-1 flex flex-wrap items-center gap-1.5 min-w-0">
              {selectedGroups.to.map((grp) => (
                <span
                  key={grp.id}
                  className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full bg-[#2a7de1]/10 border border-[#2a7de1]/25 text-[#181c1a] text-xs font-medium shrink-0"
                >
                  <Users className="w-3 h-3 text-[#2a7de1] shrink-0" />
                  <span className="truncate max-w-[140px]">{grp.name}</span>
                  <span className="text-[10px] text-[#2a7de1] font-semibold">
                    ({grp.members.length})
                  </span>
                  <button
                    type="button"
                    onClick={() => removeGroupFromField("to", grp.id)}
                    className="text-[#5a655e] hover:text-[#181c1a] cursor-pointer"
                    aria-label={`Remove ${grp.name}`}
                  >
                    <X className="w-3 h-3" />
                  </button>
                </span>
              ))}
              <input
                type="text"
                value={to}
                onFocus={() => {
                  setFocusedField("to");
                  setSuggestIndex(0);
                }}
                onBlur={() => setTimeout(() => setFocusedField((f) => (f === "to" ? null : f)), 150)}
                onChange={(e) => {
                  setTo(e.target.value);
                  setFocusedField("to");
                  setSuggestIndex(0);
                }}
                onKeyDown={(e) => handleRecipientKeyDown(e, "to", to, setTo)}
                placeholder={
                  selectedGroups.to.length > 0
                    ? "Add more..."
                    : "recipient@company.com or group name"
                }
                className="flex-1 min-w-[120px] text-[13px] text-[#1f1f1f] focus:outline-none"
                autoFocus
              />
            </div>
            {focusedField === "to" && (
              <EmailSuggestDropdown
                query={getLastToken(to)}
                contacts={activeContacts}
                groups={groups}
                excludeEmails={to.split(",").map((s) => s.trim())}
                excludeGroupIds={selectedGroups.to.map((g) => g.id)}
                activeIndex={suggestIndex}
                onHoverIndex={setSuggestIndex}
                onSelect={(em) => {
                  setTo((prev) => applyPickedEmail(prev, em));
                  setSuggestIndex(0);
                  setFocusedField(null);
                }}
                onSelectGroup={(grp) => addGroupToField("to", grp)}
              />
            )}
            <div className="flex items-center gap-1.5">
              {groups.length > 0 && (
                <div className="relative">
                  <button
                    type="button"
                    onClick={() => setGroupMenuOpen((v) => !v)}
                    className={`inline-flex items-center gap-1 text-xs px-2 py-0.5 rounded-full border cursor-pointer transition-colors ${
                      groupMenuOpen
                        ? "border-[#2a7de1] bg-[#2a7de1]/10 text-[#2a7de1] font-semibold"
                        : "border-[#e5e7e2] text-[#5f6368] hover:text-[#1f1f1f] hover:bg-[#f8f8f6]"
                    }`}
                  >
                    <Users className="w-3 h-3" />
                    <span>Groups</span>
                  </button>
                  {groupMenuOpen && (
                    <div className="absolute right-0 top-7 z-50 w-64 bg-white rounded-2xl shadow-xl border border-[#e5e7e2] p-1.5 text-xs">
                      <p className="px-2.5 py-1 text-[10px] font-semibold text-[#5a655e] uppercase">
                        Select Group
                      </p>
                      <div className="max-h-52 overflow-y-auto divide-y divide-[#f2f3ef]">
                        {groups.map((grp) => (
                          <button
                            key={grp.id}
                            type="button"
                            onClick={() => addGroupToField("to", grp)}
                            className="w-full text-left px-2.5 py-2 rounded-xl hover:bg-[#f8f8f6] flex items-center gap-2.5 cursor-pointer"
                          >
                            {grp.imageUrl ? (
                              /* eslint-disable-next-line @next/next/no-img-element */
                              <img
                                src={grp.imageUrl}
                                alt={grp.name}
                                className="w-6 h-6 rounded-lg object-cover shrink-0"
                              />
                            ) : (
                              <span className="w-6 h-6 rounded-lg bg-[#2a7de1]/10 text-[#2a7de1] flex items-center justify-center text-[10px] font-bold shrink-0">
                                {grp.name.slice(0, 2).toUpperCase()}
                              </span>
                            )}
                            <div className="min-w-0 flex-1">
                              <p className="font-semibold text-[#181c1a] truncate">
                                {grp.name}
                              </p>
                              <p className="text-[10px] text-[#5a655e] truncate">
                                {grp.members.length} member{grp.members.length === 1 ? "" : "s"}
                              </p>
                            </div>
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              )}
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
            <div className="px-4 py-2 border-b border-[#f1f3f4] flex items-center gap-2 text-sm relative">
              <span className="text-xs text-[#5f6368] w-10 shrink-0">Cc</span>
              <div className="flex-1 flex flex-wrap items-center gap-1.5 min-w-0">
                {selectedGroups.cc.map((grp) => (
                  <span
                    key={grp.id}
                    className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full bg-[#2a7de1]/10 border border-[#2a7de1]/25 text-[#181c1a] text-xs font-medium shrink-0"
                  >
                    <Users className="w-3 h-3 text-[#2a7de1] shrink-0" />
                    <span className="truncate max-w-[140px]">{grp.name}</span>
                    <span className="text-[10px] text-[#2a7de1] font-semibold">
                      ({grp.members.length})
                    </span>
                    <button
                      type="button"
                      onClick={() => removeGroupFromField("cc", grp.id)}
                      className="text-[#5a655e] hover:text-[#181c1a] cursor-pointer"
                      aria-label={`Remove ${grp.name}`}
                    >
                      <X className="w-3 h-3" />
                    </button>
                  </span>
                ))}
                <input
                  type="text"
                  value={cc}
                  onFocus={() => {
                    setFocusedField("cc");
                    setSuggestIndex(0);
                  }}
                  onBlur={() => setTimeout(() => setFocusedField((f) => (f === "cc" ? null : f)), 150)}
                  onChange={(e) => {
                    setCc(e.target.value);
                    setFocusedField("cc");
                    setSuggestIndex(0);
                  }}
                  onKeyDown={(e) => handleRecipientKeyDown(e, "cc", cc, setCc)}
                  placeholder={selectedGroups.cc.length > 0 ? "Add more..." : "cc@company.com"}
                  className="flex-1 min-w-[120px] text-[13px] text-[#1f1f1f] focus:outline-none"
                />
              </div>
              {focusedField === "cc" && (
                <EmailSuggestDropdown
                  query={getLastToken(cc)}
                  contacts={activeContacts}
                  groups={groups}
                  excludeEmails={cc.split(",").map((s) => s.trim())}
                  excludeGroupIds={selectedGroups.cc.map((g) => g.id)}
                  activeIndex={suggestIndex}
                  onHoverIndex={setSuggestIndex}
                  onSelect={(em) => {
                    setCc((prev) => applyPickedEmail(prev, em));
                    setSuggestIndex(0);
                    setFocusedField(null);
                  }}
                  onSelectGroup={(grp) => addGroupToField("cc", grp)}
                />
              )}
            </div>
          )}

          {/* Bcc */}
          {showBcc && (
            <div className="px-4 py-2 border-b border-[#f1f3f4] flex items-center gap-2 text-sm relative">
              <span className="text-xs text-[#5f6368] w-10 shrink-0">Bcc</span>
              <div className="flex-1 flex flex-wrap items-center gap-1.5 min-w-0">
                {selectedGroups.bcc.map((grp) => (
                  <span
                    key={grp.id}
                    className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full bg-[#2a7de1]/10 border border-[#2a7de1]/25 text-[#181c1a] text-xs font-medium shrink-0"
                  >
                    <Users className="w-3 h-3 text-[#2a7de1] shrink-0" />
                    <span className="truncate max-w-[140px]">{grp.name}</span>
                    <span className="text-[10px] text-[#2a7de1] font-semibold">
                      ({grp.members.length})
                    </span>
                    <button
                      type="button"
                      onClick={() => removeGroupFromField("bcc", grp.id)}
                      className="text-[#5a655e] hover:text-[#181c1a] cursor-pointer"
                      aria-label={`Remove ${grp.name}`}
                    >
                      <X className="w-3 h-3" />
                    </button>
                  </span>
                ))}
                <input
                  type="text"
                  value={bcc}
                  onFocus={() => {
                    setFocusedField("bcc");
                    setSuggestIndex(0);
                  }}
                  onBlur={() => setTimeout(() => setFocusedField((f) => (f === "bcc" ? null : f)), 150)}
                  onChange={(e) => {
                    setBcc(e.target.value);
                    setFocusedField("bcc");
                    setSuggestIndex(0);
                  }}
                  onKeyDown={(e) => handleRecipientKeyDown(e, "bcc", bcc, setBcc)}
                  placeholder={selectedGroups.bcc.length > 0 ? "Add more..." : "bcc@company.com"}
                  className="flex-1 min-w-[120px] text-[13px] text-[#1f1f1f] focus:outline-none"
                />
              </div>
              {focusedField === "bcc" && (
                <EmailSuggestDropdown
                  query={getLastToken(bcc)}
                  contacts={activeContacts}
                  groups={groups}
                  excludeEmails={bcc.split(",").map((s) => s.trim())}
                  excludeGroupIds={selectedGroups.bcc.map((g) => g.id)}
                  activeIndex={suggestIndex}
                  onHoverIndex={setSuggestIndex}
                  onSelect={(em) => {
                    setBcc((prev) => applyPickedEmail(prev, em));
                    setSuggestIndex(0);
                    setFocusedField(null);
                  }}
                  onSelectGroup={(grp) => addGroupToField("bcc", grp)}
                />
              )}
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
              {composedInitialBody}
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
                className="relative shrink-0 mr-1"
              >
                <div className="inline-flex items-stretch h-9 rounded-full overflow-hidden bg-[#0b57d0] shadow-sm">
                  <button
                    type="submit"
                    disabled={sending}
                    className={`inline-flex items-center justify-center h-9 pl-5 bg-[#0b57d0] hover:bg-[#0842a0] disabled:opacity-50 text-white text-[14px] font-medium transition-colors cursor-pointer whitespace-nowrap ${
                      onScheduleSend ? "pr-4" : "pr-5"
                    }`}
                  >
                    <span>{sending ? "Sending..." : "Send"}</span>
                  </button>
                  {onScheduleSend && (
                    <button
                      type="button"
                      disabled={sending}
                      onClick={() => {
                        setError("");
                        if (!to.trim() || !to.includes("@")) {
                          setScheduleErrorModal(
                            "Please enter a valid recipient email address in the To field before scheduling."
                          );
                          return;
                        }
                        const bodyText = editorRef.current?.innerText?.trim() || "";
                        if (!bodyText && attachments.length === 0) {
                          setScheduleErrorModal(
                            "Please type a message before scheduling send."
                          );
                          return;
                        }
                        const now = Date.now();
                        const d = new Date(now);
                        const inOneHour = new Date(now + 60 * 60 * 1000);
                        setScheduleOpenedAt(now);
                        setScheduleStep("presets");
                        setCalMonth({ year: d.getFullYear(), month: d.getMonth() });
                        setCustomDate(
                          `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`
                        );
                        setCustomTime(
                          `${String(inOneHour.getHours()).padStart(2, "0")}:${String(inOneHour.getMinutes()).padStart(2, "0")}`
                        );
                        setScheduleMenuOpen(true);
                      }}
                      title="More send options"
                      aria-label="Schedule send options"
                      aria-expanded={scheduleMenuOpen}
                      className="inline-flex items-center justify-center h-9 pl-2.5 pr-3.5 bg-[#0b57d0] hover:bg-[#0842a0] border-l border-white/25 disabled:opacity-50 text-white cursor-pointer transition-colors"
                    >
                      <ChevronDown className="w-3.5 h-3.5 shrink-0" />
                    </button>
                  )}
                </div>

                {scheduleMenuOpen && onScheduleSend && (
                  <div
                    className="fixed inset-0 z-[100] bg-black/35 flex items-center justify-center p-4"
                    onMouseDown={(e) => {
                      if (e.target === e.currentTarget) setScheduleMenuOpen(false);
                    }}
                  >
                    {scheduleStep === "presets" ? (
                      <div className="w-[330px] max-w-full bg-white rounded-[28px] shadow-2xl overflow-hidden text-[#1f1f1f]">
                        <div className="px-6 pt-5 pb-3 flex items-start justify-between">
                          <div>
                            <h3 className="text-[22px] font-normal leading-tight text-[#1f1f1f]">
                              Schedule send
                            </h3>
                            <p className="text-xs text-[#444746] mt-1">
                              {Intl.DateTimeFormat(undefined, { timeZoneName: "long" })
                                .formatToParts(new Date(scheduleOpenedAt))
                                .find((p) => p.type === "timeZoneName")?.value || "Local Time"}
                            </p>
                          </div>
                          <button
                            type="button"
                            onClick={() => setScheduleMenuOpen(false)}
                            className="p-1.5 -mr-1.5 -mt-1 rounded-full hover:bg-[#f2f2f2] text-[#444746] cursor-pointer transition-colors"
                            aria-label="Close schedule send"
                          >
                            <X className="w-5 h-5" />
                          </button>
                        </div>

                        <div className="py-1">
                          {schedulePresets.map((preset) => {
                            const formatted = `${preset.date.toLocaleDateString("en-US", {
                              month: "short",
                              day: "numeric",
                            })}, ${preset.date.toLocaleTimeString("en-US", {
                              hour: "numeric",
                              minute: "2-digit",
                            })}`;
                            return (
                              <button
                                key={preset.label}
                                type="button"
                                onClick={() => handleScheduleAt(preset.date)}
                                className="w-full px-6 py-3 hover:bg-[#f2f2f2] flex items-center justify-between text-left text-sm cursor-pointer transition-colors"
                              >
                                <span className="text-[#1f1f1f]">{preset.label}</span>
                                <span className="text-[#5f6368] text-[13px]">{formatted}</span>
                              </button>
                            );
                          })}
                        </div>

                        <div className="border-t border-[#e0e2e0]">
                          <button
                            type="button"
                            onClick={() => setScheduleStep("custom")}
                            className="w-full px-6 py-3.5 hover:bg-[#f2f2f2] flex items-center gap-3.5 text-left text-sm text-[#1f1f1f] cursor-pointer transition-colors"
                          >
                            <Calendar className="w-4 h-4 text-[#444746]" />
                            <span>Pick date &amp; time</span>
                          </button>
                        </div>
                      </div>
                    ) : (
                      <div className="w-[460px] max-w-full bg-white rounded-[28px] shadow-2xl p-6 text-[#1f1f1f]">
                        <h3 className="text-[22px] font-normal leading-tight text-[#1f1f1f] mb-5">
                          Pick date &amp; time
                        </h3>

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-6 items-start">
                          {/* Left: Calendar */}
                          <div>
                            <div className="flex items-center justify-between mb-3 px-1">
                              <span className="text-sm font-medium text-[#1f1f1f]">
                                {new Date(calMonth.year, calMonth.month, 1).toLocaleDateString(
                                  "en-US",
                                  { month: "long", year: "numeric" }
                                )}
                              </span>
                              <div className="flex items-center gap-1">
                                <button
                                  type="button"
                                  onClick={() =>
                                    setCalMonth((prev) =>
                                      prev.month === 0
                                        ? { year: prev.year - 1, month: 11 }
                                        : { year: prev.year, month: prev.month - 1 }
                                    )
                                  }
                                  className="p-1.5 rounded-full hover:bg-[#f2f2f2] text-[#444746] cursor-pointer"
                                  aria-label="Previous month"
                                >
                                  <ChevronLeft className="w-4 h-4" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() =>
                                    setCalMonth((prev) =>
                                      prev.month === 11
                                        ? { year: prev.year + 1, month: 0 }
                                        : { year: prev.year, month: prev.month + 1 }
                                    )
                                  }
                                  className="p-1.5 rounded-full hover:bg-[#f2f2f2] text-[#444746] cursor-pointer"
                                  aria-label="Next month"
                                >
                                  <ChevronRight className="w-4 h-4" />
                                </button>
                              </div>
                            </div>

                            <div className="grid grid-cols-7 text-center text-[11px] font-medium text-[#444746] mb-1">
                              {["S", "M", "T", "W", "T", "F", "S"].map((d, i) => (
                                <div key={`${d}-${i}`} className="py-1">
                                  {d}
                                </div>
                              ))}
                            </div>

                            <div className="grid grid-cols-7 gap-y-0.5 text-center text-xs">
                              {(() => {
                                const firstDay = new Date(calMonth.year, calMonth.month, 1).getDay();
                                const daysInMonth = new Date(
                                  calMonth.year,
                                  calMonth.month + 1,
                                  0
                                ).getDate();
                                const prevMonthDays = new Date(
                                  calMonth.year,
                                  calMonth.month,
                                  0
                                ).getDate();
                                const todayStart = new Date(scheduleOpenedAt);
                                todayStart.setHours(0, 0, 0, 0);

                                const cells: {
                                  date: Date;
                                  inMonth: boolean;
                                }[] = [];

                                for (let i = firstDay - 1; i >= 0; i--) {
                                  cells.push({
                                    date: new Date(
                                      calMonth.year,
                                      calMonth.month - 1,
                                      prevMonthDays - i
                                    ),
                                    inMonth: false,
                                  });
                                }
                                for (let d = 1; d <= daysInMonth; d++) {
                                  cells.push({
                                    date: new Date(calMonth.year, calMonth.month, d),
                                    inMonth: true,
                                  });
                                }
                                while (cells.length < 42) {
                                  const nextDay = cells.length - (firstDay + daysInMonth) + 1;
                                  cells.push({
                                    date: new Date(calMonth.year, calMonth.month + 1, nextDay),
                                    inMonth: false,
                                  });
                                }

                                return cells.map((cell, idx) => {
                                  const iso = `${cell.date.getFullYear()}-${String(
                                    cell.date.getMonth() + 1
                                  ).padStart(2, "0")}-${String(cell.date.getDate()).padStart(
                                    2,
                                    "0"
                                  )}`;
                                  const isSelected = iso === customDate;
                                  const isPast = cell.date.getTime() < todayStart.getTime();
                                  return (
                                    <button
                                      key={idx}
                                      type="button"
                                      disabled={isPast}
                                      onClick={() => {
                                        setCustomDate(iso);
                                        if (!cell.inMonth) {
                                          setCalMonth({
                                            year: cell.date.getFullYear(),
                                            month: cell.date.getMonth(),
                                          });
                                        }
                                      }}
                                      className={`w-7 h-7 mx-auto rounded-full flex items-center justify-center transition-colors ${
                                        isSelected
                                          ? "bg-[#0b57d0] text-white font-medium"
                                          : isPast
                                          ? "text-[#c4c7c5] cursor-not-allowed"
                                          : cell.inMonth
                                          ? "text-[#1f1f1f] hover:bg-[#e8f0fe] cursor-pointer"
                                          : "text-[#747775] hover:bg-[#f2f2f2] cursor-pointer"
                                      }`}
                                    >
                                      {cell.date.getDate()}
                                    </button>
                                  );
                                });
                              })()}
                            </div>
                          </div>

                          {/* Right: Date & Time display/inputs */}
                          <div className="space-y-4 pt-1">
                            <div className="border border-[#747775] rounded-lg px-3.5 py-3 text-sm text-[#1f1f1f] bg-white">
                              {customDate
                                ? new Date(`${customDate}T00:00:00`).toLocaleDateString("en-US", {
                                    month: "short",
                                    day: "numeric",
                                    year: "numeric",
                                  })
                                : "Select date"}
                            </div>

                            <div className="border border-[#747775] focus-within:border-[#0b57d0] focus-within:ring-1 focus-within:ring-[#0b57d0] rounded-lg px-3.5 py-2.5 bg-white">
                              <input
                                type="time"
                                value={customTime}
                                onChange={(e) => setCustomTime(e.target.value)}
                                className="w-full text-sm text-[#1f1f1f] bg-transparent focus:outline-none cursor-pointer"
                              />
                            </div>
                          </div>
                        </div>

                        <div className="flex items-center justify-end gap-2 mt-6">
                          <button
                            type="button"
                            onClick={() => setScheduleStep("presets")}
                            className="px-4 py-2 rounded-full text-sm font-medium text-[#0b57d0] hover:bg-[#0b57d0]/10 cursor-pointer transition-colors"
                          >
                            Cancel
                          </button>
                          <button
                            type="button"
                            disabled={!customDate || !customTime}
                            onClick={async () => {
                              if (!to.trim()) {
                                setError("Recipient email is required.");
                                setScheduleMenuOpen(false);
                                return;
                              }
                              const chosen = new Date(`${customDate}T${customTime}`);
                              if (
                                Number.isNaN(chosen.getTime()) ||
                                chosen.getTime() <= Date.now()
                              ) {
                                setError("Please choose a future date and time.");
                                return;
                              }
                              setScheduleMenuOpen(false);
                              setSending(true);
                              try {
                                await onScheduleSend({
                                  draftId: activeDraftId,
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
                                  err instanceof Error ? err.message : "Failed to schedule."
                                );
                              } finally {
                                setSending(false);
                              }
                            }}
                            className="px-6 py-2 rounded-full bg-[#0b57d0] hover:bg-[#0842a0] disabled:opacity-40 text-white text-sm font-medium cursor-pointer transition-colors shadow-sm"
                          >
                            Schedule send
                          </button>
                        </div>
                      </div>
                    )}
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
                              insertSignatureIntoEditor(s);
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
                      {onSaveTemplate && (
                        <div className="border-t border-[#e5e7e2] mt-1 pt-1">
                          <button
                            type="button"
                            onClick={() => {
                              const currentBody =
                                editorRef.current?.innerText?.trim() || "";
                              if (!currentBody) {
                                setError("Write a message first to save as template.");
                                setTplMenuOpen(false);
                                return;
                              }
                              const title =
                                subject.trim() ||
                                currentBody.split(/\r?\n/)[0].slice(0, 32) ||
                                "Saved Template";
                              onSaveTemplate(title, currentBody);
                              setTplMenuOpen(false);
                            }}
                            className="w-full text-left px-2.5 py-1.5 rounded-lg hover:bg-[#2a7de1]/10 text-[#2a7de1] font-medium cursor-pointer"
                          >
                            + Save current as template
                          </button>
                        </div>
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
            </div>

            <Tooltip content="Discard draft" side="top">
              <button
                type="button"
                onClick={() => {
                  if (onDiscardDraft) {
                    void onDiscardDraft(activeDraftId);
                  }
                  onClose();
                }}
                className="shrink-0 p-2 rounded-full hover:bg-[#f2f3ef] text-[#4a007e] cursor-pointer"
              >
                <Trash2 className="w-4 h-4" />
              </button>
            </Tooltip>
          </div>
        </form>
      )}

      {scheduleErrorModal && (
        <div
          className="fixed inset-0 z-[110] bg-black/35 flex items-center justify-center p-4"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) setScheduleErrorModal(null);
          }}
        >
          <div className="w-[340px] max-w-full bg-white rounded-[24px] shadow-2xl p-6 text-[#1f1f1f]">
            <h3 className="text-lg font-medium text-[#1f1f1f]">
              Cannot schedule send
            </h3>
            <p className="text-sm text-[#444746] mt-2 leading-relaxed">
              {scheduleErrorModal}
            </p>
            <div className="flex justify-end mt-5">
              <button
                type="button"
                onClick={() => setScheduleErrorModal(null)}
                className="px-5 py-2 rounded-full bg-[#0b57d0] hover:bg-[#0842a0] text-white text-sm font-medium cursor-pointer transition-colors"
              >
                OK
              </button>
            </div>
          </div>
        </div>
      )}
    </motion.div>
  );
}
