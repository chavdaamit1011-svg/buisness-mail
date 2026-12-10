"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import TopBar from "./TopBar";
import Sidebar from "./Sidebar";
import EmailList from "./EmailList";
import EmailDetail from "./EmailDetail";
import ComposeModal, { OutgoingAttachment } from "./ComposeModal";
import SmtpSettingsModal from "./SmtpSettingsModal";
import { pageVariants } from "../../lib/motion";
import {
  BusinessLabel,
  CategoryTab,
  EMPTY_SMTP_CONFIG,
  EmailMessage,
  FolderId,
  SmtpConfig,
} from "../types/mail";

interface ImapApiMessage {
  uid: number;
  subject: string;
  fromName: string;
  from: string;
  to: string;
  date: string;
  seen: boolean;
  flagged: boolean;
  snippet: string;
  body: string;
}

function normalizeThreadSubject(subject: string): string {
  return (
    subject
      .replace(/^(?:re|fwd|fw):\s*/gi, "")
      .trim()
      .toLowerCase() || "(no subject)"
  );
}

function mapImapMessages(
  messages: ImapApiMessage[],
  folder: FolderId
): EmailMessage[] {
  const mappedFolder: FolderId = folder === "starred" ? "inbox" : folder;
  return messages.map((m) => {
    const parsedTime = m.date ? new Date(m.date).getTime() : 0;
    return {
      id: `imap-${mappedFolder}-${m.uid}`,
      senderName: m.fromName || m.from || "Unknown",
      senderEmail: m.from,
      recipientEmail: m.to,
      subject: m.subject,
      snippet: m.snippet,
      body: m.body,
      timestamp: m.date
        ? new Date(m.date).toLocaleString([], {
            month: "short",
            day: "numeric",
            hour: "2-digit",
            minute: "2-digit",
          })
        : "",
      dateMs: Number.isNaN(parsedTime) ? 0 : parsedTime,
      folder: mappedFolder,
      category: "primary",
      isRead: m.seen,
      isStarred: folder === "starred" ? true : m.flagged,
      isImportant: false,
      labels: [],
    };
  });
}

export default function MailWorkspace({
  initialFolder = "inbox",
}: {
  initialFolder?: FolderId;
}) {
  const [mounted, setMounted] = useState(false);
  const [emails, setEmails] = useState<EmailMessage[]>([]);

  useEffect(() => {
    const id = setTimeout(() => setMounted(true), 0);
    return () => clearTimeout(id);
  }, []);
  const [labels] = useState<BusinessLabel[]>([]);
  const [loadedFolders, setLoadedFolders] = useState<Record<string, boolean>>({});
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [activeFolder, setActiveFolder] = useState<FolderId>(initialFolder);
  const [activeCategory, setActiveCategory] = useState<CategoryTab>("primary");
  const [activeLabel, setActiveLabel] = useState<string | null>(null);

  const [searchQuery, setSearchQuery] = useState("");
  const [onlyUnread, setOnlyUnread] = useState(false);
  const [onlyAttachments, setOnlyAttachments] = useState(false);

  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [activeEmailId, setActiveEmailId] = useState<string | null>(null);
  const [splitPane, setSplitPane] = useState(false);

  const [composeOpen, setComposeOpen] = useState(false);
  const [composeDraft, setComposeDraft] = useState<{
    to?: string;
    subject?: string;
    body?: string;
  }>({});

  const [smtpConfig, setSmtpConfig] = useState<SmtpConfig>(EMPTY_SMTP_CONFIG);
  const [smtpModalOpen, setSmtpModalOpen] = useState(false);
  const [loggedInEmail, setLoggedInEmail] = useState<string | null>(null);
  const [authLoading, setAuthLoading] = useState(true);
  const [isSyncing, setIsSyncing] = useState(false);
  const [toast, setToast] = useState<string | null>(null);

  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const syncingRef = useRef(false);

  const showToast = (msg: string) => {
    setToast(msg);
  };

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 4500);
    return () => clearTimeout(t);
  }, [toast]);

  const loadHealthAndInbox = useCallback(
    async (folder: FolderId = "inbox", showSyncToast = false) => {
      if (syncingRef.current) return;
      syncingRef.current = true;
      setIsSyncing(true);
      try {
        const [sessionRes, healthRes, inboxRes] = await Promise.all([
          fetch("/api/auth/session"),
          fetch("/api/health"),
          fetch(`/api/mail/inbox?folder=${encodeURIComponent(folder)}`),
        ]);

        if (sessionRes.ok) {
          const s = await sessionRes.json();
          setLoggedInEmail(s?.authenticated ? s.user?.email || null : null);
        }
        setAuthLoading(false);

        if (healthRes.ok) {
          const h = await healthRes.json();
          if (h?.services) {
            setSmtpConfig((prev) => ({
              ...prev,
              host: h.services.smtpHost || prev.host,
              port: h.services.smtpPort || prev.port,
              connected: h.services.smtpHost !== "localhost" || prev.connected,
            }));
          }
        }

        if (inboxRes.ok) {
          const data = await inboxRes.json();
          if (data?.account) {
            setLoggedInEmail((prev) => prev || data.account);
            setSmtpConfig((prev) => ({
              ...prev,
              username: data.account,
              senderDomain: data.account.split("@")[1] || prev.senderDomain,
              connected: true,
            }));
          }
          if (Array.isArray(data?.messages)) {
            const mapped = mapImapMessages(data.messages, folder);
            setEmails((prev) => {
              if (folder === "starred") {
                const byId = new Map(prev.map((e) => [e.id, e]));
                for (const item of mapped) byId.set(item.id, item);
                return Array.from(byId.values());
              }
              const otherFolders = prev.filter((e) => e.folder !== folder);
              return [...mapped, ...otherFolders];
            });
            if (folder === "inbox" && data?.account) {
              fetch("/api/mail/inbox?folder=sent")
                .then((r) => (r.ok ? r.json() : null))
                .then((sentData) => {
                  if (Array.isArray(sentData?.messages)) {
                    const sentMapped = mapImapMessages(sentData.messages, "sent");
                    setEmails((prev) => [
                      ...prev.filter((e) => e.folder !== "sent"),
                      ...sentMapped,
                    ]);
                  }
                })
                .catch(() => null);
            }
            if (showSyncToast) {
              showToast(`Synced ${mapped.length} message(s) from ${folder}`);
            }
          }
        } else {
          const err = await inboxRes.json().catch(() => ({}));
          if (showSyncToast) {
            showToast(err.error || "Failed to sync IMAP folder");
          }
        }
      } catch {
        if (showSyncToast) showToast("Network error while syncing inbox");
      } finally {
        syncingRef.current = false;
        setAuthLoading(false);
        setIsSyncing(false);
        setLoadedFolders((prev) => ({ ...prev, [folder]: true }));
      }
    },
    []
  );

  useEffect(() => {
    const timer = setTimeout(() => {
      void loadHealthAndInbox(activeFolder, false);
    }, 0);
    return () => clearTimeout(timer);
  }, [activeFolder, loadHealthAndInbox]);

  // Live background auto-sync every 15s + on tab focus/visibility change
  useEffect(() => {
    if (!loggedInEmail) return;

    const syncIfVisible = () => {
      if (document.visibilityState === "visible") {
        void loadHealthAndInbox(activeFolder, false);
      }
    };

    const intervalId = setInterval(syncIfVisible, 15000);
    window.addEventListener("focus", syncIfVisible);
    document.addEventListener("visibilitychange", syncIfVisible);

    return () => {
      clearInterval(intervalId);
      window.removeEventListener("focus", syncIfVisible);
      document.removeEventListener("visibilitychange", syncIfVisible);
    };
  }, [loggedInEmail, activeFolder, loadHealthAndInbox]);

  const handleLogout = async () => {
    await fetch("/api/auth/logout", { method: "POST" }).catch(() => null);
    setLoggedInEmail(null);
    setEmails([]);
    setActiveEmailId(null);
    setSelectedIds([]);
    setSmtpConfig((prev) => ({
      ...prev,
      username: "",
      connected: false,
    }));
    showToast("Signed out of KalpitMail");
  };

  const runImapAction = async (
    folder: FolderId,
    ids: string[],
    action: "read" | "unread" | "star" | "unstar" | "trash" | "archive" | "spam"
  ) => {
    if (!loggedInEmail) return;
    const uids = ids
      .map((id) => id.replace(/^imap-(?:[a-z]+-)?/, ""))
      .filter((uid) => /^\d+$/.test(uid));
    if (uids.length === 0) return;
    try {
      const res = await fetch("/api/mail/action", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ folder, uids, action }),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        showToast(err.error || `Failed to ${action} on mail server`);
      }
    } catch {
      showToast(`Network error while syncing ${action}`);
    }
  };

  // Keyboard shortcuts: 'c' to compose, '/' to focus search, 'Escape' to close modals
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isTyping =
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT" ||
          target.isContentEditable);

      if (e.key === "Escape") {
        setComposeOpen(false);
        setSmtpModalOpen(false);
        return;
      }

      if (isTyping) return;

      if (e.key === "c" || e.key === "C") {
        e.preventDefault();
        setComposeDraft({});
        setComposeOpen(true);
      } else if (e.key === "/") {
        e.preventDefault();
        searchInputRef.current?.focus();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, []);

  const unreadCounts = useMemo(() => {
    const counts: Record<FolderId, number> = {
      inbox: 0,
      starred: 0,
      snoozed: 0,
      sent: 0,
      drafts: 0,
      spam: 0,
      trash: 0,
    };
    for (const m of emails) {
      if (!m.isRead) {
        counts[m.folder] = (counts[m.folder] || 0) + 1;
      }
      if (m.isStarred && !m.isRead && m.folder !== "trash") {
        counts.starred += 1;
      }
    }
    return counts;
  }, [emails]);

  const filteredEmails = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const matched = emails.filter((m) => {
      if (activeLabel) {
        if (!m.labels.includes(activeLabel) || m.folder === "trash") return false;
      } else if (activeFolder === "starred") {
        if (!m.isStarred || m.folder === "trash") return false;
      } else {
        if (m.folder !== activeFolder) return false;
        if (activeFolder === "inbox" && !q && m.category !== activeCategory) {
          return false;
        }
      }

      if (onlyUnread && m.isRead) return false;
      if (onlyAttachments && (!m.attachments || m.attachments.length === 0)) {
        return false;
      }

      if (q) {
        const hay = `${m.senderName} ${m.senderEmail} ${m.senderCompany || ""} ${m.subject} ${m.snippet} ${m.body}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }

      return true;
    });

    // Group into Gmail-style conversation threads by normalized subject
    const threadCounts = new Map<string, number>();
    for (const m of emails) {
      if (m.folder === "trash" || m.folder === "spam") continue;
      const key = normalizeThreadSubject(m.subject);
      threadCounts.set(key, (threadCounts.get(key) || 0) + 1);
    }

    const seenThreads = new Set<string>();
    const threaded: EmailMessage[] = [];
    for (const m of matched) {
      const key = normalizeThreadSubject(m.subject);
      if (seenThreads.has(key)) continue;
      seenThreads.add(key);
      threaded.push({
        ...m,
        threadCount: threadCounts.get(key) || 1,
      });
    }
    return threaded;
  }, [
    emails,
    activeFolder,
    activeCategory,
    activeLabel,
    searchQuery,
    onlyUnread,
    onlyAttachments,
  ]);

  const activeEmail = useMemo(
    () => emails.find((m) => m.id === activeEmailId) || null,
    [emails, activeEmailId]
  );

  const activeThreadEmails = useMemo(() => {
    if (!activeEmail) return [];
    if (activeEmail.folder === "trash" || activeEmail.folder === "spam") {
      return [activeEmail];
    }
    const key = normalizeThreadSubject(activeEmail.subject);
    return emails
      .filter(
        (m) =>
          m.folder !== "trash" &&
          m.folder !== "spam" &&
          normalizeThreadSubject(m.subject) === key
      )
      .sort((a, b) => (a.dateMs || 0) - (b.dateMs || 0));
  }, [emails, activeEmail]);

  const handleSelectFolder = (folder: FolderId) => {
    setActiveLabel(null);
    setActiveFolder(folder);
    setSelectedIds([]);
    if (!splitPane) setActiveEmailId(null);
    if (typeof window !== "undefined" && window.location.pathname !== `/${folder}`) {
      window.history.pushState(null, "", `/${folder}`);
    }
  };

  useEffect(() => {
    const onPopState = () => {
      const seg = window.location.pathname.replace(/^\//, "").split("/")[0];
      const valid: FolderId[] = [
        "inbox",
        "starred",
        "snoozed",
        "sent",
        "drafts",
        "spam",
        "trash",
      ];
      if (valid.includes(seg as FolderId)) {
        setActiveFolder(seg as FolderId);
      }
    };
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, []);

  const handleSelectLabel = (labelId: string) => {
    setActiveLabel(labelId);
    setSelectedIds([]);
    if (!splitPane) setActiveEmailId(null);
  };

  const handleOpenEmail = (id: string) => {
    setActiveEmailId(id);
    const target = emails.find((m) => m.id === id);
    setEmails((prev) =>
      prev.map((m) => (m.id === id ? { ...m, isRead: true } : m))
    );
    if (target && !target.isRead) {
      void runImapAction(target.folder || activeFolder, [id], "read");
    }
  };

  const handleToggleStar = (id: string, e?: React.MouseEvent) => {
    e?.stopPropagation();
    const target = emails.find((m) => m.id === id);
    const nextStarred = !(target?.isStarred ?? false);
    setEmails((prev) =>
      prev.map((m) => (m.id === id ? { ...m, isStarred: nextStarred } : m))
    );
    void runImapAction(
      target?.folder || activeFolder,
      [id],
      nextStarred ? "star" : "unstar"
    );
  };

  const handleToggleSelect = (id: string) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  const handleToggleSelectAll = () => {
    if (
      filteredEmails.length > 0 &&
      selectedIds.length === filteredEmails.length
    ) {
      setSelectedIds([]);
    } else {
      setSelectedIds(filteredEmails.map((m) => m.id));
    }
  };

  const handleDeleteEmails = (ids: string[]) => {
    setEmails((prev) =>
      prev.map((m) =>
        ids.includes(m.id) ? { ...m, folder: "trash", isRead: true } : m
      )
    );
    setSelectedIds((prev) => prev.filter((id) => !ids.includes(id)));
    if (activeEmailId && ids.includes(activeEmailId)) {
      setActiveEmailId(null);
    }
    void runImapAction(activeFolder, ids, "trash");
    showToast(`Moved ${ids.length} conversation(s) to Trash`);
  };

  const handleArchiveEmails = (ids: string[]) => {
    setEmails((prev) =>
      prev.map((m) => (ids.includes(m.id) ? { ...m, folder: "snoozed" } : m))
    );
    setSelectedIds((prev) => prev.filter((id) => !ids.includes(id)));
    if (activeEmailId && ids.includes(activeEmailId)) {
      setActiveEmailId(null);
    }
    void runImapAction(activeFolder, ids, "archive");
    showToast(`Archived ${ids.length} conversation(s)`);
  };

  const handleMarkRead = (ids: string[], read: boolean) => {
    setEmails((prev) =>
      prev.map((m) => (ids.includes(m.id) ? { ...m, isRead: read } : m))
    );
    if (!read && activeEmailId && ids.includes(activeEmailId) && !splitPane) {
      setActiveEmailId(null);
    }
    void runImapAction(activeFolder, ids, read ? "read" : "unread");
    showToast(`Marked as ${read ? "read" : "unread"}`);
  };

  const handleReportMessage = async (
    msg: EmailMessage,
    reportType: "spam" | "phishing" | "block"
  ) => {
    try {
      const res = await fetch("/api/reports", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          reportType,
          reportedSender: msg.senderEmail,
          subject: msg.subject,
          snippet: msg.snippet,
        }),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        showToast(err.error || "Failed to submit report");
        return;
      }

      if (reportType === "spam" || reportType === "phishing") {
        setEmails((prev) =>
          prev.map((m) => (m.id === msg.id ? { ...m, folder: "spam" } : m))
        );
        if (activeEmailId === msg.id) {
          setActiveEmailId(null);
        }
        void runImapAction(msg.folder || activeFolder, [msg.id], "spam");
        showToast(
          reportType === "spam"
            ? `Reported spam from ${msg.senderEmail} & moved to Spam`
            : `Reported phishing from ${msg.senderEmail} to Admin`
        );
      } else {
        showToast(`Blocked sender ${msg.senderEmail} & logged for Admin`);
      }
    } catch {
      showToast("Network error while submitting report");
    }
  };

  const dispatchEmail = async (payload: {
    from: string;
    to: string;
    cc?: string;
    subject: string;
    body: string;
    html?: string;
    attachments?: OutgoingAttachment[];
  }) => {
    const res = await fetch("/api/send-mail", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        from: payload.from,
        to: payload.to,
        cc: payload.cc,
        subject: payload.subject,
        text: payload.body,
        html: payload.html,
        attachments: payload.attachments?.map((a) => ({
          filename: a.filename,
          content: a.content,
          contentType: a.contentType,
        })),
        ...(smtpConfig.host && smtpConfig.password
          ? {
              smtpHost: smtpConfig.host,
              smtpPort: smtpConfig.port,
              smtpUser: smtpConfig.username,
              smtpPass: smtpConfig.password,
            }
          : {}),
      }),
    });

    const data = await res.json();
    if (!res.ok || !data.ok) {
      throw new Error(data.error || "SMTP dispatch failed");
    }

    const newMsg: EmailMessage = {
      id: `msg-${Date.now()}`,
      senderName: payload.from || smtpConfig.username || "Me",
      senderEmail: payload.from || smtpConfig.username,
      recipientEmail: payload.to,
      cc: payload.cc ? payload.cc.split(",").map((s) => s.trim()) : undefined,
      subject: payload.subject,
      snippet: payload.body.slice(0, 110),
      body: payload.body,
      attachments: payload.attachments?.map((a, idx) => ({
        id: `att-${Date.now()}-${idx}`,
        name: a.filename,
        size: `${Math.max(1, Math.round(a.sizeBytes / 1024))} KB`,
        type: a.contentType,
      })),
      timestamp: "Just now",
      dateMs: Date.now(),
      folder: "sent",
      category: "primary",
      isRead: true,
      isStarred: false,
      isImportant: false,
      labels: [],
    };

    setEmails((prev) => [newMsg, ...prev]);
    if (data.warmup) {
      setSmtpConfig((prev) => ({
        ...prev,
        sentToday: data.warmup.sentToday ?? prev.sentToday + 1,
        dailyLimit: data.warmup.limit ?? prev.dailyLimit,
      }));
    }
    showToast(
      data.previewUrl
        ? `Sent via ${data.relay} • Preview ready`
        : `Message sent via ${data.relay} (${data.messageId})`
    );
  };

  const handleSaveDraft = (payload: {
    from: string;
    to: string;
    subject: string;
    body: string;
  }) => {
    const draftMsg: EmailMessage = {
      id: `draft-${Date.now()}`,
      senderName: payload.from || "Draft",
      senderEmail: payload.from,
      recipientEmail: payload.to || "(No recipient)",
      subject: payload.subject || "(No subject)",
      snippet: payload.body.slice(0, 110) || "Draft message...",
      body: payload.body,
      timestamp: "Just now",
      folder: "drafts",
      category: "primary",
      isRead: true,
      isStarred: false,
      isImportant: false,
      labels: [],
    };
    setEmails((prev) => [draftMsg, ...prev]);
    showToast("Draft saved");
  };

  if (!mounted) {
    return (
      <div className="h-screen w-screen flex flex-col bg-[#f8f8f6] overflow-hidden">
        <div className="h-16 px-4 flex items-center justify-between border-b border-[#e5e7e2]/70">
          <div className="w-36 h-8 rounded-xl bg-[#e5e7e2]/60 animate-pulse" />
          <div className="w-80 h-10 rounded-full bg-[#e5e7e2]/50 animate-pulse hidden sm:block" />
          <div className="w-32 h-8 rounded-full bg-[#e5e7e2]/60 animate-pulse" />
        </div>
        <div className="flex-1 flex p-3 gap-3">
          <div className="w-[240px] hidden sm:block rounded-2xl bg-[#f2f3ef]/70 animate-pulse" />
          <div className="flex-1 rounded-3xl bg-white/80 border border-[#e5e7e2]/80 animate-pulse" />
        </div>
      </div>
    );
  }

  return (
    <motion.div
      variants={pageVariants}
      initial={false}
      animate="animate"
      className="h-screen w-screen flex flex-col bg-[#f8f8f6] overflow-hidden"
    >
      <TopBar
        sidebarCollapsed={sidebarCollapsed}
        onToggleSidebar={() => setSidebarCollapsed((v) => !v)}
        searchQuery={searchQuery}
        onSearchChange={setSearchQuery}
        onlyUnread={onlyUnread}
        onToggleOnlyUnread={() => setOnlyUnread((v) => !v)}
        onlyAttachments={onlyAttachments}
        onToggleOnlyAttachments={() => setOnlyAttachments((v) => !v)}
        smtpConfig={smtpConfig}
        onOpenSmtpSettings={() => setSmtpModalOpen(true)}
        searchInputRef={searchInputRef}
        loggedInEmail={loggedInEmail}
        authLoading={authLoading}
        onLogout={handleLogout}
      />

      <div className="flex-1 flex min-h-0 px-2 sm:pr-4 pb-3.5 pt-1 gap-3">
        <Sidebar
          collapsed={sidebarCollapsed}
          activeFolder={activeFolder}
          activeLabel={activeLabel}
          labels={labels}
          onSelectFolder={handleSelectFolder}
          onSelectLabel={handleSelectLabel}
          onCompose={() => {
            setComposeDraft({});
            setComposeOpen(true);
          }}
          unreadCounts={unreadCounts}
          smtpConfig={smtpConfig}
          onOpenSmtpSettings={() => setSmtpModalOpen(true)}
        />

        {/* Main Workspace Area */}
        <main className="flex-1 min-w-0 flex gap-3 min-h-0">
          {(splitPane || !activeEmail) && (
            <div className={splitPane ? "w-1/2 min-w-[340px] h-full" : "w-full h-full"}>
              <EmailList
                emails={filteredEmails}
                labels={labels}
                activeFolder={activeFolder}
                activeCategory={activeCategory}
                onSelectCategory={setActiveCategory}
                selectedIds={selectedIds}
                onToggleSelect={handleToggleSelect}
                onToggleSelectAll={handleToggleSelectAll}
                activeEmailId={activeEmailId}
                onOpenEmail={handleOpenEmail}
                onToggleStar={handleToggleStar}
                onDeleteEmails={handleDeleteEmails}
                onArchiveEmails={handleArchiveEmails}
                onMarkRead={handleMarkRead}
                onRefresh={() => loadHealthAndInbox(activeFolder, true)}
                onCompose={() => {
                  setComposeDraft({});
                  setComposeOpen(true);
                }}
                isLoading={!loadedFolders[activeFolder]}
                isSyncing={isSyncing}
                isLive={Boolean(loggedInEmail)}
                splitPane={splitPane}
                onToggleSplitPane={() => setSplitPane((v) => !v)}
              />
            </div>
          )}

          <AnimatePresence mode="wait">
            {activeEmail ? (
              <div className={splitPane ? "w-1/2 h-full" : "w-full h-full"}>
                <EmailDetail
                  email={activeEmail}
                  threadEmails={activeThreadEmails}
                  labels={labels}
                  onBack={() => setActiveEmailId(null)}
                  onToggleStar={(id) => handleToggleStar(id)}
                  onDelete={(id) => handleDeleteEmails([id])}
                  onArchive={(id) => handleArchiveEmails([id])}
                  onMarkUnread={(id) => handleMarkRead([id], false)}
                  onSendReply={async (payload) => {
                    await dispatchEmail({
                      from: smtpConfig.username || "",
                      to: payload.to,
                      cc: payload.cc,
                      subject: payload.subject,
                      body: payload.body,
                      html: payload.html,
                      attachments: payload.attachments,
                    });
                  }}
                  onFilterSender={(senderEmail) => {
                    setSearchQuery(senderEmail);
                    setActiveEmailId(null);
                  }}
                  onReportMessage={handleReportMessage}
                  onDownloadAttachment={(fileName) =>
                    showToast(`Downloading ${fileName}...`)
                  }
                  isSplitPane={splitPane}
                />
              </div>
            ) : (
              splitPane && (
                <div className="w-1/2 h-full bg-white/85 backdrop-blur-xl rounded-3xl border border-[#e5e7e2]/90 shadow-[0_8px_32px_rgba(24,28,26,0.05)] flex flex-col items-center justify-center text-center p-8">
                  <p className="text-sm font-semibold text-[#181c1a]">
                    {!loadedFolders[activeFolder] ? "Loading..." : "No message selected"}
                  </p>
                  <p className="text-xs text-[#5a655e] mt-1">
                    Select an email from the list to read it here.
                  </p>
                </div>
              )
            )}
          </AnimatePresence>
        </main>
      </div>

      {/* Floating Compose Window */}
      <AnimatePresence>
        {composeOpen && (
          <ComposeModal
            initialTo={composeDraft.to}
            initialSubject={composeDraft.subject}
            initialBody={composeDraft.body}
            smtpConfig={smtpConfig}
            onClose={() => setComposeOpen(false)}
            onSend={dispatchEmail}
            onSaveDraft={handleSaveDraft}
          />
        )}
      </AnimatePresence>

      {/* SMTP Configuration Modal */}
      <AnimatePresence>
        {smtpModalOpen && (
          <SmtpSettingsModal
            config={smtpConfig}
            onSave={(updated) => {
              setSmtpConfig(updated);
              showToast(
                updated.host
                  ? `SMTP settings saved (${updated.host}:${updated.port})`
                  : "SMTP settings updated"
              );
            }}
            onClose={() => setSmtpModalOpen(false)}
          />
        )}
      </AnimatePresence>

      {/* Bottom-Left Toast */}
      <AnimatePresence>
        {toast && (
          <motion.div
            initial={{ opacity: 0, y: 16, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 12, scale: 0.96 }}
            className="fixed bottom-5 left-5 z-50 bg-[#181c1a] text-white text-xs sm:text-[13px] px-4 py-3 rounded-xl shadow-lg border border-[#003298]/40 flex items-center gap-3"
          >
            <span>{toast}</span>
            <button
              onClick={() => setToast(null)}
              className="text-[#046638] bg-white px-2 py-0.5 rounded-full text-[11px] font-semibold hover:opacity-90 cursor-pointer"
            >
              Dismiss
            </button>
          </motion.div>
        )}
      </AnimatePresence>
    </motion.div>
  );
}
