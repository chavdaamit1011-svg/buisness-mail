"use client";

import React from "react";
import { motion } from "framer-motion";

interface OneBoxLoaderProps {
  label?: string;
  fullScreen?: boolean;
}

export default function OneBoxLoader({
  label = "Loading OneBox...",
  fullScreen = true,
}: OneBoxLoaderProps) {
  return (
    <div
      className={`${
        fullScreen ? "min-h-screen w-screen" : "h-full w-full py-16"
      } bg-[#f8f8f6] flex flex-col items-center justify-center p-6 select-none`}
    >
      <div className="relative flex items-center justify-center">
        <motion.div
          animate={{ scale: [1, 1.28, 1], opacity: [0.35, 0, 0.35] }}
          transition={{ duration: 1.8, repeat: Infinity, ease: "easeInOut" }}
          className="absolute w-20 h-20 rounded-3xl bg-[#2a7de1]/20"
        />
        <motion.div
          animate={{ scale: [0.92, 1.08, 0.92] }}
          transition={{ duration: 1.6, repeat: Infinity, ease: "easeInOut" }}
          className="relative z-10 flex items-center justify-center rounded-2xl shadow-md"
        >
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src="/onebox-logo.svg"
            alt="OneBox"
            className="w-14 h-14 object-contain"
          />
        </motion.div>
      </div>

      <motion.div
        animate={{ opacity: [0.55, 1, 0.55] }}
        transition={{ duration: 1.6, repeat: Infinity, ease: "easeInOut" }}
        className="mt-4 flex items-center gap-1.5"
      >
        <span className="text-sm font-semibold tracking-tight text-[#2a7de1]">
          One<span className="text-[#181c1a]">Box</span>
        </span>
        {label && (
          <span className="text-xs text-[#5a655e] font-medium">· {label}</span>
        )}
      </motion.div>
    </div>
  );
}
