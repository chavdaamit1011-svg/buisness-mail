"use client";

import React, { useEffect, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { Check, ChevronDown } from "lucide-react";
import { BusinessLabel } from "../types/mail";
import { backdropVariants, modalVariants } from "../../lib/motion";

interface LabelModalProps {
  mode: "create" | "edit";
  existingLabels: BusinessLabel[];
  initialLabel?: BusinessLabel | null;
  initialParentId?: string | null;
  onSave: (payload: {
    id?: string;
    name: string;
    parentId: string | null;
  }) => Promise<void>;
  onClose: () => void;
}

export default function LabelModal({
  mode,
  existingLabels,
  initialLabel = null,
  initialParentId = null,
  onSave,
  onClose,
}: LabelModalProps) {
  const [name, setName] = useState(
    mode === "edit" && initialLabel ? initialLabel.name : ""
  );
  const [nestEnabled, setNestEnabled] = useState(
    Boolean(
      mode === "edit" ? initialLabel?.parentId : initialParentId
    )
  );
  const [parentId, setParentId] = useState<string>(
    (mode === "edit" ? initialLabel?.parentId : initialParentId) || ""
  );
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const dropdownRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!dropdownOpen) return;
    const handleOutside = (e: MouseEvent) => {
      if (
        dropdownRef.current &&
        !dropdownRef.current.contains(e.target as Node)
      ) {
        setDropdownOpen(false);
      }
    };
    document.addEventListener("mousedown", handleOutside);
    return () => document.removeEventListener("mousedown", handleOutside);
  }, [dropdownOpen]);

  const availableParents = existingLabels.filter((l) => {
    if (l.id === initialLabel?.id) return false;
    if (initialLabel?.id && l.parentId === initialLabel.id) return false;
    return true;
  });

  const getParentDisplayName = (lbl: BusinessLabel) => {
    if (!lbl.parentId) return lbl.name;
    const parent = existingLabels.find((p) => p.id === lbl.parentId);
    return parent ? `${parent.name} / ${lbl.name}` : lbl.name;
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) {
      setError("Please enter a label name.");
      return;
    }
    setError("");
    setSaving(true);
    try {
      await onSave({
        id: initialLabel?.id,
        name: name.trim(),
        parentId: nestEnabled && parentId ? parentId : null,
      });
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save label.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <motion.div
      variants={backdropVariants}
      initial="initial"
      animate="animate"
      exit="exit"
      className="fixed inset-0 z-50 bg-black/35 backdrop-blur-[2px] flex items-center justify-center p-4"
      onClick={onClose}
    >
      <motion.div
        variants={modalVariants}
        initial="initial"
        animate="animate"
        exit="exit"
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-md bg-white rounded-3xl shadow-2xl border border-[#e5e7e2] p-6 space-y-4"
      >
        <h2 className="text-lg font-semibold text-[#181c1a]">
          {mode === "edit" ? "Edit label" : "New label"}
        </h2>

        {error && (
          <div className="px-3 py-2 rounded-xl bg-[#4a007e]/10 text-[#4a007e] text-xs font-medium">
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="space-y-1.5">
            <label className="block text-xs text-[#5a655e]">
              Please enter a new label name:
            </label>
            <input
              type="text"
              autoFocus
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Client Invoices"
              className="w-full px-3.5 py-2.5 text-sm rounded-xl border-2 border-[#003298]/70 focus:border-[#003298] focus:outline-none text-[#181c1a]"
            />
          </div>

          <div className="space-y-2">
            <label className="inline-flex items-center gap-2 text-xs text-[#181c1a] cursor-pointer">
              <input
                type="checkbox"
                checked={nestEnabled}
                onChange={(e) => setNestEnabled(e.target.checked)}
                className="w-4 h-4 accent-[#003298] rounded cursor-pointer"
              />
              <span>Nest label under:</span>
            </label>

            <div className="relative" ref={dropdownRef}>
              <button
                type="button"
                onClick={() => {
                  if (availableParents.length === 0) return;
                  if (!nestEnabled) setNestEnabled(true);
                  setDropdownOpen((v) => !v);
                }}
                className={`w-full px-3.5 py-2.5 text-sm rounded-xl border flex items-center justify-between transition-colors ${
                  availableParents.length === 0
                    ? "border-[#e5e7e2] bg-[#f8f8f6] text-[#5a655e] cursor-not-allowed"
                    : nestEnabled || dropdownOpen
                    ? "border-[#003298] bg-white text-[#181c1a] cursor-pointer"
                    : "border-[#e5e7e2] bg-[#f8f8f6] text-[#5a655e] hover:border-[#003298]/50 cursor-pointer"
                }`}
              >
                <span className="flex items-center gap-2 truncate">
                  {parentId && nestEnabled ? (
                    <>
                      <span
                        className="w-2.5 h-2.5 rounded-full shrink-0"
                        style={{
                          backgroundColor:
                            availableParents.find((p) => p.id === parentId)
                              ?.color || "#475569",
                        }}
                      />
                      <span className="truncate font-medium text-[#181c1a]">
                        {(() => {
                          const found = availableParents.find(
                            (p) => p.id === parentId
                          );
                          return found
                            ? getParentDisplayName(found)
                            : "Please select a parent...";
                        })()}
                      </span>
                    </>
                  ) : (
                    <span className="text-[#5a655e]">
                      {availableParents.length === 0
                        ? "No labels created yet..."
                        : "Please select a parent..."}
                    </span>
                  )}
                </span>
                <ChevronDown
                  className={`w-4 h-4 text-[#5a655e] shrink-0 transition-transform duration-150 ${
                    dropdownOpen ? "rotate-180 text-[#003298]" : ""
                  }`}
                />
              </button>

              <AnimatePresence>
                {dropdownOpen && availableParents.length > 0 && (
                  <motion.div
                    initial={{ opacity: 0, y: -4, scale: 0.98 }}
                    animate={{ opacity: 1, y: 0, scale: 1 }}
                    exit={{ opacity: 0, y: -4, scale: 0.98 }}
                    transition={{ duration: 0.14 }}
                    className="absolute left-0 right-0 top-full mt-1.5 z-50 bg-white rounded-2xl shadow-xl border border-[#e5e7e2] py-1.5 max-h-48 overflow-y-auto"
                  >
                    <button
                      type="button"
                      onClick={() => {
                        setParentId("");
                        setDropdownOpen(false);
                      }}
                      className={`w-full px-3.5 py-2 text-left text-xs flex items-center justify-between hover:bg-[#f2f3ef] cursor-pointer ${
                        !parentId
                          ? "bg-[#003298]/6 text-[#003298] font-medium"
                          : "text-[#5a655e]"
                      }`}
                    >
                      <span>Please select a parent...</span>
                      {!parentId && <Check className="w-3.5 h-3.5 text-[#003298]" />}
                    </button>
                    {availableParents.map((p) => {
                      const selected = parentId === p.id;
                      return (
                        <button
                          key={p.id}
                          type="button"
                          onClick={() => {
                            setParentId(p.id);
                            setNestEnabled(true);
                            setDropdownOpen(false);
                          }}
                          className={`w-full px-3.5 py-2 text-left text-[13px] flex items-center justify-between hover:bg-[#f2f3ef] cursor-pointer transition-colors ${
                            selected
                              ? "bg-[#003298]/8 text-[#003298] font-medium"
                              : "text-[#181c1a]"
                          }`}
                        >
                          <span className="flex items-center gap-2.5 truncate">
                            <span
                              className="w-2.5 h-2.5 rounded-full shrink-0"
                              style={{ backgroundColor: p.color }}
                            />
                            <span className="truncate">
                              {getParentDisplayName(p)}
                            </span>
                          </span>
                          {selected && (
                            <Check className="w-3.5 h-3.5 text-[#003298] shrink-0" />
                          )}
                        </button>
                      );
                    })}
                  </motion.div>
                )}
              </AnimatePresence>
            </div>
          </div>

          <div className="pt-2 flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-full text-xs font-medium text-[#003298] hover:bg-[#f2f3ef] cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving || !name.trim()}
              className="px-5 py-2 rounded-full bg-[#003298] hover:bg-[#4a007e] disabled:opacity-50 text-white text-xs font-medium cursor-pointer transition-colors"
            >
              {saving ? "Saving..." : mode === "edit" ? "Save" : "Create"}
            </button>
          </div>
        </form>
      </motion.div>
    </motion.div>
  );
}
