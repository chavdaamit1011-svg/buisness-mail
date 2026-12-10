"use client";

import React from "react";
import Link from "next/link";
import { AnimatePresence, motion } from "framer-motion";
import {
  Menu,
  Search,
  SlidersHorizontal,
  Settings,
  X,
  Building2,
  CheckCircle2,
  AlertCircle,
  Shield,
  LogIn,
  LogOut,
} from "lucide-react";
import { SmtpConfig } from "../types/mail";
import BrandLogo from "./ui/BrandLogo";
import Tooltip from "./ui/Tooltip";
import { hoverScaleProps, modalVariants, springTransition } from "../../lib/motion";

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
    <header className="h-16 px-3 sm:px-4 flex items-center justify-between gap-3 bg-[#f8f8f6] border-b border-[#e5e7e2]/70 shrink-0">
      {/* Left: Hamburger + KalpitMail Brand Logo */}
      <div className="flex items-center gap-2 min-w-[200px]">
        <Tooltip content="Main menu" side="bottom">
          <motion.button
            {...hoverScaleProps}
            onClick={onToggleSidebar}
            className="p-2.5 rounded-full hover:bg-[#e5e7e2]/70 text-[#181c1a] transition-colors cursor-pointer"
          >
            <Menu className="w-5 h-5" />
          </motion.button>
        </Tooltip>

        <div className="flex items-center gap-2.5 pl-1">
          <BrandLogo size="md" />
          <span className="hidden md:inline-flex items-center px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider rounded-full bg-[#4a007e]/10 text-[#4a007e] border border-[#4a007e]/20">
            Business
          </span>
        </div>
      </div>

      {/* Center: Off-white Pill Search Bar */}
      <div className="flex-1 max-w-[700px] relative">
        <div className="flex items-center bg-[#f2f3ef] focus-within:bg-white focus-within:shadow-md rounded-full px-3 py-1.5 transition-all border border-[#e5e7e2] focus-within:border-[#003298]/40">
          <Search className="w-4 h-4 text-[#003298] ml-1.5 shrink-0" />
          <input
            ref={searchInputRef}
            type="text"
            value={searchQuery}
            onChange={(e) => onSearchChange(e.target.value)}
            placeholder="Search business mail ( / )"
            className="w-full bg-transparent px-3 py-1.5 text-[14px] text-[#181c1a] placeholder-[#5a655e] focus:outline-none"
          />
          {searchQuery && (
            <Tooltip content="Clear search" side="bottom">
              <motion.button
                {...hoverScaleProps}
                onClick={() => onSearchChange("")}
                className="p-1.5 rounded-full hover:bg-[#e5e7e2] text-[#4a007e] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </motion.button>
            </Tooltip>
          )}
          <Tooltip content="Show search options" side="bottom">
            <motion.button
              {...hoverScaleProps}
              onClick={() => setShowFilters((v) => !v)}
              className={`p-2 rounded-full transition-colors cursor-pointer ${
                showFilters || onlyUnread || onlyAttachments
                  ? "bg-[#003298] text-white"
                  : "hover:bg-[#e5e7e2] text-[#181c1a]"
              }`}
            >
              <SlidersHorizontal className="w-4 h-4" />
            </motion.button>
          </Tooltip>
        </div>

        {/* Quick Filter Dropdown */}
        <AnimatePresence>
          {showFilters && (
            <motion.div
              variants={modalVariants}
              initial="initial"
              animate="animate"
              exit="exit"
              transition={springTransition}
              className="absolute left-0 right-0 top-13 bg-white rounded-2xl shadow-xl border border-[#e5e7e2] p-4 z-40"
            >
              <div className="flex items-center justify-between mb-3">
                <span className="text-xs font-semibold uppercase tracking-wider text-[#5a655e]">
                  Search Filters
                </span>
                <button
                  onClick={() => setShowFilters(false)}
                  className="text-xs font-medium text-[#003298] hover:underline cursor-pointer"
                >
                  Done
                </button>
              </div>
              <div className="flex flex-wrap gap-2">
                <motion.button
                  {...hoverScaleProps}
                  onClick={onToggleOnlyUnread}
                  className={`px-3 py-1.5 rounded-full text-xs font-medium border transition-colors cursor-pointer ${
                    onlyUnread
                      ? "bg-[#003298]/10 border-[#003298] text-[#003298]"
                      : "bg-[#f8f8f6] border-[#e5e7e2] text-[#181c1a] hover:bg-[#f2f3ef]"
                  }`}
                >
                  Unread only
                </motion.button>
                <motion.button
                  {...hoverScaleProps}
                  onClick={onToggleOnlyAttachments}
                  className={`px-3 py-1.5 rounded-full text-xs font-medium border transition-colors cursor-pointer ${
                    onlyAttachments
                      ? "bg-[#4a007e]/10 border-[#4a007e] text-[#4a007e]"
                      : "bg-[#f8f8f6] border-[#e5e7e2] text-[#181c1a] hover:bg-[#f2f3ef]"
                  }`}
                >
                  Has attachment
                </motion.button>
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      {/* Right: SMTP Status Pill + Admin + Auth + Settings */}
      <div className="flex items-center gap-1.5 sm:gap-2">
        <Tooltip content="Configure SMTP Relay & DNS" side="bottom">
          <motion.button
            {...hoverScaleProps}
            onClick={onOpenSmtpSettings}
            className={`hidden lg:flex items-center gap-2 px-3 py-1.5 rounded-full text-xs font-medium border transition-colors cursor-pointer ${
              smtpConfig.connected && smtpConfig.host
                ? "bg-[#046638]/10 border-[#046638]/30 text-[#046638] hover:bg-[#046638]/15"
                : "bg-white border-[#e5e7e2] text-[#181c1a] hover:bg-[#f2f3ef]"
            }`}
          >
            {smtpConfig.connected && smtpConfig.host ? (
              <CheckCircle2 className="w-3.5 h-3.5 text-[#046638]" />
            ) : (
              <AlertCircle className="w-3.5 h-3.5 text-[#5a655e]" />
            )}
            <span>
              {smtpConfig.host
                ? `SMTP: ${smtpConfig.host}:${smtpConfig.port}`
                : "Configure SMTP"}
            </span>
          </motion.button>
        </Tooltip>

        <Tooltip content="Open Admin Portal (Domains, DNS & Mailboxes)" side="bottom">
          <motion.div {...hoverScaleProps}>
            <Link
              href="/admin"
              className="hidden sm:inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-medium bg-white border border-[#e5e7e2] text-[#181c1a] hover:border-[#4a007e]/40 hover:text-[#4a007e] transition-colors"
            >
              <Shield className="w-3.5 h-3.5 text-[#4a007e]" />
              <span>Admin</span>
            </Link>
          </motion.div>
        </Tooltip>

        {loggedInEmail ? (
          <Tooltip content={`Sign out (${loggedInEmail})`} side="bottom">
            <motion.button
              {...hoverScaleProps}
              onClick={onLogout}
              className="hidden sm:inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-medium bg-white border border-[#e5e7e2] text-[#181c1a] hover:border-[#4a007e] hover:text-[#4a007e] transition-colors cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>Sign out</span>
            </motion.button>
          </Tooltip>
        ) : (
          <Tooltip content="Mailbox Login" side="bottom">
            <motion.div {...hoverScaleProps}>
              <Link
                href="/login"
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-xs font-medium bg-[#003298] text-white hover:bg-[#003298]/90 transition-colors shadow-xs"
              >
                <LogIn className="w-3.5 h-3.5" />
                <span>Sign in</span>
              </Link>
            </motion.div>
          </Tooltip>
        )}

        <Tooltip content="SMTP & Workspace Settings" side="bottom">
          <motion.button
            {...hoverScaleProps}
            onClick={onOpenSmtpSettings}
            className="p-2.5 rounded-full hover:bg-[#e5e7e2]/70 text-[#181c1a] transition-colors cursor-pointer"
          >
            <Settings className="w-5 h-5" />
          </motion.button>
        </Tooltip>

        {/* Business Account Badge */}
        <Tooltip content={loggedInEmail || "Not signed in"} side="bottom">
          <div className="ml-1 flex items-center gap-2 pl-1.5 pr-2.5 py-1 rounded-full bg-white border border-[#e5e7e2]">
            <div className="w-7 h-7 rounded-full bg-[#003298] text-white flex items-center justify-center text-xs font-semibold">
              {(loggedInEmail?.[0] || "K").toUpperCase()}
            </div>
            <div className="hidden xl:flex items-center gap-1 text-xs font-medium text-[#181c1a] max-w-[160px] truncate">
              <Building2 className="w-3.5 h-3.5 text-[#046638] shrink-0" />
              <span className="truncate">{loggedInEmail || "Guest"}</span>
            </div>
          </div>
        </Tooltip>
      </div>
    </header>
  );
}
