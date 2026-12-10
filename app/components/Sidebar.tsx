"use client";

import React from "react";
import { motion } from "framer-motion";
import {
  Inbox,
  Star,
  Clock,
  Send,
  FileText,
  AlertOctagon,
  Trash2,
  Pencil,
  Tag,
  Server,
} from "lucide-react";
import { BusinessLabel, FolderId, SmtpConfig } from "../types/mail";
import { hoverLiftProps, springTransition } from "../../lib/motion";
import Tooltip from "./ui/Tooltip";

interface SidebarProps {
  collapsed: boolean;
  activeFolder: FolderId;
  activeLabel: string | null;
  labels: BusinessLabel[];
  onSelectFolder: (folder: FolderId) => void;
  onSelectLabel: (labelId: string) => void;
  onCompose: () => void;
  unreadCounts: Record<FolderId, number>;
  smtpConfig: SmtpConfig;
  onOpenSmtpSettings: () => void;
}

const FOLDER_ITEMS: {
  id: FolderId;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}[] = [
  { id: "inbox", label: "Inbox", icon: Inbox },
  { id: "starred", label: "Starred", icon: Star },
  { id: "snoozed", label: "Snoozed", icon: Clock },
  { id: "sent", label: "Sent", icon: Send },
  { id: "drafts", label: "Drafts", icon: FileText },
  { id: "spam", label: "Spam", icon: AlertOctagon },
  { id: "trash", label: "Trash", icon: Trash2 },
];

export default function Sidebar({
  collapsed,
  activeFolder,
  activeLabel,
  labels,
  onSelectFolder,
  onSelectLabel,
  onCompose,
  unreadCounts,
  smtpConfig,
  onOpenSmtpSettings,
}: SidebarProps) {
  const quotaPercent =
    smtpConfig.dailyLimit > 0
      ? Math.min(100, Math.round((smtpConfig.sentToday / smtpConfig.dailyLimit) * 100))
      : 0;

  return (
    <motion.aside
      layout
      transition={springTransition}
      className={`h-full flex flex-col justify-between bg-[#f8f8f6] shrink-0 ${
        collapsed ? "w-[74px] px-2" : "w-[252px] px-3"
      } py-3`}
    >
      <div className="flex flex-col gap-3 min-h-0 flex-1">
        {/* Compose Button (outside scroll container so hover lift never clips) */}
        <div className="pt-1 shrink-0">
          <Tooltip content="Compose new business email (C)" side="right">
            <motion.button
              {...hoverLiftProps}
              onClick={onCompose}
              className={`flex items-center justify-center gap-3 bg-[#003298] hover:bg-[#4a007e] text-white font-medium shadow-sm hover:shadow-md transition-colors cursor-pointer ${
                collapsed
                  ? "w-13 h-13 rounded-2xl mx-auto"
                  : "h-12 px-5 rounded-2xl w-full sm:w-auto"
              }`}
            >
              <Pencil className="w-4 h-4 shrink-0" />
              {!collapsed && <span className="text-[14px]">Compose</span>}
            </motion.button>
          </Tooltip>
        </div>

        {/* Scrollable Folders & Labels */}
        <div className="flex flex-col gap-4 overflow-y-auto py-1.5 pl-0.5 pr-2 flex-1">
          {/* Primary Folders with Framer Motion layoutId */}
          <nav className="flex flex-col gap-1">
            {FOLDER_ITEMS.map((item) => {
              const Icon = item.icon;
              const isActive = !activeLabel && activeFolder === item.id;
              const count = unreadCounts[item.id] || 0;

              return (
                <Tooltip
                  key={item.id}
                  content={item.label}
                  side="right"
                  disabled={!collapsed}
                  className={collapsed ? "w-full justify-center" : "w-full"}
                >
                  <motion.button
                    whileHover={{ x: collapsed ? 0 : 3 }}
                    whileTap={{ scale: 0.98 }}
                    transition={{ duration: 0.14 }}
                    onClick={() => onSelectFolder(item.id)}
                    className={`relative flex items-center justify-between h-9.5 rounded-full transition-colors cursor-pointer ${
                      collapsed ? "px-0 justify-center w-10 mx-auto" : "px-4 w-full"
                    } ${
                      isActive
                        ? "text-[#003298] font-semibold"
                        : "text-[#181c1a]/80 hover:bg-[#f2f3ef]"
                    }`}
                  >
                {isActive && (
                  <motion.span
                    layoutId="sidebar-active-folder"
                    transition={springTransition}
                    className="absolute inset-0 rounded-full bg-[#003298]/10 border border-[#003298]/20"
                  />
                )}
                <div className="relative z-10 flex items-center gap-3.5 min-w-0">
                  <Icon
                    className={`w-[18px] h-[18px] shrink-0 ${
                      isActive ? "text-[#003298]" : "text-[#5a655e]"
                    }`}
                  />
                  {!collapsed && (
                    <span className="text-[14px] truncate">{item.label}</span>
                  )}
                </div>
                {!collapsed && count > 0 && (
                  <span
                    className={`relative z-10 text-xs px-2 py-0.5 rounded-full ${
                      isActive
                        ? "bg-[#003298] text-white font-semibold"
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
        </nav>

        {/* Business Labels Section */}
        {!collapsed && (
          <div className="pt-2 border-t border-[#e5e7e2]">
            <div className="px-4 py-1.5 flex items-center justify-between">
              <span className="text-xs font-semibold text-[#5a655e] uppercase tracking-wider">
                Labels
              </span>
              <Tag className="w-3.5 h-3.5 text-[#4a007e]" />
            </div>
            {labels.length === 0 ? (
              <p className="px-4 py-2 text-xs text-[#5a655e]">
                No labels created yet
              </p>
            ) : (
              <div className="flex flex-col gap-0.5 mt-1">
                {labels.map((lbl) => {
                  const isSelected = activeLabel === lbl.id;
                  return (
                    <motion.button
                      key={lbl.id}
                      whileHover={{ x: 3 }}
                      onClick={() => onSelectLabel(lbl.id)}
                      className={`relative flex items-center gap-3 px-4 h-8 rounded-full text-[13px] transition-colors cursor-pointer ${
                        isSelected
                          ? "text-[#4a007e] font-semibold"
                          : "text-[#181c1a]/80 hover:bg-[#f2f3ef]"
                      }`}
                    >
                      {isSelected && (
                        <motion.span
                          layoutId="sidebar-active-label"
                          transition={springTransition}
                          className="absolute inset-0 rounded-full bg-[#4a007e]/10"
                        />
                      )}
                      <span
                        className="relative z-10 w-2.5 h-2.5 rounded-full shrink-0"
                        style={{ backgroundColor: lbl.color }}
                      />
                      <span className="relative z-10 truncate">{lbl.name}</span>
                    </motion.button>
                  );
                })}
              </div>
            )}
          </div>
        )}
        </div>
      </div>

      {/* Bottom SMTP Relay Card */}
      {!collapsed && (
        <motion.div
          {...hoverLiftProps}
          onClick={onOpenSmtpSettings}
          className="mt-3 p-3.5 rounded-2xl bg-white border border-[#e5e7e2] hover:border-[#046638]/40 hover:shadow-sm transition-all cursor-pointer"
        >
          <div className="flex items-center justify-between mb-1.5">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-[#181c1a]">
              <Server className="w-3.5 h-3.5 text-[#046638]" />
              <span>SMTP Relay</span>
            </div>
            {smtpConfig.dailyLimit > 0 && (
              <span className="text-[11px] font-semibold text-[#046638]">
                {quotaPercent}%
              </span>
            )}
          </div>
          {smtpConfig.host ? (
            <>
              <div className="w-full h-1.5 bg-[#f2f3ef] rounded-full overflow-hidden mb-1.5">
                <div
                  className="h-full bg-[#046638] rounded-full transition-all"
                  style={{ width: `${quotaPercent}%` }}
                />
              </div>
              <p className="text-[11px] text-[#5a655e] truncate">
                {smtpConfig.host}:{smtpConfig.port}
              </p>
            </>
          ) : (
            <p className="text-[11px] text-[#5a655e]">
              Not configured — click to setup
            </p>
          )}
        </motion.div>
      )}
    </motion.aside>
  );
}
