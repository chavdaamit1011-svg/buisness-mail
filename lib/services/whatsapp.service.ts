import fs from "node:fs";
import path from "node:path";
import pino from "pino";
import QRCode from "qrcode";
import makeWASocket, {
  Browsers,
  DisconnectReason,
  downloadMediaMessage,
  fetchLatestBaileysVersion,
  useMultiFileAuthState,
  type WAMessage,
  type WASocket,
} from "@whiskeysockets/baileys";

export interface WaChatItem {
  jid: string;
  name: string;
  avatarUrl?: string | null;
  unreadCount: number;
  lastMessageText: string;
  lastMessageAt: number;
  isGroup: boolean;
}

export interface WaMessageItem {
  id: string;
  jid: string;
  fromMe: boolean;
  senderName: string;
  text: string;
  timestamp: number;
  mediaType?: "image" | "document" | "video" | "audio";
  fileName?: string;
  mimeType?: string;
  hasMedia?: boolean;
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
  socket: WASocket | null;
  chats: Map<string, WaChatItem>;
  contacts: Map<string, string>;
  profilePics: Map<string, string | null>;
  messages: Map<string, WaMessageItem[]>;
  rawMessages: Map<string, WAMessage>;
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
  const dir = path.join(process.cwd(), ".wa-auth", getSafeUserKey(userEmail));
  fs.mkdirSync(dir, { recursive: true });
  return dir;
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
      socket: null,
      chats: new Map(),
      contacts: new Map(),
      profilePics: new Map(),
      messages: new Map(),
      rawMessages: new Map(),
    };
    clientsMap.set(key, st);
  } else {
    if (!st.chats) st.chats = new Map();
    if (!st.contacts) st.contacts = new Map();
    if (!st.profilePics) st.profilePics = new Map();
    if (!st.messages) st.messages = new Map();
    if (!st.rawMessages) st.rawMessages = new Map();
    if (st.myAvatarUrl === undefined) st.myAvatarUrl = null;
  }
  return st;
}

function extractMessageContent(msg: WAMessage): {
  text: string;
  mediaType?: "image" | "document" | "video" | "audio";
  fileName?: string;
  mimeType?: string;
  hasMedia: boolean;
  quotedText?: string;
} {
  const m = msg.message;
  if (!m) return { text: "", hasMedia: false };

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
      text: m.imageMessage.caption || "Photo",
      mediaType: "image",
      mimeType: m.imageMessage.mimetype || "image/jpeg",
      hasMedia: true,
      quotedText,
    };
  }
  if (m.documentMessage) {
    return {
      text: m.documentMessage.caption || m.documentMessage.fileName || "Document",
      mediaType: "document",
      fileName: m.documentMessage.fileName || "file",
      mimeType: m.documentMessage.mimetype || "application/octet-stream",
      hasMedia: true,
      quotedText,
    };
  }
  if (m.videoMessage) {
    return {
      text: m.videoMessage.caption || "Video",
      mediaType: "video",
      mimeType: m.videoMessage.mimetype || "video/mp4",
      hasMedia: true,
      quotedText,
    };
  }
  if (m.audioMessage) {
    return {
      text: "Voice / Audio message",
      mediaType: "audio",
      mimeType: m.audioMessage.mimetype || "audio/ogg",
      hasMedia: true,
      quotedText,
    };
  }
  return { text: "[Message]", hasMedia: false, quotedText };
}

function recordIncomingMessage(
  st: WaClientState,
  msg: WAMessage
) {
  const jid = msg.key?.remoteJid;
  const id = msg.key?.id;
  if (!jid || !id || jid === "status@broadcast") return;

  const parsed = extractMessageContent(msg);
  const tsSec = Number(msg.messageTimestamp || Math.floor(Date.now() / 1000));
  const tsMs = tsSec > 1e12 ? tsSec : tsSec * 1000;

  const item: WaMessageItem = {
    id,
    jid,
    fromMe: Boolean(msg.key?.fromMe),
    senderName: msg.pushName || jid.split("@")[0],
    text: parsed.text,
    timestamp: tsMs,
    mediaType: parsed.mediaType,
    fileName: parsed.fileName,
    mimeType: parsed.mimeType,
    hasMedia: parsed.hasMedia,
    quotedText: parsed.quotedText,
  };

  st.rawMessages.set(`${jid}::${id}`, msg);

  const list = st.messages.get(jid) || [];
  if (!list.some((x) => x.id === id)) {
    const next = [...list, item].sort((a, b) => a.timestamp - b.timestamp);
    st.messages.set(jid, next.slice(-150));
  }

  const prevChat = st.chats.get(jid);
  st.chats.set(jid, {
    jid,
    name:
      prevChat?.name && prevChat.name !== jid.split("@")[0]
        ? prevChat.name
        : !msg.key?.fromMe && msg.pushName
        ? msg.pushName
        : prevChat?.name || jid.split("@")[0],
    unreadCount: prevChat?.unreadCount || 0,
    lastMessageText: parsed.text,
    lastMessageAt: Math.max(prevChat?.lastMessageAt || 0, tsMs),
    isGroup: jid.endsWith("@g.us"),
  });
}

export async function connectWhatsApp(
  userEmail: string,
  pairingPhone?: string
): Promise<void> {
  const st = getOrCreateState(userEmail);
  const cleanPhone = pairingPhone ? pairingPhone.replace(/[^0-9]/g, "") : "";
  if (cleanPhone && cleanPhone.length < 8) {
    throw new Error("Enter a valid phone number with country code (e.g. 919876543210).");
  }

  if (cleanPhone && st.socket && st.status !== "connected") {
    try {
      st.socket.end(undefined);
    } catch {
      // ignore
    }
    st.socket = null;
    st.status = "disconnected";
  }

  if (st.socket && (st.status === "connecting" || st.status === "connected" || st.status === "qr")) {
    return;
  }

  const authDir = getAuthDir(userEmail);
  if (cleanPhone) {
    fs.rmSync(authDir, { recursive: true, force: true });
    fs.mkdirSync(authDir, { recursive: true });
  }

  st.status = "connecting";
  st.lastError = null;
  st.qrDataUrl = null;
  st.pairingCode = null;

  // eslint-disable-next-line react-hooks/rules-of-hooks
  const { state, saveCreds } = await useMultiFileAuthState(authDir);
  const { version } = await fetchLatestBaileysVersion().catch(() => ({
    version: [2, 3000, 1015901307] as [number, number, number],
  }));

  const sock = makeWASocket({
    version,
    auth: state,
    logger: pino({ level: "silent" }) as unknown as NonNullable<Parameters<typeof makeWASocket>[0]["logger"]>,
    printQRInTerminal: false,
    browser: Browsers.ubuntu("Chrome"),
    syncFullHistory: true,
    markOnlineOnConnect: true,
    keepAliveIntervalMs: 25_000,
    connectTimeoutMs: 60_000,
  });

  const fetchAvatar = async (jid: string) => {
    if (!jid || st.profilePics.has(jid)) return;
    st.profilePics.set(jid, null);
    try {
      const url = await sock.profilePictureUrl(jid, "image");
      if (url) {
        st.profilePics.set(jid, url);
        const existing = st.chats.get(jid);
        if (existing) {
          st.chats.set(jid, { ...existing, avatarUrl: url });
        }
      }
    } catch {
      // privacy settings or no avatar
    }
  };

  st.socket = sock;
  let pairingRequested = false;

  sock.ev.on("creds.update", saveCreds);

  sock.ev.on("connection.update", async (update) => {
    const { connection, lastDisconnect, qr } = update;
    if (qr) {
      if (cleanPhone && !pairingRequested && !state.creds.registered) {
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
      st.qrDataUrl = null;
      st.pairingCode = null;
      st.lastError = null;
      const rawId = sock.user?.id || "";
      st.phoneNumber = rawId.split(":")[0] || null;
      st.pushName = sock.user?.name || null;
      if (st.phoneNumber) {
        const myJid = `${st.phoneNumber}@s.whatsapp.net`;
        sock
          .profilePictureUrl(myJid, "image")
          .then((u) => {
            if (u) st.myAvatarUrl = u;
          })
          .catch(() => null);
      }
      // Fetch avatars for top 20 chats
      const topJids = Array.from(st.chats.keys()).slice(0, 20);
      topJids.forEach((j) => void fetchAvatar(j));
    } else if (connection === "close") {
      const code = (
        lastDisconnect?.error as { output?: { statusCode?: number } } | undefined
      )?.output?.statusCode;
      const loggedOut = code === DisconnectReason.loggedOut;
      const restartRequired = code === DisconnectReason.restartRequired;
      st.socket = null;
      if (loggedOut) {
        st.status = "disconnected";
        st.qrDataUrl = null;
        st.pairingCode = null;
        st.phoneNumber = null;
        st.pushName = null;
        st.myAvatarUrl = null;
        fs.rmSync(authDir, { recursive: true, force: true });
      } else if (restartRequired || !st.pairingCode) {
        // Keep status as 'connecting' on transient drops so UI doesn't flash back to QR
        st.status = "connecting";
        setTimeout(() => {
          void connectWhatsApp(userEmail);
        }, 1200);
      } else {
        st.status = "disconnected";
      }
    }
  });

  const applyContactNames = (
    list: Array<{ id?: string; name?: string | null; notify?: string | null; verifiedName?: string | null }>
  ) => {
    for (const c of list) {
      if (!c.id) continue;
      const bestName = c.name || c.verifiedName || c.notify || "";
      if (!bestName) continue;
      st.contacts.set(c.id, bestName);
      const existing = st.chats.get(c.id);
      if (existing) {
        st.chats.set(c.id, { ...existing, name: bestName });
      }
    }
  };

  sock.ev.on("contacts.upsert", applyContactNames);
  sock.ev.on("contacts.update", applyContactNames);

  sock.ev.on("messaging-history.set", ({ chats, contacts, messages }) => {
    if (Array.isArray(contacts)) {
      applyContactNames(contacts);
    }
    for (const c of chats) {
      if (!c.id || c.id === "status@broadcast") continue;
      const prev = st.chats.get(c.id);
      const ts = Number(c.conversationTimestamp || 0) * 1000;
      const contactName = st.contacts.get(c.id);
      st.chats.set(c.id, {
        jid: c.id,
        name: contactName || c.name || prev?.name || c.id.split("@")[0],
        avatarUrl: st.profilePics.get(c.id) ?? prev?.avatarUrl ?? null,
        unreadCount: c.unreadCount || prev?.unreadCount || 0,
        lastMessageText: prev?.lastMessageText || "",
        lastMessageAt: Math.max(prev?.lastMessageAt || 0, ts),
        isGroup: c.id.endsWith("@g.us"),
      });
      void fetchAvatar(c.id);
    }
    for (const m of messages) {
      recordIncomingMessage(st, m);
    }
  });

  sock.ev.on("chats.upsert", (chats) => {
    for (const c of chats) {
      if (!c.id || c.id === "status@broadcast") continue;
      const prev = st.chats.get(c.id);
      const ts = Number(c.conversationTimestamp || 0) * 1000;
      const contactName = st.contacts.get(c.id);
      st.chats.set(c.id, {
        jid: c.id,
        name: contactName || c.name || prev?.name || c.id.split("@")[0],
        avatarUrl: st.profilePics.get(c.id) ?? prev?.avatarUrl ?? null,
        unreadCount: c.unreadCount ?? prev?.unreadCount ?? 0,
        lastMessageText: prev?.lastMessageText || "",
        lastMessageAt: Math.max(prev?.lastMessageAt || 0, ts),
        isGroup: c.id.endsWith("@g.us"),
      });
      void fetchAvatar(c.id);
    }
  });

  sock.ev.on("messages.upsert", ({ messages }) => {
    for (const m of messages) {
      recordIncomingMessage(st, m);
      const jid = m.key?.remoteJid;
      if (jid && jid !== "status@broadcast") {
        void fetchAvatar(jid);
      }
    }
  });
}

export function hasSavedWhatsAppSession(userEmail: string): boolean {
  const credsPath = path.join(getAuthDir(userEmail), "creds.json");
  return fs.existsSync(credsPath);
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
    st.phoneNumber = null;
    st.pushName = null;
    st.chats.clear();
    st.messages.clear();
    st.rawMessages.clear();
    fs.rmSync(getAuthDir(userEmail), { recursive: true, force: true });
  }
}

export function getWhatsAppState(userEmail: string, jid?: string | null) {
  const st = getOrCreateState(userEmail);
  const chats = Array.from(st.chats.values())
    .map((c) => ({
      ...c,
      name: st.contacts?.get(c.jid) || c.name,
      avatarUrl: st.profilePics?.get(c.jid) ?? c.avatarUrl ?? null,
    }))
    .sort((a, b) => b.lastMessageAt - a.lastMessageAt);
  return {
    status: st.status,
    qrDataUrl: st.qrDataUrl,
    pairingCode: st.pairingCode,
    phoneNumber: st.phoneNumber,
    pushName: st.pushName,
    myAvatarUrl: st.myAvatarUrl,
    lastError: st.lastError,
    chats,
    messages: jid ? st.messages.get(jid) || [] : undefined,
  };
}

export async function sendWhatsAppText(
  userEmail: string,
  jid: string,
  text: string,
  quotedId?: string
) {
  const st = getOrCreateState(userEmail);
  if (!st.socket || st.status !== "connected") {
    throw new Error("WhatsApp is not connected.");
  }
  const quoted = quotedId ? st.rawMessages.get(`${jid}::${quotedId}`) : undefined;
  const sent = await st.socket.sendMessage(
    jid,
    { text },
    quoted ? { quoted } : undefined
  );
  if (sent) {
    recordIncomingMessage(st, sent);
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
  const st = getOrCreateState(userEmail);
  if (!st.socket || st.status !== "connected") {
    throw new Error("WhatsApp is not connected.");
  }
  const buf = Buffer.from(input.base64, "base64");
  const isImage = input.mimeType.startsWith("image/");
  const isVideo = input.mimeType.startsWith("video/");
  const sent = await st.socket.sendMessage(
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
  }
}

export async function forwardWhatsAppMessage(
  userEmail: string,
  fromJid: string,
  messageId: string,
  toJid: string
) {
  const st = getOrCreateState(userEmail);
  if (!st.socket || st.status !== "connected") {
    throw new Error("WhatsApp is not connected.");
  }
  const raw = st.rawMessages.get(`${fromJid}::${messageId}`);
  if (!raw) {
    throw new Error("Message not found to forward.");
  }
  const sent = await st.socket.sendMessage(toJid, { forward: raw });
  if (sent) {
    recordIncomingMessage(st, sent);
  }
}

export async function downloadWhatsAppMedia(
  userEmail: string,
  jid: string,
  messageId: string
): Promise<{ buffer: Buffer; mimeType: string; fileName: string } | null> {
  const st = getOrCreateState(userEmail);
  const raw = st.rawMessages.get(`${jid}::${messageId}`);
  if (!raw || !st.socket) return null;
  const buf = (await downloadMediaMessage(
    raw,
    "buffer",
    {},
    {
      logger: pino({ level: "silent" }) as unknown as NonNullable<Parameters<typeof makeWASocket>[0]["logger"]>,
      reuploadRequest: st.socket.updateMediaMessage,
    }
  )) as Buffer;
  const parsed = extractMessageContent(raw);
  return {
    buffer: buf,
    mimeType: parsed.mimeType || "application/octet-stream",
    fileName: parsed.fileName || `whatsapp-${messageId}`,
  };
}

export function startNewWhatsAppChat(userEmail: string, phoneInput: string): WaChatItem {
  const st = getOrCreateState(userEmail);
  const digits = phoneInput.replace(/[^0-9]/g, "");
  if (digits.length < 8) {
    throw new Error("Enter a valid phone number with country code (e.g. 919876543210).");
  }
  const jid = `${digits}@s.whatsapp.net`;
  const existing = st.chats.get(jid);
  if (existing) return existing;
  const chat: WaChatItem = {
    jid,
    name: `+${digits}`,
    unreadCount: 0,
    lastMessageText: "",
    lastMessageAt: Date.now(),
    isGroup: false,
  };
  st.chats.set(jid, chat);
  return chat;
}
