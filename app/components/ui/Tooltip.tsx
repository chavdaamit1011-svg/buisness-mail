"use client";

import React, { useRef, useState } from "react";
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
  const [open, setOpen] = useState(false);
  const [coords, setCoords] = useState<{ top: number; left: number }>({
    top: 0,
    left: 0,
  });

  if (!content || disabled) {
    return <>{children}</>;
  }

  const updateCoords = () => {
    const el = triggerRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const gap = 10;

    let top = rect.bottom + gap;
    let left = rect.left + rect.width / 2;

    if (side === "top") {
      top = rect.top - gap;
    } else if (side === "left") {
      top = rect.top + rect.height / 2;
      left = rect.left - gap;
    } else if (side === "right") {
      top = rect.top + rect.height / 2;
      left = rect.right + gap;
    }

    setCoords({ top, left });
  };

  const handleOpen = () => {
    updateCoords();
    setOpen(true);
  };

  const getTransform = () => {
    switch (side) {
      case "top":
        return "translate(-50%, -100%)";
      case "left":
        return "translate(-100%, -50%)";
      case "right":
        return "translate(0%, -50%)";
      case "bottom":
      default:
        return "translate(-50%, 0%)";
    }
  };

  const getOffset = () => {
    switch (side) {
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

  const getArrowClass = () => {
    switch (side) {
      case "top":
        return "left-1/2 -bottom-1 -translate-x-1/2";
      case "left":
        return "top-1/2 -right-1 -translate-y-1/2";
      case "right":
        return "top-1/2 -left-1 -translate-y-1/2";
      case "bottom":
      default:
        return "left-1/2 -top-1 -translate-x-1/2";
    }
  };

  return (
    <>
      <span
        ref={triggerRef}
        onMouseEnter={handleOpen}
        onMouseLeave={() => setOpen(false)}
        onFocus={handleOpen}
        onBlur={() => setOpen(false)}
        className={`inline-flex ${className}`}
      >
        {children}
      </span>

      {typeof document !== "undefined" &&
        createPortal(
          <AnimatePresence>
            {open && (
              <motion.div
                initial={{ opacity: 0, scale: 0.92, ...getOffset() }}
                animate={{ opacity: 1, scale: 1, x: 0, y: 0 }}
                exit={{ opacity: 0, scale: 0.94, ...getOffset() }}
                transition={{ duration: 0.14, ease: [0.22, 1, 0.36, 1] }}
                style={{
                  position: "fixed",
                  top: coords.top,
                  left: coords.left,
                  transform: getTransform(),
                  zIndex: 9999,
                }}
                className="pointer-events-none relative px-2.5 py-1.5 rounded-md bg-[#2d2f31] text-[#f1f3f4] text-[11px] font-medium tracking-wide whitespace-nowrap shadow-md"
              >
                <span
                  className={`absolute w-2 h-2 bg-[#2d2f31] rotate-45 ${getArrowClass()}`}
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
