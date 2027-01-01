"use client";

import React from "react";

export interface ContactSuggestionItem {
  email: string;
  name?: string;
}

interface EmailSuggestDropdownProps {
  query: string;
  contacts: ContactSuggestionItem[];
  excludeEmails?: string[];
  activeIndex?: number;
  onHoverIndex?: (idx: number) => void;
  onSelect: (email: string) => void;
}

export function filterContactSuggestions(
  query: string,
  contacts: ContactSuggestionItem[],
  excludeEmails: string[] = []
): ContactSuggestionItem[] {
  const cleanQuery = query.trim().toLowerCase();
  if (!cleanQuery) return [];

  const excluded = new Set(excludeEmails.map((e) => e.trim().toLowerCase()));
  return contacts
    .filter((c) => {
      const em = c.email.toLowerCase();
      if (excluded.has(em)) return false;
      return (
        em.includes(cleanQuery) ||
        (c.name ? c.name.toLowerCase().includes(cleanQuery) : false)
      );
    })
    .slice(0, 6);
}

function highlightMatch(text: string, q: string) {
  if (!q) return text;
  const idx = text.toLowerCase().indexOf(q.toLowerCase());
  if (idx === -1) return text;
  return (
    <>
      {text.slice(0, idx)}
      <strong className="font-bold text-[#181c1a]">
        {text.slice(idx, idx + q.length)}
      </strong>
      {text.slice(idx + q.length)}
    </>
  );
}

const AVATAR_COLORS = [
  "bg-[#2a7de1] text-white",
  "bg-[#046638] text-white",
  "bg-[#d97706] text-white",
  "bg-[#4a007e] text-white",
  "bg-[#0f766e] text-white",
];

export default function EmailSuggestDropdown({
  query,
  contacts,
  excludeEmails = [],
  activeIndex = 0,
  onHoverIndex,
  onSelect,
}: EmailSuggestDropdownProps) {
  const cleanQuery = query.trim().toLowerCase();
  const matches = filterContactSuggestions(query, contacts, excludeEmails);

  if (matches.length === 0) return null;

  return (
    <div className="absolute left-10 right-2 top-full mt-1 z-[70] bg-white rounded-2xl shadow-xl border border-[#e5e7e2] py-1.5 overflow-hidden">
      {matches.map((item, idx) => {
        const displayName = item.name?.trim() || item.email;
        const initial = (displayName[0] || item.email[0] || "?").toUpperCase();
        const colorCls = AVATAR_COLORS[(item.email.charCodeAt(0) + idx) % AVATAR_COLORS.length];
        const isActive = idx === activeIndex;

        return (
          <button
            key={item.email}
            type="button"
            onMouseEnter={() => onHoverIndex?.(idx)}
            onMouseDown={(e) => {
              e.preventDefault();
              onSelect(item.email);
            }}
            className={`w-full px-3.5 py-2 flex items-center gap-3 text-left transition-colors cursor-pointer ${
              isActive ? "bg-[#2a7de1]/10" : "hover:bg-[#f2f3ef]"
            }`}
          >
            <span
              className={`w-8 h-8 rounded-full flex items-center justify-center text-xs font-semibold shrink-0 ${colorCls}`}
            >
              {initial}
            </span>
            <div className="min-w-0 flex-1">
              <p className="text-xs font-medium text-[#181c1a] truncate">
                {highlightMatch(displayName, cleanQuery)}
              </p>
              <p className="text-[11px] text-[#5a655e] truncate">
                {highlightMatch(item.email, cleanQuery)}
              </p>
            </div>
          </button>
        );
      })}
    </div>
  );
}
