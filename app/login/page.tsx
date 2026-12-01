"use client";

import React, { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Server, Lock, Mail, ArrowLeft } from "lucide-react";

export default function LoginPage() {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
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
      router.push(data.user?.role === "admin" ? "/admin" : "/");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Login failed");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#f6f8fc] flex flex-col items-center justify-center p-4 overflow-y-auto">
      <div className="w-full max-w-md bg-white rounded-3xl border border-[#dadce0] shadow-sm p-8">
        <div className="flex flex-col items-center text-center mb-6">
          <div className="w-12 h-12 rounded-2xl bg-gradient-to-br from-[#1a73e8] to-[#0b57d0] flex items-center justify-center shadow-sm mb-3">
            <Server className="w-6 h-6 text-white" />
          </div>
          <h1 className="text-2xl font-medium text-[#1f1f1f]">
            Sign in to SMPTMail
          </h1>
          <p className="text-sm text-[#5f6368] mt-1">
            Use your business mailbox account
          </p>
        </div>

        {error && (
          <div className="mb-4 px-4 py-2.5 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-700">
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label className="block text-xs font-medium text-[#444746] mb-1.5">
              Business Email
            </label>
            <div className="flex items-center px-3 py-2.5 rounded-xl border border-[#dadce0] focus-within:border-[#1a73e8] bg-white">
              <Mail className="w-4 h-4 text-[#5f6368] mr-2.5 shrink-0" />
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@yourdomain.com"
                className="w-full text-sm text-[#1f1f1f] focus:outline-none"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-[#444746] mb-1.5">
              Password
            </label>
            <div className="flex items-center px-3 py-2.5 rounded-xl border border-[#dadce0] focus-within:border-[#1a73e8] bg-white">
              <Lock className="w-4 h-4 text-[#5f6368] mr-2.5 shrink-0" />
              <input
                type="password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••••••"
                className="w-full text-sm text-[#1f1f1f] focus:outline-none"
              />
            </div>
          </div>

          <button
            type="submit"
            disabled={loading}
            className="w-full py-2.5 rounded-full bg-[#0b57d0] hover:bg-[#0842a0] disabled:opacity-50 text-white text-sm font-medium transition-colors cursor-pointer"
          >
            {loading ? "Signing in..." : "Sign in"}
          </button>
        </form>

        <div className="mt-6 pt-5 border-t border-[#f1f3f4] flex items-center justify-between text-xs">
          <Link
            href="/"
            className="inline-flex items-center gap-1.5 text-[#1a73e8] hover:underline"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Back to Webmail</span>
          </Link>
          <Link href="/admin" className="text-[#5f6368] hover:text-[#1f1f1f]">
            Admin Portal →
          </Link>
        </div>
      </div>
    </div>
  );
}
