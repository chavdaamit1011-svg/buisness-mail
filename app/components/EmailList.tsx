"use client";

import React from "react";
import {
  RotateCw,
  Trash2,
  MailOpen,
  Mail,
  Archive,
  Star,
  Paperclip,
  Inbox,
  Briefcase,
  IndianRupee,
  ShieldAlert,
  Columns2,
  Rows3,
} from "lucide-react";
import { BusinessLabel, CategoryTab, EmailMessage, FolderId } from "../types/mail";

interface EmailListProps {
  emails: EmailMessage[];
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
  onRefresh: () => void;
  splitPane: boolean;
  onToggleSplitPane: () => void;
}

const CATEGORY_TABS: {
  id: CategoryTab;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}[] = [
  { id: "primary", label: "Primary", icon: Inbox },
  { id: "clients", label: "Clients", icon: Briefcase },
  { id: "finance", label: "Finance", icon: IndianRupee },
  { id: "system", label: "System", icon: ShieldAlert },
];

export default function EmailList({
  emails,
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
  onRefresh,
  splitPane,
  onToggleSplitPane,
}: EmailListProps) {
  const allSelected =
    emails.length > 0 && selectedIds.length === emails.length;

  return (
    <div className="flex flex-col h-full bg-white rounded-2xl border border-[#e1e3e1] overflow-hidden">
      {/* Top Action Toolbar */}
      <div className="h-12 px-3 flex items-center justify-between border-b border-[#f1f3f4] shrink-0">
        <div className="flex items-center gap-1">
          <button
            onClick={onToggleSelectAll}
            title={allSelected ? "Deselect all" : "Select all"}
            className="p-2 rounded-lg hover:bg-[#f1f3f4] flex items-center cursor-pointer"
          >
            <input
              type="checkbox"
              checked={allSelected}
              onChange={() => {}}
              className="w-4 h-4 accent-[#1a73e8] cursor-pointer"
            />
          </button>

          {selectedIds.length > 0 ? (
            <div className="flex items-center gap-1 ml-1">
              <button
                onClick={() => onArchiveEmails(selectedIds)}
                title="Archive selected"
                className="p-2 rounded-full hover:bg-[#f1f3f4] text-[#444746] cursor-pointer"
              >
                <Archive className="w-4 h-4" />
              </button>
              <button
                onClick={() => onDeleteEmails(selectedIds)}
                title="Delete selected"
                className="p-2 rounded-full hover:bg-[#f1f3f4] text-[#444746] cursor-pointer"
              >
                <Trash2 className="w-4 h-4" />
              </button>
              <button
                onClick={() => onMarkRead(selectedIds, true)}
                title="Mark as read"
                className="p-2 rounded-full hover:bg-[#f1f3f4] text-[#444746] cursor-pointer"
              >
                <MailOpen className="w-4 h-4" />
              </button>
              <button
                onClick={() => onMarkRead(selectedIds, false)}
                title="Mark as unread"
                className="p-2 rounded-full hover:bg-[#f1f3f4] text-[#444746] cursor-pointer"
              >
                <Mail className="w-4 h-4" />
              </button>
              <span className="ml-2 text-xs font-medium text-[#1a73e8]">
                {selectedIds.length} selected
              </span>
            </div>
          ) : (
            <button
              onClick={onRefresh}
              title="Refresh"
              className="p-2 rounded-full hover:bg-[#f1f3f4] text-[#444746] cursor-pointer"
            >
              <RotateCw className="w-4 h-4" />
            </button>
          )}
        </div>

        <div className="flex items-center gap-2">
          <span className="text-xs text-[#5f6368] hidden sm:inline">
            {emails.length === 0 ? "0" : `1–${emails.length}`} of {emails.length}
          </span>
          <button
            onClick={onToggleSplitPane}
            title={splitPane ? "Switch to full list view" : "Switch to split-pane view"}
            className={`p-2 rounded-lg transition-colors cursor-pointer ${
              splitPane
                ? "bg-[#e8f0fe] text-[#1a73e8]"
                : "hover:bg-[#f1f3f4] text-[#444746]"
            }`}
          >
            {splitPane ? (
              <Rows3 className="w-4 h-4" />
            ) : (
              <Columns2 className="w-4 h-4" />
            )}
          </button>
        </div>
      </div>

      {/* Gmail Category Tabs (Inbox only) */}
      {activeFolder === "inbox" && (
        <div className="grid grid-cols-4 border-b border-[#f1f3f4] shrink-0">
          {CATEGORY_TABS.map((tab) => {
            const Icon = tab.icon;
            const active = activeCategory === tab.id;
            return (
              <button
                key={tab.id}
                onClick={() => onSelectCategory(tab.id)}
                className={`relative flex items-center gap-2.5 px-4 py-3 text-[13px] font-medium transition-colors cursor-pointer truncate ${
                  active
                    ? "text-[#0b57d0]"
                    : "text-[#444746] hover:bg-[#f8f9fa]"
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                <span className="truncate">{tab.label}</span>
                {active && (
                  <span className="absolute bottom-0 left-3 right-3 h-[3px] bg-[#0b57d0] rounded-t-full" />
                )}
              </button>
            );
          })}
        </div>
      )}

      {/* Email Rows */}
      <div className="flex-1 overflow-y-auto divide-y divide-[#f1f3f4]">
        {emails.length === 0 ? (
          <div className="h-full flex flex-col items-center justify-center py-16 px-4 text-center">
            <div className="w-14 h-14 rounded-full bg-[#f1f3f4] flex items-center justify-center mb-3">
              <Inbox className="w-7 h-7 text-[#5f6368]" />
            </div>
            <p className="text-sm font-medium text-[#1f1f1f]">
              Your {activeFolder} is empty
            </p>
            <p className="text-xs text-[#5f6368] mt-1">
              Messages will appear here once your database and mail server are connected.
            </p>
          </div>
        ) : (
          emails.map((email) => {
            const isSelected = selectedIds.includes(email.id);
            const isActive = activeEmailId === email.id;

            return (
              <div
                key={email.id}
                onClick={() => onOpenEmail(email.id)}
                className={`group flex items-center gap-2 sm:gap-3 px-3 py-2.5 cursor-pointer transition-colors relative ${
                  isActive
                    ? "bg-[#e8f0fe]"
                    : isSelected
                    ? "bg-[#c2dbff]/40"
                    : email.isRead
                    ? "bg-[#f8fafd] hover:bg-[#f1f4f9]"
                    : "bg-white hover:bg-[#f5f8fd]"
                }`}
              >
                {/* Checkbox + Star */}
                <div
                  className="flex items-center gap-1.5 shrink-0"
                  onClick={(e) => e.stopPropagation()}
                >
                  <input
                    type="checkbox"
                    checked={isSelected}
                    onChange={() => onToggleSelect(email.id)}
                    className="w-4 h-4 accent-[#1a73e8] cursor-pointer"
                  />
                  <button
                    onClick={(e) => onToggleStar(email.id, e)}
                    title={email.isStarred ? "Unstar" : "Star"}
                    className="p-1 rounded-full hover:bg-[#e1e5ea] cursor-pointer"
                  >
                    <Star
                      className={`w-4 h-4 ${
                        email.isStarred
                          ? "fill-[#f4b400] text-[#f4b400]"
                          : "text-[#9aa0a6]"
                      }`}
                    />
                  </button>
                </div>

                {/* Sender + Company */}
                <div className="w-36 sm:w-48 shrink-0 truncate">
                  <div className="flex items-center gap-1.5">
                    <span
                      className={`text-[13px] truncate ${
                        email.isRead
                          ? "font-normal text-[#444746]"
                          : "font-bold text-[#1f1f1f]"
                      }`}
                    >
                      {email.senderName}
                    </span>
                    {email.threadCount && email.threadCount > 1 && (
                      <span className="text-[11px] text-[#5f6368] font-normal">
                        {email.threadCount}
                      </span>
                    )}
                  </div>
                  {email.senderCompany && (
                    <span className="text-[11px] text-[#5f6368] truncate block">
                      {email.senderCompany}
                    </span>
                  )}
                </div>

                {/* Subject + Snippet + Labels */}
                <div className="flex-1 min-w-0 flex items-center gap-2">
                  <div className="flex items-center gap-1.5 shrink-0">
                    {email.labels.slice(0, 2).map((lblId) => {
                      const lbl = labels.find((b) => b.id === lblId);
                      if (!lbl) return null;
                      return (
                        <span
                          key={lbl.id}
                          className={`hidden md:inline-flex px-1.5 py-0.5 rounded text-[10px] font-medium ${lbl.bgColor} ${lbl.textColor}`}
                        >
                          {lbl.name}
                        </span>
                      );
                    })}
                  </div>
                  <p className="text-[13px] truncate text-[#5f6368]">
                    <span
                      className={
                        email.isRead
                          ? "font-normal text-[#1f1f1f]"
                          : "font-bold text-[#1f1f1f]"
                      }
                    >
                      {email.subject}
                    </span>
                    <span className="mx-1.5 text-[#9aa0a6]">—</span>
                    <span>{email.snippet}</span>
                  </p>
                </div>

                {/* Attachment Icon + Timestamp + Hover Actions */}
                <div className="flex items-center gap-2 shrink-0 ml-2">
                  {email.attachments && email.attachments.length > 0 && (
                    <Paperclip className="w-3.5 h-3.5 text-[#5f6368]" />
                  )}

                  <span
                    className={`text-xs whitespace-nowrap group-hover:hidden ${
                      email.isRead
                        ? "text-[#5f6368] font-normal"
                        : "text-[#1f1f1f] font-bold"
                    }`}
                  >
                    {email.timestamp}
                  </span>

                  <div
                    className="hidden group-hover:flex items-center gap-0.5"
                    onClick={(e) => e.stopPropagation()}
                  >
                    <button
                      onClick={() => onArchiveEmails([email.id])}
                      title="Archive"
                      className="p-1.5 rounded-full hover:bg-[#dfe3e8] text-[#444746] cursor-pointer"
                    >
                      <Archive className="w-4 h-4" />
                    </button>
                    <button
                      onClick={() => onDeleteEmails([email.id])}
                      title="Delete"
                      className="p-1.5 rounded-full hover:bg-[#dfe3e8] text-[#444746] cursor-pointer"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                    <button
                      onClick={() => onMarkRead([email.id], !email.isRead)}
                      title={email.isRead ? "Mark as unread" : "Mark as read"}
                      className="p-1.5 rounded-full hover:bg-[#dfe3e8] text-[#444746] cursor-pointer"
                    >
                      {email.isRead ? (
                        <Mail className="w-4 h-4" />
                      ) : (
                        <MailOpen className="w-4 h-4" />
                      )}
                    </button>
                  </div>
                </div>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}
