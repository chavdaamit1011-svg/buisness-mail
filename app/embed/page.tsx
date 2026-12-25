"use client";

import React, { Suspense, useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { AlertTriangle, KeyRound } from "lucide-react";
import OneBoxLoader from "../components/ui/OneBoxLoader";

function getOrCreateEmbedDeviceId(explicit?: string | null): string {
  if (explicit && explicit.trim()) return explicit.trim();
  try {
    const existing = localStorage.getItem("onebox_embed_device_id");
    if (existing) return existing;
    const generated = `web-${crypto.randomUUID().slice(0, 12)}`;
    localStorage.setItem("onebox_embed_device_id", generated);
    return generated;
  } catch {
    return `web-${Math.random().toString(36).slice(2, 12)}`;
  }
}

function EmbedBootstrap() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const apiKey = (searchParams.get("apiKey") || searchParams.get("key") || "").trim();
  const [asyncError, setAsyncError] = useState<string | null>(null);
  const error = !apiKey
    ? "Missing API key. Pass ?apiKey=YOUR_API_KEY in the embed URL."
    : asyncError;

  useEffect(() => {
    if (!apiKey) return;
    const explicitDeviceId = searchParams.get("deviceId");
    const deviceName =
      searchParams.get("deviceName") ||
      (typeof navigator !== "undefined" ? navigator.platform || "External Browser" : "External Browser");

    const deviceId = getOrCreateEmbedDeviceId(explicitDeviceId);
    let cancelled = false;

    fetch("/api/embed/verify", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        apiKey,
        deviceId,
        deviceName,
      }),
    })
      .then(async (res) => {
        const data = await res.json().catch(() => null);
        if (cancelled) return;
        if (!res.ok || !data?.ok) {
          setAsyncError(data?.error || "Unable to authorize this API key or device.");
          return;
        }
        router.replace(data.authenticated ? "/inbox" : "/login");
      })
      .catch(() => {
        if (!cancelled) {
          setAsyncError("Network error while verifying OneBox API key.");
        }
      });

    return () => {
      cancelled = true;
    };
  }, [apiKey, searchParams, router]);

  if (error) {
    return (
      <div className="min-h-screen bg-[#f8f8f6] flex items-center justify-center p-4">
        <div className="w-full max-w-md bg-white rounded-3xl border border-[#e5e7e2] shadow-lg p-6 text-center space-y-3">
          <div className="w-12 h-12 mx-auto rounded-2xl bg-rose-50 text-rose-600 flex items-center justify-center">
            <AlertTriangle className="w-6 h-6" />
          </div>
          <h1 className="text-base font-semibold text-[#181c1a]">
            OneBox API Access Blocked
          </h1>
          <p className="text-xs text-[#5a655e] leading-relaxed">{error}</p>
          <div className="pt-2 flex items-center justify-center gap-1.5 text-[11px] text-[#5a655e]">
            <KeyRound className="w-3.5 h-3.5" />
            <span>Contact your OneBox Administrator to manage API keys or devices.</span>
          </div>
        </div>
      </div>
    );
  }

  return <OneBoxLoader label="Connecting OneBox..." />;
}

export default function EmbedPage() {
  return (
    <Suspense fallback={<OneBoxLoader label="Connecting OneBox..." />}>
      <EmbedBootstrap />
    </Suspense>
  );
}
