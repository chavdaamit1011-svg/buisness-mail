"use client";

import React, { Suspense, useEffect, useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import {
  Check,
  Copy,
  Download,
  FileCode2,
  ShieldAlert,
  ShieldCheck,
} from "lucide-react";

function parseRawHeaders(raw: string): Record<string, string> {
  const headerBlock = raw.split(/\r?\n\r?\n/)[0] || "";
  const unfolded = headerBlock.replace(/\r?\n[ \t]+/g, " ");
  const out: Record<string, string> = {};
  for (const line of unfolded.split(/\r?\n/)) {
    const idx = line.indexOf(":");
    if (idx <= 0) continue;
    const key = line.slice(0, idx).trim().toLowerCase();
    const val = line.slice(idx + 1).trim();
    if (!key) continue;
    out[key] = out[key] ? `${out[key]}; ${val}` : val;
  }
  return out;
}

function parseAuthResult(authHeader: string, key: "spf" | "dkim" | "dmarc") {
  const re = new RegExp(`${key}\\s*=\\s*([a-zA-Z0-9_-]+)(?:\\s*\\(([^)]*)\\))?`, "i");
  const match = authHeader.match(re);
  if (!match) return { status: "NONE", detail: "" };
  return {
    status: match[1].toUpperCase(),
    detail: (match[2] || "").trim(),
  };
}

function OriginalMessageContent() {
  const searchParams = useSearchParams();
  const folder = searchParams.get("folder") || "INBOX";
  const uid = searchParams.get("uid") || "";
  const account = searchParams.get("account") || "";

  const [loading, setLoading] = useState(Boolean(uid));
  const [error, setError] = useState<string | null>(null);
  const [raw, setRaw] = useState("");
  const [headers, setHeaders] = useState<Record<string, string>>({});
  const [copied, setCopied] = useState(false);

  const apiUrl = useMemo(() => {
    if (!uid) return "";
    const params = new URLSearchParams({ folder, uid });
    if (account) params.set("account", account);
    return `/api/mail/raw?${params.toString()}`;
  }, [folder, uid, account]);

  useEffect(() => {
    if (!apiUrl) return;
    let active = true;
    fetch(apiUrl, { cache: "no-store" })
      .then(async (res) => {
        const data = await res.json().catch(() => null);
        if (!res.ok || !data?.ok) {
          throw new Error(data?.error || "Failed to load original message.");
        }
        if (!active) return;
        const rawText = String(data.raw || "");
        const parsedFromRaw = parseRawHeaders(rawText);
        const apiHeaders = Object.fromEntries(
          Object.entries((data.headers || {}) as Record<string, unknown>).map(
            ([k, v]) => [k.toLowerCase(), String(v ?? "")]
          )
        );
        setRaw(rawText);
        setHeaders({ ...parsedFromRaw, ...apiHeaders });
      })
      .catch((err) => {
        if (!active) return;
        setError(
          err instanceof Error ? err.message : "Failed to load original message."
        );
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [apiUrl]);

  const authHeader = headers["authentication-results"] || "";
  const spf = parseAuthResult(authHeader, "spf");
  const dkim = parseAuthResult(authHeader, "dkim");
  const dmarc = parseAuthResult(authHeader, "dmarc");

  const handleCopy = () => {
    if (!raw) return;
    void navigator.clipboard.writeText(raw);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  return (
    <div className="min-h-screen w-full bg-[#f8f8f6] text-[#181c1a] py-5 px-4 sm:px-8">
      <div className="w-full space-y-5">
        {/* OneBox Header Card */}
        <header className="bg-white/95 rounded-3xl border border-[#e5e7e2] shadow-xs px-5 py-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-2xl bg-[#2a7de1]/10 text-[#2a7de1] flex items-center justify-center shrink-0">
              <FileCode2 className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h1 className="text-base font-semibold text-[#181c1a]">
                  Original Message
                </h1>
                <span className="px-2 py-0.5 rounded-full bg-[#2a7de1]/10 text-[#2a7de1] text-[10px] font-semibold">
                  OneBox Inspector
                </span>
              </div>
              <p className="text-xs text-[#5a655e] truncate">
                {headers["subject"] || "Raw RFC822 Headers & Authentication"}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {apiUrl && (
              <a
                href={`${apiUrl}&download=1`}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full bg-white hover:bg-[#f2f3ef] border border-[#e5e7e2] text-xs font-medium text-[#181c1a] transition-colors"
              >
                <Download className="w-3.5 h-3.5 text-[#046638]" />
                <span>Download .eml</span>
              </a>
            )}
            {raw && (
              <button
                type="button"
                onClick={handleCopy}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-[#2a7de1] hover:bg-[#1e64c2] text-xs font-semibold text-white cursor-pointer transition-colors"
              >
                {copied ? (
                  <>
                    <Check className="w-3.5 h-3.5" />
                    <span>Copied</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-3.5 h-3.5" />
                    <span>Copy Raw</span>
                  </>
                )}
              </button>
            )}
          </div>
        </header>

        {loading ? (
          <div className="bg-white/95 rounded-3xl border border-[#e5e7e2] p-10 text-center text-xs text-[#5a655e]">
            Loading original message headers...
          </div>
        ) : !apiUrl || error ? (
          <div className="bg-rose-50 rounded-3xl border border-rose-200 p-5 text-xs text-rose-700">
            {error || "Message UID is missing."}
          </div>
        ) : (
          <>
            {/* Authentication Pills */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              {[
                { label: "SPF", data: spf },
                { label: "DKIM", data: dkim },
                { label: "DMARC", data: dmarc },
              ].map(({ label, data }) => {
                const passed = data.status === "PASS";
                return (
                  <div
                    key={label}
                    className={`rounded-2xl border p-4 bg-white/95 flex items-start gap-3 ${
                      passed ? "border-[#046638]/30" : "border-[#e5e7e2]"
                    }`}
                  >
                    <div
                      className={`w-8 h-8 rounded-xl flex items-center justify-center shrink-0 ${
                        passed
                          ? "bg-[#046638]/10 text-[#046638]"
                          : "bg-amber-500/10 text-amber-700"
                      }`}
                    >
                      {passed ? (
                        <ShieldCheck className="w-4 h-4" />
                      ) : (
                        <ShieldAlert className="w-4 h-4" />
                      )}
                    </div>
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="text-xs font-semibold text-[#181c1a]">
                          {label}
                        </span>
                        <span
                          className={`px-2 py-0.5 rounded-full text-[10px] font-semibold ${
                            passed
                              ? "bg-[#046638]/10 text-[#046638]"
                              : "bg-[#f2f3ef] text-[#5a655e]"
                          }`}
                        >
                          {data.status}
                        </span>
                      </div>
                      {data.detail && (
                        <p className="text-[11px] text-[#5a655e] mt-1 break-all">
                          {data.detail}
                        </p>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Envelope Summary Card */}
            <section className="bg-white/95 rounded-3xl border border-[#e5e7e2] shadow-xs overflow-hidden">
              <div className="px-5 py-3 border-b border-[#f2f3ef] text-xs font-semibold text-[#181c1a]">
                Message Headers Summary
              </div>
              <div className="divide-y divide-[#f2f3ef] text-xs">
                {[
                  { label: "Message-ID", value: headers["message-id"] || "—", mono: true },
                  { label: "Date", value: headers["date"] || "—" },
                  { label: "From", value: headers["from"] || "—" },
                  { label: "To", value: headers["to"] || "—" },
                  ...(headers["cc"] ? [{ label: "Cc", value: headers["cc"] }] : []),
                  { label: "Subject", value: headers["subject"] || "—" },
                ].map((row) => (
                  <div
                    key={row.label}
                    className="px-5 py-2.5 flex flex-col sm:flex-row sm:items-center gap-1 sm:gap-4"
                  >
                    <span className="sm:w-28 shrink-0 font-semibold text-[#5a655e]">
                      {row.label}
                    </span>
                    <span
                      className={`break-all ${
                        row.mono
                          ? "font-mono text-[11px] text-[#046638]"
                          : "text-[#181c1a]"
                      }`}
                    >
                      {row.value}
                    </span>
                  </div>
                ))}
              </div>
            </section>

            {/* Raw RFC822 Source */}
            <section className="bg-[#121614] text-[#e6ede8] rounded-3xl border border-[#242c28] shadow-xs overflow-hidden">
              <div className="px-5 py-3 border-b border-[#242c28] flex items-center justify-between text-xs">
                <span className="font-semibold text-[#a8b8ae]">
                  Raw RFC822 Source
                </span>
                <span className="text-[11px] text-[#7a8a80] font-mono">
                  {raw.length.toLocaleString()} bytes
                </span>
              </div>
              <pre className="p-5 text-[11px] leading-relaxed font-mono whitespace-pre-wrap break-all overflow-x-auto">
                {raw}
              </pre>
            </section>
          </>
        )}
      </div>
    </div>
  );
}

export default function OriginalMessagePage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen bg-[#f8f8f6] flex items-center justify-center text-xs text-[#5a655e]">
          Loading...
        </div>
      }
    >
      <OriginalMessageContent />
    </Suspense>
  );
}
