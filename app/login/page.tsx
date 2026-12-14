"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AnimatePresence, motion } from "framer-motion";
import { ArrowLeft, ChevronDown, User } from "lucide-react";
import BrandLogo from "../components/ui/BrandLogo";
import { hoverScaleProps, pageVariants } from "../../lib/motion";

export default function LoginPage() {
  const router = useRouter();
  const [mounted, setMounted] = useState(false);
  const [step, setStep] = useState<"email" | "password">("email");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    const id = setTimeout(() => setMounted(true), 0);
    return () => clearTimeout(id);
  }, []);

  const handleNextStep = (e: React.FormEvent) => {
    e.preventDefault();
    const clean = email.trim();
    if (!clean || !clean.includes("@")) {
      setError("Please enter a valid OneBox business email address.");
      return;
    }
    setError("");
    setStep("password");
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!password) {
      setError("Please enter your password.");
      return;
    }
    setError("");
    setLoading(true);
    try {
      const res = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: email.trim(), password }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        throw new Error(data.error || "Login failed");
      }
      router.push("/inbox");
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Login failed");
    } finally {
      setLoading(false);
    }
  };

  if (!mounted) {
    return (
      <div className="min-h-screen bg-[#f8f8f6] flex items-center justify-center p-4">
        <div className="w-full max-w-4xl h-[380px] bg-white rounded-3xl border border-[#e5e7e2] animate-pulse" />
      </div>
    );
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
                {step === "email" ? (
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
                      onClick={() => {
                        setError("");
                        setPassword("");
                        setStep("email");
                      }}
                      className="inline-flex items-center gap-2 pl-1.5 pr-3 py-1 rounded-full border border-[#e5e7e2] bg-[#f8f8f6] hover:bg-[#f2f3ef] text-xs font-medium text-[#181c1a] cursor-pointer transition-colors"
                    >
                      <span className="w-5 h-5 rounded-full bg-[#003298] text-white flex items-center justify-center">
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
                {step === "email" ? (
                  <motion.form
                    key="step-email"
                    initial={{ opacity: 0, x: 14 }}
                    animate={{ opacity: 1, x: 0 }}
                    exit={{ opacity: 0, x: -14 }}
                    transition={{ duration: 0.18 }}
                    onSubmit={handleNextStep}
                    className="space-y-5"
                  >
                    <div>
                      <label className="block text-xs font-medium text-[#003298] mb-1.5">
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
                        placeholder="you@yourcompany.com"
                        className="w-full px-4 py-3 text-sm rounded-xl border border-[#e5e7e2] focus:border-[#003298] focus:ring-2 focus:ring-[#003298]/15 focus:outline-none text-[#181c1a]"
                      />
                    </div>

                    <p className="text-xs text-[#5a655e] leading-relaxed">
                      Signing in adds this mailbox to your OneBox account
                      switcher for instant switching.
                    </p>

                    <div className="flex items-center justify-between pt-2">
                      <Link
                        href="/inbox"
                        className="inline-flex items-center gap-1.5 text-xs font-medium text-[#046638] hover:underline"
                      >
                        <ArrowLeft className="w-3.5 h-3.5" />
                        Back to OneBox
                      </Link>

                      <div className="flex items-center gap-3">
                        <Link
                          href="/signup"
                          className="px-4 py-2 rounded-full text-xs font-semibold text-[#003298] hover:bg-[#003298]/5 transition-colors"
                        >
                          Create account
                        </Link>
                        <motion.button
                          {...hoverScaleProps}
                          type="submit"
                          className="px-6 py-2.5 rounded-full bg-[#003298] hover:bg-[#4a007e] text-white text-xs font-semibold cursor-pointer shadow-sm transition-colors"
                        >
                          Next
                        </motion.button>
                      </div>
                    </div>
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
                      <label className="block text-xs font-medium text-[#003298] mb-1.5">
                        Enter your password
                      </label>
                      <input
                        type={showPassword ? "text" : "password"}
                        name="password"
                        autoComplete="current-password"
                        required
                        autoFocus
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        placeholder="••••••••"
                        className="w-full px-4 py-3 text-sm rounded-xl border border-[#e5e7e2] focus:border-[#003298] focus:ring-2 focus:ring-[#003298]/15 focus:outline-none text-[#181c1a]"
                      />
                      <label className="inline-flex items-center gap-2 mt-3 text-xs text-[#181c1a] cursor-pointer select-none">
                        <input
                          type="checkbox"
                          checked={showPassword}
                          onChange={(e) => setShowPassword(e.target.checked)}
                          className="w-4 h-4 accent-[#003298] rounded cursor-pointer"
                        />
                        <span>Show password</span>
                      </label>
                    </div>

                    <div className="flex items-center justify-between pt-2">
                      <button
                        type="button"
                        onClick={() => {
                          setError("");
                          setPassword("");
                          setStep("email");
                        }}
                        className="text-xs font-medium text-[#003298] hover:underline cursor-pointer"
                      >
                        Use another email
                      </button>

                      <motion.button
                        {...hoverScaleProps}
                        type="submit"
                        disabled={loading}
                        className="px-6 py-2.5 rounded-full bg-[#003298] hover:bg-[#4a007e] disabled:opacity-50 text-white text-xs font-semibold cursor-pointer shadow-sm transition-colors"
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
