"use client";

import React from "react";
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
    <aside
      className={`h-full flex flex-col justify-between bg-[#f6f8fc] transition-all duration-200 shrink-0 ${
        collapsed ? "w-[72px] px-2" : "w-[256px] px-3"
      } py-2`}
    >
      <div className="flex flex-col gap-4 overflow-y-auto">
        {/* Gmail-style Compose FAB */}
        <div>
          <button
            onClick={onCompose}
            className={`flex items-center justify-center gap-3 bg-[#c2e7ff] hover:bg-[#b2dcfa] hover:shadow-md text-[#001d35] font-medium transition-all cursor-pointer ${
              collapsed
                ? "w-14 h-14 rounded-2xl mx-auto"
                : "h-14 px-6 rounded-2xl shadow-sm"
            }`}
            title="Compose new business email (C)"
          >
            <Pencil className="w-5 h-5 shrink-0" />
            {!collapsed && <span className="text-[14px]">Compose</span>}
          </button>
        </div>

        {/* Primary Folders */}
        <nav className="flex flex-col gap-0.5">
          {FOLDER_ITEMS.map((item) => {
            const Icon = item.icon;
            const isActive = !activeLabel && activeFolder === item.id;
            const count = unreadCounts[item.id] || 0;

            return (
              <button
                key={item.id}
                onClick={() => onSelectFolder(item.id)}
                title={item.label}
                className={`flex items-center justify-between h-9 rounded-full transition-colors cursor-pointer ${
                  collapsed ? "px-0 justify-center w-10 mx-auto" : "px-4"
                } ${
                  isActive
                    ? "bg-[#d3e3fd] text-[#001d35] font-semibold"
                    : "text-[#444746] hover:bg-[#eaeef4]"
                }`}
              >
                <div className="flex items-center gap-3.5 min-w-0">
                  <Icon
                    className={`w-[18px] h-[18px] shrink-0 ${
                      isActive ? "text-[#0b57d0]" : "text-[#444746]"
                    }`}
                  />
                  {!collapsed && (
                    <span className="text-[14px] truncate">{item.label}</span>
                  )}
                </div>
                {!collapsed && count > 0 && (
                  <span
                    className={`text-xs ${
                      isActive
                        ? "font-bold text-[#001d35]"
                        : "font-medium text-[#444746]"
                    }`}
                  >
                    {count}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        {/* Business Labels Section */}
        {!collapsed && (
          <div className="pt-2 border-t border-[#e1e5ea]">
            <div className="px-4 py-1.5 flex items-center justify-between">
              <span className="text-xs font-semibold text-[#5f6368] uppercase tracking-wider">
                Labels
              </span>
              <Tag className="w-3.5 h-3.5 text-[#5f6368]" />
            </div>
            {labels.length === 0 ? (
              <p className="px-4 py-2 text-xs text-[#5f6368]">
                No labels created yet
              </p>
            ) : (
              <div className="flex flex-col gap-0.5 mt-1">
                {labels.map((lbl) => {
                  const isSelected = activeLabel === lbl.id;
                  return (
                    <button
                      key={lbl.id}
                      onClick={() => onSelectLabel(lbl.id)}
                      className={`flex items-center gap-3 px-4 h-8 rounded-full text-[13px] transition-colors cursor-pointer ${
                        isSelected
                          ? "bg-[#d3e3fd] text-[#001d35] font-semibold"
                          : "text-[#444746] hover:bg-[#eaeef4]"
                      }`}
                    >
                      <span
                        className="w-2.5 h-2.5 rounded-full shrink-0"
                        style={{ backgroundColor: lbl.color }}
                      />
                      <span className="truncate">{lbl.name}</span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Bottom SMTP Relay Card */}
      {!collapsed && (
        <div
          onClick={onOpenSmtpSettings}
          className="mt-3 p-3 rounded-2xl bg-white border border-[#e1e3e1] hover:border-[#c2d7fa] hover:shadow-sm transition-all cursor-pointer"
        >
          <div className="flex items-center justify-between mb-1.5">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-[#1f1f1f]">
              <Server className="w-3.5 h-3.5 text-[#1a73e8]" />
              <span>SMTP Relay</span>
            </div>
            {smtpConfig.dailyLimit > 0 && (
              <span className="text-[11px] font-medium text-[#188038]">
                {quotaPercent}%
              </span>
            )}
          </div>
          {smtpConfig.host ? (
            <>
              <div className="w-full h-1.5 bg-[#e8f0fe] rounded-full overflow-hidden mb-1.5">
                <div
                  className="h-full bg-[#1a73e8] rounded-full transition-all"
                  style={{ width: `${quotaPercent}%` }}
                />
              </div>
              <p className="text-[11px] text-[#5f6368] truncate">
                {smtpConfig.host}:{smtpConfig.port}
              </p>
            </>
          ) : (
            <p className="text-[11px] text-[#5f6368]">
              Not configured — click to setup
            </p>
          )}
        </div>
      )}
    </aside>
  );
}
