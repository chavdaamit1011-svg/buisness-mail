"use client";

import React, { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { AnimatePresence, motion } from "framer-motion";

export type TooltipSide = "top" | "bottom" | "left" | "right";

interface TooltipProps {
  content: string;
  side?: TooltipSide;
  disabled?: boolean;
  children: React.ReactNode;
  className?: string;
}

export default function Tooltip({
  content,
  side = "bottom",
  disabled = false,
  children,
  className = "",
}: TooltipProps) {
  const triggerRef = useRef<HTMLSpanElement | null>(null);
  const tooltipRef = useRef<HTMLDivElement | null>(null);
  const [mounted, setMounted] = useState(false);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    const id = setTimeout(() => setMounted(true), 0);
    const closeTooltip = () => setOpen(false);
    window.addEventListener("blur", closeTooltip);
    document.addEventListener("visibilitychange", closeTooltip);
    return () => {
      clearTimeout(id);
      window.removeEventListener("blur", closeTooltip);
      document.removeEventListener("visibilitychange", closeTooltip);
    };
  }, []);
  const [pos, setPos] = useState<{
    top: number;
    left: number;
    effectiveSide: TooltipSide;
    arrowPos: number;
  }>({
    top: -9999,
    left: -9999,
    effectiveSide: side,
    arrowPos: 0,
  });

  useLayoutEffect(() => {
    if (!open || !triggerRef.current || !tooltipRef.current) return;

    const trigger = triggerRef.current.getBoundingClientRect();
    const tip = tooltipRef.current.getBoundingClientRect();
    const gap = 10;
    const pad = 10;
    const vw = window.innerWidth;
    const vh = window.innerHeight;

    let effectiveSide = side;
    if (side === "bottom" && trigger.bottom + gap + tip.height > vh - pad) {
      effectiveSide = "top";
    } else if (side === "top" && trigger.top - gap - tip.height < pad) {
      effectiveSide = "bottom";
    } else if (side === "right" && trigger.right + gap + tip.width > vw - pad) {
      effectiveSide = "left";
    } else if (side === "left" && trigger.left - gap - tip.width < pad) {
      effectiveSide = "right";
    }

    let top = 0;
    let left = 0;
    let arrowPos = 0;

    if (effectiveSide === "top" || effectiveSide === "bottom") {
      const centerX = trigger.left + trigger.width / 2;
      left = Math.max(pad, Math.min(vw - tip.width - pad, centerX - tip.width / 2));
      top =
        effectiveSide === "bottom"
          ? trigger.bottom + gap
          : trigger.top - gap - tip.height;
      top = Math.max(pad, Math.min(vh - tip.height - pad, top));
      arrowPos = Math.max(10, Math.min(tip.width - 10, centerX - left));
    } else {
      const centerY = trigger.top + trigger.height / 2;
      top = Math.max(pad, Math.min(vh - tip.height - pad, centerY - tip.height / 2));
      left =
        effectiveSide === "right"
          ? trigger.right + gap
          : trigger.left - gap - tip.width;
      left = Math.max(pad, Math.min(vw - tip.width - pad, left));
      arrowPos = Math.max(10, Math.min(tip.height - 10, centerY - top));
    }

    setPos({ top, left, effectiveSide, arrowPos });
  }, [open, content, side]);

  if (!content || disabled) {
    return <>{children}</>;
  }

  const getOffset = () => {
    switch (pos.effectiveSide) {
      case "top":
        return { y: 4 };
      case "left":
        return { x: 4 };
      case "right":
        return { x: -4 };
      case "bottom":
      default:
        return { y: -4 };
    }
  };

  const getArrowStyle = (): React.CSSProperties => {
    switch (pos.effectiveSide) {
      case "top":
        return { left: pos.arrowPos, bottom: -4, transform: "translateX(-50%) rotate(45deg)" };
      case "left":
        return { top: pos.arrowPos, right: -4, transform: "translateY(-50%) rotate(45deg)" };
      case "right":
        return { top: pos.arrowPos, left: -4, transform: "translateY(-50%) rotate(45deg)" };
      case "bottom":
      default:
        return { left: pos.arrowPos, top: -4, transform: "translateX(-50%) rotate(45deg)" };
    }
  };

  return (
    <>
      <span
        ref={triggerRef}
        onMouseEnter={() => {
          if (typeof window !== "undefined" && window.innerWidth >= 768) {
            setOpen(true);
          }
        }}
        onMouseLeave={() => setOpen(false)}
        onPointerDown={() => setOpen(false)}
        onFocus={(e) => {
          if (
            typeof window !== "undefined" &&
            window.innerWidth >= 768 &&
            document.hasFocus() &&
            e.target instanceof HTMLElement &&
            e.target.matches(":focus-visible")
          ) {
            setOpen(true);
          }
        }}
        onBlur={() => setOpen(false)}
        className={`inline-flex ${className}`}
      >
        {children}
      </span>

      {mounted &&
        createPortal(
          <AnimatePresence>
            {open && (
              <motion.div
                ref={tooltipRef}
                initial={{ opacity: 0, scale: 0.94, ...getOffset() }}
                animate={{ opacity: 1, scale: 1, x: 0, y: 0 }}
                exit={{ opacity: 0, scale: 0.95, ...getOffset() }}
                transition={{ duration: 0.14, ease: [0.22, 1, 0.36, 1] }}
                style={{
                  position: "fixed",
                  top: pos.top,
                  left: pos.left,
                  zIndex: 9999,
                }}
                className="hidden md:block pointer-events-none px-2.5 py-1.5 rounded-md bg-[#2d2f31] text-[#f1f3f4] text-[11px] font-medium tracking-wide whitespace-nowrap shadow-md"
              >
                <span
                  style={getArrowStyle()}
                  className="absolute w-2 h-2 bg-[#2d2f31]"
                />
                <span className="relative z-10">{content}</span>
              </motion.div>
            )}
          </AnimatePresence>,
          document.body
        )}
    </>
  );
}
