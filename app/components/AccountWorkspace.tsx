"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { AnimatePresence, motion } from "framer-motion";
import {
  ArrowLeft,
  Camera,
  CheckCircle2,
  Eye,
  EyeOff,
  HardDrive,
  Home,
  KeyRound,
  LogIn,
  ShieldCheck,
  Trash2,
  UserCheck,
  Users,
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
  const [notice, setNotice] = useState<{
    type: "ok" | "err";
    text: string;
  } | null>(null);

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

  useEffect(() => {
    const t = setTimeout(() => {
      void loadAccount();
    }, 0);
    return () => clearTimeout(t);
  }, [loadAccount]);

  const handleSaveDisplayName = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!displayNameInput.trim()) return;
    setSaving(true);
    setNotice(null);
    try {
      const res = await fetch("/api/account/profile", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ displayName: displayNameInput.trim() }),
      });
      const data = await res.json();
      if (!res.ok || !data?.ok) {
        throw new Error(data?.error || "Failed to update display name.");
      }
      setProfile((prev) =>
        prev ? { ...prev, displayName: data.displayName } : prev
      );
      window.dispatchEvent(new Event("onebox-profile-updated"));
      setNotice({ type: "ok", text: "Display name updated live." });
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
        body: JSON.stringify({ avatarUrl }),
      });
      const data = await res.json();
      if (!res.ok || !data?.ok) {
        throw new Error(data?.error || "Failed to upload profile photo.");
      }
      setProfile((prev) =>
        prev ? { ...prev, avatarUrl: data.avatarUrl } : prev
      );
      window.dispatchEvent(new Event("onebox-profile-updated"));
      setNotice({ type: "ok", text: "Profile photo updated." });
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
        body: JSON.stringify({ avatarUrl: null }),
      });
      const data = await res.json();
      if (!res.ok || !data?.ok) {
        throw new Error(data?.error || "Failed to remove profile photo.");
      }
      setProfile((prev) => (prev ? { ...prev, avatarUrl: null } : prev));
      window.dispatchEvent(new Event("onebox-profile-updated"));
      setNotice({ type: "ok", text: "Profile photo removed." });
    } catch (err) {
      setNotice({
        type: "err",
        text: err instanceof Error ? err.message : "Failed to remove photo.",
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
      <div className="min-h-screen bg-[#f8f8f6] flex items-center justify-center p-6">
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
    <div className="min-h-screen bg-[#f8f8f6] flex flex-col">
      {/* Top Header */}
      <header className="h-16 px-4 sm:px-6 bg-white/90 backdrop-blur-md border-b border-[#e5e7e2] flex items-center justify-between sticky top-0 z-30">
        <div className="flex items-center gap-3">
          <BrandLogo size="sm" />
          <div className="hidden sm:block pl-2 border-l border-[#e5e7e2]">
            <p className="text-xs font-semibold text-[#181c1a]">
              OneBox Account
            </p>
            <p className="text-[11px] text-[#5a655e] truncate max-w-[240px]">
              {profile.email}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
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
            className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-full text-xs font-medium bg-[#2a7de1] text-white hover:bg-[#4a007e] transition-colors"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Back to Mail</span>
          </Link>
        </div>
      </header>

      <div className="flex-1 flex flex-col md:flex-row max-w-5xl w-full mx-auto p-4 sm:p-6 gap-6">
        {/* Left Navigation */}
        <aside className="w-full md:w-64 shrink-0">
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
          </div>
        </aside>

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
              className={`px-4 py-3 rounded-2xl text-xs font-medium border ${
                notice.type === "ok"
                  ? "bg-[#046638]/10 border-[#046638]/25 text-[#046638]"
                  : "bg-[#4a007e]/10 border-[#4a007e]/25 text-[#4a007e]"
              }`}
            >
              {notice.text}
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
                        className="w-full h-full rounded-full object-cover bg-white"
                      />
                    ) : (
                      <div className="w-full h-full rounded-full bg-[#2a7de1] text-white flex items-center justify-center text-xl font-semibold">
                        {(profile.displayName[0] || profile.email[0] || "O").toUpperCase()}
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
                  <div className="flex items-center gap-2 text-xs font-semibold text-[#181c1a]">
                    <Users className="w-4 h-4 text-[#4a007e]" />
                    <span>Signed-in Browser Accounts ({linkedAccounts.length})</span>
                  </div>
                  <div className="divide-y divide-[#f2f3ef] text-xs">
                    {linkedAccounts.map((acc) => (
                      <div
                        key={acc.email}
                        className="py-2.5 flex items-center justify-between"
                      >
                        <span className="font-medium text-[#181c1a]">
                          {acc.email}
                        </span>
                        <span className="px-2.5 py-0.5 rounded-full text-[10px] font-semibold bg-[#f2f3ef] text-[#5a655e] capitalize">
                          {acc.email.toLowerCase() ===
                          profile.email.toLowerCase()
                            ? `Active (${acc.role})`
                            : acc.role}
                        </span>
                      </div>
                    ))}
                  </div>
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
                className="bg-white rounded-3xl border border-[#e5e7e2] p-6 space-y-4"
              >
                <div className="flex items-center gap-2.5">
                  <HardDrive className="w-5 h-5 text-[#046638]" />
                  <div>
                    <h2 className="text-base font-semibold text-[#181c1a]">
                      Account storage &amp; workspace
                    </h2>
                    <p className="text-xs text-[#5a655e]">
                      Allocated mailbox quota and live workspace items.
                    </p>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-1">
                  <div className="p-4 rounded-2xl bg-[#f8f8f6] border border-[#e5e7e2]">
                    <p className="text-xs text-[#5a655e]">Mailbox Quota</p>
                    <p className="text-xl font-semibold text-[#2a7de1] mt-1">
                      {(profile.quotaMb / 1024).toFixed(1)} GB
                    </p>
                    <p className="text-[11px] text-[#5a655e] mt-0.5">
                      {profile.quotaMb} MB allocated
                    </p>
                  </div>
                  <div className="p-4 rounded-2xl bg-[#f8f8f6] border border-[#e5e7e2]">
                    <p className="text-xs text-[#5a655e]">Custom Labels</p>
                    <p className="text-xl font-semibold text-[#046638] mt-1">
                      {profile.labelsCount}
                    </p>
                    <p className="text-[11px] text-[#5a655e] mt-0.5">
                      Synced in PostgreSQL
                    </p>
                  </div>
                  <div className="p-4 rounded-2xl bg-[#f8f8f6] border border-[#e5e7e2]">
                    <p className="text-xs text-[#5a655e]">Scheduled Mails</p>
                    <p className="text-xl font-semibold text-[#4a007e] mt-1">
                      {profile.scheduledCount}
                    </p>
                    <p className="text-[11px] text-[#5a655e] mt-0.5">
                      Pending send queue
                    </p>
                  </div>
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </main>
      </div>
    </div>
  );
}
