"use client";

import React from "react";
import { motion } from "framer-motion";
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
import { hoverScaleProps, springTransition } from "../../lib/motion";
import Tooltip from "./ui/Tooltip";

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
    <div className="flex flex-col h-full bg-white rounded-2xl border border-[#e5e7e2] shadow-xs overflow-hidden">
      {/* Top Action Toolbar */}
      <div className="h-12 px-3 flex items-center justify-between border-b border-[#f2f3ef] bg-white shrink-0">
        <div className="flex items-center gap-1">
          <Tooltip content={allSelected ? "Deselect all" : "Select all"} side="bottom">
            <button
              onClick={onToggleSelectAll}
              className="p-2 rounded-lg hover:bg-[#f2f3ef] flex items-center cursor-pointer"
            >
              <input
                type="checkbox"
                checked={allSelected}
                onChange={() => {}}
                className="w-4 h-4 accent-[#003298] cursor-pointer"
              />
            </button>
          </Tooltip>

          {selectedIds.length > 0 ? (
            <div className="flex items-center gap-1 ml-1">
              <Tooltip content="Archive selected" side="bottom">
                <motion.button
                  {...hoverScaleProps}
                  onClick={() => onArchiveEmails(selectedIds)}
                  className="p-2 rounded-full hover:bg-[#f2f3ef] text-[#181c1a] cursor-pointer"
                >
                  <Archive className="w-4 h-4" />
                </motion.button>
              </Tooltip>
              <Tooltip content="Delete selected" side="bottom">
                <motion.button
                  {...hoverScaleProps}
                  onClick={() => onDeleteEmails(selectedIds)}
                  className="p-2 rounded-full hover:bg-[#f2f3ef] text-[#4a007e] cursor-pointer"
                >
                  <Trash2 className="w-4 h-4" />
                </motion.button>
              </Tooltip>
              <Tooltip content="Mark as read" side="bottom">
                <motion.button
                  {...hoverScaleProps}
                  onClick={() => onMarkRead(selectedIds, true)}
                  className="p-2 rounded-full hover:bg-[#f2f3ef] text-[#046638] cursor-pointer"
                >
                  <MailOpen className="w-4 h-4" />
                </motion.button>
              </Tooltip>
              <Tooltip content="Mark as unread" side="bottom">
                <motion.button
                  {...hoverScaleProps}
                  onClick={() => onMarkRead(selectedIds, false)}
                  className="p-2 rounded-full hover:bg-[#f2f3ef] text-[#003298] cursor-pointer"
                >
                  <Mail className="w-4 h-4" />
                </motion.button>
              </Tooltip>
              <span className="ml-2 text-xs font-semibold text-[#003298]">
                {selectedIds.length} selected
              </span>
            </div>
          ) : (
            <Tooltip content="Refresh" side="bottom">
              <motion.button
                {...hoverScaleProps}
                onClick={onRefresh}
                className="p-2 rounded-full hover:bg-[#f2f3ef] text-[#003298] cursor-pointer"
              >
                <RotateCw className="w-4 h-4" />
              </motion.button>
            </Tooltip>
          )}
        </div>

        <div className="flex items-center gap-2">
          <span className="text-xs text-[#5a655e] hidden sm:inline">
            {emails.length === 0 ? "0" : `1–${emails.length}`} of {emails.length}
          </span>
          <Tooltip
            content={splitPane ? "Switch to full list view" : "Switch to split-pane view"}
            side="bottom"
          >
            <motion.button
              {...hoverScaleProps}
              onClick={onToggleSplitPane}
              className={`p-2 rounded-lg transition-colors cursor-pointer ${
                splitPane
                  ? "bg-[#003298]/10 text-[#003298]"
                  : "hover:bg-[#f2f3ef] text-[#5a655e]"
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

      {/* Category Tabs (Inbox only) with Framer Motion layoutId */}
      {activeFolder === "inbox" && (
        <div className="grid grid-cols-4 border-b border-[#f2f3ef] bg-[#f8f8f6]/50 shrink-0">
          {CATEGORY_TABS.map((tab) => {
            const Icon = tab.icon;
            const active = activeCategory === tab.id;
            return (
              <button
                key={tab.id}
                onClick={() => onSelectCategory(tab.id)}
                className={`relative flex items-center gap-2.5 px-4 py-3 text-[13px] font-medium transition-colors cursor-pointer truncate ${
                  active
                    ? "text-[#003298] font-semibold"
                    : "text-[#5a655e] hover:bg-[#f2f3ef]"
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                <span className="truncate">{tab.label}</span>
                {active && (
                  <motion.span
                    layoutId="category-tab-indicator"
                    transition={springTransition}
                    className="absolute bottom-0 left-3 right-3 h-[3px] bg-[#003298] rounded-t-full"
                  />
                )}
              </button>
            );
          })}
        </div>
      )}

      {/* Email Rows */}
      <div className="flex-1 overflow-y-auto divide-y divide-[#f2f3ef]">
        {emails.length === 0 ? (
          <motion.div
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            className="h-full flex flex-col items-center justify-center py-16 px-4 text-center"
          >
            <div className="w-14 h-14 rounded-full bg-[#f2f3ef] border border-[#e5e7e2] flex items-center justify-center mb-3">
              <Inbox className="w-7 h-7 text-[#003298]" />
            </div>
            <p className="text-sm font-semibold text-[#181c1a]">
              Your {activeFolder} is empty
            </p>
            <p className="text-xs text-[#5a655e] mt-1 max-w-xs">
              Messages will appear here once your mailbox is synced.
            </p>
          </motion.div>
        ) : (
          emails.map((email) => {
            const isSelected = selectedIds.includes(email.id);
            const isActive = activeEmailId === email.id;

            return (
              <motion.div
                key={email.id}
                whileHover={{ x: 2 }}
                transition={{ duration: 0.12 }}
                onClick={() => onOpenEmail(email.id)}
                className={`group flex items-center gap-2 sm:gap-3 px-3 py-2.5 cursor-pointer transition-colors relative ${
                  isActive
                    ? "bg-[#003298]/8 border-l-3 border-l-[#003298]"
                    : isSelected
                    ? "bg-[#4a007e]/8"
                    : email.isRead
                    ? "bg-[#f8f8f6]/60 hover:bg-[#f2f3ef]"
                    : "bg-white hover:bg-[#f8f8f6]"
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
                    className="w-4 h-4 accent-[#003298] cursor-pointer"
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
                            ? "fill-[#4a007e] text-[#4a007e]"
                            : "text-[#5a655e]/60"
                        }`}
                      />
                    </motion.button>
                  </Tooltip>
                </div>

                {/* Sender + Company */}
                <div className="w-36 sm:w-48 shrink-0 truncate">
                  <div className="flex items-center gap-1.5">
                    <span
                      className={`text-[13px] truncate ${
                        email.isRead
                          ? "font-normal text-[#5a655e]"
                          : "font-bold text-[#181c1a]"
                      }`}
                    >
                      {email.senderName}
                    </span>
                    {email.threadCount && email.threadCount > 1 && (
                      <span className="text-[11px] text-[#046638] font-semibold">
                        {email.threadCount}
                      </span>
                    )}
                  </div>
                  {email.senderCompany && (
                    <span className="text-[11px] text-[#5a655e] truncate block">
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
                  <p className="text-[13px] truncate text-[#5a655e]">
                    <span
                      className={
                        email.isRead
                          ? "font-normal text-[#181c1a]"
                          : "font-bold text-[#181c1a]"
                      }
                    >
                      {email.subject}
                    </span>
                    <span className="mx-1.5 text-[#5a655e]/50">—</span>
                    <span>{email.snippet}</span>
                  </p>
                </div>

                {/* Attachment Icon + Timestamp + Hover Actions */}
                <div className="flex items-center gap-2 shrink-0 ml-2">
                  {email.attachments && email.attachments.length > 0 && (
                    <Paperclip className="w-3.5 h-3.5 text-[#046638]" />
                  )}

                  <span
                    className={`text-xs whitespace-nowrap group-hover:hidden ${
                      email.isRead
                        ? "text-[#5a655e] font-normal"
                        : "text-[#003298] font-bold"
                    }`}
                  >
                    {email.timestamp}
                  </span>

                  <div
                    className="hidden group-hover:flex items-center gap-0.5"
                    onClick={(e) => e.stopPropagation()}
                  >
                    <Tooltip content="Archive" side="top">
                      <motion.button
                        {...hoverScaleProps}
                        onClick={() => onArchiveEmails([email.id])}
                        className="p-1.5 rounded-full hover:bg-[#e5e7e2] text-[#046638] cursor-pointer"
                      >
                        <Archive className="w-4 h-4" />
                      </motion.button>
                    </Tooltip>
                    <Tooltip content="Delete" side="top">
                      <motion.button
                        {...hoverScaleProps}
                        onClick={() => onDeleteEmails([email.id])}
                        className="p-1.5 rounded-full hover:bg-[#e5e7e2] text-[#4a007e] cursor-pointer"
                      >
                        <Trash2 className="w-4 h-4" />
                      </motion.button>
                    </Tooltip>
                    <Tooltip
                      content={email.isRead ? "Mark as unread" : "Mark as read"}
                      side="top"
                    >
                      <motion.button
                        {...hoverScaleProps}
                        onClick={() => onMarkRead([email.id], !email.isRead)}
                        className="p-1.5 rounded-full hover:bg-[#e5e7e2] text-[#003298] cursor-pointer"
                      >
                        {email.isRead ? (
                          <Mail className="w-4 h-4" />
                        ) : (
                          <MailOpen className="w-4 h-4" />
                        )}
                      </motion.button>
                    </Tooltip>
                  </div>
                </div>
              </motion.div>
            );
          })
        )}
      </div>
    </div>
  );
}
