"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { AnimatePresence, motion } from "framer-motion";
import {
  ArrowLeft,
  Camera,
  CheckCircle2,
  ChevronRight,
  Download,
  Eye,
  EyeOff,
  FileText,
  Film,
  FolderOpen,
  HardDrive,
  Home,
  Image as ImageIcon,
  KeyRound,
  LogIn,
  LogOut,
  Mail,
  Menu,
  Paperclip,
  RefreshCw,
  Search,
  ShieldCheck,
  Trash2,
  UserCheck,
  Users,
  X,
} from "lucide-react";
import BrandLogo from "./ui/BrandLogo";
import OneBoxLoader from "./ui/OneBoxLoader";
import {
  hoverScaleProps,
  paneVariants,
  springTransition,
} from "../../lib/motion";

export type AccountTab = "home" | "personal" | "security" | "storage";

interface AccountProfile {
  email: string;
  role: "admin" | "owner" | "user";
  displayName: string;
  avatarUrl?: string | null;
  quotaMb: number;
  domainName: string;
  createdAt: string | null;
  labelsCount: number;
  scheduledCount: number;
}

interface StorageCategoryStats {
  bytes: number;
  count: number;
}

type StorageCategoryKey =
  | "documents"
  | "images"
  | "media"
  | "otherAttachments"
  | "emailsText";

interface StorageItem {
  id: string;
  category: StorageCategoryKey;
  name: string;
  mime: string;
  bytes: number;
  folder: string;
  folderPath: string;
  uid: number;
  part?: string;
  subject: string;
  from: string;
  date: string;
}

interface StorageBreakdown {
  quotaMb: number;
  quotaBytes: number;
  usedBytes: number;
  remainingBytes: number;
  totalMessages: number;
  categories: {
    documents: StorageCategoryStats;
    images: StorageCategoryStats;
    media: StorageCategoryStats;
    otherAttachments: StorageCategoryStats;
    emailsText: StorageCategoryStats;
  };
  folders: { path: string; name: string; messages: number; bytes: number }[];
  items?: StorageItem[];
}

function formatBytes(bytes: number): string {
  if (!bytes || bytes <= 0) return "0 KB";
  const kb = bytes / 1024;
  if (kb < 1024) return `${kb < 10 ? kb.toFixed(1) : Math.round(kb)} KB`;
  const mb = kb / 1024;
  if (mb < 1024) return `${mb < 10 ? mb.toFixed(2) : mb.toFixed(1)} MB`;
  const gb = mb / 1024;
  return `${Number.isInteger(gb) ? gb : gb.toFixed(2)} GB`;
}

function resizeAvatarToDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("Could not read image file."));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error("Unsupported image format."));
      img.onload = () => {
        const size = 256;
        const canvas = document.createElement("canvas");
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext("2d");
        if (!ctx) {
          reject(new Error("Canvas not available."));
          return;
        }
        const minSide = Math.min(img.width, img.height);
        const sx = (img.width - minSide) / 2;
        const sy = (img.height - minSide) / 2;
        ctx.drawImage(img, sx, sy, minSide, minSide, 0, 0, size, size);
        resolve(canvas.toDataURL("image/jpeg", 0.86));
      };
      img.src = String(reader.result || "");
    };
    reader.readAsDataURL(file);
  });
}

const ACCOUNT_TABS: {
  id: AccountTab;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}[] = [
  { id: "home", label: "Home", icon: Home },
  { id: "personal", label: "Personal info", icon: UserCheck },
  { id: "security", label: "Security & sign-in", icon: ShieldCheck },
  { id: "storage", label: "Account storage", icon: HardDrive },
];

export default function AccountWorkspace() {
  const router = useRouter();
  const params = useParams<{ tab?: string }>();
  const activeTab: AccountTab = ACCOUNT_TABS.some((t) => t.id === params?.tab)
    ? (params.tab as AccountTab)
    : "home";

  const [loading, setLoading] = useState(true);
  const [profile, setProfile] = useState<AccountProfile | null>(null);
  const [linkedAccounts, setLinkedAccounts] = useState<
    { email: string; role: string }[]
  >([]);

  const [displayNameInput, setDisplayNameInput] = useState("");
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPasswords, setShowPasswords] = useState(false);
  const avatarInputRef = useRef<HTMLInputElement | null>(null);

  const [saving, setSaving] = useState(false);
  const [storageBreakdown, setStorageBreakdown] =
    useState<StorageBreakdown | null>(null);
  const [storageLoading, setStorageLoading] = useState(false);
  const [selectedCategory, setSelectedCategory] =
    useState<StorageCategoryKey | null>(null);
  const [storageSearch, setStorageSearch] = useState("");
  const [storageFolderFilter, setStorageFolderFilter] = useState<string>("all");
  const [notice, setNotice] = useState<{
    type: "ok" | "err";
    text: string;
  } | null>(null);
  const [deviceSessions, setDeviceSessions] = useState<
    {
      sessionId: string;
      email: string;
      deviceLabel: string;
      ipAddress: string;
      provider: string;
      gmailConnected: boolean;
      isCurrentDevice: boolean;
      isActiveAccount: boolean;
      lastActiveAt: string;
    }[]
  >([]);
  const [loginLogs, setLoginLogs] = useState<
    {
      id: number;
      email?: string;
      deviceLabel?: string;
      ipAddress: string;
      userAgent: string;
      provider: string;
      status: string;
      createdAt: string;
    }[]
  >([]);
  const [aliases, setAliases] = useState<string[]>([]);
  const [newAlias, setNewAlias] = useState("");
  const [disposables, setDisposables] = useState<string[]>([]);
  const [delegates, setDelegates] = useState<string[]>([]);
  const [newDelegate, setNewDelegate] = useState("");
  const [applyToAllLinked, setApplyToAllLinked] = useState(true);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [accountActionEmail, setAccountActionEmail] = useState<string | null>(null);

  const loadSecurityData = useCallback(async () => {
    const res = await fetch("/api/account/security", { cache: "no-store" });
    if (!res.ok) return;
    const data = await res.json();
    if (data?.ok) {
      setDeviceSessions(Array.isArray(data.sessions) ? data.sessions : []);
      setLoginLogs(Array.isArray(data.logs) ? data.logs : []);
      setAliases(Array.isArray(data.aliases) ? data.aliases : []);
      setDisposables(Array.isArray(data.disposables) ? data.disposables : []);
      setDelegates(Array.isArray(data.delegates) ? data.delegates : []);
    }
  }, []);

  const loadAccount = useCallback(async () => {
    setLoading(true);
    try {
      const [profRes, accRes] = await Promise.all([
        fetch("/api/account/profile"),
        fetch("/api/auth/accounts"),
      ]);
      if (profRes.ok) {
        const data = await profRes.json();
        if (data?.ok && data.profile) {
          setProfile(data.profile);
          setDisplayNameInput(data.profile.displayName || "");
        }
      } else {
        setProfile(null);
      }
      if (accRes.ok) {
        const aData = await accRes.json();
        if (Array.isArray(aData?.accounts)) {
          setLinkedAccounts(aData.accounts);
        }
      }
    } finally {
      setLoading(false);
    }
  }, []);

  const clearMailCache = () => {
    try {
      sessionStorage.removeItem("kalpit_mail_cache_v1");
    } catch {
      // Ignore
    }
  };

  const handleRemoveAccount = async (targetEmail: string) => {
    setAccountActionEmail(targetEmail);
    setNotice(null);
    try {
      clearMailCache();
      const res = await fetch("/api/auth/accounts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "remove", email: targetEmail }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        setNotice({
          type: "err",
          text: data?.error || `Failed to sign out ${targetEmail}.`,
        });
        return;
      }

      const accRes = await fetch("/api/auth/accounts", { cache: "no-store" });
      const accData = accRes.ok ? await accRes.json().catch(() => null) : null;
      const remaining = Array.isArray(accData?.accounts) ? accData.accounts : [];

      if (remaining.length === 0 || !accData?.activeEmail) {
        window.location.replace("/login");
        return;
      }

      await Promise.all([loadAccount(), loadSecurityData()]);
      setNotice({
        type: "ok",
        text: `Signed out and removed ${targetEmail}.`,
      });
    } finally {
      setAccountActionEmail(null);
    }
  };

  const handleSwitchAccount = async (targetEmail: string) => {
    setAccountActionEmail(targetEmail);
    setNotice(null);
    try {
      clearMailCache();
      const res = await fetch("/api/auth/accounts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "switch", email: targetEmail }),
      });
      if (!res.ok) {
        setNotice({
          type: "err",
          text: "Session expired — please sign in again.",
        });
        window.location.replace("/login");
        return;
      }
      await Promise.all([loadAccount(), loadSecurityData()]);
      setNotice({
        type: "ok",
        text: `Switched active account to ${targetEmail}.`,
      });
    } finally {
      setAccountActionEmail(null);
    }
  };

  const handleSignOutAll = async () => {
    setAccountActionEmail("__all__");
    try {
      clearMailCache();
      await fetch("/api/auth/logout", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ all: true }),
      }).catch(() => null);
      window.location.replace("/login");
    } finally {
      setAccountActionEmail(null);
    }
  };

  const loadStorageBreakdown = useCallback(async () => {
    setStorageLoading(true);
    try {
      const res = await fetch("/api/account/storage", { cache: "no-store" });
      if (res.ok) {
        const data = await res.json();
        if (data?.ok && data.storage) {
          setStorageBreakdown(data.storage);
        }
      }
    } catch {
      // Non-fatal
    } finally {
      setStorageLoading(false);
    }
  }, []);

  useEffect(() => {
    const t = setTimeout(() => {
      void loadAccount();
    }, 0);
    return () => clearTimeout(t);
  }, [loadAccount]);

  useEffect(() => {
    if (activeTab !== "security") return;
    const t = setTimeout(() => {
      void loadSecurityData();
    }, 0);
    return () => clearTimeout(t);
  }, [activeTab, loadSecurityData]);

  useEffect(() => {
    if (activeTab !== "storage" || storageBreakdown) return;
    const t = setTimeout(() => {
      void loadStorageBreakdown();
    }, 0);
    return () => clearTimeout(t);
  }, [activeTab, storageBreakdown, loadStorageBreakdown]);

  useEffect(() => {
    if (!notice) return;
    const t = setTimeout(() => setNotice(null), 4000);
    return () => clearTimeout(t);
  }, [notice]);

  const handleSaveDisplayName = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!displayNameInput.trim()) return;
    setSaving(true);
    setNotice(null);
    try {
      const res = await fetch("/api/account/profile", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          displayName: displayNameInput.trim(),
          applyToAllLinked,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data?.ok) {
        throw new Error(data?.error || "Failed to update display name.");
      }
      setProfile((prev) =>
        prev ? { ...prev, displayName: data.displayName } : prev
      );
      window.dispatchEvent(new Event("onebox-profile-updated"));
      setNotice({
        type: "ok",
        text:
          applyToAllLinked && Number(data.syncedCount || 0) > 1
            ? `Display name updated across ${data.syncedCount} linked OneBox accounts.`
            : "Display name updated live.",
      });
    } catch (err) {
      setNotice({
        type: "err",
        text: err instanceof Error ? err.message : "Failed to update.",
      });
    } finally {
      setSaving(false);
    }
  };

  const handleAvatarSelected = async (
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    if (!file.type.startsWith("image/")) {
      setNotice({ type: "err", text: "Please select a valid image file." });
      return;
    }
    setSaving(true);
    setNotice(null);
    try {
      const avatarUrl = await resizeAvatarToDataUrl(file);
      const res = await fetch("/api/account/profile", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ avatarUrl, applyToAllLinked }),
      });
      const data = await res.json();
      if (!res.ok || !data?.ok) {
        throw new Error(data?.error || "Failed to upload profile photo.");
      }
      setProfile((prev) =>
        prev ? { ...prev, avatarUrl: data.avatarUrl } : prev
      );
      window.dispatchEvent(new Event("onebox-profile-updated"));
      setNotice({
        type: "ok",
        text:
          applyToAllLinked && Number(data.syncedCount || 0) > 1
            ? `Profile photo synced across ${data.syncedCount} linked OneBox accounts.`
            : "Profile photo updated.",
      });
    } catch (err) {
      setNotice({
        type: "err",
        text: err instanceof Error ? err.message : "Failed to update photo.",
      });
    } finally {
      setSaving(false);
    }
  };

  const handleRemoveAvatar = async () => {
    setSaving(true);
    setNotice(null);
    try {
      const res = await fetch("/api/account/profile", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ avatarUrl: null, applyToAllLinked }),
      });
      const data = await res.json();
      if (!res.ok || !data?.ok) {
        throw new Error(data?.error || "Failed to remove profile photo.");
      }
      setProfile((prev) => (prev ? { ...prev, avatarUrl: null } : prev));
      window.dispatchEvent(new Event("onebox-profile-updated"));
      setNotice({
        type: "ok",
        text:
          applyToAllLinked && Number(data.syncedCount || 0) > 1
            ? `Profile photo removed across ${data.syncedCount} linked OneBox accounts.`
            : "Profile photo removed.",
      });
    } catch (err) {
      setNotice({
        type: "err",
        text: err instanceof Error ? err.message : "Failed to remove photo.",
      });
    } finally {
      setSaving(false);
    }
  };

  const handleSyncProfileToAll = async () => {
    setSaving(true);
    setNotice(null);
    try {
      const res = await fetch("/api/account/profile", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ syncCurrentToAll: true }),
      });
      const data = await res.json();
      if (!res.ok || !data?.ok) {
        throw new Error(data?.error || "Failed to sync profile.");
      }
      window.dispatchEvent(new Event("onebox-profile-updated"));
      setNotice({
        type: "ok",
        text: `Current profile synced to ${data.syncedCount || 1} linked OneBox account(s).`,
      });
    } catch (err) {
      setNotice({
        type: "err",
        text: err instanceof Error ? err.message : "Failed to sync profile.",
      });
    } finally {
      setSaving(false);
    }
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentPassword) {
      setNotice({
        type: "err",
        text: "Please enter your current password.",
      });
      return;
    }
    if (newPassword.length < 6) {
      setNotice({
        type: "err",
        text: "New password must be at least 6 characters.",
      });
      return;
    }
    if (newPassword !== confirmPassword) {
      setNotice({
        type: "err",
        text: "New password and confirm password do not match.",
      });
      return;
    }
    if (newPassword === currentPassword) {
      setNotice({
        type: "err",
        text: "New password must be different from your current password.",
      });
      return;
    }
    setSaving(true);
    setNotice(null);
    try {
      const res = await fetch("/api/account/profile", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ currentPassword, newPassword }),
      });
      const data = await res.json();
      if (!res.ok || !data?.ok) {
        throw new Error(data?.error || "Failed to change password.");
      }
      setCurrentPassword("");
      setNewPassword("");
      setConfirmPassword("");
      setNotice({
        type: "ok",
        text: data.stalwartSynced
          ? "Password reset & synced to mail server!"
          : "Password updated in OneBox account.",
      });
    } catch (err) {
      setNotice({
        type: "err",
        text: err instanceof Error ? err.message : "Failed to change password.",
      });
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return <OneBoxLoader label="Loading account..." />;
  }

  if (!profile) {
    return (
      <div className="h-full overflow-y-auto bg-[#f8f8f6] flex items-center justify-center p-6">
        <div className="max-w-md w-full bg-white rounded-3xl border border-[#e5e7e2] shadow-lg p-7 text-center space-y-4">
          <BrandLogo size="md" className="mx-auto" />
          <h1 className="text-lg font-semibold text-[#181c1a]">
            Sign in to manage your OneBox Account
          </h1>
          <p className="text-xs text-[#5a655e]">
            Please sign in with your OneBox business mailbox to view personal
            info, password security, and storage details.
          </p>
          <div className="flex items-center justify-center gap-2 pt-1">
            <Link
              href="/inbox"
              className="px-4 py-2 rounded-full border border-[#e5e7e2] text-xs font-medium text-[#181c1a] hover:bg-[#f2f3ef]"
            >
              Back to Webmail
            </Link>
            <Link
              href="/login"
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-[#2a7de1] text-white text-xs font-medium hover:bg-[#4a007e] transition-colors"
            >
              <LogIn className="w-3.5 h-3.5" />
              Sign in
            </Link>
          </div>
        </div>
      </div>
    );
  }

  const roleBadge =
    profile.role === "admin"
      ? "Super Admin"
      : profile.role === "owner"
      ? "Domain Owner"
      : "Business User";

  return (
    <div className="h-full overflow-y-auto bg-[#f8f8f6] flex flex-col">
      {/* Top Header (Matches OneBox Main Header) */}
      <header className="h-16 px-2.5 sm:px-4 flex items-center justify-between gap-2 sm:gap-3 shrink-0 bg-[#f8f8f6] border-b border-[#e5e7e2]/70 sticky top-0 z-30">
        <div className="flex items-center gap-2 sm:gap-3 min-w-0">
          <button
            type="button"
            onClick={() => setMobileNavOpen((v) => !v)}
            aria-label="Toggle account menu"
            className="md:hidden p-2 rounded-full hover:bg-[#e5e7e2]/70 text-[#181c1a] cursor-pointer shrink-0"
          >
            <Menu className="w-5 h-5" />
          </button>
          <BrandLogo size="md" />
          <div className="hidden sm:block pl-3 border-l border-[#e5e7e2] min-w-0">
            <p className="text-xs font-semibold text-[#181c1a] leading-tight">
              OneBox Account
            </p>
            <p className="text-[11px] text-[#5a655e] truncate max-w-[240px]">
              {profile.email}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {profile.role === "admin" && (
            <Link
              href="/admin"
              className="hidden sm:inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-medium border border-[#e5e7e2] bg-white hover:border-[#4a007e]/40 text-[#4a007e]"
            >
              Admin Portal
            </Link>
          )}
          {profile.role === "owner" && (
            <Link
              href="/owner"
              className="hidden sm:inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-medium border border-[#e5e7e2] bg-white hover:border-[#2a7de1]/40 text-[#2a7de1]"
            >
              Owner Panel
            </Link>
          )}
          <Link
            href="/inbox"
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-xs font-medium bg-[#2a7de1] text-white hover:bg-[#1e64c2] transition-colors"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Back to Mail</span>
          </Link>
          <div className="w-8 h-8 rounded-full bg-gradient-to-tr from-[#2a7de1] via-[#046638] to-[#4a007e] p-0.5 shrink-0">
            {profile.avatarUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={profile.avatarUrl}
                alt={profile.displayName}
                referrerPolicy="no-referrer"
                className="w-full h-full rounded-full object-cover bg-white"
              />
            ) : (
              <div className="w-full h-full rounded-full bg-[#2a7de1] text-white flex items-center justify-center text-[11px] font-semibold">
                {(() => {
                  const parts = (profile.displayName || "").trim().split(/\s+/).filter(Boolean);
                  if (parts.length >= 2) return (parts[0][0] + parts[1][0]).toUpperCase();
                  return ((profile.displayName || profile.email).slice(0, 2) || "O").toUpperCase();
                })()}
              </div>
            )}
          </div>
        </div>
      </header>

      <div className="flex-1 flex flex-col md:flex-row max-w-7xl w-full mx-auto px-3 sm:px-6 py-4 gap-5">
        {/* Desktop Left Navigation */}
        <aside className="hidden md:block w-64 shrink-0">
          <div className="bg-white rounded-3xl border border-[#e5e7e2] p-3 space-y-1 shadow-xs">
            {ACCOUNT_TABS.map((tab) => {
              const Icon = tab.icon;
              const active = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => router.push(`/account/${tab.id}`)}
                  className={`relative w-full px-3.5 py-2.5 rounded-2xl flex items-center gap-3 text-[13px] font-medium cursor-pointer transition-colors ${
                    active
                      ? "text-[#2a7de1] font-semibold"
                      : "text-[#181c1a]/80 hover:bg-[#f8f8f6]"
                  }`}
                >
                  {active && (
                    <motion.span
                      layoutId="account-active-tab"
                      transition={springTransition}
                      className="absolute inset-0 rounded-2xl bg-[#2a7de1]/10"
                    />
                  )}
                  <Icon
                    className={`relative z-10 w-4 h-4 ${
                      active ? "text-[#2a7de1]" : "text-[#5a655e]"
                    }`}
                  />
                  <span className="relative z-10">{tab.label}</span>
                </button>
              );
            })}
            <div className="pt-2 mt-2 border-t border-[#f2f3ef] space-y-1">
              <button
                type="button"
                disabled={accountActionEmail !== null}
                onClick={() => handleRemoveAccount(profile.email)}
                className="w-full px-3.5 py-2.5 rounded-2xl flex items-center gap-3 text-[13px] font-medium text-[#b42318] hover:bg-[#fef3f2] disabled:opacity-50 cursor-pointer transition-colors"
              >
                <LogOut className="w-4 h-4" />
                <span>
                  {accountActionEmail === profile.email
                    ? "Signing out..."
                    : "Sign out"}
                </span>
              </button>
              {linkedAccounts.length > 1 && (
                <button
                  type="button"
                  disabled={accountActionEmail !== null}
                  onClick={handleSignOutAll}
                  className="w-full px-3.5 py-2 rounded-2xl flex items-center gap-3 text-xs font-medium text-[#5a655e] hover:bg-[#f8f8f6] disabled:opacity-50 cursor-pointer transition-colors"
                >
                  <LogOut className="w-3.5 h-3.5" />
                  <span>Sign out all accounts</span>
                </button>
              )}
            </div>
          </div>
        </aside>

        {/* Mobile Sidebar Drawer */}
        <AnimatePresence>
          {mobileNavOpen && (
            <div className="md:hidden fixed inset-0 z-50 flex">
              <motion.div
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.2 }}
                className="fixed inset-0 bg-black/35 backdrop-blur-[1px]"
                onClick={() => setMobileNavOpen(false)}
              />
              <motion.aside
                initial={{ x: -280 }}
                animate={{ x: 0 }}
                exit={{ x: -280 }}
                transition={{ type: "spring", stiffness: 380, damping: 34 }}
                className="relative z-10 w-68 max-w-[82vw] h-full bg-white p-3 shadow-2xl flex flex-col gap-3"
              >
                <div className="flex items-center justify-between px-2 py-1 border-b border-[#f2f3ef] pb-3">
                  <BrandLogo size="sm" />
                  <button
                    type="button"
                    onClick={() => setMobileNavOpen(false)}
                    aria-label="Close account menu"
                    className="p-1.5 rounded-full hover:bg-[#f2f3ef] text-[#5a655e] cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
                <div className="space-y-1">
                  {ACCOUNT_TABS.map((tab) => {
                    const Icon = tab.icon;
                    const active = activeTab === tab.id;
                    return (
                      <button
                        key={tab.id}
                        type="button"
                        onClick={() => {
                          setMobileNavOpen(false);
                          router.push(`/account/${tab.id}`);
                        }}
                        className={`w-full px-3.5 py-2.5 rounded-2xl flex items-center gap-3 text-[13px] font-medium cursor-pointer transition-colors ${
                          active
                            ? "bg-[#2a7de1]/10 text-[#2a7de1] font-semibold"
                            : "text-[#181c1a]/80 hover:bg-[#f8f8f6]"
                        }`}
                      >
                        <Icon
                          className={`w-4 h-4 ${
                            active ? "text-[#2a7de1]" : "text-[#5a655e]"
                          }`}
                        />
                        <span>{tab.label}</span>
                      </button>
                    );
                  })}
                </div>
                <div className="pt-2 mt-auto border-t border-[#f2f3ef] space-y-1">
                  <button
                    type="button"
                    disabled={accountActionEmail !== null}
                    onClick={() => {
                      setMobileNavOpen(false);
                      handleRemoveAccount(profile.email);
                    }}
                    className="w-full px-3.5 py-2.5 rounded-2xl flex items-center gap-3 text-[13px] font-medium text-[#b42318] hover:bg-[#fef3f2] disabled:opacity-50 cursor-pointer transition-colors"
                  >
                    <LogOut className="w-4 h-4" />
                    <span>
                      {accountActionEmail === profile.email
                        ? "Signing out..."
                        : "Sign out"}
                    </span>
                  </button>
                  {linkedAccounts.length > 1 && (
                    <button
                      type="button"
                      disabled={accountActionEmail !== null}
                      onClick={() => {
                        setMobileNavOpen(false);
                        handleSignOutAll();
                      }}
                      className="w-full px-3.5 py-2 rounded-2xl flex items-center gap-3 text-xs font-medium text-[#5a655e] hover:bg-[#f8f8f6] disabled:opacity-50 cursor-pointer transition-colors"
                    >
                      <LogOut className="w-3.5 h-3.5" />
                      <span>Sign out all accounts</span>
                    </button>
                  )}
                </div>
              </motion.aside>
            </div>
          )}
        </AnimatePresence>

        {/* Main Account Content */}
        <main className="flex-1 min-w-0 space-y-4">
          <input
            ref={avatarInputRef}
            type="file"
            accept="image/png,image/jpeg,image/webp,image/gif"
            className="hidden"
            onChange={handleAvatarSelected}
          />
          {notice && (
            <div
              className={`px-3.5 py-2 rounded-xl text-xs font-medium border flex items-center justify-between gap-2 ${
                notice.type === "ok"
                  ? "bg-[#046638]/10 border-[#046638]/25 text-[#046638]"
                  : "bg-[#4a007e]/10 border-[#4a007e]/25 text-[#4a007e]"
              }`}
            >
              <span>{notice.text}</span>
              <button
                type="button"
                onClick={() => setNotice(null)}
                className="p-0.5 rounded-full hover:bg-black/5 cursor-pointer"
                aria-label="Dismiss"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          <AnimatePresence mode="wait">
            {activeTab === "home" && (
              <motion.div
                key="home"
                variants={paneVariants}
                initial="initial"
                animate="animate"
                exit="exit"
                className="space-y-4"
              >
                <div className="bg-white rounded-3xl border border-[#e5e7e2] p-6 sm:p-8 flex flex-col items-center text-center space-y-3">
                  <div className="relative group">
                    <div className="w-22 h-22 rounded-full bg-gradient-to-tr from-[#2a7de1] via-[#046638] to-[#4a007e] p-1">
                      {profile.avatarUrl ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          src={profile.avatarUrl}
                          alt={profile.displayName}
                          referrerPolicy="no-referrer"
                          className="w-full h-full rounded-full object-cover bg-white"
                        />
                      ) : (
                        <div className="w-full h-full rounded-full bg-[#2a7de1] text-white flex items-center justify-center text-2xl font-semibold">
                          {(profile.displayName[0] || profile.email[0] || "O").toUpperCase()}
                        </div>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={() => avatarInputRef.current?.click()}
                      disabled={saving}
                      title="Change profile photo"
                      className="absolute bottom-0 right-0 w-7 h-7 rounded-full bg-white border border-[#e5e7e2] shadow-sm flex items-center justify-center text-[#181c1a] hover:bg-[#2a7de1] hover:text-white transition-colors cursor-pointer"
                    >
                      <Camera className="w-3.5 h-3.5" />
                    </button>
                  </div>
                  <div>
                    <h1 className="text-xl font-semibold text-[#181c1a]">
                      Welcome, {profile.displayName}
                    </h1>
                    <p className="text-xs text-[#5a655e] mt-0.5">
                      {profile.email}
                    </p>
                  </div>
                  <span className="px-3 py-1 rounded-full text-[11px] font-semibold bg-[#046638]/10 text-[#046638]">
                    {roleBadge} · {profile.domainName}
                  </span>
                  <div className="pt-2 flex flex-wrap items-center justify-center gap-2">
                    <button
                      type="button"
                      disabled={accountActionEmail !== null}
                      onClick={() => handleRemoveAccount(profile.email)}
                      className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full border border-[#f2d0ce] bg-[#fef3f2] hover:bg-[#fee4e2] text-[#b42318] text-xs font-medium disabled:opacity-50 cursor-pointer transition-colors"
                    >
                      <LogOut className="w-3.5 h-3.5" />
                      <span>
                        {accountActionEmail === profile.email
                          ? "Signing out..."
                          : "Sign out of this account"}
                      </span>
                    </button>
                    {linkedAccounts.length > 1 && (
                      <button
                        type="button"
                        disabled={accountActionEmail !== null}
                        onClick={handleSignOutAll}
                        className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full border border-[#e5e7e2] bg-white hover:bg-[#f8f8f6] text-[#5a655e] text-xs font-medium disabled:opacity-50 cursor-pointer transition-colors"
                      >
                        <span>Sign out all ({linkedAccounts.length})</span>
                      </button>
                    )}
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <button
                    type="button"
                    onClick={() => router.push("/account/personal")}
                    className="bg-white rounded-3xl border border-[#e5e7e2] p-5 text-left hover:border-[#2a7de1]/40 transition-colors cursor-pointer space-y-1.5"
                  >
                    <p className="text-sm font-semibold text-[#181c1a]">
                      Personal info
                    </p>
                    <p className="text-xs text-[#5a655e]">
                      Update your OneBox display name and view domain details.
                    </p>
                  </button>
                  <button
                    type="button"
                    onClick={() => router.push("/account/security")}
                    className="bg-white rounded-3xl border border-[#e5e7e2] p-5 text-left hover:border-[#4a007e]/40 transition-colors cursor-pointer space-y-1.5"
                  >
                    <p className="text-sm font-semibold text-[#181c1a]">
                      Security &amp; sign-in
                    </p>
                    <p className="text-xs text-[#5a655e]">
                      Change your mailbox password and manage linked sessions.
                    </p>
                  </button>
                </div>

                <div className="bg-white rounded-3xl border border-[#e5e7e2] p-5 sm:p-6 space-y-3">
                  <div>
                    <p className="text-sm font-semibold text-[#181c1a]">
                      Add Another Email Account
                    </p>
                    <p className="text-xs text-[#5a655e] mt-0.5">
                      Connect Gmail, Zoho, Outlook, or any custom IMAP mailbox to your OneBox switcher &amp; All Inboxes.
                    </p>
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                    {[
                      {
                        label: "Gmail",
                        sub: "Google / App Pass",
                        href: "/login?add=1&provider=gmail-app",
                        icon: (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img
                            src="https://ssl.gstatic.com/ui/v1/icons/mail/rfr/logo_gmail_lockup_default_2x_r7.png"
                            alt="Gmail"
                            referrerPolicy="no-referrer"
                            className="h-5 w-auto max-w-[32px] object-contain"
                          />
                        ),
                      },
                      {
                        label: "Zoho Mail",
                        sub: "IMAP + SMTP",
                        href: "/login?add=1&provider=zoho-app",
                        icon: (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img
                            src="https://www.zohowebstatic.com/sites/zweb/images/productlogos/mail.svg"
                            alt="Zoho Mail"
                            referrerPolicy="no-referrer"
                            className="w-6 h-6 object-contain"
                          />
                        ),
                      },
                      {
                        label: "Outlook",
                        sub: "Microsoft / 365",
                        href: "/login?add=1&provider=outlook-app",
                        icon: (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img
                            src="data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD/2wCEAAkGBwgHBgkIBwgKCgkLDRYPDQwMDRsUFRAWIB0iIiAdHx8kKDQsJCYxJx8fLT0tMTU3Ojo6Iys/RD84QzQ5OjcBCgoKDQwNGg8PGjclHyU3ODc3Nzc3Nzc3Nzc3Nzc3Nzc3NzctNzc3NzcvNy0tNzc1NzU3NzctNDU1Lzc3OC03Nf/AABEIABwAHAMBEQACEQEDEQH/xAAbAAABBAMAAAAAAAAAAAAAAAAHAgMFBgAECP/EACsQAAIBAwEGBAcAAAAAAAAAAAECAwAEEQUSFCExQVETMmFxBgdTgZLR8P/EABoBAAIDAQEAAAAAAAAAAAAAAAQFAQIGAAP/xAAlEQACAgEDAwQDAAAAAAAAAAABAgADEQQhMQUSURMiMkFxkfD/2gAMAwEAAhEDEQA/ADe7rGhd2CqoyWY4AqQCTgSGYKMniQd38SwRuRboJI180jNsj7fujq9CxHuOICvUKnbCbjzNvSNcsdWXFvKBNjJhc4b3HceteOo0tlB9w28wxHDjaSdDS8oXzCvpDfW1pZySzSxoXe0jVjt55Hh1GKd9MrAraxhgH7iLqp9WxaRnziDnUNbndhvDcB5Yk4AY7+vvTgKi8QOnTkfGIsYtR1W5hlhma2ETZjmUlfDPdccSf7hUsVCnuGYwq1K1HtzvOgrck28RZizbAyx6nFY1vkY4HEHnxrvVnrl+0tpqAs763iRLuxALxshyRxI544jI6U50RD0qARlSdjxvFmqZarCz7BgN/wASuxWsOuXupX2p6f4Pj3AeFX86gDGT78z0Jo1FNSqoOcRNrdYDZmpuf79xcCmG+3dDt4YKuyOeeQxRRPdX3GL6mxYMfcMcKlYY1bmFANY9jliZvF4EUyq67LKGB6EVAJHE4gHYxvd4Pox/iKnvbzK+mngTEt4UbaSGNW7hQDXF2IwTJCKNwI7VZaf/2Q=="
                            alt="Outlook"
                            className="w-6 h-6 object-contain"
                          />
                        ),
                      },
                      {
                        label: "Custom IMAP",
                        sub: "Yahoo / Other",
                        href: "/login?add=1&provider=custom-imap",
                        icon: (
                          <Mail className="w-5 h-5 text-[#046638]" />
                        ),
                      },
                    ].map((item) => (
                      <Link
                        key={item.label}
                        href={item.href}
                        replace
                        onClick={() => {
                          try {
                            sessionStorage.setItem("onebox_allow_add_login", "1");
                          } catch {
                            // Ignore
                          }
                        }}
                        className="flex items-center gap-2.5 p-3 rounded-2xl border border-[#e5e7e2] bg-[#f8f8f6] hover:bg-white hover:border-[#2a7de1]/40 transition-colors"
                      >
                        <span className="w-9 h-9 rounded-xl border border-[#e5e7e2] bg-white flex items-center justify-center shrink-0">
                          {item.icon}
                        </span>
                        <span className="min-w-0">
                          <span className="block text-xs font-semibold text-[#181c1a] truncate">
                            {item.label}
                          </span>
                          <span className="block text-[10px] text-[#5a655e] truncate">
                            {item.sub}
                          </span>
                        </span>
                      </Link>
                    ))}
                  </div>
                </div>
              </motion.div>
            )}

            {activeTab === "personal" && (
              <motion.div
                key="personal"
                variants={paneVariants}
                initial="initial"
                animate="animate"
                exit="exit"
                className="bg-white rounded-3xl border border-[#e5e7e2] p-6 space-y-5"
              >
                <div>
                  <h2 className="text-base font-semibold text-[#181c1a]">
                    Personal info
                  </h2>
                  <p className="text-xs text-[#5a655e]">
                    Basic profile details and photo used across OneBox webmail.
                  </p>
                </div>

                {/* Profile Picture Picker */}
                <div className="flex flex-wrap items-center gap-4 p-4 rounded-2xl bg-[#f8f8f6] border border-[#e5e7e2]">
                  <div className="w-16 h-16 rounded-full bg-gradient-to-tr from-[#2a7de1] via-[#046638] to-[#4a007e] p-0.5 shrink-0">
                    {profile.avatarUrl ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={profile.avatarUrl}
                        alt={profile.displayName}
                        referrerPolicy="no-referrer"
                        className="w-full h-full rounded-full object-cover bg-white"
                      />
                    ) : (
                      <div className="w-full h-full rounded-full bg-[#2a7de1] text-white flex items-center justify-center text-lg font-semibold">
                        {(() => {
                          const parts = (profile.displayName || "").trim().split(/\s+/).filter(Boolean);
                          if (parts.length >= 2) return (parts[0][0] + parts[1][0]).toUpperCase();
                          return ((profile.displayName || profile.email).slice(0, 2) || "O").toUpperCase();
                        })()}
                      </div>
                    )}
                  </div>
                  <div className="flex-1 min-w-[180px] space-y-1">
                    <p className="text-xs font-semibold text-[#181c1a]">
                      Profile picture
                    </p>
                    <p className="text-[11px] text-[#5a655e]">
                      A photo helps personalize your OneBox account and top bar.
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={saving}
                      onClick={() => avatarInputRef.current?.click()}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full bg-[#2a7de1] hover:bg-[#1e64c2] disabled:opacity-50 text-white text-xs font-medium cursor-pointer transition-colors"
                    >
                      <Camera className="w-3.5 h-3.5" />
                      <span>{profile.avatarUrl ? "Change photo" : "Upload photo"}</span>
                    </button>
                    {profile.avatarUrl && (
                      <button
                        type="button"
                        disabled={saving}
                        onClick={handleRemoveAvatar}
                        className="inline-flex items-center gap-1 px-3 py-2 rounded-full border border-[#e5e7e2] bg-white hover:bg-[#f2f3ef] text-xs font-medium text-[#5a655e] cursor-pointer transition-colors"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        <span>Remove</span>
                      </button>
                    )}
                  </div>
                </div>

                {/* Unified OneBox Profile Sync */}
                <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 rounded-2xl bg-[#2a7de1]/6 border border-[#2a7de1]/20">
                  <label className="inline-flex items-center gap-2.5 text-xs text-[#181c1a] cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={applyToAllLinked}
                      onChange={(e) => setApplyToAllLinked(e.target.checked)}
                      className="w-4 h-4 rounded border-[#d0d5dd] text-[#2a7de1] focus:ring-[#2a7de1]"
                    />
                    <span>
                      <span className="font-semibold">Apply to all linked OneBox accounts</span>
                      <span className="block text-[11px] text-[#5a655e]">
                        Syncs your OneBox photo &amp; display name across all added mail accounts in OneBox.
                      </span>
                    </span>
                  </label>
                  <button
                    type="button"
                    disabled={saving}
                    onClick={handleSyncProfileToAll}
                    className="px-3.5 py-1.5 rounded-full border border-[#2a7de1]/30 bg-white hover:bg-[#2a7de1]/10 disabled:opacity-50 text-[#2a7de1] text-xs font-medium cursor-pointer transition-colors"
                  >
                    Sync now
                  </button>
                </div>

                <form onSubmit={handleSaveDisplayName} className="space-y-4">
                  <div>
                    <label className="block text-xs font-medium text-[#5a655e] mb-1">
                      Display Name
                    </label>
                    <div className="flex flex-col sm:flex-row gap-2.5">
                      <input
                        type="text"
                        required
                        value={displayNameInput}
                        onChange={(e) => setDisplayNameInput(e.target.value)}
                        className="flex-1 px-3.5 py-2.5 text-sm rounded-xl border border-[#e5e7e2] focus:border-[#2a7de1] focus:outline-none"
                      />
                      <motion.button
                        {...hoverScaleProps}
                        type="submit"
                        disabled={saving}
                        className="px-5 py-2.5 rounded-full bg-[#2a7de1] hover:bg-[#1e64c2] disabled:opacity-50 text-white text-xs font-medium cursor-pointer transition-colors"
                      >
                        Save name
                      </motion.button>
                    </div>
                  </div>
                </form>

                <div className="divide-y divide-[#f2f3ef] border-t border-[#f2f3ef] pt-2 text-xs">
                  <div className="py-3 flex items-center justify-between">
                    <span className="text-[#5a655e]">Email address</span>
                    <span className="font-semibold text-[#181c1a]">
                      {profile.email}
                    </span>
                  </div>
                  <div className="py-3 flex items-center justify-between">
                    <span className="text-[#5a655e]">Organization domain</span>
                    <span className="font-semibold text-[#181c1a]">
                      {profile.domainName}
                    </span>
                  </div>
                  <div className="py-3 flex items-center justify-between">
                    <span className="text-[#5a655e]">Account role</span>
                    <span className="font-semibold text-[#046638]">
                      {roleBadge}
                    </span>
                  </div>
                </div>
              </motion.div>
            )}

            {activeTab === "security" && (
              <motion.div
                key="security"
                variants={paneVariants}
                initial="initial"
                animate="animate"
                exit="exit"
                className="space-y-4"
              >
                <div className="bg-white rounded-3xl border border-[#e5e7e2] p-6 space-y-4">
                  <div className="flex items-center gap-2.5">
                    <CheckCircle2 className="w-5 h-5 text-[#046638]" />
                    <div>
                      <h2 className="text-base font-semibold text-[#181c1a]">
                        Security &amp; sign-in
                      </h2>
                      <p className="text-xs text-[#5a655e]">
                        Your mailbox uses encrypted JWT sessions and TLS
                        IMAP/SMTP authentication.
                      </p>
                    </div>
                  </div>

                  <form
                    onSubmit={handleChangePassword}
                    className="space-y-3 pt-2 border-t border-[#f2f3ef]"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 text-xs font-semibold text-[#181c1a]">
                        <KeyRound className="w-4 h-4 text-[#2a7de1]" />
                        <span>Reset Mailbox Password</span>
                      </div>
                      <button
                        type="button"
                        onClick={() => setShowPasswords((v) => !v)}
                        className="inline-flex items-center gap-1 text-[11px] font-medium text-[#5a655e] hover:text-[#181c1a] cursor-pointer"
                      >
                        {showPasswords ? (
                          <>
                            <EyeOff className="w-3.5 h-3.5" />
                            <span>Hide</span>
                          </>
                        ) : (
                          <>
                            <Eye className="w-3.5 h-3.5" />
                            <span>Show</span>
                          </>
                        )}
                      </button>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                      <div className="space-y-1">
                        <label className="block text-[11px] font-medium text-[#5a655e]">
                          Current password
                        </label>
                        <input
                          type={showPasswords ? "text" : "password"}
                          required
                          value={currentPassword}
                          onChange={(e) => setCurrentPassword(e.target.value)}
                          placeholder="Current password"
                          className="w-full px-3.5 py-2.5 text-xs text-[#181c1a] rounded-xl border border-[#e5e7e2] bg-[#f8f8f6] focus:bg-white focus:border-[#2a7de1] focus:outline-none"
                        />
                      </div>

                      <div className="space-y-1">
                        <label className="block text-[11px] font-medium text-[#5a655e]">
                          New password
                        </label>
                        <input
                          type={showPasswords ? "text" : "password"}
                          required
                          minLength={6}
                          value={newPassword}
                          onChange={(e) => setNewPassword(e.target.value)}
                          placeholder="Min 6 characters"
                          className="w-full px-3.5 py-2.5 text-xs text-[#181c1a] rounded-xl border border-[#e5e7e2] bg-[#f8f8f6] focus:bg-white focus:border-[#2a7de1] focus:outline-none"
                        />
                      </div>

                      <div className="space-y-1">
                        <label className="block text-[11px] font-medium text-[#5a655e]">
                          Confirm new password
                        </label>
                        <input
                          type={showPasswords ? "text" : "password"}
                          required
                          minLength={6}
                          value={confirmPassword}
                          onChange={(e) => setConfirmPassword(e.target.value)}
                          placeholder="Re-enter new password"
                          className={`w-full px-3.5 py-2.5 text-xs text-[#181c1a] rounded-xl border bg-[#f8f8f6] focus:bg-white focus:outline-none ${
                            confirmPassword && confirmPassword !== newPassword
                              ? "border-[#b42318] focus:border-[#b42318]"
                              : "border-[#e5e7e2] focus:border-[#2a7de1]"
                          }`}
                        />
                      </div>
                    </div>

                    {newPassword && (
                      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                        <span
                          className={
                            newPassword.length >= 10 && /[0-9]/.test(newPassword)
                              ? "text-[#046638] font-medium"
                              : newPassword.length >= 6
                              ? "text-[#2a7de1] font-medium"
                              : "text-[#b42318] font-medium"
                          }
                        >
                          Password strength:{" "}
                          {newPassword.length >= 10 && /[0-9]/.test(newPassword)
                            ? "Strong"
                            : newPassword.length >= 6
                            ? "Good"
                            : "Too short (min 6 chars)"}
                        </span>
                        {confirmPassword && confirmPassword !== newPassword && (
                          <span className="text-[#b42318] font-medium">
                            Passwords do not match
                          </span>
                        )}
                      </div>
                    )}

                    <div className="flex justify-end">
                      <motion.button
                        {...hoverScaleProps}
                        type="submit"
                        disabled={
                          saving ||
                          !currentPassword ||
                          newPassword.length < 6 ||
                          newPassword !== confirmPassword
                        }
                        className="px-5 py-2 rounded-full bg-[#2a7de1] hover:bg-[#1e64c2] disabled:opacity-50 text-white text-xs font-medium cursor-pointer transition-colors"
                      >
                        {saving ? "Updating..." : "Reset Password"}
                      </motion.button>
                    </div>
                  </form>
                </div>

                <div className="bg-white rounded-3xl border border-[#e5e7e2] p-6 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2 text-xs font-semibold text-[#181c1a]">
                      <Users className="w-4 h-4 text-[#4a007e]" />
                      <span>Signed-in Browser Accounts ({linkedAccounts.length})</span>
                    </div>
                    {linkedAccounts.length > 1 && (
                      <button
                        type="button"
                        disabled={accountActionEmail !== null}
                        onClick={handleSignOutAll}
                        className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full border border-[#f2d0ce] bg-[#fef3f2] hover:bg-[#fee4e2] text-[#b42318] text-[11px] font-medium disabled:opacity-50 cursor-pointer transition-colors"
                      >
                        <LogOut className="w-3 h-3" />
                        <span>Sign out all</span>
                      </button>
                    )}
                  </div>
                  <div className="divide-y divide-[#f2f3ef] text-xs">
                    {linkedAccounts.map((acc) => {
                      const isActive =
                        acc.email.toLowerCase() === profile.email.toLowerCase();
                      const isBusy = accountActionEmail === acc.email;
                      return (
                        <div
                          key={acc.email}
                          className="py-2.5 flex flex-wrap items-center justify-between gap-2"
                        >
                          <div className="flex items-center gap-2 min-w-0">
                            <span className="font-medium text-[#181c1a] truncate">
                              {acc.email}
                            </span>
                            <span className="px-2.5 py-0.5 rounded-full text-[10px] font-semibold bg-[#f2f3ef] text-[#5a655e] capitalize shrink-0">
                              {isActive ? `Active (${acc.role})` : acc.role}
                            </span>
                          </div>
                          <div className="flex items-center gap-1.5 shrink-0">
                            {!isActive && (
                              <button
                                type="button"
                                disabled={accountActionEmail !== null}
                                onClick={() => handleSwitchAccount(acc.email)}
                                className="px-2.5 py-1 rounded-full border border-[#e5e7e2] bg-white hover:border-[#2a7de1]/40 text-[#2a7de1] text-[11px] font-medium disabled:opacity-50 cursor-pointer transition-colors"
                              >
                                Switch
                              </button>
                            )}
                            <button
                              type="button"
                              disabled={accountActionEmail !== null}
                              onClick={() => handleRemoveAccount(acc.email)}
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full border border-[#f2d0ce] bg-[#fef3f2] hover:bg-[#fee4e2] text-[#b42318] text-[11px] font-medium disabled:opacity-50 cursor-pointer transition-colors"
                            >
                              <LogOut className="w-3 h-3" />
                              <span>{isBusy ? "Removing..." : "Log out"}</span>
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>

                {/* Aliases, Disposable Emails & Delegation */}
                <div className="bg-white rounded-3xl border border-[#e5e7e2] p-6 space-y-4">
                  <h3 className="text-sm font-semibold text-[#181c1a]">
                    Aliases, Disposable Addresses &amp; Delegation
                  </h3>
                  <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs">
                    <div className="space-y-2 p-3 rounded-2xl bg-[#f8f8f6] border border-[#e5e7e2]">
                      <p className="font-semibold text-[#181c1a]">Email Aliases</p>
                      <div className="flex gap-1.5">
                        <input
                          type="email"
                          value={newAlias}
                          onChange={(e) => setNewAlias(e.target.value)}
                          placeholder="sales@domain.com"
                          className="flex-1 min-w-0 px-2.5 py-1.5 rounded-lg border border-[#e5e7e2] bg-white"
                        />
                        <button
                          type="button"
                          onClick={async () => {
                            if (!newAlias.includes("@")) return;
                            const next = Array.from(new Set([...aliases, newAlias.trim()]));
                            setAliases(next);
                            setNewAlias("");
                            await fetch("/api/account/security", {
                              method: "POST",
                              headers: { "Content-Type": "application/json" },
                              body: JSON.stringify({
                                action: "save_extras",
                                aliases: next,
                                disposables,
                                delegates,
                              }),
                            });
                          }}
                          className="px-2.5 py-1.5 rounded-lg bg-[#2a7de1] text-white font-medium cursor-pointer"
                        >
                          Add
                        </button>
                      </div>
                      <div className="space-y-1">
                        {aliases.map((a) => (
                          <div key={a} className="flex items-center justify-between bg-white px-2 py-1 rounded-lg border border-[#e5e7e2]">
                            <span className="truncate">{a}</span>
                            <button
                              type="button"
                              onClick={async () => {
                                const next = aliases.filter((x) => x !== a);
                                setAliases(next);
                                await fetch("/api/account/security", {
                                  method: "POST",
                                  headers: { "Content-Type": "application/json" },
                                  body: JSON.stringify({
                                    action: "save_extras",
                                    aliases: next,
                                    disposables,
                                    delegates,
                                  }),
                                });
                              }}
                              className="text-red-500 ml-1 cursor-pointer"
                            >
                              <X className="w-3 h-3" />
                            </button>
                          </div>
                        ))}
                      </div>
                    </div>

                    <div className="space-y-2 p-3 rounded-2xl bg-[#f8f8f6] border border-[#e5e7e2]">
                      <p className="font-semibold text-[#181c1a]">Disposable Masked</p>
                      <button
                        type="button"
                        onClick={async () => {
                          const domain = profile.email.split("@")[1] || "kalpitevolution.in";
                          const rand = Math.random().toString(36).slice(2, 8);
                          const masked = `mask+${rand}@${domain}`;
                          const next = [...disposables, masked];
                          setDisposables(next);
                          await fetch("/api/account/security", {
                            method: "POST",
                            headers: { "Content-Type": "application/json" },
                            body: JSON.stringify({
                              action: "save_extras",
                              aliases,
                              disposables: next,
                              delegates,
                            }),
                          });
                        }}
                        className="w-full py-1.5 rounded-lg bg-[#4a007e] text-white font-medium cursor-pointer"
                      >
                        + Generate Masked Address
                      </button>
                      <div className="space-y-1">
                        {disposables.map((d) => (
                          <div key={d} className="flex items-center justify-between bg-white px-2 py-1 rounded-lg border border-[#e5e7e2]">
                            <span className="truncate">{d}</span>
                            <button
                              type="button"
                              onClick={async () => {
                                const next = disposables.filter((x) => x !== d);
                                setDisposables(next);
                                await fetch("/api/account/security", {
                                  method: "POST",
                                  headers: { "Content-Type": "application/json" },
                                  body: JSON.stringify({
                                    action: "save_extras",
                                    aliases,
                                    disposables: next,
                                    delegates,
                                  }),
                                });
                              }}
                              className="text-red-500 ml-1 cursor-pointer"
                            >
                              <X className="w-3 h-3" />
                            </button>
                          </div>
                        ))}
                      </div>
                    </div>

                    <div className="space-y-2 p-3 rounded-2xl bg-[#f8f8f6] border border-[#e5e7e2]">
                      <p className="font-semibold text-[#181c1a]">Mailbox Delegation</p>
                      <div className="flex gap-1.5">
                        <input
                          type="email"
                          value={newDelegate}
                          onChange={(e) => setNewDelegate(e.target.value)}
                          placeholder="teammate@domain.com"
                          className="flex-1 min-w-0 px-2.5 py-1.5 rounded-lg border border-[#e5e7e2] bg-white"
                        />
                        <button
                          type="button"
                          onClick={async () => {
                            if (!newDelegate.includes("@")) return;
                            const next = Array.from(new Set([...delegates, newDelegate.trim()]));
                            setDelegates(next);
                            setNewDelegate("");
                            await fetch("/api/account/security", {
                              method: "POST",
                              headers: { "Content-Type": "application/json" },
                              body: JSON.stringify({
                                action: "save_extras",
                                aliases,
                                disposables,
                                delegates: next,
                              }),
                            });
                          }}
                          className="px-2.5 py-1.5 rounded-lg bg-[#046638] text-white font-medium cursor-pointer"
                        >
                          Grant
                        </button>
                      </div>
                      <div className="space-y-1">
                        {delegates.map((dg) => (
                          <div key={dg} className="flex items-center justify-between bg-white px-2 py-1 rounded-lg border border-[#e5e7e2]">
                            <span className="truncate">{dg}</span>
                            <button
                              type="button"
                              onClick={async () => {
                                const next = delegates.filter((x) => x !== dg);
                                setDelegates(next);
                                await fetch("/api/account/security", {
                                  method: "POST",
                                  headers: { "Content-Type": "application/json" },
                                  body: JSON.stringify({
                                    action: "save_extras",
                                    aliases,
                                    disposables,
                                    delegates: next,
                                  }),
                                });
                              }}
                              className="text-red-500 ml-1 cursor-pointer"
                            >
                              <X className="w-3 h-3" />
                            </button>
                          </div>
                        ))}
                      </div>
                    </div>
                  </div>
                </div>

                {/* Active Devices, Gmail Connections & Session Revoke */}
                <div className="bg-white rounded-3xl border border-[#e5e7e2] p-6 space-y-3">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2 text-xs font-semibold text-[#181c1a]">
                      <ShieldCheck className="w-4 h-4 text-[#046638]" />
                      <span>Active Devices &amp; Connected Accounts ({deviceSessions.length})</span>
                    </div>
                    <button
                      type="button"
                      onClick={() => void loadSecurityData()}
                      className="text-[11px] text-[#2a7de1] hover:underline cursor-pointer"
                    >
                      Refresh
                    </button>
                  </div>
                  {deviceSessions.length === 0 ? (
                    <p className="text-xs text-[#5a655e]">
                      No active device sessions found.
                    </p>
                  ) : (
                    <div className="divide-y divide-[#f2f3ef] text-xs">
                      {deviceSessions.map((sess) => (
                        <div
                          key={sess.sessionId}
                          className="py-3 flex flex-wrap items-center justify-between gap-3"
                        >
                          <div className="min-w-0 space-y-0.5">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="font-semibold text-[#181c1a]">
                                {sess.email}
                              </span>
                              <span
                                className={`px-2 py-0.5 rounded-full text-[10px] font-semibold ${
                                  sess.gmailConnected
                                    ? "bg-[#2a7de1]/10 text-[#2a7de1]"
                                    : "bg-[#046638]/10 text-[#046638]"
                                }`}
                              >
                                {sess.provider === "gmail-oauth"
                                  ? "Gmail Connected (Google OAuth)"
                                  : sess.provider === "gmail-app"
                                  ? "Gmail Connected (App Password)"
                                  : "OneBox Mail (IMAP/SMTP)"}
                              </span>
                              {sess.isCurrentDevice && (
                                <span className="px-2 py-0.5 rounded-full text-[10px] font-medium bg-[#f2f3ef] text-[#181c1a]">
                                  This device
                                </span>
                              )}
                            </div>
                            <p className="text-[11px] text-[#5a655e]">
                              {sess.deviceLabel} · IP {sess.ipAddress} · Last active{" "}
                              {new Date(sess.lastActiveAt).toLocaleString()}
                            </p>
                          </div>
                          <button
                            type="button"
                            onClick={async () => {
                              const res = await fetch("/api/account/security", {
                                method: "POST",
                                headers: { "Content-Type": "application/json" },
                                body: JSON.stringify({
                                  action: "revoke_session",
                                  sessionId: sess.sessionId,
                                  email: sess.email,
                                }),
                              });
                              const data = await res.json().catch(() => null);
                              if (data?.ok) {
                                setDeviceSessions((prev) =>
                                  prev.filter((x) => x.sessionId !== sess.sessionId)
                                );
                                setNotice({
                                  type: "ok",
                                  text: `Revoked session for ${sess.email} (${sess.deviceLabel}).`,
                                });
                                if (data.revokedSelf) {
                                  router.push("/login");
                                } else {
                                  void loadAccount();
                                }
                              }
                            }}
                            className="px-3 py-1.5 rounded-full border border-red-200 bg-red-50 hover:bg-red-100 text-red-700 text-[11px] font-medium cursor-pointer shrink-0"
                          >
                            Revoke session
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {/* Login Activity Logs */}
                <div className="bg-white rounded-3xl border border-[#e5e7e2] p-6 space-y-3">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2 text-xs font-semibold text-[#181c1a]">
                      <LogIn className="w-4 h-4 text-[#2a7de1]" />
                      <span>Recent Sign-In Activity</span>
                    </div>
                    <button
                      type="button"
                      onClick={() => void loadSecurityData()}
                      className="text-[11px] text-[#2a7de1] hover:underline cursor-pointer"
                    >
                      Refresh
                    </button>
                  </div>
                  {loginLogs.length === 0 ? (
                    <p className="text-xs text-[#5a655e]">
                      No sign-in activity recorded yet.
                    </p>
                  ) : (
                    <div className="divide-y divide-[#f2f3ef] text-xs max-h-64 overflow-y-auto">
                      {loginLogs.map((log) => (
                        <div key={log.id} className="py-2.5 flex items-center justify-between gap-3">
                          <div className="min-w-0">
                            <p className="font-medium text-[#181c1a] truncate">
                              {log.email ? `${log.email} · ` : ""}
                              {log.deviceLabel || log.ipAddress} · {log.provider}
                            </p>
                            <p className="text-[11px] text-[#5a655e] truncate">
                              IP {log.ipAddress} · {log.userAgent}
                            </p>
                          </div>
                          <div className="text-right shrink-0">
                            <span
                              className={`inline-block px-2 py-0.5 rounded-full text-[10px] font-semibold ${
                                log.status === "success"
                                  ? "bg-[#046638]/10 text-[#046638]"
                                  : "bg-red-100 text-red-700"
                              }`}
                            >
                              {log.status}
                            </span>
                            <p className="text-[10px] text-[#5a655e] mt-0.5">
                              {new Date(log.createdAt).toLocaleString()}
                            </p>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </motion.div>
            )}

            {activeTab === "storage" && (
              <motion.div
                key="storage"
                variants={paneVariants}
                initial="initial"
                animate="animate"
                exit="exit"
                className="space-y-4"
              >
                {(() => {
                  const quotaBytes =
                    storageBreakdown?.quotaBytes ?? profile.quotaMb * 1024 * 1024;
                  const usedBytes = storageBreakdown?.usedBytes ?? 0;
                  const remainingBytes =
                    storageBreakdown?.remainingBytes ??
                    Math.max(0, quotaBytes - usedBytes);
                  const usedPct =
                    quotaBytes > 0
                      ? Math.min(100, Math.round((usedBytes / quotaBytes) * 100))
                      : 0;
                  const cats = storageBreakdown?.categories;

                  const categoryRows = [
                    {
                      key: "documents" as StorageCategoryKey,
                      label: "Documents & Files",
                      sub: "PDF, Word, Excel, ZIP, CSV",
                      icon: FileText,
                      color: "#2a7de1",
                      stats: cats?.documents ?? { bytes: 0, count: 0 },
                    },
                    {
                      key: "images" as StorageCategoryKey,
                      label: "Images & Photos",
                      sub: "PNG, JPG, WebP, GIF",
                      icon: ImageIcon,
                      color: "#046638",
                      stats: cats?.images ?? { bytes: 0, count: 0 },
                    },
                    {
                      key: "media" as StorageCategoryKey,
                      label: "Audio & Video",
                      sub: "MP4, MP3, MOV, WAV",
                      icon: Film,
                      color: "#4a007e",
                      stats: cats?.media ?? { bytes: 0, count: 0 },
                    },
                    {
                      key: "otherAttachments" as StorageCategoryKey,
                      label: "Other Attachments",
                      sub: "Binary & misc attachments",
                      icon: Paperclip,
                      color: "#b45309",
                      stats: cats?.otherAttachments ?? { bytes: 0, count: 0 },
                    },
                    {
                      key: "emailsText" as StorageCategoryKey,
                      label: "Emails & Message Text",
                      sub: "Headers, HTML & plain text",
                      icon: Mail,
                      color: "#475569",
                      stats: cats?.emailsText ?? { bytes: 0, count: 0 },
                    },
                  ];

                  const activeCategoryMeta = selectedCategory
                    ? categoryRows.find((r) => r.key === selectedCategory) || null
                    : null;

                  if (activeCategoryMeta) {
                    const ActiveIcon = activeCategoryMeta.icon;
                    const allCatItems = (storageBreakdown?.items || []).filter(
                      (item) => item.category === activeCategoryMeta.key
                    );
                    const folderNames = Array.from(
                      new Set(allCatItems.map((i) => i.folder))
                    );
                    const q = storageSearch.trim().toLowerCase();
                    const filteredItems = allCatItems.filter((item) => {
                      if (
                        storageFolderFilter !== "all" &&
                        item.folder !== storageFolderFilter
                      ) {
                        return false;
                      }
                      if (!q) return true;
                      return (
                        item.name.toLowerCase().includes(q) ||
                        item.subject.toLowerCase().includes(q) ||
                        item.from.toLowerCase().includes(q) ||
                        item.folder.toLowerCase().includes(q)
                      );
                    });

                    return (
                      <motion.div
                        key={`storage-detail-${activeCategoryMeta.key}`}
                        initial={{ opacity: 0, x: 24 }}
                        animate={{ opacity: 1, x: 0 }}
                        exit={{ opacity: 0, x: -24 }}
                        transition={{ duration: 0.18 }}
                        className="bg-white rounded-3xl border border-[#e5e7e2] p-6 space-y-4"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-3">
                          <div className="flex items-center gap-3">
                            <button
                              type="button"
                              onClick={() => {
                                setSelectedCategory(null);
                                setStorageSearch("");
                                setStorageFolderFilter("all");
                              }}
                              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full border border-[#e5e7e2] bg-[#f8f8f6] hover:bg-[#f2f3ef] text-xs font-medium text-[#181c1a] cursor-pointer"
                            >
                              <ArrowLeft className="w-3.5 h-3.5" />
                              <span>Back</span>
                            </button>
                            <div
                              className="w-9 h-9 rounded-xl flex items-center justify-center shrink-0"
                              style={{
                                backgroundColor: `${activeCategoryMeta.color}15`,
                                color: activeCategoryMeta.color,
                              }}
                            >
                              <ActiveIcon className="w-4 h-4" />
                            </div>
                            <div>
                              <h2 className="text-base font-semibold text-[#181c1a]">
                                {activeCategoryMeta.label}
                              </h2>
                              <p className="text-xs text-[#5a655e]">
                                {filteredItems.length} of {allCatItems.length} items ·{" "}
                                {formatBytes(activeCategoryMeta.stats.bytes)} total
                              </p>
                            </div>
                          </div>

                          <button
                            type="button"
                            onClick={() => void loadStorageBreakdown()}
                            disabled={storageLoading}
                            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full border border-[#e5e7e2] bg-[#f8f8f6] hover:bg-[#f2f3ef] text-xs font-medium text-[#181c1a] disabled:opacity-50 cursor-pointer"
                          >
                            <RefreshCw
                              className={`w-3.5 h-3.5 ${
                                storageLoading ? "animate-spin" : ""
                              }`}
                            />
                            <span>{storageLoading ? "Scanning..." : "Refresh"}</span>
                          </button>
                        </div>

                        {/* Search & Folder Filters */}
                        <div className="flex flex-wrap items-center gap-2.5">
                          <div className="relative flex-1 min-w-[200px]">
                            <Search className="w-3.5 h-3.5 text-[#5a655e] absolute left-3 top-1/2 -translate-y-1/2" />
                            <input
                              type="text"
                              value={storageSearch}
                              onChange={(e) => setStorageSearch(e.target.value)}
                              placeholder={`Search ${activeCategoryMeta.label.toLowerCase()}...`}
                              className="w-full pl-8 pr-3 py-2 text-xs text-[#181c1a] rounded-xl border border-[#e5e7e2] bg-[#f8f8f6] focus:bg-white focus:border-[#2a7de1] focus:outline-none"
                            />
                          </div>
                          {folderNames.length > 1 && (
                            <div className="flex flex-wrap items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => setStorageFolderFilter("all")}
                                className={`px-3 py-1.5 rounded-full text-[11px] font-medium cursor-pointer transition-colors ${
                                  storageFolderFilter === "all"
                                    ? "bg-[#2a7de1] text-white"
                                    : "bg-[#f2f3ef] text-[#5a655e] hover:text-[#181c1a]"
                                }`}
                              >
                                All Folders
                              </button>
                              {folderNames.map((fname) => (
                                <button
                                  key={fname}
                                  type="button"
                                  onClick={() => setStorageFolderFilter(fname)}
                                  className={`px-3 py-1.5 rounded-full text-[11px] font-medium cursor-pointer transition-colors ${
                                    storageFolderFilter === fname
                                      ? "bg-[#2a7de1] text-white"
                                      : "bg-[#f2f3ef] text-[#5a655e] hover:text-[#181c1a]"
                                  }`}
                                >
                                  {fname}
                                </button>
                              ))}
                            </div>
                          )}
                        </div>

                        {/* Items List */}
                        {filteredItems.length === 0 ? (
                          <div className="py-10 text-center text-xs text-[#5a655e] bg-[#f8f8f6] rounded-2xl border border-[#e5e7e2]">
                            No items match your filter in {activeCategoryMeta.label}.
                          </div>
                        ) : (
                          <div className="divide-y divide-[#f2f3ef] border border-[#e5e7e2] rounded-2xl overflow-hidden">
                            {filteredItems.map((item) => {
                              const dateStr = item.date
                                ? new Date(item.date).toLocaleDateString(undefined, {
                                    month: "short",
                                    day: "numeric",
                                    year: "numeric",
                                  })
                                : "";
                              const downloadHref = item.part
                                ? `/api/account/storage?download=1&folder=${encodeURIComponent(
                                    item.folderPath
                                  )}&uid=${item.uid}&part=${encodeURIComponent(
                                    item.part
                                  )}&name=${encodeURIComponent(item.name)}`
                                : null;
                              return (
                                <div
                                  key={item.id}
                                  className="px-4 py-3 bg-white hover:bg-[#f8f8f6] flex items-center justify-between gap-3 text-xs transition-colors"
                                >
                                  <div className="min-w-0">
                                    <p className="font-semibold text-[#181c1a] truncate">
                                      {item.name}
                                    </p>
                                    <p className="text-[11px] text-[#5a655e] truncate mt-0.5">
                                      {item.category !== "emailsText"
                                        ? `${item.subject} · `
                                        : ""}
                                      {item.from} · {item.folder}
                                      {dateStr ? ` · ${dateStr}` : ""}
                                    </p>
                                  </div>
                                  <div className="flex items-center gap-2.5 shrink-0">
                                    <span className="text-xs font-semibold text-[#181c1a]">
                                      {formatBytes(item.bytes)}
                                    </span>
                                    {downloadHref && (
                                      <a
                                        href={downloadHref}
                                        className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full bg-[#2a7de1]/10 hover:bg-[#2a7de1] text-[#2a7de1] hover:text-white text-[11px] font-medium transition-colors"
                                      >
                                        <Download className="w-3 h-3" />
                                        <span>Download</span>
                                      </a>
                                    )}
                                  </div>
                                </div>
                              );
                            })}
                          </div>
                        )}
                      </motion.div>
                    );
                  }

                  return (
                    <>
                      <div className="bg-white rounded-3xl border border-[#e5e7e2] p-6 space-y-5">
                        <div className="flex flex-wrap items-center justify-between gap-3">
                          <div className="flex items-center gap-2.5">
                            <HardDrive className="w-5 h-5 text-[#2a7de1]" />
                            <div>
                              <h2 className="text-base font-semibold text-[#181c1a]">
                                Mailbox Storage &amp; Breakdown
                              </h2>
                              <p className="text-xs text-[#5a655e]">
                                Live usage across documents, images, attachments, and folders.
                              </p>
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={() => void loadStorageBreakdown()}
                            disabled={storageLoading}
                            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full border border-[#e5e7e2] bg-[#f8f8f6] hover:bg-[#f2f3ef] text-xs font-medium text-[#181c1a] disabled:opacity-50 cursor-pointer"
                          >
                            <RefreshCw
                              className={`w-3.5 h-3.5 ${
                                storageLoading ? "animate-spin" : ""
                              }`}
                            />
                            <span>{storageLoading ? "Scanning..." : "Refresh"}</span>
                          </button>
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                          <div className="p-4 rounded-2xl bg-[#f8f8f6] border border-[#e5e7e2]">
                            <p className="text-xs text-[#5a655e]">Used Storage</p>
                            <p className="text-xl font-semibold text-[#2a7de1] mt-1">
                              {storageLoading && !storageBreakdown
                                ? "Scanning..."
                                : formatBytes(usedBytes)}
                            </p>
                            <p className="text-[11px] text-[#5a655e] mt-0.5">
                              {usedPct}% of allocated space
                            </p>
                          </div>
                          <div className="p-4 rounded-2xl bg-[#f8f8f6] border border-[#e5e7e2]">
                            <p className="text-xs text-[#5a655e]">
                              Remaining (Free)
                            </p>
                            <p className="text-xl font-semibold text-[#046638] mt-1">
                              {formatBytes(remainingBytes)}
                            </p>
                            <p className="text-[11px] text-[#5a655e] mt-0.5">
                              Available for new mail &amp; files
                            </p>
                          </div>
                          <div className="p-4 rounded-2xl bg-[#f8f8f6] border border-[#e5e7e2]">
                            <p className="text-xs text-[#5a655e]">
                              Total Allocated
                            </p>
                            <p className="text-xl font-semibold text-[#181c1a] mt-1">
                              {(profile.quotaMb / 1024).toFixed(1)} GB
                            </p>
                            <p className="text-[11px] text-[#5a655e] mt-0.5">
                              {storageBreakdown
                                ? `${storageBreakdown.totalMessages} emails scanned`
                                : `${profile.quotaMb} MB limit`}
                            </p>
                          </div>
                        </div>

                        {/* Stacked Bar */}
                        <div className="space-y-1.5">
                          <div className="w-full h-3 rounded-full bg-[#f2f3ef] overflow-hidden flex">
                            {categoryRows.map((c) => {
                              const pct =
                                quotaBytes > 0
                                  ? (c.stats.bytes / quotaBytes) * 100
                                  : 0;
                              if (pct <= 0) return null;
                              return (
                                <div
                                  key={c.key}
                                  title={`${c.label}: ${formatBytes(c.stats.bytes)}`}
                                  style={{
                                    width: `${Math.max(pct, 1)}%`,
                                    backgroundColor: c.color,
                                  }}
                                  className="h-full transition-all"
                                />
                              );
                            })}
                          </div>
                          <div className="flex flex-wrap items-center gap-3 text-[11px] text-[#5a655e]">
                            {categoryRows.map((c) => (
                              <span
                                key={c.key}
                                className="inline-flex items-center gap-1.5"
                              >
                                <span
                                  className="w-2 h-2 rounded-full"
                                  style={{ backgroundColor: c.color }}
                                />
                                {c.label}
                              </span>
                            ))}
                          </div>
                        </div>

                        {/* By Data Type */}
                        <div className="space-y-2.5 pt-2 border-t border-[#f2f3ef]">
                          <div className="flex items-center justify-between">
                            <h3 className="text-xs font-semibold text-[#181c1a] uppercase tracking-wider">
                              Storage by Data Type
                            </h3>
                            <span className="text-[11px] text-[#5a655e]">
                              Click any category to open
                            </span>
                          </div>
                          <div className="divide-y divide-[#f2f3ef]">
                            {categoryRows.map((c) => {
                              const Icon = c.icon;
                              const sharePct =
                                usedBytes > 0
                                  ? Math.round((c.stats.bytes / usedBytes) * 100)
                                  : 0;
                              return (
                                <button
                                  key={c.key}
                                  type="button"
                                  onClick={() => {
                                    setSelectedCategory(c.key);
                                    setStorageSearch("");
                                    setStorageFolderFilter("all");
                                  }}
                                  className="w-full py-3 px-2 rounded-2xl hover:bg-[#f8f8f6] flex items-center justify-between gap-3 text-left transition-colors cursor-pointer"
                                >
                                  <div className="flex items-center gap-3 min-w-0">
                                    <div
                                      className="w-9 h-9 rounded-xl flex items-center justify-center shrink-0"
                                      style={{
                                        backgroundColor: `${c.color}15`,
                                        color: c.color,
                                      }}
                                    >
                                      <Icon className="w-4 h-4" />
                                    </div>
                                    <div className="min-w-0">
                                      <p className="text-xs font-semibold text-[#181c1a] truncate">
                                        {c.label}
                                      </p>
                                      <p className="text-[11px] text-[#5a655e] truncate">
                                        {c.sub} · {c.stats.count} items
                                      </p>
                                    </div>
                                  </div>
                                  <div className="flex items-center gap-2.5 shrink-0">
                                    <div className="text-right">
                                      <p className="text-xs font-semibold text-[#181c1a]">
                                        {formatBytes(c.stats.bytes)}
                                      </p>
                                      <p className="text-[11px] text-[#5a655e]">
                                        {sharePct}% of used
                                      </p>
                                    </div>
                                    <ChevronRight className="w-4 h-4 text-[#5a655e]" />
                                  </div>
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      </div>

                      {/* Folder Breakdown */}
                      <div className="bg-white rounded-3xl border border-[#e5e7e2] p-6 space-y-3">
                        <div className="flex items-center gap-2 text-xs font-semibold text-[#181c1a]">
                          <FolderOpen className="w-4 h-4 text-[#046638]" />
                          <span>Storage by Folder</span>
                        </div>
                        {storageLoading && !storageBreakdown ? (
                          <p className="text-xs text-[#5a655e]">
                            Scanning mailbox folders...
                          </p>
                        ) : storageBreakdown &&
                          storageBreakdown.folders.length > 0 ? (
                          <div className="divide-y divide-[#f2f3ef] text-xs">
                            {storageBreakdown.folders.map((f) => (
                              <div
                                key={f.path}
                                className="py-2.5 flex items-center justify-between gap-3"
                              >
                                <div className="min-w-0">
                                  <p className="font-medium text-[#181c1a] truncate">
                                    {f.name}
                                  </p>
                                  <p className="text-[11px] text-[#5a655e]">
                                    {f.messages} messages
                                  </p>
                                </div>
                                <span className="font-semibold text-[#181c1a] shrink-0">
                                  {formatBytes(f.bytes)}
                                </span>
                              </div>
                            ))}
                          </div>
                        ) : (
                          <p className="text-xs text-[#5a655e]">
                            No folder data available yet.
                          </p>
                        )}
                      </div>
                    </>
                  );
                })()}
              </motion.div>
            )}
          </AnimatePresence>
        </main>
      </div>
    </div>
  );
}
