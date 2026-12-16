"use client";

import React, { useState } from "react";
import { motion } from "framer-motion";
import {
  ArrowLeft,
  Settings,
  ShieldBan,
  Palette,
  Server,
  Save,
  Upload,
  Trash2,
  Check,
  Image as ImageIcon,
  Tag,
  Plus,
  Pencil,
} from "lucide-react";
import { BusinessLabel, FolderId, SmtpConfig } from "../types/mail";
import CustomSelect from "./ui/CustomSelect";
import { hoverScaleProps, paneVariants } from "../../lib/motion";

export interface WorkspacePreferences {
  language: string;
  pageSize: number;
  themeId: string;
  wallpaperUrl: string;
  wallpaperTextTone?: "auto" | "light" | "dark";
}

export interface BlockedAddressItem {
  id: number;
  email: string;
  created_at?: string;
}

export const ONEBOX_THEMES: {
  id: string;
  name: string;
  bg: string;
  preview: string;
  accent: string;
  dark?: boolean;
}[] = [
  {
    id: "classic",
    name: "OneBox Classic",
    bg: "#f8f8f6",
    preview: "linear-gradient(135deg, #f8f8f6 0%, #eef4fc 100%)",
    accent: "#2a7de1",
  },
  {
    id: "ocean",
    name: "Ocean Blue",
    bg: "#edf4fc",
    preview: "linear-gradient(135deg, #dbeafe 0%, #bfdbfe 100%)",
    accent: "#1d4ed8",
  },
  {
    id: "mint",
    name: "Mint Workspace",
    bg: "#ecfdf5",
    preview: "linear-gradient(135deg, #d1fae5 0%, #a7f3d0 100%)",
    accent: "#046638",
  },
  {
    id: "lavender",
    name: "Lavender Mist",
    bg: "#f5f3ff",
    preview: "linear-gradient(135deg, #ede9fe 0%, #ddd6fe 100%)",
    accent: "#4a007e",
  },
  {
    id: "sand",
    name: "Warm Sand",
    bg: "#fefce8",
    preview: "linear-gradient(135deg, #fef3c7 0%, #fde68a 100%)",
    accent: "#b45309",
  },
  {
    id: "slate",
    name: "Midnight Slate",
    bg: "#181c1a",
    preview: "linear-gradient(135deg, #181c1a 0%, #2a3441 100%)",
    accent: "#66a1e9",
    dark: true,
  },
];

const PRESET_WALLPAPERS = [
  {
    id: "none",
    name: "None (Solid Theme)",
    value: "",
    preview: "#f8f8f6",
    isImage: false,
  },
  {
    id: "mountain-lake",
    name: "Mountain Lake",
    value: "/wallpapers/mountain-lake.jpg",
    preview: "/wallpapers/mountain-lake.jpg",
    isImage: true,
  },
  {
    id: "forest-sunlight",
    name: "Forest Sunlight",
    value: "/wallpapers/forest-sunlight.jpg",
    preview: "/wallpapers/forest-sunlight.jpg",
    isImage: true,
  },
  {
    id: "ocean-horizon",
    name: "Ocean Horizon",
    value: "/wallpapers/ocean-horizon.jpg",
    preview: "/wallpapers/ocean-horizon.jpg",
    isImage: true,
  },
  {
    id: "city-skyline",
    name: "City Skyline",
    value: "/wallpapers/city-skyline.jpg",
    preview: "/wallpapers/city-skyline.jpg",
    isImage: true,
  },
  {
    id: "aurora",
    name: "Sky Aurora",
    value:
      "radial-gradient(circle at 15% 20%, rgba(102,161,233,0.35), transparent 50%), radial-gradient(circle at 85% 80%, rgba(42,125,225,0.28), transparent 55%), linear-gradient(135deg, #f0f6ff 0%, #e4efff 100%)",
    preview: "linear-gradient(135deg, #dbeafe 0%, #93c5fd 100%)",
    isImage: false,
  },
];

interface SettingsModalProps {
  preferences: WorkspacePreferences;
  blockedAddresses: BlockedAddressItem[];
  labels: BusinessLabel[];
  hiddenFolders: FolderId[];
  onToggleFolderVisibility: (folder: FolderId, hidden: boolean) => void;
  onCreateLabel: () => void;
  onEditLabel: (label: BusinessLabel) => void;
  onDeleteLabel: (labelId: string) => void;
  onUpdateLabel: (
    labelId: string,
    updates: Partial<Pick<BusinessLabel, "showInList" | "showInMessageList">>
  ) => void;
  smtpConfig: SmtpConfig;
  onSavePreferences: (next: WorkspacePreferences) => Promise<void> | void;
  onBlockAddress: (email: string) => Promise<void>;
  onUnblockAddress: (email: string) => Promise<void>;
  onSaveSmtp: (updated: SmtpConfig) => void;
  onClose: () => void;
}

type SettingsTab = "general" | "labels" | "blocked" | "themes" | "smtp";

const SYSTEM_LABELS: { id: FolderId; label: string }[] = [
  { id: "starred", label: "Starred" },
  { id: "snoozed", label: "Snoozed" },
  { id: "important", label: "Important" },
  { id: "sent", label: "Sent" },
  { id: "scheduled", label: "Scheduled" },
  { id: "drafts", label: "Drafts" },
  { id: "archive", label: "Archive" },
  { id: "all", label: "All Mail" },
  { id: "spam", label: "Spam" },
  { id: "trash", label: "Trash" },
];

export default function SettingsModal({
  preferences,
  blockedAddresses,
  labels,
  hiddenFolders,
  onToggleFolderVisibility,
  onCreateLabel,
  onEditLabel,
  onDeleteLabel,
  onUpdateLabel,
  smtpConfig,
  onSavePreferences,
  onBlockAddress,
  onUnblockAddress,
  onSaveSmtp,
  onClose,
}: SettingsModalProps) {
  const [activeTab, setActiveTab] = useState<SettingsTab>("general");
  const [pref, setPref] = useState<WorkspacePreferences>(preferences);
  const [smtpForm, setSmtpForm] = useState<SmtpConfig>(smtpConfig);
  const [blockInput, setBlockInput] = useState("");
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  const handleSaveGeneralAndTheme = async () => {
    setSaving(true);
    setMsg(null);
    try {
      await onSavePreferences(pref);
      setMsg("Settings saved.");
    } finally {
      setSaving(false);
    }
  };

  const handleAddBlock = async (e: React.FormEvent) => {
    e.preventDefault();
    const clean = blockInput.trim().toLowerCase();
    if (!clean || !clean.includes("@")) return;
    setSaving(true);
    setMsg(null);
    try {
      await onBlockAddress(clean);
      setBlockInput("");
      setMsg(`Blocked ${clean}.`);
    } finally {
      setSaving(false);
    }
  };

  const handleWallpaperUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 2 * 1024 * 1024) {
      setMsg("Please choose an image smaller than 2 MB.");
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === "string") {
        setPref((p) => ({ ...p, wallpaperUrl: reader.result as string }));
      }
    };
    reader.readAsDataURL(file);
  };

  const handleSaveSmtpSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    onSaveSmtp({
      ...smtpForm,
      connected: Boolean(smtpForm.host.trim()),
    });
    setMsg("SMTP settings saved.");
  };

  const TABS: {
    id: SettingsTab;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
  }[] = [
    { id: "general", label: "General", icon: Settings },
    { id: "labels", label: "Labels", icon: Tag },
    { id: "blocked", label: "Filters & Blocked", icon: ShieldBan },
    { id: "themes", label: "Themes", icon: Palette },
    { id: "smtp", label: "SMTP Relay", icon: Server },
  ];

  return (
    <motion.div
      variants={paneVariants}
      initial="initial"
      animate="animate"
      exit="exit"
      className="bg-white/95 rounded-3xl shadow-xs border border-[#e5e7e2] w-full h-full overflow-hidden flex flex-col"
    >
      {/* Header */}
      <div className="px-6 py-4 bg-white border-b border-[#e5e7e2] flex items-center justify-between shrink-0">
        <div className="flex items-center gap-3">
          <motion.button
            {...hoverScaleProps}
            onClick={onClose}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full border border-[#e5e7e2] hover:bg-[#f2f3ef] text-xs font-medium text-[#181c1a] cursor-pointer"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Back</span>
          </motion.button>
          <div className="flex items-center gap-2">
            <Settings className="w-4 h-4 text-[#2a7de1]" />
            <h2 className="text-lg font-semibold text-[#181c1a]">
              Settings
            </h2>
          </div>
        </div>
      </div>

        {/* Gmail-style Horizontal Tabs */}
        <div className="px-6 pt-2 border-b border-[#e5e7e2] flex items-center gap-5 overflow-x-auto bg-white shrink-0">
          {TABS.map((t) => {
            const Icon = t.icon;
            const active = activeTab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => {
                  setActiveTab(t.id);
                  setMsg(null);
                }}
                className={`relative pb-3 pt-2 text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer transition-colors ${
                  active
                    ? "text-[#2a7de1]"
                    : "text-[#5a655e] hover:text-[#181c1a]"
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                <span>{t.label}</span>
                {t.id === "blocked" && blockedAddresses.length > 0 && (
                  <span className="px-1.5 py-0.5 rounded-full bg-[#4a007e]/10 text-[#4a007e] text-[10px]">
                    {blockedAddresses.length}
                  </span>
                )}
                {active && (
                  <span className="absolute bottom-0 left-0 right-0 h-0.5 bg-[#2a7de1] rounded-full" />
                )}
              </button>
            );
          })}
        </div>

        {/* Body */}
        <div className="p-6 overflow-y-auto space-y-5 flex-1">
          {msg && (
            <div className="px-4 py-2.5 rounded-2xl bg-[#046638]/10 border border-[#046638]/25 text-xs font-medium text-[#046638]">
              {msg}
            </div>
          )}

          {activeTab === "general" && (
            <div className="space-y-5">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-center pb-4 border-b border-[#f2f3ef]">
                <div>
                  <p className="text-xs font-semibold text-[#181c1a]">
                    Language
                  </p>
                  <p className="text-[11px] text-[#5a655e]">
                    OneBox display language
                  </p>
                </div>
                <div className="sm:col-span-2 max-w-xs">
                  <CustomSelect<string>
                    value={pref.language}
                    onChange={(val) => setPref((p) => ({ ...p, language: val }))}
                    options={[
                      { value: "en-US", label: "English (US)" },
                      { value: "en-GB", label: "English (UK)" },
                      { value: "hi-IN", label: "Hindi (हिन्दी)" },
                      { value: "gu-IN", label: "Gujarati (ગુજરાતી)" },
                    ]}
                    className="w-full"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-center pb-4 border-b border-[#f2f3ef]">
                <div>
                  <p className="text-xs font-semibold text-[#181c1a]">
                    Maximum page size
                  </p>
                  <p className="text-[11px] text-[#5a655e]">
                    Conversations shown per page
                  </p>
                </div>
                <div className="sm:col-span-2 max-w-xs">
                  <CustomSelect<string>
                    value={String(pref.pageSize)}
                    onChange={(val) =>
                      setPref((p) => ({ ...p, pageSize: Number(val) }))
                    }
                    options={[
                      { value: "10", label: "Show 10 conversations per page" },
                      { value: "25", label: "Show 25 conversations per page" },
                      { value: "50", label: "Show 50 conversations per page" },
                      { value: "100", label: "Show 100 conversations per page" },
                    ]}
                    className="w-full"
                  />
                </div>
              </div>

              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={onClose}
                  className="px-4 py-2 rounded-full text-xs font-medium text-[#5a655e] hover:bg-[#f2f3ef] cursor-pointer"
                >
                  Close
                </button>
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => void handleSaveGeneralAndTheme()}
                  className="inline-flex items-center gap-1.5 px-5 py-2 rounded-full bg-[#2a7de1] hover:bg-[#1e64c2] text-white text-xs font-semibold cursor-pointer"
                >
                  <Save className="w-3.5 h-3.5" />
                  {saving ? "Saving..." : "Save Changes"}
                </button>
              </div>
            </div>
          )}

          {activeTab === "labels" && (
            <div className="space-y-6">
              {/* System Labels */}
              <div className="border border-[#e5e7e2] rounded-2xl overflow-hidden">
                <div className="grid grid-cols-12 px-4 py-2.5 bg-[#f8f8f6] text-[11px] font-semibold text-[#5a655e] border-b border-[#e5e7e2]">
                  <span className="col-span-6">System labels</span>
                  <span className="col-span-6">Show in label list</span>
                </div>
                <div className="divide-y divide-[#f2f3ef] text-xs">
                  <div className="grid grid-cols-12 px-4 py-2.5 items-center">
                    <span className="col-span-6 font-medium text-[#181c1a]">
                      Inbox
                    </span>
                    <span className="col-span-6 text-[#5a655e] text-[11px]">
                      Always shown
                    </span>
                  </div>
                  {SYSTEM_LABELS.map((sys) => {
                    const isHidden = hiddenFolders.includes(sys.id);
                    return (
                      <div
                        key={sys.id}
                        className="grid grid-cols-12 px-4 py-2.5 items-center"
                      >
                        <span className="col-span-6 font-medium text-[#181c1a]">
                          {sys.label}
                        </span>
                        <div className="col-span-6 flex items-center gap-3">
                          <button
                            type="button"
                            onClick={() => onToggleFolderVisibility(sys.id, false)}
                            className={`cursor-pointer ${
                              !isHidden
                                ? "font-semibold text-[#181c1a]"
                                : "text-[#2a7de1] hover:underline"
                            }`}
                          >
                            show
                          </button>
                          <button
                            type="button"
                            onClick={() => onToggleFolderVisibility(sys.id, true)}
                            className={`cursor-pointer ${
                              isHidden
                                ? "font-semibold text-[#181c1a]"
                                : "text-[#2a7de1] hover:underline"
                            }`}
                          >
                            hide
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Custom Labels */}
              <div className="border border-[#e5e7e2] rounded-2xl overflow-hidden">
                <div className="grid grid-cols-12 px-4 py-2.5 bg-[#f8f8f6] text-[11px] font-semibold text-[#5a655e] border-b border-[#e5e7e2] items-center">
                  <span className="col-span-4">Labels</span>
                  <span className="col-span-3">Show in label list</span>
                  <span className="col-span-3">Show in message list</span>
                  <span className="col-span-2 text-right">Actions</span>
                </div>
                <div className="divide-y divide-[#f2f3ef] text-xs">
                  {labels.length === 0 ? (
                    <p className="p-5 text-center text-[#5a655e]">
                      No custom labels created yet.
                    </p>
                  ) : (
                    labels.map((lbl) => (
                      <div
                        key={lbl.id}
                        className="grid grid-cols-12 px-4 py-2.5 items-center gap-2"
                      >
                        <div className="col-span-4 flex items-center gap-2 min-w-0">
                          <span
                            className="w-2.5 h-2.5 rounded-full shrink-0"
                            style={{ backgroundColor: lbl.color || "#2a7de1" }}
                          />
                          <span className="font-medium text-[#181c1a] truncate">
                            {lbl.name}
                          </span>
                        </div>
                        <div className="col-span-3 flex flex-wrap items-center gap-2 text-[11px]">
                          {(["show", "hide", "show_if_unread"] as const).map(
                            (opt) => (
                              <button
                                key={opt}
                                type="button"
                                onClick={() =>
                                  onUpdateLabel(lbl.id, { showInList: opt })
                                }
                                className={`cursor-pointer ${
                                  (lbl.showInList || "show") === opt
                                    ? "font-semibold text-[#181c1a]"
                                    : "text-[#2a7de1] hover:underline"
                                }`}
                              >
                                {opt === "show_if_unread" ? "if unread" : opt}
                              </button>
                            )
                          )}
                        </div>
                        <div className="col-span-3 flex items-center gap-2.5 text-[11px]">
                          {(["show", "hide"] as const).map((opt) => (
                            <button
                              key={opt}
                              type="button"
                              onClick={() =>
                                onUpdateLabel(lbl.id, {
                                  showInMessageList: opt,
                                })
                              }
                              className={`cursor-pointer ${
                                (lbl.showInMessageList || "show") === opt
                                  ? "font-semibold text-[#181c1a]"
                                  : "text-[#2a7de1] hover:underline"
                              }`}
                            >
                              {opt}
                            </button>
                          ))}
                        </div>
                        <div className="col-span-2 flex items-center justify-end gap-2">
                          <button
                            type="button"
                            onClick={() => onEditLabel(lbl)}
                            className="p-1 rounded-full hover:bg-[#f2f3ef] text-[#2a7de1] cursor-pointer"
                            title="Edit label"
                          >
                            <Pencil className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => onDeleteLabel(lbl.id)}
                            className="p-1 rounded-full hover:bg-[#4a007e]/10 text-[#4a007e] cursor-pointer"
                            title="Remove label"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    ))
                  )}
                </div>
                <div className="px-4 py-3 bg-[#f8f8f6] border-t border-[#e5e7e2] flex items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={onCreateLabel}
                    className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-[#2a7de1] hover:bg-[#1e64c2] text-white text-xs font-medium cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Create new label</span>
                  </button>
                  <span className="text-[11px] text-[#5a655e]">
                    Note: Removing a label will not remove messages with that label.
                  </span>
                </div>
              </div>
            </div>
          )}

          {activeTab === "blocked" && (
            <div className="space-y-4">
              <form onSubmit={handleAddBlock} className="flex flex-wrap gap-2">
                <input
                  type="email"
                  required
                  value={blockInput}
                  onChange={(e) => setBlockInput(e.target.value)}
                  placeholder="Enter email address to block (e.g. spam@example.com)"
                  className="flex-1 min-w-[220px] px-3.5 py-2 text-xs rounded-xl border border-[#e5e7e2] focus:border-[#2a7de1] focus:outline-none"
                />
                <button
                  type="submit"
                  disabled={saving}
                  className="px-4 py-2 rounded-full bg-[#4a007e] hover:bg-[#3a0063] text-white text-xs font-semibold cursor-pointer"
                >
                  Block Address
                </button>
              </form>

              <div className="border border-[#e5e7e2] rounded-2xl divide-y divide-[#f2f3ef]">
                <div className="px-4 py-2.5 bg-[#f8f8f6] text-[11px] font-semibold text-[#5a655e]">
                  Blocked email addresses ({blockedAddresses.length}) — messages
                  from these senders are filtered out of Inbox
                </div>
                {blockedAddresses.length === 0 ? (
                  <p className="p-6 text-center text-xs text-[#5a655e]">
                    No blocked email addresses yet.
                  </p>
                ) : (
                  blockedAddresses.map((b) => (
                    <div
                      key={`${b.id}-${b.email}`}
                      className="px-4 py-2.5 flex items-center justify-between gap-2 text-xs"
                    >
                      <span className="font-medium text-[#181c1a] truncate">
                        {b.email}
                      </span>
                      <button
                        type="button"
                        onClick={() => void onUnblockAddress(b.email)}
                        className="px-3 py-1 rounded-full border border-[#e5e7e2] hover:border-[#2a7de1]/40 text-[11px] font-medium text-[#2a7de1] cursor-pointer"
                      >
                        Unblock
                      </button>
                    </div>
                  ))
                )}
              </div>
            </div>
          )}

          {activeTab === "themes" && (
            <div className="space-y-5">
              {/* Default Themes */}
              <div className="space-y-2.5">
                <p className="text-xs font-semibold text-[#181c1a]">
                  Default Themes
                </p>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                  {ONEBOX_THEMES.map((theme) => {
                    const selected = pref.themeId === theme.id;
                    return (
                      <button
                        key={theme.id}
                        type="button"
                        onClick={() =>
                          setPref((p) => ({ ...p, themeId: theme.id }))
                        }
                        className={`p-3 rounded-2xl border text-left transition-all cursor-pointer ${
                          selected
                            ? "border-[#2a7de1] ring-2 ring-[#2a7de1]/20"
                            : "border-[#e5e7e2] hover:border-[#2a7de1]/40"
                        }`}
                      >
                        <div
                          className="h-12 w-full rounded-xl border border-[#e5e7e2]/70 mb-2 flex items-center justify-end p-2"
                          style={{ background: theme.preview }}
                        >
                          {selected && (
                            <span className="w-5 h-5 rounded-full bg-[#2a7de1] text-white flex items-center justify-center">
                              <Check className="w-3 h-3" />
                            </span>
                          )}
                        </div>
                        <p className="text-xs font-semibold text-[#181c1a]">
                          {theme.name}
                        </p>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Wallpaper Selection + Custom Upload */}
              <div className="space-y-2.5 pt-2 border-t border-[#f2f3ef]">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p className="text-xs font-semibold text-[#181c1a]">
                      Workspace Wallpaper
                    </p>
                    <p className="text-[11px] text-[#5a655e]">
                      Pick a preset wallpaper or upload your own photo
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <label className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full border border-[#e5e7e2] hover:border-[#2a7de1]/40 bg-[#f8f8f6] text-xs font-medium text-[#2a7de1] cursor-pointer">
                      <Upload className="w-3.5 h-3.5" />
                      <span>Upload Wallpaper</span>
                      <input
                        type="file"
                        accept="image/*"
                        onChange={handleWallpaperUpload}
                        className="hidden"
                      />
                    </label>
                    {pref.wallpaperUrl && (
                      <button
                        type="button"
                        onClick={() =>
                          setPref((p) => ({ ...p, wallpaperUrl: "" }))
                        }
                        className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full border border-[#e5e7e2] text-xs font-medium text-[#4a007e] hover:bg-[#f2f3ef] cursor-pointer"
                      >
                        <Trash2 className="w-3 h-3" /> Clear
                      </button>
                    )}
                  </div>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-6 gap-2.5">
                  {PRESET_WALLPAPERS.map((wp) => {
                    const selected = pref.wallpaperUrl === wp.value;
                    return (
                      <button
                        key={wp.id}
                        type="button"
                        onClick={() =>
                          setPref((p) => ({ ...p, wallpaperUrl: wp.value }))
                        }
                        className={`p-2 rounded-2xl border text-left cursor-pointer transition-all ${
                          selected
                            ? "border-[#2a7de1] ring-2 ring-[#2a7de1]/20"
                            : "border-[#e5e7e2] hover:border-[#2a7de1]/40"
                        }`}
                      >
                        {wp.isImage ? (
                          /* eslint-disable-next-line @next/next/no-img-element */
                          <img
                            src={wp.preview}
                            alt={wp.name}
                            className="h-14 w-full object-cover rounded-xl border border-[#e5e7e2]/70 mb-1.5"
                          />
                        ) : (
                          <div
                            className="h-14 rounded-xl border border-[#e5e7e2]/70 mb-1.5"
                            style={{ background: wp.preview }}
                          />
                        )}
                        <p className="text-[11px] font-medium text-[#181c1a] truncate">
                          {wp.name}
                        </p>
                      </button>
                    );
                  })}
                </div>

                {pref.wallpaperUrl &&
                  pref.wallpaperUrl.startsWith("data:image") && (
                    <div className="flex items-center gap-3 p-2.5 rounded-2xl bg-[#f8f8f6] border border-[#e5e7e2] text-xs">
                      <ImageIcon className="w-4 h-4 text-[#2a7de1]" />
                      <span className="text-[#181c1a] font-medium">
                        Custom wallpaper selected
                      </span>
                    </div>
                  )}

                {/* Wallpaper Icon & Font Contrast Tone */}
                <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-[#f2f3ef]">
                  <div>
                    <p className="text-xs font-semibold text-[#181c1a]">
                      Text &amp; Icons on Wallpaper
                    </p>
                    <p className="text-[11px] text-[#5a655e]">
                      Auto-detect or force White / Black icons &amp; labels for readability
                    </p>
                  </div>
                  <div className="inline-flex items-center rounded-full border border-[#e5e7e2] bg-[#f8f8f6] p-1 text-xs">
                    {(
                      [
                        { id: "auto", label: "Auto" },
                        { id: "light", label: "White" },
                        { id: "dark", label: "Black" },
                      ] as const
                    ).map((opt) => {
                      const active = (pref.wallpaperTextTone || "auto") === opt.id;
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() =>
                            setPref((p) => ({
                              ...p,
                              wallpaperTextTone: opt.id,
                            }))
                          }
                          className={`px-3.5 py-1 rounded-full font-medium cursor-pointer transition-colors ${
                            active
                              ? "bg-[#2a7de1] text-white shadow-xs"
                              : "text-[#5a655e] hover:text-[#181c1a]"
                          }`}
                        >
                          {opt.label}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={onClose}
                  className="px-4 py-2 rounded-full text-xs font-medium text-[#5a655e] hover:bg-[#f2f3ef] cursor-pointer"
                >
                  Close
                </button>
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => void handleSaveGeneralAndTheme()}
                  className="inline-flex items-center gap-1.5 px-5 py-2 rounded-full bg-[#2a7de1] hover:bg-[#1e64c2] text-white text-xs font-semibold cursor-pointer"
                >
                  <Save className="w-3.5 h-3.5" />
                  {saving ? "Applying..." : "Apply Theme"}
                </button>
              </div>
            </div>
          )}

          {activeTab === "smtp" && (
            <form onSubmit={handleSaveSmtpSubmit} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="sm:col-span-2">
                  <label className="block text-xs font-medium text-[#444746] mb-1">
                    SMTP Host
                  </label>
                  <input
                    type="text"
                    value={smtpForm.host}
                    placeholder="mail.kalpitevolution.in"
                    onChange={(e) =>
                      setSmtpForm({ ...smtpForm, host: e.target.value })
                    }
                    className="w-full px-3 py-2 text-sm rounded-xl border border-[#e5e7e2] focus:border-[#2a7de1] focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#444746] mb-1">
                    Port
                  </label>
                  <input
                    type="number"
                    value={smtpForm.port}
                    onChange={(e) =>
                      setSmtpForm({
                        ...smtpForm,
                        port: Number(e.target.value) || 587,
                      })
                    }
                    className="w-full px-3 py-2 text-sm rounded-xl border border-[#e5e7e2] focus:border-[#2a7de1] focus:outline-none"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-[#444746] mb-1">
                    Security
                  </label>
                  <CustomSelect<SmtpConfig["security"]>
                    value={smtpForm.security}
                    onChange={(val) =>
                      setSmtpForm({ ...smtpForm, security: val })
                    }
                    options={[
                      { value: "STARTTLS", label: "STARTTLS (Port 587)" },
                      { value: "SSL/TLS", label: "SSL/TLS (Port 465)" },
                      { value: "NONE", label: "None (Port 25)" },
                    ]}
                    className="w-full"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#444746] mb-1">
                    Sender Domain
                  </label>
                  <input
                    type="text"
                    value={smtpForm.senderDomain}
                    onChange={(e) =>
                      setSmtpForm({ ...smtpForm, senderDomain: e.target.value })
                    }
                    className="w-full px-3 py-2 text-sm rounded-xl border border-[#e5e7e2] focus:border-[#2a7de1] focus:outline-none"
                  />
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={onClose}
                  className="px-4 py-2 rounded-full text-xs font-medium text-[#5a655e] hover:bg-[#f2f3ef] cursor-pointer"
                >
                  Close
                </button>
                <button
                  type="submit"
                  className="inline-flex items-center gap-1.5 px-5 py-2 rounded-full bg-[#2a7de1] hover:bg-[#1e64c2] text-white text-xs font-semibold cursor-pointer"
                >
                  <Save className="w-3.5 h-3.5" /> Save SMTP
                </button>
              </div>
            </form>
          )}
        </div>
    </motion.div>
  );
}
