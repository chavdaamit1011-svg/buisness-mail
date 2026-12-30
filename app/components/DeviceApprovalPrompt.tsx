"use client";

import React, { useEffect, useRef, useState } from "react";
import { Bell, ShieldAlert, Smartphone, CheckCircle2, XCircle, User } from "lucide-react";
import BrandLogo from "./ui/BrandLogo";

interface PendingChallenge {
  challengeId: string;
  email: string;
  options: number[];
  newDeviceLabel: string;
  newIp: string;
  createdAt: string;
}

interface DeviceApprovalPromptProps {
  activeEmail?: string | null;
  onStatusToast?: (msg: string) => void;
}

export default function DeviceApprovalPrompt({
  activeEmail,
  onStatusToast,
}: DeviceApprovalPromptProps) {
  const [challenge, setChallenge] = useState<PendingChallenge | null>(null);
  const [stage, setStage] = useState<"confirm" | "pick">("confirm");
  const [submitting, setSubmitting] = useState(false);
  const [notifPermission, setNotifPermission] = useState<NotificationPermission | "unsupported">(() => {
    if (typeof window === "undefined" || typeof Notification === "undefined") {
      return "unsupported";
    }
    return Notification.permission;
  });
  const notifiedChallengeIdRef = useRef<string | null>(null);

  const fireSystemNotification = async (item: PendingChallenge) => {
    if (typeof window === "undefined" || typeof Notification === "undefined") return;
    if (Notification.permission !== "granted") return;
    if (notifiedChallengeIdRef.current === item.challengeId) return;
    notifiedChallengeIdRef.current = item.challengeId;

    const title = "OneBox Sign-In Approval";
    const options: NotificationOptions = {
      body: `${item.email} — Sign-in attempt on ${item.newDeviceLabel} (${item.newIp}). Tap to approve.`,
      icon: "/favicon.png",
      badge: "/favicon.png",
      tag: `onebox-2fa-${item.challengeId}`,
      requireInteraction: true,
      data: { url: "/inbox" },
    };

    try {
      if ("serviceWorker" in navigator) {
        const reg = await navigator.serviceWorker.ready;
        if (reg && typeof reg.showNotification === "function") {
          await reg.showNotification(title, options);
          return;
        }
      }
      const n = new Notification(title, options);
      n.onclick = () => {
        window.focus();
        n.close();
      };
    } catch {
      // ignore notification API restrictions
    }
  };

  useEffect(() => {
    if (!activeEmail) return;
    let cancelled = false;

    const poll = async () => {
      try {
        const res = await fetch("/api/auth/login-approval", {
          cache: "no-store",
        });
        const data = await res.json().catch(() => null);
        if (cancelled) return;
        const next: PendingChallenge | null = data?.challenge || null;
        setChallenge((prev) => {
          if (next && prev?.challengeId !== next.challengeId) {
            setStage("confirm");
          }
          return next;
        });
        if (next) {
          void fireSystemNotification(next);
        }
      } catch {
        // ignore transient poll errors
      }
    };

    void poll();
    const timer = setInterval(poll, 3500);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [activeEmail]);

  if (!challenge) return null;

  const handleDeny = async () => {
    setSubmitting(true);
    try {
      await fetch("/api/auth/login-approval", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          challengeId: challenge.challengeId,
          decision: "deny",
        }),
      });
      setChallenge(null);
      setStage("confirm");
      onStatusToast?.("Sign-in attempt blocked.");
    } finally {
      setSubmitting(false);
    }
  };

  const handlePickNumber = async (num: number) => {
    setSubmitting(true);
    try {
      const res = await fetch("/api/auth/login-approval", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          challengeId: challenge.challengeId,
          decision: "pick",
          number: num,
        }),
      });
      const data = await res.json().catch(() => null);
      setChallenge(null);
      setStage("confirm");
      if (data?.approved) {
        onStatusToast?.("Device sign-in approved!");
      } else {
        onStatusToast?.("Wrong number selected — sign-in denied.");
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[120] bg-[#f8f8f6] flex flex-col items-center justify-center p-4 sm:p-6 overflow-y-auto">
      <div className="w-full max-w-4xl bg-white rounded-3xl border border-[#e5e7e2] shadow-[0_12px_40px_rgba(24,28,26,0.06)] p-7 sm:p-10">
        <div className="grid grid-cols-1 md:grid-cols-2 gap-8 md:gap-12 items-start">
          {/* Left Column: Branding & Account */}
          <div className="space-y-4">
            <BrandLogo size="md" showSubtitle />

            <div className="space-y-3 pt-2">
              <h1 className="text-2xl sm:text-3xl font-semibold text-[#181c1a] tracking-tight">
                {stage === "confirm" ? "Trying to sign in?" : "Tap the matching number"}
              </h1>
              <div className="inline-flex items-center gap-2 pl-1.5 pr-3 py-1 rounded-full border border-[#e5e7e2] bg-[#f8f8f6] text-xs font-medium text-[#181c1a]">
                <span className="w-5 h-5 rounded-full bg-[#2a7de1] text-white flex items-center justify-center">
                  <User className="w-3 h-3" />
                </span>
                <span className="truncate max-w-[240px]">{challenge.email}</span>
              </div>
              <p className="text-xs text-[#5a655e] leading-relaxed">
                {stage === "confirm"
                  ? "Another device is trying to sign in to your OneBox account. Confirm whether this was you."
                  : "Select the same 2-digit number shown on the device trying to sign in."}
              </p>
            </div>
          </div>

          {/* Right Column: Device Details & Actions */}
          <div className="space-y-5 md:pt-4">
            <div className="p-4 rounded-2xl bg-[#f8f8f6] border border-[#e5e7e2] flex items-center gap-3.5 text-xs">
              <div className="w-10 h-10 rounded-2xl bg-[#2a7de1]/10 text-[#2a7de1] flex items-center justify-center shrink-0">
                {stage === "confirm" ? (
                  <ShieldAlert className="w-5 h-5" />
                ) : (
                  <Smartphone className="w-5 h-5" />
                )}
              </div>
              <div className="min-w-0">
                <p className="font-semibold text-[#181c1a] truncate">
                  {challenge.newDeviceLabel}
                </p>
                <p className="text-[11px] text-[#5a655e] mt-0.5">
                  IP Address: {challenge.newIp}
                </p>
              </div>
            </div>

            {stage === "confirm" ? (
              <>
                {notifPermission === "default" && (
                  <button
                    type="button"
                    onClick={async () => {
                      if (typeof Notification === "undefined") return;
                      const perm = await Notification.requestPermission();
                      setNotifPermission(perm);
                      if (perm === "granted" && challenge) {
                        notifiedChallengeIdRef.current = null;
                        void fireSystemNotification(challenge);
                      }
                    }}
                    className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2.5 rounded-xl bg-[#2a7de1]/8 hover:bg-[#2a7de1]/15 text-xs font-medium text-[#2a7de1] cursor-pointer transition-colors"
                  >
                    <Bell className="w-3.5 h-3.5" />
                    <span>Enable Windows / Mobile PWA System Notifications</span>
                  </button>
                )}
                <div className="grid grid-cols-2 gap-3 pt-1">
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={handleDeny}
                    className="inline-flex items-center justify-center gap-1.5 px-4 py-3 rounded-full border border-[#e5e7e2] hover:bg-[#4a007e]/10 text-xs font-semibold text-[#4a007e] cursor-pointer transition-colors"
                  >
                    <XCircle className="w-4 h-4" />
                    <span>No, it&apos;s not me</span>
                  </button>
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={() => setStage("pick")}
                    className="inline-flex items-center justify-center gap-1.5 px-4 py-3 rounded-full bg-[#2a7de1] hover:bg-[#1e64c2] text-xs font-semibold text-white cursor-pointer transition-colors shadow-xs"
                  >
                    <CheckCircle2 className="w-4 h-4" />
                    <span>Yes, it&apos;s me</span>
                  </button>
                </div>
              </>
            ) : (
              <>
                <div className="grid grid-cols-3 gap-3 py-1">
                  {challenge.options.map((num) => (
                    <button
                      key={num}
                      type="button"
                      disabled={submitting}
                      onClick={() => void handlePickNumber(num)}
                      className="h-20 rounded-2xl border-2 border-[#e5e7e2] hover:border-[#2a7de1] hover:bg-[#2a7de1]/5 text-2xl font-bold text-[#181c1a] cursor-pointer transition-all"
                    >
                      {num}
                    </button>
                  ))}
                </div>
                <div className="flex justify-end pt-1">
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={handleDeny}
                    className="text-xs font-medium text-[#5a655e] hover:text-[#4a007e] cursor-pointer"
                  >
                    Cancel &amp; Deny
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
