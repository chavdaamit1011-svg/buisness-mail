"use client";

import React from "react";
import { motion } from "framer-motion";

interface BrandLogoProps {
  size?: "sm" | "md" | "lg";
  showSubtitle?: boolean;
  className?: string;
}

const SIZE_MAP = {
  sm: { img: "h-7 w-7", title: "text-lg", sub: "text-[10px]" },
  md: { img: "h-8 w-8", title: "text-[20px]", sub: "text-[11px]" },
  lg: { img: "h-11 w-11", title: "text-2xl", sub: "text-xs" },
};

export default function BrandLogo({
  size = "md",
  showSubtitle = false,
  className = "",
}: BrandLogoProps) {
  const s = SIZE_MAP[size];

  return (
    <motion.div
      whileHover={{ scale: 1.02 }}
      transition={{ duration: 0.18 }}
      className={`inline-flex items-center gap-2.5 select-none ${className}`}
    >
      <div className="relative flex items-center justify-center rounded-xl bg-white p-1 border border-[#e5e7e2] shadow-xs">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src="/logo.webp"
          alt="KalpitMail Logo"
          className={`${s.img} object-contain`}
        />
      </div>
      <div className="leading-tight">
        <div className={`${s.title} font-semibold tracking-tight flex items-center gap-0.5`}>
          <span className="text-[#003298]">Kalpit</span>
          <span className="text-[#046638]">Mail</span>
        </div>
        {showSubtitle && (
          <p className={`${s.sub} font-medium text-[#4a007e]`}>
            Business Workspace
          </p>
        )}
      </div>
    </motion.div>
  );
}
