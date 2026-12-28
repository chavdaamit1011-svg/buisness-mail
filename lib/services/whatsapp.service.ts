import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createHash, randomUUID } from "node:crypto";
import pino from "pino";
import QRCode from "qrcode";
import sharp from "sharp";
import makeWASocket, {
  Browsers,
  DisconnectReason,
  downloadMediaMessage,
  fetchLatestBaileysVersion,
  proto,
  useMultiFileAuthState,
  type WAMessage,
  type WASocket,
} from "@whiskeysockets/baileys";

export interface WaChatItem {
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

export interface WaMessageItem {
  id: string;
  jid: string;
  senderJid?: string;
  fromMe: boolean;
  senderName: string;
  text: string;
  timestamp: number;
  status?: number; // 0=pending, 1=sent, 2=delivered, 3/4=read
  reactions?: string[];
  mediaType?: "image" | "document" | "video" | "audio";
  fileName?: string;
  mimeType?: string;
  hasMedia?: boolean;
  thumbnailDataUrl?: string;
  originalUrl?: string;
  fileSize?: number;
  width?: number;
  height?: number;
  isMediaDownloaded?: boolean;
  mediaStatus?: "pending" | "downloading" | "downloaded" | "failed";
  mediaError?: string;
  mediaRetryCount?: number;
  mediaRecoveryExhausted?: boolean;
  quotedText?: string;
}

interface WaClientState {
  status: "disconnected" | "connecting" | "qr" | "connected";
  qrDataUrl: string | null;
  pairingCode: string | null;
  phoneNumber: string | null;
  pushName: string | null;
  myAvatarUrl: string | null;
  lastError: string | null;
  everConnected?: boolean;
  isConnecting?: boolean;
  ownerEmail?: string;
  socket: WASocket | null;
  chats: Map<string, WaChatItem>;
  contacts: Map<string, string>;
  lidToPn: Map<string, string>;
  profilePics: Map<string, string | null>;
  messages: Map<string, WaMessageItem[]>;
  rawMessages: Map<string, WAMessage>;
  mediaCache: Map<string, { buffer: Buffer; mimeType: string; fileName: string }>;
}

export interface WaProfileSummary {
  id: string;
  label: string;
  phoneNumber: string | null;
  pushName: string | null;
  myAvatarUrl: string | null;
  status: WaClientState["status"];
  everConnected: boolean;
}

const globalForWa = globalThis as unknown as {
  __oneboxWaClients?: Map<string, WaClientState>;
};

const clientsMap: Map<string, WaClientState> =
  globalForWa.__oneboxWaClients || new Map<string, WaClientState>();
globalForWa.__oneboxWaClients = clientsMap;

function getSafeUserKey(userEmail: string): string {
  return userEmail.toLowerCase().replace(/[^a-z0-9._-]/g, "_");
}

function getAuthDir(userEmail: string): string {
  const safeKey = getSafeUserKey(userEmail);
  const baseDir =
    process.env.WA_AUTH_DIR || path.join(os.homedir(), ".onebox-wa-auth");
  const dir = path.join(baseDir, safeKey);
  if (!fs.existsSync(dir)) {
    const legacyDir = path.join(process.cwd(), ".wa-auth", safeKey);
    if (fs.existsSync(legacyDir)) {
      fs.mkdirSync(baseDir, { recursive: true });
      fs.cpSync(legacyDir, dir, { recursive: true });
    }
  }
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

function getProfileRegistryPath(ownerEmail: string): string {
  const baseDir =
    process.env.WA_AUTH_DIR || path.join(os.homedir(), ".onebox-wa-auth");
  fs.mkdirSync(baseDir, { recursive: true });
  return path.join(baseDir, `${getSafeUserKey(ownerEmail)}.profiles.json`);
}

function readProfileRegistry(ownerEmail: string): Array<{ id: string; label: string }> {
  try {
    const raw = JSON.parse(fs.readFileSync(getProfileRegistryPath(ownerEmail), "utf8")) as unknown;
    if (Array.isArray(raw)) {
      return raw.filter(
        (item): item is { id: string; label: string } =>
          Boolean(item && typeof item === "object" && typeof (item as { id?: unknown }).id === "string")
      );
    }
  } catch {
    // A missing registry is normal for existing single-profile installations.
  }
  return [];
}

function writeProfileRegistry(ownerEmail: string, profiles: Array<{ id: string; label: string }>) {
  try {
    fs.writeFileSync(getProfileRegistryPath(ownerEmail), JSON.stringify(profiles), "utf8");
  } catch {
    // Profile state remains usable in memory if persistence is unavailable.
  }
}

function getProfileKey(ownerEmail: string, profileId = "default"): string {
  return profileId === "default" ? ownerEmail : `${ownerEmail}::${profileId}`;
}

export function listWhatsAppProfiles(
  ownerEmail: string,
  activeDefaultKey = ownerEmail
): WaProfileSummary[] {
  const registry = readProfileRegistry(ownerEmail);
  const profiles = [{ id: "default", label: "WhatsApp 1" }, ...registry.filter((p) => p.id !== "default")];
  return profiles.map((profile) => {
    const profileKey = profile.id === "default"
      ? activeDefaultKey
      : getProfileKey(ownerEmail, profile.id);
    const st = getOrCreateState(profileKey);
    return {
      id: profile.id,
      label: st.pushName || st.phoneNumber || profile.label,
      phoneNumber: st.phoneNumber,
      pushName: st.pushName,
      myAvatarUrl: st.myAvatarUrl,
      status: st.status,
      everConnected: Boolean(st.everConnected),
    };
  });
}

export function createWhatsAppProfile(ownerEmail: string): WaProfileSummary {
  const registry = readProfileRegistry(ownerEmail);
  const profile = { id: `profile-${randomUUID()}`, label: `WhatsApp ${registry.length + 2}` };
  registry.push(profile);
  writeProfileRegistry(ownerEmail, registry);
  const st = getOrCreateState(getProfileKey(ownerEmail, profile.id));
  return {
    ...profile,
    phoneNumber: st.phoneNumber,
    pushName: st.pushName,
    myAvatarUrl: st.myAvatarUrl,
    status: st.status,
    everConnected: Boolean(st.everConnected),
  };
}

const saveTimers = new Map<string, ReturnType<typeof setTimeout>>();

function getStorePath(userEmail: string): string {
  return path.join(getAuthDir(userEmail), "store.json");
}

function hydrateLidMappingsFromDisk(userEmail: string, st: WaClientState) {
  try {
    const authDir = getAuthDir(userEmail);
    const files = fs.readdirSync(authDir);
    for (const fileName of files) {
      const match = fileName.match(/^lid-mapping-(\d+)_reverse\.json$/);
      if (!match) continue;
      const lidJid = `${match[1]}@lid`;
      if (st.lidToPn.has(lidJid)) continue;
      try {
        const pnRaw = JSON.parse(
          fs.readFileSync(path.join(authDir, fileName), "utf8")
        ) as unknown;
        const pnDigits = typeof pnRaw === "string" ? pnRaw.replace(/[^0-9]/g, "") : "";
        if (pnDigits.length >= 7 && pnDigits.length <= 15) {
          st.lidToPn.set(lidJid, `${pnDigits}@s.whatsapp.net`);
        }
      } catch {
        // ignore single corrupt mapping file
      }
    }
  } catch {
    // ignore authDir read error
  }
}

function loadStoreFromDisk(userEmail: string, st: WaClientState) {
  try {
    if (!hasSavedWhatsAppSession(userEmail)) return;
    hydrateLidMappingsFromDisk(userEmail, st);
    const file = getStorePath(userEmail);
    if (!fs.existsSync(file)) return;
    const raw = JSON.parse(fs.readFileSync(file, "utf8")) as {
      chats?: Array<[string, WaChatItem]>;
      contacts?: Array<[string, string]>;
      lidToPn?: Array<[string, string]>;
      profilePics?: Array<[string, string | null]>;
      messages?: Array<[string, WaMessageItem[]]>;
      phoneNumber?: string | null;
      pushName?: string | null;
      myAvatarUrl?: string | null;
      everConnected?: boolean;
    };
    if (Array.isArray(raw.chats)) st.chats = new Map(raw.chats);
    if (Array.isArray(raw.contacts)) st.contacts = new Map(raw.contacts);
    if (Array.isArray(raw.lidToPn)) st.lidToPn = new Map(raw.lidToPn);
    if (Array.isArray(raw.profilePics)) st.profilePics = new Map(raw.profilePics);
    if (Array.isArray(raw.messages)) st.messages = new Map(raw.messages);
    if (raw.phoneNumber) st.phoneNumber = raw.phoneNumber;
    if (raw.pushName) st.pushName = raw.pushName;
    if (raw.myAvatarUrl) st.myAvatarUrl = raw.myAvatarUrl;
    if (typeof raw.everConnected === "boolean") st.everConnected = raw.everConnected;
  } catch {
    // ignore corrupt store
  }
}

function saveStoreNow(userEmail: string, st: WaClientState) {
  try {
    const trimmedMsgs: Array<[string, WaMessageItem[]]> = [];
    for (const [jid, list] of st.messages.entries()) {
      trimmedMsgs.push([jid, list.slice(-50)]);
    }
    const payload = {
      chats: Array.from(st.chats.entries()),
      contacts: Array.from(st.contacts.entries()),
      lidToPn: Array.from(st.lidToPn.entries()),
      profilePics: Array.from(st.profilePics.entries()),
      messages: trimmedMsgs,
      phoneNumber: st.phoneNumber,
      pushName: st.pushName,
      myAvatarUrl: st.myAvatarUrl,
      everConnected: Boolean(st.everConnected),
    };
    fs.writeFileSync(getStorePath(userEmail), JSON.stringify(payload), "utf8");
  } catch {
    // ignore disk write error
  }
}

function scheduleSaveStore(userEmail: string, st: WaClientState) {
  const key = userEmail.toLowerCase();
  if (saveTimers.has(key)) return;
  const timer = setTimeout(() => {
    saveTimers.delete(key);
    saveStoreNow(userEmail, st);
  }, 2000);
  saveTimers.set(key, timer);
}

const avatarFetchCooldowns = new Map<string, number>();
const avatarSyncRunning = new Set<string>();
const AVATAR_RETRY_COOLDOWN_MS = 5 * 60 * 1000;

function isAvatarUrlExpired(url?: string | null): boolean {
  if (!url) return false;
  const match = url.match(/[?&]oe=([0-9a-fA-F]+)/);
  if (!match) return false;
  const expiresSec = Number.parseInt(match[1], 16);
  if (!Number.isFinite(expiresSec) || expiresSec <= 0) return false;
  return Date.now() >= expiresSec * 1000 - 60_000;
}

async function fetchAvatarForState(
  userEmail: string,
  st: WaClientState,
  jid: string,
  force = false
): Promise<void> {
  if (!jid || !st.socket || st.status !== "connected") return;
  const cached = st.profilePics.get(jid);
  if (!force && cached && !isAvatarUrlExpired(cached)) return;

  const cooldownKey = `${userEmail.toLowerCase()}::${jid}`;
  const lastAttempt = avatarFetchCooldowns.get(cooldownKey) || 0;
  if (!force && Date.now() - lastAttempt < AVATAR_RETRY_COOLDOWN_MS) return;
  avatarFetchCooldowns.set(cooldownKey, Date.now());

  const candidates = [jid];
  if (jid.endsWith("@lid")) {
    const pn = st.lidToPn?.get(jid);
    if (pn && !candidates.includes(pn)) candidates.push(pn);
  }

  for (const targetJid of candidates) {
    for (const mode of ["image", "preview"] as const) {
      try {
        const url = await st.socket.profilePictureUrl(targetJid, mode);
        if (url) {
          st.profilePics.set(jid, url);
          const existing = st.chats.get(jid);
          if (existing) {
            st.chats.set(jid, { ...existing, avatarUrl: url });
          }
          scheduleSaveStore(userEmail, st);
          return;
        }
      } catch {
        // privacy settings or mode unavailable for this candidate
      }
    }
  }

  if (cached && isAvatarUrlExpired(cached)) {
    st.profilePics.set(jid, null);
    const existing = st.chats.get(jid);
    if (existing) {
      st.chats.set(jid, { ...existing, avatarUrl: null });
    }
  }
}

function scheduleAvatarBatchSync(
  userEmail: string,
  st: WaClientState,
  limit = 80
): void {
  const key = userEmail.toLowerCase();
  if (!st.socket || st.status !== "connected" || avatarSyncRunning.has(key)) return;

  const now = Date.now();
  const pendingJids = Array.from(st.chats.values())
    .filter((c) => isAllowedChatJid(c.jid))
    .sort((a, b) => b.lastMessageAt - a.lastMessageAt)
    .filter((c) => {
      const pic = st.profilePics.get(c.jid) ?? c.avatarUrl ?? null;
      if (pic && !isAvatarUrlExpired(pic)) return false;
      const lastAttempt = avatarFetchCooldowns.get(`${key}::${c.jid}`) || 0;
      return now - lastAttempt >= AVATAR_RETRY_COOLDOWN_MS;
    })
    .slice(0, limit)
    .map((c) => c.jid);

  if (pendingJids.length === 0) return;

  avatarSyncRunning.add(key);
  void (async () => {
    try {
      for (let i = 0; i < pendingJids.length; i += 4) {
        if (!st.socket || st.status !== "connected") break;
        await Promise.all(
          pendingJids.slice(i, i + 4).map((j) => fetchAvatarForState(userEmail, st, j))
        );
        if (i + 4 < pendingJids.length) {
          await new Promise((r) => setTimeout(r, 120));
        }
      }
    } finally {
      avatarSyncRunning.delete(key);
    }
  })();
}

function getOrCreateState(userEmail: string): WaClientState {
  const key = userEmail.toLowerCase();
  let st = clientsMap.get(key);
  if (!st) {
    st = {
      status: "disconnected",
      qrDataUrl: null,
      pairingCode: null,
      phoneNumber: null,
      pushName: null,
      myAvatarUrl: null,
      lastError: null,
      ownerEmail: userEmail,
      socket: null,
      chats: new Map(),
      contacts: new Map(),
      lidToPn: new Map(),
      profilePics: new Map(),
      messages: new Map(),
      rawMessages: new Map(),
      mediaCache: new Map(),
    };
    loadStoreFromDisk(userEmail, st);
    clientsMap.set(key, st);
  } else {
    if (!st.ownerEmail) st.ownerEmail = userEmail;
    if (!st.chats) st.chats = new Map();
    if (!st.contacts) st.contacts = new Map();
    if (!st.lidToPn) st.lidToPn = new Map();
    if (!st.profilePics) st.profilePics = new Map();
    if (!st.messages) st.messages = new Map();
    if (!st.rawMessages) st.rawMessages = new Map();
    if (!st.mediaCache) st.mediaCache = new Map();
    if (st.myAvatarUrl === undefined) st.myAvatarUrl = null;
  }
  return st;
}

function isAllowedChatJid(jid?: string | null): jid is string {
  if (!jid) return false;
  if (jid === "status@broadcast") return false;
  if (jid.endsWith("@newsletter") || jid.endsWith("@broadcast")) return false;
  return true;
}

function formatPhoneFromJid(jid: string, lidToPn?: Map<string, string>): string {
  if (!jid) return "";
  if (jid.endsWith("@g.us")) return "Group";
  const resolved = jid.endsWith("@lid") ? lidToPn?.get(jid) || "" : jid;
  if (!resolved || resolved.endsWith("@lid")) {
    return "WhatsApp Contact";
  }
  const digits = resolved.split("@")[0].split(":")[0];
  // WhatsApp LIDs are internal identifiers, never user-facing phone numbers.
  if (digits.length > 15) return "WhatsApp Contact";
  if (digits.length === 12 && digits.startsWith("91")) {
    return `+91 ${digits.slice(2, 7)} ${digits.slice(7)}`;
  }
  return digits ? `+${digits}` : jid;
}

function isSyntheticGroupName(value?: string | null): boolean {
  const clean = value?.replace("@g.us", "") || "";
  return Boolean(clean && (/^\d{16,}$/.test(clean) || /^\d{8,}-\d{5,}$/.test(clean)));
}

function isGenericWaName(value?: string | null): boolean {
  const clean = (value || "").trim();
  return !clean || clean === "WhatsApp User" || clean === "WhatsApp Contact";
}

function resolveSenderName(
  st: WaClientState,
  senderJid: string | undefined,
  pushName?: string | null
): string {
  const cleanPush =
    pushName && !isSyntheticGroupName(pushName) && !isGenericWaName(pushName)
      ? pushName
      : undefined;
  if (senderJid?.endsWith("@g.us")) {
    return cleanPush || "WhatsApp User";
  }
  if (!senderJid) return cleanPush || "WhatsApp User";
  const phoneJid = senderJid.endsWith("@lid")
    ? st.lidToPn.get(senderJid)
    : senderJid;
  if (
    st.phoneNumber &&
    (senderJid.startsWith(`${st.phoneNumber}@`) ||
      senderJid.startsWith(`${st.phoneNumber}:`) ||
      (phoneJid && phoneJid.startsWith(`${st.phoneNumber}@`)))
  ) {
    return st.pushName || cleanPush || "You";
  }
  const chatName =
    st.chats.get(senderJid)?.name ||
    (phoneJid ? st.chats.get(phoneJid)?.name : undefined);
  const cleanChatName =
    chatName &&
    !isSyntheticGroupName(chatName) &&
    !isGenericWaName(chatName) &&
    !/^\+?\d[\d\s-]{6,}$/.test(chatName)
      ? chatName
      : undefined;
  return (
    st.contacts.get(senderJid) ||
    (phoneJid ? st.contacts.get(phoneJid) : undefined) ||
    cleanPush ||
    cleanChatName ||
    formatPhoneFromJid(senderJid, st.lidToPn)
  );
}

function resolveTextMentions(st: WaClientState, text: string): string {
  if (!text || !text.includes("@")) return text;
  return text.replace(/@(\d{7,20})\b/g, (full, digits: string) => {
    const lidJid = `${digits}@lid`;
    const pnCandidate = `${digits}@s.whatsapp.net`;
    const mappedPn = st.lidToPn.get(lidJid);
    const phoneJid = mappedPn || pnCandidate;

    if (
      st.phoneNumber &&
      (digits === st.phoneNumber ||
        (mappedPn && mappedPn.startsWith(`${st.phoneNumber}@`)))
    ) {
      return `@${st.pushName || "You"}`;
    }

    const contactName =
      st.contacts.get(lidJid) ||
      st.contacts.get(phoneJid) ||
      st.chats.get(lidJid)?.name ||
      st.chats.get(phoneJid)?.name;
    if (
      contactName &&
      !isGenericWaName(contactName) &&
      !isSyntheticGroupName(contactName)
    ) {
      return `@${contactName}`;
    }

    if (mappedPn) {
      const formatted = formatPhoneFromJid(mappedPn, st.lidToPn);
      if (formatted && !isGenericWaName(formatted)) {
        return `@${formatted}`;
      }
    }
    return full;
  });
}

function unwrapInnerMessage(m: WAMessage["message"]): WAMessage["message"] {
  let curr = m;
  for (let i = 0; i < 4 && curr; i++) {
    if (curr.ephemeralMessage?.message) curr = curr.ephemeralMessage.message;
    else if (curr.viewOnceMessage?.message) curr = curr.viewOnceMessage.message;
    else if (curr.viewOnceMessageV2?.message) curr = curr.viewOnceMessageV2.message;
    else if (curr.viewOnceMessageV2Extension?.message)
      curr = curr.viewOnceMessageV2Extension.message;
    else if (curr.documentWithCaptionMessage?.message)
      curr = curr.documentWithCaptionMessage.message;
    else if (curr.editedMessage?.message?.protocolMessage?.editedMessage)
      curr = curr.editedMessage.message.protocolMessage.editedMessage;
    else break;
  }
  return curr;
}

function extractMessageContent(msg: WAMessage): {
  text: string;
  mediaType?: "image" | "document" | "video" | "audio";
  fileName?: string;
  mimeType?: string;
  hasMedia: boolean;
  quotedText?: string;
  skip?: boolean;
} {
  const m = unwrapInnerMessage(msg.message);
  if (!m) return { text: "", hasMedia: false, skip: true };
  if (m.protocolMessage && !m.protocolMessage.editedMessage) {
    return { text: "", hasMedia: false, skip: true };
  }
  if (m.reactionMessage?.key?.id) {
    return {
      text: m.reactionMessage.text || "",
      hasMedia: false,
      skip: true,
    };
  }

  const contextInfo =
    m.extendedTextMessage?.contextInfo ||
    m.imageMessage?.contextInfo ||
    m.documentMessage?.contextInfo ||
    m.videoMessage?.contextInfo;
  const quotedText =
    contextInfo?.quotedMessage?.conversation ||
    contextInfo?.quotedMessage?.extendedTextMessage?.text ||
    contextInfo?.quotedMessage?.imageMessage?.caption ||
    undefined;

  if (m.conversation) {
    return { text: m.conversation, hasMedia: false, quotedText };
  }
  if (m.extendedTextMessage?.text) {
    return { text: m.extendedTextMessage.text, hasMedia: false, quotedText };
  }
  if (m.imageMessage) {
    return {
      text: m.imageMessage.caption || "",
      mediaType: "image",
      mimeType: m.imageMessage.mimetype || "image/jpeg",
      hasMedia: true,
      quotedText,
    };
  }
  if (m.documentMessage) {
    return {
      text: m.documentMessage.caption || "",
      mediaType: "document",
      fileName: m.documentMessage.fileName || "Document",
      mimeType: m.documentMessage.mimetype || "application/octet-stream",
      hasMedia: true,
      quotedText,
    };
  }
  if (m.videoMessage) {
    return {
      text: m.videoMessage.caption || "",
      mediaType: "video",
      mimeType: m.videoMessage.mimetype || "video/mp4",
      hasMedia: true,
      quotedText,
    };
  }
  if (m.audioMessage) {
    return {
      text: "",
      mediaType: "audio",
      mimeType: m.audioMessage.mimetype || "audio/ogg",
      hasMedia: true,
      quotedText,
    };
  }
  if (m.stickerMessage) {
    return {
      text: "",
      mediaType: "image",
      mimeType: m.stickerMessage.mimetype || "image/webp",
      hasMedia: true,
      quotedText,
    };
  }
  if (m.reactionMessage?.text) {
    return {
      text: `Reacted ${m.reactionMessage.text}`,
      hasMedia: false,
      skip: true,
    };
  }
  if (m.contactMessage?.displayName) {
    return { text: `Contact: ${m.contactMessage.displayName}`, hasMedia: false };
  }
  if (m.locationMessage) {
    return { text: "Shared a location", hasMedia: false };
  }
  const hydrated =
    m.templateMessage?.hydratedTemplate ||
    m.templateMessage?.hydratedFourRowTemplate;
  if (hydrated) {
    const parts = [
      hydrated.hydratedTitleText,
      hydrated.hydratedContentText,
      hydrated.hydratedFooterText,
    ]
      .map((s) => (s || "").trim())
      .filter(Boolean);
    const caption = parts.join("\n");
    if (hydrated.imageMessage) {
      return {
        text: caption,
        mediaType: "image",
        mimeType: hydrated.imageMessage.mimetype || "image/jpeg",
        hasMedia: true,
        quotedText,
      };
    }
    if (hydrated.documentMessage) {
      return {
        text: caption,
        mediaType: "document",
        fileName: hydrated.documentMessage.fileName || "Document",
        mimeType: hydrated.documentMessage.mimetype || "application/octet-stream",
        hasMedia: true,
        quotedText,
      };
    }
    if (hydrated.videoMessage) {
      return {
        text: caption,
        mediaType: "video",
        mimeType: hydrated.videoMessage.mimetype || "video/mp4",
        hasMedia: true,
        quotedText,
      };
    }
    if (caption) return { text: caption, hasMedia: false, quotedText };
  }
  if (m.interactiveMessage) {
    const im = m.interactiveMessage;
    const firstCard = im.carouselMessage?.cards?.[0];
    const parts = [
      im.header?.title,
      im.body?.text,
      firstCard?.header?.title,
      firstCard?.body?.text,
      im.footer?.text,
    ]
      .map((s) => (s || "").trim())
      .filter(Boolean);
    const caption = parts.join("\n");
    const mediaHeader = im.header || firstCard?.header;
    if (mediaHeader?.imageMessage) {
      return {
        text: caption,
        mediaType: "image",
        mimeType: mediaHeader.imageMessage.mimetype || "image/jpeg",
        hasMedia: true,
        quotedText,
      };
    }
    if (mediaHeader?.documentMessage) {
      return {
        text: caption,
        mediaType: "document",
        fileName: mediaHeader.documentMessage.fileName || "Document",
        mimeType: mediaHeader.documentMessage.mimetype || "application/octet-stream",
        hasMedia: true,
        quotedText,
      };
    }
    if (mediaHeader?.videoMessage) {
      return {
        text: caption,
        mediaType: "video",
        mimeType: mediaHeader.videoMessage.mimetype || "video/mp4",
        hasMedia: true,
        quotedText,
      };
    }
    if (caption) return { text: caption, hasMedia: false, quotedText };
  }
  if (m.buttonsMessage) {
    const bm = m.buttonsMessage;
    const caption = [bm.contentText, bm.footerText]
      .map((s) => (s || "").trim())
      .filter(Boolean)
      .join("\n");
    if (bm.imageMessage) {
      return {
        text: caption,
        mediaType: "image",
        mimeType: bm.imageMessage.mimetype || "image/jpeg",
        hasMedia: true,
        quotedText,
      };
    }
    if (caption) return { text: caption, hasMedia: false, quotedText };
  }
  if (m.listMessage) {
    const lm = m.listMessage;
    const caption = [lm.title, lm.description, lm.footerText]
      .map((s) => (s || "").trim())
      .filter(Boolean)
      .join("\n");
    if (caption) return { text: caption, hasMedia: false, quotedText };
  }
  const replyText =
    m.templateButtonReplyMessage?.selectedDisplayText ||
    m.buttonsResponseMessage?.selectedDisplayText ||
    m.listResponseMessage?.title;
  if (replyText) {
    return { text: replyText, hasMedia: false, quotedText };
  }
  return { text: "", hasMedia: false, skip: true };
}

function applyReactionToMessage(
  st: WaClientState,
  jidHint: string,
  targetId: string,
  emoji: string,
  isFromMe: boolean,
  actorName?: string
) {
  let matchedJid: string | null = null;
  let list = st.messages.get(jidHint);
  let idx = list ? list.findIndex((x) => x.id === targetId) : -1;

  if (idx === -1) {
    for (const [candidateJid, msgs] of st.messages.entries()) {
      const found = msgs.findIndex((x) => x.id === targetId);
      if (found !== -1) {
        matchedJid = candidateJid;
        list = msgs;
        idx = found;
        break;
      }
    }
  } else {
    matchedJid = jidHint;
  }

  if (!matchedJid || !list || idx === -1) return;

  const target = list[idx];
  const nextReactions = emoji
    ? Array.from(new Set([...(target.reactions || []), emoji]))
    : target.reactions || [];
  const updated = [...list];
  updated[idx] = { ...target, reactions: nextReactions };
  st.messages.set(matchedJid, updated);

  if (emoji) {
    const prevChat = st.chats.get(matchedJid);
    const actor = isFromMe ? "You" : actorName || prevChat?.name || "Someone";
    const snippet = (target.text || target.mediaType || "message").slice(0, 36);
    if (prevChat) {
      st.chats.set(matchedJid, {
        ...prevChat,
        lastMessageText: `${actor} reacted ${emoji} to: "${snippet}"`,
        lastMessageAt: Math.max(prevChat.lastMessageAt, Date.now()),
      });
    }
  }
}

function recordIncomingMessage(
  st: WaClientState,
  msg: WAMessage,
  incrementUnread = false
) {
  const jid = msg.key?.remoteJid;
  const id = msg.key?.id;
  if (!isAllowedChatJid(jid) || !id) return;

  const unwrapped = unwrapInnerMessage(msg.message);
  if (unwrapped?.reactionMessage?.key?.id) {
    applyReactionToMessage(
      st,
      jid,
      unwrapped.reactionMessage.key.id,
      unwrapped.reactionMessage.text || "",
      Boolean(msg.key?.fromMe),
      msg.pushName || undefined
    );
    return;
  }

  const parsed = extractMessageContent(msg);
  if (parsed.skip) return;
  const tsSec = Number(msg.messageTimestamp || Math.floor(Date.now() / 1000));
  const tsMs = tsSec > 1e12 ? tsSec : tsSec * 1000;

  const keyMeta = msg.key as
    | {
        senderPn?: string;
        remoteJidAlt?: string;
        participant?: string;
        participantAlt?: string;
      }
    | undefined;
  const topParticipant = (msg as { participant?: string | null } | undefined)?.participant || undefined;
  const senderPn = keyMeta?.senderPn || keyMeta?.remoteJidAlt;
  const participant = keyMeta?.participant || topParticipant;
  const participantAlt = keyMeta?.participantAlt;
  const senderJid =
    participant ||
    (senderPn && (senderPn.endsWith("@s.whatsapp.net") || senderPn.endsWith("@lid"))
      ? senderPn
      : undefined) ||
    (msg.key?.fromMe && st.phoneNumber
      ? `${st.phoneNumber}@s.whatsapp.net`
      : jid.endsWith("@g.us")
      ? undefined
      : jid);
  if (participant?.endsWith("@lid") && participantAlt?.endsWith("@s.whatsapp.net")) {
    st.lidToPn.set(participant, participantAlt);
  } else if (participant?.endsWith("@s.whatsapp.net") && participantAlt?.endsWith("@lid")) {
    st.lidToPn.set(participantAlt, participant);
  }
  if (senderJid?.endsWith("@lid") && senderPn?.endsWith("@s.whatsapp.net")) {
    st.lidToPn.set(senderJid, senderPn);
  }

  const embeddedReactions = Array.isArray(msg.reactions)
    ? Array.from(
        new Set(
          msg.reactions
            .map((r) => r?.text)
            .filter((t): t is string => Boolean(t))
        )
      )
    : [];

  const rawThumb =
    unwrapped?.imageMessage?.jpegThumbnail ||
    unwrapped?.videoMessage?.jpegThumbnail;
  let thumbnailDataUrl: string | undefined;
  if (rawThumb) {
    const b64 =
      typeof rawThumb === "string"
        ? rawThumb
        : Buffer.from(rawThumb).toString("base64");
    if (b64) {
      thumbnailDataUrl = `data:image/jpeg;base64,${b64}`;
    }
  }

  const item: WaMessageItem = {
    id,
    jid,
    senderJid,
    fromMe: Boolean(msg.key?.fromMe),
    senderName: resolveSenderName(st, senderJid, msg.pushName),
    text: parsed.text,
    timestamp: tsMs,
    status: typeof msg.status === "number" ? msg.status : msg.key?.fromMe ? 1 : undefined,
    reactions: embeddedReactions.length > 0 ? embeddedReactions : undefined,
    mediaType: parsed.mediaType,
    fileName: parsed.fileName,
    mimeType: parsed.mimeType,
    hasMedia: parsed.hasMedia,
    thumbnailDataUrl,
    originalUrl: parsed.hasMedia
      ? `/api/whatsapp?downloadJid=${encodeURIComponent(jid)}&messageId=${encodeURIComponent(id)}`
      : undefined,
    mediaStatus: parsed.hasMedia ? "pending" : undefined,
    quotedText: parsed.quotedText,
  };

  st.rawMessages.set(`${jid}::${id}`, msg);
  if (parsed.hasMedia && st.ownerEmail) {
    writeDiskMediaRef(st.ownerEmail, `${jid}::${id}`, msg);
  }

  if (parsed.mediaType === "image") {
    const imgMsg = unwrapped?.imageMessage;
    console.info("[WhatsApp Media] Incoming image message", {
      messageId: id,
      remoteJid: jid,
      messageType: incrementUnread ? "notify" : "append/history",
      hasImageMessage: Boolean(imgMsg),
      hasJpegThumbnail: Boolean(imgMsg?.jpegThumbnail),
      jpegThumbnailBytes: imgMsg?.jpegThumbnail
        ? typeof imgMsg.jpegThumbnail === "string"
          ? Buffer.from(imgMsg.jpegThumbnail, "base64").length
          : Buffer.from(imgMsg.jpegThumbnail).length
        : 0,
      hasMediaKey: Boolean(imgMsg?.mediaKey && imgMsg.mediaKey.length > 0),
      hasDirectPath: Boolean(imgMsg?.directPath),
      hasCompleteWAMessage: Boolean(msg?.key && msg?.message),
      mimeType: parsed.mimeType,
    });
  }

  const list = st.messages.get(jid) || [];
  const existingIdx = list.findIndex((x) => x.id === id);
  if (existingIdx === -1) {
    const next = [...list, item].sort((a, b) => a.timestamp - b.timestamp);
    st.messages.set(jid, next.slice(-150));
  } else {
    const updated = [...list];
    const prev = updated[existingIdx];
    updated[existingIdx] = {
      ...prev,
      senderJid: item.senderJid || prev.senderJid,
      senderName:
        item.senderName !== "WhatsApp User" ? item.senderName : prev.senderName,
      status:
        typeof msg.status === "number"
          ? Math.max(prev.status ?? 0, msg.status)
          : prev.status,
      reactions:
        embeddedReactions.length > 0
          ? Array.from(new Set([...(prev.reactions || []), ...embeddedReactions]))
          : prev.reactions,
    };
    st.messages.set(jid, updated);
  }

  const prevChat = st.chats.get(jid);
  const pnJid = jid.endsWith("@lid") ? st.lidToPn?.get(jid) : jid;
  const savedContactName =
    st.contacts.get(jid) || (pnJid ? st.contacts.get(pnJid) : undefined);
  const shouldIncrementUnread =
    incrementUnread && !msg.key?.fromMe && existingIdx === -1;
  const sentFromAnotherDevice = Boolean(incrementUnread && msg.key?.fromMe);
  st.chats.set(jid, {
    jid,
    name:
      savedContactName ||
      (prevChat?.name && prevChat.name !== jid.split("@")[0]
        ? prevChat.name
        : !msg.key?.fromMe && msg.pushName
        ? msg.pushName
        : prevChat?.name || jid.split("@")[0]),
    avatarUrl: prevChat?.avatarUrl ?? st.profilePics?.get(jid) ?? null,
    unreadCount: sentFromAnotherDevice
      ? 0
      : shouldIncrementUnread
      ? (prevChat?.unreadCount || 0) + 1
      : prevChat?.unreadCount || 0,
    lastMessageText: parsed.text || (parsed.mediaType ? parsed.mediaType : prevChat?.lastMessageText || ""),
    lastMessageAt: Math.max(prevChat?.lastMessageAt || 0, tsMs),
    isGroup: jid.endsWith("@g.us"),
    isPinned: prevChat?.isPinned,
    isArchived: prevChat?.isArchived,
  });
  if (sentFromAnotherDevice) {
    clearChatUnread(st, jid);
  }
}

function resolveMappedJids(st: WaClientState, jid: string): string[] {
  const targets = new Set<string>([jid]);
  if (jid.endsWith("@lid")) {
    const pn = st.lidToPn.get(jid);
    if (pn) targets.add(pn);
  } else if (jid.endsWith("@s.whatsapp.net")) {
    for (const [lid, pn] of st.lidToPn.entries()) {
      if (pn === jid) targets.add(lid);
    }
  }
  return Array.from(targets);
}

function clearChatUnread(st: WaClientState, jid: string) {
  for (const targetJid of resolveMappedJids(st, jid)) {
    const existing = st.chats.get(targetJid);
    if (existing && existing.unreadCount !== 0) {
      st.chats.set(targetJid, { ...existing, unreadCount: 0 });
    }
  }
}

const lastAppStateSyncMap = new Map<string, number>();

function reconcileReadFromLastMessages(st: WaClientState): boolean {
  let changed = false;
  for (const [chatJid, chat] of st.chats.entries()) {
    if (!chat.unreadCount || chat.unreadCount <= 0) continue;
    const msgs = st.messages.get(chatJid);
    if (msgs && msgs.length > 0 && msgs[msgs.length - 1].fromMe) {
      clearChatUnread(st, chatJid);
      changed = true;
    }
  }
  return changed;
}

function maybeBackgroundSyncReadState(userEmail: string, st: WaClientState) {
  if (st.status !== "connected" || !st.socket) return;
  const key = userEmail.toLowerCase();
  const now = Date.now();
  const last = lastAppStateSyncMap.get(key) || 0;
  if (now - last < 25_000) return;
  lastAppStateSyncMap.set(key, now);
  void st.socket
    .resyncAppState(["regular_low", "regular_high"], false)
    .then(() => {
      if (reconcileReadFromLastMessages(st)) {
        scheduleSaveStore(userEmail, st);
      }
    })
    .catch(() => null);
}

export async function syncWhatsAppGroupParticipants(
  userEmail: string,
  jid?: string | null
): Promise<void> {
  const st = getOrCreateState(userEmail);
  hydrateLidMappingsFromDisk(userEmail, st);
  if (!jid?.endsWith("@g.us")) return;
  if (!st.socket || st.status !== "connected") return;
  try {
    const metadata = await st.socket.groupMetadata(jid);
    for (const participant of metadata.participants || []) {
      const participantInfo = participant as typeof participant & {
        phoneNumber?: string | null;
        lid?: string | null;
      };
      const id = participantInfo.id;
      if (!id) continue;
      const name = participantInfo.name || participantInfo.notify || participantInfo.verifiedName;
      if (participantInfo.lid && id.endsWith("@s.whatsapp.net")) {
        st.lidToPn.set(participantInfo.lid, id);
      }
      if (participantInfo.phoneNumber) {
        const phoneJid = participantInfo.phoneNumber.includes("@")
          ? participantInfo.phoneNumber
          : `${participantInfo.phoneNumber}@s.whatsapp.net`;
        st.lidToPn.set(id, phoneJid);
        if (participantInfo.lid) st.lidToPn.set(participantInfo.lid, phoneJid);
        if (name) st.contacts.set(phoneJid, name);
      }
      if (name) {
        st.contacts.set(id, name);
        if (participantInfo.lid) st.contacts.set(participantInfo.lid, name);
      }
    }

    // Also query Baileys' internal signalRepository lidMapping if available
    const lidMapping = (
      st.socket as unknown as {
        signalRepository?: { lidMapping?: { getPNForLID?: (lid: string) => Promise<string | null> } };
      }
    )?.signalRepository?.lidMapping;
    if (lidMapping?.getPNForLID) {
      const existingMsgs = st.messages.get(jid) || [];
      const lidsToResolve = new Set<string>();
      for (const m of existingMsgs) {
        if (m.senderJid?.endsWith("@lid") && !st.lidToPn.has(m.senderJid)) {
          lidsToResolve.add(m.senderJid);
        }
        const mentionMatches = (m.text || "").matchAll(/@(\d{7,20})\b/g);
        for (const match of mentionMatches) {
          const lid = `${match[1]}@lid`;
          if (!st.lidToPn.has(lid)) lidsToResolve.add(lid);
        }
      }
      await Promise.all(
        Array.from(lidsToResolve).map(async (lid) => {
          try {
            const pn = await lidMapping.getPNForLID?.(lid);
            if (pn) {
              const pnJid = pn.includes("@") ? pn : `${pn}@s.whatsapp.net`;
              st.lidToPn.set(lid, pnJid);
            }
          } catch {
            // ignore missing mapping
          }
        })
      );
    }

    // Reprocess messages already received by the socket so old generic labels
    // such as "WhatsApp User" are replaced with pushName/contact names.
    for (const [messageKey, rawMessage] of st.rawMessages.entries()) {
      if (messageKey.startsWith(`${jid}::`)) {
        recordIncomingMessage(st, rawMessage);
      }
    }
    const storedList = st.messages.get(jid);
    if (storedList && storedList.length > 0) {
      st.messages.set(
        jid,
        storedList.map((m) => ({
          ...m,
          senderName: m.fromMe
            ? "You"
            : resolveSenderName(
                st,
                m.senderJid,
                isGenericWaName(m.senderName) || isSyntheticGroupName(m.senderName)
                  ? undefined
                  : m.senderName
              ),
        }))
      );
    }
    scheduleSaveStore(userEmail, st);
  } catch {
    // Group metadata can be unavailable while reconnecting or due to privacy.
  }
}

export async function connectWhatsApp(
  userEmail: string,
  pairingPhone?: string,
  forceReconnect = false
): Promise<void> {
  const st = getOrCreateState(userEmail);
  const cleanPhone = pairingPhone ? pairingPhone.replace(/[^0-9]/g, "") : "";
  if (cleanPhone && cleanPhone.length < 8) {
    throw new Error("Enter a valid phone number with country code (e.g. 919876543210).");
  }

  if ((cleanPhone || forceReconnect) && st.status !== "connected") {
    if (st.socket) {
      try {
        st.socket.end(undefined);
      } catch {
        // ignore
      }
      st.socket = null;
    }
    st.status = "disconnected";
    st.isConnecting = false;
  }

  if (st.isConnecting) return;
  if (st.socket && (st.status === "connecting" || st.status === "connected" || st.status === "qr")) {
    return;
  }
  st.isConnecting = true;

  const authDir = getAuthDir(userEmail);
  if (cleanPhone || !hasSavedWhatsAppSession(userEmail)) {
    st.everConnected = false;
    st.phoneNumber = null;
    st.pushName = null;
    st.myAvatarUrl = null;
    st.chats.clear();
    st.contacts.clear();
    st.lidToPn.clear();
    st.profilePics.clear();
    st.messages.clear();
    st.rawMessages.clear();
    st.mediaCache.clear();
  }
  if (cleanPhone) {
    fs.rmSync(authDir, { recursive: true, force: true });
    fs.mkdirSync(authDir, { recursive: true });
  }

  st.status = "connecting";
  st.lastError = null;
  st.qrDataUrl = null;
  st.pairingCode = null;

  let sock: WASocket;
  let state: Awaited<ReturnType<typeof useMultiFileAuthState>>["state"];
  let saveCreds: Awaited<ReturnType<typeof useMultiFileAuthState>>["saveCreds"];
  try {
    // eslint-disable-next-line react-hooks/rules-of-hooks
    const authRes = await useMultiFileAuthState(authDir);
    state = authRes.state;
    saveCreds = authRes.saveCreds;
    const { version } = await Promise.race([
      fetchLatestBaileysVersion(),
      new Promise<never>((_, reject) =>
        setTimeout(() => reject(new Error("WA version timeout")), 3000)
      ),
    ]).catch(() => ({
      version: [2, 3000, 1015901307] as [number, number, number],
    }));

    sock = makeWASocket({
      version,
      auth: state,
      logger: pino({ level: "silent" }) as unknown as NonNullable<Parameters<typeof makeWASocket>[0]["logger"]>,
      printQRInTerminal: false,
      browser: Browsers.ubuntu("Chrome"),
      syncFullHistory: false,
      markOnlineOnConnect: true,
      keepAliveIntervalMs: 25_000,
      connectTimeoutMs: 60_000,
      getMessage: async (key) => {
        const jid = key.remoteJid || "";
        const id = key.id || "";
        const direct = st.rawMessages.get(`${jid}::${id}`);
        if (direct?.message) return direct.message;
        for (const [k, v] of st.rawMessages.entries()) {
          if (k.endsWith(`::${id}`) && v.message) return v.message;
        }
        return undefined;
      },
    });
    st.socket = sock;
  } finally {
    st.isConnecting = false;
  }

  const fetchAvatar = (jid: string) => fetchAvatarForState(userEmail, st, jid);

  let pairingRequested = false;

  sock.ev.on("creds.update", async () => {
    await saveCreds();
  });

  sock.ev.on("connection.update", async (update) => {
    if (st.socket && st.socket !== sock) return;
    const { connection, lastDisconnect, qr } = update;
    if (qr) {
      if (state.creds.registered) {
        return;
      }
      if (cleanPhone && !pairingRequested) {
        pairingRequested = true;
        try {
          // Small delay ensures Noise handshake is fully ready for pairing code
          await new Promise((r) => setTimeout(r, 1200));
          const code = await sock.requestPairingCode(cleanPhone);
          st.pairingCode = code;
          st.status = "qr";
        } catch (err) {
          st.lastError =
            err instanceof Error ? err.message : "Failed to generate pairing code";
        }
      } else if (!cleanPhone) {
        st.status = "qr";
        st.qrDataUrl = await QRCode.toDataURL(qr, { width: 260, margin: 1 });
      }
    }
    if (connection === "open") {
      st.status = "connected";
      st.everConnected = true;
      st.qrDataUrl = null;
      st.pairingCode = null;
      st.lastError = null;
      const rawId = sock.user?.id || "";
      st.phoneNumber = rawId.split(":")[0] || null;
      st.pushName = sock.user?.name || null;
      reconcileReadFromLastMessages(st);
      saveStoreNow(userEmail, st);
      lastAppStateSyncMap.set(userEmail.toLowerCase(), Date.now());
      void sock
        .resyncAppState(["regular", "regular_low", "regular_high"], false)
        .then(() => {
          reconcileReadFromLastMessages(st);
          scheduleSaveStore(userEmail, st);
        })
        .catch(() => null);
      if (st.phoneNumber && (!st.myAvatarUrl || isAvatarUrlExpired(st.myAvatarUrl))) {
        const myJid = `${st.phoneNumber}@s.whatsapp.net`;
        sock
          .profilePictureUrl(myJid, "image")
          .then((u) => {
            if (u) {
              st.myAvatarUrl = u;
              scheduleSaveStore(userEmail, st);
            }
          })
          .catch(() => null);
      }
      // Fetch/refresh avatars for top recent chats in rate-limited batches
      scheduleAvatarBatchSync(userEmail, st, 80);
    } else if (connection === "close") {
      const code = (
        lastDisconnect?.error as { output?: { statusCode?: number } } | undefined
      )?.output?.statusCode;
      const loggedOut = code === DisconnectReason.loggedOut;
      const connectionReplaced = code === DisconnectReason.connectionReplaced;
      const restartRequired = code === DisconnectReason.restartRequired;
      st.socket = null;
      if (loggedOut) {
        const timerKey = userEmail.toLowerCase();
        const pendingTimer = saveTimers.get(timerKey);
        if (pendingTimer) {
          clearTimeout(pendingTimer);
          saveTimers.delete(timerKey);
        }
        st.status = "disconnected";
        st.everConnected = false;
        st.qrDataUrl = null;
        st.pairingCode = null;
        st.phoneNumber = null;
        st.pushName = null;
        st.myAvatarUrl = null;
        st.chats.clear();
        st.contacts.clear();
        st.lidToPn.clear();
        st.profilePics.clear();
        st.messages.clear();
        st.rawMessages.clear();
        st.mediaCache.clear();
        fs.rmSync(authDir, { recursive: true, force: true });
      } else if (connectionReplaced) {
        st.status = "disconnected";
        st.lastError = "WhatsApp session is active in another connection. Click Retry to reconnect here.";
      } else if (restartRequired || !st.pairingCode) {
        // Keep status as 'connecting' on transient drops so UI doesn't flash back to QR
        st.status = "connecting";
        st.qrDataUrl = null;
        setTimeout(() => {
          void saveCreds().catch(() => null).finally(() => {
            void connectWhatsApp(userEmail);
          });
        }, 1200);
      } else {
        st.status = "disconnected";
      }
    }
  });

  const applyContactNames = (
    list: Array<{
      id?: string;
      lid?: string | null;
      phoneNumber?: string | null;
      name?: string | null;
      notify?: string | null;
      verifiedName?: string | null;
      imgUrl?: string | null;
    }>
  ) => {
    for (const c of list) {
      const savedName = (c.name || c.verifiedName || "").trim();
      const notifyName = (c.notify || "").trim();
      if (c.lid && c.id && c.id.endsWith("@s.whatsapp.net")) {
        st.lidToPn.set(c.lid, c.id);
      }
      if (c.lid && c.phoneNumber) {
        st.lidToPn.set(c.lid, c.phoneNumber);
      }
      const applyNameToTarget = (targetId: string, isSaved: boolean, nameVal: string) => {
        if (!nameVal) return;
        if (isSaved) {
          // Only saved phonebook / verified names belong in st.contacts
          st.contacts.set(targetId, nameVal);
          const existingChat = st.chats.get(targetId);
          if (existingChat) {
            st.chats.set(targetId, { ...existingChat, name: nameVal });
          }
        } else {
          // notify / pushName only fills missing or raw-digit chat names
          const existingChat = st.chats.get(targetId);
          if (
            existingChat &&
            (!existingChat.name || /^\d{10,18}$/.test(existingChat.name))
          ) {
            st.chats.set(targetId, { ...existingChat, name: nameVal });
          }
        }
      };
      const bestName = savedName || notifyName;
      const isSaved = Boolean(savedName);
      if (bestName && c.id) {
        applyNameToTarget(c.id, isSaved, bestName);
      }
      if (bestName && c.lid) {
        applyNameToTarget(c.lid, isSaved, bestName);
      }
      if (bestName && c.phoneNumber) {
        const phoneJid = c.phoneNumber.includes("@")
          ? c.phoneNumber
          : `${c.phoneNumber}@s.whatsapp.net`;
        applyNameToTarget(phoneJid, isSaved, bestName);
        if (c.lid) st.lidToPn.set(c.lid, phoneJid);
      }
      const targetJids = [c.id, c.lid].filter((x): x is string => Boolean(x));
      if (c.imgUrl === "changed") {
        for (const tj of targetJids) {
          void fetchAvatarForState(userEmail, st, tj, true);
        }
      } else if (c.imgUrl && /^https?:\/\//i.test(c.imgUrl) && !isAvatarUrlExpired(c.imgUrl)) {
        for (const tj of targetJids) {
          st.profilePics.set(tj, c.imgUrl);
          const existing = st.chats.get(tj);
          if (existing) st.chats.set(tj, { ...existing, avatarUrl: c.imgUrl });
        }
      }
    }
  };

  sock.ev.on("contacts.upsert", applyContactNames);
  sock.ev.on("contacts.update", applyContactNames);
  sock.ev.on(
    "lid-mapping.update" as never,
    ((mapping: { lid?: string; pn?: string } | Array<{ lid?: string; pn?: string }>) => {
      const items = Array.isArray(mapping) ? mapping : [mapping];
      for (const item of items) {
        if (item?.lid && item?.pn) {
          const pnJid = item.pn.includes("@") ? item.pn : `${item.pn}@s.whatsapp.net`;
          st.lidToPn.set(item.lid, pnJid);
          const savedName = st.contacts.get(pnJid);
          const existingLidChat = st.chats.get(item.lid);
          if (savedName && existingLidChat) {
            st.chats.set(item.lid, { ...existingLidChat, name: savedName });
          }
          if (existingLidChat && !st.profilePics.get(item.lid)) {
            void fetchAvatarForState(userEmail, st, item.lid);
          }
        }
      }
    }) as never
  );

  sock.ev.on("messaging-history.set", ({ chats, contacts, messages }) => {
    if (Array.isArray(contacts)) {
      applyContactNames(contacts);
    }
    for (const c of chats) {
      if (!isAllowedChatJid(c.id)) continue;
      const prev = st.chats.get(c.id);
      const ts = Number(c.conversationTimestamp || 0) * 1000;
      const contactName = st.contacts.get(c.id);
      st.chats.set(c.id, {
        jid: c.id,
        name: contactName || c.name || prev?.name || c.id.split("@")[0],
        avatarUrl: st.profilePics.get(c.id) ?? prev?.avatarUrl ?? null,
        unreadCount:
          typeof c.unreadCount === "number"
            ? Math.max(0, c.unreadCount)
            : prev?.unreadCount || 0,
        lastMessageText: prev?.lastMessageText || "",
        lastMessageAt: Math.max(prev?.lastMessageAt || 0, ts),
        isGroup: c.id.endsWith("@g.us"),
        isPinned: Boolean(c.pinned) || prev?.isPinned,
        isArchived: Boolean(c.archived) || prev?.isArchived,
      });
      if (typeof c.unreadCount === "number" && c.unreadCount <= 0) {
        clearChatUnread(st, c.id);
      }
    }
    scheduleAvatarBatchSync(userEmail, st, 80);
    console.info("[WhatsApp Media] messaging-history.set received", {
      userEmail,
      chatsCount: chats.length,
      messagesCount: messages.length,
    });
    for (const m of messages) {
      recordIncomingMessage(st, m);
    }
    scheduleSaveStore(userEmail, st);
  });

  sock.ev.on("chats.upsert", (chats) => {
    for (const c of chats) {
      if (!isAllowedChatJid(c.id)) continue;
      const prev = st.chats.get(c.id);
      const ts = Number(c.conversationTimestamp || 0) * 1000;
      const contactName = st.contacts.get(c.id);
      st.chats.set(c.id, {
        jid: c.id,
        name: contactName || c.name || prev?.name || c.id.split("@")[0],
        avatarUrl: st.profilePics.get(c.id) ?? prev?.avatarUrl ?? null,
        unreadCount:
          c.unreadCount === null || c.unreadCount === 0
            ? 0
            : c.unreadCount === -1
            ? Math.max(1, prev?.unreadCount ?? 0)
            : typeof c.unreadCount === "number"
            ? Math.max(0, c.unreadCount)
            : prev?.unreadCount ?? 0,
        lastMessageText: prev?.lastMessageText || "",
        lastMessageAt: Math.max(prev?.lastMessageAt || 0, ts),
        isGroup: c.id.endsWith("@g.us"),
        isPinned: c.pinned !== undefined ? Boolean(c.pinned) : prev?.isPinned,
        isArchived: c.archived !== undefined ? Boolean(c.archived) : prev?.isArchived,
      });
      if (c.unreadCount === null || (typeof c.unreadCount === "number" && c.unreadCount <= 0 && c.unreadCount !== -1)) {
        clearChatUnread(st, c.id);
      }
    }
    if (chats.length <= 5) {
      for (const c of chats) {
        if (isAllowedChatJid(c.id)) void fetchAvatar(c.id);
      }
    } else {
      scheduleAvatarBatchSync(userEmail, st, 80);
    }
    scheduleSaveStore(userEmail, st);
  });

  sock.ev.on("chats.update", (updates) => {
    for (const c of updates) {
      if (!c.id || !isAllowedChatJid(c.id)) continue;
      const candidateJids = resolveMappedJids(st, c.id);
      for (const targetJid of candidateJids) {
        const prev = st.chats.get(targetJid);
        if (!prev) continue;
        // Baileys emits unreadCount: null on initial sync when markReadAction.read === true,
        // unreadCount: 0 when marked read live, and unreadCount: -1 when marked unread.
        const nextUnread =
          c.unreadCount === null || c.unreadCount === 0
            ? 0
            : c.unreadCount === -1
            ? Math.max(1, prev.unreadCount)
            : typeof c.unreadCount === "number"
            ? Math.max(0, c.unreadCount)
            : prev.unreadCount;
        st.chats.set(targetJid, {
          ...prev,
          unreadCount: nextUnread,
          isPinned:
            c.pinned !== undefined ? Boolean(c.pinned) : prev.isPinned,
          isArchived:
            c.archived !== undefined ? Boolean(c.archived) : prev.isArchived,
        });
      }
      if (c.unreadCount === null || c.unreadCount === 0) {
        clearChatUnread(st, c.id);
      }
    }
    scheduleSaveStore(userEmail, st);
  });

  sock.ev.on("messages.upsert", ({ messages, type }) => {
    for (const m of messages) {
      recordIncomingMessage(st, m, type === "notify");
      const jid = m.key?.remoteJid;
      if (jid && jid !== "status@broadcast") {
        void fetchAvatar(jid);
      }
    }
    scheduleSaveStore(userEmail, st);
  });

  const updateMessageStatus = (jidHint: string, id: string, nextStatus: number) => {
    let targetJid: string | null = null;
    let list = st.messages.get(jidHint);
    let idx = list ? list.findIndex((x) => x.id === id) : -1;
    if (idx !== -1) {
      targetJid = jidHint;
    } else {
      for (const [candidateJid, msgs] of st.messages.entries()) {
        const found = msgs.findIndex((x) => x.id === id);
        if (found !== -1) {
          targetJid = candidateJid;
          list = msgs;
          idx = found;
          break;
        }
      }
    }
    if (!targetJid || !list || idx === -1) return;
    const prevStatus = list[idx].status ?? 1;
    if (nextStatus <= prevStatus) return;
    const updated = [...list];
    updated[idx] = { ...updated[idx], status: nextStatus };
    st.messages.set(targetJid, updated);
    scheduleSaveStore(userEmail, st);
  };

  sock.ev.on("messages.update", (updates) => {
    let touchedUnread = false;
    for (const u of updates) {
      const jid = u.key?.remoteJid;
      const id = u.key?.id;
      const nextStatus = u.update?.status;
      if (!jid || !id || typeof nextStatus !== "number") continue;
      updateMessageStatus(jid, id, nextStatus);
      // When an incoming message is marked READ/PLAYED on another device (e.g. phone), clear unread
      if (!u.key?.fromMe && nextStatus >= 4) {
        clearChatUnread(st, jid);
        touchedUnread = true;
      }
    }
    if (touchedUnread) {
      scheduleSaveStore(userEmail, st);
    }
  });

  sock.ev.on("message-receipt.update", (receipts) => {
    let touchedUnread = false;
    for (const item of receipts) {
      const jid = item.key?.remoteJid;
      const id = item.key?.id;
      const receipt = item.receipt;
      if (!jid || !id || !receipt) continue;
      const nextStatus = receipt.playedTimestamp
        ? 5
        : receipt.readTimestamp
        ? 4
        : receipt.receiptTimestamp
        ? 3
        : 0;
      if (nextStatus > 0) {
        updateMessageStatus(jid, id, nextStatus);
      }
      // read-self receipt: user read this incoming message on their phone/primary device
      if (!item.key?.fromMe && (receipt.readTimestamp || receipt.playedTimestamp)) {
        clearChatUnread(st, jid);
        touchedUnread = true;
      }
    }
    if (touchedUnread) {
      scheduleSaveStore(userEmail, st);
    }
  });

  sock.ev.on("messages.reaction", (reactions) => {
    for (const r of reactions) {
      const jid = r.key?.remoteJid;
      const targetId = r.key?.id;
      const emoji = r.reaction?.text || "";
      if (!jid || !targetId) continue;
      applyReactionToMessage(
        st,
        jid,
        targetId,
        emoji,
        Boolean(r.reaction?.key?.fromMe)
      );
    }
    scheduleSaveStore(userEmail, st);
  });
}

export async function sendWhatsAppReaction(
  userEmail: string,
  jid: string,
  messageId: string,
  emoji: string
) {
  const st = getOrCreateState(userEmail);
  if (!st.socket || st.status !== "connected") {
    throw new Error("WhatsApp is not connected.");
  }
  const raw = st.rawMessages.get(`${jid}::${messageId}`);
  const key = raw?.key || { remoteJid: jid, id: messageId, fromMe: false };
  await st.socket.sendMessage(jid, { react: { text: emoji, key } });
  const list = st.messages.get(jid);
  if (list) {
    const idx = list.findIndex((x) => x.id === messageId);
    if (idx !== -1) {
      const updated = [...list];
      const prev = updated[idx].reactions || [];
      updated[idx] = {
        ...updated[idx],
        reactions: emoji ? Array.from(new Set([...prev, emoji])) : prev,
      };
      st.messages.set(jid, updated);
      if (emoji) {
        const prevChat = st.chats.get(jid);
        const snippet = (updated[idx].text || "message").slice(0, 36);
        if (prevChat) {
          st.chats.set(jid, {
            ...prevChat,
            lastMessageText: `You reacted ${emoji} to: "${snippet}"`,
            lastMessageAt: Math.max(prevChat.lastMessageAt, Date.now()),
          });
        }
      }
    }
  }
}

export function hasSavedWhatsAppSession(userEmail: string): boolean {
  try {
    const credsPath = path.join(getAuthDir(userEmail), "creds.json");
    if (!fs.existsSync(credsPath)) return false;
    const raw = JSON.parse(fs.readFileSync(credsPath, "utf8")) as {
      registered?: boolean;
      me?: { id?: string };
    };
    return Boolean(raw?.registered || raw?.me?.id);
  } catch {
    return false;
  }
}

export async function disconnectWhatsApp(
  userEmail: string,
  logout = false
): Promise<void> {
  const st = getOrCreateState(userEmail);
  if (st.socket) {
    try {
      if (logout) {
        await st.socket.logout();
      } else {
        st.socket.end(undefined);
      }
    } catch {
      // ignore
    }
    st.socket = null;
  }
  st.status = "disconnected";
  st.qrDataUrl = null;
  st.pairingCode = null;
  if (logout) {
    const timerKey = userEmail.toLowerCase();
    const pendingTimer = saveTimers.get(timerKey);
    if (pendingTimer) {
      clearTimeout(pendingTimer);
      saveTimers.delete(timerKey);
    }
    st.everConnected = false;
    st.phoneNumber = null;
    st.pushName = null;
    st.myAvatarUrl = null;
    st.chats.clear();
    st.contacts.clear();
    st.lidToPn.clear();
    st.profilePics.clear();
    st.messages.clear();
    st.rawMessages.clear();
    st.mediaCache.clear();
    fs.rmSync(getAuthDir(userEmail), { recursive: true, force: true });
  }
}

export function getWhatsAppState(userEmail: string, jid?: string | null) {
  const st = getOrCreateState(userEmail);
  if (reconcileReadFromLastMessages(st)) {
    scheduleSaveStore(userEmail, st);
  }
  maybeBackgroundSyncReadState(userEmail, st);
  if (st.socket && st.status === "connected") {
    if (jid) {
      const activePic = st.profilePics.get(jid);
      if (!activePic || isAvatarUrlExpired(activePic)) {
        void fetchAvatarForState(userEmail, st, jid);
      }
    }
    scheduleAvatarBatchSync(userEmail, st, 40);
  }
  const chats = Array.from(st.chats.values())
    .filter((c) => isAllowedChatJid(c.jid))
    .map((c) => {
      const pnJid = c.jid.endsWith("@lid") ? st.lidToPn?.get(c.jid) : c.jid;
      const mappedName =
        (pnJid ? st.contacts?.get(pnJid) : undefined) ||
        st.contacts?.get(c.jid) ||
        c.name;
      const isRawDigits = /^\d{10,18}$/.test(mappedName || "");
      const phoneLabel = formatPhoneFromJid(c.jid, st.lidToPn);
      const rawAvatar = st.profilePics?.get(c.jid) ?? c.avatarUrl ?? null;
      const avatarUrl =
        rawAvatar && !isAvatarUrlExpired(rawAvatar) ? rawAvatar : null;
      return {
        ...c,
        name: !mappedName || isRawDigits ? phoneLabel : mappedName,
        phone: c.isGroup ? "Group" : phoneLabel,
        lastMessageText: resolveTextMentions(st, c.lastMessageText),
        avatarUrl,
      };
    })
    .sort((a, b) => {
      const pinDiff = Number(Boolean(b.isPinned)) - Number(Boolean(a.isPinned));
      if (pinDiff !== 0) return pinDiff;
      return b.lastMessageAt - a.lastMessageAt;
    });
  const totalUnread = chats.reduce(
    (sum, c) => sum + (!c.isArchived ? c.unreadCount || 0 : 0),
    0
  );
  const safeMyAvatarUrl =
    st.myAvatarUrl && !isAvatarUrlExpired(st.myAvatarUrl) ? st.myAvatarUrl : null;
  return {
    status: st.status,
    qrDataUrl: st.qrDataUrl,
    pairingCode: st.pairingCode,
    phoneNumber: st.phoneNumber,
    pushName: st.pushName,
    myAvatarUrl: safeMyAvatarUrl,
    everConnected: Boolean(st.everConnected),
    lastError: st.lastError,
    totalUnread,
    chats,
    messages: jid
      ? (st.messages.get(jid) || []).map((message) => {
          const rawMsg = !message.senderJid
            ? st.rawMessages.get(`${jid}::${message.id}`)
            : undefined;
          const rawKey = rawMsg?.key as { participant?: string; senderPn?: string } | undefined;
          const recoveredSenderJid =
            message.senderJid ||
            rawKey?.participant ||
            (rawMsg as { participant?: string } | undefined)?.participant ||
            rawKey?.senderPn;
          const recoveredPush =
            isGenericWaName(message.senderName) || isSyntheticGroupName(message.senderName)
              ? rawMsg?.pushName || undefined
              : message.senderName;
          return {
            ...message,
            senderJid: recoveredSenderJid,
            text: resolveTextMentions(st, message.text),
            quotedText: message.quotedText
              ? resolveTextMentions(st, message.quotedText)
              : undefined,
            senderName: message.fromMe
              ? "You"
              : resolveSenderName(st, recoveredSenderJid, recoveredPush),
          };
        })
      : undefined,
  };
}

export function getWhatsAppUnreadSummary(userEmail: string) {
  const st = getOrCreateState(userEmail);
  let totalUnread = 0;
  for (const c of st.chats.values()) {
    if (isAllowedChatJid(c.jid) && !c.isArchived) {
      totalUnread += c.unreadCount || 0;
    }
  }
  return { status: st.status, totalUnread };
}

export async function markWhatsAppChatRead(userEmail: string, jid: string) {
  const st = getOrCreateState(userEmail);
  const existing = st.chats.get(jid);
  if (existing && existing.unreadCount > 0) {
    clearChatUnread(st, jid);
    scheduleSaveStore(userEmail, st);
  }
  if (st.socket && st.status === "connected") {
    const msgs = st.messages.get(jid) || [];
    const lastIncoming = [...msgs].reverse().find((m) => !m.fromMe);
    if (lastIncoming) {
      const raw = st.rawMessages.get(`${jid}::${lastIncoming.id}`);
      if (raw?.key) {
        await st.socket.readMessages([raw.key]).catch(() => null);
      }
    }
  }
}

export async function syncWhatsAppReadState(userEmail: string) {
  const st = getOrCreateState(userEmail);
  if (st.socket && st.status === "connected") {
    lastAppStateSyncMap.set(userEmail.toLowerCase(), Date.now());
    await st.socket
      .resyncAppState(["regular", "regular_low", "regular_high"], false)
      .catch(() => null);
  }
  reconcileReadFromLastMessages(st);
  saveStoreNow(userEmail, st);
}

async function ensureConnectedSocket(userEmail: string): Promise<{
  st: WaClientState;
  sock: WASocket;
}> {
  const st = getOrCreateState(userEmail);
  if (st.socket && st.status === "connected") {
    return { st, sock: st.socket };
  }
  if (!hasSavedWhatsAppSession(userEmail)) {
    throw new Error("WhatsApp is not linked. Please scan QR or enter pairing code.");
  }
  if (!st.isConnecting && st.status !== "connecting") {
    await connectWhatsApp(userEmail, undefined, Boolean(st.socket));
  }
  for (let i = 0; i < 40; i++) {
    if (st.socket && st.status === "connected") {
      return { st, sock: st.socket };
    }
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error(
    st.lastError || "WhatsApp is reconnecting. Please click 'Click to retry' at top and try again."
  );
}

export async function sendWhatsAppText(
  userEmail: string,
  jid: string,
  text: string,
  quotedId?: string
) {
  const { st, sock } = await ensureConnectedSocket(userEmail);
  const quoted = quotedId ? st.rawMessages.get(`${jid}::${quotedId}`) : undefined;
  const sent = await sock.sendMessage(
    jid,
    { text },
    quoted ? { quoted } : undefined
  );
  if (sent) {
    recordIncomingMessage(st, sent);
    scheduleSaveStore(userEmail, st);
  }
}

export async function sendWhatsAppMedia(
  userEmail: string,
  jid: string,
  input: {
    base64: string;
    mimeType: string;
    fileName: string;
    caption?: string;
  }
) {
  const { st, sock } = await ensureConnectedSocket(userEmail);
  const buf = Buffer.from(input.base64, "base64");
  const isImage = input.mimeType.startsWith("image/");
  const isVideo = input.mimeType.startsWith("video/");
  const sent = await sock.sendMessage(
    jid,
    isImage
      ? { image: buf, mimetype: input.mimeType, caption: input.caption || "" }
      : isVideo
      ? { video: buf, mimetype: input.mimeType, caption: input.caption || "" }
      : {
          document: buf,
          mimetype: input.mimeType || "application/octet-stream",
          fileName: input.fileName || "file",
          caption: input.caption || "",
        }
  );
  if (sent) {
    recordIncomingMessage(st, sent);
    const msgId = sent.key?.id;
    const targetJid = sent.key?.remoteJid || jid;
    if (msgId && buf.length > 0) {
      const cacheKey = `${targetJid}::${msgId}`;
      const mediaEntry = {
        buffer: buf,
        mimeType: input.mimeType || "application/octet-stream",
        fileName: input.fileName || `whatsapp-${msgId}`,
      };
      st.mediaCache?.set(cacheKey, mediaEntry);
      if (st.mediaCache && st.mediaCache.size > 40) {
        const oldestKey = st.mediaCache.keys().next().value;
        if (oldestKey) st.mediaCache.delete(oldestKey);
      }
    }
    scheduleSaveStore(userEmail, st);
  }
}

function getMediaDiskPaths(userEmail: string, cacheKey: string) {
  const dir = path.join(getAuthDir(userEmail), "media");
  const hash = createHash("sha1").update(cacheKey).digest("hex");
  return {
    dir,
    binPath: path.join(dir, `${hash}.bin`),
    metaPath: path.join(dir, `${hash}.json`),
    refPath: path.join(dir, `${hash}.pb`),
  };
}

function writeDiskMediaRef(userEmail: string, cacheKey: string, msg: WAMessage) {
  try {
    const { dir, refPath } = getMediaDiskPaths(userEmail, cacheKey);
    if (fs.existsSync(refPath)) return;
    fs.mkdirSync(dir, { recursive: true });
    const bytes = proto.WebMessageInfo.encode(msg as proto.IWebMessageInfo).finish();
    fs.writeFileSync(refPath, bytes);
  } catch {
    // Media ref persistence is best-effort
  }
}

function readDiskMediaRef(userEmail: string, cacheKey: string): WAMessage | null {
  try {
    const { refPath } = getMediaDiskPaths(userEmail, cacheKey);
    if (!fs.existsSync(refPath)) return null;
    const bytes = fs.readFileSync(refPath);
    return proto.WebMessageInfo.decode(bytes) as unknown as WAMessage;
  } catch {
    return null;
  }
}

function readDiskMedia(
  userEmail: string,
  cacheKey: string
): {
  buffer: Buffer;
  mimeType: string;
  fileName: string;
  fileSize?: number;
  width?: number;
  height?: number;
} | null {
  try {
    const { binPath, metaPath } = getMediaDiskPaths(userEmail, cacheKey);
    if (!fs.existsSync(binPath) || !fs.existsSync(metaPath)) return null;
    const buffer = fs.readFileSync(binPath);
    const meta = JSON.parse(fs.readFileSync(metaPath, "utf8")) as {
      mimeType?: string;
      fileName?: string;
      fileSize?: number;
      width?: number;
      height?: number;
    };
    if (!buffer || buffer.length === 0) return null;
    return {
      buffer,
      mimeType: meta.mimeType || "application/octet-stream",
      fileName: meta.fileName || "whatsapp-media",
      fileSize: meta.fileSize || buffer.length,
      width: meta.width,
      height: meta.height,
    };
  } catch {
    return null;
  }
}

export async function forwardWhatsAppMessage(
  userEmail: string,
  fromJid: string,
  messageId: string,
  toJid: string
) {
  const { st, sock } = await ensureConnectedSocket(userEmail);
  const raw = st.rawMessages.get(`${fromJid}::${messageId}`);
  if (!raw) {
    throw new Error("Message not found to forward.");
  }
  const sent = await sock.sendMessage(toJid, { forward: raw });
  if (sent) {
    recordIncomingMessage(st, sent);
    scheduleSaveStore(userEmail, st);
  }
}

const historyFetchInFlight = new Map<string, Promise<void>>();
const mediaDownloadInFlight = new Map<
  string,
  Promise<{
    buffer: Buffer;
    mimeType: string;
    fileName: string;
    fileSize?: number;
    width?: number;
    height?: number;
  } | null>
>();

async function extractImageDimensions(
  buffer: Buffer,
  mimeType: string
): Promise<{ width?: number; height?: number }> {
  if (!mimeType.startsWith("image/")) return {};
  try {
    const meta = await sharp(buffer).metadata();
    return {
      width: typeof meta.width === "number" ? meta.width : undefined,
      height: typeof meta.height === "number" ? meta.height : undefined,
    };
  } catch {
    return {};
  }
}

function updateStoredMediaMetadata(
  userEmail: string,
  st: WaClientState,
  jid: string,
  messageId: string,
  meta: {
    fileSize?: number;
    width?: number;
    height?: number;
    mimeType?: string;
    isMediaDownloaded?: boolean;
    mediaStatus: "pending" | "downloading" | "downloaded" | "failed";
    mediaError?: string;
  }
) {
  let changed = false;
  for (const candJid of resolveMappedJids(st, jid)) {
    const list = st.messages.get(candJid);
    if (!list) continue;
    const idx = list.findIndex((m) => m.id === messageId);
    if (idx === -1) continue;
    const updated = [...list];
    updated[idx] = {
      ...updated[idx],
      fileSize: meta.fileSize ?? updated[idx].fileSize,
      width: meta.width ?? updated[idx].width,
      height: meta.height ?? updated[idx].height,
      mimeType: meta.mimeType || updated[idx].mimeType,
      isMediaDownloaded: meta.isMediaDownloaded ?? updated[idx].isMediaDownloaded,
      mediaStatus: meta.mediaStatus,
      mediaError: meta.mediaError,
      originalUrl:
        updated[idx].originalUrl ||
        `/api/whatsapp?downloadJid=${encodeURIComponent(candJid)}&messageId=${encodeURIComponent(messageId)}`,
    };
    st.messages.set(candJid, updated);
    changed = true;
  }
  if (changed) scheduleSaveStore(userEmail, st);
}

async function downloadAndPersistOriginalMedia(
  userEmail: string,
  st: WaClientState,
  jid: string,
  messageId: string,
  raw: WAMessage,
  socketOverride?: WASocket | null
): Promise<{
  buffer: Buffer;
  mimeType: string;
  fileName: string;
  fileSize?: number;
  width?: number;
  height?: number;
} | null> {
  const cacheKey = `${jid}::${messageId}`;
  const existingDisk = readDiskMedia(userEmail, cacheKey);
  if (existingDisk) {
    st.mediaCache?.set(cacheKey, existingDisk);
    updateStoredMediaMetadata(userEmail, st, jid, messageId, {
      fileSize: existingDisk.fileSize ?? existingDisk.buffer.length,
      width: existingDisk.width,
      height: existingDisk.height,
      mimeType: existingDisk.mimeType,
      isMediaDownloaded: true,
      mediaStatus: "downloaded",
      mediaError: undefined,
    });
    return existingDisk;
  }

  const flightKey = `${userEmail.toLowerCase()}::${cacheKey}`;
  const existingFlight = mediaDownloadInFlight.get(flightKey);
  if (existingFlight) return existingFlight;

  const task = (async () => {
    const sock = socketOverride ?? (st.socket && st.status === "connected" ? st.socket : null);
    if (!sock) {
      console.warn("[WhatsApp Media] Cannot download original media: socket not connected", {
        messageId,
        jid,
        status: st.status,
      });
      return null;
    }
    const parsed = extractMessageContent(raw);
    const unwrapped = unwrapInnerMessage(raw.message);
    const imgMsg = unwrapped?.imageMessage;
    updateStoredMediaMetadata(userEmail, st, jid, messageId, {
      mediaStatus: "downloading",
      mediaError: undefined,
    });
    console.info("[WhatsApp Media] Starting downloadMediaMessage", {
      messageId,
      jid,
      hasCompleteWAMessage: Boolean(raw?.key && raw?.message),
      hasImageMessage: Boolean(imgMsg),
      hasMediaKey: Boolean(imgMsg?.mediaKey && imgMsg.mediaKey.length > 0),
      hasDirectPath: Boolean(imgMsg?.directPath),
      mimeType: parsed.mimeType,
    });
    try {
      const buf = (await downloadMediaMessage(
        raw,
        "buffer",
        {},
        {
          logger: pino({ level: "silent" }) as unknown as NonNullable<
            Parameters<typeof makeWASocket>[0]["logger"]
          >,
          reuploadRequest: sock.updateMediaMessage,
        }
      )) as Buffer;
      if (!Buffer.isBuffer(buf) || buf.length === 0) {
        throw new Error("downloadMediaMessage returned an empty buffer.");
      }
      const mimeType = parsed.mimeType || "application/octet-stream";
      const ext = mimeType.split("/")[1]?.split(";")[0]?.replace(/[^a-z0-9]/gi, "") || "bin";
      const fileName = parsed.fileName || `whatsapp-${messageId}.${ext}`;
      const dims = await extractImageDimensions(buf, mimeType);
      const result = {
        buffer: buf,
        mimeType,
        fileName,
        fileSize: buf.length,
        width: dims.width,
        height: dims.height,
      };
      st.mediaCache?.set(cacheKey, result);
      if (st.mediaCache && st.mediaCache.size > 40) {
        const oldestKey = st.mediaCache.keys().next().value;
        if (oldestKey) st.mediaCache.delete(oldestKey);
      }
      updateStoredMediaMetadata(userEmail, st, jid, messageId, {
        fileSize: buf.length,
        width: dims.width,
        height: dims.height,
        mimeType,
        isMediaDownloaded: true,
        mediaStatus: "downloaded",
        mediaError: undefined,
      });
      console.info("[WhatsApp Media] Original media streamed on-demand (zero disk .bin)", {
        messageId,
        jid,
        bufferBytes: buf.length,
        mimeType,
        width: dims.width,
        height: dims.height,
        storedUrl: `/api/whatsapp?downloadJid=${encodeURIComponent(jid)}&messageId=${encodeURIComponent(messageId)}`,
      });
      return result;
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      console.error("[WhatsApp Media] downloadMediaMessage failed:", {
        messageId,
        jid,
        error: msg,
        stack: err instanceof Error ? err.stack : undefined,
      });
      updateStoredMediaMetadata(userEmail, st, jid, messageId, {
        isMediaDownloaded: false,
        mediaStatus: "failed",
        mediaError: msg,
      });
      return null;
    }
  })().finally(() => {
    mediaDownloadInFlight.delete(flightKey);
  });

  mediaDownloadInFlight.set(flightKey, task);
  return task;
}

function findRawMessage(
  st: WaClientState,
  userEmail: string,
  candidateJids: string[],
  messageId: string
): WAMessage | undefined {
  for (const candJid of candidateJids) {
    const key = `${candJid}::${messageId}`;
    const found = st.rawMessages.get(key) || readDiskMediaRef(userEmail, key) || undefined;
    if (found) return found;
  }
  const suffix = `::${messageId}`;
  for (const [k, v] of st.rawMessages.entries()) {
    if (k.endsWith(suffix)) return v;
  }
  return undefined;
}

export async function downloadWhatsAppMedia(
  userEmail: string,
  jid: string,
  messageId: string,
  options?: { allowThumbnailFallback?: boolean }
): Promise<{
  buffer: Buffer;
  mimeType: string;
  fileName: string;
  fileSize?: number;
  width?: number;
  height?: number;
  isThumbnail?: boolean;
} | null> {
  const st = getOrCreateState(userEmail);
  const candidateJids = resolveMappedJids(st, jid);
  const primaryCacheKey = `${jid}::${messageId}`;
  let mediaSocket = st.socket && st.status === "connected" ? st.socket : null;

  // Old messages may only have their protobuf reference persisted. Reconnect
  // before trying to resolve/download the original CDN media instead of
  // immediately failing and leaving the UI with a broken image.
  if (!mediaSocket) {
    try {
      mediaSocket = (await ensureConnectedSocket(userEmail)).sock;
    } catch (err) {
      console.warn("[WhatsApp Media] socket unavailable for original media:", err);
    }
  }

  for (const candJid of candidateJids) {
    const key = `${candJid}::${messageId}`;
    const cached = st.mediaCache?.get(key);
    if (cached) return cached;
  }

  for (const candJid of candidateJids) {
    const key = `${candJid}::${messageId}`;
    const diskCached = readDiskMedia(userEmail, key);
    if (diskCached) {
      st.mediaCache?.set(primaryCacheKey, diskCached);
      return diskCached;
    }
  }

  let raw = findRawMessage(st, userEmail, candidateJids, messageId);

  if (!raw && mediaSocket) {
    let targetList: WaMessageItem[] = [];
    let targetIdx = -1;
    let anchorJid = jid;
    for (const candJid of candidateJids) {
      const list = st.messages.get(candJid) || [];
      const idx = list.findIndex((m) => m.id === messageId);
      if (idx >= 0) {
        targetList = list;
        targetIdx = idx;
        anchorJid = candJid;
        break;
      }
    }
    const target = targetIdx >= 0 ? targetList[targetIdx] : undefined;
    if (target) {
      const anchor = targetIdx + 1 < targetList.length ? targetList[targetIdx + 1] : target;
      const anchorTsMs =
        anchor.timestamp > 1_000_000_000_000
          ? anchor.timestamp
          : (anchor.timestamp || Math.floor(Date.now() / 1000)) * 1000;
      const flightKey = `${userEmail.toLowerCase()}::${anchorJid}::${anchor.id}`;
      let inflight = historyFetchInFlight.get(flightKey);
      if (!inflight) {
        inflight = (async () => {
          try {
            console.info("[WhatsApp Media] Requesting fetchMessageHistory", {
              anchorJid,
              messageId,
              anchorId: anchor.id,
              anchorTsMs,
            });
            await mediaSocket!.fetchMessageHistory(
              25,
              { remoteJid: anchorJid, fromMe: anchor.fromMe, id: anchor.id },
              anchorTsMs + 1000
            );
          } catch (err) {
            console.warn("[WhatsApp Media] fetchMessageHistory failed:", err);
          }
          for (let w = 0; w < 24; w++) {
            await new Promise((r) => setTimeout(r, 300));
            if (findRawMessage(st, userEmail, candidateJids, messageId)) break;
          }
        })().finally(() => {
          historyFetchInFlight.delete(flightKey);
        });
        historyFetchInFlight.set(flightKey, inflight);
      }
      await inflight;
      raw = findRawMessage(st, userEmail, candidateJids, messageId);
      if (!raw) {
        console.warn("[WhatsApp Media] raw message still missing after fetchMessageHistory", {
          jid,
          anchorJid,
          messageId,
          anchorId: anchor.id,
          anchorTsMs,
        });
      }
    } else {
      console.warn("[WhatsApp Media] target message not in st.messages", {
        jid,
        messageId,
        candidateJids,
      });
    }
  } else if (!raw) {
    console.warn("[WhatsApp Media] cannot fetch history, socket status:", st.status, {
      jid,
      messageId,
    });
  }
  if (!raw) {
    if (options?.allowThumbnailFallback) {
      for (const candJid of candidateJids) {
        const persisted = (st.messages.get(candJid) || []).find((m) => m.id === messageId);
        if (persisted?.thumbnailDataUrl?.startsWith("data:image/jpeg;base64,")) {
          const b64 = persisted.thumbnailDataUrl.slice("data:image/jpeg;base64,".length);
          return {
            buffer: Buffer.from(b64, "base64"),
            mimeType: "image/jpeg",
            fileName: persisted.fileName || `whatsapp-${messageId}.jpg`,
            isThumbnail: true,
          };
        }
      }
    }
    return null;
  }
  st.rawMessages.set(primaryCacheKey, raw);
  writeDiskMediaRef(userEmail, primaryCacheKey, raw);
  const downloaded = await downloadAndPersistOriginalMedia(
    userEmail,
    st,
    jid,
    messageId,
    raw,
    mediaSocket
  );
  if (downloaded) return downloaded;

  if (options?.allowThumbnailFallback) {
    const parsed = extractMessageContent(raw);
    const thumb =
      raw.message &&
      (unwrapInnerMessage(raw.message)?.imageMessage?.jpegThumbnail ||
        unwrapInnerMessage(raw.message)?.videoMessage?.jpegThumbnail ||
        unwrapInnerMessage(raw.message)?.documentMessage?.jpegThumbnail);
    if (thumb) {
      const thumbBuf = typeof thumb === "string" ? Buffer.from(thumb, "base64") : Buffer.from(thumb);
      if (thumbBuf.length > 0) {
        return {
          buffer: thumbBuf,
          mimeType: "image/jpeg",
          fileName: parsed.fileName || `whatsapp-${messageId}.jpg`,
          isThumbnail: true,
        };
      }
    }
  }
  return null;
}

export async function togglePinWhatsAppChat(
  userEmail: string,
  jid: string,
  pin: boolean
): Promise<void> {
  const st = getOrCreateState(userEmail);
  const existing = st.chats.get(jid);
  if (existing) {
    st.chats.set(jid, { ...existing, isPinned: pin });
  }
  if (st.socket && st.status === "connected") {
    await st.socket.chatModify({ pin }, jid).catch(() => null);
  }
  scheduleSaveStore(userEmail, st);
}

export async function toggleArchiveWhatsAppChat(
  userEmail: string,
  jid: string,
  archive: boolean
): Promise<void> {
  const st = getOrCreateState(userEmail);
  const existing = st.chats.get(jid);
  if (existing) {
    st.chats.set(jid, {
      ...existing,
      isArchived: archive,
      isPinned: archive ? false : existing.isPinned,
    });
  }
  if (st.socket && st.status === "connected") {
    const msgs = st.messages.get(jid) || [];
    const last = msgs[msgs.length - 1];
    const raw = last ? st.rawMessages.get(`${jid}::${last.id}`) : undefined;
    await st.socket
      .chatModify(
        {
          archive,
          lastMessages: raw?.key
            ? [{ key: raw.key, messageTimestamp: raw.messageTimestamp }]
            : [{ key: { remoteJid: jid, id: last?.id || "" }, messageTimestamp: Math.floor((last?.timestamp || Date.now()) / 1000) }],
        },
        jid
      )
      .catch(() => null);
  }
  scheduleSaveStore(userEmail, st);
}

export async function checkWhatsAppAccount(
  userEmail: string,
  phoneInput: string
): Promise<{
  exists: boolean;
  jid?: string;
  phone?: string;
  name?: string;
  error?: string;
}> {
  const digits = phoneInput.replace(/\D/g, "");
  if (digits.length < 7) {
    return { exists: false, error: "Enter a valid phone number with country code." };
  }
  const st = getOrCreateState(userEmail);
  const tail10 = digits.slice(-10);

  for (const chat of st.chats.values()) {
    if (chat.isGroup) continue;
    const cDigits = (chat.phone || chat.jid.split("@")[0] || "").replace(/\D/g, "");
    if (cDigits === digits || (tail10.length === 10 && cDigits.endsWith(tail10))) {
      return {
        exists: true,
        jid: chat.jid,
        phone: cDigits,
        name: chat.name || cDigits,
      };
    }
  }

  if (!st.socket || st.status !== "connected") {
    return {
      exists: false,
      error: "WhatsApp is not connected. Connect WhatsApp first to verify this number.",
    };
  }

  try {
    const candidates = digits.length === 10 ? [`91${digits}`, digits] : [digits];
    const results = await st.socket.onWhatsApp(...candidates);
    const match = Array.isArray(results) ? results.find((r) => r?.exists) : undefined;
    if (!match?.jid) {
      return {
        exists: false,
        error: "This number does not have an active WhatsApp account.",
      };
    }
    const cleanPhone = match.jid.split("@")[0].replace(/\D/g, "") || digits;
    const contactName = st.contacts.get(match.jid) || st.chats.get(match.jid)?.name || cleanPhone;
    return {
      exists: true,
      jid: match.jid,
      phone: cleanPhone,
      name: contactName,
    };
  } catch {
    return {
      exists: false,
      error: "Could not verify WhatsApp number right now.",
    };
  }
}

export interface WaMediaAuditSummary {
  totalHistoricalImages: number;
  alreadyStored: number; // Category A
  memoryOrUrlAccessible: number; // Category B
  recoverableFromPayload: number; // Category C
  thumbnailOnly: number; // Category D
  downloadFailed: number; // Category E
  noMetadata: number; // Category F
  remainingRecoverable: number;
}

export interface WaRecoveryProgress {
  running: boolean;
  startedAt: number | null;
  finishedAt: number | null;
  totalImages: number;
  processed: number;
  alreadyStored: number;
  recovered: number;
  thumbnailOnly: number;
  missingMetadata: number;
  failed: number;
  remainingRecoverable: number;
  lastError?: string;
}

const recoveryJobs = new Map<string, WaRecoveryProgress>();

export function getHistoricalMediaRecoveryProgress(userEmail: string): WaRecoveryProgress | null {
  return recoveryJobs.get(userEmail.toLowerCase()) || null;
}

export function auditHistoricalWhatsAppImages(userEmail: string): {
  audit: WaMediaAuditSummary;
  candidates: Array<{
    jid: string;
    item: WaMessageItem;
    category: "A" | "B" | "C" | "D" | "E" | "F";
    raw?: WAMessage;
  }>;
} {
  const st = getOrCreateState(userEmail);
  const audit: WaMediaAuditSummary = {
    totalHistoricalImages: 0,
    alreadyStored: 0,
    memoryOrUrlAccessible: 0,
    recoverableFromPayload: 0,
    thumbnailOnly: 0,
    downloadFailed: 0,
    noMetadata: 0,
    remainingRecoverable: 0,
  };
  const candidates: Array<{
    jid: string;
    item: WaMessageItem;
    category: "A" | "B" | "C" | "D" | "E" | "F";
    raw?: WAMessage;
  }> = [];

  for (const [jid, list] of st.messages.entries()) {
    for (const item of list) {
      if (item.mediaType !== "image") continue;
      audit.totalHistoricalImages++;
      const candidateJids = resolveMappedJids(st, jid);
      let diskFound = false;
      for (const candJid of candidateJids) {
        if (readDiskMedia(userEmail, `${candJid}::${item.id}`)) {
          diskFound = true;
          break;
        }
      }
      if (diskFound) {
        audit.alreadyStored++;
        candidates.push({ jid, item, category: "A" });
        continue;
      }

      let memFound = false;
      for (const candJid of candidateJids) {
        if (st.mediaCache?.get(`${candJid}::${item.id}`)) {
          memFound = true;
          break;
        }
      }
      const raw = findRawMessage(st, userEmail, candidateJids, item.id);
      const imgMsg = raw?.message ? unwrapInnerMessage(raw.message)?.imageMessage : undefined;
      const hasKeys = Boolean(imgMsg?.mediaKey && imgMsg.mediaKey.length > 0 && imgMsg?.directPath);

      if (memFound || (raw && hasKeys && item.mediaStatus !== "failed")) {
        if (memFound) {
          audit.memoryOrUrlAccessible++;
          candidates.push({ jid, item, category: "B", raw });
        } else {
          audit.recoverableFromPayload++;
          candidates.push({ jid, item, category: "C", raw });
        }
        if (!item.mediaRecoveryExhausted) audit.remainingRecoverable++;
        continue;
      }

      if (item.mediaStatus === "failed") {
        audit.downloadFailed++;
        candidates.push({ jid, item, category: "E", raw });
        if (!item.mediaRecoveryExhausted && raw && hasKeys) {
          audit.remainingRecoverable++;
        }
        continue;
      }

      if (item.thumbnailDataUrl) {
        audit.thumbnailOnly++;
        candidates.push({ jid, item, category: "D", raw });
        continue;
      }

      audit.noMetadata++;
      candidates.push({ jid, item, category: "F" });
    }
  }

  return { audit, candidates };
}

export async function runHistoricalMediaRecovery(
  userEmail: string,
  options?: { batchSize?: number; delayMs?: number; maxPerRun?: number }
): Promise<WaRecoveryProgress> {
  const key = userEmail.toLowerCase();
  const existingJob = recoveryJobs.get(key);
  if (existingJob?.running) {
    return existingJob;
  }

  const st = getOrCreateState(userEmail);
  const { audit, candidates } = auditHistoricalWhatsAppImages(userEmail);
  const batchSize = Math.max(1, Math.min(options?.batchSize ?? 5, 10));
  const delayMs = Math.max(250, options?.delayMs ?? 800);
  const maxPerRun = Math.max(1, options?.maxPerRun ?? 50);

  const progress: WaRecoveryProgress = {
    running: true,
    startedAt: Date.now(),
    finishedAt: null,
    totalImages: audit.totalHistoricalImages,
    processed: 0,
    alreadyStored: audit.alreadyStored,
    recovered: 0,
    thumbnailOnly: audit.thumbnailOnly,
    missingMetadata: audit.noMetadata,
    failed: audit.downloadFailed,
    remainingRecoverable: audit.remainingRecoverable,
  };
  recoveryJobs.set(key, progress);

  try {
    // Reconcile Category A metadata if store.json missed isMediaDownloaded
    for (const c of candidates) {
      if (c.category === "A" && !c.item.isMediaDownloaded) {
        const disk = readDiskMedia(userEmail, `${c.jid}::${c.item.id}`);
        if (disk) {
          updateStoredMediaMetadata(userEmail, st, c.jid, c.item.id, {
            fileSize: disk.fileSize ?? disk.buffer.length,
            width: disk.width,
            height: disk.height,
            mimeType: disk.mimeType,
            isMediaDownloaded: true,
            mediaStatus: "downloaded",
          });
        }
      }
    }

    const recoverable = candidates
      .filter(
        (c) =>
          (c.category === "B" || c.category === "C" || c.category === "E") &&
          !c.item.mediaRecoveryExhausted &&
          c.raw
      )
      .slice(0, maxPerRun);

    for (let i = 0; i < recoverable.length; i += batchSize) {
      const batch = recoverable.slice(i, i + batchSize);
      for (const entry of batch) {
        if (!st.socket || st.status !== "connected") {
          progress.lastError = "WhatsApp socket disconnected during recovery; can resume on reconnect.";
          break;
        }
        progress.processed++;
        const res = await downloadAndPersistOriginalMedia(
          userEmail,
          st,
          entry.jid,
          entry.item.id,
          entry.raw!,
          st.socket
        );
        if (res) {
          progress.recovered++;
          progress.remainingRecoverable = Math.max(0, progress.remainingRecoverable - 1);
        } else {
          progress.failed++;
          const list = st.messages.get(entry.jid);
          if (list) {
            const idx = list.findIndex((m) => m.id === entry.item.id);
            if (idx >= 0) {
              const retries = (list[idx].mediaRetryCount || 0) + 1;
              const updated = [...list];
              updated[idx] = {
                ...updated[idx],
                mediaRetryCount: retries,
                mediaRecoveryExhausted: retries >= 3,
                mediaStatus: "failed",
              };
              st.messages.set(entry.jid, updated);
              scheduleSaveStore(userEmail, st);
            }
          }
        }
        await new Promise((r) => setTimeout(r, delayMs));
      }
    }
  } finally {
    progress.running = false;
    progress.finishedAt = Date.now();
    const postAudit = auditHistoricalWhatsAppImages(userEmail).audit;
    progress.alreadyStored = postAudit.alreadyStored;
    progress.remainingRecoverable = postAudit.remainingRecoverable;
  }

  return progress;
}
