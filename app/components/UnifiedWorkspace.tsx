"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import {
  ArrowLeft,
  CheckCircle2,
  Link2,
  Mail,
  MessageSquare,
  Pencil,
  Phone,
  Plus,
  RefreshCw,
  Search,
  Send,
  Trash2,
  UserPlus,
  X,
} from "lucide-react";
import BrandLogo from "./ui/BrandLogo";
import OneBoxLoader from "./ui/OneBoxLoader";

interface UnifiedContact {
  id: string;
  ownerEmail: string;
  displayName: string;
  email: string;
  emails: string[];
  oneboxEmails?: string[];
  whatsappJid: string;
  whatsappPhone: string | null;
  whatsappProfileId: string;
  verified: boolean;
}

interface RealEmailItem {
  id: string;
  from: string;
  fromName: string;
  to: string;
  subject: string;
  snippet: string;
  body: string;
  date: string;
  dateMs: number;
  folder: "inbox" | "sent";
}

interface RealWaChat {
  jid: string;
  name: string;
  phone?: string;
  avatarUrl?: string | null;
  isGroup: boolean;
  lastMessageText: string;
  lastMessageAt: number;
}

interface RealWaMessage {
  id: string;
  fromMe: boolean;
  text: string;
  timestamp: number;
  mediaType?: string;
  fileName?: string;
}

type TimelineItem =
  | {
      kind: "email";
      id: string;
      timeMs: number;
      fromMe: boolean;
      subject: string;
      text: string;
      peerEmail: string;
      meta: string;
    }
  | {
      kind: "whatsapp";
      id: string;
      timeMs: number;
      fromMe: boolean;
      text: string;
      meta: string;
    };

function extractCleanEmail(raw: string): string {
  const m = (raw || "").match(/<([^>]+)>/);
  return (m ? m[1] : raw || "").trim().toLowerCase();
}

function formatPhoneLabel(phone?: string | null, jid?: string): string {
  const raw = (phone || jid?.split("@")[0] || "").trim();
  if (!raw) return "";
  return raw.startsWith("+") ? raw : `+${raw}`;
}

function getEmailProviderBadge(
  email: string,
  oneboxDomains: string[],
  oneboxEmails?: string[]
): { label: string; isOneBox: boolean } {
  const clean = email.trim().toLowerCase();
  const domain = clean.split("@")[1] || "";
  if (oneboxEmails?.includes(clean) || oneboxDomains.includes(domain)) {
    return { label: "OneBox", isOneBox: true };
  }
  if (domain === "gmail.com" || domain === "googlemail.com") {
    return { label: "Gmail", isOneBox: false };
  }
  if (domain.includes("zoho")) {
    return { label: "Zoho", isOneBox: false };
  }
  if (domain.includes("yahoo")) {
    return { label: "Yahoo", isOneBox: false };
  }
  if (domain.includes("outlook") || domain.includes("hotmail") || domain.includes("live.com")) {
    return { label: "Outlook", isOneBox: false };
  }
  return { label: "External", isOneBox: false };
}

export default function UnifiedWorkspace() {
  const [accessDenied, setAccessDenied] = useState(false);
  const [loading, setLoading] = useState(true);
  const [contacts, setContacts] = useState<UnifiedContact[]>([]);
  const [oneboxDomains, setOneboxDomains] = useState<string[]>([]);
  const [activeContactId, setActiveContactId] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState("");

  const [allEmails, setAllEmails] = useState<RealEmailItem[]>([]);
  const [waChats, setWaChats] = useState<RealWaChat[]>([]);
  const [waProfileId, setWaProfileId] = useState("default");
  const [waMessages, setWaMessages] = useState<RealWaMessage[]>([]);
  const [loadingTimeline, setLoadingTimeline] = useState(false);

  // Link modal state (Step 1: WhatsApp number -> Step 2: Multi-email)
  const [linkModalOpen, setLinkModalOpen] = useState(false);
  const [phoneInput, setPhoneInput] = useState("");
  const [checkingPhone, setCheckingPhone] = useState(false);
  const [waPickerOpen, setWaPickerOpen] = useState(false);
  const [waPickerSearch, setWaPickerSearch] = useState("");
  const [verifiedWa, setVerifiedWa] = useState<{
    jid: string;
    phone: string;
    name: string;
  } | null>(null);
  const [emailInput, setEmailInput] = useState("");
  const [linkedEmails, setLinkedEmails] = useState<string[]>([]);
  const [linkDisplayName, setLinkDisplayName] = useState("");
  const [savingLink, setSavingLink] = useState(false);
  const [linkError, setLinkError] = useState("");

  // Reply bar state
  const [replyChannel, setReplyChannel] = useState<"whatsapp" | "email">("whatsapp");
  const [replyTargetEmail, setReplyTargetEmail] = useState("");
  const [replySubject, setReplySubject] = useState("");
  const [replyText, setReplyText] = useState("");
  const [sending, setSending] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  const timelineEndRef = useRef<HTMLDivElement | null>(null);

  const loadBaseData = useCallback(async () => {
    setLoading(true);
    try {
      const [contactsRes, inboxRes, sentRes, waRes] = await Promise.all([
        fetch("/api/unified/contacts", { cache: "no-store" }),
        fetch("/api/mail/inbox?folder=all-inboxes&limit=100", { cache: "no-store" }),
        fetch("/api/mail/inbox?folder=sent&limit=100", { cache: "no-store" }),
        fetch("/api/whatsapp?action=chats", { cache: "no-store" }),
      ]);

      if (contactsRes.status === 403) {
        setAccessDenied(true);
        return;
      }
      if (contactsRes.ok) {
        const cData = await contactsRes.json().catch(() => null);
        if (Array.isArray(cData?.contacts)) {
          setContacts(cData.contacts);
        }
        if (Array.isArray(cData?.oneboxDomains)) {
          setOneboxDomains(cData.oneboxDomains);
        }
      }

      const combinedEmails: RealEmailItem[] = [];
      if (inboxRes.ok) {
        const iData = await inboxRes.json().catch(() => null);
        for (const m of iData?.messages || []) {
          combinedEmails.push({
            id: `in-${m.uid}-${m.accountEmail || ""}`,
            from: m.from || "",
            fromName: m.fromName || m.from || "",
            to: m.to || "",
            subject: m.subject || "(No subject)",
            snippet: m.snippet || "",
            body: m.body || m.snippet || "",
            date: m.date || "",
            dateMs: m.date ? new Date(m.date).getTime() : 0,
            folder: "inbox",
          });
        }
      }
      if (sentRes.ok) {
        const sData = await sentRes.json().catch(() => null);
        for (const m of sData?.messages || []) {
          combinedEmails.push({
            id: `sent-${m.uid}-${m.accountEmail || ""}`,
            from: m.from || "",
            fromName: m.fromName || m.from || "",
            to: m.to || "",
            subject: m.subject || "(No subject)",
            snippet: m.snippet || "",
            body: m.body || m.snippet || "",
            date: m.date || "",
            dateMs: m.date ? new Date(m.date).getTime() : 0,
            folder: "sent",
          });
        }
      }
      setAllEmails(combinedEmails);

      if (waRes.ok) {
        const wData = await waRes.json().catch(() => null);
        if (wData?.profileId) setWaProfileId(wData.profileId);
        if (Array.isArray(wData?.chats)) {
          setWaChats(wData.chats.filter((c: RealWaChat) => !c.isGroup));
        }
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const id = setTimeout(() => {
      void loadBaseData();
    }, 0);
    return () => clearTimeout(id);
  }, [loadBaseData]);

  const activeContact = useMemo(
    () => contacts.find((c) => c.id === activeContactId) || null,
    [contacts, activeContactId]
  );

  const loadWhatsAppForContact = useCallback(async (contact: UnifiedContact) => {
    setLoadingTimeline(true);
    try {
      const res = await fetch(
        `/api/whatsapp?action=messages&jid=${encodeURIComponent(
          contact.whatsappJid
        )}&profileId=${encodeURIComponent(contact.whatsappProfileId || "default")}`,
        { cache: "no-store" }
      );
      if (res.ok) {
        const data = await res.json().catch(() => null);
        if (Array.isArray(data?.messages)) {
          setWaMessages(data.messages);
        }
      }
    } finally {
      setLoadingTimeline(false);
    }
  }, []);

  useEffect(() => {
    if (!activeContact) return;
    const syncBoth = () => {
      if (document.visibilityState !== "visible") return;
      void loadWhatsAppForContact(activeContact);
      Promise.all([
        fetch("/api/mail/inbox?folder=all-inboxes&limit=100", { cache: "no-store" }),
        fetch("/api/mail/inbox?folder=sent&limit=100", { cache: "no-store" }),
      ])
        .then(async ([inboxRes, sentRes]) => {
          const next: RealEmailItem[] = [];
          if (inboxRes.ok) {
            const iData = await inboxRes.json().catch(() => null);
            for (const m of iData?.messages || []) {
              next.push({
                id: `in-${m.uid}-${m.accountEmail || ""}`,
                from: m.from || "",
                fromName: m.fromName || m.from || "",
                to: m.to || "",
                subject: m.subject || "(No subject)",
                snippet: m.snippet || "",
                body: m.body || m.snippet || "",
                date: m.date || "",
                dateMs: m.date ? new Date(m.date).getTime() : 0,
                folder: "inbox",
              });
            }
          }
          if (sentRes.ok) {
            const sData = await sentRes.json().catch(() => null);
            for (const m of sData?.messages || []) {
              next.push({
                id: `sent-${m.uid}-${m.accountEmail || ""}`,
                from: m.from || "",
                fromName: m.fromName || m.from || "",
                to: m.to || "",
                subject: m.subject || "(No subject)",
                snippet: m.snippet || "",
                body: m.body || m.snippet || "",
                date: m.date || "",
                dateMs: m.date ? new Date(m.date).getTime() : 0,
                folder: "sent",
              });
            }
          }
          if (next.length > 0) setAllEmails(next);
        })
        .catch(() => null);
    };

    const initId = setTimeout(() => {
      setReplyTargetEmail(activeContact.emails?.[0] || activeContact.email || "");
      void loadWhatsAppForContact(activeContact);
    }, 0);
    const t = setInterval(syncBoth, 8000);
    return () => {
      clearTimeout(initId);
      clearInterval(t);
    };
  }, [activeContact, loadWhatsAppForContact]);

  // Unique real email contacts extracted from actual Inbox + Sent emails
  const realEmailDirectory = useMemo(() => {
    const byEmail = new Map<string, { email: string; name: string }>();
    for (const m of allEmails) {
      const candidates =
        m.folder === "sent"
          ? [{ raw: m.to, name: "" }]
          : [{ raw: m.from, name: m.fromName }];
      for (const c of candidates) {
        const clean = extractCleanEmail(c.raw);
        if (!clean || !clean.includes("@")) continue;
        if (!byEmail.has(clean)) {
          byEmail.set(clean, {
            email: clean,
            name: c.name && c.name !== clean ? c.name : clean.split("@")[0],
          });
        }
      }
    }
    return Array.from(byEmail.values()).sort((a, b) => a.email.localeCompare(b.email));
  }, [allEmails]);

  const filteredEmailDirectory = useMemo(() => {
    const q = emailInput.trim().toLowerCase();
    const list = q
      ? realEmailDirectory.filter(
          (e) => e.email.includes(q) || e.name.toLowerCase().includes(q)
        )
      : realEmailDirectory;
    return list.slice(0, 30);
  }, [realEmailDirectory, emailInput]);

  const filteredWaChats = useMemo(() => {
    const q = waPickerSearch.trim().toLowerCase();
    const qDigits = waPickerSearch.replace(/\D/g, "");
    const list = q
      ? waChats.filter(
          (c) =>
            c.name.toLowerCase().includes(q) ||
            (qDigits && (c.phone || "").replace(/\D/g, "").includes(qDigits)) ||
            c.jid.toLowerCase().includes(q)
        )
      : waChats;
    return list;
  }, [waChats, waPickerSearch]);

  const filteredContacts = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return contacts;
    return contacts.filter(
      (c) =>
        c.displayName.toLowerCase().includes(q) ||
        (c.emails || [c.email]).some((em) => em.toLowerCase().includes(q)) ||
        (c.whatsappPhone || "").includes(q)
    );
  }, [contacts, searchQuery]);

  const timelineItems = useMemo<TimelineItem[]>(() => {
    if (!activeContact) return [];
    const targetSet = new Set(
      (activeContact.emails && activeContact.emails.length > 0
        ? activeContact.emails
        : [activeContact.email]
      ).map((e) => e.toLowerCase())
    );

    const emailItems: TimelineItem[] = allEmails
      .filter((m) => {
        const fromClean = extractCleanEmail(m.from);
        const toClean = extractCleanEmail(m.to);
        return targetSet.has(fromClean) || targetSet.has(toClean);
      })
      .map((m) => {
        const fromClean = extractCleanEmail(m.from);
        const toClean = extractCleanEmail(m.to);
        const peer = m.folder === "sent" ? toClean : fromClean;
        return {
          kind: "email",
          id: m.id,
          timeMs: m.dateMs || 0,
          fromMe: m.folder === "sent",
          subject: m.subject,
          text: (m.body || m.snippet || "").trim(),
          peerEmail: peer,
          meta: m.folder === "sent" ? `Email Sent` : `Email Received`,
        };
      });

    const waItems: TimelineItem[] = waMessages.map((w) => ({
      kind: "whatsapp",
      id: `wa-${w.id}`,
      timeMs: (w.timestamp || 0) * 1000,
      fromMe: w.fromMe,
      text:
        w.text ||
        (w.mediaType ? `[${w.mediaType}${w.fileName ? `: ${w.fileName}` : ""}]` : ""),
      meta: w.fromMe ? "WhatsApp Sent" : "WhatsApp Received",
    }));

    return [...emailItems, ...waItems].sort((a, b) => a.timeMs - b.timeMs);
  }, [activeContact, allEmails, waMessages]);

  useEffect(() => {
    if (timelineItems.length > 0) {
      timelineEndRef.current?.scrollIntoView({ behavior: "smooth" });
    }
  }, [timelineItems.length, activeContactId]);

  const openNewLinkModal = () => {
    setPhoneInput("");
    setVerifiedWa(null);
    setWaPickerOpen(false);
    setEmailInput("");
    setLinkedEmails([]);
    setLinkDisplayName("");
    setLinkError("");
    setLinkModalOpen(true);
  };

  const openEditLinkModal = (contact: UnifiedContact) => {
    setPhoneInput(formatPhoneLabel(contact.whatsappPhone, contact.whatsappJid));
    setVerifiedWa({
      jid: contact.whatsappJid,
      phone: contact.whatsappPhone || contact.whatsappJid.split("@")[0],
      name: contact.displayName,
    });
    setWaPickerOpen(false);
    setEmailInput("");
    setLinkedEmails(
      contact.emails && contact.emails.length > 0 ? contact.emails : [contact.email]
    );
    setLinkDisplayName(contact.displayName);
    setLinkError("");
    setLinkModalOpen(true);
  };

  const handleVerifyPhone = async () => {
    setLinkError("");
    if (phoneInput.replace(/\D/g, "").length < 7) {
      setLinkError("Enter a valid phone number (with country code, e.g. 919870083301).");
      return;
    }
    setCheckingPhone(true);
    try {
      const res = await fetch("/api/whatsapp", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "check_number",
          phone: phoneInput,
          profileId: waProfileId,
        }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.exists || !data?.jid) {
        setVerifiedWa(null);
        setLinkError(data?.error || "This number does not have an active WhatsApp account.");
        return;
      }
      setVerifiedWa({
        jid: data.jid,
        phone: data.phone || phoneInput.replace(/\D/g, ""),
        name: data.name || data.phone || phoneInput,
      });
      if (!linkDisplayName) setLinkDisplayName(data.name || "");
    } finally {
      setCheckingPhone(false);
    }
  };

  const addEmailToList = (candidateRaw?: string) => {
    const clean = (candidateRaw ?? emailInput).trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(clean)) {
      setLinkError("Enter a valid email address.");
      return;
    }
    setLinkError("");
    setLinkedEmails((prev) => (prev.includes(clean) ? prev : [...prev, clean]));
    if (!candidateRaw) setEmailInput("");
  };

  const handleSaveLink = async (e: React.FormEvent) => {
    e.preventDefault();
    setLinkError("");

    const pendingEmail = emailInput.trim().toLowerCase();
    const finalEmails =
      /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(pendingEmail) &&
      !linkedEmails.includes(pendingEmail)
        ? [...linkedEmails, pendingEmail]
        : linkedEmails;

    if (!verifiedWa) {
      setLinkError("Step 1: Verify or select a contact number with an active WhatsApp account.");
      return;
    }
    if (finalEmails.length === 0) {
      setLinkError("Step 2: Add at least one email address for this contact.");
      return;
    }

    setSavingLink(true);
    try {
      const res = await fetch("/api/unified/contacts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          displayName:
            linkDisplayName.trim() || verifiedWa.name || finalEmails[0].split("@")[0],
          emails: finalEmails,
          whatsappJid: verifiedWa.jid,
          whatsappPhone: verifiedWa.phone,
          whatsappProfileId: waProfileId,
        }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.ok) {
        setLinkError(data?.error || "Failed to link contact.");
        return;
      }
      setContacts((prev) => {
        const filtered = prev.filter((p) => p.id !== data.contact.id);
        return [data.contact, ...filtered];
      });
      setActiveContactId(data.contact.id);
      setLinkModalOpen(false);
      setNotice(`Saved ${data.contact.displayName} (${finalEmails.length} email + WhatsApp)`);
      setTimeout(() => setNotice(null), 3000);
    } finally {
      setSavingLink(false);
    }
  };

  const handleDeleteLink = async (id: string) => {
    await fetch(`/api/unified/contacts?id=${encodeURIComponent(id)}`, {
      method: "DELETE",
    }).catch(() => null);
    setContacts((prev) => prev.filter((c) => c.id !== id));
    if (activeContactId === id) setActiveContactId(null);
  };

  const handleSendReply = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeContact || !replyText.trim() || sending) return;
    setSending(true);
    try {
      if (replyChannel === "whatsapp") {
        const res = await fetch("/api/whatsapp", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            action: "send_text",
            jid: activeContact.whatsappJid,
            text: replyText.trim(),
            profileId: activeContact.whatsappProfileId || waProfileId,
          }),
        });
        if (res.ok) {
          setReplyText("");
          await loadWhatsAppForContact(activeContact);
          setNotice("WhatsApp message sent");
        }
      } else {
        const toAddress =
          replyTargetEmail || activeContact.emails?.[0] || activeContact.email;
        const lastEmail = [...allEmails]
          .reverse()
          .find(
            (m) =>
              extractCleanEmail(m.from) === toAddress.toLowerCase() ||
              extractCleanEmail(m.to) === toAddress.toLowerCase()
          );
        const subj =
          replySubject.trim() ||
          (lastEmail?.subject
            ? lastEmail.subject.startsWith("Re:")
              ? lastEmail.subject
              : `Re: ${lastEmail.subject}`
            : `Message for ${activeContact.displayName}`);
        const res = await fetch("/api/send-mail", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            to: toAddress,
            subject: subj,
            text: replyText.trim(),
          }),
        });
        if (res.ok) {
          setAllEmails((prev) => [
            ...prev,
            {
              id: `local-sent-${Date.now()}`,
              from: "Me",
              fromName: "Me",
              to: toAddress,
              subject: subj,
              snippet: replyText.trim().slice(0, 110),
              body: replyText.trim(),
              date: new Date().toISOString(),
              dateMs: Date.now(),
              folder: "sent",
            },
          ]);
          setReplyText("");
          setReplySubject("");
          setNotice(`Email sent to ${toAddress}`);
        }
      }
      setTimeout(() => setNotice(null), 3000);
    } finally {
      setSending(false);
    }
  };

  if (accessDenied) {
    return (
      <div className="h-[100dvh] w-full bg-[#f8f8f6] flex items-center justify-center p-6">
        <div className="max-w-sm w-full bg-white rounded-3xl border border-[#e5e7e2] p-6 text-center space-y-3 shadow-sm">
          <p className="text-base font-semibold text-[#181c1a]">
            Unified Messenger Access Disabled
          </p>
          <p className="text-xs text-[#5a655e]">
            Your administrator has not enabled Unified Messenger access for this account.
          </p>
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

  if (loading) {
    return (
      <div className="h-[100dvh] w-full bg-[#f8f8f6] flex items-center justify-center">
        <OneBoxLoader label="Loading Unified Messenger..." />
      </div>
    );
  }

  return (
    <div className="h-[100dvh] w-full bg-[#f8f8f6] flex flex-col overflow-hidden">
      {/* Top Header */}
      <header className="h-14 sm:h-16 px-2.5 sm:px-5 bg-white border-b border-[#e5e7e2] flex items-center justify-between gap-2 sm:gap-3 shrink-0">
        <div className="flex items-center gap-2 sm:gap-3 min-w-0">
          <BrandLogo size="sm" />
          <div className="hidden md:flex items-center gap-2 pl-3 border-l border-[#e5e7e2]">
            <span className="px-2.5 py-0.5 rounded-full bg-[#2a7de1]/10 text-[#2a7de1] text-xs font-semibold">
              Unified Messenger
            </span>
            <span className="text-xs text-[#5a655e]">
              WhatsApp + Multi-Email Timeline
            </span>
          </div>
        </div>

        <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
          <button
            type="button"
            onClick={openNewLinkModal}
            className="inline-flex items-center gap-1.5 px-2.5 sm:px-3.5 py-1.5 rounded-full bg-[#181c1a] hover:bg-[#2c332f] text-white text-xs font-medium cursor-pointer transition-colors"
          >
            <UserPlus className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Link Contact</span>
            <span className="sm:hidden">Link</span>
          </button>
          <button
            type="button"
            onClick={() => void loadBaseData()}
            title="Refresh contacts & messages"
            className="p-2 rounded-full hover:bg-[#f2f3ef] text-[#5a655e] cursor-pointer"
          >
            <RefreshCw className="w-4 h-4" />
          </button>
          <Link
            href="/inbox"
            className="inline-flex items-center gap-1 px-2.5 sm:px-3.5 py-1.5 rounded-full bg-[#2a7de1] hover:bg-[#1e64c2] text-white text-xs font-medium transition-colors"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Back to Mail</span>
            <span className="sm:hidden">Mail</span>
          </Link>
        </div>
      </header>

      {notice && (
        <div className="fixed bottom-5 right-5 z-50 px-4 py-2.5 rounded-2xl bg-white border border-[#e5e7e2] shadow-lg flex items-center gap-2 text-xs font-medium text-[#181c1a]">
          <CheckCircle2 className="w-4 h-4 text-[#046638]" />
          <span>{notice}</span>
        </div>
      )}

      {/* Main Split Workspace */}
      <div className="flex-1 flex min-h-0">
        {/* Left Contacts List */}
        <aside
          className={`${
            activeContact ? "hidden md:flex" : "flex"
          } w-full md:w-80 lg:w-96 bg-white border-r border-[#e5e7e2] flex-col shrink-0`}
        >
          <div className="p-3.5 border-b border-[#f2f3ef] space-y-2.5">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold text-[#181c1a]">
                Linked Contacts ({contacts.length})
              </h2>
              <button
                type="button"
                onClick={openNewLinkModal}
                className="inline-flex items-center gap-1 text-xs font-medium text-[#2a7de1] hover:underline cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Add</span>
              </button>
            </div>
            <div className="flex items-center gap-2 px-3 py-1.5 rounded-full bg-[#f8f8f6] border border-[#e5e7e2]">
              <Search className="w-3.5 h-3.5 text-[#5a655e]" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search contacts, numbers, emails..."
                className="w-full bg-transparent text-xs text-[#181c1a] placeholder-[#5a655e] focus:outline-none"
              />
            </div>
          </div>

          <div className="flex-1 overflow-y-auto divide-y divide-[#f2f3ef]">
            {filteredContacts.length === 0 ? (
              <div className="p-8 text-center space-y-3">
                <div className="w-11 h-11 rounded-full bg-[#2a7de1]/10 text-[#2a7de1] flex items-center justify-center mx-auto">
                  <Link2 className="w-5 h-5" />
                </div>
                <p className="text-sm font-semibold text-[#181c1a]">
                  No unified contacts yet
                </p>
                <p className="text-xs text-[#5a655e]">
                  Add a verified WhatsApp number and link one or more email addresses (OneBox, Gmail, Zoho, etc.).
                </p>
                <button
                  type="button"
                  onClick={openNewLinkModal}
                  className="px-4 py-2 rounded-full bg-[#2a7de1] text-white text-xs font-medium cursor-pointer"
                >
                  Link First Contact
                </button>
              </div>
            ) : (
              filteredContacts.map((c) => {
                const isActive = c.id === activeContactId;
                const emailsList = c.emails?.length ? c.emails : [c.email];
                const hasOneBox = (c.oneboxEmails?.length || 0) > 0;
                return (
                  <div
                    key={c.id}
                    className={`flex items-center justify-between gap-2 px-3.5 py-3 cursor-pointer transition-colors ${
                      isActive ? "bg-[#2a7de1]/8" : "hover:bg-[#f8f8f6]"
                    }`}
                    onClick={() => setActiveContactId(c.id)}
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="w-10 h-10 rounded-full bg-gradient-to-tr from-[#2a7de1] to-[#128C7E] text-white flex items-center justify-center text-xs font-semibold shrink-0">
                        {c.displayName.slice(0, 2).toUpperCase()}
                      </div>
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <p className="text-xs font-semibold text-[#181c1a] truncate">
                            {c.displayName}
                          </p>
                          {hasOneBox && (
                            <span className="px-1.5 py-0.5 rounded-full bg-[#2a7de1]/12 text-[#2a7de1] text-[9px] font-semibold shrink-0">
                              OneBox
                            </span>
                          )}
                        </div>
                        <p className="text-[11px] text-[#2a7de1] truncate">
                          {emailsList[0]}
                          {emailsList.length > 1 ? ` +${emailsList.length - 1} more` : ""}
                        </p>
                        <p className="text-[10px] text-[#128C7E] truncate">
                          WhatsApp: {formatPhoneLabel(c.whatsappPhone, c.whatsappJid)}
                        </p>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        void handleDeleteLink(c.id);
                      }}
                      title="Unlink contact"
                      className="p-1.5 rounded-full text-[#5a655e] hover:bg-[#fee4e2] hover:text-[#b42318] cursor-pointer shrink-0"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                );
              })
            )}
          </div>
        </aside>

        {/* Right Unified Timeline */}
        <section
          className={`${
            activeContact ? "flex" : "hidden md:flex"
          } flex-1 flex-col min-w-0 bg-[#f8f8f6]`}
        >
          {!activeContact ? (
            <div className="flex-1 flex flex-col items-center justify-center text-center p-8 space-y-3">
              <div className="w-14 h-14 rounded-2xl bg-white border border-[#e5e7e2] shadow-xs flex items-center justify-center gap-1">
                <Mail className="w-5 h-5 text-[#2a7de1]" />
                <MessageSquare className="w-5 h-5 text-[#128C7E]" />
              </div>
              <h3 className="text-base font-semibold text-[#181c1a]">
                Select a Unified Contact
              </h3>
              <p className="text-xs text-[#5a655e] max-w-sm">
                View all Emails (OneBox, Gmail, Zoho, etc.) and WhatsApp messages for a verified contact in one chronological timeline.
              </p>
            </div>
          ) : (
            <>
              {/* Contact Header */}
              <div className="px-4 py-3 bg-white border-b border-[#e5e7e2] flex items-center justify-between gap-3 shrink-0">
                <div className="flex items-center gap-3 min-w-0">
                  <button
                    type="button"
                    onClick={() => setActiveContactId(null)}
                    className="md:hidden p-1.5 rounded-full hover:bg-[#f2f3ef] text-[#181c1a] cursor-pointer"
                  >
                    <ArrowLeft className="w-4 h-4" />
                  </button>
                  <div className="w-9 h-9 rounded-full bg-gradient-to-tr from-[#2a7de1] to-[#128C7E] text-white flex items-center justify-center text-xs font-semibold shrink-0">
                    {activeContact.displayName.slice(0, 2).toUpperCase()}
                  </div>
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <h3 className="text-sm font-semibold text-[#181c1a] truncate">
                        {activeContact.displayName}
                      </h3>
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#25D366]/12 text-[#128C7E] text-[10px] font-medium">
                        <Phone className="w-2.5 h-2.5" />
                        {formatPhoneLabel(
                          activeContact.whatsappPhone,
                          activeContact.whatsappJid
                        )}
                      </span>
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5 mt-1">
                      {(activeContact.emails?.length
                        ? activeContact.emails
                        : [activeContact.email]
                      ).map((em) => {
                        const badge = getEmailProviderBadge(
                          em,
                          oneboxDomains,
                          activeContact.oneboxEmails
                        );
                        return (
                          <span
                            key={em}
                            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-medium border ${
                              badge.isOneBox
                                ? "bg-[#2a7de1]/10 border-[#2a7de1]/30 text-[#2a7de1]"
                                : "bg-[#f8f8f6] border-[#e5e7e2] text-[#181c1a]"
                            }`}
                          >
                            <Mail className="w-2.5 h-2.5" />
                            <span>{em}</span>
                            <span className="opacity-70">({badge.label})</span>
                          </span>
                        );
                      })}
                    </div>
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  {loadingTimeline && (
                    <span className="text-[11px] text-[#5a655e]">Syncing...</span>
                  )}
                  <button
                    type="button"
                    onClick={() => openEditLinkModal(activeContact)}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full border border-[#e5e7e2] bg-white hover:bg-[#f8f8f6] text-[11px] font-medium text-[#181c1a] cursor-pointer shrink-0"
                  >
                    <Pencil className="w-3 h-3" />
                    <span className="hidden sm:inline">Edit Emails</span>
                    <span className="sm:hidden">Edit</span>
                  </button>
                </div>
              </div>

              {/* Combined Timeline */}
              <div className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-3">
                {timelineItems.length === 0 ? (
                  <div className="py-16 text-center text-xs text-[#5a655e]">
                    No Email or WhatsApp history found for this contact yet.
                  </div>
                ) : (
                  timelineItems.map((item) => {
                    const badge =
                      item.kind === "email"
                        ? getEmailProviderBadge(
                            item.peerEmail,
                            oneboxDomains,
                            activeContact.oneboxEmails
                          )
                        : null;
                    return (
                      <div
                        key={item.id}
                        className={`flex ${item.fromMe ? "justify-end" : "justify-start"}`}
                      >
                        <div
                          className={`max-w-[85%] sm:max-w-[70%] rounded-2xl px-4 py-2.5 shadow-xs border ${
                            item.kind === "whatsapp"
                              ? item.fromMe
                                ? "bg-[#e7ffdb] border-[#25D366]/30 text-[#181c1a]"
                                : "bg-white border-[#e5e7e2] text-[#181c1a]"
                              : item.fromMe
                              ? "bg-[#eef5ff] border-[#2a7de1]/25 text-[#181c1a]"
                              : "bg-white border-[#2a7de1]/20 text-[#181c1a]"
                          }`}
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2 mb-1">
                            <div className="flex items-center gap-1.5">
                              <span
                                className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold ${
                                  item.kind === "whatsapp"
                                    ? "bg-[#25D366]/15 text-[#128C7E]"
                                    : "bg-[#2a7de1]/12 text-[#2a7de1]"
                                }`}
                              >
                                {item.kind === "whatsapp" ? (
                                  <MessageSquare className="w-2.5 h-2.5" />
                                ) : (
                                  <Mail className="w-2.5 h-2.5" />
                                )}
                                <span>{item.meta}</span>
                              </span>
                              {item.kind === "email" && badge && (
                                <span
                                  className={`px-1.5 py-0.5 rounded-full text-[9px] font-semibold ${
                                    badge.isOneBox
                                      ? "bg-[#046638]/10 text-[#046638]"
                                      : "bg-[#f2f3ef] text-[#5a655e]"
                                  }`}
                                >
                                  {badge.label} · {item.peerEmail}
                                </span>
                              )}
                            </div>
                            <span className="text-[10px] text-[#5a655e]">
                              {item.timeMs ? new Date(item.timeMs).toLocaleString() : ""}
                            </span>
                          </div>
                          {item.kind === "email" && item.subject && (
                            <p className="text-xs font-semibold text-[#181c1a] mb-1">
                              {item.subject}
                            </p>
                          )}
                          <p className="text-xs sm:text-[13px] whitespace-pre-wrap break-words leading-relaxed">
                            {item.text || "(No text)"}
                          </p>
                        </div>
                      </div>
                    );
                  })
                )}
                <div ref={timelineEndRef} />
              </div>

              {/* Dual-Channel Reply Composer */}
              <form
                onSubmit={handleSendReply}
                className="p-2.5 sm:p-4 pb-[max(0.625rem,env(safe-area-inset-bottom))] bg-white border-t border-[#e5e7e2] space-y-2 shrink-0"
              >
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-[11px] font-medium text-[#5a655e]">Reply via:</span>
                  <button
                    type="button"
                    onClick={() => setReplyChannel("whatsapp")}
                    className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-medium cursor-pointer transition-colors ${
                      replyChannel === "whatsapp"
                        ? "bg-[#128C7E] text-white"
                        : "bg-[#f2f3ef] text-[#5a655e]"
                    }`}
                  >
                    <MessageSquare className="w-3 h-3" />
                    <span>WhatsApp</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setReplyChannel("email")}
                    className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-medium cursor-pointer transition-colors ${
                      replyChannel === "email"
                        ? "bg-[#2a7de1] text-white"
                        : "bg-[#f2f3ef] text-[#5a655e]"
                    }`}
                  >
                    <Mail className="w-3 h-3" />
                    <span>Email</span>
                  </button>
                  {replyChannel === "email" &&
                    (activeContact.emails?.length || 0) > 1 && (
                      <select
                        value={replyTargetEmail}
                        onChange={(e) => setReplyTargetEmail(e.target.value)}
                        className="ml-auto px-2.5 py-1 rounded-full border border-[#e5e7e2] bg-[#f8f8f6] text-[11px] text-[#181c1a]"
                      >
                        {activeContact.emails.map((em) => (
                          <option key={em} value={em}>
                            To: {em}
                          </option>
                        ))}
                      </select>
                    )}
                </div>

                {replyChannel === "email" && (
                  <input
                    type="text"
                    value={replySubject}
                    onChange={(e) => setReplySubject(e.target.value)}
                    placeholder="Subject (optional — auto-threads Re:)"
                    className="w-full px-3.5 py-1.5 rounded-xl border border-[#e5e7e2] text-xs text-[#181c1a] focus:border-[#2a7de1] focus:outline-none"
                  />
                )}

                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    value={replyText}
                    onChange={(e) => setReplyText(e.target.value)}
                    placeholder={
                      replyChannel === "whatsapp"
                        ? `Message ${activeContact.displayName} on WhatsApp...`
                        : `Email ${replyTargetEmail || activeContact.email}...`
                    }
                    className="flex-1 min-w-0 px-4 py-2.5 rounded-full bg-[#f8f8f6] border border-[#e5e7e2] text-xs sm:text-sm text-[#181c1a] focus:border-[#2a7de1] focus:bg-white focus:outline-none"
                  />
                  <button
                    type="submit"
                    disabled={sending || !replyText.trim()}
                    className={`px-4 py-2.5 rounded-full text-white text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-50 cursor-pointer transition-colors ${
                      replyChannel === "whatsapp"
                        ? "bg-[#128C7E] hover:bg-[#0e7266]"
                        : "bg-[#2a7de1] hover:bg-[#1e64c2]"
                    }`}
                  >
                    <Send className="w-3.5 h-3.5" />
                    <span>{sending ? "Sending..." : "Send"}</span>
                  </button>
                </div>
              </form>
            </>
          )}
        </section>
      </div>

      {/* Step 1: Verified WhatsApp Number -> Step 2: Multi-Email + Auto-Detect OneBox Modal */}
      {linkModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/40 backdrop-blur-[1px] flex items-end sm:items-center justify-center p-0 sm:p-4">
          <form
            onSubmit={handleSaveLink}
            className="w-full max-w-lg bg-white rounded-t-3xl sm:rounded-3xl border border-[#e5e7e2] shadow-2xl p-4 sm:p-6 space-y-4 max-h-[92dvh] overflow-y-auto"
          >
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-base font-semibold text-[#181c1a]">
                  Link WhatsApp Number + Multi-Email
                </h3>
                <p className="text-xs text-[#5a655e]">
                  Add a number with an active WhatsApp account, then link one or more emails.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setLinkModalOpen(false)}
                className="p-1.5 rounded-full hover:bg-[#f2f3ef] text-[#5a655e] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {linkError && (
              <div className="px-3 py-2 rounded-xl bg-red-50 border border-red-200 text-xs text-red-700">
                {linkError}
              </div>
            )}

            {/* Step 1: WhatsApp Number + Compact WhatsApp Contact Picker Icon */}
            <div className="space-y-1.5 relative">
              <label className="text-xs font-semibold text-[#181c1a]">
                1. WhatsApp Contact Number
              </label>
              <div className="flex gap-2">
                <input
                  type="text"
                  value={phoneInput}
                  onChange={(e) => {
                    setPhoneInput(e.target.value);
                    setVerifiedWa(null);
                  }}
                  placeholder="Enter phone (e.g. +919870083301)"
                  className="flex-1 min-w-0 px-3.5 py-2 rounded-xl border border-[#e5e7e2] text-xs text-[#181c1a] focus:border-[#128C7E] focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => setWaPickerOpen((v) => !v)}
                  title="Pick from connected WhatsApp contacts"
                  aria-label="Pick from WhatsApp contacts"
                  className={`px-3 py-2 rounded-xl border text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer shrink-0 transition-colors ${
                    waPickerOpen
                      ? "bg-[#25D366]/15 border-[#128C7E] text-[#128C7E]"
                      : "bg-[#f8f8f6] border-[#e5e7e2] text-[#128C7E] hover:bg-[#25D366]/10"
                  }`}
                >
                  <svg viewBox="0 0 24 24" className="w-4 h-4" fill="currentColor" aria-hidden="true">
                    <path d="M12.04 2C6.58 2 2.13 6.45 2.13 11.91c0 1.75.46 3.45 1.32 4.95L2 22l5.25-1.38c1.45.79 3.08 1.21 4.79 1.21 5.46 0 9.91-4.45 9.91-9.91C21.95 6.45 17.5 2 12.04 2zm5.79 14.02c-.24.68-1.41 1.3-1.95 1.38-.5.07-1.13.1-1.82-.12-.42-.13-.96-.31-1.65-.61-2.91-1.26-4.81-4.2-4.96-4.4-.14-.2-1.18-1.57-1.18-3 0-1.43.75-2.13 1.02-2.42.27-.29.59-.36.79-.36.2 0 .39 0 .56.01.18.01.42-.07.66.5.24.58.83 2.02.9 2.17.07.15.12.32.02.52-.1.2-.15.32-.3.5-.15.17-.31.39-.45.52-.15.15-.3.31-.13.61.17.3.76 1.25 1.63 2.03 1.12 1 2.06 1.31 2.36 1.46.3.15.47.12.65-.08.17-.2.75-.87.95-1.17.2-.3.4-.25.67-.15.27.1 1.74.82 2.04.97.3.15.5.22.57.35.07.13.07.75-.17 1.43z" />
                  </svg>
                </button>
                <button
                  type="button"
                  disabled={checkingPhone}
                  onClick={() => void handleVerifyPhone()}
                  className="px-3.5 py-2 rounded-xl bg-[#128C7E] hover:bg-[#0e7266] disabled:opacity-50 text-white text-xs font-semibold cursor-pointer shrink-0"
                >
                  {checkingPhone ? "Checking..." : "Verify"}
                </button>
              </div>

              {verifiedWa && (
                <div className="px-3 py-2 rounded-xl bg-[#25D366]/12 border border-[#25D366]/30 flex items-center justify-between text-xs text-[#128C7E]">
                  <span className="inline-flex items-center gap-1.5 font-semibold">
                    <CheckCircle2 className="w-4 h-4" />
                    WhatsApp Linked: {verifiedWa.name} ({formatPhoneLabel(verifiedWa.phone, verifiedWa.jid)})
                  </span>
                </div>
              )}
            </div>

            {/* Step 2: Clean Multi-Email Input + Subtle Typeahead */}
            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-[#181c1a]">
                2. Email Addresses (Add 1 or more: OneBox, Gmail, Zoho, etc.)
              </label>
              <div className="flex gap-2">
                <input
                  type="email"
                  value={emailInput}
                  onChange={(e) => setEmailInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      addEmailToList();
                    }
                  }}
                  placeholder="Type email address & click Add..."
                  className="flex-1 min-w-0 px-3.5 py-2 rounded-xl border border-[#e5e7e2] text-xs text-[#181c1a] focus:border-[#2a7de1] focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => addEmailToList()}
                  className="px-3.5 py-2 rounded-xl bg-[#2a7de1] hover:bg-[#1e64c2] text-white text-xs font-semibold cursor-pointer shrink-0"
                >
                  Add
                </button>
              </div>

              {linkedEmails.length > 0 && (
                <div className="flex flex-wrap gap-1.5 pt-1">
                  {linkedEmails.map((em) => {
                    const badge = getEmailProviderBadge(em, oneboxDomains);
                    return (
                      <span
                        key={em}
                        className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-medium border ${
                          badge.isOneBox
                            ? "bg-[#2a7de1]/10 border-[#2a7de1]/30 text-[#2a7de1]"
                            : "bg-[#f8f8f6] border-[#e5e7e2] text-[#181c1a]"
                        }`}
                      >
                        <span>{em}</span>
                        <span className="text-[9px] font-semibold opacity-75">
                          ({badge.label})
                        </span>
                        <button
                          type="button"
                          onClick={() =>
                            setLinkedEmails((prev) => prev.filter((x) => x !== em))
                          }
                          className="hover:text-[#b42318] cursor-pointer"
                        >
                          <X className="w-3 h-3" />
                        </button>
                      </span>
                    );
                  })}
                </div>
              )}

              {emailInput.trim().length >= 2 && filteredEmailDirectory.length > 0 && (
                <div className="max-h-28 overflow-y-auto rounded-xl border border-[#e5e7e2] divide-y divide-[#f2f3ef]">
                  {filteredEmailDirectory.slice(0, 6).map((item) => {
                    const added = linkedEmails.includes(item.email);
                    const badge = getEmailProviderBadge(item.email, oneboxDomains);
                    return (
                      <button
                        key={item.email}
                        type="button"
                        onClick={() => {
                          addEmailToList(item.email);
                          if (!linkDisplayName) setLinkDisplayName(item.name);
                        }}
                        className={`w-full px-3 py-1.5 text-left text-xs flex items-center justify-between cursor-pointer ${
                          added
                            ? "bg-[#2a7de1]/10 text-[#2a7de1] font-semibold"
                            : "hover:bg-[#f8f8f6] text-[#181c1a]"
                        }`}
                      >
                        <span className="truncate">{item.name}</span>
                        <span className="text-[11px] text-[#5a655e] truncate ml-2">
                          {item.email} · {badge.label}
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-[#181c1a]">
                Contact Display Name
              </label>
              <input
                type="text"
                value={linkDisplayName}
                onChange={(e) => setLinkDisplayName(e.target.value)}
                placeholder="Enter contact name..."
                className="w-full px-3.5 py-2 rounded-xl border border-[#e5e7e2] text-xs text-[#181c1a] focus:border-[#2a7de1] focus:outline-none"
              />
            </div>

            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setLinkModalOpen(false)}
                className="px-4 py-2 rounded-full text-xs font-medium text-[#5a655e] hover:bg-[#f2f3ef] cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={savingLink}
                className="px-5 py-2 rounded-full bg-[#2a7de1] hover:bg-[#1e64c2] text-white text-xs font-semibold disabled:opacity-50 cursor-pointer"
              >
                {savingLink ? "Saving..." : "Save Unified Contact"}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* WhatsApp Forward-Style Contact Picker Popup */}
      {waPickerOpen && (
        <div
          className="fixed inset-0 z-[60] bg-black/45 backdrop-blur-[1px] flex items-center justify-center p-4"
          onClick={() => setWaPickerOpen(false)}
        >
          <div
            className="w-full max-w-md bg-white rounded-3xl border border-[#e5e7e2] shadow-2xl overflow-hidden flex flex-col max-h-[80vh]"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-3.5 bg-[#128C7E] text-white flex items-center justify-between">
              <div className="flex items-center gap-2">
                <MessageSquare className="w-4 h-4" />
                <h4 className="text-sm font-semibold">Select WhatsApp Contact</h4>
              </div>
              <button
                type="button"
                onClick={() => setWaPickerOpen(false)}
                className="p-1 rounded-full hover:bg-white/15 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-3 border-b border-[#f2f3ef] bg-[#f8f8f6]">
              <div className="flex items-center gap-2 px-3 py-2 rounded-full bg-white border border-[#e5e7e2]">
                <Search className="w-3.5 h-3.5 text-[#5a655e]" />
                <input
                  type="text"
                  autoFocus
                  value={waPickerSearch}
                  onChange={(e) => setWaPickerSearch(e.target.value)}
                  placeholder="Search WhatsApp name or number..."
                  className="w-full bg-transparent text-xs text-[#181c1a] placeholder-[#5a655e] focus:outline-none"
                />
                {waPickerSearch && (
                  <button
                    type="button"
                    onClick={() => setWaPickerSearch("")}
                    className="text-[#5a655e] hover:text-[#181c1a] cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            </div>

            <div className="flex-1 overflow-y-auto divide-y divide-[#f2f3ef]">
              {filteredWaChats.length === 0 ? (
                <div className="p-8 text-center text-xs text-[#5a655e]">
                  No WhatsApp contacts found. Make sure WhatsApp is connected.
                </div>
              ) : (
                filteredWaChats.map((chat) => (
                  <button
                    key={chat.jid}
                    type="button"
                    onClick={() => {
                      const phone = chat.phone || chat.jid.split("@")[0];
                      setVerifiedWa({ jid: chat.jid, phone, name: chat.name });
                      setPhoneInput(formatPhoneLabel(chat.phone, chat.jid));
                      if (!linkDisplayName) setLinkDisplayName(chat.name);
                      setWaPickerOpen(false);
                      setWaPickerSearch("");
                      setLinkError("");
                    }}
                    className={`w-full px-4 py-3 flex items-center gap-3 text-left cursor-pointer transition-colors ${
                      verifiedWa?.jid === chat.jid
                        ? "bg-[#25D366]/12"
                        : "hover:bg-[#f8f8f6]"
                    }`}
                  >
                    {chat.avatarUrl ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={chat.avatarUrl}
                        alt=""
                        className="w-9 h-9 rounded-full object-cover shrink-0"
                      />
                    ) : (
                      <div className="w-9 h-9 rounded-full bg-[#128C7E] text-white flex items-center justify-center text-xs font-semibold shrink-0">
                        {(chat.name || "W").slice(0, 1).toUpperCase()}
                      </div>
                    )}
                    <div className="min-w-0 flex-1">
                      <p className="text-xs font-semibold text-[#181c1a] truncate">
                        {chat.name}
                      </p>
                      <p className="text-[11px] text-[#5a655e] truncate">
                        {formatPhoneLabel(chat.phone, chat.jid)}
                      </p>
                    </div>
                    {verifiedWa?.jid === chat.jid && (
                      <CheckCircle2 className="w-4 h-4 text-[#128C7E] shrink-0" />
                    )}
                  </button>
                ))
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
