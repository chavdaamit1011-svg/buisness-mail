"use client";

import React from "react";
import { Users } from "lucide-react";

export interface ContactSuggestionItem {
  email: string;
  name?: string;
}

export interface SuggestGroupItem {
  id: number;
  name: string;
  members: string[];
  imageUrl?: string | null;
}

export type SuggestMatch =
  | { kind: "group"; group: SuggestGroupItem }
  | { kind: "contact"; contact: ContactSuggestionItem };

interface EmailSuggestDropdownProps {
  query: string;
  contacts: ContactSuggestionItem[];
  groups?: SuggestGroupItem[];
  excludeEmails?: string[];
  excludeGroupIds?: number[];
  activeIndex?: number;
  onHoverIndex?: (idx: number) => void;
  onSelect: (email: string) => void;
  onSelectGroup?: (group: SuggestGroupItem) => void;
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

export function filterSuggestMatches(
  query: string,
  contacts: ContactSuggestionItem[],
  excludeEmails: string[] = [],
  groups: SuggestGroupItem[] = [],
  excludeGroupIds: number[] = []
): SuggestMatch[] {
  const cleanQuery = query.trim().toLowerCase();
  if (!cleanQuery) return [];

  const excludedGids = new Set(excludeGroupIds);
  const groupMatches: SuggestMatch[] = groups
    .filter((g) => {
      if (excludedGids.has(g.id)) return false;
      return (
        g.name.toLowerCase().includes(cleanQuery) ||
        g.members.some((m) => m.toLowerCase().includes(cleanQuery))
      );
    })
    .slice(0, 4)
    .map((group) => ({ kind: "group", group }));

  const contactMatches: SuggestMatch[] = filterContactSuggestions(
    query,
    contacts,
    excludeEmails
  )
    .slice(0, Math.max(2, 6 - groupMatches.length))
    .map((contact) => ({ kind: "contact", contact }));

  return [...groupMatches, ...contactMatches].slice(0, 6);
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
  groups = [],
  excludeEmails = [],
  excludeGroupIds = [],
  activeIndex = 0,
  onHoverIndex,
  onSelect,
  onSelectGroup,
}: EmailSuggestDropdownProps) {
  const cleanQuery = query.trim().toLowerCase();
  const matches = filterSuggestMatches(
    query,
    contacts,
    excludeEmails,
    groups,
    excludeGroupIds
  );

  if (matches.length === 0) return null;

  return (
    <div className="absolute left-10 right-2 top-full mt-1 z-[70] bg-white rounded-2xl shadow-xl border border-[#e5e7e2] py-1.5 overflow-hidden">
      {matches.map((match, idx) => {
        const isActive = idx === activeIndex;
        if (match.kind === "group") {
          const g = match.group;
          return (
            <button
              key={`group-${g.id}`}
              type="button"
              onMouseEnter={() => onHoverIndex?.(idx)}
              onMouseDown={(e) => {
                e.preventDefault();
                onSelectGroup?.(g);
              }}
              className={`w-full px-3.5 py-2 flex items-center gap-3 text-left transition-colors cursor-pointer ${
                isActive ? "bg-[#2a7de1]/10" : "hover:bg-[#f2f3ef]"
              }`}
            >
              {g.imageUrl ? (
                /* eslint-disable-next-line @next/next/no-img-element */
                <img
                  src={g.imageUrl}
                  alt={g.name}
                  className="w-8 h-8 rounded-full object-cover shrink-0 border border-[#e5e7e2]"
                />
              ) : (
                <span className="w-8 h-8 rounded-full bg-[#2a7de1]/12 text-[#2a7de1] flex items-center justify-center shrink-0">
                  <Users className="w-4 h-4" />
                </span>
              )}
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1.5">
                  <p className="text-xs font-semibold text-[#181c1a] truncate">
                    {highlightMatch(g.name, cleanQuery)}
                  </p>
                  <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-[#2a7de1]/10 text-[#2a7de1] font-semibold shrink-0">
                    Group
                  </span>
                </div>
                <p className="text-[11px] text-[#5a655e] truncate">
                  {g.members.length} member{g.members.length === 1 ? "" : "s"}
                </p>
              </div>
            </button>
          );
        }

        const item = match.contact;
        const displayName = item.name?.trim() || item.email;
        const initial = (displayName[0] || item.email[0] || "?").toUpperCase();
        const colorCls = AVATAR_COLORS[(item.email.charCodeAt(0) + idx) % AVATAR_COLORS.length];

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
