"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { AnimatePresence, motion } from "framer-motion";
import {
  Globe,
  UserPlus,
  CheckCircle2,
  XCircle,
  RefreshCw,
  ArrowLeft,
  ShieldCheck,
  AlertOctagon,
  Eye,
  EyeOff,
  Trash2,
  LayoutDashboard,
  Users,
  KeyRound,
  Building2,
} from "lucide-react";
import BrandLogo from "./ui/BrandLogo";
import Tooltip from "./ui/Tooltip";
import {
  hoverScaleProps,
  paneVariants,
  springTransition,
} from "../../lib/motion";

export type OwnerTab = "dashboard" | "users" | "dns" | "reports";

interface OwnerDomain {
  id: number;
  name: string;
  is_verified: boolean;
  created_at: string;
}

interface OwnerUserRow {
  id: number;
  email: string;
  display_name: string | null;
  quota_mb: number;
  is_active: boolean;
  role: string;
  created_at: string;
}

interface OwnerReportRow {
  id: number;
  report_type: string;
  reported_sender: string;
  reporter_email: string;
  subject: string | null;
  snippet: string | null;
  created_at: string;
}

interface DnsResult {
  domain: string;
  mx: { valid: boolean; records: string[] };
  spf: { valid: boolean; record: string | null };
  dmarc: { valid: boolean; record: string | null };
  dkim: { valid: boolean; selector: string; record: string | null };
}

const OWNER_TABS: {
  id: OwnerTab;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}[] = [
  { id: "dashboard", label: "Dashboard", icon: LayoutDashboard },
  { id: "users", label: "Team Mailboxes", icon: Users },
  { id: "dns", label: "Domain & DNS", icon: Globe },
  { id: "reports", label: "Domain Reports", icon: AlertOctagon },
];

export default function OwnerWorkspace() {
  const router = useRouter();
  const params = useParams<{ tab?: string }>();
  const activeTab: OwnerTab = OWNER_TABS.some((t) => t.id === params?.tab)
    ? (params.tab as OwnerTab)
    : "dashboard";

  const [authChecking, setAuthChecking] = useState(true);
  const [authorized, setAuthorized] = useState(false);
  const [ownerEmail, setOwnerEmail] = useState("");
  const [domainName, setDomainName] = useState("");
  const [domainInfo, setDomainInfo] = useState<OwnerDomain | null>(null);
  const [users, setUsers] = useState<OwnerUserRow[]>([]);
  const [reports, setReports] = useState<OwnerReportRow[]>([]);
  const [dnsResult, setDnsResult] = useState<DnsResult | null>(null);

  const [newUsername, setNewUsername] = useState("");
  const [newDisplayName, setNewDisplayName] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [showNewPass, setShowNewPass] = useState(false);

  const [resetUser, setResetUser] = useState<OwnerUserRow | null>(null);
  const [resetPassword, setResetPassword] = useState("");
  const [showResetPass, setShowResetPass] = useState(false);

  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{
    type: "ok" | "err";
    text: string;
  } | null>(null);

  const loadOwnerData = useCallback(async () => {
    setBusy(true);
    try {
      const sessionRes = await fetch("/api/auth/session");
      const sessionData = sessionRes.ok ? await sessionRes.json() : null;
      const role = sessionData?.user?.role;

      if (!sessionData?.authenticated || (role !== "owner" && role !== "admin")) {
        setAuthorized(false);
        setAuthChecking(false);
        setBusy(false);
        return;
      }

      setAuthorized(true);
      setOwnerEmail(sessionData.user.email || "");
      setAuthChecking(false);

      const res = await fetch("/api/owner/overview");
      const data = await res.json();
      if (res.ok && data?.ok) {
        setDomainName(data.domainName || "");
        setDomainInfo(data.domain || null);
        setUsers(Array.isArray(data.users) ? data.users : []);
        setReports(Array.isArray(data.reports) ? data.reports : []);
      } else {
        setNotice({
          type: "err",
          text: data?.error || "Failed to load owner workspace.",
        });
      }
    } catch {
      setNotice({ type: "err", text: "Network error loading owner panel." });
    } finally {
      setAuthChecking(false);
      setBusy(false);
    }
  }, []);

  useEffect(() => {
    const t = setTimeout(() => {
      void loadOwnerData();
    }, 0);
    return () => clearTimeout(t);
  }, [loadOwnerData]);

  const handleVerifyDns = async () => {
    setBusy(true);
    setNotice(null);
    try {
      const res = await fetch("/api/owner/overview", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({}),
      });
      const data = await res.json();
      if (res.ok && data?.ok) {
        setDnsResult(data.dns);
        setDomainInfo((prev) =>
          prev ? { ...prev, is_verified: Boolean(data.verified) } : prev
        );
        setNotice({
          type: data.verified ? "ok" : "err",
          text: data.verified
            ? `DNS verified for ${domainName}!`
            : `Some DNS records for ${domainName} are still propagating.`,
        });
      } else {
        setNotice({ type: "err", text: data?.error || "DNS check failed." });
      }
    } finally {
      setBusy(false);
    }
  };

  const handleCreateMailbox = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newUsername.trim() || newPassword.length < 6) return;
    setBusy(true);
    setNotice(null);
    try {
      const res = await fetch("/api/owner/users", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          localPart: newUsername.trim(),
          displayName: newDisplayName.trim(),
          password: newPassword,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data?.ok) {
        setNotice({
          type: "err",
          text: data?.error || "Failed to create mailbox.",
        });
      } else {
        setUsers((prev) => [data.user, ...prev]);
        setNewUsername("");
        setNewDisplayName("");
        setNewPassword("");
        setNotice({
          type: "ok",
          text: `Created mailbox ${data.user.email} live!`,
        });
      }
    } finally {
      setBusy(false);
    }
  };

  const handleResetPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!resetUser || resetPassword.length < 6) return;
    setBusy(true);
    setNotice(null);
    try {
      const res = await fetch("/api/owner/users", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          id: resetUser.id,
          newPassword: resetPassword,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data?.ok) {
        setNotice({
          type: "err",
          text: data?.error || "Failed to reset password.",
        });
      } else {
        setNotice({
          type: "ok",
          text: `Password updated for ${resetUser.email}.`,
        });
        setResetUser(null);
        setResetPassword("");
      }
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteMailbox = async (u: OwnerUserRow) => {
    setBusy(true);
    setNotice(null);
    try {
      const res = await fetch("/api/owner/users", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: u.id }),
      });
      const data = await res.json();
      if (!res.ok || !data?.ok) {
        setNotice({
          type: "err",
          text: data?.error || "Failed to delete mailbox.",
        });
      } else {
        setUsers((prev) => prev.filter((item) => item.id !== u.id));
        setNotice({ type: "ok", text: `Removed mailbox ${u.email}.` });
      }
    } finally {
      setBusy(false);
    }
  };

  if (authChecking) {
    return (
      <div className="min-h-screen bg-[#f8f8f6] flex items-center justify-center p-6">
        <div className="w-72 h-24 rounded-3xl bg-white border border-[#e5e7e2] animate-pulse" />
      </div>
    );
  }

  if (!authorized) {
    return (
      <div className="min-h-screen bg-[#f8f8f6] flex items-center justify-center p-6">
        <div className="max-w-md w-full bg-white rounded-3xl border border-[#e5e7e2] shadow-lg p-7 text-center space-y-4">
          <div className="w-12 h-12 rounded-2xl bg-[#4a007e]/10 text-[#4a007e] flex items-center justify-center mx-auto">
            <ShieldCheck className="w-6 h-6" />
          </div>
          <h1 className="text-lg font-semibold text-[#181c1a]">
            Owner Access Required
          </h1>
          <p className="text-xs text-[#5a655e] leading-relaxed">
            This Owner Panel is restricted to authorized business domain owners.
            Please sign in with your domain owner account or return to webmail.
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
              className="px-4 py-2 rounded-full bg-[#003298] text-white text-xs font-medium hover:bg-[#4a007e] transition-colors"
            >
              Sign in
            </Link>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#f8f8f6] flex flex-col">
      {/* Top Header */}
      <header className="h-16 px-4 sm:px-6 bg-white/90 backdrop-blur-md border-b border-[#e5e7e2] flex items-center justify-between sticky top-0 z-30">
        <div className="flex items-center gap-3">
          <BrandLogo size="sm" />
          <div className="hidden sm:block pl-2 border-l border-[#e5e7e2]">
            <p className="text-xs font-semibold text-[#181c1a]">Owner Panel</p>
            <p className="text-[11px] text-[#5a655e]">Team Mailboxes &amp; DNS</p>
          </div>
          {domainName && (
            <span className="hidden sm:inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold bg-[#003298]/8 text-[#003298] border border-[#003298]/15">
              <Building2 className="w-3.5 h-3.5" />
              {domainName}
            </span>
          )}
        </div>

        <div className="flex items-center gap-2">
          <Tooltip content="Refresh owner data" side="bottom">
            <motion.button
              {...hoverScaleProps}
              onClick={() => void loadOwnerData()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-medium border border-[#e5e7e2] bg-white hover:bg-[#f2f3ef] text-[#181c1a] cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${busy ? "animate-spin" : ""}`} />
              <span className="hidden sm:inline">Refresh</span>
            </motion.button>
          </Tooltip>
          <Link
            href="/inbox"
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-xs font-medium bg-[#003298] text-white hover:bg-[#4a007e] transition-colors"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Open Webmail</span>
          </Link>
        </div>
      </header>

      <div className="flex-1 flex flex-col md:flex-row max-w-6xl w-full mx-auto p-4 sm:p-6 gap-5">
        {/* Sidebar Navigation */}
        <aside className="w-full md:w-60 shrink-0">
          <div className="bg-white rounded-3xl border border-[#e5e7e2] p-3 space-y-1 shadow-xs">
            <div className="px-3 py-2 mb-1 border-b border-[#f2f3ef]">
              <p className="text-[11px] font-semibold text-[#5a655e] uppercase tracking-wider">
                Domain Owner
              </p>
              <p className="text-xs font-medium text-[#181c1a] truncate mt-0.5">
                {ownerEmail}
              </p>
            </div>
            {OWNER_TABS.map((tab) => {
              const Icon = tab.icon;
              const active = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => router.push(`/owner/${tab.id}`)}
                  className={`relative w-full px-3.5 py-2.5 rounded-2xl flex items-center justify-between text-[13px] font-medium cursor-pointer transition-colors ${
                    active
                      ? "text-[#003298] font-semibold"
                      : "text-[#181c1a]/80 hover:bg-[#f8f8f6]"
                  }`}
                >
                  {active && (
                    <motion.span
                      layoutId="owner-active-tab"
                      transition={springTransition}
                      className="absolute inset-0 rounded-2xl bg-[#003298]/10"
                    />
                  )}
                  <span className="relative z-10 flex items-center gap-2.5">
                    <Icon className="w-4 h-4" />
                    <span>{tab.label}</span>
                  </span>
                  {tab.id === "users" && (
                    <span className="relative z-10 text-[11px] px-2 py-0.5 rounded-full bg-[#046638]/10 text-[#046638] font-semibold">
                      {users.length}
                    </span>
                  )}
                  {tab.id === "reports" && reports.length > 0 && (
                    <span className="relative z-10 text-[11px] px-2 py-0.5 rounded-full bg-[#4a007e]/10 text-[#4a007e] font-semibold">
                      {reports.length}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </aside>

        {/* Main Content */}
        <main className="flex-1 min-w-0 space-y-4">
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
            {activeTab === "dashboard" && (
              <motion.div
                key="dashboard"
                variants={paneVariants}
                initial="initial"
                animate="animate"
                exit="exit"
                className="space-y-4"
              >
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                  <div className="bg-white rounded-3xl border border-[#e5e7e2] p-5">
                    <p className="text-xs text-[#5a655e]">Your Domain</p>
                    <p className="text-lg font-semibold text-[#181c1a] mt-1 truncate">
                      {domainName || "—"}
                    </p>
                    <p className="text-[11px] mt-2 inline-flex items-center gap-1 font-medium text-[#046638]">
                      {domainInfo?.is_verified ? (
                        <>
                          <CheckCircle2 className="w-3.5 h-3.5" /> DNS Verified
                        </>
                      ) : (
                        <>
                          <XCircle className="w-3.5 h-3.5 text-[#4a007e]" />{" "}
                          <span className="text-[#4a007e]">Pending DNS Check</span>
                        </>
                      )}
                    </p>
                  </div>

                  <div className="bg-white rounded-3xl border border-[#e5e7e2] p-5">
                    <p className="text-xs text-[#5a655e]">Team Mailboxes</p>
                    <p className="text-2xl font-semibold text-[#003298] mt-1">
                      {users.length}
                    </p>
                    <button
                      type="button"
                      onClick={() => router.push("/owner/users")}
                      className="text-[11px] text-[#003298] font-medium mt-2 hover:underline cursor-pointer"
                    >
                      Manage mailboxes →
                    </button>
                  </div>

                  <div className="bg-white rounded-3xl border border-[#e5e7e2] p-5">
                    <p className="text-xs text-[#5a655e]">Domain Reports</p>
                    <p className="text-2xl font-semibold text-[#4a007e] mt-1">
                      {reports.length}
                    </p>
                    <button
                      type="button"
                      onClick={() => router.push("/owner/reports")}
                      className="text-[11px] text-[#4a007e] font-medium mt-2 hover:underline cursor-pointer"
                    >
                      View reports →
                    </button>
                  </div>
                </div>
              </motion.div>
            )}

            {activeTab === "users" && (
              <motion.div
                key="users"
                variants={paneVariants}
                initial="initial"
                animate="animate"
                exit="exit"
                className="space-y-4"
              >
                <div className="bg-white rounded-3xl border border-[#e5e7e2] p-5 sm:p-6 space-y-4">
                  <div className="flex items-center gap-2">
                    <UserPlus className="w-4 h-4 text-[#003298]" />
                    <h2 className="text-sm font-semibold text-[#181c1a]">
                      Create Team Mailbox (@{domainName})
                    </h2>
                  </div>

                  <form
                    onSubmit={handleCreateMailbox}
                    className="grid grid-cols-1 sm:grid-cols-3 gap-3"
                  >
                    <div className="flex items-center rounded-xl border border-[#e5e7e2] bg-[#f8f8f6] px-3 focus-within:border-[#003298] focus-within:bg-white">
                      <input
                        type="text"
                        required
                        value={newUsername}
                        onChange={(e) => setNewUsername(e.target.value)}
                        placeholder="sales"
                        className="w-full py-2.5 text-xs bg-transparent focus:outline-none text-[#181c1a]"
                      />
                      <span className="text-[11px] text-[#5a655e] shrink-0">
                        @{domainName}
                      </span>
                    </div>

                    <input
                      type="text"
                      value={newDisplayName}
                      onChange={(e) => setNewDisplayName(e.target.value)}
                      placeholder="Display name (e.g. Sales Team)"
                      className="px-3.5 py-2.5 text-xs rounded-xl border border-[#e5e7e2] bg-[#f8f8f6] focus:border-[#003298] focus:bg-white focus:outline-none"
                    />

                    <div className="relative flex items-center">
                      <input
                        type={showNewPass ? "text" : "password"}
                        required
                        minLength={6}
                        value={newPassword}
                        onChange={(e) => setNewPassword(e.target.value)}
                        placeholder="Password (min 6 chars)"
                        className="w-full px-3.5 py-2.5 pr-9 text-xs rounded-xl border border-[#e5e7e2] bg-[#f8f8f6] focus:border-[#003298] focus:bg-white focus:outline-none"
                      />
                      <button
                        type="button"
                        onClick={() => setShowNewPass((v) => !v)}
                        className="absolute right-2.5 text-[#5a655e] hover:text-[#181c1a] cursor-pointer"
                      >
                        {showNewPass ? (
                          <EyeOff className="w-3.5 h-3.5" />
                        ) : (
                          <Eye className="w-3.5 h-3.5" />
                        )}
                      </button>
                    </div>

                    <div className="sm:col-span-3 flex justify-end">
                      <button
                        type="submit"
                        disabled={busy}
                        className="px-5 py-2 rounded-full bg-[#003298] hover:bg-[#4a007e] disabled:opacity-50 text-white text-xs font-medium cursor-pointer transition-colors"
                      >
                        Create Mailbox
                      </button>
                    </div>
                  </form>
                </div>

                <div className="bg-white rounded-3xl border border-[#e5e7e2] p-5 sm:p-6 space-y-3">
                  <h3 className="text-sm font-semibold text-[#181c1a]">
                    Active Mailboxes ({users.length})
                  </h3>
                  {users.length === 0 ? (
                    <p className="text-xs text-[#5a655e] py-4">
                      No mailboxes found under {domainName}.
                    </p>
                  ) : (
                    <div className="divide-y divide-[#f2f3ef]">
                      {users.map((u) => (
                        <div
                          key={u.id}
                          className="py-3 flex flex-wrap items-center justify-between gap-3"
                        >
                          <div className="min-w-0">
                            <div className="flex items-center gap-2">
                              <span className="text-xs font-semibold text-[#181c1a] truncate">
                                {u.email}
                              </span>
                              <span
                                className={`text-[10px] px-2 py-0.5 rounded-full font-semibold uppercase ${
                                  u.role === "owner"
                                    ? "bg-[#4a007e]/10 text-[#4a007e]"
                                    : "bg-[#046638]/10 text-[#046638]"
                                }`}
                              >
                                {u.role}
                              </span>
                            </div>
                            <p className="text-[11px] text-[#5a655e]">
                              {u.display_name || "No display name"} · Quota:{" "}
                              {u.quota_mb} MB
                            </p>
                          </div>

                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => {
                                setResetUser(u);
                                setResetPassword("");
                              }}
                              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full border border-[#e5e7e2] text-[11px] font-medium text-[#003298] hover:bg-[#f2f3ef] cursor-pointer"
                            >
                              <KeyRound className="w-3 h-3" />
                              Reset Password
                            </button>
                            {u.email.toLowerCase() !==
                              ownerEmail.toLowerCase() && (
                              <button
                                type="button"
                                onClick={() => void handleDeleteMailbox(u)}
                                className="p-1.5 rounded-full hover:bg-[#4a007e]/10 text-[#4a007e] cursor-pointer"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </motion.div>
            )}

            {activeTab === "dns" && (
              <motion.div
                key="dns"
                variants={paneVariants}
                initial="initial"
                animate="animate"
                exit="exit"
                className="bg-white rounded-3xl border border-[#e5e7e2] p-5 sm:p-6 space-y-4"
              >
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <h2 className="text-sm font-semibold text-[#181c1a]">
                      Domain & Live DNS Status
                    </h2>
                    <p className="text-xs text-[#5a655e]">
                      Managed domain: <strong>{domainName}</strong>
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleVerifyDns()}
                    disabled={busy}
                    className="px-4 py-2 rounded-full bg-[#003298] hover:bg-[#4a007e] text-white text-xs font-medium cursor-pointer transition-colors"
                  >
                    Verify Live DNS
                  </button>
                </div>

                {dnsResult && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 text-xs">
                    <div className="p-3.5 rounded-2xl bg-[#f8f8f6] border border-[#e5e7e2]">
                      <p className="font-semibold text-[#181c1a]">
                        MX Record:{" "}
                        <span
                          className={
                            dnsResult.mx.valid
                              ? "text-[#046638]"
                              : "text-[#4a007e]"
                          }
                        >
                          {dnsResult.mx.valid ? "Valid" : "Missing"}
                        </span>
                      </p>
                      <p className="text-[11px] text-[#5a655e] mt-1 break-all">
                        {dnsResult.mx.records.join(", ") || "None"}
                      </p>
                    </div>
                    <div className="p-3.5 rounded-2xl bg-[#f8f8f6] border border-[#e5e7e2]">
                      <p className="font-semibold text-[#181c1a]">
                        SPF Record:{" "}
                        <span
                          className={
                            dnsResult.spf.valid
                              ? "text-[#046638]"
                              : "text-[#4a007e]"
                          }
                        >
                          {dnsResult.spf.valid ? "Valid" : "Missing"}
                        </span>
                      </p>
                      <p className="text-[11px] text-[#5a655e] mt-1 break-all">
                        {dnsResult.spf.record || "None"}
                      </p>
                    </div>
                    <div className="p-3.5 rounded-2xl bg-[#f8f8f6] border border-[#e5e7e2]">
                      <p className="font-semibold text-[#181c1a]">
                        DMARC Record:{" "}
                        <span
                          className={
                            dnsResult.dmarc.valid
                              ? "text-[#046638]"
                              : "text-[#4a007e]"
                          }
                        >
                          {dnsResult.dmarc.valid ? "Valid" : "Missing"}
                        </span>
                      </p>
                      <p className="text-[11px] text-[#5a655e] mt-1 break-all">
                        {dnsResult.dmarc.record || "None"}
                      </p>
                    </div>
                    <div className="p-3.5 rounded-2xl bg-[#f8f8f6] border border-[#e5e7e2]">
                      <p className="font-semibold text-[#181c1a]">
                        DKIM Record:{" "}
                        <span
                          className={
                            dnsResult.dkim.valid
                              ? "text-[#046638]"
                              : "text-[#5a655e]"
                          }
                        >
                          {dnsResult.dkim.valid ? "Valid" : "Custom selector"}
                        </span>
                      </p>
                      <p className="text-[11px] text-[#5a655e] mt-1 break-all">
                        {dnsResult.dkim.record || "Configured via Stalwart selector"}
                      </p>
                    </div>
                  </div>
                )}
              </motion.div>
            )}

            {activeTab === "reports" && (
              <motion.div
                key="reports"
                variants={paneVariants}
                initial="initial"
                animate="animate"
                exit="exit"
                className="bg-white rounded-3xl border border-[#e5e7e2] p-5 sm:p-6 space-y-3"
              >
                <h2 className="text-sm font-semibold text-[#181c1a]">
                  Spam & Phishing Reports ({domainName})
                </h2>
                {reports.length === 0 ? (
                  <p className="text-xs text-[#5a655e] py-6 text-center">
                    No spam or phishing reports recorded for {domainName}.
                  </p>
                ) : (
                  <div className="divide-y divide-[#f2f3ef]">
                    {reports.map((r) => (
                      <div key={r.id} className="py-3 space-y-1">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-semibold text-[#181c1a]">
                            {r.subject || "(No subject)"}
                          </span>
                          <span className="text-[10px] px-2 py-0.5 rounded-full bg-[#4a007e]/10 text-[#4a007e] font-semibold uppercase">
                            {r.report_type}
                          </span>
                        </div>
                        <p className="text-[11px] text-[#5a655e]">
                          Sender: {r.reported_sender} · Reported by:{" "}
                          {r.reporter_email}
                        </p>
                      </div>
                    ))}
                  </div>
                )}
              </motion.div>
            )}
          </AnimatePresence>
        </main>
      </div>

      {/* Reset Password Modal */}
      {resetUser && (
        <div className="fixed inset-0 z-50 bg-black/35 backdrop-blur-[2px] flex items-center justify-center p-4">
          <div className="w-full max-w-sm bg-white rounded-3xl shadow-2xl border border-[#e5e7e2] p-6 space-y-4">
            <h3 className="text-sm font-semibold text-[#181c1a]">
              Reset Password for {resetUser.email}
            </h3>
            <form onSubmit={handleResetPassword} className="space-y-3">
              <div className="relative flex items-center">
                <input
                  type={showResetPass ? "text" : "password"}
                  required
                  minLength={6}
                  value={resetPassword}
                  onChange={(e) => setResetPassword(e.target.value)}
                  placeholder="New password (min 6 chars)"
                  className="w-full px-3.5 py-2.5 pr-9 text-xs rounded-xl border border-[#e5e7e2] focus:border-[#003298] focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => setShowResetPass((v) => !v)}
                  className="absolute right-2.5 text-[#5a655e] cursor-pointer"
                >
                  {showResetPass ? (
                    <EyeOff className="w-3.5 h-3.5" />
                  ) : (
                    <Eye className="w-3.5 h-3.5" />
                  )}
                </button>
              </div>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setResetUser(null)}
                  className="px-4 py-2 rounded-full text-xs text-[#5a655e] hover:bg-[#f2f3ef] cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={busy}
                  className="px-4 py-2 rounded-full bg-[#003298] text-white text-xs font-medium hover:bg-[#4a007e] cursor-pointer"
                >
                  Update Password
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
