"use client";

import React from "react";
import Link from "next/link";
import {
  Menu,
  Search,
  SlidersHorizontal,
  Settings,
  Server,
  X,
  Building2,
  CheckCircle2,
  AlertCircle,
  Shield,
  LogIn,
  LogOut,
} from "lucide-react";
import { SmtpConfig } from "../types/mail";

interface TopBarProps {
  sidebarCollapsed: boolean;
  onToggleSidebar: () => void;
  searchQuery: string;
  onSearchChange: (q: string) => void;
  onlyUnread: boolean;
  onToggleOnlyUnread: () => void;
  onlyAttachments: boolean;
  onToggleOnlyAttachments: () => void;
  smtpConfig: SmtpConfig;
  onOpenSmtpSettings: () => void;
  searchInputRef: React.RefObject<HTMLInputElement | null>;
  loggedInEmail: string | null;
  onLogout: () => void;
}

export default function TopBar({
  onToggleSidebar,
  searchQuery,
  onSearchChange,
  onlyUnread,
  onToggleOnlyUnread,
  onlyAttachments,
  onToggleOnlyAttachments,
  smtpConfig,
  onOpenSmtpSettings,
  searchInputRef,
  loggedInEmail,
  onLogout,
}: TopBarProps) {
  const [showFilters, setShowFilters] = React.useState(false);

  return (
    <header className="h-16 px-3 sm:px-4 flex items-center justify-between gap-3 bg-[#f6f8fc] shrink-0">
      {/* Left: Hamburger + Kalpit Mail Brand */}
      <div className="flex items-center gap-2 min-w-[200px]">
        <button
          onClick={onToggleSidebar}
          title="Main menu"
          className="p-2.5 rounded-full hover:bg-[#e1e5ea] text-[#444746] transition-colors cursor-pointer"
        >
          <Menu className="w-5 h-5" />
        </button>

        <div className="flex items-center gap-2.5 pl-1">
          <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-[#1a73e8] to-[#0b57d0] flex items-center justify-center shadow-sm">
            <Server className="w-5 h-5 text-white" />
          </div>
          <div className="leading-tight">
            <div className="flex items-center gap-1.5">
              <span className="text-[19px] font-medium tracking-tight text-[#1f1f1f]">
                Kalpit<span className="text-[#1a73e8] font-semibold">Mail</span>
              </span>
              <span className="hidden md:inline-flex items-center px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wider rounded bg-[#e8f0fe] text-[#1967d2]">
                Business
              </span>
            </div>
            <p className="text-[11px] text-[#5f6368] hidden sm:block">
              {smtpConfig.senderDomain || "kalpitevolution.in"}
            </p>
          </div>
        </div>
      </div>

      {/* Center: Gmail-style Pill Search Bar */}
      <div className="flex-1 max-w-[720px] relative">
        <div className="flex items-center bg-[#eaf1fb] focus-within:bg-white focus-within:shadow-md rounded-full px-3 py-1.5 transition-all border border-transparent focus-within:border-[#d3e3fd]">
          <Search className="w-5 h-5 text-[#444746] ml-1 shrink-0" />
          <input
            ref={searchInputRef}
            type="text"
            value={searchQuery}
            onChange={(e) => onSearchChange(e.target.value)}
            placeholder="Search business mail ( / )"
            className="w-full bg-transparent px-3 py-1.5 text-[15px] text-[#1f1f1f] placeholder-[#5f6368] focus:outline-none"
          />
          {searchQuery && (
            <button
              onClick={() => onSearchChange("")}
              title="Clear search"
              className="p-1.5 rounded-full hover:bg-[#dce4f0] text-[#444746] cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          )}
          <button
            onClick={() => setShowFilters((v) => !v)}
            title="Show search options"
            className={`p-2 rounded-full transition-colors cursor-pointer ${
              showFilters || onlyUnread || onlyAttachments
                ? "bg-[#d3e3fd] text-[#0b57d0]"
                : "hover:bg-[#dce4f0] text-[#444746]"
            }`}
          >
            <SlidersHorizontal className="w-4 h-4" />
          </button>
        </div>

        {/* Quick Filter Dropdown */}
        {showFilters && (
          <div className="absolute left-0 right-0 top-13 bg-white rounded-2xl shadow-xl border border-[#e1e3e1] p-4 z-40">
            <div className="flex items-center justify-between mb-3">
              <span className="text-xs font-semibold uppercase tracking-wider text-[#5f6368]">
                Search Filters
              </span>
              <button
                onClick={() => setShowFilters(false)}
                className="text-xs text-[#1a73e8] hover:underline cursor-pointer"
              >
                Done
              </button>
            </div>
            <div className="flex flex-wrap gap-2">
              <button
                onClick={onToggleOnlyUnread}
                className={`px-3 py-1.5 rounded-full text-xs font-medium border transition-colors cursor-pointer ${
                  onlyUnread
                    ? "bg-[#e8f0fe] border-[#1a73e8] text-[#1967d2]"
                    : "bg-white border-[#dadce0] text-[#444746] hover:bg-[#f1f3f4]"
                }`}
              >
                Unread only
              </button>
              <button
                onClick={onToggleOnlyAttachments}
                className={`px-3 py-1.5 rounded-full text-xs font-medium border transition-colors cursor-pointer ${
                  onlyAttachments
                    ? "bg-[#e8f0fe] border-[#1a73e8] text-[#1967d2]"
                    : "bg-white border-[#dadce0] text-[#444746] hover:bg-[#f1f3f4]"
                }`}
              >
                Has attachment
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Right: SMTP Status Pill + Admin + Auth + Settings */}
      <div className="flex items-center gap-1.5 sm:gap-2">
        <button
          onClick={onOpenSmtpSettings}
          title="Configure SMTP Relay & DNS"
          className={`hidden lg:flex items-center gap-2 px-3 py-1.5 rounded-full text-xs font-medium border transition-colors cursor-pointer ${
            smtpConfig.connected && smtpConfig.host
              ? "bg-emerald-50 border-emerald-200 text-emerald-800 hover:bg-emerald-100"
              : "bg-white border-[#dadce0] text-[#444746] hover:bg-[#f1f3f4]"
          }`}
        >
          {smtpConfig.connected && smtpConfig.host ? (
            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
          ) : (
            <AlertCircle className="w-3.5 h-3.5 text-[#5f6368]" />
          )}
          <span>
            {smtpConfig.host
              ? `SMTP: ${smtpConfig.host}:${smtpConfig.port}`
              : "Configure SMTP"}
          </span>
        </button>

        <Link
          href="/admin"
          title="Open Admin Portal (Domains, DNS & Mailboxes)"
          className="hidden sm:inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-medium bg-white border border-[#dadce0] text-[#3c4043] hover:bg-[#f1f3f4] transition-colors"
        >
          <Shield className="w-3.5 h-3.5 text-[#1a73e8]" />
          <span>Admin</span>
        </Link>

        {loggedInEmail ? (
          <button
            onClick={onLogout}
            title={`Sign out (${loggedInEmail})`}
            className="hidden sm:inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-medium bg-white border border-[#dadce0] text-[#3c4043] hover:bg-rose-50 hover:text-rose-700 hover:border-rose-200 transition-colors cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>Sign out</span>
          </button>
        ) : (
          <Link
            href="/login"
            title="Mailbox Login"
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-medium bg-[#0b57d0] text-white hover:bg-[#0842a0] transition-colors"
          >
            <LogIn className="w-3.5 h-3.5" />
            <span>Sign in</span>
          </Link>
        )}

        <button
          onClick={onOpenSmtpSettings}
          title="SMTP & Workspace Settings"
          className="p-2.5 rounded-full hover:bg-[#e1e5ea] text-[#444746] transition-colors cursor-pointer"
        >
          <Settings className="w-5 h-5" />
        </button>

        {/* Business Account Badge */}
        <div
          title={loggedInEmail || "Not signed in"}
          className="ml-1 flex items-center gap-2 pl-2 pr-2.5 py-1 rounded-full bg-white border border-[#dadce0]"
        >
          <div className="w-7 h-7 rounded-full bg-[#1a73e8] text-white flex items-center justify-center text-xs font-semibold">
            {(loggedInEmail?.[0] || "K").toUpperCase()}
          </div>
          <div className="hidden xl:flex items-center gap-1 text-xs font-medium text-[#3c4043] max-w-[160px] truncate">
            <Building2 className="w-3.5 h-3.5 text-[#5f6368] shrink-0" />
            <span className="truncate">{loggedInEmail || "Guest"}</span>
          </div>
        </div>
      </div>
    </header>
  );
}
