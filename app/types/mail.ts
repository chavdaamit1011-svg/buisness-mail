export type FolderId =
  | "all-inboxes"
  | "inbox"
  | "starred"
  | "snoozed"
  | "sent"
  | "drafts"
  | "important"
  | "scheduled"
  | "archive"
  | "all"
  | "spam"
  | "trash";

export type CategoryTab = "primary" | "promotions" | "social" | "updates";

export interface BusinessLabel {
  id: string;
  name: string;
  color: string;
  bgColor: string;
  textColor: string;
  parentId?: string | null;
  showInList?: "show" | "show_if_unread" | "hide";
  showInMessageList?: "show" | "hide";
}

export interface EmailAttachment {
  id: string;
  name: string;
  size: string;
  type: string;
  downloadUrl?: string;
}

export type DeliveryStatusType =
  | "queued"
  | "sending"
  | "sent"
  | "delivered"
  | "opened"
  | "read"
  | "read_receipt"
  | "clicked"
  | "deferred"
  | "bounced"
  | "failed";

export interface TrackingEventItem {
  eventId: string;
  trackingId: string;
  eventType: DeliveryStatusType;
  source: "smtp" | "dsn" | "pixel" | "mdn" | "click" | "onebox";
  classification:
    | "human_unverified"
    | "automated"
    | "suspected_automated"
    | "unknown"
    | "system";
  occurredAt: string;
  receivedAt: string;
  metadata?: Record<string, unknown>;
}

export interface EmailMessage {
  id: string;
  senderName: string;
  senderEmail: string;
  senderAvatarUrl?: string;
  recipientAvatarUrl?: string;
  recipientName?: string;
  senderCompany?: string;
  recipientEmail: string;
  accountEmail?: string;
  cc?: string[];
  subject: string;
  snippet: string;
  body: string;
  bodyHtml?: string;
  unsubscribeUrl?: string;
  sourceFolder?: string;
  timestamp: string;
  dateMs?: number;
  folder: FolderId;
  category: CategoryTab;
  isRead: boolean;
  isStarred: boolean;
  starColor?: "gold" | "blue" | "green" | "purple";
  isPinned?: boolean;
  isMuted?: boolean;
  snoozedUntil?: string | null;
  scheduledAt?: string | null;
  isImportant: boolean;
  labels: string[];
  attachments?: EmailAttachment[];
  securityStatus?: {
    spf: "PASS" | "FAIL" | "NEUTRAL";
    dkim: "PASS" | "FAIL";
    dmarc: "PASS" | "NONE";
    tls: boolean;
  };
  threadCount?: number;
  trackingId?: string;
  deliveryStatus?: DeliveryStatusType;
  sentAt?: string;
  deliveredAt?: string;
  readAt?: string;
  readCount?: number;
  openedAt?: string;
  lastOpenedAt?: string;
  openCount?: number;
  openClassification?: string;
  clickCount?: number;
  firstClickedAt?: string;
  lastClickedAt?: string;
  mdnReceivedAt?: string;
  bounceReason?: string;
  smtpResponse?: string;
  editedAt?: string;
  groupId?: number;
  groupName?: string;
  groupSenderEmail?: string;
  groupMemberCount?: number;
}

export interface SmtpConfig {
  host: string;
  port: number;
  security: "STARTTLS" | "SSL/TLS" | "NONE";
  username: string;
  password: string;
  senderDomain: string;
  dkimSelector: string;
  dailyLimit: number;
  sentToday: number;
  connected: boolean;
}

export const EMPTY_SMTP_CONFIG: SmtpConfig = {
  host: "",
  port: 587,
  security: "STARTTLS",
  username: "",
  password: "",
  senderDomain: "",
  dkimSelector: "",
  dailyLimit: 0,
  sentToday: 0,
  connected: false,
};
