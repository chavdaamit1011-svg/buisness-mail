"use client";

import React, { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { AnimatePresence, motion } from "framer-motion";
import {
  RotateCw,
  Trash2,
  MailOpen,
  Mail,
  Archive,
  Star,
  Paperclip,
  Inbox,
  Users,
  Bell,
  Columns2,
  Rows3,
  Pencil,
  Tag,
  Check,
  Reply,
  Forward,
  FolderInput,
  ChevronLeft,
  ChevronRight,
  Search,
  Plus,
  AlertOctagon,
  Clock,
  Bookmark,
  Pin,
  Sparkles,
} from "lucide-react";
import { BusinessLabel, CategoryTab, EmailMessage, FolderId } from "../types/mail";
import { hoverScaleProps, springTransition } from "../../lib/motion";
import Tooltip from "./ui/Tooltip";

function renderSnippetLinks(snippet: string) {
  return snippet.split(/(https?:\/\/[^\s<]+)/gi).map((part, index) => {
    if (!/^https?:\/\//i.test(part)) {
      return <React.Fragment key={index}>{part}</React.Fragment>;
    }
    return (
      <a
        key={index}
        href={part}
        target="_blank"
        rel="noopener noreferrer"
        className="text-[#2a7de1] hover:underline"
        onClick={(event) => event.stopPropagation()}
      >
        {part}
      </a>
    );
  });
}

interface EmailListProps {
  emails: EmailMessage[];
  allInboxEmails?: EmailMessage[];
  labels: BusinessLabel[];
  activeFolder: FolderId;
  activeCategory: CategoryTab;
  onSelectCategory: (cat: CategoryTab) => void;
  selectedIds: string[];
  onToggleSelect: (id: string) => void;
  onToggleSelectAll: () => void;
  activeEmailId: string | null;
  onOpenEmail: (id: string) => void;
  onToggleStar: (id: string, e: React.MouseEvent) => void;
  onDeleteEmails: (ids: string[]) => void;
  onArchiveEmails: (ids: string[]) => void;
  onMarkRead: (ids: string[], read: boolean) => void;
  onToggleMessageLabel?: (messageIds: string[], labelId: string) => void;
  onReplyEmail?: (email: EmailMessage) => void;
  onForwardEmail?: (email: EmailMessage) => void;
  onMoveToLabel?: (messageIds: string[], labelId: string) => void;
  onMoveToFolder?: (messageIds: string[], folder: "spam" | "trash") => void;
  onCreateLabel?: () => void;
  onFindFromSender?: (senderEmail: string) => void;
  onSnoozeEmails?: (ids: string[], snoozedUntil: string) => void;
  onUnsnoozeEmails?: (ids: string[]) => void;
  onToggleImportant?: (id: string) => void;
  onCancelSchedule?: (id: string) => void;
  onTogglePin?: (id: string) => void;
  onSweepSender?: (senderEmail: string) => void;
  density?: "comfortable" | "cozy" | "compact";
  onRefresh: () => void;
  onCompose?: () => void;
  isLoading?: boolean;
  isSyncing?: boolean;
  splitPane: boolean;
  onToggleSplitPane: () => void;
  currentPage?: number;
  pageSize?: number;
  totalCount?: number;
  categoryCounts?: Partial<Record<CategoryTab, number>>;
  onPageChange?: (page: number) => void;
}

const CATEGORY_TABS: {
  id: CategoryTab;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}[] = [
  { id: "primary", label: "Primary", icon: Inbox },
  { id: "promotions", label: "Promotions", icon: Tag },
  { id: "social", label: "Social", icon: Users },
  { id: "updates", label: "Updates", icon: Bell },
];

const AVATAR_BG_COLORS = [
  "bg-[#2a7de1]",
  "bg-[#0f9d58]",
  "bg-[#db4437]",
  "bg-[#f4b400]",
  "bg-[#ab47bc]",
  "bg-[#00acc1]",
  "bg-[#ff7043]",
  "bg-[#5c6bc0]",
];

function SenderRowAvatar({
  name,
  email,
  avatarUrl,
}: {
  name: string;
  email: string;
  avatarUrl?: string;
}) {
  const [imgFailed, setImgFailed] = React.useState(false);
  const label = (name || email || "?").trim();
  const initial = (label[0] || "?").toUpperCase();
  let hash = 0;
  for (let i = 0; i < label.length; i++) {
    hash = (hash * 31 + label.charCodeAt(i)) | 0;
  }
  const colorClass = AVATAR_BG_COLORS[Math.abs(hash) % AVATAR_BG_COLORS.length];

  if (avatarUrl && !imgFailed) {
    const isBrandFavicon = avatarUrl.includes("google.com/s2/favicons");
    return (
      <span className="w-7 h-7 rounded-full bg-white border border-[#e5e7e2] overflow-hidden flex items-center justify-center shrink-0">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={avatarUrl}
          alt=""
          loading="lazy"
          onError={() => setImgFailed(true)}
          className={
            isBrandFavicon
              ? "w-full h-full object-contain p-1"
              : "w-full h-full object-cover"
          }
        />
      </span>
    );
  }
  return (
    <span
      className={`w-7 h-7 rounded-full ${colorClass} text-white text-[11px] font-semibold flex items-center justify-center shrink-0`}
      aria-hidden="true"
    >
      {initial}
    </span>
  );
}

export default function EmailList({
  emails,
  allInboxEmails,
  labels,
  activeFolder,
  activeCategory,
  onSelectCategory,
  selectedIds,
  onToggleSelect,
  onToggleSelectAll,
  activeEmailId,
  onOpenEmail,
  onToggleStar,
  onDeleteEmails,
  onArchiveEmails,
  onMarkRead,
  onToggleMessageLabel,
  onReplyEmail,
  onForwardEmail,
  onMoveToLabel,
  onMoveToFolder,
  onCreateLabel,
  onFindFromSender,
  onSnoozeEmails,
  onUnsnoozeEmails,
  onToggleImportant,
  onCancelSchedule,
  onTogglePin,
  onSweepSender,
  density = "comfortable",
  onRefresh,
  onCompose,
  isLoading = false,
  isSyncing = false,
  splitPane,
  onToggleSplitPane,
  currentPage = 1,
  pageSize = 50,
  totalCount,
  categoryCounts,
  onPageChange,
}: EmailListProps) {
  const [nowMs] = useState(() => Date.now());
  const [labelMenuOpen, setLabelMenuOpen] = useState(false);
  const labelMenuRef = useRef<HTMLDivElement | null>(null);
  const [contextMenu, setContextMenu] = useState<{
    email: EmailMessage;
    targetIds: string[];
    x: number;
    y: number;
  } | null>(null);
  const [contextSubmenu, setContextSubmenu] = useState<"move" | "label" | "snooze" | null>(null);
  const [submenuSearch, setSubmenuSearch] = useState("");
  const [customSnoozeAt, setCustomSnoozeAt] = useState("");
  const contextMenuRef = useRef<HTMLDivElement | null>(null);
  const submenuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!labelMenuOpen) return;
    const handleOutside = (e: MouseEvent) => {
      if (
        labelMenuRef.current &&
        !labelMenuRef.current.contains(e.target as Node)
      ) {
        setLabelMenuOpen(false);
      }
    };
    document.addEventListener("mousedown", handleOutside);
    return () => document.removeEventListener("mousedown", handleOutside);
  }, [labelMenuOpen]);

  useEffect(() => {
    if (!contextMenu) return;
    const close = () => {
      setContextMenu(null);
      setContextSubmenu(null);
      setSubmenuSearch("");
    };
    const handleOutside = (e: MouseEvent) => {
      if (
        contextMenuRef.current &&
        !contextMenuRef.current.contains(e.target as Node)
      ) {
        close();
      }
    };
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") close();
    };
    document.addEventListener("mousedown", handleOutside);
    document.addEventListener("keydown", handleKey);
    return () => {
      document.removeEventListener("mousedown", handleOutside);
      document.removeEventListener("keydown", handleKey);
    };
  }, [contextMenu]);

  const handleRowContextMenu = (e: React.MouseEvent, email: EmailMessage) => {
    e.preventDefault();
    const targetIds = selectedIds.includes(email.id) ? selectedIds : [email.id];
    setContextMenu({
      email,
      targetIds,
      x: e.clientX,
      y: e.clientY,
    });
    setContextSubmenu(null);
    setSubmenuSearch("");
  };

  useLayoutEffect(() => {
    const el = contextMenuRef.current;
    if (!contextMenu || !el) return;
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const rect = el.getBoundingClientRect();

    let nextX = contextMenu.x;
    let nextY = contextMenu.y;

    if (nextX + rect.width > vw - 8) {
      nextX = Math.max(8, contextMenu.x - rect.width);
      if (nextX + rect.width > vw - 8) {
        nextX = Math.max(8, vw - rect.width - 8);
      }
    }
    if (nextY + rect.height > vh - 8) {
      nextY = Math.max(8, contextMenu.y - rect.height);
      if (nextY + rect.height > vh - 8) {
        nextY = Math.max(8, vh - rect.height - 8);
      }
    }

    el.style.left = `${Math.max(8, nextX)}px`;
    el.style.top = `${Math.max(8, nextY)}px`;
  }, [contextMenu]);

  useLayoutEffect(() => {
    const sub = submenuRef.current;
    if (!contextSubmenu || !sub) return;
    sub.style.top = "0px";
    sub.style.left = "100%";
    sub.style.right = "auto";
    sub.style.marginLeft = "4px";
    sub.style.marginRight = "0px";

    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const rect = sub.getBoundingClientRect();

    if (rect.right > vw - 8) {
      sub.style.left = "auto";
      sub.style.right = "100%";
      sub.style.marginLeft = "0px";
      sub.style.marginRight = "4px";
    }
    if (rect.bottom > vh - 8) {
      const overflowY = rect.bottom - (vh - 8);
      sub.style.top = `${-Math.min(overflowY, rect.top - 8)}px`;
    }
  }, [contextSubmenu, submenuSearch]);

  const closeContextMenu = () => {
    setContextMenu(null);
    setContextSubmenu(null);
    setSubmenuSearch("");
  };

  const filteredSubmenuLabels = labels.filter((l) =>
    l.name.toLowerCase().includes(submenuSearch.trim().toLowerCase())
  );

  const allSelected =
    emails.length > 0 && selectedIds.length === emails.length;

  return (
    <div className="flex flex-col h-full bg-white/82 rounded-3xl border border-[#e5e7e2]/90 shadow-[0_8px_32px_rgba(24,28,26,0.05)] overflow-hidden">
      {/* Spatial Action Toolbar */}
      <div className="h-14 px-4 flex items-center justify-between border-b border-[#e5e7e2]/70 bg-white/85 shrink-0">
        <div className="flex items-center gap-1.5">
          <Tooltip content={allSelected ? "Deselect all" : "Select all"} side="bottom">
            <button
              onClick={onToggleSelectAll}
              className="p-2 rounded-xl hover:bg-[#f2f3ef] flex items-center cursor-pointer transition-colors"
            >
              <input
                type="checkbox"
                checked={allSelected}
                onChange={() => {}}
                className="w-4 h-4 accent-[#2a7de1] cursor-pointer rounded"
              />
            </button>
          </Tooltip>

          {selectedIds.length > 0 ? (
            <div className="flex items-center gap-1 ml-1 px-2 py-1 rounded-2xl bg-[#f8f8f6] border border-[#e5e7e2]">
              <Tooltip content="Archive selected" side="bottom">
                <motion.button
                  {...hoverScaleProps}
                  onClick={() => onArchiveEmails(selectedIds)}
                  className="p-1.5 rounded-xl hover:bg-white text-[#046638] cursor-pointer"
                >
                  <Archive className="w-4 h-4" />
                </motion.button>
              </Tooltip>
              <Tooltip content="Delete selected" side="bottom">
                <motion.button
                  {...hoverScaleProps}
                  onClick={() => onDeleteEmails(selectedIds)}
                  className="p-1.5 rounded-xl hover:bg-white text-[#4a007e] cursor-pointer"
                >
                  <Trash2 className="w-4 h-4" />
                </motion.button>
              </Tooltip>
              <Tooltip content="Mark as read" side="bottom">
                <motion.button
                  {...hoverScaleProps}
                  onClick={() => onMarkRead(selectedIds, true)}
                  className="p-1.5 rounded-xl hover:bg-white text-[#046638] cursor-pointer"
                >
                  <MailOpen className="w-4 h-4" />
                </motion.button>
              </Tooltip>
              <Tooltip content="Mark as unread" side="bottom">
                <motion.button
                  {...hoverScaleProps}
                  onClick={() => onMarkRead(selectedIds, false)}
                  className="p-1.5 rounded-xl hover:bg-white text-[#2a7de1] cursor-pointer"
                >
                  <Mail className="w-4 h-4" />
                </motion.button>
              </Tooltip>
              {onToggleMessageLabel && labels.length > 0 && (
                <div className="relative" ref={labelMenuRef}>
                  <Tooltip content="Labels" side="bottom">
                    <motion.button
                      {...hoverScaleProps}
                      onClick={() => setLabelMenuOpen((v) => !v)}
                      className="p-1.5 rounded-xl hover:bg-white text-[#181c1a] cursor-pointer"
                    >
                      <Tag className="w-4 h-4" />
                    </motion.button>
                  </Tooltip>
                  {labelMenuOpen && (
                    <div className="absolute left-0 top-9 z-40 w-52 bg-white rounded-2xl shadow-xl border border-[#e5e7e2] py-1.5">
                      <div className="px-3 py-1 text-[11px] font-medium text-[#5a655e] border-b border-[#e5e7e2]/70">
                        Label as:
                      </div>
                      <div className="max-h-56 overflow-y-auto py-1">
                        {labels.map((lbl) => {
                          const allHave = selectedIds.every((id) =>
                            emails
                              .find((m) => m.id === id)
                              ?.labels.includes(lbl.id)
                          );
                          return (
                            <button
                              key={lbl.id}
                              type="button"
                              onClick={() => {
                                onToggleMessageLabel(selectedIds, lbl.id);
                              }}
                              className="w-full px-3 py-1.5 flex items-center justify-between text-xs text-[#181c1a] hover:bg-[#f2f3ef] cursor-pointer"
                            >
                              <span className="flex items-center gap-2 truncate">
                                <span
                                  className="w-2.5 h-2.5 rounded-full shrink-0"
                                  style={{ backgroundColor: lbl.color }}
                                />
                                <span className="truncate">{lbl.name}</span>
                              </span>
                              {allHave && (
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
              <span className="ml-1.5 pr-1 text-xs font-semibold text-[#2a7de1]">
                {selectedIds.length} selected
              </span>
            </div>
          ) : (
            <Tooltip content={isSyncing ? "Syncing..." : "Refresh mailbox"} side="bottom">
              <motion.button
                {...hoverScaleProps}
                onClick={onRefresh}
                className="p-2 rounded-xl hover:bg-[#f2f3ef] text-[#2a7de1] cursor-pointer transition-colors"
              >
                <RotateCw className={`w-4 h-4 ${isSyncing ? "animate-spin" : ""}`} />
              </motion.button>
            </Tooltip>
          )}
        </div>

        <div className="flex items-center gap-2.5">
          {(() => {
            const categoryTotal =
              activeFolder === "inbox" ? categoryCounts?.[activeCategory] : undefined;
            const effectiveTotal = categoryTotal ?? totalCount ?? emails.length;
            const startNum = emails.length === 0 ? 0 : (currentPage - 1) * pageSize + 1;
            const endNum = emails.length === 0 ? 0 : Math.min(effectiveTotal, startNum + emails.length - 1);
            const hasPrev = currentPage > 1;
            const hasNext = currentPage * pageSize < effectiveTotal;
            return (
              <div className="flex items-center gap-1">
                <span className="text-xs font-medium text-[#5a655e] bg-[#f2f3ef]/80 px-2.5 py-1 rounded-full hidden sm:inline">
                  {emails.length === 0 ? "0" : `${startNum}–${endNum}`} of {effectiveTotal}
                </span>
                {onPageChange && (
                  <div className="flex items-center gap-0.5">
                    <Tooltip content="Newer" side="bottom">
                      <button
                        type="button"
                        disabled={!hasPrev}
                        onClick={() => onPageChange(Math.max(1, currentPage - 1))}
                        className="p-1.5 rounded-xl hover:bg-[#f2f3ef] text-[#5a655e] disabled:opacity-35 disabled:cursor-default cursor-pointer transition-colors"
                      >
                        <ChevronLeft className="w-4 h-4" />
                      </button>
                    </Tooltip>
                    <Tooltip content="Older" side="bottom">
                      <button
                        type="button"
                        disabled={!hasNext}
                        onClick={() => onPageChange(currentPage + 1)}
                        className="p-1.5 rounded-xl hover:bg-[#f2f3ef] text-[#5a655e] disabled:opacity-35 disabled:cursor-default cursor-pointer transition-colors"
                      >
                        <ChevronRight className="w-4 h-4" />
                      </button>
                    </Tooltip>
                  </div>
                )}
              </div>
            );
          })()}
          <Tooltip
            content={splitPane ? "Switch to full list view" : "Switch to split-pane view"}
            side="bottom"
          >
            <motion.button
              {...hoverScaleProps}
              onClick={onToggleSplitPane}
              className={`p-2 rounded-xl border transition-colors cursor-pointer ${
                splitPane
                  ? "bg-[#2a7de1] border-[#2a7de1] text-white shadow-xs"
                  : "bg-[#f8f8f6] border-[#e5e7e2] hover:bg-[#f2f3ef] text-[#5a655e]"
              }`}
            >
              {splitPane ? (
                <Rows3 className="w-4 h-4" />
              ) : (
                <Columns2 className="w-4 h-4" />
              )}
            </motion.button>
          </Tooltip>
        </div>
      </div>

      {/* Gmail-Style 4 Category Tabs (Inbox only) */}
      {activeFolder === "inbox" && (
        <div className="px-3.5 pt-3 pb-2 shrink-0">
          <div className="grid grid-cols-4 gap-1 p-1 rounded-2xl bg-[#f2f3ef]/85 border border-[#e5e7e2]/70">
            {CATEGORY_TABS.map((tab) => {
              const Icon = tab.icon;
              const active = activeCategory === tab.id;
              const tabCount = categoryCounts?.[tab.id] ?? (allInboxEmails || []).filter(
                (m) => m.category === tab.id
              ).length;
              return (
                <button
                  key={tab.id}
                  onClick={() => onSelectCategory(tab.id)}
                  className={`relative flex items-center justify-center sm:justify-start gap-2 px-2.5 sm:px-3.5 py-2 rounded-xl text-[13px] font-medium transition-colors cursor-pointer truncate ${
                    active
                      ? "text-[#2a7de1] font-semibold"
                      : "text-[#5a655e] hover:text-[#181c1a]"
                  }`}
                >
                  {active && (
                    <motion.span
                      layoutId="category-tab-indicator"
                      transition={springTransition}
                      className="absolute inset-0 bg-white rounded-xl shadow-[0_2px_8px_rgba(0,50,152,0.08)] border border-[#e5e7e2]/80"
                    />
                  )}
                  <Icon className="relative z-10 w-4 h-4 shrink-0" />
                  <span className="relative z-10 truncate hidden sm:inline">
                    {tab.label}
                  </span>
                  {tabCount > 0 && (
                    <span
                      className={`relative z-10 ml-auto px-1.5 py-0.5 rounded-full text-[10px] font-semibold leading-none ${
                        active
                          ? "bg-[#2a7de1]/12 text-[#2a7de1]"
                          : "bg-[#046638]/10 text-[#046638]"
                      }`}
                    >
                      {tabCount > 9999 ? "9999+" : tabCount}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Spatial Email Cards List */}
      <div className="flex-1 overflow-y-auto px-3 py-2 space-y-1.5">
        {isLoading && emails.length === 0 ? (
          <div className="space-y-2 py-1">
            {[0, 1, 2, 3, 4].map((idx) => (
              <div
                key={idx}
                className="flex items-center gap-3.5 px-3.5 py-3.5 rounded-2xl bg-[#f8f8f6] border border-[#e5e7e2]/70 animate-pulse"
              >
                <div className="w-4 h-4 rounded bg-[#e5e7e2]" />
                <div className="w-4 h-4 rounded-full bg-[#e5e7e2]" />
                <div className="w-32 h-3.5 rounded-full bg-[#e5e7e2]" />
                <div className="flex-1 h-3.5 rounded-full bg-[#e5e7e2]/80" />
                <div className="w-20 h-3 rounded-full bg-[#e5e7e2]" />
              </div>
            ))}
          </div>
        ) : emails.length === 0 ? (
          <motion.div
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            transition={springTransition}
            className="h-full flex flex-col items-center justify-center py-14 px-6 text-center"
          >
            <div className="relative mb-5">
              <div className="w-18 h-18 rounded-3xl bg-gradient-to-br from-[#2a7de1]/10 via-[#046638]/10 to-[#4a007e]/10 border border-[#e5e7e2] shadow-sm flex items-center justify-center">
                <Inbox className="w-8 h-8 text-[#2a7de1]" />
              </div>
              <span className="absolute -bottom-1 -right-1 w-5 h-5 rounded-full bg-[#046638] border-2 border-white" />
            </div>

            <h3 className="text-base font-semibold text-[#181c1a] capitalize">
              Your {activeFolder} is clear
            </h3>
            <p className="text-xs sm:text-[13px] text-[#5a655e] mt-1.5 max-w-sm leading-relaxed">
              No messages found here right now. Sync your live mailbox or start a new business conversation.
            </p>

            <div className="flex flex-wrap items-center justify-center gap-2.5 mt-5">
              <motion.button
                {...hoverScaleProps}
                onClick={onRefresh}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-full bg-white border border-[#e5e7e2] hover:border-[#2a7de1]/40 text-xs font-medium text-[#181c1a] shadow-xs cursor-pointer transition-colors"
              >
                <RotateCw className="w-3.5 h-3.5 text-[#2a7de1]" />
                <span>Sync Mailbox</span>
              </motion.button>
              {onCompose && (
                <motion.button
                  {...hoverScaleProps}
                  onClick={onCompose}
                  className="inline-flex items-center gap-2 px-4 py-2 rounded-full bg-[#2a7de1] hover:bg-[#1e64c2] text-xs font-medium text-white shadow-xs cursor-pointer transition-colors"
                >
                  <Pencil className="w-3.5 h-3.5" />
                  <span>New Email</span>
                </motion.button>
              )}
            </div>
          </motion.div>
        ) : (
          emails.map((email) => {
            const isSelected = selectedIds.includes(email.id);
            const isActive = activeEmailId === email.id;
            const rowPad =
              density === "compact"
                ? "py-1.5"
                : density === "cozy"
                ? "py-2"
                : "py-3";
            const isNudge =
              !email.isRead &&
              Boolean(email.dateMs) &&
              nowMs - (email.dateMs || 0) > 3 * 24 * 60 * 60 * 1000 &&
              activeFolder === "inbox";
            const starFillClass =
              email.starColor === "gold"
                ? "fill-[#d97706] text-[#d97706]"
                : email.starColor === "blue"
                ? "fill-[#2a7de1] text-[#2a7de1]"
                : email.starColor === "green"
                ? "fill-[#046638] text-[#046638]"
                : "fill-[#4a007e] text-[#4a007e]";

            return (
              <div
                key={email.id}
                draggable
                onDragStart={(e) => {
                  e.dataTransfer.setData("text/onebox-mail-id", email.id);
                  e.dataTransfer.effectAllowed = "move";
                }}
                onClick={() => onOpenEmail(email.id)}
                onContextMenu={(e) => handleRowContextMenu(e, email)}
                className={`group flex flex-col sm:flex-row sm:items-center gap-1.5 sm:gap-3.5 px-3 sm:px-3.5 ${rowPad} rounded-2xl border cursor-pointer transition-[background-color,border-color,box-shadow] duration-150 ease-out relative ${
                  isActive
                    ? "bg-[#2a7de1]/7 border-[#2a7de1]/30 shadow-[0_4px_16px_rgba(0,50,152,0.08)]"
                    : isSelected
                    ? "bg-[#4a007e]/7 border-[#4a007e]/25"
                    : email.isRead
                    ? "bg-[#f8f8f6]/75 border-transparent hover:bg-white hover:border-[#e5e7e2] hover:shadow-[0_2px_10px_rgba(24,28,26,0.04)]"
                    : "bg-white border-[#e5e7e2]/90 shadow-[0_2px_8px_rgba(24,28,26,0.03)] hover:border-[#2a7de1]/30 hover:shadow-[0_4px_14px_rgba(0,50,152,0.06)]"
                }`}
              >
                {/* Mobile Top Line: Unread + Checkbox + Star + Sender + Timestamp */}
                <div className="flex sm:contents items-center justify-between gap-2 min-w-0">
                  <div className="flex items-center gap-1.5 sm:gap-2 min-w-0 flex-1 sm:flex-initial">
                    {/* Unread Indicator + Checkbox + Star */}
                    <div
                      className="flex items-center gap-1.5 shrink-0"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <span
                        className={`w-2 h-2 rounded-full shrink-0 transition-opacity ${
                          email.isRead ? "opacity-0" : "bg-[#2a7de1] opacity-100"
                        }`}
                      />
                      <input
                        type="checkbox"
                        checked={isSelected}
                        onChange={() => onToggleSelect(email.id)}
                        className="w-4 h-4 accent-[#2a7de1] cursor-pointer"
                      />
                      <Tooltip content={email.isStarred ? "Unstar" : "Star"} side="top">
                        <motion.button
                          whileTap={{ scale: 0.8 }}
                          onClick={(e) => onToggleStar(email.id, e)}
                          className="p-1 rounded-full hover:bg-[#e5e7e2]/70 cursor-pointer"
                        >
                          <Star
                            className={`w-4 h-4 transition-colors ${
                              email.isStarred
                                ? starFillClass
                                : "text-[#5a655e]/55"
                            }`}
                          />
                        </motion.button>
                      </Tooltip>
                      {email.isPinned && (
                        <Pin className="w-3.5 h-3.5 text-[#2a7de1] shrink-0" />
                      )}
                    </div>

                    {/* Sender (or Recipient in Sent) Avatar / Brand Logo + Name */}
                    {(() => {
                      const isSentRow =
                        email.folder === "sent" || activeFolder === "sent";
                      const rowName = isSentRow
                        ? email.recipientName ||
                          email.recipientEmail ||
                          "Unknown"
                        : email.senderName;
                      const rowEmail = isSentRow
                        ? email.recipientEmail
                        : email.senderEmail;
                      const rowAvatar = isSentRow
                        ? email.recipientAvatarUrl
                        : email.senderAvatarUrl;
                      return (
                        <SenderRowAvatar
                          name={rowName}
                          email={rowEmail}
                          avatarUrl={rowAvatar}
                        />
                      );
                    })()}
                    <div className="min-w-0 flex-1 sm:flex-initial sm:w-44 sm:shrink-0 truncate">
                      <div className="flex items-center gap-1.5 min-w-0">
                        {email.folder === "drafts" ? (
                          <span className="text-[13px] truncate">
                            <span className="font-medium text-rose-600">Draft</span>
                            {email.recipientEmail &&
                              email.recipientEmail !== "(No recipient)" && (
                                <span className="text-[#5a655e] font-normal">
                                  {", "}
                                  {email.recipientEmail}
                                </span>
                              )}
                          </span>
                        ) : email.folder === "sent" || activeFolder === "sent" ? (
                          <span
                            className={`text-[13px] truncate ${
                              email.isRead
                                ? "font-normal text-[#5a655e]"
                                : "font-semibold text-[#181c1a]"
                            }`}
                          >
                            To: {email.recipientName || email.recipientEmail || "Unknown"}
                          </span>
                        ) : (
                          <span
                            className={`text-[13px] truncate ${
                              email.isRead
                                ? "font-normal text-[#5a655e]"
                                : "font-semibold text-[#181c1a]"
                            }`}
                          >
                            {email.senderName}
                          </span>
                        )}
                        {email.groupName && (
                          <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full text-[9px] font-semibold bg-[#2a7de1]/10 text-[#2a7de1] shrink-0 max-w-[110px] truncate">
                            <Users className="w-2.5 h-2.5 shrink-0" />
                            <span className="truncate">{email.groupName}</span>
                          </span>
                        )}
                        {isNudge && (
                          <span className="hidden lg:inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-full text-[9px] font-semibold bg-[#d97706]/10 text-[#d97706] shrink-0">
                            <Sparkles className="w-2.5 h-2.5" />
                            Follow up
                          </span>
                        )}
                        {email.threadCount && email.threadCount > 1 && (
                          <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-[#046638]/10 text-[#046638] font-semibold shrink-0">
                            {email.threadCount}
                          </span>
                        )}
                      </div>
                      {email.senderCompany && (
                        <span className="hidden sm:block text-[11px] text-[#5a655e] truncate">
                          {email.senderCompany}
                        </span>
                      )}
                    </div>
                  </div>

                  {/* Mobile Timestamp */}
                  <div className="flex sm:hidden items-center gap-1 shrink-0">
                    {email.attachments && email.attachments.length > 0 && (
                      <Paperclip className="w-3 h-3 text-[#046638] shrink-0" />
                    )}
                    <span
                      className={`text-[11px] whitespace-nowrap ${
                        email.isRead
                          ? "text-[#5a655e] font-normal"
                          : "text-[#2a7de1] font-semibold"
                      }`}
                    >
                      {email.timestamp}
                    </span>
                  </div>
                </div>

                {/* Subject + Snippet + Labels */}
                <div className="flex-1 min-w-0 flex items-center gap-2 pl-7 sm:pl-0">
                  <div className="flex items-center gap-1.5 shrink-0">
                    {email.accountEmail && (
                      <span className="hidden sm:inline-flex px-2 py-0.5 rounded-lg text-[10px] font-medium bg-[#2a7de1]/10 text-[#2a7de1]">
                        {email.accountEmail}
                      </span>
                    )}
                    {email.labels
                      .map((lblId) => labels.find((b) => b.id === lblId))
                      .filter(
                        (lbl): lbl is BusinessLabel =>
                          Boolean(lbl) && lbl?.showInMessageList !== "hide"
                      )
                      .slice(0, 2)
                      .map((lbl) => {
                        return (
                        <span
                          key={lbl.id}
                          className={`hidden md:inline-flex px-2 py-0.5 rounded-lg text-[10px] font-medium ${lbl.bgColor} ${lbl.textColor}`}
                        >
                          {lbl.name}
                        </span>
                      );
                    })}
                  </div>
                  <p className="text-[13px] truncate text-[#5a655e]">
                    <span
                      className={
                        email.isRead
                          ? "font-normal text-[#181c1a]"
                          : "font-semibold text-[#181c1a]"
                      }
                    >
                      {email.subject}
                    </span>
                    <span className="mx-1.5 text-[#5a655e]/45">—</span>
                    <span>{renderSnippetLinks(email.snippet)}</span>
                  </p>
                </div>

                {/* Attachment Icon + Smooth Crossfade Timestamp / Hover Actions (Desktop) */}
                <div className="hidden sm:flex relative items-center justify-end gap-2 shrink-0 ml-2 min-w-[116px] h-7">
                  {email.attachments && email.attachments.length > 0 && (
                    <Paperclip className="w-3.5 h-3.5 text-[#046638] shrink-0" />
                  )}

                  <span
                    className={`inline-flex items-center gap-1 text-xs whitespace-nowrap transition-opacity duration-150 group-hover:opacity-0 group-hover:pointer-events-none ${
                      email.isRead
                        ? "text-[#5a655e] font-normal"
                        : "text-[#2a7de1] font-semibold"
                    }`}
                  >
                    {email.isMuted && (
                      <span className="px-1.5 py-0.5 rounded-full bg-[#4a007e]/10 text-[#4a007e] text-[10px] font-medium">
                        Muted
                      </span>
                    )}
                    {email.editedAt && (
                      <span className="text-[10px] text-[#5a655e] italic">
                        (edited)
                      </span>
                    )}
                    {email.folder === "sent" && email.deliveryStatus && (
                      <span
                        title={
                          email.deliveryStatus === "bounced"
                            ? `Bounced${email.bounceReason ? `: ${email.bounceReason}` : ""}`
                            : email.deliveryStatus === "failed"
                            ? `Failed${email.bounceReason ? `: ${email.bounceReason}` : ""}`
                            : email.deliveryStatus === "deferred"
                            ? "Deferred — temporary delivery delay"
                            : email.deliveryStatus === "read_receipt"
                            ? `Read Receipt Received${email.mdnReceivedAt ? ` at ${new Date(email.mdnReceivedAt).toLocaleString()}` : ""}`
                            : email.deliveryStatus === "clicked"
                            ? `Link Clicked (${email.clickCount || 1}x)`
                            : email.deliveryStatus === "opened" || email.deliveryStatus === "read"
                            ? `Opened (Pixel${email.openClassification ? ` · ${email.openClassification}` : ""})${email.readAt ? ` at ${new Date(email.readAt).toLocaleString()}` : ""}`
                            : email.deliveryStatus === "delivered"
                            ? "Delivered — SMTP acceptance confirmed"
                            : "Sent"
                        }
                        className={`text-[11px] font-bold leading-none ${
                          email.deliveryStatus === "bounced" || email.deliveryStatus === "failed"
                            ? "text-[#b42318]"
                            : email.deliveryStatus === "deferred"
                            ? "text-amber-600"
                            : email.deliveryStatus === "read_receipt"
                            ? "text-[#046638]"
                            : email.deliveryStatus === "opened" ||
                              email.deliveryStatus === "read" ||
                              email.deliveryStatus === "clicked"
                            ? "text-[#2a7de1]"
                            : "text-[#667781]"
                        }`}
                      >
                        {email.deliveryStatus === "bounced" || email.deliveryStatus === "failed"
                          ? "!"
                          : email.deliveryStatus === "deferred"
                          ? "◷"
                          : email.deliveryStatus === "sent"
                          ? "✓"
                          : "✓✓"}
                      </span>
                    )}
                    {email.timestamp}
                  </span>

                  <div
                    className="absolute right-0 flex items-center gap-0.5 bg-white/95 px-1 py-0.5 rounded-xl border border-[#e5e7e2] shadow-xs opacity-0 pointer-events-none group-hover:opacity-100 group-hover:pointer-events-auto transition-opacity duration-150"
                    onClick={(e) => e.stopPropagation()}
                  >
                    {activeFolder === "snoozed" && onUnsnoozeEmails ? (
                      <Tooltip content="Unsnooze to Inbox" side="top">
                        <motion.button
                          {...hoverScaleProps}
                          onClick={() => onUnsnoozeEmails([email.id])}
                          className="px-2 py-1 rounded-lg hover:bg-[#f2f3ef] text-[#2a7de1] text-[11px] font-medium cursor-pointer"
                        >
                          Unsnooze
                        </motion.button>
                      </Tooltip>
                    ) : activeFolder === "scheduled" && onCancelSchedule ? (
                      <Tooltip content="Cancel scheduled send" side="top">
                        <motion.button
                          {...hoverScaleProps}
                          onClick={() => onCancelSchedule(email.id)}
                          className="px-2 py-1 rounded-lg hover:bg-[#f2f3ef] text-[#4a007e] text-[11px] font-medium cursor-pointer"
                        >
                          Cancel
                        </motion.button>
                      </Tooltip>
                    ) : (
                      <>
                        {onSnoozeEmails && (
                          <Tooltip content="Snooze until tomorrow" side="top">
                            <motion.button
                              {...hoverScaleProps}
                              onClick={() => {
                                const d = new Date();
                                d.setDate(d.getDate() + 1);
                                d.setHours(9, 0, 0, 0);
                                onSnoozeEmails([email.id], d.toISOString());
                              }}
                              className="p-1.5 rounded-lg hover:bg-[#f2f3ef] text-[#2a7de1] cursor-pointer"
                            >
                              <Clock className="w-3.5 h-3.5" />
                            </motion.button>
                          </Tooltip>
                        )}
                        {onTogglePin && (
                          <Tooltip content={email.isPinned ? "Unpin" : "Pin"} side="top">
                            <motion.button
                              {...hoverScaleProps}
                              onClick={() => onTogglePin(email.id)}
                              className={`p-1.5 rounded-lg hover:bg-[#f2f3ef] cursor-pointer ${
                                email.isPinned ? "text-[#2a7de1]" : "text-[#5a655e]"
                              }`}
                            >
                              <Pin className="w-3.5 h-3.5" />
                            </motion.button>
                          </Tooltip>
                        )}
                        <Tooltip content="Archive" side="top">
                          <motion.button
                            {...hoverScaleProps}
                            onClick={() => onArchiveEmails([email.id])}
                            className="p-1.5 rounded-lg hover:bg-[#f2f3ef] text-[#046638] cursor-pointer"
                          >
                            <Archive className="w-3.5 h-3.5" />
                          </motion.button>
                        </Tooltip>
                      </>
                    )}
                    <Tooltip content="Delete" side="top">
                      <motion.button
                        {...hoverScaleProps}
                        onClick={() => onDeleteEmails([email.id])}
                        className="p-1.5 rounded-lg hover:bg-[#f2f3ef] text-[#4a007e] cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </motion.button>
                    </Tooltip>
                    <Tooltip
                      content={email.isRead ? "Mark as unread" : "Mark as read"}
                      side="top"
                    >
                      <motion.button
                        {...hoverScaleProps}
                        onClick={() => onMarkRead([email.id], !email.isRead)}
                        className="p-1.5 rounded-lg hover:bg-[#f2f3ef] text-[#2a7de1] cursor-pointer"
                      >
                        {email.isRead ? (
                          <Mail className="w-3.5 h-3.5" />
                        ) : (
                          <MailOpen className="w-3.5 h-3.5" />
                        )}
                      </motion.button>
                    </Tooltip>
                  </div>
                </div>
              </div>
            );
          })
        )}
      </div>

      {/* Right-Click Context Menu (Portaled to body for exact cursor placement) */}
      {typeof document !== "undefined" &&
        createPortal(
          <AnimatePresence>
            {contextMenu && (
              <motion.div
                ref={contextMenuRef}
                initial={{ opacity: 0, scale: 0.96 }}
                animate={{ opacity: 1, scale: 1 }}
                exit={{ opacity: 0, scale: 0.96 }}
                transition={{ duration: 0.12 }}
                style={{ top: contextMenu.y, left: contextMenu.x }}
                className="fixed z-[100] w-60 bg-white rounded-2xl shadow-2xl border border-[#e5e7e2] py-1.5 text-[13px] text-[#181c1a] select-none"
              >
            {onReplyEmail && (
              <button
                type="button"
                onMouseEnter={() => setContextSubmenu(null)}
                onClick={() => {
                  onReplyEmail(contextMenu.email);
                  closeContextMenu();
                }}
                className="w-full px-3.5 py-2 flex items-center gap-3 hover:bg-[#f2f3ef] cursor-pointer text-left"
              >
                <Reply className="w-4 h-4 text-[#2a7de1]" />
                <span>Reply</span>
              </button>
            )}
            {onForwardEmail && (
              <button
                type="button"
                onMouseEnter={() => setContextSubmenu(null)}
                onClick={() => {
                  onForwardEmail(contextMenu.email);
                  closeContextMenu();
                }}
                className="w-full px-3.5 py-2 flex items-center gap-3 hover:bg-[#f2f3ef] cursor-pointer text-left"
              >
                <Forward className="w-4 h-4 text-[#2a7de1]" />
                <span>Forward</span>
              </button>
            )}

            <div className="my-1 border-t border-[#e5e7e2]" />

            <button
              type="button"
              onMouseEnter={() => setContextSubmenu(null)}
              onClick={() => {
                onArchiveEmails(contextMenu.targetIds);
                closeContextMenu();
              }}
              className="w-full px-3.5 py-2 flex items-center gap-3 hover:bg-[#f2f3ef] cursor-pointer text-left"
            >
              <Archive className="w-4 h-4 text-[#046638]" />
              <span>Archive</span>
            </button>
            <button
              type="button"
              onMouseEnter={() => setContextSubmenu(null)}
              onClick={() => {
                onDeleteEmails(contextMenu.targetIds);
                closeContextMenu();
              }}
              className="w-full px-3.5 py-2 flex items-center gap-3 hover:bg-[#f2f3ef] cursor-pointer text-left"
            >
              <Trash2 className="w-4 h-4 text-[#4a007e]" />
              <span>Delete</span>
            </button>
            <button
              type="button"
              onMouseEnter={() => setContextSubmenu(null)}
              onClick={() => {
                onMarkRead(contextMenu.targetIds, !contextMenu.email.isRead);
                closeContextMenu();
              }}
              className="w-full px-3.5 py-2 flex items-center gap-3 hover:bg-[#f2f3ef] cursor-pointer text-left"
            >
              {contextMenu.email.isRead ? (
                <Mail className="w-4 h-4 text-[#2a7de1]" />
              ) : (
                <MailOpen className="w-4 h-4 text-[#2a7de1]" />
              )}
              <span>
                {contextMenu.email.isRead ? "Mark as unread" : "Mark as read"}
              </span>
            </button>

            {onSweepSender && (
              <button
                type="button"
                onMouseEnter={() => setContextSubmenu(null)}
                onClick={() => {
                  onSweepSender(contextMenu.email.senderEmail);
                  closeContextMenu();
                }}
                className="w-full px-3.5 py-2 flex items-center gap-3 hover:bg-[#f2f3ef] cursor-pointer text-left text-[#2a7de1]"
              >
                <Archive className="w-4 h-4" />
                <span>Sweep all from sender</span>
              </button>
            )}

            {onTogglePin && (
              <button
                type="button"
                onMouseEnter={() => setContextSubmenu(null)}
                onClick={() => {
                  onTogglePin(contextMenu.email.id);
                  closeContextMenu();
                }}
                className="w-full px-3.5 py-2 flex items-center gap-3 hover:bg-[#f2f3ef] cursor-pointer text-left"
              >
                <Pin
                  className={`w-4 h-4 ${
                    contextMenu.email.isPinned
                      ? "fill-[#2a7de1] text-[#2a7de1]"
                      : "text-[#5a655e]"
                  }`}
                />
                <span>
                  {contextMenu.email.isPinned ? "Unpin from top" : "Pin to top"}
                </span>
              </button>
            )}

            {onToggleImportant && (
              <button
                type="button"
                onMouseEnter={() => setContextSubmenu(null)}
                onClick={() => {
                  onToggleImportant(contextMenu.email.id);
                  closeContextMenu();
                }}
                className="w-full px-3.5 py-2 flex items-center gap-3 hover:bg-[#f2f3ef] cursor-pointer text-left"
              >
                <Bookmark
                  className={`w-4 h-4 ${
                    contextMenu.email.isImportant
                      ? "fill-[#046638] text-[#046638]"
                      : "text-[#5a655e]"
                  }`}
                />
                <span>
                  {contextMenu.email.isImportant
                    ? "Mark as not important"
                    : "Mark as important"}
                </span>
              </button>
            )}

            {onSnoozeEmails && (
              <div
                className="relative"
                onMouseEnter={() => setContextSubmenu("snooze")}
                onMouseLeave={() => setContextSubmenu(null)}
              >
                <button
                  type="button"
                  onClick={() =>
                    setContextSubmenu((s) => (s === "snooze" ? null : "snooze"))
                  }
                  className={`w-full px-3.5 py-2 flex items-center justify-between hover:bg-[#f2f3ef] cursor-pointer text-left ${
                    contextSubmenu === "snooze" ? "bg-[#f2f3ef]" : ""
                  }`}
                >
                  <span className="flex items-center gap-3">
                    <Clock className="w-4 h-4 text-[#2a7de1]" />
                    <span>Snooze</span>
                  </span>
                  <ChevronRight className="w-3.5 h-3.5 text-[#5a655e]" />
                </button>

                {contextSubmenu === "snooze" && (
                  <div
                    ref={submenuRef}
                    className="absolute top-0 left-full ml-1 w-56 bg-white rounded-2xl shadow-2xl border border-[#e5e7e2] py-1.5 z-[110]"
                  >
                    <div className="px-3 py-1 text-[11px] font-semibold text-[#5a655e] border-b border-[#e5e7e2]/80">
                      Snooze until...
                    </div>
                    {[
                      {
                        label: "Later today (+3 hours)",
                        getIso: () =>
                          new Date(Date.now() + 3 * 3600 * 1000).toISOString(),
                      },
                      {
                        label: "Tomorrow (9:00 AM)",
                        getIso: () => {
                          const d = new Date();
                          d.setDate(d.getDate() + 1);
                          d.setHours(9, 0, 0, 0);
                          return d.toISOString();
                        },
                      },
                      {
                        label: "Next week (Mon 9:00 AM)",
                        getIso: () => {
                          const d = new Date();
                          const daysToMon = ((8 - d.getDay()) % 7) || 7;
                          d.setDate(d.getDate() + daysToMon);
                          d.setHours(9, 0, 0, 0);
                          return d.toISOString();
                        },
                      },
                    ].map((opt) => (
                      <button
                        key={opt.label}
                        type="button"
                        onClick={() => {
                          onSnoozeEmails(contextMenu.targetIds, opt.getIso());
                          closeContextMenu();
                        }}
                        className="w-full px-3 py-1.5 text-left text-xs hover:bg-[#f2f3ef] cursor-pointer"
                      >
                        {opt.label}
                      </button>
                    ))}
                    <div className="px-2.5 pt-1.5 mt-1 border-t border-[#e5e7e2]/80 space-y-1.5">
                      <input
                        type="datetime-local"
                        value={customSnoozeAt}
                        onChange={(e) => setCustomSnoozeAt(e.target.value)}
                        className="w-full px-2 py-1 rounded-lg border border-[#e5e7e2] text-[11px]"
                      />
                      <button
                        type="button"
                        disabled={!customSnoozeAt}
                        onClick={() => {
                          if (!customSnoozeAt) return;
                          onSnoozeEmails(
                            contextMenu.targetIds,
                            new Date(customSnoozeAt).toISOString()
                          );
                          closeContextMenu();
                        }}
                        className="w-full py-1.5 rounded-full bg-[#2a7de1] hover:bg-[#1e64c2] disabled:opacity-40 text-white text-[11px] font-medium cursor-pointer"
                      >
                        Snooze custom time
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}

            <div className="my-1 border-t border-[#e5e7e2]" />

            {/* Move to Submenu */}
            <div
              className="relative"
              onMouseEnter={() => {
                setContextSubmenu("move");
                setSubmenuSearch("");
              }}
              onMouseLeave={() => setContextSubmenu(null)}
            >
              <button
                type="button"
                onClick={() =>
                  setContextSubmenu((s) => (s === "move" ? null : "move"))
                }
                className={`w-full px-3.5 py-2 flex items-center justify-between hover:bg-[#f2f3ef] cursor-pointer text-left ${
                  contextSubmenu === "move" ? "bg-[#f2f3ef]" : ""
                }`}
              >
                <span className="flex items-center gap-3">
                  <FolderInput className="w-4 h-4 text-[#5a655e]" />
                  <span>Move to</span>
                </span>
                <ChevronRight className="w-3.5 h-3.5 text-[#5a655e]" />
              </button>

              {contextSubmenu === "move" && (
                <div
                  ref={submenuRef}
                  className="absolute top-0 left-full ml-1 w-56 bg-white rounded-2xl shadow-2xl border border-[#e5e7e2] py-1.5 z-[110]"
                >
                  <div className="px-3 pt-1 pb-2 border-b border-[#e5e7e2]/80">
                    <div className="text-[11px] font-semibold text-[#5a655e] mb-1.5">
                      Move to:
                    </div>
                    <div className="flex items-center gap-1.5 border-b border-[#2a7de1] pb-1">
                      <input
                        type="text"
                        value={submenuSearch}
                        onChange={(e) => setSubmenuSearch(e.target.value)}
                        placeholder="Search labels..."
                        className="w-full text-xs text-[#181c1a] focus:outline-none bg-transparent"
                      />
                      <Search className="w-3.5 h-3.5 text-[#5a655e] shrink-0" />
                    </div>
                  </div>
                  <div className="max-h-48 overflow-y-auto py-1">
                    {filteredSubmenuLabels.length === 0 ? (
                      <div className="px-3 py-2 text-xs text-[#5a655e]">
                        No matching labels
                      </div>
                    ) : (
                      filteredSubmenuLabels.map((lbl) => (
                        <button
                          key={lbl.id}
                          type="button"
                          onClick={() => {
                            onMoveToLabel?.(contextMenu.targetIds, lbl.id);
                            closeContextMenu();
                          }}
                          className="w-full px-3 py-1.5 flex items-center gap-2.5 text-xs hover:bg-[#f2f3ef] cursor-pointer text-left"
                        >
                          <span
                            className="w-2.5 h-2.5 rounded-full shrink-0"
                            style={{ backgroundColor: lbl.color }}
                          />
                          <span className="truncate">{lbl.name}</span>
                        </button>
                      ))
                    )}
                  </div>
                  <div className="my-1 border-t border-[#e5e7e2]" />
                  {onMoveToFolder && (
                    <>
                      <button
                        type="button"
                        onClick={() => {
                          onMoveToFolder(contextMenu.targetIds, "spam");
                          closeContextMenu();
                        }}
                        className="w-full px-3 py-1.5 flex items-center gap-2.5 text-xs hover:bg-[#f2f3ef] cursor-pointer text-left"
                      >
                        <AlertOctagon className="w-3.5 h-3.5 text-[#4a007e]" />
                        <span>Spam</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          onMoveToFolder(contextMenu.targetIds, "trash");
                          closeContextMenu();
                        }}
                        className="w-full px-3 py-1.5 flex items-center gap-2.5 text-xs hover:bg-[#f2f3ef] cursor-pointer text-left"
                      >
                        <Trash2 className="w-3.5 h-3.5 text-[#4a007e]" />
                        <span>Trash</span>
                      </button>
                      <div className="my-1 border-t border-[#e5e7e2]" />
                    </>
                  )}
                  {onCreateLabel && (
                    <button
                      type="button"
                      onClick={() => {
                        closeContextMenu();
                        onCreateLabel();
                      }}
                      className="w-full px-3 py-1.5 flex items-center gap-2.5 text-xs text-[#2a7de1] font-medium hover:bg-[#f2f3ef] cursor-pointer text-left"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>Create new</span>
                    </button>
                  )}
                </div>
              )}
            </div>

            {/* Label as Submenu */}
            {onToggleMessageLabel && (
              <div
                className="relative"
                onMouseEnter={() => {
                  setContextSubmenu("label");
                  setSubmenuSearch("");
                }}
                onMouseLeave={() => setContextSubmenu(null)}
              >
                <button
                  type="button"
                  onClick={() =>
                    setContextSubmenu((s) => (s === "label" ? null : "label"))
                  }
                  className={`w-full px-3.5 py-2 flex items-center justify-between hover:bg-[#f2f3ef] cursor-pointer text-left ${
                    contextSubmenu === "label" ? "bg-[#f2f3ef]" : ""
                  }`}
                >
                  <span className="flex items-center gap-3">
                    <Tag className="w-4 h-4 text-[#5a655e]" />
                    <span>Label as</span>
                  </span>
                  <ChevronRight className="w-3.5 h-3.5 text-[#5a655e]" />
                </button>

                {contextSubmenu === "label" && (
                  <div
                    ref={submenuRef}
                    className="absolute top-0 left-full ml-1 w-56 bg-white rounded-2xl shadow-2xl border border-[#e5e7e2] py-1.5 z-[110]"
                  >
                    <div className="px-3 pt-1 pb-2 border-b border-[#e5e7e2]/80">
                      <div className="text-[11px] font-semibold text-[#5a655e] mb-1.5">
                        Label as:
                      </div>
                      <div className="flex items-center gap-1.5 border-b border-[#2a7de1] pb-1">
                        <input
                          type="text"
                          value={submenuSearch}
                          onChange={(e) => setSubmenuSearch(e.target.value)}
                          placeholder="Search labels..."
                          className="w-full text-xs text-[#181c1a] focus:outline-none bg-transparent"
                        />
                        <Search className="w-3.5 h-3.5 text-[#5a655e] shrink-0" />
                      </div>
                    </div>
                    <div className="max-h-48 overflow-y-auto py-1">
                      {filteredSubmenuLabels.length === 0 ? (
                        <div className="px-3 py-2 text-xs text-[#5a655e]">
                          No matching labels
                        </div>
                      ) : (
                        filteredSubmenuLabels.map((lbl) => {
                          const allHave = contextMenu.targetIds.every((id) =>
                            emails.find((m) => m.id === id)?.labels.includes(lbl.id)
                          );
                          return (
                            <button
                              key={lbl.id}
                              type="button"
                              onClick={() =>
                                onToggleMessageLabel(contextMenu.targetIds, lbl.id)
                              }
                              className="w-full px-3 py-1.5 flex items-center justify-between text-xs hover:bg-[#f2f3ef] cursor-pointer text-left"
                            >
                              <span className="flex items-center gap-2.5 truncate">
                                <span
                                  className="w-2.5 h-2.5 rounded-full shrink-0"
                                  style={{ backgroundColor: lbl.color }}
                                />
                                <span className="truncate">{lbl.name}</span>
                              </span>
                              {allHave && (
                                <Check className="w-3.5 h-3.5 text-[#2a7de1] shrink-0" />
                              )}
                            </button>
                          );
                        })
                      )}
                    </div>
                    {onCreateLabel && (
                      <>
                        <div className="my-1 border-t border-[#e5e7e2]" />
                        <button
                          type="button"
                          onClick={() => {
                            closeContextMenu();
                            onCreateLabel();
                          }}
                          className="w-full px-3 py-1.5 flex items-center gap-2.5 text-xs text-[#2a7de1] font-medium hover:bg-[#f2f3ef] cursor-pointer text-left"
                        >
                          <Plus className="w-3.5 h-3.5" />
                          <span>Create new</span>
                        </button>
                      </>
                    )}
                  </div>
                )}
              </div>
            )}

            {onFindFromSender && contextMenu.email.senderEmail && (
              <>
                <div className="my-1 border-t border-[#e5e7e2]" />
                <button
                  type="button"
                  onMouseEnter={() => setContextSubmenu(null)}
                  onClick={() => {
                    onFindFromSender(contextMenu.email.senderEmail);
                    closeContextMenu();
                  }}
                  className="w-full px-3.5 py-2 flex items-center gap-3 hover:bg-[#f2f3ef] cursor-pointer text-left"
                >
                  <Search className="w-4 h-4 text-[#5a655e] shrink-0" />
                  <span className="truncate">
                    Find emails from{" "}
                    {contextMenu.email.senderName ||
                      contextMenu.email.senderEmail}
                  </span>
                </button>
              </>
            )}
          </motion.div>
        )}
          </AnimatePresence>,
          document.body
        )}
    </div>
  );
}
