"use client";

import React, { useEffect, useRef, useState } from "react";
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
  Users,
  X,
  Shield,
} from "lucide-react";
import { BusinessLabel, FolderId, SmtpConfig } from "../types/mail";
import CustomSelect from "./ui/CustomSelect";
import { hoverScaleProps, paneVariants } from "../../lib/motion";
import { sendPwaSystemNotification } from "../../lib/notifications/pwa-notify";
import EmailSuggestDropdown, {
  filterContactSuggestions,
  type ContactSuggestionItem,
} from "./ui/EmailSuggestDropdown";

export interface MailGroupMemberDetail {
  email: string;
  role: "admin" | "member";
}

export interface MailGroupItem {
  id: number;
  name: string;
  description: string;
  imageUrl: string | null;
  createdBy?: string;
  isAdmin?: boolean;
  isNew?: boolean;
  members: string[];
  memberDetails?: MailGroupMemberDetail[];
  createdAt?: string;
}

export interface SignatureItem {
  id: string;
  name: string;
  content: string;
  imageUrl?: string;
  isDefaultNew?: boolean;
  isDefaultReply?: boolean;
}

export interface CannedResponseItem {
  id: string;
  title: string;
  body: string;
}

export interface MailRuleItem {
  id: string;
  name: string;
  field: "from" | "subject" | "body";
  contains: string;
  action: "label" | "star" | "mark_read" | "archive" | "trash";
  labelId?: string;
  enabled: boolean;
}

export interface AutoExpiryRuleItem {
  id: string;
  name: string;
  keywords: string[];
  expireAfterHours: number;
  action: "trash" | "delete";
  scope: "onebox" | "all";
  enabled: boolean;
}

const DEFAULT_AUTO_EXPIRY_RULES: AutoExpiryRuleItem[] = [
  {
    id: "otp-24h",
    name: "OTP & Verification Codes",
    keywords: ["otp", "verification code", "one-time password", "security code", "2fa code"],
    expireAfterHours: 24,
    action: "trash",
    scope: "onebox",
    enabled: true,
  },
  {
    id: "promo-7d",
    name: "Promotions & Newsletters",
    keywords: ["unsubscribe", "discount", "% off", "promo code", "newsletter", "limited time offer"],
    expireAfterHours: 168,
    action: "trash",
    scope: "onebox",
    enabled: true,
  },
  {
    id: "alerts-30d",
    name: "Delivery & Bank Alerts",
    keywords: ["out for delivery", "dispatched", "order delivered", "debited", "credited", "transaction alert"],
    expireAfterHours: 720,
    action: "trash",
    scope: "onebox",
    enabled: true,
  },
];

export interface WorkspacePreferences {
  language: string;
  pageSize: number;
  themeId: string;
  wallpaperUrl: string;
  wallpaperTextTone?: "auto" | "light" | "dark";
  undoSendSeconds?: number;
  autoAdvance?: boolean;
  density?: "comfortable" | "cozy" | "compact";
  blockExternalImages?: boolean;
  darkMode?: boolean;
  signatures?: SignatureItem[];
  cannedResponses?: CannedResponseItem[];
  vacationResponder?: {
    enabled: boolean;
    subject: string;
    message: string;
    startDate?: string;
    endDate?: string;
  };
  autoForwarding?: {
    enabled: boolean;
    forwardTo: string;
    keepCopy: boolean;
  };
  mailRules?: MailRuleItem[];
  safeSenders?: string[];
  autoCleanEnabled?: boolean;
  autoExpiryRules?: AutoExpiryRuleItem[];
  smtpRelay?: {
    host: string;
    port: number;
    security: "STARTTLS" | "SSL/TLS" | "NONE";
    senderDomain: string;
  };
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
  initialTab?: SettingsTab;
  groups?: MailGroupItem[];
  contactSuggestions?: ContactSuggestionItem[];
  onGroupsChange?: (next: MailGroupItem[]) => void;
  onSavePreferences: (next: WorkspacePreferences) => Promise<void> | void;
  onBlockAddress: (email: string) => Promise<void>;
  onUnblockAddress: (email: string) => Promise<void>;
  onSaveSmtp: (updated: SmtpConfig) => void;
  onClose: () => void;
}

type SettingsTab = "general" | "labels" | "groups" | "blocked" | "themes" | "smtp";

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
  initialTab,
  groups = [],
  contactSuggestions = [],
  onGroupsChange,
  onSavePreferences,
  onBlockAddress,
  onUnblockAddress,
  onSaveSmtp,
  onClose,
}: SettingsModalProps) {
  const [activeTab, setActiveTab] = useState<SettingsTab>(initialTab || "general");
  const [pref, setPref] = useState<WorkspacePreferences>(preferences);
  const [smtpForm, setSmtpForm] = useState<SmtpConfig>(smtpConfig);
  const [blockInput, setBlockInput] = useState("");
  const [safeSenderInput, setSafeSenderInput] = useState("");
  const [sigName, setSigName] = useState("");
  const [sigContent, setSigContent] = useState("");
  const [sigImageUrl, setSigImageUrl] = useState("");
  const [editingSigId, setEditingSigId] = useState<string | null>(null);
  const [tplTitle, setTplTitle] = useState("");
  const [tplBody, setTplBody] = useState("");
  const [editingTplId, setEditingTplId] = useState<string | null>(null);
  const [ruleContains, setRuleContains] = useState("");
  const [ruleField, setRuleField] = useState<"from" | "subject" | "body">("subject");
  const [ruleAction, setRuleAction] = useState<
    "label" | "star" | "mark_read" | "archive" | "trash"
  >("star");
  const [ruleLabelId, setRuleLabelId] = useState("");
  const [expiryName, setExpiryName] = useState("");
  const [expiryKeywords, setExpiryKeywords] = useState("");
  const [expiryHours, setExpiryHours] = useState<number>(24);
  const [expiryAction, setExpiryAction] = useState<"trash" | "delete">("trash");
  const [expiryScope, setExpiryScope] = useState<"onebox" | "all">("onebox");
  const [groupList, setGroupList] = useState<MailGroupItem[]>(groups);
  const [selectedGroupId, setSelectedGroupId] = useState<number | null>(null);
  const [editingGroupId, setEditingGroupId] = useState<number | null>(null);
  const [groupName, setGroupName] = useState("");
  const [groupMemberInput, setGroupMemberInput] = useState("");
  const [groupMemberSuggestOpen, setGroupMemberSuggestOpen] = useState(false);
  const [groupSuggestIndex, setGroupSuggestIndex] = useState(0);
  const [groupMembers, setGroupMembers] = useState<string[]>([]);
  const [groupDesc, setGroupDesc] = useState("");
  const [groupImageUrl, setGroupImageUrl] = useState("");
  const [groupNameError, setGroupNameError] = useState("");
  const [groupMemberError, setGroupMemberError] = useState("");
  const [savingGroup, setSavingGroup] = useState(false);
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const lastSavedPrefJsonRef = useRef<string>(JSON.stringify(preferences));

  useEffect(() => {
    const serialized = JSON.stringify(pref);
    if (serialized === lastSavedPrefJsonRef.current) return;
    const timer = setTimeout(() => {
      lastSavedPrefJsonRef.current = serialized;
      void onSavePreferences(pref);
    }, 180);
    return () => clearTimeout(timer);
  }, [pref, onSavePreferences]);

  const handleCloseWithFlush = () => {
    const serialized = JSON.stringify(pref);
    if (serialized !== lastSavedPrefJsonRef.current) {
      lastSavedPrefJsonRef.current = serialized;
      void onSavePreferences(pref);
    }
    onClose();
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

  const handleSignatureImageUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 2 * 1024 * 1024) {
      setMsg("Please choose a signature image smaller than 2 MB.");
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const rawUrl = typeof reader.result === "string" ? reader.result : "";
      if (!rawUrl) return;
      if (file.type === "image/svg+xml") {
        setSigImageUrl(rawUrl);
        setMsg("Signature image uploaded.");
        return;
      }
      const img = new Image();
      img.onload = () => {
        try {
          const maxDim = 800;
          const scale = Math.min(1, maxDim / Math.max(img.width || 1, img.height || 1));
          const w = Math.max(1, Math.round(img.width * scale));
          const h = Math.max(1, Math.round(img.height * scale));
          const canvas = document.createElement("canvas");
          canvas.width = w;
          canvas.height = h;
          const ctx = canvas.getContext("2d");
          if (!ctx) {
            setSigImageUrl(rawUrl);
            return;
          }
          ctx.drawImage(img, 0, 0, w, h);
          const imgData = ctx.getImageData(0, 0, w, h);
          const d = imgData.data;

          // Detect if corners are light/white paper background
          const cornerOffsets = [
            0,
            (w - 1) * 4,
            (h - 1) * w * 4,
            ((h - 1) * w + (w - 1)) * 4,
          ];
          const hasLightBg = cornerOffsets.some(
            (idx) =>
              d[idx + 3] > 200 &&
              d[idx] > 220 &&
              d[idx + 1] > 220 &&
              d[idx + 2] > 220
          );

          let minX = w;
          let minY = h;
          let maxX = -1;
          let maxY = -1;

          for (let y = 0; y < h; y++) {
            for (let x = 0; x < w; x++) {
              const i = (y * w + x) * 4;
              const r = d[i];
              const g = d[i + 1];
              const b = d[i + 2];
              const a = d[i + 3];
              if (hasLightBg && r > 225 && g > 225 && b > 225) {
                d[i + 3] = 0;
              } else if (a > 20) {
                if (x < minX) minX = x;
                if (y < minY) minY = y;
                if (x > maxX) maxX = x;
                if (y > maxY) maxY = y;
              }
            }
          }

          ctx.putImageData(imgData, 0, 0);

          if (maxX >= minX && maxY >= minY) {
            const pad = 6;
            const sx = Math.max(0, minX - pad);
            const sy = Math.max(0, minY - pad);
            const sw = Math.min(w - sx, maxX - minX + 1 + pad * 2);
            const sh = Math.min(h - sy, maxY - minY + 1 + pad * 2);
            const outScale = Math.min(1, 360 / sw, 110 / sh);
            const outW = Math.max(1, Math.round(sw * outScale));
            const outH = Math.max(1, Math.round(sh * outScale));
            const out = document.createElement("canvas");
            out.width = outW;
            out.height = outH;
            const outCtx = out.getContext("2d");
            if (outCtx) {
              outCtx.drawImage(canvas, sx, sy, sw, sh, 0, 0, outW, outH);
              setSigImageUrl(out.toDataURL("image/png"));
              setMsg("Signature detected, cropped & background cleaned.");
              return;
            }
          }
          setSigImageUrl(canvas.toDataURL("image/png"));
          setMsg("Signature image uploaded.");
        } catch {
          setSigImageUrl(rawUrl);
        }
      };
      img.onerror = () => setSigImageUrl(rawUrl);
      img.src = rawUrl;
    };
    reader.readAsDataURL(file);
    e.target.value = "";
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
    { id: "groups", label: "Groups", icon: Users },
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
        <div className="px-4 sm:px-6 pt-2 border-b border-[#e5e7e2] flex items-center gap-4 sm:gap-5 overflow-x-auto bg-white shrink-0 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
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

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-center pb-4 border-b border-[#f2f3ef]">
                <div>
                  <p className="text-xs font-semibold text-[#181c1a]">
                    Undo Send
                  </p>
                  <p className="text-[11px] text-[#5a655e]">
                    Cancellation window after clicking Send
                  </p>
                </div>
                <div className="sm:col-span-2 max-w-xs">
                  <CustomSelect<string>
                    value={String(pref.undoSendSeconds ?? 5)}
                    onChange={(val) =>
                      setPref((p) => ({ ...p, undoSendSeconds: Number(val) }))
                    }
                    options={[
                      { value: "0", label: "Off (Send immediately)" },
                      { value: "5", label: "5 seconds" },
                      { value: "10", label: "10 seconds" },
                      { value: "20", label: "20 seconds" },
                      { value: "30", label: "30 seconds" },
                    ]}
                    className="w-full"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-center pb-4 border-b border-[#f2f3ef]">
                <div>
                  <p className="text-xs font-semibold text-[#181c1a]">
                    List Density
                  </p>
                  <p className="text-[11px] text-[#5a655e]">
                    Row spacing in inbox list
                  </p>
                </div>
                <div className="sm:col-span-2 max-w-xs">
                  <CustomSelect<"comfortable" | "cozy" | "compact">
                    value={pref.density || "comfortable"}
                    onChange={(val) => setPref((p) => ({ ...p, density: val }))}
                    options={[
                      { value: "comfortable", label: "Comfortable" },
                      { value: "cozy", label: "Cozy" },
                      { value: "compact", label: "Compact" },
                    ]}
                    className="w-full"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-center pb-4 border-b border-[#f2f3ef]">
                <div>
                  <p className="text-xs font-semibold text-[#181c1a]">
                    Productivity &amp; Privacy
                  </p>
                  <p className="text-[11px] text-[#5a655e]">
                    Auto-Advance, External Images &amp; Dark Mode
                  </p>
                </div>
                <div className="sm:col-span-2 space-y-2 text-xs text-[#181c1a]">
                  <label className="flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={pref.autoAdvance !== false}
                      onChange={(e) =>
                        setPref((p) => ({ ...p, autoAdvance: e.target.checked }))
                      }
                      className="accent-[#2a7de1]"
                    />
                    <span>Auto-Advance to next email after Archive/Delete</span>
                  </label>
                  <label className="flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={Boolean(pref.blockExternalImages)}
                      onChange={(e) =>
                        setPref((p) => ({
                          ...p,
                          blockExternalImages: e.target.checked,
                        }))
                      }
                      className="accent-[#2a7de1]"
                    />
                    <span>Ask before displaying external images (block tracking pixels)</span>
                  </label>
                  <label className="flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={Boolean(pref.darkMode)}
                      onChange={(e) =>
                        setPref((p) => ({ ...p, darkMode: e.target.checked }))
                      }
                      className="accent-[#2a7de1]"
                    />
                    <span>Enable Dark Mode workspace</span>
                  </label>
                </div>
              </div>

              {/* Signatures */}
              <div className="space-y-3 pb-4 border-b border-[#f2f3ef]">
                <div>
                  <p className="text-xs font-semibold text-[#181c1a]">
                    Email Signatures
                  </p>
                  <p className="text-[11px] text-[#5a655e]">
                    Add multiple signatures for new emails &amp; replies
                  </p>
                </div>
                {(pref.signatures || []).map((sig) => (
                  <div
                    key={sig.id}
                    className="p-3 rounded-2xl bg-[#f8f8f6] border border-[#e5e7e2] flex items-start justify-between gap-3 text-xs"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <p className="font-semibold text-[#181c1a]">{sig.name}</p>
                        {sig.isDefaultNew && (
                          <span className="px-2 py-0.5 rounded-full text-[10px] bg-[#2a7de1]/10 text-[#2a7de1] font-medium">
                            Default (New)
                          </span>
                        )}
                        {sig.isDefaultReply && (
                          <span className="px-2 py-0.5 rounded-full text-[10px] bg-[#046638]/10 text-[#046638] font-medium">
                            Default (Reply)
                          </span>
                        )}
                      </div>
                      {sig.content && (
                        <p className="text-[11px] text-[#5a655e] whitespace-pre-line mt-1">
                          {sig.content}
                        </p>
                      )}
                      {sig.imageUrl && (
                        /* eslint-disable-next-line @next/next/no-img-element */
                        <img
                          src={sig.imageUrl}
                          alt={sig.name}
                          className="mt-1.5 max-h-14 w-auto object-contain rounded border border-[#e5e7e2] bg-white px-2 py-1"
                        />
                      )}
                      <div className="flex flex-wrap items-center gap-2 mt-2">
                        {!sig.isDefaultNew && (
                          <button
                            type="button"
                            onClick={() =>
                              setPref((p) => ({
                                ...p,
                                signatures: (p.signatures || []).map((s) => ({
                                  ...s,
                                  isDefaultNew: s.id === sig.id,
                                })),
                              }))
                            }
                            className="text-[11px] text-[#2a7de1] hover:underline cursor-pointer"
                          >
                            Set Default (New)
                          </button>
                        )}
                        {!sig.isDefaultReply && (
                          <button
                            type="button"
                            onClick={() =>
                              setPref((p) => ({
                                ...p,
                                signatures: (p.signatures || []).map((s) => ({
                                  ...s,
                                  isDefaultReply: s.id === sig.id,
                                })),
                              }))
                            }
                            className="text-[11px] text-[#046638] hover:underline cursor-pointer"
                          >
                            Set Default (Reply)
                          </button>
                        )}
                      </div>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => {
                          setEditingSigId(sig.id);
                          setSigName(sig.name);
                          setSigContent(sig.content);
                          setSigImageUrl(sig.imageUrl || "");
                        }}
                        className="p-1.5 rounded-full hover:bg-[#e5e7e2] text-[#2a7de1] cursor-pointer"
                        title="Edit signature"
                      >
                        <Pencil className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          if (editingSigId === sig.id) {
                            setEditingSigId(null);
                            setSigName("");
                            setSigContent("");
                            setSigImageUrl("");
                          }
                          setPref((p) => ({
                            ...p,
                            signatures: (p.signatures || []).filter(
                              (s) => s.id !== sig.id
                            ),
                          }));
                        }}
                        className="p-1.5 rounded-full hover:bg-[#e5e7e2] text-[#4a007e] cursor-pointer"
                        title="Delete signature"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  <input
                    type="text"
                    value={sigName}
                    onChange={(e) => setSigName(e.target.value)}
                    placeholder="Signature name (e.g. Work)"
                    className="px-3 py-2 text-xs text-[#181c1a] rounded-xl border border-[#e5e7e2] bg-[#f8f8f6]"
                  />
                  <input
                    type="text"
                    value={sigContent}
                    onChange={(e) => setSigContent(e.target.value)}
                    placeholder="Best regards, Amit — OneBox"
                    className="sm:col-span-2 px-3 py-2 text-xs text-[#181c1a] rounded-xl border border-[#e5e7e2] bg-[#f8f8f6]"
                  />
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full border border-[#e5e7e2] bg-[#f8f8f6] hover:border-[#2a7de1]/40 text-xs font-medium text-[#2a7de1] cursor-pointer">
                    <Upload className="w-3.5 h-3.5" />
                    <span>Upload Signature Image</span>
                    <input
                      type="file"
                      accept="image/*"
                      onChange={handleSignatureImageUpload}
                      className="hidden"
                    />
                  </label>
                  {sigImageUrl && (
                    <div className="flex items-center gap-2 px-2.5 py-1 rounded-xl border border-[#e5e7e2] bg-white">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={sigImageUrl}
                        alt="Signature preview"
                        className="h-8 w-auto object-contain"
                      />
                      <button
                        type="button"
                        onClick={() => setSigImageUrl("")}
                        className="text-[11px] text-[#4a007e] hover:underline cursor-pointer"
                      >
                        Remove
                      </button>
                    </div>
                  )}
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      if (!sigName.trim() || (!sigContent.trim() && !sigImageUrl)) return;
                      if (editingSigId) {
                        setPref((p) => ({
                          ...p,
                          signatures: (p.signatures || []).map((s) =>
                            s.id === editingSigId
                              ? {
                                  ...s,
                                  name: sigName.trim(),
                                  content: sigContent.trim(),
                                  imageUrl: sigImageUrl || undefined,
                                }
                              : s
                          ),
                        }));
                        setEditingSigId(null);
                      } else {
                        const existing = pref.signatures || [];
                        const nextSig: SignatureItem = {
                          id: `sig-${Date.now()}`,
                          name: sigName.trim(),
                          content: sigContent.trim(),
                          imageUrl: sigImageUrl || undefined,
                          isDefaultNew: existing.length === 0,
                          isDefaultReply: existing.length === 0,
                        };
                        setPref((p) => ({
                          ...p,
                          signatures: [...existing, nextSig],
                        }));
                      }
                      setSigName("");
                      setSigContent("");
                      setSigImageUrl("");
                    }}
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full border border-[#e5e7e2] bg-white hover:bg-[#f2f3ef] text-xs font-medium text-[#181c1a] cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    {editingSigId ? "Save signature" : "Add signature"}
                  </button>
                  {editingSigId && (
                    <button
                      type="button"
                      onClick={() => {
                        setEditingSigId(null);
                        setSigName("");
                        setSigContent("");
                        setSigImageUrl("");
                      }}
                      className="px-3 py-1.5 rounded-full text-xs text-[#5a655e] hover:bg-[#f2f3ef] cursor-pointer"
                    >
                      Cancel
                    </button>
                  )}
                </div>
              </div>

              {/* Canned Responses / Templates */}
              <div className="space-y-3 pb-4 border-b border-[#f2f3ef]">
                <div>
                  <p className="text-xs font-semibold text-[#181c1a]">
                    Canned Responses &amp; Templates
                  </p>
                  <p className="text-[11px] text-[#5a655e]">
                    Save reusable replies to insert in 1 click inside Compose
                  </p>
                </div>
                {(pref.cannedResponses || []).map((tpl) => (
                  <div
                    key={tpl.id}
                    className="p-3 rounded-2xl bg-[#f8f8f6] border border-[#e5e7e2] flex items-start justify-between gap-3 text-xs"
                  >
                    <div className="min-w-0 flex-1">
                      <p className="font-semibold text-[#181c1a]">{tpl.title}</p>
                      <p className="text-[11px] text-[#5a655e] truncate">
                        {tpl.body}
                      </p>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => {
                          setEditingTplId(tpl.id);
                          setTplTitle(tpl.title);
                          setTplBody(tpl.body);
                        }}
                        className="p-1.5 rounded-full hover:bg-[#e5e7e2] text-[#2a7de1] cursor-pointer"
                        title="Edit template"
                      >
                        <Pencil className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          if (editingTplId === tpl.id) {
                            setEditingTplId(null);
                            setTplTitle("");
                            setTplBody("");
                          }
                          setPref((p) => ({
                            ...p,
                            cannedResponses: (p.cannedResponses || []).filter(
                              (t) => t.id !== tpl.id
                            ),
                          }));
                        }}
                        className="p-1.5 rounded-full hover:bg-[#e5e7e2] text-[#4a007e] cursor-pointer"
                        title="Delete template"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  <input
                    type="text"
                    value={tplTitle}
                    onChange={(e) => setTplTitle(e.target.value)}
                    placeholder="Template title"
                    className="px-3 py-2 text-xs text-[#181c1a] rounded-xl border border-[#e5e7e2] bg-[#f8f8f6]"
                  />
                  <input
                    type="text"
                    value={tplBody}
                    onChange={(e) => setTplBody(e.target.value)}
                    placeholder="Template message body..."
                    className="sm:col-span-2 px-3 py-2 text-xs text-[#181c1a] rounded-xl border border-[#e5e7e2] bg-[#f8f8f6]"
                  />
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      if (!tplTitle.trim() || !tplBody.trim()) return;
                      if (editingTplId) {
                        setPref((p) => ({
                          ...p,
                          cannedResponses: (p.cannedResponses || []).map((t) =>
                            t.id === editingTplId
                              ? {
                                  ...t,
                                  title: tplTitle.trim(),
                                  body: tplBody.trim(),
                                }
                              : t
                          ),
                        }));
                        setEditingTplId(null);
                      } else {
                        setPref((p) => ({
                          ...p,
                          cannedResponses: [
                            ...(p.cannedResponses || []),
                            {
                              id: `tpl-${Date.now()}`,
                              title: tplTitle.trim(),
                              body: tplBody.trim(),
                            },
                          ],
                        }));
                      }
                      setTplTitle("");
                      setTplBody("");
                    }}
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full border border-[#e5e7e2] bg-white hover:bg-[#f2f3ef] text-xs font-medium text-[#181c1a] cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    {editingTplId ? "Save template" : "Add template"}
                  </button>
                  {editingTplId && (
                    <button
                      type="button"
                      onClick={() => {
                        setEditingTplId(null);
                        setTplTitle("");
                        setTplBody("");
                      }}
                      className="px-3 py-1.5 rounded-full text-xs text-[#5a655e] hover:bg-[#f2f3ef] cursor-pointer"
                    >
                      Cancel
                    </button>
                  )}
                </div>
              </div>

              {/* Vacation Responder & Auto-Forwarding */}
              <div className="space-y-3 pb-4 border-b border-[#f2f3ef]">
                <p className="text-xs font-semibold text-[#181c1a]">
                  Vacation Auto-Responder &amp; Auto-Forwarding
                </p>
                <label className="flex items-center gap-2 text-xs text-[#181c1a] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={Boolean(pref.vacationResponder?.enabled)}
                    onChange={(e) =>
                      setPref((p) => ({
                        ...p,
                        vacationResponder: {
                          subject: p.vacationResponder?.subject || "Out of Office",
                          message: p.vacationResponder?.message || "",
                          enabled: e.target.checked,
                        },
                      }))
                    }
                    className="accent-[#2a7de1]"
                  />
                  <span>Enable Vacation Auto-Responder</span>
                </label>
                {pref.vacationResponder?.enabled && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <input
                      type="text"
                      value={pref.vacationResponder?.subject || ""}
                      onChange={(e) =>
                        setPref((p) => ({
                          ...p,
                          vacationResponder: {
                            enabled: true,
                            subject: e.target.value,
                            message: p.vacationResponder?.message || "",
                          },
                        }))
                      }
                      placeholder="Auto-reply subject"
                      className="px-3 py-2 text-xs text-[#181c1a] rounded-xl border border-[#e5e7e2] bg-[#f8f8f6]"
                    />
                    <input
                      type="text"
                      value={pref.vacationResponder?.message || ""}
                      onChange={(e) =>
                        setPref((p) => ({
                          ...p,
                          vacationResponder: {
                            enabled: true,
                            subject: p.vacationResponder?.subject || "Out of Office",
                            message: e.target.value,
                          },
                        }))
                      }
                      placeholder="I am currently away and will reply soon."
                      className="px-3 py-2 text-xs text-[#181c1a] rounded-xl border border-[#e5e7e2] bg-[#f8f8f6]"
                    />
                  </div>
                )}

                <label className="flex items-center gap-2 text-xs text-[#181c1a] cursor-pointer pt-1">
                  <input
                    type="checkbox"
                    checked={Boolean(pref.autoForwarding?.enabled)}
                    onChange={(e) =>
                      setPref((p) => ({
                        ...p,
                        autoForwarding: {
                          forwardTo: p.autoForwarding?.forwardTo || "",
                          keepCopy: p.autoForwarding?.keepCopy ?? true,
                          enabled: e.target.checked,
                        },
                      }))
                    }
                    className="accent-[#2a7de1]"
                  />
                  <span>Auto-forward incoming emails</span>
                </label>
                {pref.autoForwarding?.enabled && (
                  <div className="space-y-2">
                    <input
                      type="email"
                      value={pref.autoForwarding?.forwardTo || ""}
                      onChange={(e) =>
                        setPref((p) => ({
                          ...p,
                          autoForwarding: {
                            enabled: true,
                            keepCopy: p.autoForwarding?.keepCopy ?? true,
                            forwardTo: e.target.value,
                          },
                        }))
                      }
                      placeholder="Forward to email address..."
                      className="w-full max-w-sm px-3 py-2 text-xs text-[#181c1a] rounded-xl border border-[#e5e7e2] bg-[#f8f8f6]"
                    />
                    <label className="flex items-center gap-2 text-xs text-[#5a655e] cursor-pointer">
                      <input
                        type="checkbox"
                        checked={pref.autoForwarding?.keepCopy !== false}
                        onChange={(e) =>
                          setPref((p) => ({
                            ...p,
                            autoForwarding: {
                              enabled: true,
                              forwardTo: p.autoForwarding?.forwardTo || "",
                              keepCopy: e.target.checked,
                            },
                          }))
                        }
                        className="accent-[#2a7de1]"
                      />
                      <span>Keep a copy of forwarded emails in Inbox</span>
                    </label>
                  </div>
                )}
              </div>

              {/* Desktop Notifications & .mbox Export Backup */}
              <div className="space-y-3 pb-4 border-b border-[#f2f3ef]">
                <p className="text-xs font-semibold text-[#181c1a]">
                  Notifications &amp; Mailbox Backup
                </p>
                <div className="flex flex-wrap items-center gap-2.5">
                  <button
                    type="button"
                    onClick={async () => {
                      if (typeof Notification === "undefined") return;
                      const perm = await Notification.requestPermission();
                      if (perm === "granted") {
                        await sendPwaSystemNotification({
                          title: "OneBox Notifications Enabled",
                          body: "You will now receive mobile & desktop alerts for new emails, WhatsApp, and 2FA sign-ins.",
                          tag: "onebox-notif-test",
                          url: "/inbox",
                        });
                      }
                    }}
                    className="px-3.5 py-1.5 rounded-full border border-[#e5e7e2] bg-white hover:bg-[#f2f3ef] text-xs font-medium text-[#181c1a] cursor-pointer"
                  >
                    Enable Desktop Notifications
                  </button>

                  <button
                    type="button"
                    onClick={async () => {
                      const res = await fetch(
                        "/api/mail/inbox?folder=all&page=1&pageSize=200",
                        { cache: "no-store" }
                      );
                      const data = await res.json().catch(() => null);
                      const msgs = Array.isArray(data?.messages)
                        ? data.messages
                        : [];
                      const mboxLines = msgs.map(
                        (m: {
                          senderEmail?: string;
                          senderName?: string;
                          recipientEmail?: string;
                          subject?: string;
                          timestamp?: string;
                          body?: string;
                        }) => {
                          const fromAddr = m.senderEmail || "unknown@localhost";
                          const dateStr = m.timestamp || new Date().toUTCString();
                          return [
                            `From ${fromAddr} ${dateStr}`,
                            `From: ${m.senderName || ""} <${fromAddr}>`,
                            `To: ${m.recipientEmail || ""}`,
                            `Subject: ${m.subject || "(No subject)"}`,
                            `Date: ${dateStr}`,
                            "",
                            (m.body || "").replace(/^From /gm, ">From "),
                            "",
                          ].join("\n");
                        }
                      );
                      const blob = new Blob([mboxLines.join("\n")], {
                        type: "application/mbox",
                      });
                      const url = URL.createObjectURL(blob);
                      const a = document.createElement("a");
                      a.href = url;
                      a.download = `onebox-backup-${new Date()
                        .toISOString()
                        .slice(0, 10)}.mbox`;
                      a.click();
                      URL.revokeObjectURL(url);
                    }}
                    className="px-3.5 py-1.5 rounded-full bg-[#2a7de1] hover:bg-[#1e64c2] text-white text-xs font-medium cursor-pointer"
                  >
                    Export Mailbox Backup (.mbox)
                  </button>
                </div>
              </div>

              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] text-[#5a655e]">
                  Changes apply automatically
                </span>
                <button
                  type="button"
                  onClick={handleCloseWithFlush}
                  className="px-4 py-2 rounded-full text-xs font-medium bg-[#f2f3ef] text-[#181c1a] hover:bg-[#e5e7e2] cursor-pointer"
                >
                  Close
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
                <div className="px-4 py-3 bg-[#f8f8f6] border-t border-[#e5e7e2] flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5">
                  <button
                    type="button"
                    onClick={onCreateLabel}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full bg-[#2a7de1] hover:bg-[#1e64c2] text-white text-xs font-medium cursor-pointer whitespace-nowrap w-fit shrink-0"
                  >
                    <Plus className="w-3.5 h-3.5 shrink-0" />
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
            <div className="space-y-6">
              {/* Whitelist / Safe Senders */}
              <div className="space-y-3 pb-4 border-b border-[#e5e7e2]">
                <div>
                  <p className="text-xs font-semibold text-[#181c1a]">
                    Whitelist / Safe Senders
                  </p>
                  <p className="text-[11px] text-[#5a655e]">
                    Emails from these addresses or domains (e.g. boss@company.com or @company.com) will never be sent to Spam.
                  </p>
                </div>
                <div className="flex flex-wrap gap-2">
                  <input
                    type="text"
                    value={safeSenderInput}
                    onChange={(e) => setSafeSenderInput(e.target.value)}
                    placeholder="Enter email or domain (e.g. @kalpitevolution.com or billing@stripe.com)"
                    className="flex-1 min-w-[220px] px-3.5 py-2 text-xs text-[#181c1a] rounded-xl border border-[#e5e7e2] focus:border-[#046638] focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={async () => {
                      const clean = safeSenderInput.trim().toLowerCase();
                      if (!clean) return;
                      const current = pref.safeSenders || [];
                      if (current.includes(clean)) {
                        setSafeSenderInput("");
                        return;
                      }
                      const nextPref = {
                        ...pref,
                        safeSenders: [clean, ...current],
                      };
                      setPref(nextPref);
                      setSafeSenderInput("");
                      await onSavePreferences(nextPref);
                      setMsg(`${clean} added to Safe Senders.`);
                    }}
                    className="px-4 py-2 rounded-full bg-[#046638] hover:bg-[#03522c] text-white text-xs font-semibold cursor-pointer"
                  >
                    Add Safe Sender
                  </button>
                </div>
                <div className="border border-[#e5e7e2] rounded-2xl divide-y divide-[#f2f3ef]">
                  <div className="px-4 py-2 bg-[#f8f8f6] text-[11px] font-semibold text-[#046638]">
                    Safe Senders ({(pref.safeSenders || []).length})
                  </div>
                  {(pref.safeSenders || []).length === 0 ? (
                    <p className="p-4 text-center text-xs text-[#5a655e]">
                      No safe senders or domains whitelisted yet.
                    </p>
                  ) : (
                    (pref.safeSenders || []).map((entry) => (
                      <div
                        key={entry}
                        className="px-4 py-2.5 flex items-center justify-between text-xs"
                      >
                        <span className="font-medium text-[#181c1a]">
                          {entry}
                        </span>
                        <button
                          type="button"
                          onClick={async () => {
                            const nextPref = {
                              ...pref,
                              safeSenders: (pref.safeSenders || []).filter(
                                (x) => x !== entry
                              ),
                            };
                            setPref(nextPref);
                            await onSavePreferences(nextPref);
                            setMsg(`${entry} removed from Safe Senders.`);
                          }}
                          className="text-[#4a007e] hover:underline font-medium cursor-pointer"
                        >
                          Remove
                        </button>
                      </div>
                    ))
                  )}
                </div>
              </div>

              {/* Blocked Senders */}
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

              {/* Automated Mail Rules */}
              <div className="pt-4 border-t border-[#e5e7e2] space-y-3">
                <div>
                  <p className="text-xs font-semibold text-[#181c1a]">
                    Inbox Filters &amp; Automated Rules
                  </p>
                  <p className="text-[11px] text-[#5a655e]">
                    Automatically star, mark read, label, or archive incoming emails
                  </p>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-4 gap-2">
                  <select
                    value={ruleField}
                    onChange={(e) =>
                      setRuleField(e.target.value as "from" | "subject" | "body")
                    }
                    className="px-3 py-2 text-xs text-[#181c1a] rounded-xl border border-[#e5e7e2] bg-[#f8f8f6]"
                  >
                    <option value="subject">Subject contains</option>
                    <option value="from">From contains</option>
                    <option value="body">Body contains</option>
                  </select>
                  <input
                    type="text"
                    value={ruleContains}
                    onChange={(e) => setRuleContains(e.target.value)}
                    placeholder="Keyword (e.g. Invoice)"
                    className="px-3 py-2 text-xs text-[#181c1a] rounded-xl border border-[#e5e7e2] bg-[#f8f8f6]"
                  />
                  <select
                    value={ruleAction}
                    onChange={(e) =>
                      setRuleAction(
                        e.target.value as
                          | "label"
                          | "star"
                          | "mark_read"
                          | "archive"
                          | "trash"
                      )
                    }
                    className="px-3 py-2 text-xs text-[#181c1a] rounded-xl border border-[#e5e7e2] bg-[#f8f8f6]"
                  >
                    <option value="star">Star email</option>
                    <option value="mark_read">Mark as read</option>
                    <option value="archive">Archive automatically</option>
                    <option value="trash">Move to Trash</option>
                    {labels.length > 0 && (
                      <option value="label">Apply Label</option>
                    )}
                  </select>
                  <button
                    type="button"
                    onClick={async () => {
                      if (!ruleContains.trim()) return;
                      const nextRule: MailRuleItem = {
                        id: `rule-${Date.now()}`,
                        name: `${ruleField}: ${ruleContains.trim()}`,
                        field: ruleField,
                        contains: ruleContains.trim(),
                        action: ruleAction,
                        labelId:
                          ruleAction === "label"
                            ? ruleLabelId || labels[0]?.id
                            : undefined,
                        enabled: true,
                      };
                      const nextPref = {
                        ...pref,
                        mailRules: [...(pref.mailRules || []), nextRule],
                      };
                      setPref(nextPref);
                      setRuleContains("");
                      await onSavePreferences(nextPref);
                      setMsg("Filter rule saved.");
                    }}
                    className="px-4 py-2 rounded-full bg-[#2a7de1] hover:bg-[#1e64c2] text-white text-xs font-semibold cursor-pointer"
                  >
                    Add Rule
                  </button>
                </div>

                {ruleAction === "label" && labels.length > 0 && (
                  <select
                    value={ruleLabelId || labels[0]?.id || ""}
                    onChange={(e) => setRuleLabelId(e.target.value)}
                    className="px-3 py-1.5 text-xs text-[#181c1a] rounded-xl border border-[#e5e7e2] bg-[#f8f8f6]"
                  >
                    {labels.map((l) => (
                      <option key={l.id} value={l.id}>
                        Label: {l.name}
                      </option>
                    ))}
                  </select>
                )}

                {(pref.mailRules || []).length > 0 && (
                  <div className="border border-[#e5e7e2] rounded-2xl divide-y divide-[#f2f3ef]">
                    {(pref.mailRules || []).map((r) => (
                      <div
                        key={r.id}
                        className="px-4 py-2.5 flex items-center justify-between gap-2 text-xs"
                      >
                        <span className="text-[#181c1a]">
                          If <strong>{r.field}</strong> contains{" "}
                          <code className="px-1.5 py-0.5 rounded bg-[#f2f3ef]">
                            {r.contains}
                          </code>{" "}
                          → <strong>{r.action}</strong>
                        </span>
                        <button
                          type="button"
                          onClick={async () => {
                            const nextPref = {
                              ...pref,
                              mailRules: (pref.mailRules || []).filter(
                                (item) => item.id !== r.id
                              ),
                            };
                            setPref(nextPref);
                            await onSavePreferences(nextPref);
                          }}
                          className="text-[#4a007e] hover:underline text-[11px] cursor-pointer"
                        >
                          Remove
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Auto-Expiry / Inbox Self-Cleaning Rules */}
              <div className="pt-4 border-t border-[#e5e7e2] space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p className="text-xs font-semibold text-[#181c1a]">
                      Auto-Expiry / Inbox Self-Cleaning
                    </p>
                    <p className="text-[11px] text-[#5a655e]">
                      Automatically expire OTPs, promotions, and alerts after a set time (Starred &amp; Pinned emails are always protected).
                    </p>
                  </div>
                  <label className="inline-flex items-center gap-2 px-3 py-1.5 rounded-full bg-[#f8f8f6] border border-[#e5e7e2] text-xs font-medium text-[#181c1a] cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={pref.autoCleanEnabled !== false}
                      onChange={async (e) => {
                        const nextPref = {
                          ...pref,
                          autoCleanEnabled: e.target.checked,
                          autoExpiryRules:
                            pref.autoExpiryRules && pref.autoExpiryRules.length > 0
                              ? pref.autoExpiryRules
                              : DEFAULT_AUTO_EXPIRY_RULES,
                        };
                        setPref(nextPref);
                        await onSavePreferences(nextPref);
                        setMsg(
                          e.target.checked
                            ? "Auto-Expiry self-cleaning enabled."
                            : "Auto-Expiry self-cleaning paused."
                        );
                      }}
                      className="w-4 h-4 rounded border-[#d0d5dd] text-[#2a7de1] focus:ring-[#2a7de1]"
                    />
                    <span>{pref.autoCleanEnabled !== false ? "Enabled (Default ON)" : "Disabled"}</span>
                  </label>
                </div>

                {(() => {
                  const activeExpiryRules =
                    pref.autoExpiryRules && pref.autoExpiryRules.length > 0
                      ? pref.autoExpiryRules
                      : DEFAULT_AUTO_EXPIRY_RULES;
                  return (
                    <div className="space-y-2.5">
                      <div className="border border-[#e5e7e2] rounded-2xl divide-y divide-[#f2f3ef] bg-white">
                        {activeExpiryRules.map((rule) => (
                          <div
                            key={rule.id}
                            className="px-4 py-3 flex flex-wrap items-center justify-between gap-2 text-xs"
                          >
                            <label className="flex items-start gap-2.5 cursor-pointer min-w-[200px] flex-1">
                              <input
                                type="checkbox"
                                checked={rule.enabled}
                                disabled={pref.autoCleanEnabled === false}
                                onChange={async (e) => {
                                  const nextRules = activeExpiryRules.map((item) =>
                                    item.id === rule.id
                                      ? { ...item, enabled: e.target.checked }
                                      : item
                                  );
                                  const nextPref = { ...pref, autoExpiryRules: nextRules };
                                  setPref(nextPref);
                                  await onSavePreferences(nextPref);
                                }}
                                className="mt-0.5 w-4 h-4 rounded border-[#d0d5dd] text-[#2a7de1]"
                              />
                              <div>
                                <p className="font-semibold text-[#181c1a]">
                                  {rule.name}
                                </p>
                                <p className="text-[11px] text-[#5a655e]">
                                  Keywords: {rule.keywords.join(", ")}
                                </p>
                              </div>
                            </label>

                            <div className="flex flex-wrap items-center gap-1.5">
                              <select
                                value={rule.expireAfterHours}
                                disabled={pref.autoCleanEnabled === false}
                                onChange={async (e) => {
                                  const nextHours = Number(e.target.value) || 24;
                                  const nextRules = activeExpiryRules.map((item) =>
                                    item.id === rule.id
                                      ? { ...item, expireAfterHours: nextHours }
                                      : item
                                  );
                                  const nextPref = { ...pref, autoExpiryRules: nextRules };
                                  setPref(nextPref);
                                  await onSavePreferences(nextPref);
                                }}
                                className="px-2 py-1 rounded-lg border border-[#e5e7e2] bg-[#f8f8f6] text-[11px]"
                              >
                                <option value={24}>After 24h</option>
                                <option value={168}>After 7d</option>
                                <option value={720}>After 30d</option>
                              </select>
                              <select
                                value={rule.action}
                                disabled={pref.autoCleanEnabled === false}
                                onChange={async (e) => {
                                  const nextAction = e.target.value as "trash" | "delete";
                                  const nextRules = activeExpiryRules.map((item) =>
                                    item.id === rule.id
                                      ? { ...item, action: nextAction }
                                      : item
                                  );
                                  const nextPref = { ...pref, autoExpiryRules: nextRules };
                                  setPref(nextPref);
                                  await onSavePreferences(nextPref);
                                }}
                                className="px-2 py-1 rounded-lg border border-[#e5e7e2] bg-[#f8f8f6] text-[11px]"
                              >
                                <option value="trash">Move to Trash</option>
                                <option value="delete">Permanent Delete</option>
                              </select>
                              <select
                                value={rule.scope}
                                disabled={pref.autoCleanEnabled === false}
                                onChange={async (e) => {
                                  const nextScope = e.target.value as "onebox" | "all";
                                  const nextRules = activeExpiryRules.map((item) =>
                                    item.id === rule.id
                                      ? { ...item, scope: nextScope }
                                      : item
                                  );
                                  const nextPref = { ...pref, autoExpiryRules: nextRules };
                                  setPref(nextPref);
                                  await onSavePreferences(nextPref);
                                }}
                                className="px-2 py-1 rounded-lg border border-[#e5e7e2] bg-[#f8f8f6] text-[11px]"
                              >
                                <option value="onebox">OneBox Only</option>
                                <option value="all">All Accounts</option>
                              </select>
                              <button
                                type="button"
                                onClick={async () => {
                                  const nextRules = activeExpiryRules.filter(
                                    (item) => item.id !== rule.id
                                  );
                                  const nextPref = { ...pref, autoExpiryRules: nextRules };
                                  setPref(nextPref);
                                  await onSavePreferences(nextPref);
                                }}
                                className="text-[#4a007e] hover:underline text-[11px] px-1.5 cursor-pointer"
                              >
                                Remove
                              </button>
                            </div>
                          </div>
                        ))}
                      </div>

                      <div className="flex flex-wrap gap-2">
                        <input
                          type="text"
                          value={expiryName}
                          onChange={(e) => setExpiryName(e.target.value)}
                          placeholder="Rule name (e.g. Swiggy Receipts)"
                          className="flex-1 min-w-[140px] px-3 py-1.5 text-xs rounded-xl border border-[#e5e7e2]"
                        />
                        <input
                          type="text"
                          value={expiryKeywords}
                          onChange={(e) => setExpiryKeywords(e.target.value)}
                          placeholder="Keywords (comma separated)"
                          className="flex-1 min-w-[160px] px-3 py-1.5 text-xs rounded-xl border border-[#e5e7e2]"
                        />
                        <select
                          value={expiryHours}
                          onChange={(e) => setExpiryHours(Number(e.target.value) || 24)}
                          className="px-2.5 py-1.5 text-xs rounded-xl border border-[#e5e7e2] bg-[#f8f8f6]"
                        >
                          <option value={24}>24 Hours</option>
                          <option value={168}>7 Days</option>
                          <option value={720}>30 Days</option>
                        </select>
                        <select
                          value={expiryAction}
                          onChange={(e) => setExpiryAction(e.target.value as "trash" | "delete")}
                          className="px-2.5 py-1.5 text-xs rounded-xl border border-[#e5e7e2] bg-[#f8f8f6]"
                        >
                          <option value="trash">Move to Trash</option>
                          <option value="delete">Permanent Delete</option>
                        </select>
                        <select
                          value={expiryScope}
                          onChange={(e) => setExpiryScope(e.target.value as "onebox" | "all")}
                          className="px-2.5 py-1.5 text-xs rounded-xl border border-[#e5e7e2] bg-[#f8f8f6]"
                        >
                          <option value="onebox">OneBox Only</option>
                          <option value="all">All Accounts</option>
                        </select>
                        <button
                          type="button"
                          onClick={async () => {
                            const kws = expiryKeywords
                              .split(",")
                              .map((k) => k.trim().toLowerCase())
                              .filter(Boolean);
                            if (!expiryName.trim() || kws.length === 0) return;
                            const nextRule: AutoExpiryRuleItem = {
                              id: `expiry-${Date.now()}`,
                              name: expiryName.trim(),
                              keywords: kws,
                              expireAfterHours: expiryHours,
                              action: expiryAction,
                              scope: expiryScope,
                              enabled: true,
                            };
                            const nextPref = {
                              ...pref,
                              autoExpiryRules: [...activeExpiryRules, nextRule],
                            };
                            setPref(nextPref);
                            setExpiryName("");
                            setExpiryKeywords("");
                            await onSavePreferences(nextPref);
                            setMsg("Auto-Expiry rule added.");
                          }}
                          className="px-4 py-1.5 rounded-full bg-[#2a7de1] text-white text-xs font-medium cursor-pointer"
                        >
                          Add Auto-Expiry
                        </button>
                      </div>
                    </div>
                  );
                })()}
              </div>
            </div>
          )}

          {activeTab === "groups" && (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
              {/* Left Panel: OneBox Group Builder */}
              <div className="lg:col-span-7 p-5 rounded-3xl bg-[#f8f8f6] border border-[#e5e7e2] space-y-4">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <h3 className="text-sm font-semibold text-[#181c1a]">
                      {editingGroupId ? "Edit Group" : "New Recipient Group"}
                    </h3>
                    <p className="text-[11px] text-[#5a655e]">
                      Build a reusable team list for 1-click Compose sending.
                    </p>
                  </div>
                  {editingGroupId && (
                    <button
                      type="button"
                      onClick={() => {
                        setEditingGroupId(null);
                        setGroupName("");
                        setGroupMemberInput("");
                        setGroupMembers([]);
                        setGroupDesc("");
                        setGroupImageUrl("");
                        setGroupNameError("");
                        setGroupMemberError("");
                      }}
                      className="px-3 py-1 rounded-full border border-[#e5e7e2] bg-white text-[11px] font-medium text-[#5a655e] hover:bg-[#f2f3ef] cursor-pointer"
                    >
                      Cancel edit
                    </button>
                  )}
                </div>

                {/* Top Identity Strip: Circular Avatar + Group Name */}
                <div className="flex items-start gap-4">
                  <div className="shrink-0 flex flex-col items-center gap-1">
                    <label
                      title="Upload group avatar (PNG/JPG/WebP, max 500 KB)"
                      className="relative w-16 h-16 rounded-full border-2 border-dashed border-[#2a7de1]/40 hover:border-[#2a7de1] bg-white flex items-center justify-center cursor-pointer overflow-hidden transition-colors shadow-2xs"
                    >
                      {groupImageUrl ? (
                        /* eslint-disable-next-line @next/next/no-img-element */
                        <img
                          src={groupImageUrl}
                          alt="Group"
                          className="w-full h-full object-cover"
                        />
                      ) : (
                        <div className="flex flex-col items-center text-[#2a7de1]">
                          <Upload className="w-4 h-4" />
                          <span className="text-[9px] font-semibold mt-0.5">Logo</span>
                        </div>
                      )}
                      <input
                        type="file"
                        accept="image/png,image/jpeg,image/webp"
                        className="hidden"
                        onChange={(e) => {
                          const file = e.target.files?.[0];
                          if (!file) return;
                          if (file.size > 500 * 1024) {
                            setMsg("Group image must be smaller than 500 KB.");
                            return;
                          }
                          const reader = new FileReader();
                          reader.onload = () => {
                            if (typeof reader.result === "string") {
                              setGroupImageUrl(reader.result);
                            }
                          };
                          reader.readAsDataURL(file);
                          e.target.value = "";
                        }}
                      />
                    </label>
                    <div className="min-h-[16px]">
                      {groupImageUrl && (
                        <button
                          type="button"
                          onClick={() => setGroupImageUrl("")}
                          className="text-[10px] text-[#4a007e] hover:underline cursor-pointer"
                        >
                          Remove
                        </button>
                      )}
                    </div>
                  </div>

                  <div className="flex-1 min-w-0">
                    <label className="block text-xs font-semibold text-[#181c1a] mb-1">
                      Group Name <span className="text-rose-600">*</span>
                    </label>
                    <input
                      type="text"
                      value={groupName}
                      onChange={(e) => {
                        setGroupName(e.target.value);
                        if (e.target.value.trim()) setGroupNameError("");
                      }}
                      placeholder="e.g. Sales Team, Project Leads"
                      className={`w-full px-3.5 py-2 text-xs text-[#181c1a] rounded-xl border bg-white focus:outline-none transition-colors ${
                        groupNameError
                          ? "border-rose-500 bg-rose-50/40"
                          : "border-[#e5e7e2] focus:border-[#2a7de1]"
                      }`}
                    />
                    <p className="min-h-[18px] mt-1 text-[11px] font-medium text-rose-600 leading-tight">
                      {groupNameError}
                    </p>
                  </div>
                </div>

                {/* Members Input (Locked until Group Name is entered) */}
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="text-xs font-semibold text-[#181c1a]">
                      Team Members <span className="text-rose-600">*</span>
                    </label>
                    <span className="text-[10px] text-[#5a655e]">
                      {groupMembers.length} added
                    </span>
                  </div>
                  <div className="flex gap-2 relative">
                    <input
                      type="text"
                      value={groupMemberInput}
                      onFocus={() => {
                        if (!groupName.trim()) {
                          setGroupNameError("Enter a group name before adding members.");
                        } else {
                          setGroupMemberSuggestOpen(true);
                          setGroupSuggestIndex(0);
                        }
                      }}
                      onBlur={() => setTimeout(() => setGroupMemberSuggestOpen(false), 150)}
                      onChange={(e) => {
                        if (!groupName.trim()) {
                          setGroupNameError("Enter a group name before adding members.");
                          return;
                        }
                        setGroupMemberInput(e.target.value);
                        setGroupMemberSuggestOpen(true);
                        setGroupSuggestIndex(0);
                        if (groupMemberError) setGroupMemberError("");
                      }}
                      onKeyDown={(e) => {
                        const groupMatches =
                          groupMemberSuggestOpen && groupName.trim()
                            ? filterContactSuggestions(
                                groupMemberInput.split(",").pop() || "",
                                contactSuggestions,
                                groupMembers
                              )
                            : [];
                        if (e.key === "ArrowDown" && groupMatches.length > 0) {
                          e.preventDefault();
                          setGroupSuggestIndex((prev) => (prev + 1) % groupMatches.length);
                          return;
                        }
                        if (e.key === "ArrowUp" && groupMatches.length > 0) {
                          e.preventDefault();
                          setGroupSuggestIndex(
                            (prev) => (prev - 1 + groupMatches.length) % groupMatches.length
                          );
                          return;
                        }
                        if (e.key === "Escape" && groupMemberSuggestOpen) {
                          e.preventDefault();
                          setGroupMemberSuggestOpen(false);
                          return;
                        }
                        if (e.key === "Enter" && groupMatches.length > 0) {
                          e.preventDefault();
                          const picked = groupMatches[groupSuggestIndex] || groupMatches[0];
                          if (picked) {
                            setGroupMembers((prev) =>
                              Array.from(new Set([...prev, picked.email]))
                            );
                            setGroupMemberInput("");
                            setGroupMemberError("");
                            setGroupSuggestIndex(0);
                            setGroupMemberSuggestOpen(false);
                          }
                          return;
                        }
                        if (e.key === "Enter" || e.key === ",") {
                          e.preventDefault();
                          if (!groupName.trim()) {
                            setGroupNameError("Enter a group name before adding members.");
                            return;
                          }
                          const rawParts = groupMemberInput
                            .split(/[,\s]+/)
                            .map((s) => s.trim().toLowerCase())
                            .filter(Boolean);
                          if (rawParts.length === 0) return;
                          const emailRe = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
                          const invalid = rawParts.find((p) => !emailRe.test(p));
                          if (invalid) {
                            setGroupMemberError(`Invalid email: ${invalid}`);
                            return;
                          }
                          setGroupMembers((prev) =>
                            Array.from(new Set([...prev, ...rawParts]))
                          );
                          setGroupMemberInput("");
                          setGroupMemberError("");
                        }
                      }}
                      placeholder={
                        groupName.trim()
                          ? "Enter email & press Enter (or comma-separated)"
                          : "Enter a Group Name above first..."
                      }
                      className={`flex-1 px-3.5 py-2 text-xs text-[#181c1a] rounded-xl border bg-white focus:outline-none transition-colors ${
                        !groupName.trim()
                          ? "border-[#e5e7e2] bg-[#f2f3ef]/70 text-[#5a655e]"
                          : groupMemberError
                          ? "border-rose-500 bg-rose-50/40"
                          : "border-[#e5e7e2] focus:border-[#2a7de1]"
                      }`}
                    />
                    <button
                      type="button"
                      onClick={() => {
                        if (!groupName.trim()) {
                          setGroupNameError("Enter a group name before adding members.");
                          return;
                        }
                        const rawParts = groupMemberInput
                          .split(/[,\s]+/)
                          .map((s) => s.trim().toLowerCase())
                          .filter(Boolean);
                        if (rawParts.length === 0) {
                          setGroupMemberError("Type an email address to add.");
                          return;
                        }
                        const emailRe = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
                        const invalid = rawParts.find((p) => !emailRe.test(p));
                        if (invalid) {
                          setGroupMemberError(`Invalid email: ${invalid}`);
                          return;
                        }
                        setGroupMembers((prev) =>
                          Array.from(new Set([...prev, ...rawParts]))
                        );
                        setGroupMemberInput("");
                        setGroupMemberError("");
                      }}
                      className="px-3.5 py-2 rounded-xl border border-[#e5e7e2] bg-white hover:bg-[#f2f3ef] text-xs font-semibold text-[#2a7de1] cursor-pointer"
                    >
                      Add
                    </button>
                    {groupMemberSuggestOpen && groupName.trim() && (
                      <EmailSuggestDropdown
                        query={groupMemberInput.split(",").pop() || ""}
                        contacts={contactSuggestions}
                        excludeEmails={groupMembers}
                        activeIndex={groupSuggestIndex}
                        onHoverIndex={setGroupSuggestIndex}
                        onSelect={(em) => {
                          setGroupMembers((prev) => Array.from(new Set([...prev, em])));
                          setGroupMemberInput("");
                          setGroupMemberError("");
                          setGroupSuggestIndex(0);
                          setGroupMemberSuggestOpen(false);
                        }}
                      />
                    )}
                  </div>
                  <p className="min-h-[18px] mt-1 text-[11px] font-medium text-rose-600 leading-tight">
                    {groupMemberError}
                  </p>

                  {groupMembers.length > 0 && (
                    <div className="flex flex-wrap gap-1.5 mt-1 p-2.5 rounded-2xl bg-white border border-[#e5e7e2] max-h-28 overflow-y-auto">
                      {groupMembers.map((em) => (
                        <span
                          key={em}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-[#2a7de1]/10 text-[#2a7de1] text-[11px] font-medium"
                        >
                          <span>{em}</span>
                          <button
                            type="button"
                            onClick={() =>
                              setGroupMembers((prev) =>
                                prev.filter((m) => m !== em)
                              )
                            }
                            className="hover:text-[#181c1a] cursor-pointer"
                          >
                            <X className="w-3 h-3" />
                          </button>
                        </span>
                      ))}
                    </div>
                  )}
                </div>

                {/* Description */}
                <div>
                  <label className="block text-xs font-semibold text-[#181c1a] mb-1">
                    Notes / Description
                  </label>
                  <textarea
                    rows={2}
                    value={groupDesc}
                    onChange={(e) => setGroupDesc(e.target.value)}
                    placeholder="Optional purpose or team note..."
                    className="w-full px-3.5 py-2 text-xs text-[#181c1a] rounded-xl border border-[#e5e7e2] bg-white focus:border-[#2a7de1] focus:outline-none resize-none"
                  />
                </div>

                <div className="flex items-center justify-between gap-2 pt-1">
                  <span className="text-[10px] text-[#5a655e]">
                    Logo: JPG/PNG/WebP · Max 500 KB
                  </span>
                  <button
                    type="button"
                    disabled={savingGroup}
                    onClick={async () => {
                      if (!groupName.trim()) {
                        setGroupNameError("Provide a name for the group.");
                        return;
                      }
                      const rawParts = groupMemberInput
                        .split(/[,\s]+/)
                        .map((s) => s.trim().toLowerCase())
                        .filter(Boolean);
                      const emailRe = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
                      const invalid = rawParts.find((p) => !emailRe.test(p));
                      if (invalid) {
                        setGroupMemberError(`Invalid email: ${invalid}`);
                        return;
                      }
                      const finalMembers = Array.from(
                        new Set([...groupMembers, ...rawParts])
                      );
                      if (finalMembers.length === 0) {
                        setGroupMemberError("Add at least one member email.");
                        return;
                      }
                      setSavingGroup(true);
                      setMsg(null);
                      try {
                        const res = await fetch("/api/groups", {
                          method: editingGroupId ? "PATCH" : "POST",
                          headers: { "Content-Type": "application/json" },
                          body: JSON.stringify({
                            ...(editingGroupId ? { id: editingGroupId } : {}),
                            name: groupName.trim(),
                            description: groupDesc.trim(),
                            members: finalMembers,
                            imageUrl: groupImageUrl || undefined,
                          }),
                        });
                        const data = await res.json().catch(() => null);
                        if (!res.ok || !data?.ok || !data?.group) {
                          setGroupMemberError(data?.error || "Failed to save group.");
                          return;
                        }
                        const saved: MailGroupItem = data.group;
                        const nextList = editingGroupId
                          ? groupList.map((g) => (g.id === saved.id ? saved : g))
                          : [saved, ...groupList];
                        setGroupList(nextList);
                        onGroupsChange?.(nextList);
                        setEditingGroupId(null);
                        setGroupName("");
                        setGroupMemberInput("");
                        setGroupMembers([]);
                        setGroupDesc("");
                        setGroupImageUrl("");
                        setGroupNameError("");
                        setGroupMemberError("");
                        setMsg(
                          editingGroupId
                            ? `Updated group "${saved.name}".`
                            : `Created group "${saved.name}".`
                        );
                      } finally {
                        setSavingGroup(false);
                      }
                    }}
                    className="px-5 py-2 rounded-full bg-[#2a7de1] hover:bg-[#1e64c2] disabled:opacity-50 text-white text-xs font-semibold cursor-pointer shadow-xs"
                  >
                    {savingGroup
                      ? "Saving..."
                      : editingGroupId
                      ? "Save Changes"
                      : "Create Group"}
                  </button>
                </div>
              </div>

              {/* Right Panel: Saved Groups Directory + WhatsApp-style Group Info */}
              {(() => {
                const selectedGroup =
                  selectedGroupId !== null
                    ? groupList.find((g) => g.id === selectedGroupId) || null
                    : null;

                if (selectedGroup) {
                  const details: MailGroupMemberDetail[] =
                    selectedGroup.memberDetails && selectedGroup.memberDetails.length > 0
                      ? selectedGroup.memberDetails
                      : selectedGroup.members.map((em) => ({
                          email: em,
                          role:
                            selectedGroup.createdBy &&
                            em.toLowerCase() === selectedGroup.createdBy.toLowerCase()
                              ? "admin"
                              : "member",
                        }));

                  return (
                    <div className="lg:col-span-5 border border-[#e5e7e2] rounded-3xl bg-white overflow-hidden">
                      <div className="px-4 py-3 bg-[#f8f8f6] border-b border-[#e5e7e2] flex items-center justify-between gap-2">
                        <button
                          type="button"
                          onClick={() => setSelectedGroupId(null)}
                          className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#2a7de1] hover:underline cursor-pointer"
                        >
                          <ArrowLeft className="w-3.5 h-3.5" />
                          <span>All Groups</span>
                        </button>
                        {selectedGroup.isAdmin && (
                          <div className="flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => {
                                setEditingGroupId(selectedGroup.id);
                                setGroupName(selectedGroup.name);
                                setGroupMembers(selectedGroup.members);
                                setGroupDesc(selectedGroup.description || "");
                                setGroupImageUrl(selectedGroup.imageUrl || "");
                                setGroupNameError("");
                                setGroupMemberError("");
                              }}
                              className="px-2.5 py-1 rounded-full bg-white border border-[#e5e7e2] hover:bg-[#f2f3ef] text-[11px] font-medium text-[#2a7de1] cursor-pointer"
                            >
                              Edit
                            </button>
                            <button
                              type="button"
                              onClick={async () => {
                                const res = await fetch("/api/groups", {
                                  method: "DELETE",
                                  headers: { "Content-Type": "application/json" },
                                  body: JSON.stringify({ id: selectedGroup.id }),
                                });
                                if (res.ok) {
                                  const nextList = groupList.filter(
                                    (g) => g.id !== selectedGroup.id
                                  );
                                  setGroupList(nextList);
                                  onGroupsChange?.(nextList);
                                  setSelectedGroupId(null);
                                  setMsg(`Deleted group "${selectedGroup.name}".`);
                                }
                              }}
                              className="px-2.5 py-1 rounded-full bg-white border border-[#e5e7e2] hover:bg-[#4a007e]/10 text-[11px] font-medium text-[#4a007e] cursor-pointer"
                            >
                              Delete
                            </button>
                          </div>
                        )}
                      </div>

                      <div className="p-4 border-b border-[#f2f3ef] flex items-center gap-3">
                        {selectedGroup.imageUrl ? (
                          /* eslint-disable-next-line @next/next/no-img-element */
                          <img
                            src={selectedGroup.imageUrl}
                            alt={selectedGroup.name}
                            className="w-12 h-12 rounded-full object-cover border border-[#e5e7e2] shrink-0"
                          />
                        ) : (
                          <div className="w-12 h-12 rounded-full bg-[#2a7de1]/10 text-[#2a7de1] flex items-center justify-center font-bold text-sm shrink-0">
                            {selectedGroup.name.slice(0, 2).toUpperCase()}
                          </div>
                        )}
                        <div className="min-w-0">
                          <h4 className="text-sm font-semibold text-[#181c1a] truncate">
                            {selectedGroup.name}
                          </h4>
                          <p className="text-[11px] text-[#5a655e]">
                            Group · {details.length} member{details.length === 1 ? "" : "s"}
                          </p>
                          {selectedGroup.createdBy && (
                            <p className="text-[10px] text-[#5a655e] truncate mt-0.5">
                              Created by{" "}
                              <span className="font-semibold text-[#181c1a]">
                                {selectedGroup.createdBy}
                              </span>
                            </p>
                          )}
                        </div>
                      </div>

                      {selectedGroup.description && (
                        <div className="px-4 py-2.5 bg-[#f8f8f6]/60 border-b border-[#f2f3ef] text-[11px] text-[#5a655e]">
                          {selectedGroup.description}
                        </div>
                      )}

                      {!selectedGroup.isAdmin && (
                        <div className="px-4 py-2 bg-[#2a7de1]/5 border-b border-[#f2f3ef] text-[11px] text-[#2a7de1]">
                          You are a member · Only group admins can add or edit members.
                        </div>
                      )}

                      <div className="divide-y divide-[#f2f3ef] max-h-[300px] overflow-y-auto">
                        {details.map((m) => {
                          const isCreator =
                            selectedGroup.createdBy?.toLowerCase() === m.email.toLowerCase();
                          const isMemberAdmin = m.role === "admin" || isCreator;
                          return (
                            <div
                              key={m.email}
                              className="px-4 py-2.5 flex items-center justify-between gap-2 text-xs"
                            >
                              <div className="min-w-0 flex items-center gap-2">
                                <span className="w-7 h-7 rounded-full bg-[#f2f3ef] text-[#181c1a] flex items-center justify-center text-[10px] font-semibold shrink-0">
                                  {m.email.slice(0, 2).toUpperCase()}
                                </span>
                                <div className="min-w-0">
                                  <p className="font-medium text-[#181c1a] truncate">
                                    {m.email}
                                  </p>
                                  <div className="flex items-center gap-1.5 mt-0.5">
                                    {isMemberAdmin && (
                                      <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-full bg-[#046638]/10 text-[#046638] text-[9px] font-semibold">
                                        <Shield className="w-2.5 h-2.5" />
                                        {isCreator ? "Creator · Admin" : "Group Admin"}
                                      </span>
                                    )}
                                  </div>
                                </div>
                              </div>
                              {selectedGroup.isAdmin && !isCreator && (
                                <button
                                  type="button"
                                  onClick={async () => {
                                    const nextRole = isMemberAdmin ? "member" : "admin";
                                    const res = await fetch("/api/groups", {
                                      method: "PATCH",
                                      headers: { "Content-Type": "application/json" },
                                      body: JSON.stringify({
                                        id: selectedGroup.id,
                                        action: "set_role",
                                        memberEmail: m.email,
                                        role: nextRole,
                                      }),
                                    });
                                    const data = await res.json().catch(() => null);
                                    if (res.ok && data?.group) {
                                      const nextList = groupList.map((g) =>
                                        g.id === data.group.id ? data.group : g
                                      );
                                      setGroupList(nextList);
                                      onGroupsChange?.(nextList);
                                      setMsg(
                                        nextRole === "admin"
                                          ? `${m.email} is now a Group Admin.`
                                          : `Removed admin role from ${m.email}.`
                                      );
                                    }
                                  }}
                                  className="px-2.5 py-1 rounded-full border border-[#e5e7e2] hover:border-[#2a7de1]/40 text-[10px] font-semibold text-[#2a7de1] cursor-pointer shrink-0"
                                >
                                  {isMemberAdmin ? "Dismiss Admin" : "Make Admin"}
                                </button>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  );
                }

                return (
                  <div className="lg:col-span-5 border border-[#e5e7e2] rounded-3xl divide-y divide-[#f2f3ef] bg-white overflow-hidden">
                    <div className="px-4 py-3 bg-[#f8f8f6] flex items-center justify-between">
                      <span className="text-xs font-semibold text-[#181c1a]">
                        Your Groups (Click to View Info)
                      </span>
                      <span className="px-2 py-0.5 rounded-full bg-[#2a7de1]/10 text-[#2a7de1] text-[10px] font-semibold">
                        {groupList.length}
                      </span>
                    </div>
                    {groupList.length === 0 ? (
                      <div className="p-8 text-center space-y-1.5">
                        <Users className="w-7 h-7 text-[#2a7de1]/40 mx-auto" />
                        <p className="text-xs font-medium text-[#181c1a]">
                          No groups yet
                        </p>
                        <p className="text-[11px] text-[#5a655e]">
                          Create a group on the left to insert teammates in 1 click.
                        </p>
                      </div>
                    ) : (
                      <div className="divide-y divide-[#f2f3ef] max-h-[420px] overflow-y-auto">
                        {groupList.map((grp) => (
                          <div
                            key={grp.id}
                            onClick={() => setSelectedGroupId(grp.id)}
                            className="px-4 py-3 flex items-start justify-between gap-2.5 text-xs hover:bg-[#f8f8f6]/80 transition-colors cursor-pointer"
                          >
                            <div className="flex items-start gap-2.5 min-w-0">
                              {grp.imageUrl ? (
                                /* eslint-disable-next-line @next/next/no-img-element */
                                <img
                                  src={grp.imageUrl}
                                  alt={grp.name}
                                  className="w-9 h-9 rounded-full object-cover border border-[#e5e7e2] shrink-0"
                                />
                              ) : (
                                <div className="w-9 h-9 rounded-full bg-[#2a7de1]/10 text-[#2a7de1] flex items-center justify-center font-bold text-xs shrink-0">
                                  {grp.name.slice(0, 2).toUpperCase()}
                                </div>
                              )}
                              <div className="min-w-0">
                                <div className="flex items-center gap-1.5">
                                  <p className="font-semibold text-[#181c1a] truncate">
                                    {grp.name}
                                  </p>
                                  <span className="text-[10px] text-[#5a655e] shrink-0">
                                    ({grp.members.length})
                                  </span>
                                  {grp.isAdmin && (
                                    <span className="px-1.5 py-0.5 rounded-full bg-[#046638]/10 text-[#046638] text-[9px] font-semibold shrink-0">
                                      Admin
                                    </span>
                                  )}
                                </div>
                                {grp.createdBy && (
                                  <p className="text-[10px] text-[#5a655e] truncate">
                                    By {grp.createdBy}
                                  </p>
                                )}
                                <p className="text-[11px] text-[#2a7de1] mt-0.5 truncate">
                                  {grp.members.join(", ")}
                                </p>
                              </div>
                            </div>
                            {grp.isAdmin && (
                              <div
                                className="flex items-center gap-0.5 shrink-0"
                                onClick={(e) => e.stopPropagation()}
                              >
                                <button
                                  type="button"
                                  onClick={() => {
                                    setEditingGroupId(grp.id);
                                    setGroupName(grp.name);
                                    setGroupMembers(grp.members);
                                    setGroupDesc(grp.description || "");
                                    setGroupImageUrl(grp.imageUrl || "");
                                    setGroupNameError("");
                                    setGroupMemberError("");
                                  }}
                                  className="p-1.5 rounded-full hover:bg-[#f2f3ef] text-[#2a7de1] cursor-pointer"
                                  title="Edit group"
                                >
                                  <Pencil className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  type="button"
                                  onClick={async () => {
                                    const res = await fetch("/api/groups", {
                                      method: "DELETE",
                                      headers: { "Content-Type": "application/json" },
                                      body: JSON.stringify({ id: grp.id }),
                                    });
                                    if (res.ok) {
                                      const nextList = groupList.filter((g) => g.id !== grp.id);
                                      setGroupList(nextList);
                                      onGroupsChange?.(nextList);
                                      setMsg(`Deleted group "${grp.name}".`);
                                    }
                                  }}
                                  className="p-1.5 rounded-full hover:bg-[#4a007e]/10 text-[#4a007e] cursor-pointer"
                                  title="Delete group"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            )}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })()}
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

              <div className="flex items-center justify-between gap-2 pt-2">
                <span className="text-[11px] text-[#5a655e]">
                  Theme &amp; wallpaper apply automatically
                </span>
                <button
                  type="button"
                  onClick={handleCloseWithFlush}
                  className="px-4 py-2 rounded-full text-xs font-medium bg-[#f2f3ef] text-[#181c1a] hover:bg-[#e5e7e2] cursor-pointer"
                >
                  Close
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
