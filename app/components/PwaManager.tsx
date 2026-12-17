"use client";

import React, { useEffect, useState } from "react";
import { Download, X } from "lucide-react";

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed"; platform: string }>;
}

export default function PwaManager() {
  const [deferredPrompt, setDeferredPrompt] =
    useState<BeforeInstallPromptEvent | null>(null);
  const [dismissed, setDismissed] = useState(false);

  useEffect(() => {
    if (typeof window === "undefined") return;
    if ("serviceWorker" in navigator) {
      navigator.serviceWorker.register("/sw.js").catch(() => null);
    }

    const handleBeforeInstall = (e: Event) => {
      e.preventDefault();
      setDeferredPrompt(e as BeforeInstallPromptEvent);
    };
    const handleInstalled = () => {
      setDeferredPrompt(null);
    };

    window.addEventListener("beforeinstallprompt", handleBeforeInstall);
    window.addEventListener("appinstalled", handleInstalled);
    return () => {
      window.removeEventListener("beforeinstallprompt", handleBeforeInstall);
      window.removeEventListener("appinstalled", handleInstalled);
    };
  }, []);

  if (!deferredPrompt || dismissed) return null;

  return (
    <div className="fixed bottom-4 left-4 sm:left-auto sm:right-4 z-[90] flex items-center gap-2.5 px-3.5 py-2.5 rounded-2xl bg-[#181c1a] text-white shadow-xl border border-[#2a7de1]/40 text-xs">
      <button
        type="button"
        onClick={async () => {
          try {
            await deferredPrompt.prompt();
            await deferredPrompt.userChoice;
          } finally {
            setDeferredPrompt(null);
          }
        }}
        className="inline-flex items-center gap-1.5 font-medium text-white hover:text-[#66a1e9] cursor-pointer"
      >
        <Download className="w-3.5 h-3.5 text-[#66a1e9]" />
        <span>Install OneBox App</span>
      </button>
      <button
        type="button"
        onClick={() => setDismissed(true)}
        aria-label="Dismiss install banner"
        className="p-0.5 rounded-full hover:bg-white/10 text-white/70 cursor-pointer"
      >
        <X className="w-3.5 h-3.5" />
      </button>
    </div>
  );
}
