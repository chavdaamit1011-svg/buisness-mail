"use client";

import React, { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useRouter } from "next/navigation";
import { AnimatePresence, motion } from "framer-motion";
import {
  Inbox,
  Star,
  Clock,
  Send,
  FileText,
  Archive,
  AlertOctagon,
  Trash2,
  Pencil,
  Tag,
  HardDrive,
  Plus,
  MoreVertical,
  Check,
  Palette,
  Bookmark,
  CalendarClock,
  Mail,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Layers,
  Users,
} from "lucide-react";
import { BusinessLabel, FolderId, SmtpConfig } from "../types/mail";
import type { MailGroupItem } from "./SettingsModal";
import { hoverLiftProps, springTransition } from "../../lib/motion";
import Tooltip from "./ui/Tooltip";

interface SidebarProps {
  collapsed: boolean;
  onToggleCollapse?: () => void;
  activeFolder: FolderId;
  activeLabel: string | null;
  labels: BusinessLabel[];
  labelsLoading?: boolean;
  onSelectFolder: (folder: FolderId) => void;
  onSelectLabel: (labelId: string) => void;
  onCreateLabel?: (parentId?: string | null) => void;
  onEditLabel?: (label: BusinessLabel) => void;
  onDeleteLabel?: (labelId: string) => void;
  onUpdateLabel?: (
    labelId: string,
    patch: Partial<Pick<BusinessLabel, "color" | "showInList" | "showInMessageList">>
  ) => void;
  onCompose: () => void;
  onOpenGroups?: () => void;
  groups?: MailGroupItem[];
  activeGroupId?: number | null;
  onSelectGroup?: (group: MailGroupItem) => void;
  unreadCounts: Record<FolderId, number>;
  labelCounts?: Record<string, number>;
  hiddenFolders?: FolderId[];
  hasWallpaper?: boolean;
  lightText?: boolean;
  loggedInEmail?: string | null;
  smtpConfig: SmtpConfig;
  onOpenSmtpSettings: () => void;
  onDropMessages?: (
    messageIds: string[],
    target: { folder?: FolderId; labelId?: string }
  ) => void;
}

const PRIMARY_FOLDERS: {
  id: FolderId;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}[] = [
  { id: "all-inboxes", label: "All Inboxes", icon: Layers },
  { id: "inbox", label: "Inbox", icon: Inbox },
  { id: "starred", label: "Starred", icon: Star },
  { id: "snoozed", label: "Snoozed", icon: Clock },
  { id: "sent", label: "Sent", icon: Send },
  { id: "drafts", label: "Drafts", icon: FileText },
];

const MORE_FOLDERS: {
  id: FolderId;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}[] = [
  { id: "important", label: "Important", icon: Bookmark },
  { id: "scheduled", label: "Scheduled", icon: CalendarClock },
  { id: "archive", label: "Archive", icon: Archive },
  { id: "all", label: "All Mail", icon: Mail },
  { id: "spam", label: "Spam", icon: AlertOctagon },
  { id: "trash", label: "Trash", icon: Trash2 },
];

const LABEL_COLORS = [
  "#475569",
  "#2a7de1",
  "#046638",
  "#4a007e",
  "#0b57d0",
  "#b45309",
  "#be123c",
];

export default function Sidebar({
  collapsed,
  onToggleCollapse,
  activeFolder,
  activeLabel,
  labels,
  labelsLoading = false,
  onSelectFolder,
  onSelectLabel,
  onCreateLabel,
  onEditLabel,
  onDeleteLabel,
  onUpdateLabel,
  onCompose,
  onOpenGroups,
  groups = [],
  activeGroupId = null,
  onSelectGroup,
  unreadCounts,
  labelCounts = {},
  hiddenFolders = [],
  hasWallpaper = false,
  lightText = false,
  loggedInEmail = null,
  onDropMessages,
}: SidebarProps) {
  const router = useRouter();
  const [menuLabelId, setMenuLabelId] = useState<string | null>(null);
  const [dragOverTarget, setDragOverTarget] = useState<string | null>(null);
  const [showMore, setShowMore] = useState(false);
  const [menuAnchor, setMenuAnchor] = useState<{ x: number; y: number } | null>(null);
  const [colorSubmenuFor, setColorSubmenuFor] = useState<string | null>(null);
  const labelMenuRef = useRef<HTMLDivElement | null>(null);

  useLayoutEffect(() => {
    if (!menuLabelId || !menuAnchor || !labelMenuRef.current) return;
    const rect = labelMenuRef.current.getBoundingClientRect();
    const pad = 12;
    const maxX = Math.max(pad, window.innerWidth - rect.width - pad);
    const maxY = Math.max(pad, window.innerHeight - rect.height - pad);
    const nextX = Math.min(Math.max(pad, menuAnchor.x), maxX);
    const nextY = Math.min(Math.max(pad, menuAnchor.y), maxY);
    if (nextX !== menuAnchor.x || nextY !== menuAnchor.y) {
      setMenuAnchor({ x: nextX, y: nextY });
    }
  }, [menuLabelId, colorSubmenuFor, menuAnchor]);
  const [storageInfo, setStorageInfo] = useState<{
    usedMb: number;
    quotaMb: number;
  } | null>(null);
  const scrollAreaRef = useRef<HTMLDivElement | null>(null);
  const scrollIdleTimerRef = useRef<number | null>(null);
  const [sidebarHovered, setSidebarHovered] = useState(false);
  const [sidebarScrolling, setSidebarScrolling] = useState(false);
  const [scrollThumb, setScrollThumb] = useState<{
    visible: boolean;
    top: number;
    height: number;
  }>({ visible: false, top: 0, height: 0 });

  const syncScrollThumb = () => {
    const el = scrollAreaRef.current;
    if (!el) return;
    const { scrollTop, scrollHeight, clientHeight } = el;
    if (scrollHeight <= clientHeight + 2) {
      setScrollThumb({ visible: false, top: 0, height: 0 });
      return;
    }
    const thumbH = Math.max(24, (clientHeight / scrollHeight) * clientHeight);
    const maxTop = clientHeight - thumbH;
    const top =
      scrollHeight > clientHeight
        ? (scrollTop / (scrollHeight - clientHeight)) * maxTop
        : 0;
    setScrollThumb({ visible: true, top, height: thumbH });
  };

  useEffect(() => {
    let cancelled = false;
    const loadStorage = () => {
      fetch("/api/account/profile", { cache: "no-store" })
        .then((r) => (r.ok ? r.json() : null))
        .then((d) => {
          if (!cancelled && d?.ok && d.profile) {
            setStorageInfo({
              usedMb: Number(d.profile.usedMb || 0),
              quotaMb: Number(d.profile.quotaMb || 5120),
            });
          }
        })
        .catch(() => null);
    };
    loadStorage();
    window.addEventListener("onebox-profile-updated", loadStorage);
    return () => {
      cancelled = true;
      window.removeEventListener("onebox-profile-updated", loadStorage);
    };
  }, [loggedInEmail]);

  useEffect(() => {
    if (!menuLabelId) return;
    const close = () => {
      setMenuLabelId(null);
      setColorSubmenuFor(null);
    };
    const handleOutside = (e: MouseEvent) => {
      if (
        labelMenuRef.current &&
        !labelMenuRef.current.contains(e.target as Node)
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
  }, [menuLabelId]);

  useLayoutEffect(() => {
    const el = labelMenuRef.current;
    if (!menuLabelId || !menuAnchor || !el) return;
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const rect = el.getBoundingClientRect();

    let nextX = menuAnchor.x;
    let nextY = menuAnchor.y;

    if (nextX + rect.width > vw - 8) {
      nextX = Math.max(8, vw - rect.width - 8);
    }
    if (nextY + rect.height > vh - 8) {
      nextY = Math.max(8, vh - rect.height - 8);
    }

    el.style.left = `${Math.max(8, nextX)}px`;
    el.style.top = `${Math.max(8, nextY)}px`;
  }, [menuLabelId, menuAnchor, colorSubmenuFor]);

  const usedMb = storageInfo?.usedMb ?? 0;
  const quotaMb = storageInfo?.quotaMb ?? 5120;
  const remainingMb = Math.max(0, quotaMb - usedMb);
  const storagePct =
    quotaMb > 0 ? Math.min(100, Math.round((usedMb / quotaMb) * 100)) : 0;

  const [composeMenuOpen, setComposeMenuOpen] = useState(false);
  const composeMenuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!composeMenuOpen) return;
    const onDown = (e: MouseEvent) => {
      if (composeMenuRef.current && !composeMenuRef.current.contains(e.target as Node)) {
        setComposeMenuOpen(false);
      }
    };
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, [composeMenuOpen]);

  const formatMb = (mb: number) => {
    if (mb >= 1024) {
      const gb = mb / 1024;
      return `${Number.isInteger(gb) ? gb : gb.toFixed(2)} GB`;
    }
    return `${mb >= 10 ? Math.round(mb) : mb.toFixed(1)} MB`;
  };

  // Build ordered flat list with depth for nested sublabels
  const rootLabels = labels.filter(
    (l) => !l.parentId && l.showInList !== "hide"
  );
  const orderedLabels: { label: BusinessLabel; depth: number }[] = [];
  for (const root of rootLabels) {
    orderedLabels.push({ label: root, depth: 0 });
    const children = labels.filter(
      (c) => c.parentId === root.id && c.showInList !== "hide"
    );
    for (const child of children) {
      orderedLabels.push({ label: child, depth: 1 });
    }
  }

  return (
    <motion.aside
      initial={false}
      animate={{ width: collapsed ? 72 : 244 }}
      transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
      className={`relative h-full flex flex-col justify-between shrink-0 transition-colors ${
        hasWallpaper ? "bg-transparent" : "bg-[#f8f8f6]"
      } ${collapsed ? "px-2" : "px-3"} py-2`}
    >
      {onToggleCollapse && (
        <button
          type="button"
          onClick={onToggleCollapse}
          title={collapsed ? "Expand sidebar" : "Collapse sidebar"}
          aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
          className="hidden md:flex absolute -right-3 top-4 z-30 w-6 h-6 rounded-full bg-white border border-[#e5e7e2] shadow-md items-center justify-center text-[#5a655e] hover:text-[#181c1a] hover:shadow-lg transition-all cursor-pointer"
        >
          {collapsed ? (
            <ChevronRight className="w-3.5 h-3.5" />
          ) : (
            <ChevronLeft className="w-3.5 h-3.5" />
          )}
        </button>
      )}
      <div className="flex flex-col gap-2 min-h-0 flex-1">
        {/* Compose Split Button */}
        <div ref={composeMenuRef} className="pt-0.5 shrink-0 relative z-30">
          {collapsed ? (
            <Tooltip
              content="Compose new business email (C)"
              side="right"
              className="w-full flex justify-center"
            >
              <motion.button
                {...hoverLiftProps}
                onClick={onCompose}
                className="flex items-center justify-center bg-[#2a7de1] hover:bg-[#1e64c2] text-white font-medium shadow-sm hover:shadow-md transition-all cursor-pointer w-10 h-10 rounded-xl mx-auto"
              >
                <Pencil className="w-4 h-4 shrink-0" />
              </motion.button>
            </Tooltip>
          ) : (
            <div className="inline-flex items-stretch h-10 rounded-2xl bg-[#2a7de1] text-white shadow-sm hover:shadow-md transition-all overflow-hidden">
              <button
                type="button"
                onClick={() => {
                  setComposeMenuOpen(false);
                  onCompose();
                }}
                title="Compose new business email (C)"
                className="flex items-center gap-2.5 pl-4 pr-3 hover:bg-[#1e64c2] font-medium cursor-pointer whitespace-nowrap transition-colors"
              >
                <Pencil className="w-4 h-4 shrink-0" />
                <span className="text-[13px]">Compose</span>
              </button>
              <button
                type="button"
                aria-label="More compose actions"
                onClick={() => setComposeMenuOpen((v) => !v)}
                className="px-2.5 border-l border-white/25 hover:bg-[#1e64c2] flex items-center justify-center cursor-pointer transition-colors"
              >
                <ChevronDown
                  className={`w-3.5 h-3.5 transition-transform duration-150 ${
                    composeMenuOpen ? "rotate-180" : ""
                  }`}
                />
              </button>
            </div>
          )}

          {!collapsed && composeMenuOpen && (
            <div className="absolute left-0 top-11 z-50 bg-white rounded-xl shadow-lg border border-[#e5e7e2] p-1">
              <button
                type="button"
                onClick={() => {
                  setComposeMenuOpen(false);
                  onOpenGroups?.();
                }}
                className="px-3 py-1.5 rounded-lg hover:bg-[#f8f8f6] text-[#181c1a] text-[11px] font-medium flex items-center gap-2 whitespace-nowrap cursor-pointer"
              >
                <Users className="w-3.5 h-3.5 text-[#046638] shrink-0" />
                <span>Create a New Group</span>
              </button>
            </div>
          )}
        </div>

        {/* Folders & Labels */}
        <div
          className="relative flex-1 min-h-0 flex flex-col"
          onMouseEnter={() => {
            setSidebarHovered(true);
            syncScrollThumb();
          }}
          onMouseLeave={() => setSidebarHovered(false)}
        >
          <div
            ref={scrollAreaRef}
            onScroll={() => {
              syncScrollThumb();
              setSidebarScrolling(true);
              if (scrollIdleTimerRef.current) {
                window.clearTimeout(scrollIdleTimerRef.current);
              }
              scrollIdleTimerRef.current = window.setTimeout(() => {
                setSidebarScrolling(false);
              }, 850);
            }}
            className={`sidebar-scroll flex flex-col gap-1 overflow-y-auto py-0.5 flex-1 ${
              collapsed ? "px-0" : "pl-0.5 pr-1.5"
            }`}
          >
          {/* Primary Folders + More/Less */}
          <nav className="flex flex-col gap-0.5">
            {PRIMARY_FOLDERS.filter((item) => !hiddenFolders.includes(item.id)).map((item) => {
              const Icon = item.icon;
              const isActive = !activeLabel && activeFolder === item.id;
              const count = unreadCounts[item.id] || 0;

              return (
                <Tooltip
                  key={item.id}
                  content={item.label}
                  side="right"
                  className={collapsed ? "w-full justify-center" : "w-full"}
                >
                  <motion.button
                    whileHover={{ x: collapsed ? 0 : 3 }}
                    whileTap={{ scale: 0.98 }}
                    transition={{ duration: 0.14 }}
                    onClick={() => onSelectFolder(item.id)}
                    onDragOver={(e) => {
                      if (!onDropMessages) return;
                      e.preventDefault();
                      setDragOverTarget(`folder:${item.id}`);
                    }}
                    onDragLeave={() => {
                      setDragOverTarget((prev) =>
                        prev === `folder:${item.id}` ? null : prev
                      );
                    }}
                    onDrop={(e) => {
                      if (!onDropMessages) return;
                      e.preventDefault();
                      setDragOverTarget(null);
                      const rawIds =
                        e.dataTransfer.getData("application/onebox-mail-ids") ||
                        e.dataTransfer.getData("text/onebox-mail-id");
                      if (!rawIds) return;
                      try {
                        const parsed = rawIds.startsWith("[")
                          ? (JSON.parse(rawIds) as string[])
                          : [rawIds];
                        if (parsed.length > 0) {
                          onDropMessages(parsed, { folder: item.id });
                        }
                      } catch {
                        onDropMessages([rawIds], { folder: item.id });
                      }
                    }}
                    className={`relative flex items-center rounded-full transition-colors cursor-pointer ${
                      dragOverTarget === `folder:${item.id}`
                        ? "ring-2 ring-[#2a7de1] bg-[#2a7de1]/15"
                        : ""
                    } ${
                      collapsed
                        ? "p-0 justify-center w-10 h-10 mx-auto"
                        : "justify-between h-7 px-3.5 w-full"
                    } ${
                      isActive
                        ? hasWallpaper && lightText
                          ? "text-white font-semibold"
                          : "text-[#2a7de1] font-semibold"
                        : hasWallpaper && lightText
                        ? "text-white/95 hover:bg-white/15 drop-shadow-xs"
                        : hasWallpaper
                        ? "text-[#181c1a] hover:bg-white/35"
                        : "text-[#181c1a]/80 hover:bg-[#f2f3ef]"
                    }`}
                  >
                    {isActive && (
                      <motion.span
                        layoutId="sidebar-active-folder"
                        transition={springTransition}
                        className={`absolute inset-0 rounded-full border ${
                          hasWallpaper && lightText
                            ? "bg-white/25 border-white/35"
                            : hasWallpaper
                            ? "bg-white/75 border-white"
                            : "bg-[#2a7de1]/10 border-[#2a7de1]/20"
                        }`}
                      />
                    )}
                    <div className="relative z-10 flex items-center gap-3 min-w-0">
                      <Icon
                        className={`w-[16px] h-[16px] shrink-0 ${
                          hasWallpaper && lightText
                            ? "text-white"
                            : isActive
                            ? "text-[#2a7de1]"
                            : hasWallpaper
                            ? "text-[#181c1a]"
                            : "text-[#5a655e]"
                        }`}
                      />
                      {!collapsed && (
                        <span className="text-[13px] truncate">{item.label}</span>
                      )}
                    </div>
                    {!collapsed && count > 0 && (
                      <span
                        className={`relative z-10 text-xs px-2 py-0.5 rounded-full ${
                          isActive
                            ? "bg-[#2a7de1] text-white font-semibold"
                            : "text-[#046638] font-semibold"
                        }`}
                      >
                        {count}
                      </span>
                    )}
                  </motion.button>
                </Tooltip>
              );
            })}

            {/* More / Less Toggle */}
            <Tooltip
              content={showMore ? "Less" : "More"}
              side="right"
              className={collapsed ? "w-full justify-center" : "w-full"}
            >
              <button
                type="button"
                onClick={() => setShowMore((v) => !v)}
                className={`flex items-center gap-3 rounded-full transition-colors cursor-pointer ${
                  collapsed
                    ? "p-0 justify-center w-10 h-10 mx-auto"
                    : "h-8 px-3.5 w-full"
                } ${
                  hasWallpaper && lightText
                    ? "text-white/95 hover:bg-white/15"
                    : hasWallpaper
                    ? "text-[#181c1a] hover:bg-white/35"
                    : "text-[#181c1a]/80 hover:bg-[#f2f3ef]"
                }`}
              >
                {showMore || MORE_FOLDERS.some((f) => f.id === activeFolder) ? (
                  <ChevronUp className={`w-[16px] h-[16px] shrink-0 ${hasWallpaper && lightText ? "text-white/90" : "text-[#5a655e]"}`} />
                ) : (
                  <ChevronDown className={`w-[16px] h-[16px] shrink-0 ${hasWallpaper && lightText ? "text-white/90" : "text-[#5a655e]"}`} />
                )}
                {!collapsed && (
                  <span className="text-[13px]">
                    {showMore || MORE_FOLDERS.some((f) => f.id === activeFolder)
                      ? "Less"
                      : "More"}
                  </span>
                )}
              </button>
            </Tooltip>

            {(showMore || MORE_FOLDERS.some((f) => f.id === activeFolder)) && (
              <>
                {MORE_FOLDERS.filter((item) => !hiddenFolders.includes(item.id)).map((item) => {
                  const Icon = item.icon;
                  const isActive = !activeLabel && activeFolder === item.id;
                  const count = unreadCounts[item.id] || 0;

                  return (
                    <Tooltip
                      key={item.id}
                      content={item.label}
                      side="right"
                      className={collapsed ? "w-full justify-center" : "w-full"}
                    >
                      <motion.button
                        whileHover={{ x: collapsed ? 0 : 3 }}
                        whileTap={{ scale: 0.98 }}
                        transition={{ duration: 0.14 }}
                        onClick={() => onSelectFolder(item.id)}
                        onDragOver={(e) => {
                          if (!onDropMessages) return;
                          e.preventDefault();
                          setDragOverTarget(`folder:${item.id}`);
                        }}
                        onDragLeave={() => {
                          setDragOverTarget((prev) =>
                            prev === `folder:${item.id}` ? null : prev
                          );
                        }}
                        onDrop={(e) => {
                          if (!onDropMessages) return;
                          e.preventDefault();
                          setDragOverTarget(null);
                          const rawIds =
                            e.dataTransfer.getData("application/onebox-mail-ids") ||
                            e.dataTransfer.getData("text/onebox-mail-id");
                          if (!rawIds) return;
                          try {
                            const parsed = rawIds.startsWith("[")
                              ? (JSON.parse(rawIds) as string[])
                              : [rawIds];
                            if (parsed.length > 0) {
                              onDropMessages(parsed, { folder: item.id });
                            }
                          } catch {
                            onDropMessages([rawIds], { folder: item.id });
                          }
                        }}
                        className={`relative flex items-center rounded-full transition-colors cursor-pointer ${
                          dragOverTarget === `folder:${item.id}`
                            ? "ring-2 ring-[#2a7de1] bg-[#2a7de1]/15"
                            : ""
                        } ${
                          collapsed
                            ? "p-0 justify-center w-10 h-10 mx-auto"
                            : "justify-between h-8 px-3.5 w-full"
                        } ${
                          isActive
                            ? "text-[#2a7de1] font-semibold"
                            : "text-[#181c1a]/80 hover:bg-[#f2f3ef]"
                        }`}
                      >
                        {isActive && (
                          <motion.span
                            layoutId="sidebar-active-folder"
                            transition={springTransition}
                            className="absolute inset-0 rounded-full bg-[#2a7de1]/10 border border-[#2a7de1]/20"
                          />
                        )}
                        <div className="relative z-10 flex items-center gap-3 min-w-0">
                          <Icon
                            className={`w-[16px] h-[16px] shrink-0 ${
                              isActive ? "text-[#2a7de1]" : "text-[#5a655e]"
                            }`}
                          />
                          {!collapsed && (
                            <span className="text-[13px] truncate">
                              {item.label}
                            </span>
                          )}
                        </div>
                        {!collapsed && count > 0 && (
                          <span
                            className={`relative z-10 text-xs px-2 py-0.5 rounded-full ${
                              isActive
                                ? "bg-[#2a7de1] text-white font-semibold"
                                : "text-[#046638] font-semibold"
                            }`}
                          >
                            {count}
                          </span>
                        )}
                      </motion.button>
                    </Tooltip>
                  );
                })}

                {!collapsed && onCreateLabel && (
                  <button
                    type="button"
                    onClick={() => onCreateLabel(null)}
                    className="flex items-center gap-3.5 h-9.5 px-4 w-full rounded-full text-[#181c1a]/80 hover:bg-[#f2f3ef] transition-colors cursor-pointer"
                  >
                    <Plus className="w-[18px] h-[18px] text-[#5a655e] shrink-0" />
                    <span className="text-[14px] truncate">
                      Create new label
                    </span>
                  </button>
                )}
              </>
            )}
          </nav>

          {/* Gmail-Style Labels Section */}
          {collapsed && onCreateLabel && (
            <div className={`pt-2 border-t flex flex-col items-center gap-1 ${hasWallpaper && lightText ? "border-white/20" : "border-[#e5e7e2]"}`}>
              <Tooltip content="Create new label" side="right" className="w-full justify-center">
                <button
                  type="button"
                  onClick={() => onCreateLabel(null)}
                  aria-label="Create new label"
                  className={`flex items-center justify-center w-10 h-10 rounded-full cursor-pointer transition-colors ${
                    hasWallpaper && lightText
                      ? "hover:bg-white/15 text-white/90 hover:text-white"
                      : "hover:bg-[#e5e7e2]/80 text-[#5a655e] hover:text-[#181c1a]"
                  }`}
                >
                  <Plus className="w-[18px] h-[18px]" />
                </button>
              </Tooltip>
              {orderedLabels.map(({ label: lbl }) => {
                const isSelected = activeLabel === lbl.id;
                return (
                  <Tooltip key={lbl.id} content={lbl.name} side="right" className="w-full justify-center">
                    <button
                      type="button"
                      onClick={() => onSelectLabel(lbl.id)}
                      aria-label={lbl.name}
                      className={`flex items-center justify-center w-10 h-10 rounded-full cursor-pointer transition-colors ${
                        isSelected
                          ? hasWallpaper && lightText
                            ? "bg-white/25"
                            : "bg-[#4a007e]/12"
                          : hasWallpaper && lightText
                          ? "hover:bg-white/15"
                          : "hover:bg-[#f2f3ef]"
                      }`}
                    >
                      <Tag className="w-4 h-4 shrink-0" style={{ color: lbl.color }} />
                    </button>
                  </Tooltip>
                );
              })}
            </div>
          )}

          {collapsed && (
            <div className={`pt-2 mt-1 border-t flex flex-col items-center gap-1 ${hasWallpaper && lightText ? "border-white/20" : "border-[#e5e7e2]"}`}>
              <Tooltip
                content={
                  groups.some((g) => g.isNew)
                    ? "Groups (New group invite)"
                    : `Groups (${groups.length})`
                }
                side="right"
              >
                <button
                  type="button"
                  onClick={() => {
                    const target = groups.find((g) => g.isNew) || groups[0];
                    if (target && onSelectGroup) {
                      onSelectGroup(target);
                    } else {
                      onOpenGroups?.();
                    }
                  }}
                  className={`relative w-10 h-9 rounded-full flex items-center justify-center transition-colors cursor-pointer ${
                    activeGroupId
                      ? "bg-[#2a7de1]/15 text-[#2a7de1]"
                      : hasWallpaper && lightText
                      ? "text-white/90 hover:bg-white/15"
                      : "text-[#5a655e] hover:bg-[#f2f3ef]"
                  }`}
                >
                  <Users className="w-4 h-4 shrink-0" />
                  {groups.some((g) => g.isNew) && (
                    <span className="absolute top-1.5 right-2 w-2 h-2 rounded-full bg-[#2a7de1] ring-2 ring-white" />
                  )}
                </button>
              </Tooltip>
            </div>
          )}

          {!collapsed && (
            <div className={`pt-1 pb-1 border-t ${hasWallpaper && lightText ? "border-white/20" : "border-[#e5e7e2]"}`}>
              <div className="px-3 py-0.5 flex items-center justify-between">
                <div className="flex items-center gap-1.5">
                  <span className={`text-xs font-semibold ${hasWallpaper && lightText ? "text-white" : "text-[#181c1a]"}`}>
                    Groups
                  </span>
                  {groups.some((g) => g.isNew) && (
                    <span className="w-2 h-2 rounded-full bg-[#2a7de1]" />
                  )}
                </div>
                {onOpenGroups && (
                  <Tooltip content="Create or manage groups" side="right">
                    <button
                      type="button"
                      onClick={onOpenGroups}
                      className={`p-1.5 rounded-full cursor-pointer transition-colors ${
                        hasWallpaper && lightText
                          ? "hover:bg-white/15 text-white/90 hover:text-white"
                          : "hover:bg-[#e5e7e2]/80 text-[#5a655e] hover:text-[#181c1a]"
                      }`}
                    >
                      <Plus className="w-4 h-4" />
                    </button>
                  </Tooltip>
                )}
              </div>

              {groups.length === 0 ? (
                <p className="px-3 py-1.5 text-xs text-[#5a655e]">
                  No groups yet
                </p>
              ) : (
                <div className="flex flex-col gap-0.5 mt-0.5">
                  {groups.map((grp) => {
                    const isGrpSelected = activeGroupId === grp.id;
                    const gInitial = (grp.name[0] || "G").toUpperCase();
                    return (
                      <button
                        key={grp.id}
                        type="button"
                        onClick={() => onSelectGroup?.(grp)}
                        className={`w-full flex items-center justify-between gap-2 px-3 py-1.5 rounded-full text-left text-[13px] transition-colors cursor-pointer ${
                          isGrpSelected
                            ? hasWallpaper && lightText
                              ? "bg-white/25 text-white font-semibold"
                              : "bg-[#2a7de1]/12 text-[#2a7de1] font-semibold"
                            : hasWallpaper && lightText
                            ? "text-white/90 hover:bg-white/15"
                            : "text-[#181c1a] hover:bg-[#f2f3ef]"
                        }`}
                      >
                        <span className="flex items-center gap-2 min-w-0">
                          {grp.imageUrl ? (
                            /* eslint-disable-next-line @next/next/no-img-element */
                            <img
                              src={grp.imageUrl}
                              alt={grp.name}
                              className="w-4 h-4 rounded-full object-cover shrink-0"
                            />
                          ) : (
                            <span className="w-4 h-4 rounded-full bg-[#2a7de1]/15 text-[#2a7de1] text-[9px] font-bold flex items-center justify-center shrink-0">
                              {gInitial}
                            </span>
                          )}
                          <span className="truncate">{grp.name}</span>
                        </span>
                        {grp.isNew && (
                          <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full bg-[#2a7de1] text-white text-[9px] font-bold shrink-0">
                            New
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {!collapsed && (
            <div className={`pt-1 border-t ${hasWallpaper && lightText ? "border-white/20" : "border-[#e5e7e2]"}`}>
              <div className="px-3 py-0.5 flex items-center justify-between">
                <span className={`text-xs font-semibold ${hasWallpaper && lightText ? "text-white" : "text-[#181c1a]"}`}>
                  Labels
                </span>
                {onCreateLabel && (
                  <Tooltip content="Create new label" side="right">
                    <button
                      type="button"
                      onClick={() => onCreateLabel(null)}
                      className={`p-1.5 rounded-full cursor-pointer transition-colors ${
                        hasWallpaper && lightText
                          ? "hover:bg-white/15 text-white/90 hover:text-white"
                          : "hover:bg-[#e5e7e2]/80 text-[#5a655e] hover:text-[#181c1a]"
                      }`}
                    >
                      <Plus className="w-4 h-4" />
                    </button>
                  </Tooltip>
                )}
              </div>

              {labelsLoading && orderedLabels.length === 0 ? (
                <div className="px-3 py-1.5 space-y-1.5">
                  <div className="h-7 rounded-full bg-[#e5e7e2]/70 animate-pulse" />
                  <div className="h-7 w-4/5 rounded-full bg-[#e5e7e2]/55 animate-pulse" />
                  <div className="h-7 w-3/4 rounded-full bg-[#e5e7e2]/40 animate-pulse" />
                </div>
              ) : orderedLabels.length === 0 ? (
                <p className="px-3 py-2 text-xs text-[#5a655e]">
                  No labels created yet
                </p>
              ) : (
                <div className="flex flex-col gap-0.5 mt-1">
                  {orderedLabels.map(({ label: lbl, depth }) => {
                    const isSelected = activeLabel === lbl.id;
                    const menuOpen = menuLabelId === lbl.id;
                    const lblCount = labelCounts[lbl.id] || 0;

                    return (
                      <div key={lbl.id} className="relative group">
                        <div
                          onClick={() => onSelectLabel(lbl.id)}
                          onDragOver={(e) => {
                            if (!onDropMessages) return;
                            e.preventDefault();
                            setDragOverTarget(`label:${lbl.id}`);
                          }}
                          onDragLeave={() => {
                            setDragOverTarget((prev) =>
                              prev === `label:${lbl.id}` ? null : prev
                            );
                          }}
                          onDrop={(e) => {
                            if (!onDropMessages) return;
                            e.preventDefault();
                            setDragOverTarget(null);
                            const rawIds =
                              e.dataTransfer.getData("application/onebox-mail-ids") ||
                              e.dataTransfer.getData("text/onebox-mail-id");
                            if (!rawIds) return;
                            try {
                              const parsed = rawIds.startsWith("[")
                                ? (JSON.parse(rawIds) as string[])
                                : [rawIds];
                              if (parsed.length > 0) {
                                onDropMessages(parsed, { labelId: lbl.id });
                              }
                            } catch {
                              onDropMessages([rawIds], { labelId: lbl.id });
                            }
                          }}
                          className={`relative flex items-center justify-between h-8 rounded-full text-[13px] transition-colors cursor-pointer ${
                            dragOverTarget === `label:${lbl.id}`
                              ? "ring-2 ring-[#2a7de1] bg-[#2a7de1]/15"
                              : ""
                          } ${
                            depth > 0 ? "pl-7 pr-2" : "pl-3.5 pr-2"
                          } ${
                            isSelected
                              ? hasWallpaper && lightText
                                ? "text-white font-semibold"
                                : "text-[#4a007e] font-semibold"
                              : hasWallpaper && lightText
                              ? "text-white/95 hover:bg-white/15"
                              : hasWallpaper
                              ? "text-[#181c1a] hover:bg-white/35"
                              : "text-[#181c1a]/85 hover:bg-[#f2f3ef]"
                          }`}
                        >
                          {isSelected && (
                            <motion.span
                              layoutId="sidebar-active-label"
                              transition={springTransition}
                              className={`absolute inset-0 rounded-full ${
                                hasWallpaper && lightText
                                  ? "bg-white/25"
                                  : "bg-[#4a007e]/10"
                              }`}
                            />
                          )}
                          <div className="relative z-10 flex items-center gap-2.5 min-w-0">
                            <Tag
                              className="w-3.5 h-3.5 shrink-0"
                              style={{ color: lbl.color }}
                            />
                            <span className="truncate">{lbl.name}</span>
                          </div>

                          <div className="relative z-10 flex items-center gap-1 shrink-0">
                            {lblCount > 0 && (
                              <span
                                className={`text-xs px-1.5 py-0.5 rounded-full ${
                                  menuOpen ? "hidden" : "group-hover:hidden"
                                } ${
                                  isSelected
                                    ? hasWallpaper && lightText
                                      ? "bg-white/25 text-white font-semibold"
                                      : "bg-[#4a007e] text-white font-semibold"
                                    : hasWallpaper && lightText
                                    ? "text-white/90 font-semibold"
                                    : "text-[#046638] font-semibold"
                                }`}
                              >
                                {lblCount}
                              </span>
                            )}
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                const rect = e.currentTarget.getBoundingClientRect();
                                setColorSubmenuFor(null);
                                const pad = 12;
                                const initX = Math.min(
                                  Math.max(pad, rect.right + 8),
                                  Math.max(pad, window.innerWidth - 220)
                                );
                                const initY = Math.min(
                                  Math.max(pad, rect.top),
                                  Math.max(pad, window.innerHeight - 380)
                                );
                                setMenuAnchor({ x: initX, y: initY });
                                setMenuLabelId((prev) =>
                                  prev === lbl.id ? null : lbl.id
                                );
                              }}
                              className={`p-1 rounded-full hover:bg-[#e5e7e2] text-[#5a655e] cursor-pointer transition-opacity ${
                                menuOpen
                                  ? "opacity-100 bg-[#e5e7e2]"
                                  : "opacity-0 group-hover:opacity-100"
                              }`}
                          >
                            <MoreVertical className="w-3.5 h-3.5" />
                          </button>
                          </div>
                        </div>

                        {/* Gmail-Style Label Options Menu (Portaled & Viewport-Clamped) */}
                        {typeof document !== "undefined" &&
                          createPortal(
                            <AnimatePresence>
                              {menuOpen && menuAnchor && (
                                <motion.div
                                  ref={labelMenuRef}
                                  initial={{ opacity: 0, scale: 0.95, y: -4 }}
                                  animate={{ opacity: 1, scale: 1, y: 0 }}
                                  exit={{ opacity: 0, scale: 0.95, y: -4 }}
                                  transition={{ duration: 0.14 }}
                                  style={{ top: menuAnchor.y, left: menuAnchor.x }}
                                  onClick={(e) => e.stopPropagation()}
                                  className="fixed z-[100] w-52 max-h-[calc(100vh-16px)] overflow-y-auto py-1.5 rounded-2xl bg-white border border-[#e5e7e2] shadow-2xl text-xs text-[#181c1a]"
                                >
                              {/* Label Colour */}
                              <button
                                type="button"
                                onClick={() =>
                                  setColorSubmenuFor((prev) =>
                                    prev === lbl.id ? null : lbl.id
                                  )
                                }
                                className="w-full px-3.5 py-2 flex items-center justify-between hover:bg-[#f2f3ef] cursor-pointer"
                              >
                                <span className="flex items-center gap-2">
                                  <Palette className="w-3.5 h-3.5 text-[#5a655e]" />
                                  <span>Label colour</span>
                                </span>
                                <span
                                  className="w-3 h-3 rounded-full border border-[#e5e7e2]"
                                  style={{ backgroundColor: lbl.color }}
                                />
                              </button>

                              {colorSubmenuFor === lbl.id && (
                                <div className="px-3.5 py-2 flex items-center gap-1.5 border-y border-[#f2f3ef] bg-[#f8f8f6]">
                                  {LABEL_COLORS.map((c) => (
                                    <button
                                      key={c}
                                      type="button"
                                      onClick={() => {
                                        onUpdateLabel?.(lbl.id, { color: c });
                                        setColorSubmenuFor(null);
                                        setMenuLabelId(null);
                                      }}
                                      className="w-5 h-5 rounded-full border border-white shadow-xs cursor-pointer hover:scale-110 transition-transform"
                                      style={{ backgroundColor: c }}
                                    />
                                  ))}
                                </div>
                              )}

                              <div className="my-1 border-t border-[#f2f3ef]" />
                              <p className="px-3.5 py-1 text-[11px] font-semibold text-[#5a655e]">
                                In label list
                              </p>
                              {(
                                [
                                  { id: "show", label: "Show" },
                                  { id: "show_if_unread", label: "Show if unread" },
                                  { id: "hide", label: "Hide" },
                                ] as const
                              ).map((opt) => (
                                <button
                                  key={opt.id}
                                  type="button"
                                  onClick={() => {
                                    onUpdateLabel?.(lbl.id, {
                                      showInList: opt.id,
                                    });
                                    setMenuLabelId(null);
                                  }}
                                  className="w-full px-3.5 py-1.5 flex items-center gap-2 hover:bg-[#f2f3ef] text-left cursor-pointer"
                                >
                                  <Check
                                    className={`w-3.5 h-3.5 ${
                                      (lbl.showInList || "show") === opt.id
                                        ? "opacity-100 text-[#2a7de1]"
                                        : "opacity-0"
                                    }`}
                                  />
                                  <span>{opt.label}</span>
                                </button>
                              ))}

                              <div className="my-1 border-t border-[#f2f3ef]" />
                              <p className="px-3.5 py-1 text-[11px] font-semibold text-[#5a655e]">
                                In message list
                              </p>
                              {(
                                [
                                  { id: "show", label: "Show" },
                                  { id: "hide", label: "Hide" },
                                ] as const
                              ).map((opt) => (
                                <button
                                  key={opt.id}
                                  type="button"
                                  onClick={() => {
                                    onUpdateLabel?.(lbl.id, {
                                      showInMessageList: opt.id,
                                    });
                                    setMenuLabelId(null);
                                  }}
                                  className="w-full px-3.5 py-1.5 flex items-center gap-2 hover:bg-[#f2f3ef] text-left cursor-pointer"
                                >
                                  <Check
                                    className={`w-3.5 h-3.5 ${
                                      (lbl.showInMessageList || "show") ===
                                      opt.id
                                        ? "opacity-100 text-[#2a7de1]"
                                        : "opacity-0"
                                    }`}
                                  />
                                  <span>{opt.label}</span>
                                </button>
                              ))}

                              <div className="my-1 border-t border-[#f2f3ef]" />
                              <button
                                type="button"
                                onClick={() => {
                                  setMenuLabelId(null);
                                  onEditLabel?.(lbl);
                                }}
                                className="w-full px-3.5 py-1.5 hover:bg-[#f2f3ef] text-left cursor-pointer"
                              >
                                Edit
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setMenuLabelId(null);
                                  onDeleteLabel?.(lbl.id);
                                }}
                                className="w-full px-3.5 py-1.5 hover:bg-[#f2f3ef] text-left text-[#4a007e] cursor-pointer"
                              >
                                Remove label
                              </button>
                              {!lbl.parentId && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setMenuLabelId(null);
                                    onCreateLabel?.(lbl.id);
                                  }}
                                  className="w-full px-3.5 py-1.5 hover:bg-[#f2f3ef] text-left cursor-pointer"
                                >
                                  Add sublabel
                                </button>
                              )}
                                </motion.div>
                              )}
                            </AnimatePresence>,
                            document.body
                          )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}
          </div>
          {scrollThumb.visible && (
            <div
              aria-hidden="true"
              style={{
                height: `${scrollThumb.height}px`,
                transform: `translateY(${scrollThumb.top}px)`,
              }}
              className={`pointer-events-none absolute right-0.5 top-0 w-[1.5px] rounded-full bg-[#5a655e]/45 transition-opacity duration-300 ease-out ${
                sidebarHovered || sidebarScrolling ? "opacity-100" : "opacity-0"
              }`}
            />
          )}
        </div>
      </div>

      {/* Bottom Storage Card */}
      {!collapsed && (
        <motion.div
          {...hoverLiftProps}
          onClick={() => router.push("/account/storage")}
          title="Click to view storage breakdown (Documents, Images, Mail)"
          className="mt-1.5 p-2.5 rounded-2xl bg-white border border-[#e5e7e2] hover:border-[#2a7de1]/40 hover:shadow-sm transition-all cursor-pointer"
        >
          <div className="flex items-center justify-between mb-1.5">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-[#181c1a]">
              <HardDrive className="w-3.5 h-3.5 text-[#2a7de1]" />
              <span>Storage</span>
            </div>
            <span
              className={`text-[11px] font-semibold ${
                storagePct >= 85 ? "text-[#b42318]" : "text-[#2a7de1]"
              }`}
            >
              {storagePct}%
            </span>
          </div>
          <div className="w-full h-1.5 bg-[#f2f3ef] rounded-full overflow-hidden mb-1.5">
            <div
              className={`h-full rounded-full transition-all ${
                storagePct >= 85 ? "bg-[#b42318]" : "bg-[#2a7de1]"
              }`}
              style={{ width: `${Math.max(storagePct, usedMb > 0 ? 3 : 0)}%` }}
            />
          </div>
          <div className="flex items-center justify-between text-[11px] text-[#5a655e] gap-1">
            <span className="truncate">
              {formatMb(usedMb)} of {formatMb(quotaMb)}
            </span>
            <span className="shrink-0 font-medium text-[#046638]">
              {formatMb(remainingMb)} free
            </span>
          </div>
        </motion.div>
      )}
    </motion.aside>
  );
}
