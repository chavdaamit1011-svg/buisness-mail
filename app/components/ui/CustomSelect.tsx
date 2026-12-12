"use client";

import React, { useEffect, useLayoutEffect, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { Check, ChevronDown } from "lucide-react";

export interface CustomSelectOption<T extends string = string> {
  value: T;
  label: string;
  colorDot?: string;
}

interface CustomSelectProps<T extends string = string> {
  value: T;
  options: CustomSelectOption<T>[];
  onChange: (value: T) => void;
  placeholder?: string;
  disabled?: boolean;
  className?: string;
}

export default function CustomSelect<T extends string = string>({
  value,
  options,
  onChange,
  placeholder = "Select...",
  disabled = false,
  className = "",
}: CustomSelectProps<T>) {
  const [open, setOpen] = useState(false);
  const [openUpward, setOpenUpward] = useState(false);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const handleOutside = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", handleOutside);
    document.addEventListener("keydown", handleKey);
    return () => {
      document.removeEventListener("mousedown", handleOutside);
      document.removeEventListener("keydown", handleKey);
    };
  }, [open]);

  useLayoutEffect(() => {
    const el = menuRef.current;
    if (!open || !el) return;
    const rect = el.getBoundingClientRect();
    const shouldFlip = rect.bottom > window.innerHeight - 12;
    if (shouldFlip !== openUpward) {
      el.style.top = shouldFlip ? "auto" : "100%";
      el.style.bottom = shouldFlip ? "100%" : "auto";
      el.style.marginTop = shouldFlip ? "0px" : "6px";
      el.style.marginBottom = shouldFlip ? "6px" : "0px";
    }
  }, [open, openUpward]);

  const selected = options.find((o) => o.value === value);

  return (
    <div ref={rootRef} className={`relative ${className}`}>
      <button
        type="button"
        disabled={disabled}
        onClick={() => {
          if (disabled) return;
          setOpenUpward(false);
          setOpen((v) => !v);
        }}
        className={`w-full px-3.5 py-2 text-sm rounded-xl border flex items-center justify-between gap-2 transition-colors ${
          disabled
            ? "border-[#e5e7e2] bg-[#f8f8f6] text-[#5a655e] cursor-not-allowed"
            : open
            ? "border-[#003298] bg-white text-[#181c1a] cursor-pointer shadow-xs"
            : "border-[#e5e7e2] bg-white text-[#181c1a] hover:border-[#003298]/50 cursor-pointer"
        }`}
      >
        <span className="flex items-center gap-2 truncate">
          {selected?.colorDot && (
            <span
              className="w-2.5 h-2.5 rounded-full shrink-0"
              style={{ backgroundColor: selected.colorDot }}
            />
          )}
          <span className="truncate">
            {selected ? selected.label : placeholder}
          </span>
        </span>
        <ChevronDown
          className={`w-4 h-4 text-[#5a655e] shrink-0 transition-transform duration-150 ${
            open ? "rotate-180 text-[#003298]" : ""
          }`}
        />
      </button>

      <AnimatePresence>
        {open && (
          <motion.div
            ref={menuRef}
            initial={{ opacity: 0, y: -4, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -4, scale: 0.98 }}
            transition={{ duration: 0.14 }}
            className="absolute left-0 right-0 top-full mt-1.5 z-50 bg-white rounded-2xl shadow-xl border border-[#e5e7e2] py-1.5 max-h-56 overflow-y-auto"
          >
            {options.map((opt) => {
              const isSelected = opt.value === value;
              return (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => {
                    onChange(opt.value);
                    setOpen(false);
                  }}
                  className={`w-full px-3.5 py-2 text-left text-[13px] flex items-center justify-between gap-2 hover:bg-[#f2f3ef] cursor-pointer transition-colors ${
                    isSelected
                      ? "bg-[#003298]/8 text-[#003298] font-medium"
                      : "text-[#181c1a]"
                  }`}
                >
                  <span className="flex items-center gap-2.5 truncate">
                    {opt.colorDot && (
                      <span
                        className="w-2.5 h-2.5 rounded-full shrink-0"
                        style={{ backgroundColor: opt.colorDot }}
                      />
                    )}
                    <span className="truncate">{opt.label}</span>
                  </span>
                  {isSelected && (
                    <Check className="w-3.5 h-3.5 text-[#003298] shrink-0" />
                  )}
                </button>
              );
            })}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
