"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import {
  Archive,
  ArchiveRestore,
  ArrowLeft,
  ChevronDown,
  Download,
  FileText,
  Forward,
  Image as ImageIcon,
  Loader2,
  LogOut,
  Paperclip,
  Pin,
  QrCode,
  RefreshCw,
  Reply,
  Search,
  Send,
  Smartphone,
  X,
} from "lucide-react";
import BrandLogo from "./ui/BrandLogo";

interface WaChatItem {
  jid: string;
  name: string;
  phone?: string;
  avatarUrl?: string | null;
  unreadCount: number;
  lastMessageText: string;
  lastMessageAt: number;
  isGroup: boolean;
  isPinned?: boolean;
  isArchived?: boolean;
}

interface WaMessageItem {
  id: string;
  jid: string;
  senderJid?: string;
  fromMe: boolean;
  senderName: string;
  text: string;
  timestamp: number;
  status?: number;
  reactions?: string[];
  mediaType?: "image" | "document" | "video" | "audio";
  fileName?: string;
  mimeType?: string;
  hasMedia?: boolean;
  thumbnailDataUrl?: string;
  quotedText?: string;
}

interface WaProfile {
  id: string;
  label: string;
  phoneNumber: string | null;
  pushName: string | null;
  myAvatarUrl: string | null;
  status: "disconnected" | "connecting" | "qr" | "connected";
  everConnected: boolean;
}

const whatsappUrlPattern = /(https?:\/\/[^\s<]+)/g;

function renderWhatsAppText(text: string): React.ReactNode {
  return text.split(whatsappUrlPattern).map((part, index) => {
    if (!/^https?:\/\//i.test(part)) {
      return <React.Fragment key={`${part}-${index}`}>{part}</React.Fragment>;
    }
    const trailing = part.match(/[),.!?]+$/)?.[0] || "";
    const url = trailing ? part.slice(0, -trailing.length) : part;
    return (
      <React.Fragment key={`${url}-${index}`}>
        <a
          href={url}
          target="_blank"
          rel="noopener noreferrer"
          className="break-all text-[#146dcc] underline decoration-[#146dcc]/40 underline-offset-2 hover:text-[#0d4f9e]"
        >
          {url}
        </a>
        {trailing}
      </React.Fragment>
    );
  });
}

export default function WhatsAppWorkspace() {
  const [profileId, setProfileId] = useState("default");
  const [profiles, setProfiles] = useState<WaProfile[]>([]);
  const [profileMenuOpen, setProfileMenuOpen] = useState(false);
  const [isInitializing, setIsInitializing] = useState(true);
  const [status, setStatus] = useState<
    "disconnected" | "connecting" | "qr" | "connected"
  >("disconnected");
  const [qrDataUrl, setQrDataUrl] = useState<string | null>(null);
  const [pairingCode, setPairingCode] = useState<string | null>(null);
  const [linkMode, setLinkMode] = useState<"qr" | "code">("qr");
  const [pairingPhone, setPairingPhone] = useState("");
  const [requestingCode, setRequestingCode] = useState(false);
  const [everConnected, setEverConnected] = useState(false);
  const [chats, setChats] = useState<WaChatItem[]>([]);
  const [activeJid, setActiveJid] = useState<string | null>(null);
  const [messages, setMessages] = useState<WaMessageItem[]>([]);
  const [searchQuery, setSearchQuery] = useState("");
  const [chatTab, setChatTab] = useState<"all" | "unread" | "archived">("all");
  const [messageText, setMessageText] = useState("");
  const [replyingTo, setReplyingTo] = useState<WaMessageItem | null>(null);
  const [forwardingMsg, setForwardingMsg] = useState<WaMessageItem | null>(null);
  const [previewImageUrl, setPreviewImageUrl] = useState<string | null>(null);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [previewError, setPreviewError] = useState(false);
  const [mediaAuditOpen, setMediaAuditOpen] = useState(false);
  const [mediaAuditLoading, setMediaAuditLoading] = useState(false);
  const [mediaRecovering, setMediaRecovering] = useState(false);
  const [mediaAudit, setMediaAudit] = useState<{
    totalHistoricalImages: number;
    alreadyStored: number;
    memoryOrUrlAccessible: number;
    recoverableFromPayload: number;
    thumbnailOnly: number;
    downloadFailed: number;
    noMetadata: number;
    remainingRecoverable: number;
  } | null>(null);
  const [msgContextMenu, setMsgContextMenu] = useState<{
    msg: WaMessageItem;
    x: number;
    y: number;
  } | null>(null);
  const [accessDenied, setAccessDenied] = useState(false);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");
  const [dragOver, setDragOver] = useState(false);
  const [confirmLogoutProfile, setConfirmLogoutProfile] = useState<{
    id: string;
    label: string;
  } | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const profileMenuRef = useRef<HTMLDivElement | null>(null);
  const messagesEndRef = useRef<HTMLDivElement | null>(null);
  const autoConnectCalledRef = useRef(false);
  const stateRequestRef = useRef<AbortController | null>(null);
  const stateRequestIdRef = useRef(0);

  const fetchState = useCallback(async (targetJid?: string | null, requestedProfile = profileId) => {
    const requestId = ++stateRequestIdRef.current;
    stateRequestRef.current?.abort();
    const controller = new AbortController();
    stateRequestRef.current = controller;
    const params = new URLSearchParams({ profileId: requestedProfile });
    if (targetJid) params.set("jid", targetJid);
    try {
      const res = await fetch(`/api/whatsapp?${params.toString()}`, {
        cache: "no-store",
        signal: controller.signal,
      });
      if (res.status === 403) {
        setAccessDenied(true);
        setIsInitializing(false);
        return;
      }
      if (!res.ok) return;
      const data = await res.json();
      // A slower response from a previous chat/account must never overwrite
      // the state of the currently selected chat.
      if (requestId !== stateRequestIdRef.current || !data?.ok) return;
      setIsInitializing(false);
      const nextStatus = data.status || "disconnected";
      setStatus(nextStatus);
      setQrDataUrl(data.qrDataUrl || null);
      if (data.pairingCode) setPairingCode(data.pairingCode);
      if (data.lastError) setError(data.lastError);
      setEverConnected(Boolean(data.everConnected));
      if (Array.isArray(data.profiles)) setProfiles(data.profiles);
      if (Array.isArray(data.chats)) setChats(data.chats);
      if (nextStatus === "disconnected" || nextStatus === "qr") {
        setActiveJid(null);
        setMessages([]);
      }
      if (targetJid && Array.isArray(data.messages)) setMessages(data.messages);
      return data.status as string;
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") return;
      throw err;
    }
  }, [profileId]);

  useEffect(() => () => stateRequestRef.current?.abort(), []);

  const triggerConnect = useCallback(async (force = false) => {
    setError("");
    const res = await fetch("/api/whatsapp", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "connect", force, profileId }),
    });
    const data = await res.json().catch(() => null);
    if (data?.ok) {
      setStatus(data.status || "connecting");
      setQrDataUrl(data.qrDataUrl || null);
    } else if (data?.error) {
      setError(data.error);
    }
  }, [profileId]);

  const addWhatsAppProfile = useCallback(async () => {
    setError("");
    const res = await fetch("/api/whatsapp", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "create_profile" }),
    });
    const data = await res.json().catch(() => null);
    if (!res.ok || !data?.ok || !data.profile?.id) {
      setError(data?.error || "Could not create WhatsApp profile");
      return;
    }
    setProfiles(Array.isArray(data.profiles) ? data.profiles : []);
    setProfileId(data.profile.id);
    setIsInitializing(true);
    setStatus("disconnected");
    setQrDataUrl(null);
    setPairingCode(null);
    setActiveJid(null);
    setMessages([]);
    setChats([]);
    setProfileMenuOpen(false);
    const connectRes = await fetch("/api/whatsapp", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "connect", profileId: data.profile.id }),
    });
    const connectData = await connectRes.json().catch(() => null);
    if (connectData?.error) setError(connectData.error);
  }, []);

  const switchWhatsAppProfile = useCallback((nextProfile: string) => {
    setProfileId(nextProfile);
    setIsInitializing(true);
    setStatus("disconnected");
    setQrDataUrl(null);
    setPairingCode(null);
    setActiveJid(null);
    setMessages([]);
    setChats([]);
    setError("");
    setProfileMenuOpen(false);
    void fetch("/api/whatsapp", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "connect", profileId: nextProfile }),
    });
  }, []);

  const logoutWhatsAppProfile = useCallback(
    async (targetProfileId: string) => {
      setProfileMenuOpen(false);
      setError("");
      try {
        const res = await fetch("/api/whatsapp", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action: "logout", profileId: targetProfileId }),
        });
        if (!res.ok) {
          const data = await res.json().catch(() => null);
          setError(data?.error || "Failed to log out WhatsApp account.");
          return;
        }
        setProfiles((prev) =>
          prev.map((p) =>
            p.id === targetProfileId
              ? {
                  ...p,
                  status: "disconnected",
                  phoneNumber: null,
                  pushName: null,
                  myAvatarUrl: null,
                  everConnected: false,
                }
              : p
          )
        );
        if (targetProfileId === profileId) {
          setStatus("disconnected");
          setQrDataUrl(null);
          setPairingCode(null);
          setActiveJid(null);
          setMessages([]);
          setChats([]);
        }
      } catch {
        setError("Failed to log out WhatsApp account.");
      }
    },
    [profileId]
  );

  useEffect(() => {
    if (!profileMenuOpen) return;
    const close = (event: MouseEvent) => {
      if (!profileMenuRef.current?.contains(event.target as Node)) {
        setProfileMenuOpen(false);
      }
    };
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, [profileMenuOpen]);

  useEffect(() => {
    const t = setTimeout(async () => {
      try {
        const currentStatus = await fetchState(null);
        if (currentStatus === "disconnected" && !autoConnectCalledRef.current) {
          autoConnectCalledRef.current = true;
          void triggerConnect();
        }
      } catch {
        setIsInitializing(false);
      }
    }, 0);
    return () => clearTimeout(t);
  }, [fetchState, triggerConnect]);

  useEffect(() => {
    const intervalMs = status === "connected" ? 3000 : 1800;
    const timer = setInterval(() => {
      void fetchState(activeJid);
    }, intervalMs);
    return () => clearInterval(timer);
  }, [status, activeJid, fetchState]);

  useEffect(() => {
    if (!msgContextMenu) return;
    const close = () => setMsgContextMenu(null);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") close();
    };
    window.addEventListener("click", close);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("click", close);
      window.removeEventListener("keydown", onKey);
    };
  }, [msgContextMenu]);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages.length, activeJid]);

  const archivedCount = useMemo(
    () => chats.filter((c) => Boolean(c.isArchived)).length,
    [chats]
  );

  const unreadChatCount = useMemo(
    () => chats.filter((c) => !c.isArchived && (c.unreadCount || 0) > 0).length,
    [chats]
  );

  const filteredChats = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return chats.filter((c) => {
      if (chatTab === "archived" && !c.isArchived) return false;
      if (chatTab === "unread" && (c.isArchived || !(c.unreadCount > 0))) return false;
      if (chatTab === "all" && c.isArchived) return false;
      if (!q) return true;
      return (
        c.name.toLowerCase().includes(q) ||
        c.jid.toLowerCase().includes(q) ||
        c.lastMessageText.toLowerCase().includes(q)
      );
    });
  }, [chats, searchQuery, chatTab]);

  const activeChat = useMemo(
    () => chats.find((c) => c.jid === activeJid) || null,
    [chats, activeJid]
  );

  const activeProfile = useMemo(
    () => profiles.find((profile) => profile.id === profileId) || null,
    [profiles, profileId]
  );

  const handleSendText = async (e?: React.FormEvent) => {
    e?.preventDefault();
    const trimmed = messageText.trim();
    if (!activeJid || !trimmed) return;
    const targetJid = activeJid;
    const quoted = replyingTo;
    const tempId = `temp-${Date.now()}`;
    const optimisticMsg: WaMessageItem = {
      id: tempId,
      jid: targetJid,
      fromMe: true,
      senderName: "You",
      text: trimmed,
      timestamp: Date.now(),
      status: 0,
      quotedText: quoted?.text,
    };
    setMessageText("");
    setReplyingTo(null);
    setError("");
    setMessages((prev) => [...prev, optimisticMsg]);
    try {
      const res = await fetch("/api/whatsapp", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "send_text",
          profileId,
          jid: targetJid,
          text: trimmed,
          quotedId: quoted?.id,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data?.ok) {
        throw new Error(data?.error || "Failed to send message");
      }
      if (Array.isArray(data.messages)) setMessages(data.messages);
      if (Array.isArray(data.chats)) setChats(data.chats);
    } catch (err) {
      setMessages((prev) => prev.filter((m) => m.id !== tempId));
      setMessageText(trimmed);
      setError(err instanceof Error ? err.message : "Failed to send");
    }
  };

  const handleSendFile = async (file: File) => {
    if (!activeJid) return;
    setSending(true);
    setError("");
    try {
      const base64 = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => {
          const r = String(reader.result || "");
          resolve(r.includes(",") ? r.split(",")[1] : r);
        };
        reader.onerror = () => reject(new Error("Failed to read file"));
        reader.readAsDataURL(file);
      });
      const res = await fetch("/api/whatsapp", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "send_media",
          profileId,
          jid: activeJid,
          base64,
          mimeType: file.type || "application/octet-stream",
          fileName: file.name,
          caption: messageText.trim() || undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data?.ok) {
        throw new Error(data?.error || "Failed to send file");
      }
      setMessageText("");
      if (Array.isArray(data.messages)) setMessages(data.messages);
      if (Array.isArray(data.chats)) setChats(data.chats);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to send file");
    } finally {
      setSending(false);
    }
  };

  const handleForwardTo = async (toJid: string) => {
    if (!forwardingMsg || !activeJid) return;
    setError("");
    const res = await fetch("/api/whatsapp", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "forward",
        profileId,
        fromJid: activeJid,
        messageId: forwardingMsg.id,
        toJid,
      }),
    });
    const data = await res.json().catch(() => null);
    setForwardingMsg(null);
    if (data?.ok) {
      setActiveJid(toJid);
      void fetchState(toJid);
    } else {
      setError(data?.error || "Forward failed");
    }
  };

  if (accessDenied) {
    return (
      <div className="h-[100dvh] w-screen bg-[#f8f8f6] flex items-center justify-center p-6">
        <div className="max-w-sm w-full bg-white rounded-3xl border border-[#e5e7e2] p-6 text-center space-y-3 shadow-sm">
          <p className="text-base font-semibold text-[#181c1a]">
            WhatsApp Access Disabled
          </p>
          <p className="text-xs text-[#5a655e]">
            Your administrator has not enabled WhatsApp access for this account.
          </p>
          <button
            type="button"
            onClick={async () => {
              setMediaAuditOpen(true);
              setMediaAuditLoading(true);
              try {
                const res = await fetch(
                  `/api/whatsapp?action=media-audit&profileId=${encodeURIComponent(profileId)}`,
                  { cache: "no-store" }
                );
                const data = await res.json().catch(() => null);
                if (res.ok && data?.audit) {
                  setMediaAudit(data.audit);
                }
              } finally {
                setMediaAuditLoading(false);
              }
            }}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-full bg-[#f2f3ef] hover:bg-[#e5e7e2] text-[#181c1a] text-[11px] sm:text-xs font-medium whitespace-nowrap cursor-pointer"
            title="Audit & recover historical WhatsApp images"
          >
            <ImageIcon className="w-3.5 h-3.5 text-[#128C7E]" />
            <span className="hidden md:inline">Media Recovery</span>
          </button>
          <Link
            href="/inbox"
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-[#2a7de1] text-white text-xs font-medium"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Back to Mail</span>
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="h-screen w-screen flex flex-col bg-[#f8f8f6] overflow-hidden">
      {/* Top Header */}
      <header className="min-h-16 px-3 sm:px-4 py-2 flex flex-wrap items-center justify-between gap-x-3 gap-y-2 bg-white border-b border-[#e5e7e2] shrink-0">
        <div className="flex min-w-0 items-center gap-2 sm:gap-3">
          <BrandLogo size="md" />
          <div className="hidden sm:block h-5 w-px bg-[#e5e7e2]" />
          <div className="flex min-w-0 items-center gap-2">
            <span className="inline-flex shrink-0 items-center gap-1.5 px-2 sm:px-2.5 py-1 rounded-full text-[11px] sm:text-xs font-semibold bg-[#25D366]/15 text-[#128C7E]">
              WhatsApp
            </span>
          </div>
        </div>

        <div className="basis-full sm:basis-auto flex items-center justify-end gap-1.5 sm:gap-2">
          <div ref={profileMenuRef} className="relative">
            <button
              type="button"
              aria-haspopup="menu"
              aria-expanded={profileMenuOpen}
              onClick={() => setProfileMenuOpen((open) => !open)}
              className="inline-flex max-w-[170px] items-center gap-1.5 rounded-full border border-[#e5e7e2] bg-white px-3 py-1.5 text-[11px] text-[#181c1a] shadow-xs sm:text-xs"
            >
              {activeProfile?.myAvatarUrl ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={activeProfile.myAvatarUrl} alt="" className="h-5 w-5 shrink-0 rounded-full object-cover" />
              ) : (
                <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[#128C7E] text-[9px] font-semibold text-white">
                  {(activeProfile?.label || "WhatsApp 1").slice(0, 1).toUpperCase()}
                </span>
              )}
              <span className="truncate">{activeProfile?.label || "WhatsApp 1"}</span>
              <ChevronDown className="h-3.5 w-3.5 shrink-0 text-[#5a655e]" />
            </button>
            <div
              className={`absolute right-0 top-full z-50 mt-2 w-[min(20rem,calc(100vw-1.5rem))] origin-top-right overflow-hidden rounded-2xl border border-[#e5e7e2] bg-white p-2 shadow-xl transition duration-150 ease-out will-change-transform ${
                profileMenuOpen
                  ? "visible translate-y-0 scale-100 opacity-100"
                  : "invisible -translate-y-1 scale-95 opacity-0 pointer-events-none"
              }`}
              aria-hidden={!profileMenuOpen}
            >
                <div className="px-3 py-2 text-[10px] font-semibold uppercase tracking-wider text-[#5a655e]">
                  WhatsApp profiles
                </div>
                <div className="max-h-64 overflow-y-auto">
                  {(profiles.length ? profiles : [{ id: "default", label: "WhatsApp 1", phoneNumber: null, pushName: null, myAvatarUrl: null, status: "disconnected" as const, everConnected: false }]).map((profile) => (
                    <div
                      key={profile.id}
                      className={`flex w-full items-center gap-1 rounded-xl pr-1.5 transition-colors ${profile.id === profileId ? "bg-[#25D366]/10" : "hover:bg-[#f8f8f6]"}`}
                    >
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => switchWhatsAppProfile(profile.id)}
                        className="flex min-w-0 flex-1 items-center gap-3 px-3 py-2 text-left cursor-pointer"
                      >
                        {profile.myAvatarUrl ? (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img src={profile.myAvatarUrl} alt="" className="h-9 w-9 shrink-0 rounded-full object-cover" />
                        ) : (
                          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#128C7E] text-xs font-semibold text-white">
                            {(profile.label || "W").slice(0, 1).toUpperCase()}
                          </span>
                        )}
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-xs font-semibold text-[#181c1a]">{profile.label}</span>
                          <span className="block truncate text-[10px] text-[#5a655e]">
                            {profile.phoneNumber ? `+${profile.phoneNumber}` : profile.status === "connected" ? "Connected" : "Not linked"}
                          </span>
                        </span>
                        {profile.id === profileId && <span className="text-xs font-semibold text-[#128C7E]">✓</span>}
                      </button>
                      {(profile.status === "connected" || profile.phoneNumber || profile.everConnected) && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setProfileMenuOpen(false);
                            setConfirmLogoutProfile({
                              id: profile.id,
                              label: profile.pushName || profile.label,
                            });
                          }}
                          title={`Log out ${profile.label}`}
                          aria-label={`Log out ${profile.label}`}
                          className="p-1.5 rounded-full text-[#5a655e] hover:bg-[#fee4e2] hover:text-[#b42318] transition-colors cursor-pointer shrink-0"
                        >
                          <LogOut className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  ))}
                </div>
                <button
                  type="button"
                  onClick={() => void addWhatsAppProfile()}
                  className="mt-2 flex w-full items-center gap-2 border-t border-[#f2f3ef] px-3 pt-3 text-left text-xs font-medium text-[#128C7E] hover:text-[#0e7266]"
                >
                  <span className="flex h-7 w-7 items-center justify-center rounded-full bg-[#25D366]/15 text-base">+</span>
                  Add another profile
                </button>
            </div>
          </div>
          <button
            type="button"
            onClick={async () => {
              setMediaAuditOpen(true);
              setMediaAuditLoading(true);
              try {
                const res = await fetch(
                  `/api/whatsapp?action=media-audit&profileId=${encodeURIComponent(profileId)}`,
                  { cache: "no-store" }
                );
                const data = await res.json().catch(() => null);
                if (res.ok && data?.audit) {
                  setMediaAudit(data.audit);
                }
              } finally {
                setMediaAuditLoading(false);
              }
            }}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-full bg-[#f2f3ef] hover:bg-[#e5e7e2] text-[#181c1a] text-[11px] sm:text-xs font-medium whitespace-nowrap cursor-pointer"
            title="Audit & recover historical WhatsApp images"
          >
            <ImageIcon className="w-3.5 h-3.5 text-[#128C7E]" />
            <span className="hidden md:inline">Media Recovery</span>
          </button>
          <Link
            href="/inbox"
            className="inline-flex items-center gap-1 px-3 sm:px-3.5 py-1.5 rounded-full bg-[#2a7de1] hover:bg-[#1e64c2] text-white text-[11px] sm:text-xs font-medium whitespace-nowrap"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span className="hidden xs:inline sm:inline">Back to Mail</span>
          </Link>
        </div>
      </header>

      {error && (
        <div className="mx-4 mt-3 px-4 py-2 rounded-xl bg-red-50 border border-red-200 text-red-700 text-xs flex items-center justify-between">
          <span>{error}</span>
          <button type="button" onClick={() => setError("")} className="cursor-pointer">
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Main Content */}
      {isInitializing ? (
        <div className="flex-1 flex items-center justify-center p-6">
          <div className="flex flex-col items-center gap-3 rounded-3xl border border-[#e5e7e2] bg-white px-10 py-12 text-center shadow-sm">
            <RefreshCw className="h-7 w-7 animate-spin text-[#128C7E]" />
            <p className="text-sm font-medium text-[#181c1a]">Loading WhatsApp…</p>
            <p className="text-xs text-[#5a655e]">Restoring your connected profile</p>
          </div>
        </div>
      ) : status !== "connected" &&
      !(status === "connecting" && (chats.length > 0 || everConnected)) ? (
        <div className="flex-1 flex items-center justify-center p-6">
          <div className="w-full max-w-md bg-white rounded-3xl border border-[#e5e7e2] shadow-sm p-8 text-center space-y-5">
            <div className="w-12 h-12 rounded-2xl bg-[#25D366]/15 text-[#128C7E] flex items-center justify-center mx-auto">
              <QrCode className="w-6 h-6" />
            </div>
            <div className="space-y-1">
              <h1 className="text-lg font-semibold text-[#181c1a]">
                Link WhatsApp to OneBox
              </h1>
              <p className="text-xs text-[#5a655e]">
                {linkMode === "qr"
                  ? "Open WhatsApp on your phone → Linked Devices → Link a Device and scan this QR code."
                  : "Open WhatsApp → Linked Devices → Link a Device → Link with phone number instead."}
              </p>
            </div>

            <div className="inline-flex p-1 rounded-full bg-[#f2f3ef] border border-[#e5e7e2] text-xs font-medium">
              <button
                type="button"
                onClick={() => {
                  setLinkMode("qr");
                  setError("");
                }}
                className={`px-4 py-1.5 rounded-full transition-colors cursor-pointer ${
                  linkMode === "qr"
                    ? "bg-white text-[#181c1a] shadow-xs"
                    : "text-[#5a655e] hover:text-[#181c1a]"
                }`}
              >
                Scan QR Code
              </button>
              <button
                type="button"
                onClick={() => {
                  setLinkMode("code");
                  setError("");
                }}
                className={`px-4 py-1.5 rounded-full transition-colors cursor-pointer ${
                  linkMode === "code"
                    ? "bg-white text-[#181c1a] shadow-xs"
                    : "text-[#5a655e] hover:text-[#181c1a]"
                }`}
              >
                Enter Pairing Code
              </button>
            </div>

            {linkMode === "qr" ? (
              <>
                <div className="flex items-center justify-center min-h-[260px] rounded-2xl bg-[#f8f8f6] border border-[#e5e7e2] p-4">
                  {qrDataUrl ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={qrDataUrl}
                      alt="WhatsApp Link QR Code"
                      className="w-60 h-60 rounded-xl bg-white p-2 shadow-xs"
                    />
                  ) : (
                    <div className="flex flex-col items-center gap-2 text-xs text-[#5a655e]">
                      <RefreshCw className="w-6 h-6 animate-spin text-[#128C7E]" />
                      <span>
                        {status === "connecting"
                          ? "Generating WhatsApp QR code..."
                          : "Waiting for WhatsApp session..."}
                      </span>
                    </div>
                  )}
                </div>

                <button
                  type="button"
                  onClick={() => void triggerConnect(true)}
                  className="inline-flex items-center gap-2 px-5 py-2 rounded-full bg-[#128C7E] hover:bg-[#0e7266] text-white text-xs font-medium cursor-pointer"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  <span>Refresh QR Code</span>
                </button>
              </>
            ) : (
              <div className="space-y-4">
                <form
                  onSubmit={async (e) => {
                    e.preventDefault();
                    setError("");
                    setPairingCode(null);
                    setRequestingCode(true);
                    try {
                      const res = await fetch("/api/whatsapp", {
                        method: "POST",
                        headers: { "Content-Type": "application/json" },
                        body: JSON.stringify({
                          action: "request_pairing_code",
                          profileId,
                          phone: pairingPhone.trim(),
                        }),
                      });
                      const data = await res.json();
                      if (!res.ok || !data?.ok) {
                        throw new Error(data?.error || "Failed to generate code");
                      }
                      if (data.pairingCode) {
                        setPairingCode(data.pairingCode);
                      } else if (data.lastError) {
                        setError(data.lastError);
                      }
                    } catch (err) {
                      setError(
                        err instanceof Error ? err.message : "Failed to generate code"
                      );
                    } finally {
                      setRequestingCode(false);
                    }
                  }}
                  className="space-y-3"
                >
                  <input
                    type="text"
                    value={pairingPhone}
                    onChange={(e) => setPairingPhone(e.target.value)}
                    placeholder="Phone with country code (e.g. 919876543210)"
                    className="w-full px-4 py-2.5 rounded-xl border border-[#e5e7e2] bg-[#f8f8f6] text-xs text-[#181c1a] focus:bg-white focus:border-[#128C7E] focus:outline-none"
                  />
                  <button
                    type="submit"
                    disabled={requestingCode || !pairingPhone.trim()}
                    className="w-full inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-full bg-[#128C7E] hover:bg-[#0e7266] disabled:opacity-50 text-white text-xs font-medium cursor-pointer"
                  >
                    {requestingCode ? "Generating Code..." : "Generate 8-Digit Pairing Code"}
                  </button>
                </form>

                {pairingCode && (
                  <div className="p-4 rounded-2xl bg-[#25D366]/10 border border-[#25D366]/30 space-y-1.5">
                    <p className="text-[11px] font-medium text-[#128C7E]">
                      Enter this code in WhatsApp → Linked Devices:
                    </p>
                    <p className="text-2xl font-mono font-bold tracking-widest text-[#181c1a] select-all">
                      {pairingCode.length === 8
                        ? `${pairingCode.slice(0, 4)}-${pairingCode.slice(4)}`
                        : pairingCode}
                    </p>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      ) : (
        <div className="flex-1 flex min-h-0 p-2 sm:p-3 gap-3">
          {/* Left Pane: Chats List */}
          <aside
            className={`${
              activeJid ? "hidden md:flex" : "flex"
            } w-full md:w-80 lg:w-96 bg-white rounded-3xl border border-[#e5e7e2] flex-col min-h-0 shrink-0 overflow-hidden`}
          >
            <div className="p-3 border-b border-[#f2f3ef] space-y-2.5">
              <div className="flex items-center gap-2">
                <h2 className="text-sm font-semibold text-[#181c1a]">
                  Chats ({chats.length})
                </h2>
              </div>

              <div className="flex items-center gap-2 px-3 py-1.5 rounded-full bg-[#f8f8f6] border border-[#e5e7e2]">
                <Search className="w-3.5 h-3.5 text-[#5a655e]" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search chats..."
                  className="w-full bg-transparent text-xs text-[#181c1a] focus:outline-none"
                />
              </div>

              <div className="flex items-center gap-1.5 text-[11px] font-medium">
                <button
                  type="button"
                  onClick={() => setChatTab("all")}
                  className={`px-3 py-1 rounded-full transition-colors cursor-pointer ${
                    chatTab === "all"
                      ? "bg-[#25D366]/15 text-[#128C7E]"
                      : "bg-[#f2f3ef] text-[#5a655e] hover:text-[#181c1a]"
                  }`}
                >
                  All
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setChatTab("unread");
                    void fetch("/api/whatsapp", {
                      method: "POST",
                      headers: { "Content-Type": "application/json" },
                      body: JSON.stringify({ action: "sync_read", profileId }),
                    })
                      .then(() => fetchState(activeJid))
                      .catch(() => null);
                  }}
                  className={`px-3 py-1 rounded-full transition-colors cursor-pointer ${
                    chatTab === "unread"
                      ? "bg-[#25D366]/15 text-[#128C7E]"
                      : "bg-[#f2f3ef] text-[#5a655e] hover:text-[#181c1a]"
                  }`}
                >
                  Unread{unreadChatCount > 0 ? ` ${unreadChatCount}` : ""}
                </button>
                <button
                  type="button"
                  onClick={() => setChatTab("archived")}
                  className={`inline-flex items-center gap-1 px-3 py-1 rounded-full transition-colors cursor-pointer ${
                    chatTab === "archived"
                      ? "bg-[#25D366]/15 text-[#128C7E]"
                      : "bg-[#f2f3ef] text-[#5a655e] hover:text-[#181c1a]"
                  }`}
                >
                  <Archive className="w-3 h-3" />
                  <span>Archived{archivedCount > 0 ? ` (${archivedCount})` : ""}</span>
                </button>
              </div>
            </div>

            <div className="flex-1 overflow-y-auto divide-y divide-[#f2f3ef]">
              {filteredChats.length === 0 ? (
                <div className="p-6 text-center text-xs text-[#5a655e] space-y-2.5">
                  <p>
                    No chats synced yet. New messages will appear here automatically, or click below to re-sync full chat history.
                  </p>
                  <button
                    type="button"
                    onClick={async () => {
                      await fetch("/api/whatsapp", {
                        method: "POST",
                        headers: { "Content-Type": "application/json" },
                        body: JSON.stringify({ action: "logout", profileId }),
                      });
                      setActiveJid(null);
                      setMessages([]);
                      setChats([]);
                      void triggerConnect();
                    }}
                    className="px-3.5 py-1.5 rounded-full bg-[#128C7E] text-white text-[11px] font-medium cursor-pointer"
                  >
                    Re-sync Full Chat History
                  </button>
                </div>
              ) : (
                filteredChats.map((chat) => {
                  const isActive = chat.jid === activeJid;
                  return (
                    <div
                      key={chat.jid}
                      style={{ contentVisibility: "auto", containIntrinsicSize: "72px" }}
                      onClick={() => {
                        setActiveJid(chat.jid);
                        setReplyingTo(null);
                        void fetchState(chat.jid);
                      }}
                      className={`group w-full px-3.5 py-3 flex items-center gap-3 text-left transition-colors cursor-pointer ${
                        isActive ? "bg-[#25D366]/10" : "hover:bg-[#f8f8f6]"
                      }`}
                    >
                      {chat.avatarUrl ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          src={chat.avatarUrl}
                          alt={chat.name}
                          className="w-10 h-10 rounded-full object-cover shrink-0 border border-[#e5e7e2]"
                        />
                      ) : (
                        <div className="w-10 h-10 rounded-full bg-[#128C7E] text-white flex items-center justify-center text-xs font-semibold shrink-0">
                          {chat.name.slice(0, 2).toUpperCase()}
                        </div>
                      )}
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-semibold text-[#181c1a] truncate">
                            {chat.name}
                          </span>
                          <div className="flex items-center gap-1.5 shrink-0">
                            {chat.lastMessageAt > 0 && (
                              <span
                                className={`text-[10px] ${
                                  chat.unreadCount > 0
                                    ? "text-[#1fa855] font-semibold"
                                    : "text-[#5a655e]"
                                }`}
                              >
                                {new Date(chat.lastMessageAt).toLocaleTimeString([], {
                                  hour: "2-digit",
                                  minute: "2-digit",
                                })}
                              </span>
                            )}
                            {chat.unreadCount > 0 && (
                              <span className="min-w-[18px] h-[18px] px-1 rounded-full bg-[#25D366] text-white text-[10px] font-bold flex items-center justify-center">
                                {chat.unreadCount > 99 ? "99+" : chat.unreadCount}
                              </span>
                            )}
                            <button
                              type="button"
                              title={chat.isArchived ? "Unarchive chat" : "Archive chat"}
                              onClick={async (e) => {
                                e.stopPropagation();
                                await fetch("/api/whatsapp", {
                                  method: "POST",
                                  headers: { "Content-Type": "application/json" },
                                  body: JSON.stringify({
                                    action: "archive_chat",
                                    profileId,
                                    jid: chat.jid,
                                    archive: !chat.isArchived,
                                  }),
                                });
                                void fetchState(activeJid);
                              }}
                              className="p-1 rounded-full text-[#5a655e] opacity-0 group-hover:opacity-100 hover:bg-[#e5e7e2] transition-opacity cursor-pointer"
                            >
                              {chat.isArchived ? (
                                <ArchiveRestore className="w-3 h-3" />
                              ) : (
                                <Archive className="w-3 h-3" />
                              )}
                            </button>
                            <button
                              type="button"
                              title={chat.isPinned ? "Unpin chat" : "Pin chat"}
                              onClick={async (e) => {
                                e.stopPropagation();
                                await fetch("/api/whatsapp", {
                                  method: "POST",
                                  headers: { "Content-Type": "application/json" },
                                  body: JSON.stringify({
                                    action: "pin_chat",
                                    profileId,
                                    jid: chat.jid,
                                    pin: !chat.isPinned,
                                  }),
                                });
                                void fetchState(activeJid);
                              }}
                              className={`p-1 rounded-full transition-opacity cursor-pointer ${
                                chat.isPinned
                                  ? "text-[#128C7E] opacity-100"
                                  : "text-[#5a655e] opacity-0 group-hover:opacity-100 hover:bg-[#e5e7e2]"
                              }`}
                            >
                              <Pin
                                className={`w-3 h-3 ${
                                  chat.isPinned ? "fill-[#128C7E]" : ""
                                }`}
                              />
                            </button>
                          </div>
                        </div>
                        <p className="text-[11px] text-[#5a655e] truncate mt-0.5">
                          {chat.lastMessageText || "Tap to view messages"}
                        </p>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </aside>

          {/* Right Pane: Conversation */}
          <section
            onDragOver={(e) => {
              e.preventDefault();
              setDragOver(true);
            }}
            onDragLeave={() => setDragOver(false)}
            onDrop={(e) => {
              e.preventDefault();
              setDragOver(false);
              const file = e.dataTransfer.files?.[0];
              if (file && activeJid) {
                void handleSendFile(file);
              }
            }}
            className={`${
              activeJid ? "flex" : "hidden md:flex"
            } flex-1 bg-white rounded-3xl border flex-col min-w-0 min-h-0 overflow-hidden ${
              dragOver ? "border-[#128C7E] ring-2 ring-[#128C7E]/20" : "border-[#e5e7e2]"
            }`}
          >
            {!activeChat ? (
              <div className="flex-1 flex flex-col items-center justify-center text-center p-8 text-[#5a655e]">
                <Smartphone className="w-10 h-10 text-[#128C7E] mb-3" />
                <p className="text-sm font-semibold text-[#181c1a]">
                  Select a WhatsApp chat
                </p>
                <p className="text-xs mt-1">
                  Read messages, share images &amp; files, reply, and forward right from OneBox.
                </p>
              </div>
            ) : (
              <>
                <div className="px-3 sm:px-5 py-3 border-b border-[#f2f3ef] flex items-center gap-2.5 sm:gap-3">
                  <button
                    type="button"
                    onClick={() => setActiveJid(null)}
                    aria-label="Back to chats"
                    className="md:hidden p-1.5 -ml-1 rounded-full hover:bg-[#f2f3ef] text-[#5a655e] cursor-pointer"
                  >
                    <ArrowLeft className="w-4 h-4" />
                  </button>
                  {activeChat.avatarUrl ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={activeChat.avatarUrl}
                      alt={activeChat.name}
                      className="w-9 h-9 rounded-full object-cover shrink-0 border border-[#e5e7e2]"
                    />
                  ) : (
                    <div className="w-9 h-9 rounded-full bg-[#128C7E] text-white flex items-center justify-center text-xs font-semibold shrink-0">
                      {activeChat.name.slice(0, 2).toUpperCase()}
                    </div>
                  )}
                  <div>
                    <h3 className="text-sm font-semibold text-[#181c1a]">
                      {activeChat.name}
                    </h3>
                    <p className="text-[11px] text-[#5a655e]">
                      {activeChat.phone || activeChat.jid.split("@")[0]}
                    </p>
                  </div>
                </div>

                {/* Messages */}
                <div className="flex-1 overflow-y-auto p-4 space-y-2.5 bg-[#efeae2]">
                  {messages.map((msg) => {
                    const mediaUrl = msg.hasMedia
                      ? `/api/whatsapp?profileId=${encodeURIComponent(profileId)}&downloadJid=${encodeURIComponent(
                          msg.jid
                        )}&messageId=${encodeURIComponent(msg.id)}`
                      : null;
                    return (
                      <div
                        key={msg.id}
                        className={`group flex ${
                          msg.fromMe ? "justify-end" : "justify-start"
                        }`}
                      >
                        <div
                          onContextMenu={(e) => {
                            e.preventDefault();
                            e.stopPropagation();
                            setMsgContextMenu({
                              msg,
                              x: Math.min(e.clientX, window.innerWidth - 220),
                              y: Math.min(e.clientY, window.innerHeight - 210),
                            });
                          }}
                          className={`relative max-w-[85%] sm:max-w-[75%] rounded-2xl px-3.5 py-2 text-xs shadow-xs ${
                            msg.fromMe
                              ? "bg-[#d9fdd3] text-[#181c1a]"
                              : "bg-white text-[#181c1a] border border-[#e5e7e2]"
                          }`}
                        >
                          {activeChat.isGroup && !msg.fromMe && (
                            <p className="mb-1 text-[11px] font-semibold text-[#128C7E]">
                              {msg.senderName || "WhatsApp User"}
                            </p>
                          )}
                          {msg.quotedText && (
                            <div className="mb-1.5 px-2.5 py-1 rounded-lg bg-black/5 border-l-2 border-[#128C7E] text-[11px] text-[#5a655e] truncate">
                              {msg.quotedText}
                            </div>
                          )}

                          {msg.mediaType === "image" && (msg.thumbnailDataUrl || mediaUrl) && (
                            <button
                              type="button"
                              onClick={() => {
                                if (!mediaUrl) return;
                                setPreviewLoading(true);
                                setPreviewError(false);
                                setPreviewImageUrl(mediaUrl);
                              }}
                              className="block rounded-xl overflow-hidden mb-1.5 cursor-zoom-in focus:outline-none"
                            >
                              {/* eslint-disable-next-line @next/next/no-img-element */}
                              <img
                                src={msg.thumbnailDataUrl || mediaUrl || ""}
                                alt="WhatsApp image"
                                loading="lazy"
                                decoding="async"
                                onError={(e) => {
                                  if (
                                    msg.thumbnailDataUrl &&
                                    e.currentTarget.src !== msg.thumbnailDataUrl
                                  ) {
                                    e.currentTarget.src = msg.thumbnailDataUrl;
                                  } else {
                                    e.currentTarget.style.display = "none";
                                  }
                                }}
                                className="max-w-[260px] max-h-[260px] w-auto h-auto rounded-xl object-contain"
                              />
                            </button>
                          )}

                          {msg.mediaType === "video" && mediaUrl && (
                            <video
                              controls
                              src={mediaUrl}
                              className="max-w-[280px] max-h-[260px] rounded-xl mb-1.5 bg-black"
                            />
                          )}

                          {msg.mediaType === "audio" && mediaUrl && (
                            <audio
                              controls
                              src={mediaUrl}
                              className="max-w-[250px] mb-1.5"
                            />
                          )}

                          {msg.mediaType === "document" && mediaUrl && (
                            <a
                              href={mediaUrl}
                              download={msg.fileName || "file"}
                              className="flex items-center gap-2 px-2.5 py-2 rounded-xl bg-black/5 hover:bg-black/10 mb-1.5 text-xs font-medium"
                            >
                              <FileText className="w-4 h-4 text-[#2a7de1] shrink-0" />
                              <span className="truncate max-w-[180px]">
                                {msg.fileName || "Download file"}
                              </span>
                              <Download className="w-3.5 h-3.5 shrink-0" />
                            </a>
                          )}

                          {msg.text && (
                            <p className="whitespace-pre-wrap break-words leading-relaxed">
                              {renderWhatsAppText(msg.text)}
                            </p>
                          )}

                          {msg.reactions && msg.reactions.length > 0 && (
                            <div className="flex flex-wrap gap-1 mt-1">
                              {msg.reactions.map((emoji, idx) => (
                                <span
                                  key={`${msg.id}-r-${idx}`}
                                  className="px-1.5 py-0.5 rounded-full bg-white/90 border border-[#e5e7e2] text-[11px] shadow-2xs"
                                >
                                  {emoji}
                                </span>
                              ))}
                            </div>
                          )}

                          <div className="flex items-center justify-end gap-1.5 mt-1">
                            <span className="text-[10px] text-[#5a655e]">
                              {new Date(msg.timestamp).toLocaleTimeString([], {
                                hour: "2-digit",
                                minute: "2-digit",
                              })}
                            </span>
                            {msg.fromMe && (
                              <span
                                title={
                                  (msg.status ?? 1) >= 4
                                    ? "Read"
                                    : (msg.status ?? 1) === 3
                                    ? "Delivered"
                                    : (msg.status ?? 1) >= 1
                                    ? "Sent"
                                    : "Sending"
                                }
                                className={`text-[11px] font-bold leading-none ${
                                  (msg.status ?? 1) >= 4
                                    ? "text-[#53bdeb]"
                                    : "text-[#667781]"
                                }`}
                              >
                                {(msg.status ?? 1) >= 3
                                  ? "✓✓"
                                  : (msg.status ?? 1) === 0
                                  ? "◷"
                                  : "✓"}
                              </span>
                            )}
                          </div>
                        </div>
                      </div>
                    );
                  })}
                  <div ref={messagesEndRef} />
                </div>

                {/* Reply Banner */}
                {replyingTo && (
                  <div className="px-4 py-2 bg-[#f2f3ef] border-t border-[#e5e7e2] flex items-center justify-between text-xs">
                    <div className="min-w-0">
                      <span className="font-semibold text-[#128C7E]">
                        Replying to {replyingTo.fromMe ? "yourself" : replyingTo.senderName}:
                      </span>{" "}
                      <span className="text-[#5a655e] truncate">{replyingTo.text}</span>
                    </div>
                    <button
                      type="button"
                      onClick={() => setReplyingTo(null)}
                      className="text-[#5a655e] hover:text-[#181c1a] cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                )}

                {/* Input Bar */}
                <form
                  onSubmit={handleSendText}
                  className="p-3 border-t border-[#e5e7e2] flex items-center gap-2 bg-white"
                >
                  <input
                    ref={fileInputRef}
                    type="file"
                    className="hidden"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (f) void handleSendFile(f);
                      e.target.value = "";
                    }}
                  />
                  <button
                    type="button"
                    title="Attach image or file"
                    onClick={() => fileInputRef.current?.click()}
                    className="p-2 rounded-full hover:bg-[#f2f3ef] text-[#5a655e] cursor-pointer"
                  >
                    <Paperclip className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    title="Send image"
                    onClick={() => fileInputRef.current?.click()}
                    className="p-2 rounded-full hover:bg-[#f2f3ef] text-[#5a655e] cursor-pointer"
                  >
                    <ImageIcon className="w-4 h-4" />
                  </button>
                  <input
                    type="text"
                    value={messageText}
                    onChange={(e) => setMessageText(e.target.value)}
                    placeholder="Type a message or drop a file/image..."
                    className="flex-1 px-4 py-2 rounded-full bg-[#f8f8f6] border border-[#e5e7e2] text-xs text-[#181c1a] focus:outline-none focus:border-[#128C7E]"
                  />
                  <button
                    type="submit"
                    disabled={sending || !messageText.trim()}
                    className="p-2.5 rounded-full bg-[#128C7E] hover:bg-[#0e7266] disabled:opacity-40 text-white cursor-pointer"
                  >
                    <Send className="w-4 h-4" />
                  </button>
                </form>
              </>
            )}
          </section>
        </div>
      )}

      {/* Historical Media Audit & Recovery Modal */}
      {mediaAuditOpen && (
        <div
          onClick={() => setMediaAuditOpen(false)}
          className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md rounded-2xl bg-white border border-[#e5e7e2] shadow-2xl p-5 space-y-4"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-[#181c1a]">
                Historical WhatsApp Image Audit
              </h3>
              <button
                type="button"
                onClick={() => setMediaAuditOpen(false)}
                className="p-1 text-[#5a655e] hover:text-[#181c1a] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            {mediaAuditLoading ? (
              <div className="flex items-center justify-center py-6 gap-2 text-xs text-[#5a655e]">
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>Scanning historical images...</span>
              </div>
            ) : mediaAudit ? (
              <div className="grid grid-cols-2 gap-2 text-xs">
                <div className="rounded-xl bg-[#f8f8f6] p-2.5 border border-[#e5e7e2]">
                  <p className="text-[#5a655e]">Total Images</p>
                  <p className="text-base font-semibold text-[#181c1a]">{mediaAudit.totalHistoricalImages}</p>
                </div>
                <div className="rounded-xl bg-emerald-50 p-2.5 border border-emerald-200">
                  <p className="text-emerald-700">Already Stored</p>
                  <p className="text-base font-semibold text-emerald-900">{mediaAudit.alreadyStored}</p>
                </div>
                <div className="rounded-xl bg-blue-50 p-2.5 border border-blue-200">
                  <p className="text-blue-700">Recoverable</p>
                  <p className="text-base font-semibold text-blue-900">
                    {mediaAudit.memoryOrUrlAccessible + mediaAudit.recoverableFromPayload}
                  </p>
                </div>
                <div className="rounded-xl bg-amber-50 p-2.5 border border-amber-200">
                  <p className="text-amber-700">Thumbnail Only</p>
                  <p className="text-base font-semibold text-amber-900">{mediaAudit.thumbnailOnly}</p>
                </div>
                <div className="rounded-xl bg-red-50 p-2.5 border border-red-200">
                  <p className="text-red-700">Failed</p>
                  <p className="text-base font-semibold text-red-900">{mediaAudit.downloadFailed}</p>
                </div>
                <div className="rounded-xl bg-[#f2f3ef] p-2.5 border border-[#e5e7e2]">
                  <p className="text-[#5a655e]">Missing Metadata</p>
                  <p className="text-base font-semibold text-[#181c1a]">{mediaAudit.noMetadata}</p>
                </div>
              </div>
            ) : (
              <p className="text-xs text-[#5a655e]">Could not load audit statistics.</p>
            )}
            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setMediaAuditOpen(false)}
                className="px-3 py-1.5 rounded-lg border border-[#e5e7e2] text-xs font-medium text-[#5a655e] hover:bg-[#f8f8f6] cursor-pointer"
              >
                Close
              </button>
              <button
                type="button"
                disabled={mediaRecovering || !mediaAudit || mediaAudit.remainingRecoverable === 0}
                onClick={async () => {
                  if (mediaRecovering) return;
                  setMediaRecovering(true);
                  try {
                    const res = await fetch("/api/whatsapp", {
                      method: "POST",
                      headers: { "Content-Type": "application/json" },
                      body: JSON.stringify({ action: "recover-media", profileId }),
                    });
                    const data = await res.json().catch(() => null);
                    if (res.ok && data?.audit) {
                      setMediaAudit(data.audit);
                      void fetchState(activeJid);
                    }
                  } finally {
                    setMediaRecovering(false);
                  }
                }}
                className="px-3.5 py-1.5 rounded-lg bg-[#128C7E] hover:bg-[#0e7266] disabled:opacity-50 text-white text-xs font-medium cursor-pointer"
              >
                {mediaRecovering ? "Recovering..." : "Start Batch Recovery"}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Fullscreen Image Lightbox Preview */}
      {previewImageUrl && (
        <div
          onClick={() => {
            setPreviewImageUrl(null);
            setPreviewLoading(false);
            setPreviewError(false);
          }}
          className="fixed inset-0 z-50 bg-black/85 flex items-center justify-center p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="relative max-w-4xl max-h-[90vh] flex flex-col items-center gap-3"
          >
            <div className="flex items-center gap-2 self-end">
              {!previewError && (
                <a
                  href={previewImageUrl}
                  download="whatsapp-image.jpg"
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-white/15 hover:bg-white/25 text-white text-xs font-medium"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Download</span>
                </a>
              )}
              <button
                type="button"
                onClick={() => {
                  setPreviewImageUrl(null);
                  setPreviewLoading(false);
                  setPreviewError(false);
                }}
                className="p-2 rounded-full bg-white/15 hover:bg-white/25 text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            {previewLoading && !previewError && (
              <div className="flex flex-col items-center gap-2 text-white/90 text-xs py-12">
                <Loader2 className="w-7 h-7 animate-spin" />
                <span>Loading original image...</span>
              </div>
            )}
            {previewError ? (
              <div className="max-w-sm rounded-2xl bg-[#181c1a] border border-white/15 px-5 py-4 text-center text-white space-y-3 shadow-2xl">
                <p className="text-sm font-medium">Original image unavailable</p>
                <p className="text-xs text-white/70">
                  WhatsApp did not return the full-resolution media for this message. Only the chat preview thumbnail is available.
                </p>
                <button
                  type="button"
                  onClick={() => {
                    setPreviewError(false);
                    setPreviewLoading(true);
                    const base = previewImageUrl.split("&_retry=")[0];
                    setPreviewImageUrl(`${base}&_retry=${Date.now()}`);
                  }}
                  className="px-3.5 py-1.5 rounded-lg bg-[#128C7E] hover:bg-[#0e7266] text-xs font-medium cursor-pointer"
                >
                  Retry
                </button>
              </div>
            ) : (
              /* eslint-disable-next-line @next/next/no-img-element */
              <img
                src={previewImageUrl}
                alt="WhatsApp full preview"
                onLoad={() => {
                  setPreviewLoading(false);
                  setPreviewError(false);
                }}
                onError={() => {
                  setPreviewLoading(false);
                  setPreviewError(true);
                }}
                className={`max-w-full max-h-[82vh] w-auto h-auto rounded-2xl object-contain shadow-2xl ${
                  previewLoading ? "hidden" : "block"
                }`}
              />
            )}
          </div>
        </div>
      )}

      {/* Right-Click Message Context Menu */}
      {msgContextMenu && (
        <div
          style={{ top: msgContextMenu.y, left: msgContextMenu.x }}
          onClick={(e) => e.stopPropagation()}
          className="fixed z-50 w-52 bg-white rounded-2xl shadow-2xl border border-[#e5e7e2] py-1.5 text-xs text-[#181c1a]"
        >
          <div className="px-2.5 py-1.5 flex items-center justify-between border-b border-[#f2f3ef]">
            {["👍", "❤️", "😂", "😮", "😢", "🙏"].map((emoji) => (
              <button
                key={emoji}
                type="button"
                onClick={async () => {
                  const target = msgContextMenu.msg;
                  setMsgContextMenu(null);
                  await fetch("/api/whatsapp", {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({
                      action: "react",
                      profileId,
                      jid: target.jid,
                      messageId: target.id,
                      emoji,
                    }),
                  });
                  void fetchState(target.jid);
                }}
                className="p-1 text-base rounded-full hover:bg-[#f2f3ef] transition-transform hover:scale-110 cursor-pointer"
              >
                {emoji}
              </button>
            ))}
          </div>
          <button
            type="button"
            onClick={() => {
              setReplyingTo(msgContextMenu.msg);
              setMsgContextMenu(null);
            }}
            className="w-full px-3.5 py-2 flex items-center gap-2.5 hover:bg-[#f2f3ef] text-left cursor-pointer"
          >
            <Reply className="w-3.5 h-3.5 text-[#128C7E]" />
            <span>Reply</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setForwardingMsg(msgContextMenu.msg);
              setMsgContextMenu(null);
            }}
            className="w-full px-3.5 py-2 flex items-center gap-2.5 hover:bg-[#f2f3ef] text-left cursor-pointer"
          >
            <Forward className="w-3.5 h-3.5 text-[#128C7E]" />
            <span>Forward</span>
          </button>
          {msgContextMenu.msg.text && (
            <button
              type="button"
              onClick={() => {
                void navigator.clipboard?.writeText(msgContextMenu.msg.text);
                setMsgContextMenu(null);
              }}
              className="w-full px-3.5 py-2 flex items-center gap-2.5 hover:bg-[#f2f3ef] text-left cursor-pointer"
            >
              <FileText className="w-3.5 h-3.5 text-[#5a655e]" />
              <span>Copy text</span>
            </button>
          )}
        </div>
      )}

      {/* Forward Modal */}
      {forwardingMsg && (
        <div className="fixed inset-0 z-50 bg-black/35 flex items-center justify-center p-4">
          <div className="w-full max-w-sm bg-white rounded-3xl border border-[#e5e7e2] shadow-xl p-5 space-y-3">
            <div className="flex items-center justify-between">
              <h4 className="text-sm font-semibold text-[#181c1a]">
                Forward message to...
              </h4>
              <button
                type="button"
                onClick={() => setForwardingMsg(null)}
                className="p-1 rounded-full hover:bg-[#f2f3ef] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="max-h-64 overflow-y-auto divide-y divide-[#f2f3ef]">
              {chats.map((c) => (
                <button
                  key={c.jid}
                  type="button"
                  onClick={() => void handleForwardTo(c.jid)}
                  className="w-full py-2.5 px-2 text-left text-xs hover:bg-[#f8f8f6] rounded-xl flex items-center justify-between cursor-pointer"
                >
                  <span className="font-medium text-[#181c1a] truncate">
                    {c.name}
                  </span>
                  <Forward className="w-3.5 h-3.5 text-[#128C7E] shrink-0" />
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      {confirmLogoutProfile && (
        <div
          className="fixed inset-0 z-50 bg-black/45 flex items-center justify-center p-4"
          onClick={() => setConfirmLogoutProfile(null)}
        >
          <div
            className="w-full max-w-sm bg-white rounded-3xl border border-[#e5e7e2] shadow-2xl p-6 space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-2xl bg-[#fee4e2] text-[#b42318] flex items-center justify-center shrink-0">
                <LogOut className="w-5 h-5" />
              </div>
              <div className="space-y-1">
                <h4 className="text-sm font-semibold text-[#181c1a]">
                  Log out WhatsApp ({confirmLogoutProfile.label})?
                </h4>
                <p className="text-xs text-[#5a655e] leading-relaxed">
                  This will unlink this WhatsApp profile from OneBox. You can link it again anytime with QR or pairing code.
                </p>
              </div>
            </div>
            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setConfirmLogoutProfile(null)}
                className="px-4 py-2 rounded-full text-xs font-medium text-[#5a655e] hover:bg-[#f2f3ef] cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  const targetId = confirmLogoutProfile.id;
                  setConfirmLogoutProfile(null);
                  void logoutWhatsAppProfile(targetId);
                }}
                className="px-5 py-2 rounded-full bg-[#b42318] hover:bg-[#912018] text-white text-xs font-semibold cursor-pointer"
              >
                Log Out
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
