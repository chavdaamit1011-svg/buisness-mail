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
  Copy,
  Check,
} from "lucide-react";
import BrandLogo from "./ui/BrandLogo";
import CustomSelect from "./ui/CustomSelect";
import OneBoxLoader from "./ui/OneBoxLoader";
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
  storage_limit_mb?: number;
  max_users?: number;
  mailbox_count?: number;
  allocated_quota_mb?: number;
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
  reported_by: string;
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
  const [isSuperOwner, setIsSuperOwner] = useState(false);
  const [ownerEmail, setOwnerEmail] = useState("");
  const [domains, setDomains] = useState<OwnerDomain[]>([]);
  const [newDomain, setNewDomain] = useState("");
  const [newDomainStorageGb, setNewDomainStorageGb] = useState("10");
  const [newDomainMaxUsers, setNewDomainMaxUsers] = useState("10");
  const [editingStorage, setEditingStorage] = useState<{
    id: number;
    name: string;
    gb: string;
    maxUsers: string;
  } | null>(null);
  const [verifyingDomain, setVerifyingDomain] = useState<string | null>(null);
  const [dnsGuideDomain, setDnsGuideDomain] = useState<string | null>(null);
  const [expandedEmailsDomain, setExpandedEmailsDomain] = useState<string | null>(null);
  const [hoveredPie, setHoveredPie] = useState<{
    id: number;
    x: number;
    y: number;
  } | null>(null);
  const [hoveredBar, setHoveredBar] = useState<{
    id: number;
    metric: "emails" | "storage";
    x: number;
    y: number;
  } | null>(null);
  const [copiedDnsDomain, setCopiedDnsDomain] = useState<string | null>(null);
  const [smtpHost, setSmtpHost] = useState("mail.kalpitevolution.in");
  const [users, setUsers] = useState<OwnerUserRow[]>([]);
  const [reports, setReports] = useState<OwnerReportRow[]>([]);
  const [dnsResult, setDnsResult] = useState<DnsResult | null>(null);

  const [newEmail, setNewEmail] = useState("");
  const [newDisplayName, setNewDisplayName] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [newQuotaGb, setNewQuotaGb] = useState("1");
  const [newRole, setNewRole] = useState<"user" | "admin" | "owner">("user");
  const [showNewPass, setShowNewPass] = useState(false);

  const [editingUserQuota, setEditingUserQuota] = useState<{
    id: number;
    email: string;
    gb: string;
  } | null>(null);

  const [resetUser, setResetUser] = useState<OwnerUserRow | null>(null);
  const [confirmDeleteUser, setConfirmDeleteUser] = useState<OwnerUserRow | null>(null);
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
      const canOwner = Boolean(sessionData?.user?.canAccessOwner);

      if (!sessionData?.authenticated || !canOwner) {
        setAuthorized(false);
        setAuthChecking(false);
        setBusy(false);
        return;
      }

      setAuthorized(true);
      setIsSuperOwner(Boolean(sessionData?.user?.isSuperOwner));
      setOwnerEmail(sessionData.user.email || "");
      setAuthChecking(false);

      const [hRes, dRes, uRes, rRes] = await Promise.all([
        fetch("/api/health"),
        fetch("/api/domains"),
        fetch("/api/users"),
        fetch("/api/admin/reports"),
      ]);

      if (hRes.ok) {
        const h = await hRes.json();
        if (h?.services?.smtpHost && h.services.smtpHost !== "localhost") {
          setSmtpHost(h.services.smtpHost);
        }
      }
      if (dRes.ok) {
        const dData = await dRes.json();
        setDomains(Array.isArray(dData.domains) ? dData.domains : []);
      }
      if (uRes.ok) {
        const uData = await uRes.json();
        setUsers(Array.isArray(uData.users) ? uData.users : []);
      }
      if (rRes.ok) {
        const rData = await rRes.json();
        const mappedReports: OwnerReportRow[] = Array.isArray(rData.reports)
          ? rData.reports.map(
              (r: {
                id: string | number;
                type?: string;
                sender?: string;
                recipient?: string;
                subject?: string;
                snippet?: string;
                timestamp?: string;
              }) => ({
                id: typeof r.id === "number" ? r.id : Math.random(),
                report_type: r.type || "spam",
                reported_sender: r.sender || "",
                reported_by: r.recipient || "",
                subject: r.subject || null,
                snippet: r.snippet || null,
                created_at: r.timestamp || "",
              })
            )
          : [];
        setReports(mappedReports);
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

  const handleAddDomain = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newDomain.trim()) return;
    setBusy(true);
    setNotice(null);
    try {
      const storageLimitMb = Math.max(1, Number(newDomainStorageGb || 10)) * 1024;
      const maxUsers = Math.max(1, Math.round(Number(newDomainMaxUsers || 10)));
      const res = await fetch("/api/domains", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: newDomain.trim(), storageLimitMb, maxUsers }),
      });
      const data = await res.json();
      if (!res.ok || !data?.ok) {
        setNotice({ type: "err", text: data?.error || "Failed to add domain." });
      } else {
        setNewDomain("");
        setNewDomainStorageGb("10");
        setNewDomainMaxUsers("10");
        setNotice({
          type: "ok",
          text: data.stalwartSynced
            ? `Domain '${data.domain.name}' added (${Math.round(storageLimitMb / 1024)} GB, max ${maxUsers} emails) & synced to Stalwart.`
            : `Domain '${data.domain.name}' added (${Math.round(storageLimitMb / 1024)} GB, max ${maxUsers} emails) to PostgreSQL.`,
        });
        await loadOwnerData();
      }
    } finally {
      setBusy(false);
    }
  };

  const handleSaveDomainStorage = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingStorage) return;
    const gb = Math.max(1, Number(editingStorage.gb || 10));
    const storageLimitMb = gb * 1024;
    const maxUsers = Math.max(1, Math.round(Number(editingStorage.maxUsers || 10)));
    setBusy(true);
    setNotice(null);
    try {
      const res = await fetch("/api/domains", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ domainId: editingStorage.id, storageLimitMb, maxUsers }),
      });
      const data = await res.json();
      if (!res.ok || !data?.ok) {
        setNotice({
          type: "err",
          text: data?.error || "Failed to update domain limits.",
        });
      } else {
        setDomains((prev) =>
          prev.map((d) =>
            d.id === editingStorage.id
              ? { ...d, storage_limit_mb: storageLimitMb, max_users: maxUsers }
              : d
          )
        );
        setNotice({
          type: "ok",
          text: `Limits for ${editingStorage.name} updated (${gb} GB, max ${maxUsers} emails).`,
        });
        setEditingStorage(null);
      }
    } finally {
      setBusy(false);
    }
  };

  const handleVerifyDns = async (targetDomain: string) => {
    setVerifyingDomain(targetDomain);
    setNotice(null);
    try {
      const res = await fetch("/api/domains/verify", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ domain: targetDomain }),
      });
      const data = await res.json();
      if (res.ok && data?.ok) {
        setDnsResult(data.dns);
        setDomains((prev) =>
          prev.map((d) =>
            d.name === targetDomain ? { ...d, is_verified: Boolean(data.verified) } : d
          )
        );
        setNotice({
          type: data.verified ? "ok" : "err",
          text: data.verified
            ? `DNS verified for ${targetDomain}!`
            : `Some DNS records for ${targetDomain} are still propagating.`,
        });
      } else {
        setNotice({ type: "err", text: data?.error || "DNS check failed." });
      }
    } finally {
      setVerifyingDomain(null);
    }
  };

  const handleCreateMailbox = async (e: React.FormEvent) => {
    e.preventDefault();
    const ownerDomain = (ownerEmail.split("@")[1] || "").toLowerCase();
    const emailToCreate = isSuperOwner
      ? newEmail.trim().toLowerCase()
      : `${newEmail.trim().toLowerCase().split("@")[0].replace(/[^a-z0-9._-]/g, "")}@${ownerDomain}`;
    if (!emailToCreate.includes("@") || emailToCreate.startsWith("@") || newPassword.length < 6) {
      return;
    }
    setBusy(true);
    setNotice(null);
    try {
      const quotaMb = Math.max(100, Math.round(Number(newQuotaGb || 1) * 1024));
      const res = await fetch("/api/users", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: emailToCreate,
          displayName: newDisplayName.trim(),
          password: newPassword,
          quotaMb,
          role: isSuperOwner ? newRole : "user",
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
        setNewEmail("");
        setNewDisplayName("");
        setNewPassword("");
        setNewQuotaGb("1");
        setNewRole("user");
        setNotice({
          type: "ok",
          text: `Created mailbox ${data.user.email} (${(quotaMb / 1024).toFixed(1)} GB) live!`,
        });
        void loadOwnerData();
      }
    } finally {
      setBusy(false);
    }
  };

  const handleSaveUserQuota = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingUserQuota) return;
    const quotaMb = Math.max(100, Math.round(Number(editingUserQuota.gb || 1) * 1024));
    setBusy(true);
    setNotice(null);
    try {
      const res = await fetch("/api/users", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          id: editingUserQuota.id,
          email: editingUserQuota.email,
          quotaMb,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data?.ok) {
        setNotice({
          type: "err",
          text: data?.error || "Failed to update mailbox storage.",
        });
      } else {
        setUsers((prev) =>
          prev.map((u) =>
            u.id === editingUserQuota.id ? { ...u, quota_mb: quotaMb } : u
          )
        );
        setNotice({
          type: "ok",
          text: `Storage for ${editingUserQuota.email} updated to ${(quotaMb / 1024).toFixed(1)} GB.`,
        });
        setEditingUserQuota(null);
        void loadOwnerData();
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
      const res = await fetch("/api/users", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          id: resetUser.id,
          email: resetUser.email,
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
      const res = await fetch("/api/users", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: u.id, email: u.email }),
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
    return <OneBoxLoader label="Loading Owner Panel..." />;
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
              className="px-4 py-2 rounded-full bg-[#2a7de1] text-white text-xs font-medium hover:bg-[#4a007e] transition-colors"
            >
              Sign in
            </Link>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="h-screen w-screen bg-[#f8f8f6] flex flex-col overflow-hidden">
      {/* Top Header */}
      <header className="h-16 px-4 sm:px-6 bg-white/90 backdrop-blur-md border-b border-[#e5e7e2] flex items-center justify-between shrink-0 z-30">
        <div className="flex items-center gap-3">
          <BrandLogo size="sm" />
          <div className="hidden sm:block pl-2 border-l border-[#e5e7e2]">
            <p className="text-xs font-semibold text-[#181c1a]">OneBox Owner</p>
            <p className="text-[11px] text-[#5a655e]">Domains, DNS &amp; Admins</p>
          </div>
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
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-xs font-medium bg-[#2a7de1] text-white hover:bg-[#4a007e] transition-colors"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Open Webmail</span>
          </Link>
        </div>
      </header>

      <div className="flex-1 flex flex-col md:flex-row w-full p-3 sm:p-5 gap-4 overflow-hidden">
        {/* Sidebar Navigation */}
        <aside className="w-full md:w-64 shrink-0 overflow-y-auto">
          <div className="bg-white rounded-3xl border border-[#e5e7e2] p-3 space-y-1 shadow-xs">
            <div className="px-3 py-2 mb-1 border-b border-[#f2f3ef]">
              <p className="text-[11px] font-semibold text-[#5a655e] uppercase tracking-wider">
                OneBox Owner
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
                      ? "text-[#2a7de1] font-semibold"
                      : "text-[#181c1a]/80 hover:bg-[#f8f8f6]"
                  }`}
                >
                  {active && (
                    <motion.span
                      layoutId="owner-active-tab"
                      transition={springTransition}
                      className="absolute inset-0 rounded-2xl bg-[#2a7de1]/10"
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
        <main className="flex-1 min-w-0 overflow-y-auto pr-1 space-y-4">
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
                <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
                  <div className="bg-white rounded-3xl border border-[#e5e7e2] p-5">
                    <p className="text-xs text-[#5a655e]">Registered Domains</p>
                    <p className="text-2xl font-semibold text-[#181c1a] mt-1">
                      {domains.length}
                    </p>
                    <p className="text-[11px] text-[#046638] font-medium mt-1">
                      {domains.filter((d) => d.is_verified).length} DNS verified
                    </p>
                  </div>

                  <div className="bg-white rounded-3xl border border-[#e5e7e2] p-5">
                    <p className="text-xs text-[#5a655e]">Total Mailboxes</p>
                    <p className="text-2xl font-semibold text-[#2a7de1] mt-1">
                      {users.length}
                    </p>
                    <button
                      type="button"
                      onClick={() => router.push("/owner/users")}
                      className="text-[11px] text-[#2a7de1] font-medium mt-1 hover:underline cursor-pointer"
                    >
                      Manage mailboxes →
                    </button>
                  </div>

                  <div className="bg-white rounded-3xl border border-[#e5e7e2] p-5">
                    <p className="text-xs text-[#5a655e]">Total Storage Allocated</p>
                    <p className="text-2xl font-semibold text-[#046638] mt-1">
                      {(
                        domains.reduce((s, d) => s + (d.allocated_quota_mb || 0), 0) /
                        1024
                      ).toFixed(1)}{" "}
                      <span className="text-xs font-medium text-[#5a655e]">
                        /{" "}
                        {(
                          domains.reduce(
                            (s, d) => s + (d.storage_limit_mb || 10240),
                            0
                          ) / 1024
                        ).toFixed(0)}{" "}
                        GB
                      </span>
                    </p>
                    <button
                      type="button"
                      onClick={() => router.push("/owner/dns")}
                      className="text-[11px] text-[#046638] font-medium mt-1 hover:underline cursor-pointer"
                    >
                      Manage storage →
                    </button>
                  </div>

                  <div className="bg-white rounded-3xl border border-[#e5e7e2] p-5">
                    <p className="text-xs text-[#5a655e]">Spam &amp; Phishing Reports</p>
                    <p className="text-2xl font-semibold text-[#4a007e] mt-1">
                      {reports.length}
                    </p>
                    <button
                      type="button"
                      onClick={() => router.push("/owner/reports")}
                      className="text-[11px] text-[#4a007e] font-medium mt-1 hover:underline cursor-pointer"
                    >
                      View domain reports →
                    </button>
                  </div>
                </div>

                {/* Dashboard Graphs: Pie Chart + Bar/Line Combo Chart */}
                {domains.length > 0 && (
                  <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                    {/* Pie / Donut Chart: Storage Split Across Domains */}
                    <div className="bg-white rounded-3xl border border-[#e5e7e2] p-5 space-y-4">
                      <div className="flex items-center justify-between">
                        <h3 className="text-sm font-semibold text-[#181c1a]">
                          Storage Split (Pie Graph)
                        </h3>
                        <span className="text-[11px] text-[#5a655e]">
                          Server Storage Share
                        </span>
                      </div>
                      {(() => {
                        const palette = ["#2a7de1", "#046638", "#4a007e", "#66a1e9", "#1e64c2"];
                        const totalLimit = Math.max(
                          1,
                          domains.reduce((s, d) => s + (d.storage_limit_mb || 10240), 0)
                        );
                        const radius = 54;
                        const circumference = 2 * Math.PI * radius;
                        let accOffset = 0;

                        const hoveredPieDomain = hoveredPie
                          ? domains.find((d) => d.id === hoveredPie.id) || null
                          : null;

                        return (
                          <div className="relative flex flex-col sm:flex-row items-center gap-6">
                            <div className="relative w-36 h-36 shrink-0 flex items-center justify-center">
                              <svg viewBox="0 0 140 140" className="w-full h-full -rotate-90">
                                {domains.map((d, idx) => {
                                  const limit = d.storage_limit_mb || 10240;
                                  const frac = limit / totalLimit;
                                  const dash = frac * circumference;
                                  const offset = accOffset;
                                  accOffset += dash;
                                  const isHovered = hoveredPie?.id === d.id;
                                  return (
                                    <circle
                                      key={`pie-${d.id}`}
                                      cx="70"
                                      cy="70"
                                      r={radius}
                                      fill="transparent"
                                      stroke={palette[idx % palette.length]}
                                      strokeWidth={isHovered ? 23 : 20}
                                      strokeOpacity={
                                        hoveredPie !== null && !isHovered ? 0.55 : 1
                                      }
                                      strokeDasharray={`${dash} ${circumference}`}
                                      strokeDashoffset={-offset}
                                      className="cursor-pointer transition-all duration-150"
                                      onMouseMove={(e) => {
                                        const rect =
                                          e.currentTarget.ownerSVGElement?.parentElement?.parentElement?.getBoundingClientRect();
                                        if (!rect) return;
                                        setHoveredPie({
                                          id: d.id,
                                          x: e.clientX - rect.left,
                                          y: e.clientY - rect.top,
                                        });
                                      }}
                                      onMouseLeave={() => setHoveredPie(null)}
                                    />
                                  );
                                })}
                              </svg>
                              <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center px-2">
                                <span className="text-base font-bold text-[#181c1a]">
                                  {hoveredPieDomain
                                    ? `${((hoveredPieDomain.storage_limit_mb || 10240) / 1024).toFixed(0)} GB`
                                    : `${(totalLimit / 1024).toFixed(0)} GB`}
                                </span>
                                <span className="text-[10px] text-[#5a655e] truncate max-w-[78px]">
                                  {hoveredPieDomain ? hoveredPieDomain.name : "Total Cap"}
                                </span>
                              </div>
                            </div>

                            {hoveredPieDomain && hoveredPie && (
                              <div
                                style={{
                                  left: `${hoveredPie.x}px`,
                                  top: `${Math.max(8, hoveredPie.y - 12)}px`,
                                }}
                                className="pointer-events-none absolute -translate-x-1/2 -translate-y-full z-20 rounded-2xl bg-white border border-[#e5e7e2] text-[#181c1a] px-3.5 py-2.5 shadow-[0_10px_28px_rgba(24,28,26,0.12)] text-[11px] space-y-0.5 min-w-[175px]"
                              >
                                <p className="font-semibold text-[#181c1a] truncate">
                                  {hoveredPieDomain.name}
                                </p>
                                <p className="text-[#5a655e]">
                                  Cap:{" "}
                                  <span className="font-semibold text-[#181c1a]">
                                    {((hoveredPieDomain.storage_limit_mb || 10240) / 1024).toFixed(1)} GB
                                  </span>{" "}
                                  (
                                  {Math.round(
                                    ((hoveredPieDomain.storage_limit_mb || 10240) / totalLimit) *
                                      100
                                  )}
                                  %)
                                </p>
                                <p className="text-[#2a7de1] font-medium">
                                  Used: {((hoveredPieDomain.allocated_quota_mb || 0) / 1024).toFixed(1)} GB ·{" "}
                                  {hoveredPieDomain.mailbox_count ?? 0}/{hoveredPieDomain.max_users ?? 10} emails
                                </p>
                              </div>
                            )}

                            <div className="flex-1 w-full space-y-2">
                              {domains.map((d, idx) => {
                                const limit = d.storage_limit_mb || 10240;
                                const pct = Math.round((limit / totalLimit) * 100);
                                return (
                                  <div
                                    key={`leg-${d.id}`}
                                    className="flex items-center justify-between text-xs gap-2 px-2 py-1 rounded-xl"
                                  >
                                    <div className="flex items-center gap-2 min-w-0">
                                      <span
                                        className="w-2.5 h-2.5 rounded-full shrink-0"
                                        style={{
                                          backgroundColor: palette[idx % palette.length],
                                        }}
                                      />
                                      <span className="font-medium text-[#181c1a] truncate">
                                        {d.name}
                                      </span>
                                    </div>
                                    <span className="text-[#5a655e] font-semibold shrink-0">
                                      {(limit / 1024).toFixed(0)} GB ({pct}%)
                                    </span>
                                  </div>
                                );
                              })}
                            </div>
                          </div>
                        );
                      })()}
                    </div>

                    {/* Bar Graph: Mailboxes & Allocated Storage GB */}
                    <div className="bg-white rounded-3xl border border-[#e5e7e2] p-5 space-y-3">
                      <div className="flex items-center justify-between">
                        <h3 className="text-sm font-semibold text-[#181c1a]">
                          Mailboxes &amp; Storage (Bar Graph)
                        </h3>
                        <div className="flex items-center gap-3 text-[10px] font-medium">
                          <span className="inline-flex items-center gap-1 text-[#2a7de1]">
                            <span className="w-2 h-2 rounded-xs bg-[#2a7de1]" /> Emails
                          </span>
                          <span className="inline-flex items-center gap-1 text-[#046638]">
                            <span className="w-2 h-2 rounded-xs bg-[#046638]" /> Storage GB
                          </span>
                        </div>
                      </div>

                      {(() => {
                        const maxMail = Math.max(
                          1,
                          ...domains.map((d) => d.mailbox_count ?? 0)
                        );
                        const maxGb = Math.max(
                          1,
                          ...domains.map((d) => (d.allocated_quota_mb || 0) / 1024)
                        );
                        const chartW = 360;
                        const chartH = 148;
                        const stepX =
                          domains.length > 1 ? chartW / domains.length : chartW;

                        const hoveredBarDomain = hoveredBar
                          ? domains.find((d) => d.id === hoveredBar.id) || null
                          : null;

                        return (
                          <div className="relative w-full">
                            {hoveredBarDomain && hoveredBar && (
                              <div
                                style={{
                                  left: `${hoveredBar.x}px`,
                                  top: `${Math.max(8, hoveredBar.y - 10)}px`,
                                }}
                                className="pointer-events-none absolute -translate-x-1/2 -translate-y-full z-20 rounded-2xl bg-white border border-[#e5e7e2] text-[#181c1a] px-3.5 py-2 shadow-[0_10px_28px_rgba(24,28,26,0.12)] text-[11px] space-y-0.5 whitespace-nowrap"
                              >
                                <p className="font-semibold text-[#181c1a]">
                                  {hoveredBarDomain.name}
                                </p>
                                {hoveredBar.metric === "emails" ? (
                                  <p className="text-[#2a7de1] font-semibold">
                                    Emails: {hoveredBarDomain.mailbox_count ?? 0} /{" "}
                                    {hoveredBarDomain.max_users ?? 10}
                                  </p>
                                ) : (
                                  <p className="text-[#046638] font-semibold">
                                    Storage:{" "}
                                    {((hoveredBarDomain.allocated_quota_mb || 0) / 1024).toFixed(1)} /{" "}
                                    {((hoveredBarDomain.storage_limit_mb || 10240) / 1024).toFixed(1)} GB
                                  </p>
                                )}
                              </div>
                            )}
                            <svg viewBox={`0 0 ${chartW} ${chartH}`} className="w-full h-40 overflow-visible">
                              {/* Grid lines */}
                              {[0.25, 0.5, 0.75].map((g) => (
                                <line
                                  key={g}
                                  x1="0"
                                  x2={chartW}
                                  y1={chartH - 20 - g * (chartH - 42)}
                                  y2={chartH - 20 - g * (chartH - 42)}
                                  stroke="#e5e7e2"
                                  strokeDasharray="3 3"
                                />
                              ))}

                              {/* Grouped Bars (Emails + Storage GB) */}
                              {domains.map((d, i) => {
                                const count = d.mailbox_count ?? 0;
                                const gb = (d.allocated_quota_mb || 0) / 1024;
                                const mailH = count > 0 ? Math.max(6, (count / maxMail) * (chartH - 46)) : 3;
                                const gbH = gb > 0 ? Math.max(6, (gb / maxGb) * (chartH - 46)) : 3;
                                const barW = Math.min(22, stepX * 0.24);
                                const gap = 4;
                                const center = stepX * i + stepX / 2;
                                const mailX = center - barW - gap / 2;
                                const gbX = center + gap / 2;
                                const mailY = chartH - 20 - mailH;
                                const gbY = chartH - 20 - gbH;
                                const isEmailHovered =
                                  hoveredBar?.id === d.id && hoveredBar.metric === "emails";
                                const isStorageHovered =
                                  hoveredBar?.id === d.id && hoveredBar.metric === "storage";

                                return (
                                  <g key={`grp-${d.id}`}>
                                    <rect
                                      x={mailX}
                                      y={mailY}
                                      width={barW}
                                      height={mailH}
                                      rx="5"
                                      fill={isEmailHovered ? "#1e64c2" : "#2a7de1"}
                                      fillOpacity={
                                        hoveredBar && !isEmailHovered ? 0.45 : 1
                                      }
                                      className="cursor-pointer transition-all duration-150"
                                      onMouseMove={(e) => {
                                        const rect =
                                          e.currentTarget.ownerSVGElement?.parentElement?.getBoundingClientRect();
                                        if (!rect) return;
                                        setHoveredBar({
                                          id: d.id,
                                          metric: "emails",
                                          x: e.clientX - rect.left,
                                          y: e.clientY - rect.top,
                                        });
                                      }}
                                      onMouseLeave={() => setHoveredBar(null)}
                                    />
                                    <text
                                      x={mailX + barW / 2}
                                      y={mailY - 4}
                                      textAnchor="middle"
                                      fontSize="8.5"
                                      fontWeight="600"
                                      fill="#2a7de1"
                                      className="pointer-events-none"
                                    >
                                      {count}
                                    </text>

                                    <rect
                                      x={gbX}
                                      y={gbY}
                                      width={barW}
                                      height={gbH}
                                      rx="5"
                                      fill="#046638"
                                      fillOpacity={
                                        hoveredBar && !isStorageHovered ? 0.45 : 1
                                      }
                                      className="cursor-pointer transition-all duration-150"
                                      onMouseMove={(e) => {
                                        const rect =
                                          e.currentTarget.ownerSVGElement?.parentElement?.getBoundingClientRect();
                                        if (!rect) return;
                                        setHoveredBar({
                                          id: d.id,
                                          metric: "storage",
                                          x: e.clientX - rect.left,
                                          y: e.clientY - rect.top,
                                        });
                                      }}
                                      onMouseLeave={() => setHoveredBar(null)}
                                    />
                                    <text
                                      x={gbX + barW / 2}
                                      y={gbY - 4}
                                      textAnchor="middle"
                                      fontSize="8.5"
                                      fontWeight="600"
                                      fill="#046638"
                                      className="pointer-events-none"
                                    >
                                      {gb.toFixed(1)}G
                                    </text>

                                    <text
                                      x={center}
                                      y={chartH - 4}
                                      textAnchor="middle"
                                      fontSize="9"
                                      fill="#5a655e"
                                      className="pointer-events-none"
                                    >
                                      {d.name.length > 14
                                        ? `${d.name.slice(0, 12)}..`
                                        : d.name}
                                    </text>
                                  </g>
                                );
                              })}
                            </svg>
                          </div>
                        );
                      })()}
                    </div>
                  </div>
                )}

                {/* Per-Domain Mailboxes & Storage Overview */}
                <div className="bg-white rounded-3xl border border-[#e5e7e2] p-5 sm:p-6 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="text-sm font-semibold text-[#181c1a]">
                      Domain Emails &amp; Storage Breakdown
                    </h3>
                    <button
                      type="button"
                      onClick={() => router.push("/owner/dns")}
                      className="text-xs font-medium text-[#2a7de1] hover:underline cursor-pointer"
                    >
                      Manage Domains &amp; Storage →
                    </button>
                  </div>
                  {domains.length === 0 ? (
                    <p className="text-xs text-[#5a655e] py-3">
                      No domains registered yet.
                    </p>
                  ) : (
                    <div className="divide-y divide-[#f2f3ef] border border-[#e5e7e2] rounded-2xl">
                      {domains.map((d) => {
                        const usedGb = ((d.allocated_quota_mb || 0) / 1024).toFixed(1);
                        const limitGb = ((d.storage_limit_mb || 10240) / 1024).toFixed(1);
                        const domainUsers = users.filter(
                          (u) => u.email.split("@")[1]?.toLowerCase() === d.name.toLowerCase()
                        );
                        const isOpen = expandedEmailsDomain === d.name;
                        return (
                          <div key={d.id} className="px-4 py-3 space-y-2.5 text-xs">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <div className="flex items-center gap-2">
                                {d.is_verified ? (
                                  <CheckCircle2 className="w-4 h-4 text-[#046638]" />
                                ) : (
                                  <XCircle className="w-4 h-4 text-[#4a007e]" />
                                )}
                                <span className="font-semibold text-[#181c1a]">
                                  {d.name}
                                </span>
                              </div>
                              <div className="flex items-center gap-2 flex-wrap">
                                <button
                                  type="button"
                                  onClick={() =>
                                    setExpandedEmailsDomain((prev) =>
                                      prev === d.name ? null : d.name
                                    )
                                  }
                                  className="px-2.5 py-1 rounded-full bg-[#2a7de1]/10 hover:bg-[#2a7de1]/20 text-[#2a7de1] font-medium cursor-pointer transition-colors"
                                >
                                  {domainUsers.length} / {d.max_users ?? 10} emails · {isOpen ? "Hide" : "View"}
                                </button>
                                <span className="px-2.5 py-1 rounded-full bg-[#046638]/10 text-[#046638] font-medium">
                                  {usedGb} / {limitGb} GB
                                </span>
                              </div>
                            </div>
                            {isOpen && (
                              <div className="rounded-xl bg-[#f8f8f6] border border-[#e5e7e2] p-3 space-y-1.5">
                                {domainUsers.length === 0 ? (
                                  <p className="text-[11px] text-[#5a655e]">
                                    No emails created under {d.name} yet.
                                  </p>
                                ) : (
                                  domainUsers.map((u) => (
                                    <div
                                      key={u.id}
                                      className="flex flex-wrap items-center justify-between gap-2 text-[11px] py-1 border-b last:border-b-0 border-[#e5e7e2]/60"
                                    >
                                      <div className="flex items-center gap-2">
                                        <span className="font-semibold text-[#181c1a]">
                                          {u.email}
                                        </span>
                                        <span className="px-1.5 py-0.5 rounded-full bg-white border border-[#e5e7e2] text-[10px] uppercase font-medium text-[#5a655e]">
                                          {u.role}
                                        </span>
                                      </div>
                                      <span className="text-[#046638] font-medium">
                                        {(u.quota_mb / 1024).toFixed(1)} GB ({u.quota_mb} MB)
                                      </span>
                                    </div>
                                  ))
                                )}
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>

                {editingUserQuota && (
                  <form
                    onSubmit={handleSaveUserQuota}
                    className="bg-white rounded-3xl border border-[#e5e7e2] p-4 flex flex-wrap items-center justify-between gap-3"
                  >
                    <p className="text-xs font-medium text-[#181c1a]">
                      Update storage quota for{" "}
                      <strong>{editingUserQuota.email}</strong>:
                    </p>
                    <div className="flex items-center gap-2">
                      <div className="flex items-center rounded-xl border border-[#e5e7e2] bg-[#f8f8f6] px-3">
                        <input
                          type="number"
                          min={0.5}
                          step={0.5}
                          max={1000}
                          required
                          value={editingUserQuota.gb}
                          onChange={(e) =>
                            setEditingUserQuota((prev) =>
                              prev ? { ...prev, gb: e.target.value } : null
                            )
                          }
                          className="w-16 py-1.5 text-xs text-[#181c1a] bg-transparent focus:outline-none"
                        />
                        <span className="text-[11px] text-[#5a655e]">GB</span>
                      </div>
                      <button
                        type="submit"
                        disabled={busy}
                        className="px-4 py-1.5 rounded-full bg-[#046638] text-white text-xs font-medium cursor-pointer"
                      >
                        Save
                      </button>
                      <button
                        type="button"
                        onClick={() => setEditingUserQuota(null)}
                        className="px-3 py-1.5 rounded-full border border-[#e5e7e2] bg-white text-xs font-medium text-[#5a655e] cursor-pointer"
                      >
                        Cancel
                      </button>
                    </div>
                  </form>
                )}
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
                    <UserPlus className="w-4 h-4 text-[#2a7de1]" />
                    <h2 className="text-sm font-semibold text-[#181c1a]">
                      Create Mailbox or Assign Domain Admin
                    </h2>
                  </div>

                  <form
                    onSubmit={handleCreateMailbox}
                    className={`grid grid-cols-1 ${
                      isSuperOwner ? "sm:grid-cols-5" : "sm:grid-cols-4"
                    } gap-3`}
                  >
                    {isSuperOwner ? (
                      <input
                        type="email"
                        required
                        value={newEmail}
                        onChange={(e) => setNewEmail(e.target.value)}
                        placeholder="user@domain.com"
                        className="px-3.5 py-2.5 text-xs rounded-xl border border-[#e5e7e2] bg-[#f8f8f6] focus:border-[#2a7de1] focus:bg-white focus:outline-none text-[#181c1a]"
                      />
                    ) : (
                      <div className="flex items-center rounded-xl border border-[#e5e7e2] bg-[#f8f8f6] px-3 focus-within:border-[#2a7de1] focus-within:bg-white overflow-hidden">
                        <input
                          type="text"
                          required
                          value={newEmail}
                          onChange={(e) =>
                            setNewEmail(e.target.value.split("@")[0])
                          }
                          placeholder="username"
                          className="w-full min-w-0 py-2.5 text-xs bg-transparent focus:outline-none text-[#181c1a]"
                        />
                        <span className="text-[11px] font-semibold text-[#2a7de1] bg-[#2a7de1]/10 px-2 py-0.5 rounded-full shrink-0 ml-1">
                          @{ownerEmail.split("@")[1] || "domain"}
                        </span>
                      </div>
                    )}

                    <input
                      type="text"
                      value={newDisplayName}
                      onChange={(e) => setNewDisplayName(e.target.value)}
                      placeholder="Display name"
                      className="px-3.5 py-2.5 text-xs rounded-xl border border-[#e5e7e2] bg-[#f8f8f6] focus:border-[#2a7de1] focus:bg-white focus:outline-none"
                    />

                    <div className="relative flex items-center">
                      <input
                        type={showNewPass ? "text" : "password"}
                        required
                        minLength={6}
                        value={newPassword}
                        onChange={(e) => setNewPassword(e.target.value)}
                        placeholder="Password (min 6 chars)"
                        className="w-full px-3.5 py-2.5 pr-9 text-xs rounded-xl border border-[#e5e7e2] bg-[#f8f8f6] focus:border-[#2a7de1] focus:bg-white focus:outline-none"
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

                    <div className="flex items-center rounded-xl border border-[#e5e7e2] bg-[#f8f8f6] px-3 focus-within:border-[#2a7de1] focus-within:bg-white">
                      <input
                        type="number"
                        min={0.5}
                        step={0.5}
                        max={1000}
                        required
                        value={newQuotaGb}
                        onChange={(e) => setNewQuotaGb(e.target.value)}
                        className="w-full py-2.5 text-xs bg-transparent focus:outline-none text-[#181c1a]"
                      />
                      <span className="text-[11px] font-medium text-[#5a655e] shrink-0">
                        GB
                      </span>
                    </div>

                    {isSuperOwner && (
                      <CustomSelect<"user" | "admin" | "owner">
                        value={newRole}
                        onChange={setNewRole}
                        options={[
                          { value: "user", label: "User" },
                          { value: "admin", label: "Domain Admin" },
                          { value: "owner", label: "OneBox Owner" },
                        ]}
                        className="w-full"
                      />
                    )}

                    <div className={`${isSuperOwner ? "sm:col-span-5" : "sm:col-span-4"} flex justify-end`}>
                      <button
                        type="submit"
                        disabled={busy}
                        className="px-5 py-2 rounded-full bg-[#2a7de1] hover:bg-[#1e64c2] disabled:opacity-50 text-white text-xs font-medium cursor-pointer transition-colors"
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
                      No mailboxes found yet.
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

                          <div className="flex items-center gap-2 flex-wrap">
                            <button
                              type="button"
                              onClick={() =>
                                setEditingUserQuota({
                                  id: u.id,
                                  email: u.email,
                                  gb: String(Number((u.quota_mb / 1024).toFixed(1))),
                                })
                              }
                              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full border border-[#e5e7e2] text-[11px] font-medium text-[#046638] hover:bg-[#f2f3ef] cursor-pointer"
                            >
                              {(u.quota_mb / 1024).toFixed(1)} GB · Edit
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setResetUser(u);
                                setResetPassword("");
                              }}
                              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full border border-[#e5e7e2] text-[11px] font-medium text-[#2a7de1] hover:bg-[#f2f3ef] cursor-pointer"
                            >
                              <KeyRound className="w-3 h-3" />
                              Reset Password
                            </button>
                            {u.email.toLowerCase() !==
                              ownerEmail.toLowerCase() && (
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteUser(u)}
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

                {editingUserQuota && (
                  <form
                    onSubmit={handleSaveUserQuota}
                    className="bg-white rounded-3xl border border-[#e5e7e2] p-4 flex flex-wrap items-center justify-between gap-3"
                  >
                    <p className="text-xs font-medium text-[#181c1a]">
                      Update storage quota for{" "}
                      <strong>{editingUserQuota.email}</strong>:
                    </p>
                    <div className="flex items-center gap-2">
                      <div className="flex items-center rounded-xl border border-[#e5e7e2] bg-[#f8f8f6] px-3">
                        <input
                          type="number"
                          min={0.5}
                          step={0.5}
                          max={1000}
                          required
                          value={editingUserQuota.gb}
                          onChange={(e) =>
                            setEditingUserQuota((prev) =>
                              prev ? { ...prev, gb: e.target.value } : null
                            )
                          }
                          className="w-16 py-1.5 text-xs text-[#181c1a] bg-transparent focus:outline-none"
                        />
                        <span className="text-[11px] text-[#5a655e]">GB</span>
                      </div>
                      <button
                        type="submit"
                        disabled={busy}
                        className="px-4 py-1.5 rounded-full bg-[#046638] text-white text-xs font-medium cursor-pointer"
                      >
                        Save
                      </button>
                      <button
                        type="button"
                        onClick={() => setEditingUserQuota(null)}
                        className="px-3 py-1.5 rounded-full border border-[#e5e7e2] bg-white text-xs font-medium text-[#5a655e] cursor-pointer"
                      >
                        Cancel
                      </button>
                    </div>
                  </form>
                )}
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
                <div className="flex items-center gap-2">
                  <Globe className="w-4 h-4 text-[#2a7de1]" />
                  <h2 className="text-sm font-semibold text-[#181c1a]">
                    Virtual Domains &amp; Live DNS Verification
                  </h2>
                </div>

                {isSuperOwner && (
                  <>
                <form onSubmit={handleAddDomain} className="flex flex-wrap gap-2 max-w-3xl">
                  <input
                    type="text"
                    required
                    value={newDomain}
                    onChange={(e) => setNewDomain(e.target.value)}
                    placeholder="kalpitevolution.in"
                    className="flex-1 min-w-[200px] px-3.5 py-2 text-sm rounded-xl border border-[#e5e7e2] focus:border-[#2a7de1] focus:outline-none"
                  />
                  <div className="flex items-center rounded-xl border border-[#e5e7e2] bg-[#f8f8f6] px-3 focus-within:border-[#2a7de1] focus-within:bg-white">
                    <input
                      type="number"
                      min={1}
                      max={10000}
                      required
                      value={newDomainMaxUsers}
                      onChange={(e) => setNewDomainMaxUsers(e.target.value)}
                      className="w-14 py-2 text-sm bg-transparent focus:outline-none text-[#181c1a]"
                    />
                    <span className="text-xs font-medium text-[#5a655e] pl-1">
                      Max Emails
                    </span>
                  </div>
                  <div className="flex items-center rounded-xl border border-[#e5e7e2] bg-[#f8f8f6] px-3 focus-within:border-[#2a7de1] focus-within:bg-white">
                    <input
                      type="number"
                      min={1}
                      max={10000}
                      required
                      value={newDomainStorageGb}
                      onChange={(e) => setNewDomainStorageGb(e.target.value)}
                      className="w-16 py-2 text-sm bg-transparent focus:outline-none text-[#181c1a]"
                    />
                    <span className="text-xs font-medium text-[#5a655e] pl-1">
                      GB Storage
                    </span>
                  </div>
                  <button
                    type="submit"
                    disabled={busy}
                    className="px-5 py-2 rounded-full bg-[#2a7de1] hover:bg-[#1e64c2] disabled:opacity-50 text-white text-xs font-medium cursor-pointer transition-colors"
                  >
                    Add Domain
                  </button>
                </form>
                  </>
                )}

                <div className="divide-y divide-[#f2f3ef] border border-[#e5e7e2] rounded-2xl">
                  {domains.length === 0 ? (
                    <p className="p-5 text-xs text-[#5a655e]">
                      No domains registered yet. Add a domain above.
                    </p>
                  ) : (
                    domains.map((d) => {
                      const usedGb = ((d.allocated_quota_mb || 0) / 1024).toFixed(1);
                      const limitGb = ((d.storage_limit_mb || 10240) / 1024).toFixed(1);
                      return (
                      <div
                        key={d.id}
                        className="px-4 py-3 flex flex-wrap items-center justify-between gap-2"
                      >
                        <div className="flex items-center gap-2.5 flex-wrap">
                          {d.is_verified ? (
                            <CheckCircle2 className="w-4 h-4 text-[#046638]" />
                          ) : (
                            <XCircle className="w-4 h-4 text-[#4a007e]" />
                          )}
                          <span className="text-sm font-medium text-[#181c1a]">
                            {d.name}
                          </span>
                          <span className="px-2 py-0.5 rounded-full bg-[#2a7de1]/10 text-[#2a7de1] text-[11px] font-medium">
                            {d.mailbox_count ?? 0} / {d.max_users ?? 10} emails
                          </span>
                          <span className="px-2 py-0.5 rounded-full bg-[#046638]/10 text-[#046638] text-[11px] font-medium">
                            {usedGb} / {limitGb} GB
                          </span>
                        </div>
                        <div className="flex items-center gap-2 flex-wrap">
                          <button
                            type="button"
                            onClick={() =>
                              setEditingStorage({
                                id: d.id,
                                name: d.name,
                                gb: String(Math.round((d.storage_limit_mb || 10240) / 1024)),
                                maxUsers: String(d.max_users ?? 10),
                              })
                            }
                            className="px-3.5 py-1.5 rounded-full border border-[#e5e7e2] hover:border-[#046638]/40 bg-white text-xs font-medium text-[#046638] cursor-pointer"
                          >
                            Edit Limits
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              setDnsGuideDomain((prev) =>
                                prev === d.name ? null : d.name
                              )
                            }
                            className="px-3.5 py-1.5 rounded-full border border-[#e5e7e2] hover:border-[#2a7de1]/40 bg-white text-xs font-medium text-[#2a7de1] cursor-pointer"
                          >
                            {dnsGuideDomain === d.name
                              ? "Hide Records"
                              : "DNS Records"}
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleVerifyDns(d.name)}
                            disabled={verifyingDomain === d.name}
                            className="px-3.5 py-1.5 rounded-full border border-[#e5e7e2] hover:border-[#2a7de1]/40 bg-[#f8f8f6] text-xs font-medium text-[#181c1a] cursor-pointer"
                          >
                            {verifyingDomain === d.name
                              ? "Checking..."
                              : "Verify DNS"}
                          </button>
                        </div>
                      </div>
                      );
                    })
                  )}
                </div>

                {editingStorage && (
                  <form
                    onSubmit={handleSaveDomainStorage}
                    className="p-4 rounded-2xl bg-[#f8f8f6] border border-[#e5e7e2] flex flex-wrap items-center justify-between gap-3"
                  >
                    <p className="text-xs font-medium text-[#181c1a]">
                      Update limits for{" "}
                      <strong>{editingStorage.name}</strong>:
                    </p>
                    <div className="flex items-center gap-2 flex-wrap">
                      <div className="flex items-center rounded-xl border border-[#e5e7e2] bg-white px-3">
                        <input
                          type="number"
                          min={1}
                          max={10000}
                          required
                          value={editingStorage.maxUsers}
                          onChange={(e) =>
                            setEditingStorage((prev) =>
                              prev ? { ...prev, maxUsers: e.target.value } : null
                            )
                          }
                          className="w-14 py-1.5 text-xs text-[#181c1a] bg-transparent focus:outline-none"
                        />
                        <span className="text-[11px] text-[#5a655e]">Max Emails</span>
                      </div>
                      <div className="flex items-center rounded-xl border border-[#e5e7e2] bg-white px-3">
                        <input
                          type="number"
                          min={1}
                          max={10000}
                          required
                          value={editingStorage.gb}
                          onChange={(e) =>
                            setEditingStorage((prev) =>
                              prev ? { ...prev, gb: e.target.value } : null
                            )
                          }
                          className="w-16 py-1.5 text-xs text-[#181c1a] bg-transparent focus:outline-none"
                        />
                        <span className="text-[11px] text-[#5a655e]">GB</span>
                      </div>
                      <button
                        type="submit"
                        disabled={busy}
                        className="px-4 py-1.5 rounded-full bg-[#046638] text-white text-xs font-medium cursor-pointer"
                      >
                        Save
                      </button>
                      <button
                        type="button"
                        onClick={() => setEditingStorage(null)}
                        className="px-3 py-1.5 rounded-full border border-[#e5e7e2] bg-white text-xs font-medium text-[#5a655e] cursor-pointer"
                      >
                        Cancel
                      </button>
                    </div>
                  </form>
                )}

                {dnsGuideDomain && (
                  <div className="p-4 rounded-2xl bg-[#f8f8f6] border border-[#e5e7e2] space-y-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <div>
                        <p className="text-xs font-semibold text-[#181c1a]">
                          Client DNS Records for {dnsGuideDomain}
                        </p>
                        <p className="text-[11px] text-[#5a655e]">
                          Copy and share with the domain owner (add DKIM from Stalwart).
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          const txt = [
                            `DNS Records for ${dnsGuideDomain}`,
                            ``,
                            `1. MX Record`,
                            `Type: MX`,
                            `Host / Name: @`,
                            `Value: ${smtpHost}`,
                            `Priority: 10`,
                            ``,
                            `2. SPF Record`,
                            `Type: TXT`,
                            `Host / Name: @`,
                            `Value: v=spf1 mx a:${smtpHost} ip4:13.126.59.24 -all`,
                            ``,
                            `3. DMARC Record`,
                            `Type: TXT`,
                            `Host / Name: _dmarc`,
                            `Value: v=DMARC1; p=quarantine; rua=mailto:postmaster@${dnsGuideDomain}`,
                            ``,
                            `4. DKIM Record`,
                            `Type: TXT`,
                            `Host / Name: <selector>._domainkey`,
                            `Value: <Paste v=DKIM1; ... from Stalwart>`,
                          ].join("\n");
                          void navigator.clipboard.writeText(txt);
                          setCopiedDnsDomain(dnsGuideDomain);
                          setTimeout(() => setCopiedDnsDomain(null), 2500);
                        }}
                        className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-[#2a7de1] hover:bg-[#1e64c2] text-white text-xs font-medium cursor-pointer transition-colors"
                      >
                        {copiedDnsDomain === dnsGuideDomain ? (
                          <>
                            <Check className="w-3.5 h-3.5" /> Copied
                          </>
                        ) : (
                          <>
                            <Copy className="w-3.5 h-3.5" /> Copy Records
                          </>
                        )}
                      </button>
                    </div>

                    <pre className="p-3 rounded-xl bg-white border border-[#e5e7e2] text-[11px] text-[#181c1a] overflow-x-auto leading-relaxed">
{`1. MX    | Host: @       | Value: ${smtpHost} (Priority: 10)
2. SPF   | Host: @       | Value: v=spf1 mx a:${smtpHost} ip4:13.126.59.24 -all
3. DMARC | Host: _dmarc  | Value: v=DMARC1; p=quarantine; rua=mailto:postmaster@${dnsGuideDomain}
4. DKIM  | Host: <selector>._domainkey | Value: <Paste from Stalwart>`}
                    </pre>
                  </div>
                )}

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
                className="space-y-4"
              >
                {/* Domain-wise Email & Storage Report */}
                <div className="bg-white rounded-3xl border border-[#e5e7e2] p-5 sm:p-6 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <h2 className="text-sm font-semibold text-[#181c1a]">
                      Domain Mailboxes &amp; Storage Report
                    </h2>
                    <span className="text-xs text-[#5a655e]">
                      {domains.length} domains · {users.length} total emails
                    </span>
                  </div>
                  <div className="divide-y divide-[#f2f3ef] border border-[#e5e7e2] rounded-2xl">
                    {domains.map((d) => {
                      const domainUsers = users.filter(
                        (u) => u.email.split("@")[1]?.toLowerCase() === d.name.toLowerCase()
                      );
                      const usedGb = ((d.allocated_quota_mb || 0) / 1024).toFixed(1);
                      const limitGb = ((d.storage_limit_mb || 10240) / 1024).toFixed(1);
                      return (
                        <div key={`rep-${d.id}`} className="p-4 space-y-2">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="text-sm font-semibold text-[#181c1a]">
                              {d.name}
                            </span>
                            <div className="flex items-center gap-2 text-xs">
                              <span className="px-2.5 py-0.5 rounded-full bg-[#2a7de1]/10 text-[#2a7de1] font-medium">
                                {domainUsers.length} emails
                              </span>
                              <span className="px-2.5 py-0.5 rounded-full bg-[#046638]/10 text-[#046638] font-medium">
                                {usedGb} / {limitGb} GB allocated
                              </span>
                            </div>
                          </div>
                          {domainUsers.length === 0 ? (
                            <p className="text-[11px] text-[#5a655e]">
                              No emails created yet.
                            </p>
                          ) : (
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 pt-1">
                              {domainUsers.map((u) => (
                                <div
                                  key={u.id}
                                  className="flex items-center justify-between gap-2 px-3 py-1.5 rounded-xl bg-[#f8f8f6] border border-[#e5e7e2]/70 text-[11px]"
                                >
                                  <span className="font-medium text-[#181c1a] truncate">
                                    {u.email}
                                  </span>
                                  <span className="text-[#046638] font-semibold shrink-0">
                                    {(u.quota_mb / 1024).toFixed(1)} GB
                                  </span>
                                </div>
                              ))}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>

                {/* Spam & Phishing Reports */}
                <div className="bg-white rounded-3xl border border-[#e5e7e2] p-5 sm:p-6 space-y-3">
                  <h2 className="text-sm font-semibold text-[#181c1a]">
                    Spam &amp; Phishing Reports
                  </h2>
                  {reports.length === 0 ? (
                    <p className="text-xs text-[#5a655e] py-6 text-center">
                      No spam or phishing reports recorded yet.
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
                            {r.reported_by}
                          </p>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {editingUserQuota && (
                  <form
                    onSubmit={handleSaveUserQuota}
                    className="bg-white rounded-3xl border border-[#e5e7e2] p-4 flex flex-wrap items-center justify-between gap-3"
                  >
                    <p className="text-xs font-medium text-[#181c1a]">
                      Update storage quota for{" "}
                      <strong>{editingUserQuota.email}</strong>:
                    </p>
                    <div className="flex items-center gap-2">
                      <div className="flex items-center rounded-xl border border-[#e5e7e2] bg-[#f8f8f6] px-3">
                        <input
                          type="number"
                          min={0.5}
                          step={0.5}
                          max={1000}
                          required
                          value={editingUserQuota.gb}
                          onChange={(e) =>
                            setEditingUserQuota((prev) =>
                              prev ? { ...prev, gb: e.target.value } : null
                            )
                          }
                          className="w-16 py-1.5 text-xs text-[#181c1a] bg-transparent focus:outline-none"
                        />
                        <span className="text-[11px] text-[#5a655e]">GB</span>
                      </div>
                      <button
                        type="submit"
                        disabled={busy}
                        className="px-4 py-1.5 rounded-full bg-[#046638] text-white text-xs font-medium cursor-pointer"
                      >
                        Save
                      </button>
                      <button
                        type="button"
                        onClick={() => setEditingUserQuota(null)}
                        className="px-3 py-1.5 rounded-full border border-[#e5e7e2] bg-white text-xs font-medium text-[#5a655e] cursor-pointer"
                      >
                        Cancel
                      </button>
                    </div>
                  </form>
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
                  className="w-full px-3.5 py-2.5 pr-9 text-xs rounded-xl border border-[#e5e7e2] focus:border-[#2a7de1] focus:outline-none"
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
                  className="px-4 py-2 rounded-full bg-[#2a7de1] text-white text-xs font-medium hover:bg-[#4a007e] cursor-pointer"
                >
                  Update Password
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {confirmDeleteUser && (
        <div
          className="fixed inset-0 z-50 bg-black/45 backdrop-blur-[1px] flex items-center justify-center p-4"
          onClick={() => setConfirmDeleteUser(null)}
        >
          <div
            className="w-full max-w-md bg-white rounded-3xl border border-[#e5e7e2] shadow-2xl p-6 space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-full bg-[#fef3f2] text-[#b42318] flex items-center justify-center shrink-0">
                <Trash2 className="w-5 h-5" />
              </div>
              <div className="space-y-1">
                <h3 className="text-sm font-semibold text-[#181c1a]">
                  Delete mailbox &quot;{confirmDeleteUser.email}&quot;?
                </h3>
                <p className="text-xs text-[#5a655e] leading-relaxed">
                  This will permanently remove this mailbox from OneBox and Stalwart.
                </p>
              </div>
            </div>
            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setConfirmDeleteUser(null)}
                className="px-4 py-2 rounded-full text-xs font-medium text-[#5a655e] hover:bg-[#f2f3ef] cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => {
                  const target = confirmDeleteUser;
                  setConfirmDeleteUser(null);
                  void handleDeleteMailbox(target);
                }}
                className="px-5 py-2 rounded-full bg-[#b42318] hover:bg-[#912018] text-white text-xs font-semibold cursor-pointer"
              >
                Delete Permanently
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
