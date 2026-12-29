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
  Database,
  AlertOctagon,
  Eye,
  EyeOff,
  Trash2,
  Inbox,
  LayoutDashboard,
  Users,
  Server,
  MailCheck,
  KeyRound,
  Copy,
  Check,
  Upload,
  X,
  Crown,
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

export type AdminTab = "dashboard" | "domains" | "mailboxes" | "reports" | "api-keys";

interface ApiKeyDevice {
  id: number;
  apiKeyId: number;
  deviceId: string;
  deviceName: string;
  userAgent: string;
  ipAddress: string;
  lastEndpoint: string;
  requestCount: number;
  isRevoked: boolean;
  firstSeenAt: string;
  lastUsedAt: string;
}

interface ApiKeyItem {
  id: number;
  name: string;
  keyPrefix: string;
  rawKey: string | null;
  boundEmail: string;
  hasStoredSecret: boolean;
  maxDevices: number;
  allowedFeatures: string[];
  isActive: boolean;
  createdBy: string;
  expiresAt: string | null;
  lastUsedAt: string | null;
  createdAt: string;
  activeDeviceCount: number;
  devices: ApiKeyDevice[];
}

interface DomainRow {
  id: number;
  name: string;
  is_verified: boolean;
  storage_limit_mb?: number;
  max_users?: number;
  mailbox_count?: number;
  allocated_quota_mb?: number;
  logo_url?: string | null;
  bimi_vmc_url?: string | null;
  created_at: string;
}

interface UserRow {
  id: number;
  email: string;
  display_name: string | null;
  quota_mb: number;
  is_active: boolean;
  role: string;
  domain_name: string;
  can_access_admin?: boolean;
  can_access_owner?: boolean;
  allow_whatsapp?: boolean;
  allow_unified?: boolean;
}

interface DnsResult {
  domain: string;
  mx: { valid: boolean; records: string[] };
  spf: { valid: boolean; record: string | null };
  dmarc: { valid: boolean; record: string | null };
  dkim: { valid: boolean; selector: string; record: string | null };
}

interface HealthData {
  services?: {
    postgres: string;
    redis: string;
    smtpHost: string;
    smtpPort: number;
    imapHost: string;
    imapPort: number;
  };
}

interface ReportItem {
  id: string;
  source: "imap-spam" | "imap-bounce" | "db-log" | "user-report";
  uid?: number;
  folder?: string;
  type: "spam" | "bounce" | "failed" | "sent" | "phishing" | "block";
  sender: string;
  recipient: string;
  subject: string;
  snippet: string;
  timestamp: string;
}

interface ReportSummary {
  spamCount: number;
  bounceCount: number;
  sentCount: number;
  userReportCount: number;
}

const ADMIN_TABS: {
  id: AdminTab;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}[] = [
  { id: "dashboard", label: "Dashboard", icon: LayoutDashboard },
  { id: "domains", label: "Domains & DNS", icon: Globe },
  { id: "mailboxes", label: "Mailboxes", icon: Users },
  { id: "reports", label: "Spam & Reports", icon: AlertOctagon },
  { id: "api-keys", label: "API Keys", icon: KeyRound },
];

const VALID_TABS: AdminTab[] = ["dashboard", "domains", "mailboxes", "reports", "api-keys"];

export default function AdminWorkspace({
  initialTab = "dashboard",
}: {
  initialTab?: AdminTab;
}) {
  const router = useRouter();
  const params = useParams<{ tab?: string }>();
  const [mounted, setMounted] = useState(false);
  const [initialLoading, setInitialLoading] = useState(true);
  const activeTab: AdminTab = VALID_TABS.includes(params?.tab as AdminTab)
    ? (params.tab as AdminTab)
    : initialTab;
  const [refreshing, setRefreshing] = useState(false);

  const selectTab = (tab: AdminTab) => {
    router.push(`/admin/${tab}`);
  };

  const [health, setHealth] = useState<HealthData | null>(null);
  const [domains, setDomains] = useState<DomainRow[]>([]);
  const [users, setUsers] = useState<UserRow[]>([]);
  const [newDomain, setNewDomain] = useState("");
  const [newDomainPlan, setNewDomainPlan] = useState<
    "default" | "starter" | "business" | "pro"
  >("default");
  const [dnsResult, setDnsResult] = useState<DnsResult | null>(null);
  const [verifyingDomain, setVerifyingDomain] = useState<string | null>(null);
  const [deletingDomainId, setDeletingDomainId] = useState<number | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<
    | { type: "domain"; id: number; name: string; mailboxCount: number }
    | { type: "user"; user: UserRow }
    | { type: "api-key"; id: number; name: string }
    | { type: "api-device"; keyId: number; keyName: string; deviceId: string; deviceName: string }
    | null
  >(null);
  const [dnsGuideDomain, setDnsGuideDomain] = useState<string | null>(null);
  const [dnsGuideLoading, setDnsGuideLoading] = useState(false);
  const [dnsGuideData, setDnsGuideData] = useState<{
    domain: string;
    source: string;
    dkimRecords: Array<{
      host: string;
      fqdn: string;
      algorithm: string;
      value: string;
    }>;
    warning?: string;
  } | null>(null);
  const [copiedDnsDomain, setCopiedDnsDomain] = useState<string | null>(null);
  const [brandingDomain, setBrandingDomain] = useState<string | null>(null);
  const [editingDomainLimits, setEditingDomainLimits] = useState<{
    id: number;
    name: string;
    maxUsers: number;
    storageGb: number;
  } | null>(null);
  const [savingDomainLimits, setSavingDomainLimits] = useState(false);
  const [logoUrlInput, setLogoUrlInput] = useState("");
  const [bimiVmcInput, setBimiVmcInput] = useState("");
  const [savingBranding, setSavingBranding] = useState(false);
  const [copiedBimiDomain, setCopiedBimiDomain] = useState<string | null>(null);

  const [apiKeys, setApiKeys] = useState<ApiKeyItem[]>([]);
  const [newKeyName, setNewKeyName] = useState("");
  const [newKeyMaxDevices, setNewKeyMaxDevices] = useState(3);
  const [creatingApiKey, setCreatingApiKey] = useState(false);
  const [visibleKeyIds, setVisibleKeyIds] = useState<Record<number, boolean>>({});
  const [copiedKeyId, setCopiedKeyId] = useState<number | null>(null);

  const [userEmail, setUserEmail] = useState("");
  const [userPassword, setUserPassword] = useState("");
  const [showUserPassword, setShowUserPassword] = useState(false);
  const [userDisplayName, setUserDisplayName] = useState("");
  const [userQuotaMb, setUserQuotaMb] = useState(5120);
  const [userQuotaUnit, setUserQuotaUnit] = useState<"gb" | "mb">("gb");
  const [userQuotaInput, setUserQuotaInput] = useState("5");
  const [userRole, setUserRole] = useState<"user" | "owner" | "admin">("user");
  const [editingUser, setEditingUser] = useState<{
    id: number;
    email: string;
    quotaMb: number;
    role: "user" | "owner" | "admin";
    canAccessAdmin: boolean;
    canAccessOwner: boolean;
    allowWhatsapp: boolean;
    allowUnified: boolean;
  } | null>(null);
  const [stalwartApiConfigured, setStalwartApiConfigured] = useState(false);
  const [resetUserId, setResetUserId] = useState<number | null>(null);
  const [resetPasswordVal, setResetPasswordVal] = useState("");

  const [reports, setReports] = useState<ReportItem[]>([]);
  const [reportSummary, setReportSummary] = useState<ReportSummary>({
    spamCount: 0,
    bounceCount: 0,
    sentCount: 0,
    userReportCount: 0,
  });
  const [reportFilter, setReportFilter] = useState<
    "all" | "user" | "spam" | "bounce" | "sent"
  >("all");
  const [sentLogs, setSentLogs] = useState<
    Array<{
      id: number;
      sender: string;
      recipient: string;
      subject: string;
      status: string;
      errorMessage: string | null;
      timestamp: string;
    }>
  >([]);
  const [sentLogSearch, setSentLogSearch] = useState("");
  const [reportAuth, setReportAuth] = useState(false);
  const [reportAccount, setReportAccount] = useState<string | null>(null);

  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!statusMsg) return;
    const t = setTimeout(() => setStatusMsg(null), 6000);
    return () => clearTimeout(t);
  }, [statusMsg]);

  useEffect(() => {
    if (!errorMsg) return;
    const t = setTimeout(() => setErrorMsg(null), 6000);
    return () => clearTimeout(t);
  }, [errorMsg]);
  const [authState, setAuthState] = useState<
    "checking" | "unauthenticated" | "forbidden" | "authorized"
  >("checking");

  useEffect(() => {
    const id = setTimeout(() => setMounted(true), 0);
    return () => clearTimeout(id);
  }, []);

  const loadAll = useCallback(async () => {
    setRefreshing(true);
    try {
      const sRes = await fetch("/api/auth/session");
      const s = sRes.ok ? await sRes.json() : null;
      if (!s?.authenticated) {
        setAuthState("unauthenticated");
        return;
      }
      if (!s?.user?.canAccessAdmin) {
        setAuthState("forbidden");
        return;
      }
      setAuthState("authorized");

      const [hRes, dRes, uRes, rRes, kRes] = await Promise.all([
        fetch("/api/health"),
        fetch("/api/domains"),
        fetch("/api/users"),
        fetch("/api/admin/reports"),
        fetch("/api/admin/api-keys"),
      ]);
      if (hRes.ok) setHealth(await hRes.json());
      if (dRes.ok) {
        const d = await dRes.json();
        setDomains(d.domains || []);
      }
      if (uRes.ok) {
        const u = await uRes.json();
        setUsers(u.users || []);
        setStalwartApiConfigured(Boolean(u.stalwartApiConfigured));
      }
      if (rRes.ok) {
        const r = await rRes.json();
        setReports(r.reports || []);
        setSentLogs(Array.isArray(r.sentLogs) ? r.sentLogs : []);
        if (r.summary) setReportSummary(r.summary);
        setReportAuth(Boolean(r.authenticated));
        setReportAccount(r.account || null);
      }
      if (kRes.ok) {
        const k = await kRes.json();
        setApiKeys(k.keys || []);
      }
    } catch {
      setErrorMsg("Failed to load live admin data.");
    } finally {
      setRefreshing(false);
      setInitialLoading(false);
    }
  }, []);

  useEffect(() => {
    const timer = setTimeout(() => {
      void loadAll();
    }, 0);
    return () => clearTimeout(timer);
  }, [loadAll]);

  const handleAddDomain = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const planMap = {
        default: { maxUsers: 10, storageLimitMb: 10 * 1024 },
        starter: { maxUsers: 5, storageLimitMb: 25 * 1024 },
        business: { maxUsers: 50, storageLimitMb: 1500 * 1024 },
        pro: { maxUsers: 200, storageLimitMb: 20000 * 1024 },
      } as const;
      const planLimits = planMap[newDomainPlan];
      const res = await fetch("/api/domains", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: newDomain,
          maxUsers: planLimits.maxUsers,
          storageLimitMb: planLimits.storageLimitMb,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        throw new Error(data.error || "Failed to add domain");
      }
      setNewDomain("");
      setStatusMsg(
        data.stalwartSynced
          ? `Domain '${data.domain.name}' added & synced to Stalwart.`
          : `Domain '${data.domain.name}' added to PostgreSQL.`
      );
      await loadAll();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Failed to add domain");
    }
  };

  const handleVerifyDns = async (domainName: string) => {
    setVerifyingDomain(domainName);
    setErrorMsg(null);
    try {
      const res = await fetch("/api/domains/verify", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ domain: domainName }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        throw new Error(data.error || "DNS check failed");
      }
      setDnsResult(data.dns);
      await loadAll();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "DNS check failed");
    } finally {
      setVerifyingDomain(null);
    }
  };

  const readLogoFileAsDataUrl = (file: File): Promise<string> => {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onerror = () => reject(new Error("Could not read logo file."));
      reader.onload = () => {
        const result = String(reader.result || "");
        if (file.type === "image/svg+xml" || file.name.toLowerCase().endsWith(".svg")) {
          if (result.length > 700_000) {
            reject(new Error("SVG file must be under 500 KB."));
            return;
          }
          resolve(result);
          return;
        }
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
          resolve(canvas.toDataURL("image/png"));
        };
        img.src = result;
      };
      reader.readAsDataURL(file);
    });
  };

  const handleSaveDomainBranding = async (
    domainId: number,
    payload: { logoUrl?: string | null; bimiVmcUrl?: string | null }
  ) => {
    setSavingBranding(true);
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const res = await fetch("/api/domains", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ domainId, ...payload }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        throw new Error(data.error || "Failed to update domain branding");
      }
      await loadAll();
      window.dispatchEvent(new Event("onebox-profile-updated"));
      setStatusMsg("Domain company logo & BIMI settings saved.");
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : "Failed to save domain branding"
      );
    } finally {
      setSavingBranding(false);
    }
  };

  const handleCreateUser = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const res = await fetch("/api/users", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: userEmail,
          password: userPassword,
          displayName: userDisplayName,
          quotaMb: userQuotaMb,
          role: userRole,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        throw new Error(data.error || "Failed to create mailbox");
      }
      setUserEmail("");
      setUserPassword("");
      setShowUserPassword(false);
      setUserDisplayName("");
      setStatusMsg(
        data.stalwartSynced
          ? `Mailbox '${data.user.email}' created & synced to Stalwart.`
          : `Mailbox '${data.user.email}' created in PostgreSQL.`
      );
      await loadAll();
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : "Failed to create mailbox"
      );
    }
  };

  const handleResetPassword = async (u: UserRow) => {
    if (resetPasswordVal.length < 6) {
      setErrorMsg("New password must be at least 6 characters.");
      return;
    }
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const res = await fetch("/api/users", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          id: u.id,
          email: u.email,
          newPassword: resetPasswordVal,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        throw new Error(data.error || "Failed to reset password");
      }
      setResetUserId(null);
      setResetPasswordVal("");
      setStatusMsg(
        data.stalwartSynced
          ? `Password updated for ${u.email} (DB + Stalwart).`
          : `Password updated for ${u.email} in PostgreSQL.`
      );
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : "Failed to reset password"
      );
    }
  };

  const handleToggleUserActive = async (u: UserRow) => {
    setErrorMsg(null);
    try {
      const res = await fetch("/api/users", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: u.id, isActive: !u.is_active }),
      });
      if (res.ok) {
        await loadAll();
      }
    } catch {
      setErrorMsg("Failed to update user status.");
    }
  };

  const handleDeleteUser = async (u: UserRow) => {
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const res = await fetch("/api/users", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: u.id, email: u.email }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        throw new Error(data.error || "Failed to delete mailbox");
      }
      setStatusMsg(`Mailbox '${u.email}' deleted.`);
      await loadAll();
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : "Failed to delete mailbox"
      );
    }
  };

  const handleReportAction = async (
    item: ReportItem,
    action: "trash" | "archive"
  ) => {
    if (!item.uid || !item.folder) return;
    setErrorMsg(null);
    try {
      const res = await fetch("/api/mail/action", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          folder: item.folder,
          uids: [String(item.uid)],
          action,
        }),
      });
      if (res.ok) {
        setReports((prev) => prev.filter((r) => r.id !== item.id));
        setStatusMsg(
          action === "trash"
            ? "Report deleted from mail server."
            : "Message moved out of Spam."
        );
        await loadAll();
      }
    } catch {
      setErrorMsg("Failed to update message on server.");
    }
  };

  const filteredReports = reports.filter((r) =>
    reportFilter === "all"
      ? true
      : reportFilter === "user"
      ? r.source === "user-report"
      : reportFilter === "spam"
      ? r.type === "spam"
      : r.type === "bounce" || r.type === "failed"
  );

  const verifiedDomainsCount = domains.filter((d) => d.is_verified).length;

  if (!mounted || authState === "checking") {
    return <OneBoxLoader label="Loading Admin Portal..." />;
  }

  if (authState === "unauthenticated" || authState === "forbidden") {
    return (
      <div className="min-h-screen bg-[#f8f8f6] flex items-center justify-center p-4">
        <div className="w-full max-w-md bg-white rounded-3xl border border-[#e5e7e2] shadow-sm p-8 text-center space-y-4">
          <div className="w-12 h-12 rounded-2xl bg-[#4a007e]/10 text-[#4a007e] flex items-center justify-center mx-auto">
            <ShieldCheck className="w-6 h-6" />
          </div>
          <h1 className="text-lg font-semibold text-[#181c1a]">
            {authState === "unauthenticated"
              ? "Admin Sign-In Required"
              : "403 — Access Denied"}
          </h1>
          <p className="text-xs sm:text-sm text-[#5a655e] leading-relaxed">
            {authState === "unauthenticated"
              ? "Please sign in with an authorized administrator account to access the Admin Portal."
              : "Your account does not have administrator privileges."}
          </p>
          <div className="flex items-center justify-center gap-3 pt-2">
            <Link
              href="/inbox"
              className="px-4 py-2 rounded-full border border-[#e5e7e2] text-xs font-medium text-[#181c1a] hover:bg-[#f2f3ef]"
            >
              Back to Webmail
            </Link>
            {authState === "unauthenticated" && (
              <Link
                href="/login"
                className="px-5 py-2 rounded-full bg-[#2a7de1] hover:bg-[#1e64c2] text-white text-xs font-medium transition-colors"
              >
                Sign in
              </Link>
            )}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="h-screen w-screen flex flex-col bg-[#f8f8f6] text-[#181c1a] overflow-hidden">
      {/* Top Header */}
      <header className="h-16 px-4 sm:px-6 bg-white/90 backdrop-blur-md border-b border-[#e5e7e2] flex items-center justify-between shrink-0">
        <div className="flex items-center gap-3">
          <BrandLogo size="sm" />
          <div className="h-5 w-px bg-[#e5e7e2] hidden sm:block" />
          <div className="hidden sm:block">
            <h1 className="text-sm font-semibold text-[#181c1a]">
              Admin Portal
            </h1>
            <p className="text-[11px] text-[#5a655e]">
              Live Domains, Mailboxes & Spam Reports
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <Tooltip content="Refresh all live data" side="bottom">
            <motion.button
              {...hoverScaleProps}
              onClick={loadAll}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full border border-[#e5e7e2] bg-[#f8f8f6] text-xs font-medium text-[#181c1a] hover:border-[#2a7de1]/40 cursor-pointer"
            >
              <RefreshCw
                className={`w-3.5 h-3.5 text-[#2a7de1] ${
                  refreshing ? "animate-spin" : ""
                }`}
              />
              <span>Refresh</span>
            </motion.button>
          </Tooltip>
          <motion.div {...hoverScaleProps}>
            <Link
              href="/"
              className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-full bg-[#2a7de1] text-white text-xs font-medium hover:bg-[#4a007e] transition-colors shadow-xs"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>Open Webmail</span>
            </Link>
          </motion.div>
        </div>
      </header>

      {/* Main Layout: Sidebar + Tab Content */}
      <div className="flex-1 flex min-h-0 p-3 sm:p-4 gap-3 sm:gap-4">
        {/* Left Sidebar */}
        <aside className="w-16 sm:w-60 shrink-0 flex flex-col justify-between bg-white/85 backdrop-blur-xl rounded-3xl border border-[#e5e7e2] shadow-xs p-2.5 sm:p-3.5">
          <nav className="flex flex-col gap-1.5">
            {ADMIN_TABS.map((tab) => {
              const Icon = tab.icon;
              const isActive = activeTab === tab.id;
              const badgeCount =
                tab.id === "reports"
                  ? reportSummary.spamCount +
                    reportSummary.bounceCount +
                    reportSummary.userReportCount
                  : tab.id === "domains"
                  ? domains.length
                  : tab.id === "mailboxes"
                  ? users.length
                  : tab.id === "api-keys"
                  ? apiKeys.length
                  : 0;

              return (
                <Tooltip
                  key={tab.id}
                  content={tab.label}
                  side="right"
                  className="w-full"
                >
                  <button
                    type="button"
                    onClick={() => selectTab(tab.id)}
                    className={`relative w-full flex items-center justify-center sm:justify-between px-2.5 sm:px-3.5 h-10 rounded-2xl text-[13px] font-medium transition-colors cursor-pointer ${
                      isActive
                        ? "text-[#2a7de1] font-semibold"
                        : "text-[#5a655e] hover:text-[#181c1a] hover:bg-[#f2f3ef]/80"
                    }`}
                  >
                    {isActive && (
                      <motion.span
                        layoutId="admin-active-tab"
                        transition={springTransition}
                        className="absolute inset-0 rounded-2xl bg-[#2a7de1]/10 border border-[#2a7de1]/20"
                      />
                    )}
                    <span className="relative z-10 flex items-center gap-2.5 min-w-0">
                      <Icon
                        className={`w-4 h-4 shrink-0 ${
                          isActive ? "text-[#2a7de1]" : "text-[#5a655e]"
                        }`}
                      />
                      <span className="hidden sm:inline truncate">
                        {tab.label}
                      </span>
                    </span>
                    {badgeCount > 0 && (
                      <span
                        className={`relative z-10 hidden sm:inline-flex px-2 py-0.5 rounded-full text-[11px] font-semibold ${
                          tab.id === "reports"
                            ? "bg-[#4a007e]/10 text-[#4a007e]"
                            : isActive
                            ? "bg-[#2a7de1] text-white"
                            : "bg-[#f2f3ef] text-[#181c1a]"
                        }`}
                      >
                        {badgeCount}
                      </span>
                    )}
                  </button>
                </Tooltip>
              );
            })}
          </nav>

          {/* Live Session Info */}
          <div className="hidden sm:block p-3 rounded-2xl bg-[#f8f8f6] border border-[#e5e7e2] text-[11px] space-y-1">
            <p className="font-semibold text-[#181c1a]">Live Telemetry</p>
            <p className="text-[#5a655e] truncate">
              {reportAuth && reportAccount
                ? `IMAP: ${reportAccount}`
                : "Sign in on Webmail for IMAP"}
            </p>
          </div>
        </aside>

        {/* Right Tab Content Workspace */}
        <main className="flex-1 min-w-0 overflow-y-auto pr-1 space-y-4">
          <AnimatePresence>
            {(statusMsg || errorMsg) && (
              <motion.div
                initial={{ opacity: 0, y: 16, scale: 0.96 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: 12, scale: 0.96 }}
                transition={{ type: "spring", stiffness: 420, damping: 32 }}
                className="fixed bottom-5 right-4 sm:right-5 z-[90] flex flex-col gap-2 max-w-[calc(100vw-2rem)] sm:max-w-md"
              >
                {statusMsg && (
                  <div className="flex items-center gap-3 px-3.5 py-2.5 rounded-2xl bg-white/95 backdrop-blur-md text-[#181c1a] shadow-[0_12px_32px_rgba(24,28,26,0.12)] border border-[#e5e7e2] text-xs sm:text-[13px] font-medium">
                    <span className="w-8 h-8 rounded-full bg-[#046638]/10 text-[#046638] flex items-center justify-center shrink-0">
                      <CheckCircle2 className="w-4 h-4" />
                    </span>
                    <span className="flex-1 min-w-0">{statusMsg}</span>
                    <button
                      type="button"
                      onClick={() => setStatusMsg(null)}
                      aria-label="Dismiss"
                      className="p-1.5 rounded-full hover:bg-[#f2f3ef] text-[#5a655e] hover:text-[#181c1a] cursor-pointer transition-colors shrink-0"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                )}
                {errorMsg && (
                  <div className="flex items-center gap-3 px-3.5 py-2.5 rounded-2xl bg-white/95 backdrop-blur-md text-[#181c1a] shadow-[0_12px_32px_rgba(24,28,26,0.12)] border border-rose-200 text-xs sm:text-[13px] font-medium">
                    <span className="w-8 h-8 rounded-full bg-rose-500/10 text-rose-600 flex items-center justify-center shrink-0">
                      <XCircle className="w-4 h-4" />
                    </span>
                    <span className="flex-1 min-w-0">{errorMsg}</span>
                    <button
                      type="button"
                      onClick={() => setErrorMsg(null)}
                      aria-label="Dismiss"
                      className="p-1.5 rounded-full hover:bg-[#f2f3ef] text-[#5a655e] hover:text-[#181c1a] cursor-pointer transition-colors shrink-0"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                )}
              </motion.div>
            )}
          </AnimatePresence>

          <AnimatePresence mode="wait">
            {/* TAB 1: DASHBOARD */}
            {activeTab === "dashboard" && (
              <motion.div
                key="dashboard"
                variants={paneVariants}
                initial="initial"
                animate="animate"
                exit="exit"
                className="space-y-4"
              >
                {/* Top Summary KPI Cards */}
                <section className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
                  <div
                    onClick={() => selectTab("domains")}
                    className="bg-white/90 rounded-3xl border border-[#e5e7e2] p-5 shadow-xs hover:border-[#2a7de1]/35 cursor-pointer transition-colors"
                  >
                    <div className="flex items-center justify-between text-xs font-medium text-[#5a655e] mb-2">
                      <span>Domains</span>
                      <Globe className="w-4 h-4 text-[#2a7de1]" />
                    </div>
                    <p className="text-2xl font-semibold text-[#181c1a]">
                      {domains.length}
                    </p>
                    <p className="text-[11px] text-[#046638] mt-1 font-medium">
                      {verifiedDomainsCount} verified via DNS
                    </p>
                  </div>

                  <div
                    onClick={() => selectTab("mailboxes")}
                    className="bg-white/90 rounded-3xl border border-[#e5e7e2] p-5 shadow-xs hover:border-[#2a7de1]/35 cursor-pointer transition-colors"
                  >
                    <div className="flex items-center justify-between text-xs font-medium text-[#5a655e] mb-2">
                      <span>Mailboxes</span>
                      <Users className="w-4 h-4 text-[#046638]" />
                    </div>
                    <p className="text-2xl font-semibold text-[#181c1a]">
                      {users.length}
                    </p>
                    <p className="text-[11px] text-[#5a655e] mt-1">
                      Active accounts in virtual_users
                    </p>
                  </div>

                  <div
                    onClick={() => {
                      setReportFilter("spam");
                      selectTab("reports");
                    }}
                    className="bg-white/90 rounded-3xl border border-[#e5e7e2] p-5 shadow-xs hover:border-[#4a007e]/35 cursor-pointer transition-colors"
                  >
                    <div className="flex items-center justify-between text-xs font-medium text-[#5a655e] mb-2">
                      <span>Spam & Bounces</span>
                      <AlertOctagon className="w-4 h-4 text-[#4a007e]" />
                    </div>
                    <p className="text-2xl font-semibold text-[#4a007e]">
                      {reportSummary.spamCount +
                        reportSummary.bounceCount +
                        reportSummary.userReportCount}
                    </p>
                    <p className="text-[11px] text-[#5a655e] mt-1">
                      {reportSummary.userReportCount} user reports •{" "}
                      {reportSummary.spamCount} spam •{" "}
                      {reportSummary.bounceCount} bounces
                    </p>
                  </div>

                  <div
                    onClick={() => {
                      setReportFilter("sent");
                      selectTab("reports");
                    }}
                    className="bg-white/90 rounded-3xl border border-[#e5e7e2] p-5 shadow-xs hover:border-[#046638]/35 cursor-pointer transition-colors"
                  >
                    <div className="flex items-center justify-between text-xs font-medium text-[#5a655e] mb-2">
                      <span>Sent Mail Logs</span>
                      <MailCheck className="w-4 h-4 text-[#046638]" />
                    </div>
                    <p className="text-2xl font-semibold text-[#046638]">
                      {reportSummary.sentCount}
                    </p>
                    <p className="text-[11px] text-[#5a655e] mt-1">
                      Logged outbound deliveries
                    </p>
                  </div>
                </section>

                {/* Live Infrastructure Health */}
                <section className="bg-white/90 rounded-3xl border border-[#e5e7e2] p-5 shadow-xs space-y-3">
                  <div className="flex items-center gap-2">
                    <Server className="w-4 h-4 text-[#2a7de1]" />
                    <h2 className="text-sm font-semibold text-[#181c1a]">
                      Live Infrastructure Health
                    </h2>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                    <div className="p-3.5 rounded-2xl bg-[#f8f8f6] border border-[#e5e7e2]">
                      <div className="flex items-center gap-2 text-xs text-[#5a655e] mb-1">
                        <Database className="w-3.5 h-3.5 text-[#2a7de1]" />
                        <span>PostgreSQL (Neon)</span>
                      </div>
                      <p className="text-sm font-semibold capitalize text-[#181c1a]">
                        {health?.services?.postgres || "Checking..."}
                      </p>
                    </div>
                    <div className="p-3.5 rounded-2xl bg-[#f8f8f6] border border-[#e5e7e2]">
                      <div className="flex items-center gap-2 text-xs text-[#5a655e] mb-1">
                        <ShieldCheck className="w-3.5 h-3.5 text-[#046638]" />
                        <span>Redis (Upstash)</span>
                      </div>
                      <p className="text-sm font-semibold capitalize text-[#181c1a]">
                        {health?.services?.redis || "Checking..."}
                      </p>
                    </div>
                    <div className="p-3.5 rounded-2xl bg-[#f8f8f6] border border-[#e5e7e2]">
                      <p className="text-xs text-[#5a655e] mb-1">Outbound SMTP</p>
                      <p className="text-sm font-semibold truncate text-[#181c1a]">
                        {health?.services
                          ? `${health.services.smtpHost}:${health.services.smtpPort}`
                          : "—"}
                      </p>
                    </div>
                    <div className="p-3.5 rounded-2xl bg-[#f8f8f6] border border-[#e5e7e2]">
                      <p className="text-xs text-[#5a655e] mb-1">Inbound IMAP</p>
                      <p className="text-sm font-semibold truncate text-[#181c1a]">
                        {health?.services
                          ? `${health.services.imapHost}:${health.services.imapPort}`
                          : "—"}
                      </p>
                    </div>
                  </div>
                </section>

                {/* Recent Live Reports Preview */}
                <section className="bg-white/90 rounded-3xl border border-[#e5e7e2] p-5 shadow-xs space-y-3">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <AlertOctagon className="w-4 h-4 text-[#4a007e]" />
                      <h2 className="text-sm font-semibold text-[#181c1a]">
                        Recent Spam & Delivery Events
                      </h2>
                    </div>
                    <button
                      type="button"
                      onClick={() => selectTab("reports")}
                      className="text-xs font-medium text-[#2a7de1] hover:underline cursor-pointer"
                    >
                      View all →
                    </button>
                  </div>

                  {reports.length === 0 ? (
                    <p className="text-xs text-[#5a655e] py-4">
                      No spam, bounce, or mail log events recorded yet.
                    </p>
                  ) : (
                    <div className="divide-y divide-[#f2f3ef] border border-[#e5e7e2] rounded-2xl">
                      {reports.slice(0, 5).map((r) => (
                        <div
                          key={r.id}
                          className="px-4 py-2.5 flex items-center justify-between gap-3 text-xs"
                        >
                          <div className="min-w-0 flex items-center gap-2.5">
                            <span
                              className={`px-2 py-0.5 rounded-full text-[10px] font-semibold uppercase shrink-0 ${
                                r.type === "spam"
                                  ? "bg-[#4a007e]/10 text-[#4a007e]"
                                  : r.type === "bounce" || r.type === "failed"
                                  ? "bg-[#2a7de1]/10 text-[#2a7de1]"
                                  : "bg-[#046638]/10 text-[#046638]"
                              }`}
                            >
                              {r.type}
                            </span>
                            <span className="font-medium text-[#181c1a] truncate">
                              {r.subject}
                            </span>
                            <span className="text-[#5a655e] truncate hidden md:inline">
                              ({r.sender})
                            </span>
                          </div>
                          <span className="text-[11px] text-[#5a655e] shrink-0">
                            {r.timestamp
                              ? new Date(r.timestamp).toLocaleString([], {
                                  month: "short",
                                  day: "numeric",
                                  hour: "2-digit",
                                  minute: "2-digit",
                                })
                              : ""}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </section>
              </motion.div>
            )}

            {/* TAB 2: DOMAINS & DNS */}
            {activeTab === "domains" && (
              <motion.section
                key="domains"
                variants={paneVariants}
                initial="initial"
                animate="animate"
                exit="exit"
                className="bg-white/90 rounded-3xl border border-[#e5e7e2] shadow-xs p-5 sm:p-6 space-y-4"
              >
                <div className="flex items-center gap-2">
                  <Globe className="w-4 h-4 text-[#2a7de1]" />
                  <h2 className="text-sm font-semibold text-[#181c1a]">
                    Virtual Domains & Live DNS Verification
                  </h2>
                </div>

                <form onSubmit={handleAddDomain} className="flex flex-wrap gap-2 max-w-2xl">
                  <input
                    type="text"
                    required
                    value={newDomain}
                    onChange={(e) => setNewDomain(e.target.value)}
                    placeholder="kalpitevolution.in"
                    className="flex-1 min-w-[180px] px-3.5 py-2 text-sm rounded-xl border border-[#e5e7e2] focus:border-[#2a7de1] focus:outline-none"
                  />
                  <CustomSelect<"default" | "starter" | "business" | "pro">
                    value={newDomainPlan}
                    onChange={(val) => setNewDomainPlan(val)}
                    className="min-w-[210px]"
                    options={[
                      { value: "default", label: "Default (10 users · 10 GB)" },
                      { value: "starter", label: "Starter (5 users · 25 GB)" },
                      { value: "business", label: "Business (50 users · 1,500 GB)" },
                      { value: "pro", label: "Pro (200 users · 20 TB)" },
                    ]}
                  />
                  <button
                    type="submit"
                    className="px-5 py-2 rounded-full bg-[#2a7de1] hover:bg-[#1e64c2] text-white text-xs font-medium cursor-pointer transition-colors"
                  >
                    Add Domain
                  </button>
                </form>

                <div className="divide-y divide-[#f2f3ef] border border-[#e5e7e2] rounded-2xl">
                  {initialLoading ? (
                    <div className="p-4 space-y-2">
                      {[0, 1].map((i) => (
                        <div key={i} className="h-9 rounded-xl bg-[#f2f3ef] animate-pulse" />
                      ))}
                    </div>
                  ) : domains.length === 0 ? (
                    <p className="p-5 text-xs text-[#5a655e]">
                      No domains registered yet. Add a domain above.
                    </p>
                  ) : (
                    domains.map((d) => (
                      <div
                        key={d.id}
                        className="px-4 py-3 flex items-center justify-between gap-2"
                      >
                        <div className="flex items-center gap-2.5 flex-wrap">
                          {d.logo_url ? (
                            // eslint-disable-next-line @next/next/no-img-element
                            <img
                              src={d.logo_url}
                              alt={`${d.name} logo`}
                              className="w-7 h-7 rounded-full object-cover border border-[#e5e7e2] bg-white shrink-0"
                            />
                          ) : d.is_verified ? (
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
                            {((d.allocated_quota_mb || 0) / 1024).toFixed(1)} /{" "}
                            {((d.storage_limit_mb || 10240) / 1024).toFixed(1)} GB
                          </span>
                        </div>
                        <div className="flex items-center gap-2 flex-wrap">
                          <button
                            type="button"
                            onClick={() => {
                              if (editingDomainLimits?.id === d.id) {
                                setEditingDomainLimits(null);
                              } else {
                                setEditingDomainLimits({
                                  id: d.id,
                                  name: d.name,
                                  maxUsers: d.max_users ?? 10,
                                  storageGb: Math.max(
                                    1,
                                    Math.round(((d.storage_limit_mb ?? 10240) / 1024) * 10) / 10
                                  ),
                                });
                              }
                            }}
                            className="px-3.5 py-1.5 rounded-full border border-[#e5e7e2] hover:border-[#2a7de1]/40 bg-white text-xs font-medium text-[#181c1a] cursor-pointer"
                          >
                            {editingDomainLimits?.id === d.id
                              ? "Hide Limits"
                              : "Edit Limits"}
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              if (brandingDomain === d.name) {
                                setBrandingDomain(null);
                              } else {
                                setBrandingDomain(d.name);
                                setLogoUrlInput(
                                  d.logo_url && /^https:\/\//i.test(d.logo_url)
                                    ? d.logo_url
                                    : ""
                                );
                                setBimiVmcInput(d.bimi_vmc_url || "");
                              }
                            }}
                            className="px-3.5 py-1.5 rounded-full border border-[#e5e7e2] hover:border-[#046638]/40 bg-white text-xs font-medium text-[#046638] cursor-pointer"
                          >
                            {brandingDomain === d.name
                              ? "Hide Logo"
                              : "Logo & BIMI"}
                          </button>
                          <button
                            type="button"
                            onClick={async () => {
                              if (dnsGuideDomain === d.name) {
                                setDnsGuideDomain(null);
                                return;
                              }
                              setDnsGuideDomain(d.name);
                              setDnsGuideData(null);
                              setDnsGuideLoading(true);
                              try {
                                const res = await fetch(
                                  `/api/domains/records?domain=${encodeURIComponent(d.name)}`,
                                  { cache: "no-store" }
                                );
                                const data = await res.json().catch(() => null);
                                if (res.ok && data?.ok) {
                                  setDnsGuideData({
                                    domain: d.name,
                                    source: data.source || "fallback",
                                    dkimRecords: Array.isArray(data.dkimRecords)
                                      ? data.dkimRecords
                                      : [],
                                    warning: data.warning,
                                  });
                                }
                              } finally {
                                setDnsGuideLoading(false);
                              }
                            }}
                            className="px-3.5 py-1.5 rounded-full border border-[#e5e7e2] hover:border-[#2a7de1]/40 bg-white text-xs font-medium text-[#2a7de1] cursor-pointer"
                          >
                            {dnsGuideDomain === d.name
                              ? "Hide Records"
                              : "DNS Records"}
                          </button>
                          <button
                            type="button"
                            onClick={() => handleVerifyDns(d.name)}
                            disabled={verifyingDomain === d.name}
                            className="px-3.5 py-1.5 rounded-full border border-[#e5e7e2] hover:border-[#2a7de1]/40 bg-[#f8f8f6] text-xs font-medium text-[#181c1a] cursor-pointer"
                          >
                            {verifyingDomain === d.name
                              ? "Checking..."
                              : "Verify DNS"}
                          </button>
                          <Tooltip content={`Delete ${d.name} & all its mailboxes`} side="top">
                            <button
                              type="button"
                              disabled={deletingDomainId === d.id}
                              onClick={() =>
                                setConfirmDelete({
                                  type: "domain",
                                  id: d.id,
                                  name: d.name,
                                  mailboxCount: d.mailbox_count ?? 0,
                                })
                              }
                              className="p-1.5 rounded-full border border-[#f2d0ce] bg-[#fef3f2] hover:bg-[#fee4e2] text-[#b42318] disabled:opacity-50 cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </Tooltip>
                        </div>
                      </div>
                    ))
                  )}
                </div>

                {editingDomainLimits && (
                  <div className="p-4 rounded-2xl bg-[#f8f8f6] border border-[#e5e7e2] space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <p className="text-xs font-semibold text-[#181c1a]">
                          Edit Limits for {editingDomainLimits.name}
                        </p>
                        <p className="text-[11px] text-[#5a655e]">
                          Control how many mailboxes can be created and total domain storage (GB).
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => setEditingDomainLimits(null)}
                        className="text-[11px] text-[#5a655e] hover:text-[#181c1a] cursor-pointer"
                      >
                        Close
                      </button>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-end">
                      <label className="space-y-1 text-xs">
                        <span className="font-medium text-[#181c1a]">Max Emails Allowed</span>
                        <input
                          type="number"
                          min={1}
                          max={10000}
                          value={editingDomainLimits.maxUsers}
                          onChange={(e) =>
                            setEditingDomainLimits((prev) =>
                              prev
                                ? {
                                    ...prev,
                                    maxUsers: Math.max(1, Number(e.target.value || 1)),
                                  }
                                : prev
                            )
                          }
                          className="w-full px-3 py-2 rounded-xl border border-[#e5e7e2] bg-white text-xs focus:border-[#2a7de1] focus:outline-none"
                        />
                      </label>
                      <label className="space-y-1 text-xs">
                        <span className="font-medium text-[#181c1a]">Domain Storage (GB)</span>
                        <input
                          type="number"
                          min={1}
                          step="1"
                          value={editingDomainLimits.storageGb}
                          onChange={(e) =>
                            setEditingDomainLimits((prev) =>
                              prev
                                ? {
                                    ...prev,
                                    storageGb: Math.max(1, Number(e.target.value || 1)),
                                  }
                                : prev
                            )
                          }
                          className="w-full px-3 py-2 rounded-xl border border-[#e5e7e2] bg-white text-xs focus:border-[#2a7de1] focus:outline-none"
                        />
                      </label>
                      <button
                        type="button"
                        disabled={savingDomainLimits}
                        onClick={async () => {
                          if (!editingDomainLimits) return;
                          setSavingDomainLimits(true);
                          setErrorMsg(null);
                          setStatusMsg(null);
                          try {
                            const res = await fetch("/api/domains", {
                              method: "PATCH",
                              headers: { "Content-Type": "application/json" },
                              body: JSON.stringify({
                                domainId: editingDomainLimits.id,
                                maxUsers: editingDomainLimits.maxUsers,
                                storageLimitMb: Math.round(
                                  editingDomainLimits.storageGb * 1024
                                ),
                              }),
                            });
                            const data = await res.json().catch(() => null);
                            if (!res.ok || !data?.ok) {
                              throw new Error(data?.error || "Failed to update domain limits");
                            }
                            setStatusMsg(
                              `Updated '${editingDomainLimits.name}' limits (${editingDomainLimits.maxUsers} emails, ${editingDomainLimits.storageGb} GB).`
                            );
                            setEditingDomainLimits(null);
                            await loadAll();
                          } catch (err) {
                            setErrorMsg(
                              err instanceof Error
                                ? err.message
                                : "Failed to update domain limits"
                            );
                          } finally {
                            setSavingDomainLimits(false);
                          }
                        }}
                        className="px-4 py-2 rounded-full bg-[#2a7de1] hover:bg-[#1e64c2] disabled:opacity-50 text-white text-xs font-medium cursor-pointer"
                      >
                        {savingDomainLimits ? "Saving..." : "Save Limits"}
                      </button>
                    </div>
                  </div>
                )}

                {brandingDomain && (() => {
                  const targetDomain = domains.find((item) => item.name === brandingDomain);
                  if (!targetDomain) return null;
                  const origin =
                    typeof window !== "undefined"
                      ? window.location.origin
                      : "https://webmail.kalpitevolution.in";
                  const publicLogoUrl =
                    targetDomain.logo_url && /^https:\/\//i.test(targetDomain.logo_url)
                      ? targetDomain.logo_url
                      : `${origin}/api/domains/logo/${encodeURIComponent(targetDomain.name)}`;
                  const bimiValue = `v=BIMI1; l=${publicLogoUrl};${
                    targetDomain.bimi_vmc_url ? ` a=${targetDomain.bimi_vmc_url};` : ""
                  }`;
                  return (
                    <div className="p-4 rounded-2xl bg-[#f8f8f6] border border-[#e5e7e2] space-y-3.5">
                      <div className="flex flex-wrap items-center justify-between gap-3">
                        <div className="flex items-center gap-3">
                          <div className="w-12 h-12 rounded-full bg-white border border-[#e5e7e2] flex items-center justify-center overflow-hidden shrink-0">
                            {targetDomain.logo_url ? (
                              // eslint-disable-next-line @next/next/no-img-element
                              <img
                                src={targetDomain.logo_url}
                                alt={`${targetDomain.name} logo`}
                                className="w-full h-full object-cover"
                              />
                            ) : (
                              <span className="text-sm font-semibold text-[#2a7de1]">
                                {targetDomain.name.slice(0, 2).toUpperCase()}
                              </span>
                            )}
                          </div>
                          <div>
                            <p className="text-xs font-semibold text-[#181c1a]">
                              Company Logo &amp; BIMI for {targetDomain.name}
                            </p>
                            <p className="text-[11px] text-[#5a655e]">
                              Every mailbox on @{targetDomain.name} automatically uses this logo as its default OneBox avatar.
                            </p>
                          </div>
                        </div>

                        <div className="flex items-center gap-2">
                          <label className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-[#2a7de1] hover:bg-[#1e64c2] text-white text-xs font-medium cursor-pointer transition-colors">
                            <Upload className="w-3.5 h-3.5" />
                            <span>{savingBranding ? "Saving..." : "Upload Logo (SVG/PNG)"}</span>
                            <input
                              type="file"
                              accept="image/svg+xml,image/png,image/jpeg,image/webp"
                              className="hidden"
                              disabled={savingBranding}
                              onChange={async (e) => {
                                const file = e.target.files?.[0];
                                e.target.value = "";
                                if (!file) return;
                                try {
                                  const dataUrl = await readLogoFileAsDataUrl(file);
                                  await handleSaveDomainBranding(targetDomain.id, {
                                    logoUrl: dataUrl,
                                  });
                                } catch (err) {
                                  setErrorMsg(
                                    err instanceof Error
                                      ? err.message
                                      : "Failed to process logo."
                                  );
                                }
                              }}
                            />
                          </label>
                          {targetDomain.logo_url && (
                            <button
                              type="button"
                              disabled={savingBranding}
                              onClick={() =>
                                handleSaveDomainBranding(targetDomain.id, {
                                  logoUrl: null,
                                })
                              }
                              className="px-3 py-1.5 rounded-full border border-[#e5e7e2] bg-white hover:bg-[#f2f3ef] text-xs font-medium text-[#5a655e] cursor-pointer"
                            >
                              Remove
                            </button>
                          )}
                        </div>
                      </div>

                      <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                        <div>
                          <label className="block text-[11px] font-medium text-[#5a655e] mb-1">
                            Or HTTPS Logo URL (SVG Tiny-PS recommended for BIMI)
                          </label>
                          <input
                            type="url"
                            value={logoUrlInput}
                            onChange={(e) => setLogoUrlInput(e.target.value)}
                            placeholder={`https://${targetDomain.name}/logo.svg`}
                            className="w-full px-3 py-2 text-xs rounded-xl bg-white border border-[#e5e7e2] focus:border-[#2a7de1] focus:outline-none"
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] font-medium text-[#5a655e] mb-1">
                            VMC Certificate URL (Optional — required by Gmail for BIMI)
                          </label>
                          <input
                            type="url"
                            value={bimiVmcInput}
                            onChange={(e) => setBimiVmcInput(e.target.value)}
                            placeholder={`https://${targetDomain.name}/vmc.pem`}
                            className="w-full px-3 py-2 text-xs rounded-xl bg-white border border-[#e5e7e2] focus:border-[#2a7de1] focus:outline-none"
                          />
                        </div>
                      </div>

                      <div className="flex justify-end">
                        <button
                          type="button"
                          disabled={savingBranding}
                          onClick={() =>
                            handleSaveDomainBranding(targetDomain.id, {
                              ...(logoUrlInput.trim()
                                ? { logoUrl: logoUrlInput.trim() }
                                : {}),
                              bimiVmcUrl: bimiVmcInput.trim() || null,
                            })
                          }
                          className="px-4 py-1.5 rounded-full bg-[#046638] hover:bg-[#03522d] disabled:opacity-50 text-white text-xs font-medium cursor-pointer transition-colors"
                        >
                          Save URLs
                        </button>
                      </div>

                      <div className="p-3 rounded-xl bg-white border border-[#e5e7e2] space-y-2">
                        <div className="flex items-center justify-between gap-2">
                          <div>
                            <p className="text-xs font-semibold text-[#181c1a]">
                              Ready-to-Copy BIMI DNS Record
                            </p>
                            <p className="text-[11px] text-[#5a655e]">
                              Requires DMARC <code className="font-mono">p=quarantine</code> or <code className="font-mono">p=reject</code>. Gmail requires SVG Tiny-PS + VMC certificate.
                            </p>
                          </div>
                          <button
                            type="button"
                            onClick={() => {
                              const bimiTxt = [
                                `BIMI DNS Record for ${targetDomain.name}`,
                                `Type: TXT`,
                                `Host / Name: default._bimi`,
                                `Value: ${bimiValue}`,
                              ].join("\n");
                              void navigator.clipboard.writeText(bimiTxt);
                              setCopiedBimiDomain(targetDomain.name);
                              setTimeout(() => setCopiedBimiDomain(null), 2500);
                            }}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-[#2a7de1] hover:bg-[#1e64c2] text-white text-xs font-medium cursor-pointer shrink-0"
                          >
                            {copiedBimiDomain === targetDomain.name ? (
                              <>
                                <Check className="w-3.5 h-3.5" /> Copied
                              </>
                            ) : (
                              <>
                                <Copy className="w-3.5 h-3.5" /> Copy BIMI
                              </>
                            )}
                          </button>
                        </div>
                        <pre className="p-2.5 rounded-lg bg-[#f8f8f6] border border-[#e5e7e2] text-[11px] text-[#181c1a] overflow-x-auto">
{`Type: TXT
Host: default._bimi
Value: ${bimiValue}`}
                        </pre>
                      </div>
                    </div>
                  );
                })()}

                {dnsGuideDomain && (() => {
                  const mailHost =
                    health?.services?.smtpHost &&
                    health.services.smtpHost !== "localhost"
                      ? health.services.smtpHost
                      : "mail.kalpitevolution.in";
                  const dkimList =
                    dnsGuideData?.domain === dnsGuideDomain
                      ? dnsGuideData.dkimRecords
                      : [];
                  const copyLines = [
                    `DNS Records for ${dnsGuideDomain}`,
                    `----------------------------------------`,
                    ``,
                    `1. MX Record`,
                    `Type: MX`,
                    `Host / Name: @`,
                    `Value / Points to: ${mailHost}`,
                    `Priority: 10`,
                    ``,
                    `2. SPF Record (Amazon SES + Mail Server)`,
                    `Type: TXT`,
                    `Host / Name: @`,
                    `Value: v=spf1 include:amazonses.com mx a:${mailHost} ip4:13.126.59.24 -all`,
                    ``,
                    `3. DMARC Record`,
                    `Type: TXT`,
                    `Host / Name: _dmarc`,
                    `Value: v=DMARC1; p=quarantine; rua=mailto:postmaster@${dnsGuideDomain}`,
                    ``,
                    `4. SES Bounce MX Record (MAIL FROM)`,
                    `Type: MX`,
                    `Host / Name: bounce`,
                    `Value / Points to: feedback-smtp.ap-south-1.amazonaws.com`,
                    `Priority: 10`,
                    ``,
                    `5. SES Bounce SPF Record`,
                    `Type: TXT`,
                    `Host / Name: bounce`,
                    `Value: v=spf1 include:amazonses.com ~all`,
                    ``,
                    `6. Autoconfig CNAME (Mobile / Thunderbird)`,
                    `Type: CNAME`,
                    `Host / Name: autoconfig`,
                    `Value / Points to: ${mailHost}`,
                    ``,
                    `7. Autodiscover CNAME (Outlook)`,
                    `Type: CNAME`,
                    `Host / Name: autodiscover`,
                    `Value / Points to: ${mailHost}`,
                    ...(dkimList.length > 0
                      ? dkimList.flatMap((dk, idx) => [
                          ``,
                          `${8 + idx}. DKIM Record (${dk.algorithm})`,
                          `Type: TXT`,
                          `Host / Name: ${dk.host}`,
                          `Value: ${dk.value}`,
                        ])
                      : [
                          ``,
                          `8. DKIM Record`,
                          `Type: TXT`,
                          `Host / Name: <selector>._domainkey`,
                          `Value: <Paste v=DKIM1; ... from Stalwart>`,
                        ]),
                    ``,
                    `Note: If relaying outbound via Amazon SES, also add the 3 SES Easy DKIM CNAME records (<token>._domainkey -> <token>.dkim.amazonses.com) from AWS SES Console.`,
                  ].join("\n");

                  return (
                    <div className="p-4 rounded-2xl bg-[#f8f8f6] border border-[#e5e7e2] space-y-2.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <p className="text-xs font-semibold text-[#181c1a]">
                            Client DNS Records for {dnsGuideDomain}
                          </p>
                          <p className="text-[11px] text-[#5a655e]">
                            {dnsGuideLoading
                              ? "Fetching DKIM records from Stalwart..."
                              : dkimList.length > 0
                              ? `Includes ${dkimList.length} DKIM key(s) (${dnsGuideData?.source === "cache" ? "cached" : "live from Stalwart"}).`
                              : "Copy and share with the domain owner."}
                          </p>
                        </div>
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            disabled={dnsGuideLoading}
                            onClick={async () => {
                              setDnsGuideLoading(true);
                              try {
                                const res = await fetch(
                                  `/api/domains/records?domain=${encodeURIComponent(dnsGuideDomain)}&refresh=1`,
                                  { cache: "no-store" }
                                );
                                const data = await res.json().catch(() => null);
                                if (res.ok && data?.ok) {
                                  setDnsGuideData({
                                    domain: dnsGuideDomain,
                                    source: data.source || "fallback",
                                    dkimRecords: Array.isArray(data.dkimRecords)
                                      ? data.dkimRecords
                                      : [],
                                    warning: data.warning,
                                  });
                                }
                              } finally {
                                setDnsGuideLoading(false);
                              }
                            }}
                            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full border border-[#e5e7e2] bg-white hover:bg-[#f2f3ef] disabled:opacity-50 text-xs font-medium text-[#181c1a] cursor-pointer transition-colors"
                          >
                            <RefreshCw className={`w-3 h-3 ${dnsGuideLoading ? "animate-spin" : ""}`} />
                            <span>Sync Stalwart</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              void navigator.clipboard.writeText(copyLines);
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
                      </div>

                      {dnsGuideData?.domain === dnsGuideDomain && dnsGuideData.warning && (
                        <p className="text-[11px] text-amber-800 bg-amber-50 border border-amber-200 rounded-xl px-3 py-2">
                          {dnsGuideData.warning}
                        </p>
                      )}

                      <pre className="p-3 rounded-xl bg-white border border-[#e5e7e2] text-[11px] text-[#181c1a] overflow-x-auto leading-relaxed whitespace-pre-wrap break-all">
                        {copyLines}
                      </pre>
                    </div>
                  );
                })()}

                {dnsResult && (
                  <div className="p-4 rounded-2xl bg-[#f8f8f6] border border-[#e5e7e2] text-xs space-y-1.5">
                    <p className="font-semibold text-[#181c1a]">
                      Live DNS Results for {dnsResult.domain}
                    </p>
                    <p>
                      MX:{" "}
                      <span
                        className={
                          dnsResult.mx.valid
                            ? "text-[#046638] font-medium"
                            : "text-[#4a007e] font-medium"
                        }
                      >
                        {dnsResult.mx.valid
                          ? dnsResult.mx.records.join(", ")
                          : "Missing"}
                      </span>
                    </p>
                    <p>
                      SPF:{" "}
                      <span
                        className={
                          dnsResult.spf.valid
                            ? "text-[#046638] font-medium"
                            : "text-[#4a007e] font-medium"
                        }
                      >
                        {dnsResult.spf.record || "Missing"}
                      </span>
                    </p>
                    <p>
                      DMARC:{" "}
                      <span
                        className={
                          dnsResult.dmarc.valid
                            ? "text-[#046638] font-medium"
                            : "text-[#4a007e] font-medium"
                        }
                      >
                        {dnsResult.dmarc.record || "Missing"}
                      </span>
                    </p>
                    <p>
                      DKIM ({dnsResult.dkim.selector}):{" "}
                      <span
                        className={
                          dnsResult.dkim.valid
                            ? "text-[#046638] font-medium"
                            : "text-[#4a007e] font-medium"
                        }
                      >
                        {dnsResult.dkim.valid ? "Found" : "Missing"}
                      </span>
                    </p>
                  </div>
                )}
              </motion.section>
            )}

            {/* TAB 3: MAILBOXES */}
            {activeTab === "mailboxes" && (
              <motion.section
                key="mailboxes"
                variants={paneVariants}
                initial="initial"
                animate="animate"
                exit="exit"
                className="bg-white/90 rounded-3xl border border-[#e5e7e2] shadow-xs p-5 sm:p-6 space-y-4"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <UserPlus className="w-4 h-4 text-[#2a7de1]" />
                    <h2 className="text-sm font-semibold text-[#181c1a]">
                      Create Business Mailbox (virtual_users)
                    </h2>
                  </div>
                  <span
                    className={`px-2.5 py-1 rounded-full text-[11px] font-medium ${
                      stalwartApiConfigured
                        ? "bg-[#046638]/10 text-[#046638]"
                        : "bg-[#f2f3ef] text-[#5a655e]"
                    }`}
                  >
                    {stalwartApiConfigured
                      ? "Stalwart API Sync: Connected"
                      : "DB Mode (set STALWART_API_URL to auto-sync)"}
                  </span>
                </div>

                <form onSubmit={handleCreateUser} className="space-y-3">
                  {domains.length > 0 && (
                    <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                      <span className="text-[#5a655e]">Quick domain:</span>
                      {domains.map((d) => (
                        <button
                          key={d.id}
                          type="button"
                          onClick={() => {
                            const local = (
                              userEmail.split("@")[0] || "user"
                            ).trim();
                            setUserEmail(`${local}@${d.name}`);
                          }}
                          className="px-2.5 py-0.5 rounded-full bg-[#f2f3ef] hover:bg-[#2a7de1]/10 text-[#2a7de1] font-medium cursor-pointer transition-colors"
                        >
                          @{d.name}
                        </button>
                      ))}
                    </div>
                  )}

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <input
                      type="email"
                      autoComplete="off"
                      required
                      value={userEmail}
                      onChange={(e) => setUserEmail(e.target.value)}
                      placeholder="user@kalpitevolution.in"
                      className="px-3.5 py-2 text-sm rounded-xl border border-[#e5e7e2] focus:border-[#2a7de1] focus:outline-none"
                    />
                    <div className="flex items-center px-3.5 py-2 rounded-xl border border-[#e5e7e2] focus-within:border-[#2a7de1] bg-white">
                      <input
                        type={showUserPassword ? "text" : "password"}
                        autoComplete="new-password"
                        required
                        value={userPassword}
                        onChange={(e) => setUserPassword(e.target.value)}
                        placeholder="Password (min 6 chars)"
                        className="w-full text-sm focus:outline-none"
                      />
                      <Tooltip
                        content={
                          showUserPassword ? "Hide password" : "Show password"
                        }
                        side="top"
                      >
                        <button
                          type="button"
                          onClick={() => setShowUserPassword((v) => !v)}
                          className="p-1 rounded-full hover:bg-[#f2f3ef] text-[#5a655e] hover:text-[#2a7de1] cursor-pointer shrink-0"
                        >
                          {showUserPassword ? (
                            <EyeOff className="w-4 h-4" />
                          ) : (
                            <Eye className="w-4 h-4" />
                          )}
                        </button>
                      </Tooltip>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <input
                      type="text"
                      value={userDisplayName}
                      onChange={(e) => setUserDisplayName(e.target.value)}
                      placeholder="Display Name"
                      className="px-3.5 py-2 text-sm rounded-xl border border-[#e5e7e2] focus:border-[#2a7de1] focus:outline-none"
                    />
                    <div className="flex items-center rounded-xl border border-[#e5e7e2] focus-within:border-[#2a7de1] bg-white overflow-hidden">
                      <input
                        type="number"
                        min={1}
                        step={userQuotaUnit === "gb" ? "0.5" : "50"}
                        value={userQuotaInput}
                        onChange={(e) => {
                          const raw = e.target.value;
                          setUserQuotaInput(raw);
                          const num = Number(raw);
                          if (Number.isFinite(num) && num > 0) {
                            setUserQuotaMb(
                              userQuotaUnit === "gb"
                                ? Math.round(num * 1024)
                                : Math.round(num)
                            );
                          }
                        }}
                        placeholder={userQuotaUnit === "gb" ? "Quota (GB)" : "Quota (MB)"}
                        className="w-full px-3.5 py-2 text-sm focus:outline-none"
                      />
                      <div className="flex items-center gap-0.5 p-1 mr-1 rounded-lg bg-[#f2f3ef] shrink-0">
                        {(["gb", "mb"] as const).map((unit) => (
                          <button
                            key={unit}
                            type="button"
                            onClick={() => {
                              if (unit === userQuotaUnit) return;
                              setUserQuotaUnit(unit);
                              if (unit === "gb") {
                                const gbVal = Math.max(
                                  0.5,
                                  Math.round((userQuotaMb / 1024) * 10) / 10
                                );
                                setUserQuotaInput(String(gbVal));
                                setUserQuotaMb(Math.round(gbVal * 1024));
                              } else {
                                setUserQuotaInput(String(userQuotaMb));
                              }
                            }}
                            className={`px-2 py-1 rounded-md text-[11px] font-semibold uppercase cursor-pointer transition-colors ${
                              userQuotaUnit === unit
                                ? "bg-white text-[#2a7de1] shadow-2xs"
                                : "text-[#5a655e] hover:text-[#181c1a]"
                            }`}
                          >
                            {unit}
                          </button>
                        ))}
                      </div>
                    </div>
                    <CustomSelect<"user" | "owner" | "admin">
                      value={userRole}
                      onChange={(val) => setUserRole(val)}
                      options={[
                        { value: "user", label: "User (Webmail Only)" },
                        { value: "owner", label: "Domain Owner (Owner Panel)" },
                        { value: "admin", label: "Super Admin (Full Platform)" },
                      ]}
                    />
                  </div>

                  <button
                    type="submit"
                    className="px-5 py-2 rounded-full bg-[#2a7de1] hover:bg-[#1e64c2] text-white text-xs font-medium cursor-pointer transition-colors"
                  >
                    Create Mailbox
                  </button>
                </form>

                <div className="divide-y divide-[#f2f3ef] border border-[#e5e7e2] rounded-2xl max-h-80 overflow-y-auto">
                  {initialLoading ? (
                    <div className="p-4 space-y-2">
                      {[0, 1, 2].map((i) => (
                        <div key={i} className="h-11 rounded-xl bg-[#f2f3ef] animate-pulse" />
                      ))}
                    </div>
                  ) : users.length === 0 ? (
                    <p className="p-5 text-xs text-[#5a655e]">
                      No mailboxes created yet. Add a domain first, then create
                      a mailbox.
                    </p>
                  ) : (
                    users.map((u) => (
                      <div key={u.id} className="px-4 py-3 space-y-2 text-xs">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div>
                            <p className="font-semibold text-[#181c1a]">
                              {u.email}
                            </p>
                            <p className="text-[#5a655e]">
                              {u.display_name || "—"} • {u.quota_mb} MB
                            </p>
                          </div>
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => handleToggleUserActive(u)}
                              className={`px-2.5 py-0.5 rounded-full font-semibold uppercase text-[10px] cursor-pointer ${
                                u.is_active
                                  ? "bg-[#046638]/10 text-[#046638]"
                                  : "bg-[#4a007e]/10 text-[#4a007e]"
                              }`}
                            >
                              {u.is_active ? "Active" : "Disabled"}
                            </button>
                            <span
                              className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full font-semibold uppercase text-[10px] ${
                                u.role === "owner"
                                  ? "bg-amber-500/15 text-amber-700 border border-amber-500/30"
                                  : "bg-[#2a7de1]/10 text-[#2a7de1]"
                              }`}
                            >
                              {u.role === "owner" && (
                                <Crown className="w-3 h-3 text-amber-600" />
                              )}
                              {u.role}
                            </span>
                            <button
                              type="button"
                              onClick={() =>
                                setEditingUser({
                                  id: u.id,
                                  email: u.email,
                                  quotaMb: u.quota_mb || 5120,
                                  role:
                                    u.role === "admin" || u.role === "owner"
                                      ? u.role
                                      : "user",
                                  canAccessAdmin: Boolean(u.can_access_admin),
                                  canAccessOwner: Boolean(
                                    u.can_access_owner ?? u.role === "owner"
                                  ),
                                  allowWhatsapp: u.allow_whatsapp !== false,
                                  allowUnified: u.allow_unified !== false,
                                })
                              }
                              className="px-2.5 py-0.5 rounded-full border border-[#e5e7e2] bg-white hover:bg-[#f2f3ef] text-[#181c1a] font-semibold text-[10px] cursor-pointer"
                            >
                              Edit Access
                            </button>
                            <Tooltip content="Reset password" side="top">
                              <button
                                type="button"
                                onClick={() => {
                                  setResetUserId((prev) =>
                                    prev === u.id ? null : u.id
                                  );
                                  setResetPasswordVal("");
                                }}
                                className="p-1.5 rounded-lg hover:bg-[#f2f3ef] text-[#2a7de1] cursor-pointer"
                              >
                                <KeyRound className="w-3.5 h-3.5" />
                              </button>
                            </Tooltip>
                            <Tooltip content="Delete mailbox" side="top">
                              <button
                                type="button"
                                onClick={() =>
                                  setConfirmDelete({ type: "user", user: u })
                                }
                                className="p-1.5 rounded-lg hover:bg-[#f2f3ef] text-[#4a007e] cursor-pointer"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </Tooltip>
                          </div>
                        </div>

                        {resetUserId === u.id && (
                          <div className="flex items-center gap-2 pt-1">
                            <input
                              type="password"
                              autoComplete="new-password"
                              value={resetPasswordVal}
                              onChange={(e) =>
                                setResetPasswordVal(e.target.value)
                              }
                              placeholder="New password (min 6 chars)"
                              className="flex-1 px-3 py-1.5 text-xs rounded-xl border border-[#e5e7e2] focus:border-[#2a7de1] focus:outline-none"
                            />
                            <button
                              type="button"
                              onClick={() => handleResetPassword(u)}
                              className="px-3.5 py-1.5 rounded-full bg-[#2a7de1] hover:bg-[#1e64c2] text-white text-xs font-medium cursor-pointer"
                            >
                              Save Password
                            </button>
                          </div>
                        )}
                      </div>
                    ))
                  )}
                </div>
              </motion.section>
            )}

            {/* TAB 4: SPAM & REPORTS */}
            {activeTab === "reports" && (
              <motion.section
                key="reports"
                variants={paneVariants}
                initial="initial"
                animate="animate"
                exit="exit"
                className="bg-white/90 rounded-3xl border border-[#e5e7e2] shadow-xs p-5 sm:p-6 space-y-4"
              >
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-2">
                    <AlertOctagon className="w-4 h-4 text-[#4a007e]" />
                    <div>
                      <h2 className="text-sm font-semibold text-[#181c1a]">
                        Spam, Abuse &amp; Bounce Reports
                      </h2>
                      <p className="text-[11px] text-[#5a655e]">
                        {reportAuth && reportAccount
                          ? `Synced live from ${reportAccount} + user_reports`
                          : "Showing user abuse reports & delivery failures"}
                      </p>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <span className="px-2.5 py-1 rounded-full text-[11px] font-semibold bg-[#4a007e]/10 text-[#4a007e]">
                      User Reports: {reportSummary.userReportCount}
                    </span>
                    <span className="px-2.5 py-1 rounded-full text-[11px] font-semibold bg-[#4a007e]/10 text-[#4a007e]">
                      Spam: {reportSummary.spamCount}
                    </span>
                    <span className="px-2.5 py-1 rounded-full text-[11px] font-semibold bg-[#2a7de1]/10 text-[#2a7de1]">
                      Bounces: {reportSummary.bounceCount}
                    </span>
                    <span className="px-2.5 py-1 rounded-full text-[11px] font-semibold bg-[#046638]/10 text-[#046638]">
                      Sent Logs: {reportSummary.sentCount}
                    </span>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  {(["all", "user", "spam", "bounce", "sent"] as const).map((f) => (
                    <button
                      key={f}
                      type="button"
                      onClick={() => setReportFilter(f)}
                      className={`px-3.5 py-1.5 rounded-full text-xs font-medium cursor-pointer transition-colors ${
                        reportFilter === f
                          ? f === "sent"
                            ? "bg-[#0d1117] text-white"
                            : "bg-[#2a7de1] text-white"
                          : "bg-[#f2f3ef] text-[#5a655e] hover:text-[#181c1a]"
                      }`}
                    >
                      {f === "all"
                        ? "All Reports"
                        : f === "user"
                        ? "User Reports"
                        : f === "spam"
                        ? "Spam"
                        : f === "bounce"
                        ? "Bounces & Failures"
                        : "Sent Mail Logs"}
                    </button>
                  ))}
                </div>

                {reportFilter === "sent" ? (
                  <div className="rounded-2xl overflow-hidden border border-[#30363d] bg-[#0d1117] text-[#e6edf3] shadow-inner">
                    <div className="px-4 py-2.5 bg-[#161b22] border-b border-[#30363d] flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <span className="flex items-center gap-1.5">
                          <span className="w-2.5 h-2.5 rounded-full bg-[#ff5f56]" />
                          <span className="w-2.5 h-2.5 rounded-full bg-[#ffbd2e]" />
                          <span className="w-2.5 h-2.5 rounded-full bg-[#27c93f]" />
                        </span>
                        <span className="text-[11px] font-mono text-[#8b949e] ml-1">
                          onebox@smtp-logs:~$ tail -n 100 mail_logs
                        </span>
                      </div>
                      <input
                        type="text"
                        value={sentLogSearch}
                        onChange={(e) => setSentLogSearch(e.target.value)}
                        placeholder="Filter sender, recipient, subject..."
                        className="px-3 py-1 rounded-lg bg-[#0d1117] border border-[#30363d] text-[11px] font-mono text-[#e6edf3] placeholder-[#6e7681] focus:border-[#58a6ff] focus:outline-none w-full sm:w-64"
                      />
                    </div>
                    <div className="p-3 sm:p-4 font-mono text-[11px] leading-relaxed max-h-[520px] overflow-y-auto space-y-1.5">
                      {initialLoading ? (
                        <p className="text-[#8b949e]">Loading outbound SMTP logs...</p>
                      ) : (() => {
                        const q = sentLogSearch.trim().toLowerCase();
                        const visibleLogs = q
                          ? sentLogs.filter(
                              (l) =>
                                l.sender.toLowerCase().includes(q) ||
                                l.recipient.toLowerCase().includes(q) ||
                                l.subject.toLowerCase().includes(q) ||
                                l.status.toLowerCase().includes(q)
                            )
                          : sentLogs;
                        if (visibleLogs.length === 0) {
                          return (
                            <p className="text-[#8b949e]">
                              No outbound mail logs found{q ? ` matching "${sentLogSearch}"` : ""}.
                            </p>
                          );
                        }
                        return visibleLogs.map((l) => {
                          const st = (l.status || "sent").toUpperCase();
                          const isErr = st === "BOUNCED" || st === "FAILED";
                          const ts = l.timestamp
                            ? new Date(l.timestamp).toISOString().replace("T", " ").slice(0, 19)
                            : "";
                          return (
                            <div
                              key={l.id}
                              className="px-2 py-1 rounded hover:bg-white/5 break-all border-l-2 border-transparent hover:border-[#30363d]"
                            >
                              <span className="text-[#8b949e]">[{ts}]</span>{" "}
                              <span
                                className={`font-semibold ${
                                  isErr ? "text-[#f85149]" : "text-[#3fb950]"
                                }`}
                              >
                                [{st}]
                              </span>{" "}
                              <span className="text-[#79c0ff]">{l.sender}</span>{" "}
                              <span className="text-[#8b949e]">-&gt;</span>{" "}
                              <span className="text-[#a5d6ff]">{l.recipient}</span>{" "}
                              <span className="text-[#8b949e]">|</span>{" "}
                              <span className="text-[#e6edf3]">subj=&quot;{l.subject}&quot;</span>
                              {l.errorMessage && (
                                <span className="text-[#ffa657]">
                                  {" "}
                                  | err=&quot;{l.errorMessage}&quot;
                                </span>
                              )}
                            </div>
                          );
                        });
                      })()}
                    </div>
                  </div>
                ) : (
                <div className="divide-y divide-[#f2f3ef] border border-[#e5e7e2] rounded-2xl max-h-[520px] overflow-y-auto">
                  {initialLoading ? (
                    <div className="p-4 space-y-2">
                      {[0, 1, 2].map((i) => (
                        <div key={i} className="h-14 rounded-xl bg-[#f2f3ef] animate-pulse" />
                      ))}
                    </div>
                  ) : filteredReports.length === 0 ? (
                    <p className="p-6 text-center text-xs text-[#5a655e]">
                      No spam or bounce reports found.
                    </p>
                  ) : (
                    filteredReports.map((r) => (
                      <div
                        key={r.id}
                        className="px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-xs hover:bg-[#f8f8f6] transition-colors"
                      >
                        <div className="min-w-0 flex-1 space-y-0.5">
                          <div className="flex flex-wrap items-center gap-2">
                            <span
                              className={`px-2 py-0.5 rounded-full text-[10px] font-semibold uppercase ${
                                r.type === "spam"
                                  ? "bg-[#4a007e]/10 text-[#4a007e]"
                                  : r.type === "bounce" || r.type === "failed"
                                  ? "bg-[#2a7de1]/10 text-[#2a7de1]"
                                  : "bg-[#046638]/10 text-[#046638]"
                              }`}
                            >
                              {r.type}
                            </span>
                            <span className="font-semibold text-[#181c1a] truncate">
                              {r.subject}
                            </span>
                          </div>
                          <p className="text-[#5a655e] truncate">
                            From:{" "}
                            <strong className="text-[#181c1a]">
                              {r.sender}
                            </strong>{" "}
                            → To: {r.recipient}
                          </p>
                          <p className="text-[11px] text-[#5a655e] truncate">
                            {r.snippet}
                          </p>
                        </div>

                        <div className="flex items-center gap-2 shrink-0">
                          <span className="text-[11px] text-[#5a655e]">
                            {r.timestamp
                              ? new Date(r.timestamp).toLocaleString([], {
                                  month: "short",
                                  day: "numeric",
                                  hour: "2-digit",
                                  minute: "2-digit",
                                })
                              : ""}
                          </span>
                          {r.uid && r.folder && (
                            <>
                              {r.type === "spam" && (
                                <Tooltip content="Move out of Spam" side="top">
                                  <button
                                    type="button"
                                    onClick={() =>
                                      handleReportAction(r, "archive")
                                    }
                                    className="p-1.5 rounded-lg hover:bg-[#f2f3ef] text-[#046638] cursor-pointer"
                                  >
                                    <Inbox className="w-3.5 h-3.5" />
                                  </button>
                                </Tooltip>
                              )}
                              <Tooltip content="Delete" side="top">
                                <button
                                  type="button"
                                  onClick={() => handleReportAction(r, "trash")}
                                  className="p-1.5 rounded-lg hover:bg-[#f2f3ef] text-[#4a007e] cursor-pointer"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </Tooltip>
                            </>
                          )}
                        </div>
                      </div>
                    ))
                  )}
                </div>
                )}
              </motion.section>
            )}

            {activeTab === "api-keys" && (
              <motion.section
                key="api-keys"
                variants={paneVariants}
                initial="initial"
                animate="animate"
                exit="exit"
                transition={springTransition}
                className="space-y-6"
              >
                {/* Create New API Key */}
                <form
                  onSubmit={async (e) => {
                    e.preventDefault();
                    if (!newKeyName.trim()) return;
                    setCreatingApiKey(true);
                    setErrorMsg(null);
                    setStatusMsg(null);
                    try {
                      const res = await fetch("/api/admin/api-keys", {
                        method: "POST",
                        headers: { "Content-Type": "application/json" },
                        body: JSON.stringify({
                          name: newKeyName.trim(),
                          boundEmail: "*",
                          maxDevices: newKeyMaxDevices,
                        }),
                      });
                      const data = await res.json();
                      if (!res.ok || !data?.ok) {
                        throw new Error(data?.error || "Failed to create API key");
                      }
                      setNewKeyName("");
                      setStatusMsg(`API Key '${data.key.name}' generated.`);
                      await loadAll();
                    } catch (err) {
                      setErrorMsg(err instanceof Error ? err.message : "Failed to create API key");
                    } finally {
                      setCreatingApiKey(false);
                    }
                  }}
                  className="bg-white/90 rounded-3xl border border-[#e5e7e2] p-5 sm:p-6 shadow-xs space-y-4"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h2 className="text-sm font-semibold text-[#181c1a] flex items-center gap-2">
                        <KeyRound className="w-4 h-4 text-[#2a7de1]" />
                        Create External Tool API Key
                      </h2>
                      <p className="text-xs text-[#5a655e] mt-0.5">
                        Non-admin API keys scoped to user credentials, device limits, and feature restrictions.
                      </p>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                    <div className="space-y-1">
                      <label className="font-semibold text-[#181c1a]">Tool / Key Name</label>
                      <input
                        type="text"
                        required
                        autoComplete="off"
                        value={newKeyName}
                        onChange={(e) => setNewKeyName(e.target.value)}
                        placeholder="e.g. CRM Integration"
                        className="w-full px-3.5 py-2 rounded-xl border border-[#e5e7e2] bg-white focus:border-[#2a7de1] focus:outline-none"
                      />
                    </div>
                    <div className="space-y-1">
                      <label className="font-semibold text-[#181c1a]">Max Devices</label>
                      <input
                        type="number"
                        min={1}
                        max={100}
                        value={newKeyMaxDevices}
                        onChange={(e) => setNewKeyMaxDevices(Math.max(1, Number(e.target.value || 1)))}
                        className="w-full px-3.5 py-2 rounded-xl border border-[#e5e7e2] bg-white focus:border-[#2a7de1] focus:outline-none"
                      />
                    </div>
                  </div>

                  <div className="flex justify-end">
                    <button
                      type="submit"
                      disabled={creatingApiKey}
                      className="inline-flex items-center gap-2 px-5 py-2 rounded-full bg-[#2a7de1] hover:bg-[#1e64c2] disabled:opacity-50 text-white text-xs font-semibold cursor-pointer"
                    >
                      <KeyRound className="w-3.5 h-3.5" />
                      <span>{creatingApiKey ? "Generating..." : "Generate API Key"}</span>
                    </button>
                  </div>
                </form>

                {/* Existing API Keys & Device Tracking */}
                <div className="space-y-4">
                  {apiKeys.length === 0 ? (
                    <div className="bg-white/90 rounded-3xl border border-[#e5e7e2] p-8 text-center text-xs text-[#5a655e]">
                      No API keys created yet. Generate one above to connect an external tool.
                    </div>
                  ) : (
                    apiKeys.map((k) => (
                      <div
                        key={k.id}
                        className="bg-white/90 rounded-3xl border border-[#e5e7e2] p-5 shadow-xs space-y-4"
                      >
                        <div className="flex flex-wrap items-start justify-between gap-3">
                          <div className="space-y-1">
                            <div className="flex flex-wrap items-center gap-2">
                              <h3 className="text-sm font-semibold text-[#181c1a]">{k.name}</h3>
                              <div className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-[#f2f3ef] border border-[#e5e7e2]">
                                <code className="text-[11px] font-mono text-[#181c1a] break-all">
                                  {visibleKeyIds[k.id] && k.rawKey
                                    ? k.rawKey
                                    : `${k.keyPrefix}••••••••••••••••••••`}
                                </code>
                                {k.rawKey && (
                                  <>
                                    <button
                                      type="button"
                                      onClick={() =>
                                        setVisibleKeyIds((prev) => ({
                                          ...prev,
                                          [k.id]: !prev[k.id],
                                        }))
                                      }
                                      title={visibleKeyIds[k.id] ? "Hide API Key" : "View API Key"}
                                      className="p-1 rounded-md hover:bg-[#e5e7e2] text-[#5a655e] hover:text-[#181c1a] cursor-pointer"
                                    >
                                      {visibleKeyIds[k.id] ? (
                                        <EyeOff className="w-3.5 h-3.5" />
                                      ) : (
                                        <Eye className="w-3.5 h-3.5" />
                                      )}
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => {
                                        if (!k.rawKey) return;
                                        void navigator.clipboard.writeText(k.rawKey);
                                        setCopiedKeyId(k.id);
                                        setTimeout(() => setCopiedKeyId(null), 1800);
                                      }}
                                      title="Copy API Key"
                                      className="p-1 rounded-md hover:bg-[#e5e7e2] text-[#5a655e] hover:text-[#046638] cursor-pointer"
                                    >
                                      {copiedKeyId === k.id ? (
                                        <Check className="w-3.5 h-3.5 text-[#046638]" />
                                      ) : (
                                        <Copy className="w-3.5 h-3.5" />
                                      )}
                                    </button>
                                  </>
                                )}
                              </div>
                              <span
                                className={`px-2 py-0.5 rounded-full text-[10px] font-semibold ${
                                  k.isActive
                                    ? "bg-[#046638]/10 text-[#046638]"
                                    : "bg-rose-100 text-rose-700"
                                }`}
                              >
                                {k.isActive ? "Active" : "Disabled"}
                              </span>
                              <span className="px-2 py-0.5 rounded-full bg-[#2a7de1]/10 text-[#2a7de1] text-[10px] font-semibold">
                                Devices: {k.activeDeviceCount} / {k.maxDevices}
                              </span>
                            </div>
                            <p className="text-[11px] text-[#5a655e]">
                              {k.lastUsedAt
                                ? `Last used ${new Date(k.lastUsedAt).toLocaleString()}`
                                : "Never used yet"}
                            </p>
                          </div>

                          {k.rawKey && (
                            <div className="w-full rounded-2xl bg-[#f8f8f6] border border-[#e5e7e2] p-3.5 space-y-2.5 text-xs">
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <span className="font-semibold text-[#181c1a]">
                                  Single Launch URL (Easiest — 1-Click Button / Link)
                                </span>
                                <button
                                  type="button"
                                  onClick={() => {
                                    const origin =
                                      typeof window !== "undefined"
                                        ? window.location.origin
                                        : "https://webmail.kalpitevolution.in";
                                    const url = `${origin}/embed?apiKey=${encodeURIComponent(k.rawKey || "")}`;
                                    void navigator.clipboard.writeText(url);
                                    setCopiedKeyId(-k.id);
                                    setTimeout(() => setCopiedKeyId(null), 1800);
                                  }}
                                  className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#2a7de1] hover:bg-[#1e64c2] text-white text-[11px] font-medium cursor-pointer"
                                >
                                  {copiedKeyId === -k.id ? (
                                    <>
                                      <Check className="w-3 h-3" />
                                      <span>Copied Link</span>
                                    </>
                                  ) : (
                                    <>
                                      <Copy className="w-3 h-3" />
                                      <span>Copy Launch URL</span>
                                    </>
                                  )}
                                </button>
                              </div>
                              <code className="block text-[11px] font-mono text-[#181c1a] bg-white border border-[#e5e7e2] rounded-xl px-2.5 py-2 break-all">
                                {`${typeof window !== "undefined" ? window.location.origin : "https://webmail.kalpitevolution.in"}/embed?apiKey=${k.rawKey}`}
                              </code>

                              <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                                <span className="font-semibold text-[#181c1a]">
                                  Ready-to-Paste .env (Optional for Backend Tools)
                                </span>
                                <button
                                  type="button"
                                  onClick={() => {
                                    const origin =
                                      typeof window !== "undefined"
                                        ? window.location.origin
                                        : "https://webmail.kalpitevolution.in";
                                    const envText = `ONEBOX_API_URL=${origin}\nONEBOX_API_KEY=${k.rawKey || ""}\nONEBOX_AUTH_HEADER=X-API-Key`;
                                    void navigator.clipboard.writeText(envText);
                                    setCopiedKeyId(k.id + 1000000);
                                    setTimeout(() => setCopiedKeyId(null), 1800);
                                  }}
                                  className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-white hover:bg-[#eef2f6] text-[#181c1a] border border-[#e5e7e2] text-[11px] font-medium cursor-pointer"
                                >
                                  {copiedKeyId === k.id + 1000000 ? (
                                    <>
                                      <Check className="w-3 h-3 text-[#046638]" />
                                      <span>Copied .env</span>
                                    </>
                                  ) : (
                                    <>
                                      <Copy className="w-3 h-3" />
                                      <span>Copy .env</span>
                                    </>
                                  )}
                                </button>
                              </div>
                            </div>
                          )}

                          <div className="flex flex-wrap items-center gap-2 text-xs">
                            <label className="inline-flex items-center gap-1.5 text-[11px] text-[#5a655e]">
                              <span>Max devices:</span>
                              <input
                                type="number"
                                min={1}
                                max={100}
                                defaultValue={k.maxDevices}
                                onBlur={async (e) => {
                                  const nextMax = Math.max(1, Number(e.target.value || 1));
                                  if (nextMax === k.maxDevices) return;
                                  await fetch("/api/admin/api-keys", {
                                    method: "PATCH",
                                    headers: { "Content-Type": "application/json" },
                                    body: JSON.stringify({ id: k.id, maxDevices: nextMax }),
                                  });
                                  await loadAll();
                                }}
                                className="w-16 px-2 py-1 rounded-lg border border-[#e5e7e2] text-xs text-[#181c1a]"
                              />
                            </label>
                            <button
                              type="button"
                              onClick={async () => {
                                await fetch("/api/admin/api-keys", {
                                  method: "PATCH",
                                  headers: { "Content-Type": "application/json" },
                                  body: JSON.stringify({ id: k.id, isActive: !k.isActive }),
                                });
                                await loadAll();
                              }}
                              className={`px-3 py-1 rounded-full text-[11px] font-medium cursor-pointer border ${
                                k.isActive
                                  ? "border-amber-300 bg-amber-50 text-amber-800 hover:bg-amber-100"
                                  : "border-[#046638]/30 bg-[#046638]/10 text-[#046638]"
                              }`}
                            >
                              {k.isActive ? "Disable" : "Enable"}
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                setConfirmDelete({
                                  type: "api-key",
                                  id: k.id,
                                  name: k.name,
                                })
                              }
                              className="p-1.5 rounded-full hover:bg-rose-50 text-rose-600 cursor-pointer"
                              title="Delete API Key"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>

                        {/* Connected Devices */}
                        <div className="border-t border-[#eef0eb] pt-3">
                          <p className="text-[11px] font-semibold text-[#181c1a] mb-2">
                            Registered Devices ({k.devices.length})
                          </p>
                          {k.devices.length === 0 ? (
                            <p className="text-[11px] text-[#5a655e]">
                              No devices have used this key yet.
                            </p>
                          ) : (
                            <div className="space-y-1.5">
                              {k.devices.map((dev) => (
                                <div
                                  key={dev.id}
                                  className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-xl bg-[#f8f8f6] border border-[#e5e7e2] text-[11px]"
                                >
                                  <div className="min-w-0 space-y-0.5">
                                    <div className="flex flex-wrap items-center gap-2">
                                      <span className="font-semibold text-[#181c1a]">
                                        {dev.deviceName || dev.deviceId}
                                      </span>
                                      <code className="text-[10px] text-[#5a655e]">
                                        {dev.deviceId}
                                      </code>
                                      {dev.isRevoked && (
                                        <span className="px-1.5 py-0.5 rounded-full bg-rose-100 text-rose-700 text-[10px] font-semibold">
                                          Revoked
                                        </span>
                                      )}
                                    </div>
                                    <p className="text-[10px] text-[#5a655e] truncate">
                                      IP: {dev.ipAddress} · Last: {dev.lastEndpoint} ·{" "}
                                      {dev.requestCount} reqs ·{" "}
                                      {new Date(dev.lastUsedAt).toLocaleString()}
                                    </p>
                                  </div>
                                  <div className="flex items-center gap-1.5 shrink-0">
                                    <button
                                      type="button"
                                      onClick={async () => {
                                        await fetch("/api/admin/api-keys", {
                                          method: "PATCH",
                                          headers: { "Content-Type": "application/json" },
                                          body: JSON.stringify({
                                            id: k.id,
                                            action: dev.isRevoked
                                              ? "restore_device"
                                              : "revoke_device",
                                            deviceId: dev.deviceId,
                                          }),
                                        });
                                        await loadAll();
                                      }}
                                      className={`px-2.5 py-1 rounded-full text-[10px] font-medium cursor-pointer border ${
                                        dev.isRevoked
                                          ? "border-[#046638]/30 text-[#046638] bg-white"
                                          : "border-rose-200 text-rose-700 bg-white hover:bg-rose-50"
                                      }`}
                                    >
                                      {dev.isRevoked ? "Restore" : "Revoke"}
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() =>
                                        setConfirmDelete({
                                          type: "api-device",
                                          keyId: k.id,
                                          keyName: k.name,
                                          deviceId: dev.deviceId,
                                          deviceName: dev.deviceName || dev.deviceId,
                                        })
                                      }
                                      className="p-1 rounded-full hover:bg-rose-100 text-rose-600 cursor-pointer"
                                      title="Remove device slot"
                                    >
                                      <Trash2 className="w-3 h-3" />
                                    </button>
                                  </div>
                                </div>
                              ))}
                            </div>
                          )}
                        </div>
                      </div>
                    ))
                  )}
                </div>

                <div className="bg-white/90 rounded-3xl border border-[#e5e7e2] p-5 sm:p-6 shadow-xs space-y-3">
                  <div>
                    <h3 className="text-sm font-semibold text-[#181c1a]">
                      Connect in Any External Tool
                    </h3>
                    <p className="text-xs text-[#5a655e] mt-0.5">
                      Use the generated key in your other project&apos;s <code className="px-1 py-0.5 rounded bg-[#f1f3ee]">.env</code> or directly on an &quot;Open OneBox&quot; button.
                    </p>
                  </div>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
                    <div className="rounded-2xl bg-[#f8f8f6] border border-[#e5e7e2] p-3.5 space-y-1.5">
                      <p className="font-semibold text-[#181c1a]">1. Backend / Tool .env Config</p>
                      <pre className="text-[11px] font-mono text-[#181c1a] bg-white border border-[#e5e7e2] rounded-xl p-2.5 overflow-x-auto">{`ONEBOX_API_URL=${typeof window !== "undefined" ? window.location.origin : "https://webmail.kalpitevolution.in"}
ONEBOX_API_KEY=your_api_key_here
ONEBOX_AUTH_HEADER=X-API-Key`}</pre>
                      <p className="text-[11px] text-[#5a655e]">
                        Call <code className="font-mono">GET</code> or <code className="font-mono">POST /api/embed/verify</code> with <code className="font-mono">X-API-Key</code> (or <code className="font-mono">Authorization: Bearer &lt;key&gt;</code>) — it returns <code className="font-mono">launchUrl</code>.
                      </p>
                    </div>
                    <div className="rounded-2xl bg-[#f8f8f6] border border-[#e5e7e2] p-3.5 space-y-1.5">
                      <p className="font-semibold text-[#181c1a]">2. Direct &quot;Open OneBox&quot; Button URL</p>
                      <pre className="text-[11px] font-mono text-[#181c1a] bg-white border border-[#e5e7e2] rounded-xl p-2.5 overflow-x-auto">{`${typeof window !== "undefined" ? window.location.origin : "https://webmail.kalpitevolution.in"}/embed?apiKey=YOUR_API_KEY`}</pre>
                      <p className="text-[11px] text-[#5a655e]">
                        Opening this URL verifies the API key and launches OneBox directly (Login screen if signed out, Inbox if signed in).
                      </p>
                    </div>
                  </div>
                </div>
              </motion.section>
            )}
          </AnimatePresence>
        </main>
      </div>

      {editingUser && (
        <div
          className="fixed inset-0 z-50 bg-black/45 backdrop-blur-[1px] flex items-center justify-center p-4"
          onClick={() => setEditingUser(null)}
        >
          <div
            className="w-full max-w-md bg-white rounded-3xl border border-[#e5e7e2] shadow-2xl p-6 space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-sm font-semibold text-[#181c1a]">
                  Edit Storage &amp; Feature Access
                </h3>
                <p className="text-xs text-[#5a655e]">{editingUser.email}</p>
              </div>
              <button
                type="button"
                onClick={() => setEditingUser(null)}
                className="p-1.5 rounded-full hover:bg-[#f2f3ef] text-[#5a655e] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-3 text-xs">
              <div className="space-y-1">
                <label className="font-semibold text-[#181c1a]">Role</label>
                <select
                  value={editingUser.role}
                  onChange={(e) =>
                    setEditingUser({
                      ...editingUser,
                      role: e.target.value as "user" | "owner" | "admin",
                    })
                  }
                  className="w-full px-3 py-2 rounded-xl border border-[#e5e7e2] bg-white"
                >
                  <option value="user">User</option>
                  <option value="owner">Domain Owner</option>
                  <option value="admin">Super Admin</option>
                </select>
              </div>
              <div className="space-y-1">
                <label className="font-semibold text-[#181c1a]">
                  Storage (MB)
                </label>
                <input
                  type="number"
                  min={100}
                  step={512}
                  value={editingUser.quotaMb}
                  onChange={(e) =>
                    setEditingUser({
                      ...editingUser,
                      quotaMb: Number(e.target.value) || 5120,
                    })
                  }
                  className="w-full px-3 py-2 rounded-xl border border-[#e5e7e2]"
                />
              </div>
            </div>

            <div className="space-y-2 text-xs border-t border-[#f2f3ef] pt-3">
              <p className="font-semibold text-[#181c1a]">Permissions</p>
              {(
                [
                  ["canAccessAdmin", "Admin Portal Access (/admin)"],
                  ["canAccessOwner", "Owner Panel Access (/owner)"],
                  ["allowWhatsapp", "WhatsApp Access (/whatsapp)"],
                  ["allowUnified", "Mail & WhatsApp Access (/unified)"],
                ] as const
              ).map(([key, label]) => (
                <label
                  key={key}
                  className="flex items-center justify-between px-3 py-2 rounded-xl bg-[#f8f8f6] border border-[#e5e7e2] cursor-pointer"
                >
                  <span className="text-[#181c1a] font-medium">{label}</span>
                  <input
                    type="checkbox"
                    checked={editingUser[key]}
                    onChange={(e) =>
                      setEditingUser({
                        ...editingUser,
                        [key]: e.target.checked,
                      })
                    }
                    className="accent-[#2a7de1] w-4 h-4"
                  />
                </label>
              ))}
            </div>

            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setEditingUser(null)}
                className="px-4 py-2 rounded-full text-xs text-[#5a655e] hover:bg-[#f2f3ef] cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={async () => {
                  const res = await fetch("/api/users", {
                    method: "PATCH",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify(editingUser),
                  });
                  const d = await res.json().catch(() => null);
                  if (!res.ok || !d?.ok) {
                    setErrorMsg(d?.error || "Failed to update user access.");
                    return;
                  }
                  setStatusMsg(`Updated access & storage for ${editingUser.email}.`);
                  setEditingUser(null);
                  await loadAll();
                }}
                className="px-5 py-2 rounded-full bg-[#2a7de1] hover:bg-[#1e64c2] text-white text-xs font-semibold cursor-pointer"
              >
                Save Changes
              </button>
            </div>
          </div>
        </div>
      )}

      {confirmDelete && (
        <div
          className="fixed inset-0 z-50 bg-black/45 backdrop-blur-[1px] flex items-center justify-center p-4"
          onClick={() => setConfirmDelete(null)}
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
                  {confirmDelete.type === "domain"
                    ? `Delete domain "${confirmDelete.name}"?`
                    : confirmDelete.type === "user"
                    ? `Delete mailbox "${confirmDelete.user.email}"?`
                    : confirmDelete.type === "api-key"
                    ? `Delete API key "${confirmDelete.name}"?`
                    : `Remove device "${confirmDelete.deviceName}"?`}
                </h3>
                <p className="text-xs text-[#5a655e] leading-relaxed">
                  {confirmDelete.type === "domain"
                    ? `This will permanently delete "${confirmDelete.name}", all ${confirmDelete.mailboxCount} mailbox(es), and all associated data.`
                    : confirmDelete.type === "user"
                    ? `This will permanently remove "${confirmDelete.user.email}" from OneBox and Stalwart.`
                    : confirmDelete.type === "api-key"
                    ? `Any external tool using "${confirmDelete.name}" will immediately lose access.`
                    : `This will remove "${confirmDelete.deviceName}" from "${confirmDelete.keyName}" and free up 1 device slot.`}
                </p>
              </div>
            </div>
            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setConfirmDelete(null)}
                className="px-4 py-2 rounded-full text-xs font-medium text-[#5a655e] hover:bg-[#f2f3ef] cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={deletingDomainId !== null}
                onClick={async () => {
                  const target = confirmDelete;
                  setConfirmDelete(null);
                  if (target.type === "user") {
                    await handleDeleteUser(target.user);
                    return;
                  }
                  if (target.type === "api-key") {
                    setApiKeys((prev) => prev.filter((item) => item.id !== target.id));
                    const res = await fetch(`/api/admin/api-keys?id=${target.id}`, {
                      method: "DELETE",
                    });
                    if (!res.ok) {
                      setErrorMsg("Failed to delete API key.");
                      await loadAll();
                      return;
                    }
                    setStatusMsg(`API Key '${target.name}' deleted.`);
                    return;
                  }
                  if (target.type === "api-device") {
                    setApiKeys((prev) =>
                      prev.map((item) =>
                        item.id === target.keyId
                          ? {
                              ...item,
                              devices: item.devices.filter((d) => d.deviceId !== target.deviceId),
                              activeDeviceCount: item.devices.filter(
                                (d) => d.deviceId !== target.deviceId && !d.isRevoked
                              ).length,
                            }
                          : item
                      )
                    );
                    const res = await fetch("/api/admin/api-keys", {
                      method: "PATCH",
                      headers: { "Content-Type": "application/json" },
                      body: JSON.stringify({
                        id: target.keyId,
                        action: "remove_device",
                        deviceId: target.deviceId,
                      }),
                    });
                    if (!res.ok) {
                      setErrorMsg("Failed to remove device.");
                      await loadAll();
                      return;
                    }
                    setStatusMsg(`Device '${target.deviceName}' removed.`);
                    return;
                  }
                  setDeletingDomainId(target.id);
                  setErrorMsg(null);
                  try {
                    const res = await fetch("/api/domains", {
                      method: "DELETE",
                      headers: { "Content-Type": "application/json" },
                      body: JSON.stringify({ id: target.id, name: target.name }),
                    });
                    const data = await res.json().catch(() => null);
                    if (!res.ok || !data?.ok) {
                      setErrorMsg(data?.error || "Failed to delete domain.");
                      return;
                    }
                    if (brandingDomain === target.name) setBrandingDomain(null);
                    if (dnsGuideDomain === target.name) setDnsGuideDomain(null);
                    setStatusMsg(
                      `Deleted domain ${target.name} and ${data.deletedMailboxes ?? 0} mailbox(es).`
                    );
                    await loadAll();
                  } finally {
                    setDeletingDomainId(null);
                  }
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
