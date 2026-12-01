"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import TopBar from "./components/TopBar";
import Sidebar from "./components/Sidebar";
import EmailList from "./components/EmailList";
import EmailDetail from "./components/EmailDetail";
import ComposeModal from "./components/ComposeModal";
import SmtpSettingsModal from "./components/SmtpSettingsModal";
import {
  BusinessLabel,
  CategoryTab,
  EMPTY_SMTP_CONFIG,
  EmailMessage,
  FolderId,
  SmtpConfig,
} from "./types/mail";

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

export default function BusinessMailPage() {
  const [emails, setEmails] = useState<EmailMessage[]>([]);
  const [labels] = useState<BusinessLabel[]>([]);
  const [loadingInbox, setLoadingInbox] = useState(true);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [activeFolder, setActiveFolder] = useState<FolderId>("inbox");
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
  const [toast, setToast] = useState<string | null>(null);

  const searchInputRef = useRef<HTMLInputElement | null>(null);

  const showToast = (msg: string) => {
    setToast(msg);
  };

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 4500);
    return () => clearTimeout(t);
  }, [toast]);

  const loadHealthAndInbox = useCallback(async (showSyncToast = false) => {
    try {
      const [healthRes, inboxRes] = await Promise.all([
        fetch("/api/health"),
        fetch("/api/mail/inbox"),
      ]);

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
          setSmtpConfig((prev) => ({
            ...prev,
            username: data.account,
            senderDomain: data.account.split("@")[1] || prev.senderDomain,
            connected: true,
          }));
        }
        if (Array.isArray(data?.messages)) {
          const mapped: EmailMessage[] = data.messages.map(
            (m: ImapApiMessage) => ({
              id: `imap-${m.uid}`,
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
              folder: "inbox",
              category: "primary",
              isRead: m.seen,
              isStarred: m.flagged,
              isImportant: false,
              labels: [],
            })
          );
          setEmails((prev) => {
            const localNonInbox = prev.filter((e) => e.folder !== "inbox");
            return [...mapped, ...localNonInbox];
          });
          if (showSyncToast) {
            showToast(`Synced ${mapped.length} message(s) from IMAP`);
          }
        }
      } else {
        const err = await inboxRes.json().catch(() => ({}));
        if (showSyncToast) {
          showToast(err.error || "Failed to sync IMAP inbox");
        }
      }
    } catch {
      if (showSyncToast) showToast("Network error while syncing inbox");
    } finally {
      setLoadingInbox(false);
    }
  }, []);

  useEffect(() => {
    const timer = setTimeout(() => {
      void loadHealthAndInbox(false);
    }, 0);
    return () => clearTimeout(timer);
  }, [loadHealthAndInbox]);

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
    return emails.filter((m) => {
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

  const handleSelectFolder = (folder: FolderId) => {
    setActiveLabel(null);
    setActiveFolder(folder);
    setSelectedIds([]);
    if (!splitPane) setActiveEmailId(null);
  };

  const handleSelectLabel = (labelId: string) => {
    setActiveLabel(labelId);
    setSelectedIds([]);
    if (!splitPane) setActiveEmailId(null);
  };

  const handleOpenEmail = (id: string) => {
    setActiveEmailId(id);
    setEmails((prev) =>
      prev.map((m) => (m.id === id ? { ...m, isRead: true } : m))
    );
  };

  const handleToggleStar = (id: string, e?: React.MouseEvent) => {
    e?.stopPropagation();
    setEmails((prev) =>
      prev.map((m) => (m.id === id ? { ...m, isStarred: !m.isStarred } : m))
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
    showToast(`Archived ${ids.length} conversation(s)`);
  };

  const handleMarkRead = (ids: string[], read: boolean) => {
    setEmails((prev) =>
      prev.map((m) => (ids.includes(m.id) ? { ...m, isRead: read } : m))
    );
    if (!read && activeEmailId && ids.includes(activeEmailId) && !splitPane) {
      setActiveEmailId(null);
    }
    showToast(`Marked as ${read ? "read" : "unread"}`);
  };

  const dispatchEmail = async (payload: {
    from: string;
    to: string;
    cc?: string;
    subject: string;
    body: string;
  }) => {
    const res = await fetch("/api/send-mail", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        ...payload,
        text: payload.body,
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
      timestamp: "Just now",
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

  return (
    <div className="h-screen w-screen flex flex-col bg-[#f6f8fc] overflow-hidden">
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
      />

      <div className="flex-1 flex min-h-0 pr-3 sm:pr-4 pb-3 gap-2">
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
                onRefresh={() => loadHealthAndInbox(true)}
                splitPane={splitPane}
                onToggleSplitPane={() => setSplitPane((v) => !v)}
              />
            </div>
          )}

          {activeEmail ? (
            <div className={splitPane ? "w-1/2 h-full" : "w-full h-full"}>
              <EmailDetail
                email={activeEmail}
                labels={labels}
                onBack={() => setActiveEmailId(null)}
                onToggleStar={(id) => handleToggleStar(id)}
                onDelete={(id) => handleDeleteEmails([id])}
                onArchive={(id) => handleArchiveEmails([id])}
                onMarkUnread={(id) => handleMarkRead([id], false)}
                onSendReply={async (to, subject, body) => {
                  await dispatchEmail({
                    from: smtpConfig.username || "",
                    to,
                    subject,
                    body,
                  });
                }}
                onForward={(email) => {
                  setComposeDraft({
                    to: "",
                    subject: `Fwd: ${email.subject}`,
                    body: `\n\n---------- Forwarded message ---------\nFrom: ${email.senderName} <${email.senderEmail}>\nSubject: ${email.subject}\n\n${email.body}`,
                  });
                  setComposeOpen(true);
                }}
                onDownloadAttachment={(fileName) =>
                  showToast(`Downloading ${fileName}...`)
                }
                isSplitPane={splitPane}
              />
            </div>
          ) : (
            splitPane && (
              <div className="w-1/2 h-full bg-white rounded-2xl border border-[#e1e3e1] flex flex-col items-center justify-center text-center p-8">
                <p className="text-sm font-medium text-[#1f1f1f]">
                  {loadingInbox ? "Loading inbox..." : "No message selected"}
                </p>
                <p className="text-xs text-[#5f6368] mt-1">
                  Select an email from the list to read it here.
                </p>
              </div>
            )
          )}
        </main>
      </div>

      {/* Floating Gmail-style Compose Window */}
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

      {/* SMTP Configuration Modal */}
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

      {/* Bottom-Left Toast */}
      {toast && (
        <div className="fixed bottom-5 left-5 z-50 bg-[#1f1f1f] text-white text-xs sm:text-[13px] px-4 py-3 rounded-lg shadow-lg flex items-center gap-3">
          <span>{toast}</span>
          <button
            onClick={() => setToast(null)}
            className="text-[#8ab4f8] font-medium hover:underline cursor-pointer"
          >
            Dismiss
          </button>
        </div>
      )}
    </div>
  );
}
