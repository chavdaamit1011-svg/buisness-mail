"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { motion } from "framer-motion";
import { Lock, Mail, ArrowLeft, Eye, EyeOff } from "lucide-react";
import BrandLogo from "../components/ui/BrandLogo";
import Tooltip from "../components/ui/Tooltip";
import { hoverScaleProps, pageVariants } from "../../lib/motion";

export default function LoginPage() {
  const router = useRouter();
  const [mounted, setMounted] = useState(false);
  const [email, setEmail] = useState("");

  useEffect(() => {
    const id = setTimeout(() => setMounted(true), 0);
    return () => clearTimeout(id);
  }, []);
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    setLoading(true);
    try {
      const res = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, password }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        throw new Error(data.error || "Login failed");
      }
      router.push("/");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Login failed");
    } finally {
      setLoading(false);
    }
  };

  if (!mounted) {
    return (
      <div className="min-h-screen bg-[#f8f8f6] flex items-center justify-center p-4">
        <div className="w-full max-w-md h-[420px] bg-white rounded-3xl border border-[#e5e7e2] animate-pulse" />
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#f8f8f6] flex flex-col items-center justify-center p-4 overflow-y-auto">
      <motion.div
        variants={pageVariants}
        initial="initial"
        animate="animate"
        className="w-full max-w-md bg-white rounded-3xl border border-[#e5e7e2] shadow-sm p-8"
      >
        <div className="flex flex-col items-center text-center mb-6">
          <BrandLogo size="lg" showSubtitle className="mb-3" />
          <h1 className="text-xl font-semibold text-[#181c1a]">
            Sign in to KalpitMail
          </h1>
          <p className="text-sm text-[#5a655e] mt-1">
            Use your business mailbox account
          </p>
        </div>

        {error && (
          <motion.div
            initial={{ opacity: 0, y: -4 }}
            animate={{ opacity: 1, y: 0 }}
            className="mb-4 px-4 py-2.5 rounded-xl bg-[#4a007e]/8 border border-[#4a007e]/25 text-xs font-medium text-[#4a007e]"
          >
            {error}
          </motion.div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label className="block text-xs font-medium text-[#181c1a] mb-1.5">
              Business Email
            </label>
            <div className="flex items-center px-3 py-2.5 rounded-xl border border-[#e5e7e2] focus-within:border-[#003298] bg-[#f8f8f6]/50 focus-within:bg-white transition-colors">
              <Mail className="w-4 h-4 text-[#003298] mr-2.5 shrink-0" />
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@kalpitevolution.in"
                className="w-full text-sm text-[#181c1a] bg-transparent focus:outline-none"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-[#181c1a] mb-1.5">
              Password
            </label>
            <div className="flex items-center px-3 py-2.5 rounded-xl border border-[#e5e7e2] focus-within:border-[#003298] bg-[#f8f8f6]/50 focus-within:bg-white transition-colors">
              <Lock className="w-4 h-4 text-[#046638] mr-2.5 shrink-0" />
              <input
                type={showPassword ? "text" : "password"}
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••••••"
                className="w-full text-sm text-[#181c1a] bg-transparent focus:outline-none"
              />
              <Tooltip
                content={showPassword ? "Hide password" : "Show password"}
                side="top"
              >
                <button
                  type="button"
                  onClick={() => setShowPassword((v) => !v)}
                  className="p-1 rounded-full hover:bg-[#e5e7e2]/70 text-[#5a655e] hover:text-[#003298] transition-colors cursor-pointer ml-1.5 shrink-0"
                >
                  {showPassword ? (
                    <EyeOff className="w-4 h-4" />
                  ) : (
                    <Eye className="w-4 h-4" />
                  )}
                </button>
              </Tooltip>
            </div>
          </div>

          <motion.button
            {...hoverScaleProps}
            type="submit"
            disabled={loading}
            className="w-full py-2.5 rounded-full bg-[#003298] hover:bg-[#4a007e] disabled:opacity-50 text-white text-sm font-medium transition-colors cursor-pointer shadow-xs"
          >
            {loading ? "Signing in..." : "Sign in"}
          </motion.button>
        </form>

        <div className="mt-6 pt-5 border-t border-[#f2f3ef] flex items-center justify-between text-xs">
          <Link
            href="/"
            className="inline-flex items-center gap-1.5 text-[#003298] font-medium hover:underline"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Back to Webmail</span>
          </Link>
          <Link href="/admin" className="text-[#4a007e] font-medium hover:underline">
            Admin Portal →
          </Link>
        </div>
      </motion.div>
    </div>
  );
}
