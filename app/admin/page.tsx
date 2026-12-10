"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { motion } from "framer-motion";
import {
  Globe,
  UserPlus,
  CheckCircle2,
  XCircle,
  RefreshCw,
  ArrowLeft,
  ShieldCheck,
  Database,
} from "lucide-react";
import BrandLogo from "../components/ui/BrandLogo";
import { hoverScaleProps, pageVariants } from "../../lib/motion";

interface DomainRow {
  id: number;
  name: string;
  is_verified: boolean;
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

export default function AdminPortalPage() {
  const [mounted, setMounted] = useState(false);
  const [health, setHealth] = useState<HealthData | null>(null);

  useEffect(() => {
    const id = setTimeout(() => setMounted(true), 0);
    return () => clearTimeout(id);
  }, []);
  const [domains, setDomains] = useState<DomainRow[]>([]);
  const [users, setUsers] = useState<UserRow[]>([]);
  const [newDomain, setNewDomain] = useState("");
  const [dnsResult, setDnsResult] = useState<DnsResult | null>(null);
  const [verifyingDomain, setVerifyingDomain] = useState<string | null>(null);

  const [userEmail, setUserEmail] = useState("");
  const [userPassword, setUserPassword] = useState("");
  const [userDisplayName, setUserDisplayName] = useState("");
  const [userQuotaMb, setUserQuotaMb] = useState(5120);
  const [userRole, setUserRole] = useState<"user" | "admin">("user");

  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const loadAll = useCallback(async () => {
    try {
      const [hRes, dRes, uRes] = await Promise.all([
        fetch("/api/health"),
        fetch("/api/domains"),
        fetch("/api/users"),
      ]);
      if (hRes.ok) setHealth(await hRes.json());
      if (dRes.ok) {
        const d = await dRes.json();
        setDomains(d.domains || []);
      }
      if (uRes.ok) {
        const u = await uRes.json();
        setUsers(u.users || []);
      }
    } catch {
      setErrorMsg("Failed to load admin data.");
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
      const res = await fetch("/api/domains", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: newDomain }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        throw new Error(data.error || "Failed to add domain");
      }
      setNewDomain("");
      setStatusMsg(`Domain '${data.domain.name}' added to PostgreSQL.`);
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
      setUserDisplayName("");
      setStatusMsg(`Mailbox '${data.user.email}' created in virtual_users.`);
      await loadAll();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Failed to create user");
    }
  };

  if (!mounted) {
    return (
      <div className="h-screen bg-[#f8f8f6] p-6">
        <div className="max-w-6xl mx-auto h-full rounded-3xl bg-white/70 border border-[#e5e7e2] animate-pulse" />
      </div>
    );
  }

  return (
    <div className="h-screen overflow-y-auto bg-[#f8f8f6] text-[#181c1a]">
      {/* Top Header */}
      <header className="h-16 px-6 bg-white border-b border-[#e5e7e2] flex items-center justify-between sticky top-0 z-20">
        <div className="flex items-center gap-3">
          <BrandLogo size="sm" />
          <div className="h-5 w-px bg-[#e5e7e2] hidden sm:block" />
          <div className="hidden sm:block">
            <h1 className="text-sm font-semibold text-[#181c1a]">
              Admin Portal
            </h1>
            <p className="text-[11px] text-[#5a655e]">
              Domains, DNS Verification & Virtual Mailboxes
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <motion.button
            {...hoverScaleProps}
            onClick={loadAll}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full border border-[#e5e7e2] bg-[#f8f8f6] text-xs font-medium text-[#181c1a] hover:border-[#003298]/40 cursor-pointer"
          >
            <RefreshCw className="w-3.5 h-3.5 text-[#003298]" />
            <span>Refresh</span>
          </motion.button>
          <motion.div {...hoverScaleProps}>
            <Link
              href="/"
              className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-full bg-[#003298] text-white text-xs font-medium hover:bg-[#4a007e] transition-colors"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>Open Webmail</span>
            </Link>
          </motion.div>
        </div>
      </header>

      <motion.main
        variants={pageVariants}
        initial="initial"
        animate="animate"
        className="max-w-6xl mx-auto p-6 space-y-6"
      >
        {/* Status Banners */}
        {statusMsg && (
          <div className="px-4 py-3 rounded-xl bg-emerald-50 border border-emerald-200 text-xs font-medium text-emerald-800">
            {statusMsg}
          </div>
        )}
        {errorMsg && (
          <div className="px-4 py-3 rounded-xl bg-rose-50 border border-rose-200 text-xs font-medium text-rose-800">
            {errorMsg}
          </div>
        )}

        {/* Infrastructure Health Cards */}
        <section className="grid grid-cols-1 sm:grid-cols-4 gap-4">
          <div className="bg-white p-4 rounded-2xl border border-[#e1e3e1]">
            <div className="flex items-center gap-2 text-xs font-medium text-[#5f6368] mb-1">
              <Database className="w-4 h-4 text-[#1a73e8]" />
              <span>PostgreSQL (Neon)</span>
            </div>
            <p className="text-sm font-semibold capitalize">
              {health?.services?.postgres || "Checking..."}
            </p>
          </div>
          <div className="bg-white p-4 rounded-2xl border border-[#e1e3e1]">
            <div className="flex items-center gap-2 text-xs font-medium text-[#5f6368] mb-1">
              <ShieldCheck className="w-4 h-4 text-[#188038]" />
              <span>Redis (Upstash)</span>
            </div>
            <p className="text-sm font-semibold capitalize">
              {health?.services?.redis || "Checking..."}
            </p>
          </div>
          <div className="bg-white p-4 rounded-2xl border border-[#e1e3e1]">
            <div className="text-xs font-medium text-[#5f6368] mb-1">
              Outbound SMTP
            </div>
            <p className="text-sm font-semibold truncate">
              {health?.services
                ? `${health.services.smtpHost}:${health.services.smtpPort}`
                : "—"}
            </p>
          </div>
          <div className="bg-white p-4 rounded-2xl border border-[#e1e3e1]">
            <div className="text-xs font-medium text-[#5f6368] mb-1">
              Inbound IMAP
            </div>
            <p className="text-sm font-semibold truncate">
              {health?.services
                ? `${health.services.imapHost}:${health.services.imapPort}`
                : "—"}
            </p>
          </div>
        </section>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          {/* Domains & DNS Verification */}
          <section className="bg-white rounded-2xl border border-[#e1e3e1] p-5 space-y-4">
            <div className="flex items-center gap-2">
              <Globe className="w-4 h-4 text-[#1a73e8]" />
              <h2 className="text-sm font-semibold">
                Virtual Domains & Live DNS Check
              </h2>
            </div>

            <form onSubmit={handleAddDomain} className="flex gap-2">
              <input
                type="text"
                required
                value={newDomain}
                onChange={(e) => setNewDomain(e.target.value)}
                placeholder="yourdomain.com"
                className="flex-1 px-3 py-2 text-sm rounded-xl border border-[#dadce0] focus:border-[#1a73e8] focus:outline-none"
              />
              <button
                type="submit"
                className="px-4 py-2 rounded-xl bg-[#0b57d0] hover:bg-[#0842a0] text-white text-xs font-medium cursor-pointer"
              >
                Add Domain
              </button>
            </form>

            <div className="divide-y divide-[#f1f3f4] border border-[#f1f3f4] rounded-xl">
              {domains.length === 0 ? (
                <p className="p-4 text-xs text-[#5f6368]">
                  No domains registered yet. Add a domain above.
                </p>
              ) : (
                domains.map((d) => (
                  <div
                    key={d.id}
                    className="px-3.5 py-2.5 flex items-center justify-between gap-2"
                  >
                    <div className="flex items-center gap-2">
                      {d.is_verified ? (
                        <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                      ) : (
                        <XCircle className="w-4 h-4 text-amber-500" />
                      )}
                      <span className="text-sm font-medium">{d.name}</span>
                    </div>
                    <button
                      onClick={() => handleVerifyDns(d.name)}
                      disabled={verifyingDomain === d.name}
                      className="px-3 py-1 rounded-full border border-[#dadce0] hover:bg-[#f1f3f4] text-xs font-medium cursor-pointer"
                    >
                      {verifyingDomain === d.name ? "Checking..." : "Verify DNS"}
                    </button>
                  </div>
                ))
              )}
            </div>

            {dnsResult && (
              <div className="p-3.5 rounded-xl bg-[#f8f9fa] border border-[#e1e3e1] text-xs space-y-1.5">
                <p className="font-semibold text-[#1f1f1f]">
                  DNS Results for {dnsResult.domain}
                </p>
                <p>
                  MX:{" "}
                  <span className={dnsResult.mx.valid ? "text-emerald-700" : "text-rose-700"}>
                    {dnsResult.mx.valid ? dnsResult.mx.records.join(", ") : "Missing"}
                  </span>
                </p>
                <p>
                  SPF:{" "}
                  <span className={dnsResult.spf.valid ? "text-emerald-700" : "text-rose-700"}>
                    {dnsResult.spf.record || "Missing"}
                  </span>
                </p>
                <p>
                  DMARC:{" "}
                  <span className={dnsResult.dmarc.valid ? "text-emerald-700" : "text-rose-700"}>
                    {dnsResult.dmarc.record || "Missing"}
                  </span>
                </p>
                <p>
                  DKIM ({dnsResult.dkim.selector}):{" "}
                  <span className={dnsResult.dkim.valid ? "text-emerald-700" : "text-rose-700"}>
                    {dnsResult.dkim.valid ? "Found" : "Missing"}
                  </span>
                </p>
              </div>
            )}
          </section>

          {/* Mailbox Provisioning */}
          <section className="bg-white rounded-2xl border border-[#e1e3e1] p-5 space-y-4">
            <div className="flex items-center gap-2">
              <UserPlus className="w-4 h-4 text-[#1a73e8]" />
              <h2 className="text-sm font-semibold">
                Create Business Mailbox (virtual_users)
              </h2>
            </div>

            <form onSubmit={handleCreateUser} className="space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <input
                  type="email"
                  required
                  value={userEmail}
                  onChange={(e) => setUserEmail(e.target.value)}
                  placeholder="user@yourdomain.com"
                  className="px-3 py-2 text-sm rounded-xl border border-[#dadce0] focus:border-[#1a73e8] focus:outline-none"
                />
                <input
                  type="password"
                  required
                  value={userPassword}
                  onChange={(e) => setUserPassword(e.target.value)}
                  placeholder="Password (min 6 chars)"
                  className="px-3 py-2 text-sm rounded-xl border border-[#dadce0] focus:border-[#1a73e8] focus:outline-none"
                />
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <input
                  type="text"
                  value={userDisplayName}
                  onChange={(e) => setUserDisplayName(e.target.value)}
                  placeholder="Display Name"
                  className="px-3 py-2 text-sm rounded-xl border border-[#dadce0] focus:border-[#1a73e8] focus:outline-none"
                />
                <input
                  type="number"
                  value={userQuotaMb}
                  onChange={(e) => setUserQuotaMb(Number(e.target.value) || 5120)}
                  placeholder="Quota (MB)"
                  className="px-3 py-2 text-sm rounded-xl border border-[#dadce0] focus:border-[#1a73e8] focus:outline-none"
                />
                <select
                  value={userRole}
                  onChange={(e) =>
                    setUserRole(e.target.value === "admin" ? "admin" : "user")
                  }
                  className="px-3 py-2 text-sm rounded-xl border border-[#dadce0] bg-white focus:border-[#1a73e8] focus:outline-none"
                >
                  <option value="user">User</option>
                  <option value="admin">Admin</option>
                </select>
              </div>
              <button
                type="submit"
                className="px-5 py-2 rounded-full bg-[#0b57d0] hover:bg-[#0842a0] text-white text-xs font-medium cursor-pointer"
              >
                Create Mailbox
              </button>
            </form>

            <div className="divide-y divide-[#f1f3f4] border border-[#f1f3f4] rounded-xl max-h-64 overflow-y-auto">
              {users.length === 0 ? (
                <p className="p-4 text-xs text-[#5f6368]">
                  No mailboxes created yet. Add a domain first, then create a mailbox.
                </p>
              ) : (
                users.map((u) => (
                  <div
                    key={u.id}
                    className="px-3.5 py-2.5 flex items-center justify-between gap-2 text-xs"
                  >
                    <div>
                      <p className="font-semibold text-[#1f1f1f]">{u.email}</p>
                      <p className="text-[#5f6368]">
                        {u.display_name || "—"} • {u.quota_mb} MB
                      </p>
                    </div>
                    <span className="px-2 py-0.5 rounded-full bg-[#e8f0fe] text-[#1967d2] font-medium uppercase text-[10px]">
                      {u.role}
                    </span>
                  </div>
                ))
              )}
            </div>
          </section>
        </div>
      </motion.main>
    </div>
  );
}
