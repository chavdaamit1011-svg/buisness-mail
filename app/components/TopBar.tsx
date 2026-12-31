"use client";

import React, { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import Link from "next/link";
import { AnimatePresence, motion } from "framer-motion";
import {
  ArrowLeft,
  Search,
  SlidersHorizontal,
  Settings,
  X,
  Shield,
  LogIn,
  LogOut,
  ChevronDown,
  ChevronUp,
  Plus,
  Check,
  Cloud,
  Menu,
  MessagesSquare,
  Paperclip,
} from "lucide-react";
import { EmailMessage, SmtpConfig } from "../types/mail";
import BrandLogo from "./ui/BrandLogo";
import Tooltip from "./ui/Tooltip";
import { hoverScaleProps, modalVariants, springTransition } from "../../lib/motion";
import { sendPwaSystemNotification } from "../../lib/notifications/pwa-notify";

function getAvatarInitials(displayName?: string | null, email?: string | null): string {
  const name = (displayName || "").trim();
  if (name) {
    const parts = name.split(/\s+/).filter(Boolean);
    if (parts.length >= 2) {
      return (parts[0][0] + parts[1][0]).toUpperCase();
    }
    return name.slice(0, 2).toUpperCase();
  }
  const local = (email || "").split("@")[0]?.trim() || "O";
  return local.slice(0, 2).toUpperCase();
}

interface TopBarProps {
  sidebarCollapsed?: boolean;
  onToggleSidebar?: () => void;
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
  accounts?: {
    email: string;
    role: string;
    displayName?: string | null;
    avatarUrl?: string | null;
  }[];
  onSwitchAccount?: (email: string) => void;
  onRemoveAccount?: (email: string) => void;
  isAdmin?: boolean;
  isOwner?: boolean;
  allowWhatsapp?: boolean;
  allowUnified?: boolean;
  authLoading?: boolean;
  hasWallpaper?: boolean;
  lightText?: boolean;
  onLogout: (all?: boolean) => void;
  searchResults?: EmailMessage[];
  onSelectSearchResult?: (id: string) => void;
}

export default function TopBar({
  onToggleSidebar,
  searchQuery,
  onSearchChange,
  onlyUnread,
  onToggleOnlyUnread,
  onlyAttachments,
  onToggleOnlyAttachments,
  onOpenSmtpSettings,
  searchInputRef,
  loggedInEmail,
  accounts = [],
  onSwitchAccount,
  onRemoveAccount,
  isAdmin = false,
  isOwner = false,
  allowWhatsapp = true,
  allowUnified = true,
  authLoading = false,
  hasWallpaper = false,
  lightText = false,
  onLogout,
  searchResults = [],
  onSelectSearchResult,
}: TopBarProps) {
  const [accountMenuOpen, setAccountMenuOpen] = useState(false);
  const [accountsExpanded, setAccountsExpanded] = useState(true);
  const [confirmLogout, setConfirmLogout] = useState<
    | { mode: "all" }
    | { mode: "current"; email: string }
    | { mode: "remove"; email: string }
    | null
  >(null);
  const [storageInfo, setStorageInfo] = useState<{
    email: string;
    usedMb: number;
    quotaMb: number;
    avatarUrl?: string | null;
    displayName?: string | null;
  } | null>(null);
  const [waUnread, setWaUnread] = useState(0);
  const prevWaUnreadRef = useRef<number | null>(null);
  const accountMenuRef = useRef<HTMLDivElement | null>(null);
  const avatarButtonRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    if (!loggedInEmail || !allowWhatsapp) return;
    let cancelled = false;
    const pollWa = () => {
      fetch("/api/whatsapp?summary=1", { cache: "no-store" })
        .then((r) => (r.ok ? r.json() : null))
        .then((d) => {
          if (!cancelled && d?.ok) {
            const nextCount = Number(d.totalUnread || 0);
            if (prevWaUnreadRef.current !== null && nextCount > prevWaUnreadRef.current) {
              void sendPwaSystemNotification({
                title: "New WhatsApp Message",
                body: `You have ${nextCount} unread WhatsApp message(s) in OneBox.`,
                tag: "onebox-wa-unread",
                url: "/whatsapp",
              });
            }
            prevWaUnreadRef.current = nextCount;
            setWaUnread(nextCount);
          }
        })
        .catch(() => null);
    };
    pollWa();
    const timer = setInterval(pollWa, 8000);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [loggedInEmail, allowWhatsapp]);

  useEffect(() => {
    if (!loggedInEmail) return;
    let cancelled = false;
    const expectedEmail = loggedInEmail.toLowerCase();
    const loadProfile = () => {
      fetch("/api/account/profile", { cache: "no-store" })
        .then((r) => (r.ok ? r.json() : null))
        .then((d) => {
          if (
            !cancelled &&
            d?.ok &&
            d.profile &&
            String(d.profile.email || "").toLowerCase() === expectedEmail
          ) {
            setStorageInfo({
              email: expectedEmail,
              usedMb: Number(d.profile.usedMb || 0),
              quotaMb: Number(d.profile.quotaMb || 5120),
              avatarUrl: d.profile.avatarUrl || null,
              displayName: d.profile.displayName || null,
            });
          }
        })
        .catch(() => null);
    };
    loadProfile();
    window.addEventListener("onebox-profile-updated", loadProfile);
    return () => {
      cancelled = true;
      window.removeEventListener("onebox-profile-updated", loadProfile);
    };
  }, [loggedInEmail]);

  const linkedProfile = accounts.find(
    (account) => account.email.toLowerCase() === loggedInEmail?.toLowerCase()
  );
  const activeProfile =
    storageInfo?.email === loggedInEmail?.toLowerCase()
      ? storageInfo
      : linkedProfile
      ? {
          email: linkedProfile.email.toLowerCase(),
          usedMb: 0,
          quotaMb: 0,
          avatarUrl: linkedProfile.avatarUrl,
          displayName: linkedProfile.displayName,
        }
      : null;

  useEffect(() => {
    if (!accountMenuOpen) return;
    const handleOutside = (e: MouseEvent) => {
      const target = e.target as Node;
      if (
        accountMenuRef.current &&
        !accountMenuRef.current.contains(target) &&
        avatarButtonRef.current &&
        !avatarButtonRef.current.contains(target)
      ) {
        setAccountMenuOpen(false);
      }
    };
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setAccountMenuOpen(false);
    };
    document.addEventListener("mousedown", handleOutside);
    document.addEventListener("keydown", handleKey);
    return () => {
      document.removeEventListener("mousedown", handleOutside);
      document.removeEventListener("keydown", handleKey);
    };
  }, [accountMenuOpen]);

  const otherAccounts = accounts.filter(
    (a) => a.email.toLowerCase() !== (loggedInEmail || "").toLowerCase()
  );
  const activeRoleLabel = isOwner
    ? "OneBox Owner"
    : isAdmin
    ? "Domain Admin"
    : "Business";
  const [showFilters, setShowFilters] = React.useState(false);
  const [mobileSearchOpen, setMobileSearchOpen] = React.useState(false);

  return (
    <div className="shrink-0">
    <header
      className={`h-14 sm:h-16 px-2 sm:px-4 flex items-center justify-between gap-1.5 sm:gap-3 shrink-0 transition-colors ${
        hasWallpaper
          ? lightText
            ? "bg-transparent text-white"
            : "bg-transparent text-[#181c1a]"
          : "bg-[#f8f8f6] border-b border-[#e5e7e2]/70"
      }`}
    >
      {/* Left: Mobile Menu + OneBox Brand Logo */}
      <div className="flex items-center gap-1.5 sm:gap-2 min-w-0 sm:min-w-[150px] shrink-0">
        {onToggleSidebar && (
          <button
            type="button"
            onClick={onToggleSidebar}
            aria-label="Toggle navigation menu"
            className={`md:hidden p-2 rounded-full transition-colors cursor-pointer ${
              hasWallpaper && lightText
                ? "hover:bg-white/15 text-white"
                : "hover:bg-[#e5e7e2]/70 text-[#181c1a]"
            }`}
          >
            <Menu className="w-5 h-5" />
          </button>
        )}
        <div className="flex items-center gap-2 pl-0.5 sm:pl-1">
          <BrandLogo size="md" lightText={hasWallpaper && lightText} />
        </div>
      </div>

      {/* Center: Off-white Pill Search Bar */}
      <div className="hidden sm:block flex-1 max-w-[700px] relative">
        <div
          className={`flex items-center rounded-full px-3 py-1.5 transition-all border ${
            hasWallpaper
              ? lightText
                ? "bg-white/25 focus-within:bg-white focus-within:shadow-md border-white/30 text-white focus-within:text-[#181c1a]"
                : "bg-white/75 focus-within:bg-white focus-within:shadow-md border-black/10 text-[#181c1a]"
              : "bg-[#f2f3ef] focus-within:bg-white focus-within:shadow-md border-[#e5e7e2] focus-within:border-[#2a7de1]/40"
          }`}
        >
          <Search
            className={`w-4 h-4 ml-1.5 shrink-0 ${
              hasWallpaper
                ? lightText
                  ? "text-current opacity-90"
                  : "text-[#2a7de1]"
                : "text-[#2a7de1]"
            }`}
          />
          <input
            ref={searchInputRef}
            type="text"
            value={searchQuery}
            onChange={(e) => onSearchChange(e.target.value)}
            placeholder="Search business mail ( / )"
            className={`w-full bg-transparent px-3 py-1.5 text-[14px] focus:outline-none ${
              hasWallpaper && lightText
                ? "text-current placeholder-white/80 focus:placeholder-[#5a655e]"
                : "text-[#181c1a] placeholder-[#5a655e]"
            }`}
          />
          {searchQuery && (
            <Tooltip content="Clear search" side="bottom">
              <motion.button
                {...hoverScaleProps}
                onClick={() => onSearchChange("")}
                className={`p-1.5 rounded-full cursor-pointer ${
                  hasWallpaper && lightText
                    ? "hover:bg-white/20 text-current opacity-85"
                    : "hover:bg-[#e5e7e2] text-[#4a007e]"
                }`}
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
                  ? "bg-[#2a7de1] text-white"
                  : hasWallpaper && lightText
                  ? "hover:bg-white/20 text-current"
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
                  className="text-xs font-medium text-[#2a7de1] hover:underline cursor-pointer"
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
                      ? "bg-[#2a7de1]/10 border-[#2a7de1] text-[#2a7de1]"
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

      {/* Right: Mobile Search + Admin/Owner + WhatsApp + Settings + Profile Avatar */}
      <div className="flex items-center gap-1 sm:gap-2 shrink-0">
        <button
          type="button"
          onClick={() => setMobileSearchOpen((v) => !v)}
          aria-label="Search mail"
          className={`sm:hidden p-2 rounded-full transition-colors cursor-pointer ${
            mobileSearchOpen || searchQuery
              ? "bg-[#2a7de1] text-white"
              : hasWallpaper && lightText
              ? "hover:bg-white/15 text-white"
              : "hover:bg-[#e5e7e2]/70 text-[#181c1a]"
          }`}
        >
          <Search className="w-4.5 h-4.5" />
        </button>
        {isAdmin && (
          <Tooltip content="Open Super Admin Portal (All Domains & Access)" side="bottom">
            <motion.div {...hoverScaleProps}>
              <Link
                href="/admin"
                target="_blank"
                rel="noopener noreferrer"
                className="hidden sm:inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-medium bg-white border border-[#e5e7e2] text-[#181c1a] hover:border-[#4a007e]/40 hover:text-[#4a007e] transition-colors"
              >
                <Shield className="w-3.5 h-3.5 text-[#4a007e]" />
                <span>Admin</span>
              </Link>
            </motion.div>
          </Tooltip>
        )}
        {isOwner && (
          <Tooltip content="Open Domain Owner Portal (Mailboxes & DNS)" side="bottom">
            <motion.div {...hoverScaleProps}>
              <Link
                href="/owner"
                target="_blank"
                rel="noopener noreferrer"
                className="hidden sm:inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-medium bg-white border border-[#e5e7e2] text-[#181c1a] hover:border-[#2a7de1]/40 hover:text-[#2a7de1] transition-colors"
              >
                <Shield className="w-3.5 h-3.5 text-[#2a7de1]" />
                <span>Owner</span>
              </Link>
            </motion.div>
          </Tooltip>
        )}

        {allowUnified && (
          <Tooltip content="Mail & WhatsApp — Merged Inbox" side="bottom">
            <Link
              href="/unified"
              aria-label="Mail & WhatsApp"
              className={`relative p-2.5 rounded-full transition-colors cursor-pointer inline-flex items-center justify-center ${
                hasWallpaper
                  ? lightText
                    ? "hover:bg-white/15 text-white"
                    : "hover:bg-black/10 text-[#181c1a]"
                  : "hover:bg-[#2a7de1]/12 text-[#2a7de1]"
              }`}
            >
              <MessagesSquare className="w-5 h-5" />
            </Link>
          </Tooltip>
        )}

        {allowWhatsapp && (
          <Tooltip content="Open WhatsApp Chats" side="bottom">
          <Link
            href="/whatsapp"
            aria-label="WhatsApp"
            className={`relative p-2.5 rounded-full transition-colors cursor-pointer inline-flex items-center justify-center ${
              hasWallpaper
                ? lightText
                  ? "hover:bg-white/15 text-white"
                  : "hover:bg-black/10 text-[#181c1a]"
                : "hover:bg-[#25D366]/12 text-[#128C7E]"
            }`}
          >
            <svg
              viewBox="0 0 24 24"
              className="w-6 h-6"
              fill="currentColor"
              aria-hidden="true"
            >
              <path d="M12.04 2C6.58 2 2.13 6.45 2.13 11.91c0 1.75.46 3.45 1.32 4.95L2 22l5.25-1.38c1.45.79 3.08 1.21 4.79 1.21 5.46 0 9.91-4.45 9.91-9.91C21.95 6.45 17.5 2 12.04 2zm5.79 14.02c-.24.68-1.41 1.3-1.95 1.38-.5.07-1.13.1-1.82-.12-.42-.13-.96-.31-1.65-.61-2.91-1.26-4.81-4.2-4.96-4.4-.14-.2-1.18-1.57-1.18-3 0-1.43.75-2.13 1.02-2.42.27-.29.59-.36.79-.36.2 0 .39 0 .56.01.18.01.42-.07.66.5.24.58.83 2.02.9 2.17.07.15.12.32.02.52-.1.2-.15.32-.3.5-.15.17-.31.39-.45.52-.15.15-.3.31-.13.61.17.3.76 1.25 1.63 2.03 1.12 1 2.06 1.31 2.36 1.46.3.15.47.12.65-.08.17-.2.75-.87.95-1.17.2-.3.4-.25.67-.15.27.1 1.74.82 2.04.97.3.15.5.22.57.35.07.13.07.75-.17 1.43z" />
            </svg>
            {waUnread > 0 && (
              <span className="absolute top-0.5 right-0.5 min-w-[14px] h-[14px] px-0.5 rounded-full bg-[#25D366] text-white text-[9px] leading-none font-bold flex items-center justify-center ring-2 ring-white shadow-xs">
                {waUnread > 99 ? "99+" : waUnread}
              </span>
            )}
          </Link>
        </Tooltip>
        )}

        <Tooltip content="SMTP & Workspace Settings" side="bottom">
          <motion.button
            {...hoverScaleProps}
            onClick={onOpenSmtpSettings}
            className={`p-2.5 rounded-full transition-colors cursor-pointer ${
              hasWallpaper
                ? lightText
                  ? "hover:bg-white/15 text-white"
                  : "hover:bg-black/10 text-[#181c1a]"
                : "hover:bg-[#e5e7e2]/70 text-[#181c1a]"
            }`}
          >
            <Settings className="w-5 h-5" />
          </motion.button>
        </Tooltip>

        {/* Profile Avatar / Sign in */}
        {authLoading ? (
          <div className="ml-1 w-9 h-9 rounded-full bg-[#e5e7e2]/70 animate-pulse" />
        ) : loggedInEmail ? (
          <Tooltip content={`OneBox Account: ${loggedInEmail}`} side="bottom">
            <motion.button
              ref={avatarButtonRef}
              {...hoverScaleProps}
              type="button"
              onClick={() => setAccountMenuOpen((v) => !v)}
              className="ml-0.5 p-0.5 rounded-full bg-gradient-to-tr from-[#2a7de1] via-[#046638] to-[#4a007e] cursor-pointer shadow-xs"
            >
              <div className="w-8 h-8 rounded-full bg-white flex items-center justify-center overflow-hidden">
                {activeProfile?.avatarUrl ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={activeProfile.avatarUrl}
                    alt={activeProfile.displayName || loggedInEmail}
                    referrerPolicy="no-referrer"
                    className="w-7 h-7 rounded-full object-cover"
                  />
                ) : (
                  <span className="w-7 h-7 rounded-full bg-[#2a7de1] text-white flex items-center justify-center text-[11px] font-semibold tracking-tight">
                    {getAvatarInitials(activeProfile?.displayName, loggedInEmail)}
                  </span>
                )}
              </div>
            </motion.button>
          </Tooltip>
        ) : (
          <Tooltip content="Mailbox Login" side="bottom">
            <motion.div {...hoverScaleProps}>
              <Link
                href="/login"
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-xs font-medium bg-[#2a7de1] text-white hover:bg-[#4a007e] transition-colors shadow-xs"
              >
                <LogIn className="w-3.5 h-3.5" />
                <span>Sign in</span>
              </Link>
            </motion.div>
          </Tooltip>
        )}
      </div>

      {/* Gmail-Style Multi-Account Switcher Popover */}
      {typeof document !== "undefined" &&
        createPortal(
          <AnimatePresence>
            {accountMenuOpen && loggedInEmail && (
              <motion.div
                ref={accountMenuRef}
                initial={{ opacity: 0, y: -8, scale: 0.97 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: -8, scale: 0.97 }}
                transition={{ duration: 0.15 }}
                className="fixed top-16 right-4 z-[100] w-[340px] max-w-[calc(100vw-24px)] max-h-[calc(100vh-80px)] overflow-y-auto rounded-3xl bg-[#f8f8f6] border border-[#e5e7e2] shadow-2xl p-3 space-y-2.5 text-[#181c1a]"
              >
                {/* Header Close */}
                <div className="flex items-center justify-between px-2 pt-0.5">
                  <span className="text-xs font-medium text-[#5a655e] truncate">
                    {loggedInEmail}
                  </span>
                  <button
                    type="button"
                    onClick={() => setAccountMenuOpen(false)}
                    className="p-1.5 rounded-full hover:bg-[#e5e7e2]/70 text-[#5a655e] cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                {/* Active Account Card */}
                <div className="bg-white rounded-2xl border border-[#e5e7e2] p-3.5 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="w-11 h-11 rounded-full bg-gradient-to-tr from-[#2a7de1] via-[#046638] to-[#4a007e] p-0.5 shrink-0">
                        {activeProfile?.avatarUrl ? (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img
                            src={activeProfile.avatarUrl}
                            alt={activeProfile.displayName || loggedInEmail}
                            referrerPolicy="no-referrer"
                            className="w-full h-full rounded-full object-cover bg-white"
                          />
                        ) : (
                          <div className="w-full h-full rounded-full bg-[#2a7de1] text-white flex items-center justify-center text-sm font-semibold">
                            {getAvatarInitials(activeProfile?.displayName, loggedInEmail)}
                          </div>
                        )}
                      </div>
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-[#181c1a] truncate">
                          {activeProfile?.displayName || loggedInEmail.split("@")[0]}
                        </p>
                        <p className="text-xs text-[#5a655e] truncate">
                          {loggedInEmail}
                        </p>
                        <span className="inline-block mt-1 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-[#046638]/10 text-[#046638]">
                          {activeRoleLabel}
                        </span>
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={() => setAccountsExpanded((v) => !v)}
                      className="p-1.5 rounded-full bg-[#f2f3ef] hover:bg-[#e5e7e2] text-[#181c1a] cursor-pointer shrink-0"
                    >
                      {accountsExpanded ? (
                        <ChevronUp className="w-4 h-4" />
                      ) : (
                        <ChevronDown className="w-4 h-4" />
                      )}
                    </button>
                  </div>

                  <div className="space-y-2">
                    <Link
                      href="/account"
                      onClick={() => setAccountMenuOpen(false)}
                      className="block w-full text-center py-2 rounded-full border border-[#e5e7e2] hover:border-[#2a7de1]/40 hover:bg-[#f8f8f6] text-xs font-semibold text-[#2a7de1] transition-colors"
                    >
                      Manage your OneBox Account
                    </Link>
                  </div>
                </div>

                {/* Linked / Other Accounts + Add + Sign Out */}
                {accountsExpanded && (
                  <div className="bg-white rounded-2xl border border-[#e5e7e2] divide-y divide-[#f2f3ef] overflow-hidden">
                    {otherAccounts.map((acc) => (
                      <div
                        key={acc.email}
                        className="w-full px-2 py-1.5 flex items-center justify-between gap-1 hover:bg-[#f2f3ef] transition-colors"
                      >
                        <button
                          type="button"
                          onClick={() => {
                            setAccountMenuOpen(false);
                            onSwitchAccount?.(acc.email);
                          }}
                          className="flex-1 min-w-0 px-1.5 py-1 flex items-center justify-between gap-2.5 text-left cursor-pointer"
                        >
                          <div className="flex items-center gap-2.5 min-w-0">
                            <div className="w-8 h-8 rounded-full bg-[#4a007e] text-white flex items-center justify-center text-xs font-semibold shrink-0 overflow-hidden">
                              {acc.avatarUrl ? (
                                // eslint-disable-next-line @next/next/no-img-element
                                <img
                                  src={acc.avatarUrl}
                                  alt={acc.displayName || acc.email}
                                  referrerPolicy="no-referrer"
                                  className="w-full h-full object-cover"
                                />
                              ) : (
                                getAvatarInitials(acc.displayName, acc.email)
                              )}
                            </div>
                            <div className="min-w-0">
                              <p className="text-xs font-semibold text-[#181c1a] truncate">
                                {acc.displayName || acc.email.split("@")[0]}
                              </p>
                              <p className="text-[11px] text-[#5a655e] truncate">
                                {acc.email}
                              </p>
                            </div>
                          </div>
                          <span className="text-[10px] px-2 py-0.5 rounded-full bg-[#f2f3ef] text-[#5a655e] capitalize shrink-0">
                            {acc.role}
                          </span>
                        </button>
                        {onRemoveAccount && (
                          <button
                            type="button"
                            onClick={() => {
                              setAccountMenuOpen(false);
                              setConfirmLogout({ mode: "remove", email: acc.email });
                            }}
                            title={`Remove ${acc.email}`}
                            aria-label={`Remove ${acc.email}`}
                            className="p-1.5 rounded-full hover:bg-[#fee4e2] text-[#5a655e] hover:text-[#b42318] cursor-pointer transition-colors shrink-0"
                          >
                            <LogOut className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    ))}

                    <Link
                      href="/login?add=1"
                      replace
                      onClick={() => {
                        setAccountMenuOpen(false);
                        try {
                          sessionStorage.setItem("onebox_allow_add_login", "1");
                        } catch {
                          // Ignore
                        }
                      }}
                      className="w-full px-3.5 py-2.5 flex items-center gap-3 hover:bg-[#f2f3ef] text-xs font-medium text-[#181c1a] transition-colors"
                    >
                      <span className="w-7 h-7 rounded-full bg-[#2a7de1]/10 text-[#2a7de1] flex items-center justify-center shrink-0">
                        <Plus className="w-4 h-4" />
                      </span>
                      <span>Add another account</span>
                    </Link>

                    <button
                      type="button"
                      onClick={() => {
                        setAccountMenuOpen(false);
                        setConfirmLogout(
                          otherAccounts.length > 0
                            ? { mode: "all" }
                            : { mode: "current", email: loggedInEmail || "this account" }
                        );
                      }}
                      className="w-full px-3.5 py-2.5 flex items-center gap-3 hover:bg-[#f2f3ef] text-xs font-medium text-[#4a007e] text-left cursor-pointer transition-colors"
                    >
                      <span className="w-7 h-7 rounded-full bg-[#4a007e]/10 text-[#4a007e] flex items-center justify-center shrink-0">
                        <LogOut className="w-3.5 h-3.5" />
                      </span>
                      <span>
                        {otherAccounts.length > 0
                          ? "Sign out of all accounts"
                          : "Sign out"}
                      </span>
                    </button>

                    {otherAccounts.length > 0 && (
                      <button
                        type="button"
                        onClick={() => {
                          setAccountMenuOpen(false);
                          setConfirmLogout({
                            mode: "current",
                            email: loggedInEmail || "this account",
                          });
                        }}
                        className="w-full px-3.5 py-2 flex items-center gap-3 hover:bg-[#f2f3ef] text-[11px] text-[#5a655e] text-left cursor-pointer transition-colors"
                      >
                        <Check className="w-3.5 h-3.5 text-[#046638] ml-1.5" />
                        <span>Sign out only {loggedInEmail}</span>
                      </button>
                    )}
                  </div>
                )}

                {/* Storage Usage Footer Card */}
                {(() => {
                  const quotaMb = activeProfile?.quotaMb || 5120;
                  const usedMb = activeProfile?.usedMb || 0;
                  const pct = Math.min(100, Math.round((usedMb / Math.max(1, quotaMb)) * 100));
                  const gb = quotaMb / 1024;
                  const limitLabel = Number.isInteger(gb) ? `${gb} GB` : `${gb.toFixed(1)} GB`;
                  return (
                    <Link
                      href="/account/storage"
                      onClick={() => setAccountMenuOpen(false)}
                      className="flex items-center gap-3 px-4 py-3 rounded-2xl bg-white border border-[#e5e7e2] hover:border-[#2a7de1]/40 text-xs font-medium text-[#181c1a] transition-colors"
                    >
                      <Cloud className="w-4 h-4 text-[#2a7de1] shrink-0" />
                      <span>
                        {pct}% of {limitLabel} used
                      </span>
                    </Link>
                  );
                })()}
              </motion.div>
            )}
          </AnimatePresence>,
          document.body
        )}
    </header>

      {/* Mobile Full-Screen Search Page (Gmail App Style) */}
      {typeof document !== "undefined" &&
        createPortal(
          <AnimatePresence>
            {mobileSearchOpen && (
              <motion.div
                initial={{ opacity: 0, y: 18 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: 18 }}
                transition={{ duration: 0.18 }}
                className="sm:hidden fixed inset-0 z-[110] bg-white flex flex-col"
              >
                {/* Top Search Bar */}
                <div className="flex items-center gap-2 px-3 py-2.5 border-b border-[#e5e7e2] bg-white shrink-0">
                  <button
                    type="button"
                    onClick={() => setMobileSearchOpen(false)}
                    aria-label="Close search"
                    className="p-2 rounded-full hover:bg-[#f2f3ef] text-[#181c1a] cursor-pointer shrink-0"
                  >
                    <ArrowLeft className="w-5 h-5" />
                  </button>
                  <input
                    type="text"
                    autoFocus
                    value={searchQuery}
                    onChange={(e) => onSearchChange(e.target.value)}
                    placeholder="Search in mail..."
                    className="flex-1 min-w-0 bg-transparent py-1.5 text-[15px] text-[#181c1a] placeholder-[#5a655e] focus:outline-none"
                  />
                  {searchQuery && (
                    <button
                      type="button"
                      onClick={() => onSearchChange("")}
                      aria-label="Clear search"
                      className="p-1.5 rounded-full text-[#5a655e] hover:bg-[#f2f3ef] cursor-pointer shrink-0"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  )}
                </div>

                {/* Filter Chips */}
                <div className="flex items-center gap-2 px-3.5 py-2.5 border-b border-[#f2f3ef] bg-[#f8f8f6]/70 overflow-x-auto shrink-0">
                  <button
                    type="button"
                    onClick={onToggleOnlyUnread}
                    className={`px-3 py-1 rounded-full text-xs font-medium border whitespace-nowrap cursor-pointer transition-colors ${
                      onlyUnread
                        ? "bg-[#2a7de1] text-white border-[#2a7de1]"
                        : "bg-white text-[#181c1a] border-[#e5e7e2]"
                    }`}
                  >
                    Unread
                  </button>
                  <button
                    type="button"
                    onClick={onToggleOnlyAttachments}
                    className={`inline-flex items-center gap-1 px-3 py-1 rounded-full text-xs font-medium border whitespace-nowrap cursor-pointer transition-colors ${
                      onlyAttachments
                        ? "bg-[#2a7de1] text-white border-[#2a7de1]"
                        : "bg-white text-[#181c1a] border-[#e5e7e2]"
                    }`}
                  >
                    <Paperclip className="w-3 h-3" />
                    <span>Has attachment</span>
                  </button>
                  {(searchQuery || onlyUnread || onlyAttachments) && (
                    <button
                      type="button"
                      onClick={() => {
                        onSearchChange("");
                        if (onlyUnread) onToggleOnlyUnread();
                        if (onlyAttachments) onToggleOnlyAttachments();
                      }}
                      className="px-3 py-1 rounded-full text-xs font-medium text-[#5a655e] hover:text-[#181c1a] whitespace-nowrap cursor-pointer"
                    >
                      Clear all
                    </button>
                  )}
                </div>

                {/* Search Results */}
                <div className="flex-1 overflow-y-auto divide-y divide-[#f2f3ef]">
                  {!searchQuery.trim() && !onlyUnread && !onlyAttachments ? (
                    <div className="px-5 py-12 text-center space-y-2">
                      <div className="w-11 h-11 rounded-full bg-[#2a7de1]/10 text-[#2a7de1] flex items-center justify-center mx-auto">
                        <Search className="w-5 h-5" />
                      </div>
                      <p className="text-sm font-semibold text-[#181c1a]">
                        Search your mail
                      </p>
                      <p className="text-xs text-[#5a655e]">
                        Find messages by sender, subject, or keywords.
                      </p>
                    </div>
                  ) : searchResults.length === 0 ? (
                    <div className="px-5 py-12 text-center space-y-1.5">
                      <p className="text-sm font-semibold text-[#181c1a]">
                        No matching emails
                      </p>
                      <p className="text-xs text-[#5a655e]">
                        Try another keyword or clear your filters.
                      </p>
                    </div>
                  ) : (
                    searchResults.slice(0, 50).map((msg) => (
                      <button
                        key={msg.id}
                        type="button"
                        onClick={() => {
                          setMobileSearchOpen(false);
                          onSelectSearchResult?.(msg.id);
                        }}
                        className="w-full px-4 py-3 flex items-start gap-3 text-left hover:bg-[#f8f8f6] active:bg-[#f2f3ef] transition-colors cursor-pointer"
                      >
                        <div className="w-9 h-9 rounded-full bg-[#2a7de1]/12 text-[#2a7de1] flex items-center justify-center text-xs font-semibold shrink-0 mt-0.5">
                          {getAvatarInitials(msg.senderName, msg.senderEmail)}
                        </div>
                        <div className="flex-1 min-w-0">
                          <div className="flex items-center justify-between gap-2">
                            <span
                              className={`text-[13px] truncate ${
                                msg.isRead
                                  ? "font-medium text-[#181c1a]/85"
                                  : "font-semibold text-[#181c1a]"
                              }`}
                            >
                              {msg.folder === "drafts"
                                ? "Draft"
                                : msg.folder === "sent"
                                ? `To: ${msg.recipientEmail || msg.senderName}`
                                : msg.senderName || msg.senderEmail}
                            </span>
                            <div className="flex items-center gap-1.5 shrink-0">
                              {msg.folder && msg.folder !== "inbox" && (
                                <span className="px-1.5 py-0.5 rounded-full bg-[#f2f3ef] text-[#5a655e] text-[10px] font-medium capitalize">
                                  {msg.folder}
                                </span>
                              )}
                              <span className="text-[11px] text-[#5a655e]">
                                {msg.timestamp}
                              </span>
                            </div>
                          </div>
                          <p
                            className={`text-xs truncate mt-0.5 ${
                              msg.isRead
                                ? "text-[#181c1a]/80"
                                : "font-semibold text-[#181c1a]"
                            }`}
                          >
                            {msg.subject || "(No subject)"}
                          </p>
                          <p className="text-xs text-[#5a655e] truncate mt-0.5">
                            {msg.snippet}
                          </p>
                        </div>
                      </button>
                    ))
                  )}
                </div>
              </motion.div>
            )}
          </AnimatePresence>,
          document.body
        )}

      {/* Logout Confirmation Modal */}
      {typeof document !== "undefined" &&
        createPortal(
          <AnimatePresence>
            {confirmLogout && (
              <motion.div
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.15 }}
                onClick={() => setConfirmLogout(null)}
                className="fixed inset-0 z-[120] bg-black/45 backdrop-blur-[1px] flex items-center justify-center p-4"
              >
                <motion.div
                  initial={{ opacity: 0, scale: 0.96, y: 8 }}
                  animate={{ opacity: 1, scale: 1, y: 0 }}
                  exit={{ opacity: 0, scale: 0.96, y: 8 }}
                  transition={{ duration: 0.15 }}
                  onClick={(e) => e.stopPropagation()}
                  className="w-full max-w-sm bg-white rounded-3xl border border-[#e5e7e2] shadow-2xl p-6 space-y-4"
                >
                  <div className="flex items-start gap-3">
                    <div className="w-10 h-10 rounded-2xl bg-[#4a007e]/10 text-[#4a007e] flex items-center justify-center shrink-0">
                      <LogOut className="w-5 h-5" />
                    </div>
                    <div className="space-y-1">
                      <h3 className="text-sm font-semibold text-[#181c1a]">
                        {confirmLogout.mode === "all"
                          ? "Sign out of all accounts?"
                          : confirmLogout.mode === "remove"
                          ? `Sign out ${confirmLogout.email}?`
                          : "Sign out of OneBox?"}
                      </h3>
                      <p className="text-xs text-[#5a655e] leading-relaxed">
                        {confirmLogout.mode === "all"
                          ? "You will be signed out of all connected email accounts on this browser."
                          : `You will be signed out of ${confirmLogout.email}. You can sign back in anytime.`}
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center justify-end gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => setConfirmLogout(null)}
                      className="px-4 py-2 rounded-full text-xs font-medium text-[#5a655e] hover:bg-[#f2f3ef] cursor-pointer"
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        const target = confirmLogout;
                        setConfirmLogout(null);
                        if (target.mode === "all") {
                          onLogout(true);
                        } else if (target.mode === "remove" && onRemoveAccount) {
                          onRemoveAccount(target.email);
                        } else {
                          onLogout(false);
                        }
                      }}
                      className="px-5 py-2 rounded-full bg-[#b42318] hover:bg-[#912018] text-white text-xs font-semibold cursor-pointer"
                    >
                      Sign Out
                    </button>
                  </div>
                </motion.div>
              </motion.div>
            )}
          </AnimatePresence>,
          document.body
        )}
    </div>
  );
}
