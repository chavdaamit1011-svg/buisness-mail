import { NextRequest, NextResponse } from "next/server";

const EMAIL_RE = /^[^\s@<>()[\]\\,;:\x00-\x1f\x7f]+@[^\s@<>()[\]\\,;:\x00-\x1f\x7f]+\.[^\s@<>()[\]\\,;:\x00-\x1f\x7f]{2,}$/;
const DOMAIN_RE = /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/i;
const HEADER_INJECTION_RE = /[\r\n\x00]/;

export type ValidationResult<T> =
  | { ok: true; data: T }
  | { ok: false; response: NextResponse };

export function validationError(message: string): NextResponse {
  return NextResponse.json({ ok: false, error: message }, { status: 400 });
}

export async function parseJsonObject(
  req: NextRequest
): Promise<ValidationResult<Record<string, unknown>>> {
  let raw: unknown;
  try {
    raw = await req.json();
  } catch {
    return { ok: false, response: validationError("Invalid JSON request body.") };
  }
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return { ok: false, response: validationError("Request body must be a JSON object.") };
  }
  return { ok: true, data: raw as Record<string, unknown> };
}

export function assertString(
  val: unknown,
  field: string,
  opts: { min?: number; max?: number; allowNewlines?: boolean; required?: boolean } = {}
): string | null {
  const { min = 0, max = 500, allowNewlines = false, required = false } = opts;
  if (val === undefined || val === null) {
    if (required) throw new Error(`${field} is required.`);
    return null;
  }
  if (typeof val !== "string") {
    throw new Error(`${field} must be a string.`);
  }
  if (!allowNewlines && HEADER_INJECTION_RE.test(val)) {
    throw new Error(`${field} contains invalid control characters.`);
  }
  const trimmed = allowNewlines ? val : val.trim();
  if (required && trimmed.length === 0) {
    throw new Error(`${field} is required.`);
  }
  if (trimmed.length > 0 && trimmed.length < min) {
    throw new Error(`${field} must be at least ${min} characters.`);
  }
  if (trimmed.length > max) {
    throw new Error(`${field} must not exceed ${max} characters.`);
  }
  return trimmed;
}

export function assertEmail(
  val: unknown,
  field: string,
  required = true
): string | null {
  const str = assertString(val, field, { min: 3, max: 254, required });
  if (str === null || str === "") return null;
  const normalized = str.toLowerCase();
  if (!EMAIL_RE.test(normalized)) {
    throw new Error(`${field} must be a valid email address.`);
  }
  return normalized;
}

export function assertEmailList(val: unknown, field: string): string | undefined {
  const str = assertString(val, field, { max: 4000, required: false });
  if (!str) return undefined;
  const parts = str
    .split(",")
    .map((p) => p.trim())
    .filter(Boolean);
  if (parts.length > 100) {
    throw new Error(`${field} exceeds maximum of 100 recipients.`);
  }
  for (const part of parts) {
    const addr = (part.match(/<([^>]+)>/)?.[1] || part).trim().toLowerCase();
    if (!EMAIL_RE.test(addr)) {
      throw new Error(`${field} contains an invalid email address.`);
    }
  }
  return str;
}

export function assertDomain(val: unknown, field: string): string {
  const str = assertString(val, field, { min: 3, max: 253, required: true })!;
  const clean = str.toLowerCase().replace(/\.$/, "");
  if (!DOMAIN_RE.test(clean)) {
    throw new Error(`${field} must be a valid domain name.`);
  }
  return clean;
}

export function assertPort(val: unknown, field: string): number | undefined {
  if (val === undefined || val === null || val === "") return undefined;
  const num = typeof val === "number" ? val : Number(val);
  if (!Number.isInteger(num) || num < 1 || num > 65535) {
    throw new Error(`${field} must be an integer between 1 and 65535.`);
  }
  return num;
}

export function assertEnum<T extends string>(
  val: unknown,
  field: string,
  allowed: readonly T[],
  required = false
): T | undefined {
  if (val === undefined || val === null || val === "") {
    if (required) throw new Error(`${field} is required.`);
    return undefined;
  }
  if (typeof val !== "string" || !(allowed as readonly string[]).includes(val)) {
    throw new Error(`${field} must be one of: ${allowed.join(", ")}.`);
  }
  return val as T;
}

export function validateLoginInput(body: Record<string, unknown>) {
  try {
    const email = assertEmail(body.email, "email", true)!;
    const password = assertString(body.password, "password", {
      min: 1,
      max: 512,
      allowNewlines: false,
      required: true,
    })!;
    const providerHint = assertEnum(body.providerHint, "providerHint", [
      "auto",
      "stalwart",
      "gmail-app",
      "gmail-oauth",
      "yahoo-app",
      "zoho-app",
      "outlook-app",
      "custom-imap",
    ] as const);
    const customImapHost = assertString(body.customImapHost, "customImapHost", {
      max: 253,
    });
    const customImapPort = assertPort(body.customImapPort, "customImapPort");
    const customSmtpHost = assertString(body.customSmtpHost, "customSmtpHost", {
      max: 253,
    });
    const customSmtpPort = assertPort(body.customSmtpPort, "customSmtpPort");

    return {
      ok: true as const,
      data: {
        email,
        password,
        providerHint,
        customImapHost: customImapHost || undefined,
        customImapPort,
        customSmtpHost: customSmtpHost || undefined,
        customSmtpPort,
      },
    };
  } catch (err) {
    return {
      ok: false as const,
      response: validationError(
        err instanceof Error ? err.message : "Invalid login input."
      ),
    };
  }
}

export function validateMailActionInput(body: Record<string, unknown>) {
  try {
    const folder = assertString(body.folder, "folder", {
      min: 1,
      max: 120,
      required: true,
    })!;
    const action = assertEnum(
      body.action,
      "action",
      ["read", "unread", "star", "unstar", "trash", "archive", "spam", "delete"] as const,
      true
    )!;
    if (!Array.isArray(body.uids) || body.uids.length === 0 || body.uids.length > 500) {
      throw new Error("uids must be a non-empty array of at most 500 items.");
    }
    const uids = body.uids.map((u) => {
      const s = String(u ?? "").trim();
      if (!/^\d{1,18}$/.test(s)) {
        throw new Error("Each uid must be a valid numeric identifier.");
      }
      return s;
    });
    const accountEmail = assertEmail(body.accountEmail, "accountEmail", false);
    return {
      ok: true as const,
      data: { folder, action, uids, accountEmail: accountEmail || undefined },
    };
  } catch (err) {
    return {
      ok: false as const,
      response: validationError(
        err instanceof Error ? err.message : "Invalid mail action payload."
      ),
    };
  }
}
