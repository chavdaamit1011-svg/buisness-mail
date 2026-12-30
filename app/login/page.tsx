"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { AnimatePresence, motion } from "framer-motion";
import { ArrowLeft, ChevronDown, Loader2, User, X } from "lucide-react";
import BrandLogo from "../components/ui/BrandLogo";
import OneBoxLoader from "../components/ui/OneBoxLoader";
import { hoverScaleProps, pageVariants } from "../../lib/motion";

export default function LoginPage() {
  const [mounted, setMounted] = useState(false);
  type ProviderHint =
    | "auto"
    | "stalwart"
    | "gmail-app"
    | "yahoo-app"
    | "zoho-app"
    | "outlook-app"
    | "custom-imap";

  const [step, setStep] = useState<"email" | "password">("email");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [providerHint, setProviderHint] = useState<ProviderHint>("auto");
  const [customImapHost, setCustomImapHost] = useState("");
  const [customImapPort, setCustomImapPort] = useState("993");
  const [customSmtpHost, setCustomSmtpHost] = useState("");
  const [customSmtpPort, setCustomSmtpPort] = useState("465");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [approvalChallenge, setApprovalChallenge] = useState<{
    challengeId: string;
    verificationNumber: number;
    email: string;
    deviceLabel: string;
  } | null>(null);
  const [savedAccounts, setSavedAccounts] = useState<
    Array<{ email: string; providerHint?: ProviderHint; lastUsedAt: number }>
  >([]);

  const SAVED_ACCOUNTS_KEY = "onebox_saved_accounts_v1";

  useEffect(() => {
    const id = setTimeout(() => {
      setMounted(true);
      if (typeof window !== "undefined") {
        const sp = new URLSearchParams(window.location.search);
        let allowAdd = false;
        try {
          allowAdd = sessionStorage.getItem("onebox_allow_add_login") === "1";
          if (allowAdd) sessionStorage.removeItem("onebox_allow_add_login");
        } catch {
          // Ignore
        }
        const checkAuthAndSkip = () => {
          fetch("/api/auth/me", { cache: "no-store" })
            .then((r) => (r.ok ? r.json() : null))
            .then((d) => {
              if (d?.authenticated) {
                window.location.replace("/inbox");
              }
            })
            .catch(() => null);
        };
        if (!allowAdd) {
          checkAuthAndSkip();
        }
        const onPageShow = (e: PageTransitionEvent) => {
          if (e.persisted) checkAuthAndSkip();
        };
        window.addEventListener("pageshow", onPageShow);
        try {
          const rawSaved = localStorage.getItem(SAVED_ACCOUNTS_KEY);
          if (rawSaved) {
            const parsed = JSON.parse(rawSaved);
            if (Array.isArray(parsed)) {
              setSavedAccounts(
                parsed.filter(
                  (item): item is { email: string; providerHint?: ProviderHint; lastUsedAt: number } =>
                    Boolean(item && typeof item.email === "string" && item.email.includes("@"))
                )
              );
            }
          }
        } catch {
          // Ignore malformed localStorage
        }
        const providerParam = sp.get("provider");
        if (
          providerParam === "stalwart" ||
          providerParam === "gmail-app" ||
          providerParam === "yahoo-app" ||
          providerParam === "zoho-app" ||
          providerParam === "outlook-app" ||
          providerParam === "custom-imap"
        ) {
          setProviderHint(providerParam);
        }
        const errCode = sp.get("error");
        if (errCode) {
          const messages: Record<string, string> = {
            google_not_configured:
              "Google OAuth is not configured yet (add GOOGLE_CLIENT_ID & GOOGLE_CLIENT_SECRET in .env.local). Meanwhile, you can sign in with your Gmail address + 16-character Google App Password!",
            invalid_google_state:
              "Google sign-in session expired. Please try again.",
            google_token_failed:
              "Could not verify Google authorization code. Please try again.",
            google_imap_denied:
              "Google account connected, but Gmail IMAP permission was not granted. Please allow full Gmail access.",
          };
          setError(
            messages[errCode] || `Google sign-in failed (${errCode}).`
          );
        }
      }
    }, 0);
    return () => clearTimeout(id);
  }, []);

  useEffect(() => {
    const onPopState = () => {
      const sp = new URLSearchParams(window.location.search);
      const urlStep = sp.get("step");
      if (urlStep === "password" && email.trim()) {
        setStep("password");
      } else {
        setError("");
        setPassword("");
        setStep("email");
      }
    };
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, [email]);

  const goBackToEmailStep = () => {
    setError("");
    setPassword("");
    if (
      typeof window !== "undefined" &&
      new URLSearchParams(window.location.search).get("step") === "password"
    ) {
      window.history.back();
    } else {
      setStep("email");
    }
  };

  const normalizedEmail = email.trim().toLowerCase();
  const detectedProvider: Exclude<ProviderHint, "auto"> = (() => {
    if (normalizedEmail.endsWith("@gmail.com") || normalizedEmail.endsWith("@googlemail.com")) {
      return "gmail-app";
    }
    if (
      normalizedEmail.includes("@yahoo.") ||
      normalizedEmail.endsWith("@ymail.com") ||
      normalizedEmail.endsWith("@rocketmail.com")
    ) {
      return "yahoo-app";
    }
    if (
      normalizedEmail.endsWith("@zoho.com") ||
      normalizedEmail.endsWith("@zoho.in") ||
      normalizedEmail.endsWith("@zohomail.com") ||
      normalizedEmail.endsWith("@zohomail.in")
    ) {
      return "zoho-app";
    }
    if (
      normalizedEmail.endsWith("@outlook.com") ||
      normalizedEmail.endsWith("@hotmail.com") ||
      normalizedEmail.endsWith("@live.com") ||
      normalizedEmail.endsWith("@msn.com")
    ) {
      return "outlook-app";
    }
    return "stalwart";
  })();

  const effectiveProvider: Exclude<ProviderHint, "auto"> =
    providerHint === "auto" ? detectedProvider : providerHint;
  const isGmailEmail = effectiveProvider === "gmail-app";

  const handleNextStep = (e: React.FormEvent) => {
    e.preventDefault();
    const clean = email.trim();
    if (!clean || !clean.includes("@")) {
      setError("Please enter a valid email address.");
      return;
    }
    setError("");
    setStep("password");
    if (typeof window !== "undefined") {
      const sp = new URLSearchParams(window.location.search);
      if (sp.get("step") !== "password") {
        sp.set("step", "password");
        window.history.pushState(
          { step: "password" },
          "",
          `${window.location.pathname}?${sp.toString()}`
        );
      }
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!password) {
      setError("Please enter your password.");
      return;
    }
    if (effectiveProvider === "custom-imap" && !customImapHost.trim()) {
      setError("Please enter your IMAP server host (e.g. imap.zoho.in).");
      return;
    }
    setError("");
    setLoading(true);
    try {
      const res = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: email.trim(),
          password,
          providerHint,
          ...(effectiveProvider === "custom-imap"
            ? {
                customImapHost: customImapHost.trim(),
                customImapPort: Number(customImapPort) || 993,
                customSmtpHost: customSmtpHost.trim() || customImapHost.trim().replace(/^imap\./i, "smtp."),
                customSmtpPort: Number(customSmtpPort) || 465,
              }
            : {}),
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        throw new Error(data.error || "Login failed");
      }
      if (data.requiresDeviceApproval && data.challengeId) {
        setApprovalChallenge({
          challengeId: data.challengeId,
          verificationNumber: Number(data.verificationNumber),
          email: data.email || email.trim().toLowerCase(),
          deviceLabel: data.deviceLabel || "This device",
        });
        return;
      }
      if (typeof window !== "undefined") {
        try {
          const cleanEmail = email.trim().toLowerCase();
          const next = [
            { email: cleanEmail, providerHint, lastUsedAt: Date.now() },
            ...savedAccounts.filter((a) => a.email.toLowerCase() !== cleanEmail),
          ].slice(0, 8);
          localStorage.setItem(SAVED_ACCOUNTS_KEY, JSON.stringify(next));
        } catch {
          // Ignore storage quota errors
        }
      }
      window.location.replace("/inbox");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Login failed");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (!approvalChallenge) return;
    let cancelled = false;

    const poll = async () => {
      try {
        const res = await fetch(
          `/api/auth/login-approval?challengeId=${encodeURIComponent(
            approvalChallenge.challengeId
          )}`,
          { cache: "no-store" }
        );
        const data = await res.json().catch(() => null);
        if (cancelled || !data) return;

        if (data.status === "approved") {
          const doneRes = await fetch("/api/auth/login-approval", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              challengeId: approvalChallenge.challengeId,
              decision: "complete",
            }),
          });
          const doneData = await doneRes.json().catch(() => null);
          if (!doneRes.ok || !doneData?.ok) {
            setApprovalChallenge(null);
            setError(doneData?.error || "Could not complete approved sign-in.");
            return;
          }
          try {
            const cleanEmail = approvalChallenge.email.toLowerCase();
            const next = [
              { email: cleanEmail, providerHint, lastUsedAt: Date.now() },
              ...savedAccounts.filter((a) => a.email.toLowerCase() !== cleanEmail),
            ].slice(0, 8);
            localStorage.setItem(SAVED_ACCOUNTS_KEY, JSON.stringify(next));
          } catch {
            // ignore
          }
          window.location.replace("/inbox");
        } else if (data.status === "denied") {
          setApprovalChallenge(null);
          setError("Sign-in was denied or the wrong number was selected on your other device.");
        } else if (data.status === "expired") {
          setApprovalChallenge(null);
          setError("Verification timed out. Please try signing in again.");
        }
      } catch {
        // ignore transient poll errors
      }
    };

    const timer = setInterval(poll, 2000);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [approvalChallenge, providerHint, savedAccounts]);

  if (!mounted) {
    return <OneBoxLoader label="Loading Sign in..." />;
  }

  return (
    <div className="min-h-screen bg-[#f8f8f6] flex flex-col items-center justify-center p-4 sm:p-6 overflow-y-auto">
      <motion.div
        variants={pageVariants}
        initial="initial"
        animate="animate"
        className="w-full max-w-4xl"
      >
        <div className="bg-white rounded-3xl border border-[#e5e7e2] shadow-[0_12px_40px_rgba(24,28,26,0.06)] p-7 sm:p-10">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-8 md:gap-12 items-start">
            {/* Left Branding & Step Heading */}
            <div className="space-y-4">
              <BrandLogo size="md" showSubtitle />

              <AnimatePresence mode="wait">
                {approvalChallenge ? (
                  <motion.div
                    key="step-device-approval"
                    initial={{ opacity: 0, x: 14 }}
                    animate={{ opacity: 1, x: 0 }}
                    exit={{ opacity: 0, x: -14 }}
                    transition={{ duration: 0.18 }}
                    className="space-y-5"
                  >
                    <div className="p-6 rounded-2xl bg-[#f8f8f6] border border-[#e5e7e2] text-center space-y-3">
                      <p className="text-xs font-semibold text-[#2a7de1] uppercase tracking-wider">
                        2-Step Device Verification
                      </p>
                      <div className="mx-auto w-20 h-20 rounded-full bg-white border-2 border-[#2a7de1] shadow-xs flex items-center justify-center text-3xl font-bold text-[#181c1a]">
                        {approvalChallenge.verificationNumber}
                      </div>
                      <p className="text-sm font-semibold text-[#181c1a]">
                        Check your signed-in OneBox device
                      </p>
                      <p className="text-xs text-[#5a655e] leading-relaxed">
                        A sign-in prompt was sent to your already signed-in device. Tap{" "}
                        <strong>Yes, it&apos;s me</strong> and then tap{" "}
                        <strong>{approvalChallenge.verificationNumber}</strong> to sign in.
                      </p>
                    </div>
                    <div className="flex items-center justify-between">
                      <span className="inline-flex items-center gap-2 text-xs text-[#5a655e]">
                        <Loader2 className="w-3.5 h-3.5 animate-spin text-[#2a7de1]" />
                        Waiting for approval...
                      </span>
                      <button
                        type="button"
                        onClick={() => setApprovalChallenge(null)}
                        className="text-xs font-medium text-[#2a7de1] hover:underline cursor-pointer"
                      >
                        Cancel
                      </button>
                    </div>
                  </motion.div>
                ) : step === "email" ? (
                  <motion.div
                    key="left-email"
                    initial={{ opacity: 0, x: -10 }}
                    animate={{ opacity: 1, x: 0 }}
                    exit={{ opacity: 0, x: -10 }}
                    transition={{ duration: 0.18 }}
                    className="space-y-2 pt-2"
                  >
                    <h1 className="text-3xl font-semibold text-[#181c1a] tracking-tight">
                      Sign in
                    </h1>
                    <p className="text-sm text-[#5a655e] leading-relaxed">
                      with your OneBox Business Account to continue to your
                      workspace.
                    </p>
                  </motion.div>
                ) : (
                  <motion.div
                    key="left-password"
                    initial={{ opacity: 0, x: 10 }}
                    animate={{ opacity: 1, x: 0 }}
                    exit={{ opacity: 0, x: 10 }}
                    transition={{ duration: 0.18 }}
                    className="space-y-3 pt-2"
                  >
                    <h1 className="text-3xl font-semibold text-[#181c1a] tracking-tight">
                      Welcome
                    </h1>
                      <button
                        type="button"
                        onClick={goBackToEmailStep}
                        className="inline-flex items-center gap-2 pl-1.5 pr-3 py-1 rounded-full border border-[#e5e7e2] bg-[#f8f8f6] hover:bg-[#f2f3ef] text-xs font-medium text-[#181c1a] cursor-pointer transition-colors"
                      >
                      <span className="w-5 h-5 rounded-full bg-[#2a7de1] text-white flex items-center justify-center">
                        <User className="w-3 h-3" />
                      </span>
                      <span className="truncate max-w-[220px]">{email}</span>
                      <ChevronDown className="w-3.5 h-3.5 text-[#5a655e]" />
                    </button>
                  </motion.div>
                )}
              </AnimatePresence>
            </div>

            {/* Right Step Form */}
            <div className="md:pt-6">
              {error && (
                <motion.div
                  initial={{ opacity: 0, y: -4 }}
                  animate={{ opacity: 1, y: 0 }}
                  className="mb-4 px-4 py-2.5 rounded-xl bg-[#4a007e]/8 border border-[#4a007e]/25 text-xs font-medium text-[#4a007e]"
                >
                  {error}
                </motion.div>
              )}

              <AnimatePresence mode="wait">
                {approvalChallenge ? (
                  <motion.div
                    key="step-device-approval"
                    initial={{ opacity: 0, x: 14 }}
                    animate={{ opacity: 1, x: 0 }}
                    exit={{ opacity: 0, x: -14 }}
                    transition={{ duration: 0.18 }}
                    className="space-y-5"
                  >
                    <div className="p-6 rounded-2xl bg-[#f8f8f6] border border-[#e5e7e2] text-center space-y-3">
                      <p className="text-xs font-semibold text-[#2a7de1] uppercase tracking-wider">
                        2-Step Device Verification
                      </p>
                      <div className="mx-auto w-20 h-20 rounded-full bg-white border-2 border-[#2a7de1] shadow-xs flex items-center justify-center text-3xl font-bold text-[#181c1a]">
                        {approvalChallenge.verificationNumber}
                      </div>
                      <p className="text-sm font-semibold text-[#181c1a]">
                        Check your signed-in OneBox device
                      </p>
                      <p className="text-xs text-[#5a655e] leading-relaxed">
                        A sign-in prompt was sent to your already signed-in device. Tap{" "}
                        <strong>Yes, it&apos;s me</strong> and then tap{" "}
                        <strong>{approvalChallenge.verificationNumber}</strong> to sign in.
                      </p>
                    </div>
                    <div className="flex items-center justify-between">
                      <span className="inline-flex items-center gap-2 text-xs text-[#5a655e]">
                        <Loader2 className="w-3.5 h-3.5 animate-spin text-[#2a7de1]" />
                        Waiting for approval...
                      </span>
                      <button
                        type="button"
                        onClick={() => setApprovalChallenge(null)}
                        className="text-xs font-medium text-[#2a7de1] hover:underline cursor-pointer"
                      >
                        Cancel
                      </button>
                    </div>
                  </motion.div>
                ) : step === "email" ? (
                  <motion.form
                    key="step-email"
                    initial={{ opacity: 0, x: 14 }}
                    animate={{ opacity: 1, x: 0 }}
                    exit={{ opacity: 0, x: -14 }}
                    transition={{ duration: 0.18 }}
                    onSubmit={handleNextStep}
                    className="space-y-5"
                  >
                    {savedAccounts.length > 0 && (
                      <div className="space-y-2">
                        <span className="block text-xs font-medium text-[#5a655e]">
                          Saved accounts
                        </span>
                        <div className="divide-y divide-[#f2f3ef] rounded-2xl border border-[#e5e7e2] bg-[#f8f8f6] overflow-hidden max-h-44 overflow-y-auto">
                          {savedAccounts.map((acc) => (
                            <div
                              key={acc.email}
                              role="button"
                              tabIndex={0}
                              onClick={() => {
                                setError("");
                                setPassword("");
                                setEmail(acc.email);
                                setProviderHint(acc.providerHint || "auto");
                                setStep("password");
                                if (typeof window !== "undefined") {
                                  const sp = new URLSearchParams(window.location.search);
                                  if (sp.get("step") !== "password") {
                                    sp.set("step", "password");
                                    window.history.pushState(
                                      { step: "password" },
                                      "",
                                      `${window.location.pathname}?${sp.toString()}`
                                    );
                                  }
                                }
                              }}
                              onKeyDown={(e) => {
                                if (e.key === "Enter" || e.key === " ") {
                                  e.preventDefault();
                                  (e.currentTarget as HTMLDivElement).click();
                                }
                              }}
                              className="px-3.5 py-2.5 flex items-center justify-between gap-2.5 hover:bg-white cursor-pointer transition-colors"
                            >
                              <div className="flex items-center gap-2.5 min-w-0">
                                <span className="w-7 h-7 rounded-full bg-[#2a7de1] text-white text-xs font-semibold flex items-center justify-center shrink-0 uppercase">
                                  {acc.email.slice(0, 1)}
                                </span>
                                <span className="text-xs font-medium text-[#181c1a] truncate">
                                  {acc.email}
                                </span>
                              </div>
                              <button
                                type="button"
                                title="Remove saved account"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  const next = savedAccounts.filter(
                                    (item) => item.email !== acc.email
                                  );
                                  setSavedAccounts(next);
                                  try {
                                    localStorage.setItem(
                                      SAVED_ACCOUNTS_KEY,
                                      JSON.stringify(next)
                                    );
                                  } catch {
                                    // Ignore
                                  }
                                }}
                                className="p-1 rounded-full text-[#5a655e] hover:text-[#4a007e] hover:bg-[#f2f3ef] shrink-0 cursor-pointer"
                              >
                                <X className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}

                    <div>
                      <label className="block text-xs font-medium text-[#2a7de1] mb-1.5">
                        Email address
                      </label>
                      <input
                        type="email"
                        name="email"
                        autoComplete="username"
                        required
                        autoFocus
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        placeholder="you@yourcompany.com or you@gmail.com"
                        className="w-full px-4 py-3 text-sm rounded-xl border border-[#e5e7e2] focus:border-[#2a7de1] focus:ring-2 focus:ring-[#2a7de1]/15 focus:outline-none text-[#181c1a]"
                      />
                    </div>

                    <p className="text-xs text-[#5a655e] leading-relaxed">
                      Enter your OneBox business email or any{" "}
                      <strong className="text-[#181c1a]">@gmail.com</strong>{" "}
                      account (App Password) to add it to your switcher.
                    </p>

                    <div className="flex items-center justify-between pt-1">
                      <Link
                        href="/inbox"
                        className="inline-flex items-center gap-1.5 text-xs font-medium text-[#046638] hover:underline"
                      >
                        <ArrowLeft className="w-3.5 h-3.5" />
                        Back to OneBox
                      </Link>

                      <motion.button
                        {...hoverScaleProps}
                        type="submit"
                        className="px-6 py-2.5 rounded-full bg-[#2a7de1] hover:bg-[#1e64c2] text-white text-xs font-semibold cursor-pointer shadow-sm transition-colors"
                      >
                        Next
                      </motion.button>
                    </div>

                    <div className="relative py-1 flex items-center">
                      <div className="flex-1 border-t border-[#e5e7e2]" />
                      <span className="px-3 text-[11px] font-medium text-[#5a655e]">
                        or connect Google
                      </span>
                      <div className="flex-1 border-t border-[#e5e7e2]" />
                    </div>

                    <button
                      type="button"
                      onClick={() => {
                        // eslint-disable-next-line @next/next/no-location-assign-relative-destination
                        window.location.assign("/api/auth/google");
                      }}
                      className="w-full py-2.5 px-4 rounded-full border border-[#e5e7e2] bg-white hover:bg-[#f8f8f6] hover:border-[#2a7de1]/40 flex items-center justify-center gap-2.5 text-xs font-semibold text-[#181c1a] transition-colors shadow-2xs cursor-pointer"
                    >
                      <svg className="w-4 h-4" viewBox="0 0 24 24" aria-hidden="true">
                        <path
                          fill="#4285F4"
                          d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17Z"
                        />
                        <path
                          fill="#34A853"
                          d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.31 24 12 24Z"
                        />
                        <path
                          fill="#FBBC05"
                          d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14Z"
                        />
                        <path
                          fill="#EA4335"
                          d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96Z"
                        />
                      </svg>
                      <span>Sign in with Google</span>
                    </button>
                  </motion.form>
                ) : (
                  <motion.form
                    key="step-password"
                    initial={{ opacity: 0, x: 14 }}
                    animate={{ opacity: 1, x: 0 }}
                    exit={{ opacity: 0, x: -14 }}
                    transition={{ duration: 0.18 }}
                    onSubmit={handleSubmit}
                    className="space-y-5"
                  >
                    <div>
                      <input
                        type="email"
                        name="email"
                        autoComplete="username"
                        value={email}
                        readOnly
                        tabIndex={-1}
                        aria-hidden="true"
                        className="sr-only"
                      />
                      <div className="mb-3">
                        <span className="block text-[11px] font-medium text-[#5a655e] mb-1.5">
                          Mail Provider
                        </span>
                        <div className="flex flex-wrap gap-1.5">
                          {(
                            [
                              { id: "auto", label: `Auto (${detectedProvider === "stalwart" ? "OneBox" : detectedProvider.replace("-app", "")})` },
                              { id: "stalwart", label: "OneBox" },
                              { id: "gmail-app", label: "Gmail" },
                              { id: "zoho-app", label: "Zoho" },
                              { id: "yahoo-app", label: "Yahoo" },
                              { id: "outlook-app", label: "Outlook" },
                              { id: "custom-imap", label: "Custom IMAP" },
                            ] as { id: ProviderHint; label: string }[]
                          ).map((item) => {
                            const active = providerHint === item.id;
                            return (
                              <button
                                key={item.id}
                                type="button"
                                onClick={() => setProviderHint(item.id)}
                                className={`px-2.5 py-1 rounded-full text-[11px] font-medium border transition-colors cursor-pointer ${
                                  active
                                    ? "bg-[#2a7de1] text-white border-[#2a7de1]"
                                    : "bg-white text-[#5a655e] border-[#e5e7e2] hover:border-[#2a7de1]/50"
                                }`}
                              >
                                {item.label}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                      <label className="block text-xs font-medium text-[#2a7de1] mb-1.5">
                        {effectiveProvider === "gmail-app"
                          ? "Enter your 16-character Google App Password"
                          : effectiveProvider === "yahoo-app"
                            ? "Enter your Yahoo App Password"
                            : effectiveProvider === "zoho-app"
                              ? "Enter your Zoho Mail Password / App Password"
                              : effectiveProvider === "outlook-app"
                                ? "Enter your Outlook Password / App Password"
                                : effectiveProvider === "custom-imap"
                                  ? "Enter your Email / IMAP Password"
                                  : "Enter your password"}
                      </label>
                      <input
                        type={showPassword ? "text" : "password"}
                        name="password"
                        autoComplete="current-password"
                        required
                        autoFocus
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        placeholder={
                          effectiveProvider === "gmail-app" || effectiveProvider === "yahoo-app"
                            ? "xxxx xxxx xxxx xxxx"
                            : "••••••••"
                        }
                        className="w-full px-4 py-3 text-sm rounded-xl border border-[#e5e7e2] focus:border-[#2a7de1] focus:ring-2 focus:ring-[#2a7de1]/15 focus:outline-none text-[#181c1a]"
                      />
                      {effectiveProvider === "custom-imap" && (
                        <div className="mt-3 grid grid-cols-2 gap-2">
                          <div>
                            <label className="block text-[11px] font-medium text-[#5a655e] mb-1">
                              IMAP Host
                            </label>
                            <input
                              type="text"
                              value={customImapHost}
                              onChange={(e) => setCustomImapHost(e.target.value)}
                              placeholder="imap.zoho.in"
                              className="w-full px-3 py-2 text-xs rounded-lg border border-[#e5e7e2] focus:border-[#2a7de1] focus:outline-none text-[#181c1a]"
                            />
                          </div>
                          <div>
                            <label className="block text-[11px] font-medium text-[#5a655e] mb-1">
                              IMAP Port
                            </label>
                            <input
                              type="number"
                              value={customImapPort}
                              onChange={(e) => setCustomImapPort(e.target.value)}
                              placeholder="993"
                              className="w-full px-3 py-2 text-xs rounded-lg border border-[#e5e7e2] focus:border-[#2a7de1] focus:outline-none text-[#181c1a]"
                            />
                          </div>
                          <div>
                            <label className="block text-[11px] font-medium text-[#5a655e] mb-1">
                              SMTP Host
                            </label>
                            <input
                              type="text"
                              value={customSmtpHost}
                              onChange={(e) => setCustomSmtpHost(e.target.value)}
                              placeholder="smtp.zoho.in"
                              className="w-full px-3 py-2 text-xs rounded-lg border border-[#e5e7e2] focus:border-[#2a7de1] focus:outline-none text-[#181c1a]"
                            />
                          </div>
                          <div>
                            <label className="block text-[11px] font-medium text-[#5a655e] mb-1">
                              SMTP Port
                            </label>
                            <input
                              type="number"
                              value={customSmtpPort}
                              onChange={(e) => setCustomSmtpPort(e.target.value)}
                              placeholder="465"
                              className="w-full px-3 py-2 text-xs rounded-lg border border-[#e5e7e2] focus:border-[#2a7de1] focus:outline-none text-[#181c1a]"
                            />
                          </div>
                        </div>
                      )}
                      {isGmailEmail && (
                        <div className="mt-2.5 p-3 rounded-xl bg-[#2a7de1]/8 border border-[#2a7de1]/20 text-[11px] text-[#181c1a] space-y-1">
                          <p className="font-semibold text-[#2a7de1]">
                            Connecting Gmail via App Password
                          </p>
                          <p className="text-[#5a655e]">
                            Google Account → Security → 2-Step Verification → App passwords. Or{" "}
                            <button
                              type="button"
                              onClick={() => {
                                // eslint-disable-next-line @next/next/no-location-assign-relative-destination
                                window.location.assign("/api/auth/google");
                              }}
                              className="text-[#2a7de1] font-semibold hover:underline cursor-pointer"
                            >
                              Sign in with Google
                            </button>{" "}
                            directly.
                          </p>
                        </div>
                      )}
                      {effectiveProvider === "zoho-app" && (
                        <div className="mt-2.5 p-3 rounded-xl bg-[#2a7de1]/8 border border-[#2a7de1]/20 text-[11px] text-[#181c1a] space-y-1">
                          <p className="font-semibold text-[#2a7de1]">
                            Connecting Zoho Mail (IMAP/SMTP)
                          </p>
                          <p className="text-[#5a655e]">
                            Zoho Mail → Settings → Mail Accounts → Enable IMAP Access. If 2FA is enabled, generate an App Password in Zoho Accounts → Security (both .com &amp; .in regions supported).
                          </p>
                        </div>
                      )}
                      {effectiveProvider === "yahoo-app" && (
                        <div className="mt-2.5 p-3 rounded-xl bg-[#2a7de1]/8 border border-[#2a7de1]/20 text-[11px] text-[#181c1a] space-y-1">
                          <p className="font-semibold text-[#2a7de1]">
                            Connecting Yahoo Mail via App Password
                          </p>
                          <p className="text-[#5a655e]">
                            Yahoo Account Info → Account Security → Generate app password (choose &quot;Other App&quot;). Regular Yahoo password will not work over IMAP.
                          </p>
                        </div>
                      )}
                      {effectiveProvider === "outlook-app" && (
                        <div className="mt-2.5 p-3 rounded-xl bg-[#2a7de1]/8 border border-[#2a7de1]/20 text-[11px] text-[#181c1a] space-y-1">
                          <p className="font-semibold text-[#2a7de1]">
                            Connecting Outlook / Hotmail / Live
                          </p>
                          <p className="text-[#5a655e]">
                            Uses outlook.office365.com (IMAP 993 / SMTP 587). If 2-Step Verification is enabled, use a Microsoft App Password.
                          </p>
                        </div>
                      )}
                      {effectiveProvider === "custom-imap" && (
                        <div className="mt-2.5 p-3 rounded-xl bg-[#2a7de1]/8 border border-[#2a7de1]/20 text-[11px] text-[#181c1a] space-y-1">
                          <p className="font-semibold text-[#2a7de1]">
                            Custom Domain IMAP / SMTP
                          </p>
                          <p className="text-[#5a655e]">
                            Use this for custom domains hosted on Zoho, Google Workspace, Hostinger, cPanel, or any standard IMAP/SMTP provider.
                          </p>
                        </div>
                      )}
                      <label className="inline-flex items-center gap-2 mt-3 text-xs text-[#181c1a] cursor-pointer select-none">
                        <input
                          type="checkbox"
                          checked={showPassword}
                          onChange={(e) => setShowPassword(e.target.checked)}
                          className="w-4 h-4 accent-[#2a7de1] rounded cursor-pointer"
                        />
                        <span>Show password</span>
                      </label>
                    </div>

                    <div className="flex items-center justify-between pt-2">
                      <button
                        type="button"
                        onClick={goBackToEmailStep}
                        className="text-xs font-medium text-[#2a7de1] hover:underline cursor-pointer"
                      >
                        Use another email
                      </button>

                      <motion.button
                        {...hoverScaleProps}
                        type="submit"
                        disabled={loading}
                        className="px-6 py-2.5 rounded-full bg-[#2a7de1] hover:bg-[#1e64c2] disabled:opacity-50 text-white text-xs font-semibold cursor-pointer shadow-sm transition-colors"
                      >
                        {loading ? "Signing in..." : "Sign in"}
                      </motion.button>
                    </div>
                  </motion.form>
                )}
              </AnimatePresence>
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="mt-4 px-2 flex flex-wrap items-center justify-between text-[11px] text-[#5a655e]">
          <span>OneBox Business Mail</span>
        </div>
      </motion.div>
    </div>
  );
}
