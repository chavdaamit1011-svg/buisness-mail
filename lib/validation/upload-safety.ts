const BLOCKED_EXTENSIONS = new Set([
  "exe",
  "bat",
  "cmd",
  "msi",
  "ps1",
  "sh",
  "bash",
  "vbs",
  "vbe",
  "js",
  "jse",
  "wsf",
  "wsh",
  "scr",
  "dll",
  "com",
  "pif",
  "hta",
  "cpl",
  "jar",
]);

export function sanitizeFilename(raw: string): string {
  const base = raw.replace(/^.*[/\\]/, "").replace(/[\x00-\x1f\x7f]/g, "").trim();
  return base.slice(0, 180) || "attachment";
}

function hasExecutableMagicBytes(buf: Buffer): boolean {
  if (buf.length < 4) return false;
  // Windows PE / MZ
  if (buf[0] === 0x4d && buf[1] === 0x5a) return true;
  // Linux ELF
  if (buf[0] === 0x7f && buf[1] === 0x45 && buf[2] === 0x4c && buf[3] === 0x46) {
    return true;
  }
  // Mach-O
  if (
    (buf[0] === 0xfe && buf[1] === 0xed && buf[2] === 0xfa && (buf[3] === 0xce || buf[3] === 0xcf)) ||
    (buf[0] === 0xcf && buf[1] === 0xfa && buf[2] === 0xed && buf[3] === 0xfe)
  ) {
    return true;
  }
  // Shebang script (#!)
  if (buf[0] === 0x23 && buf[1] === 0x21) return true;
  return false;
}

export function validateAttachmentUpload(input: {
  filename: unknown;
  content: unknown;
  contentType?: unknown;
}): { ok: true; filename: string; content: string; contentType: string; bytes: number } | { ok: false; error: string } {
  if (typeof input.filename !== "string" || typeof input.content !== "string") {
    return { ok: false, error: "Invalid attachment format." };
  }
  const filename = sanitizeFilename(input.filename);
  const ext = filename.includes(".") ? filename.split(".").pop()?.toLowerCase() || "" : "";
  if (BLOCKED_EXTENSIONS.has(ext)) {
    return { ok: false, error: `Executable file type (.${ext}) is not permitted.` };
  }

  const cleanB64 = input.content.replace(/\s+/g, "");
  const buf = Buffer.from(cleanB64, "base64");
  if (buf.length === 0) {
    return { ok: false, error: `Attachment "${filename}" is empty or invalid base64.` };
  }
  if (hasExecutableMagicBytes(buf)) {
    return { ok: false, error: `Attachment "${filename}" contains blocked executable content.` };
  }

  const contentType =
    typeof input.contentType === "string" && input.contentType.trim()
      ? input.contentType.trim().slice(0, 120)
      : "application/octet-stream";

  return { ok: true, filename, content: cleanB64, contentType, bytes: buf.length };
}

function matchesImageMagicBytes(mime: string, buf: Buffer): boolean {
  if (buf.length < 4) return false;
  if (mime === "image/png") {
    return buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47;
  }
  if (mime === "image/jpeg" || mime === "image/jpg") {
    return buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff;
  }
  if (mime === "image/gif") {
    return buf[0] === 0x47 && buf[1] === 0x49 && buf[2] === 0x46 && buf[3] === 0x38;
  }
  if (mime === "image/webp") {
    return (
      buf.length >= 12 &&
      buf.subarray(0, 4).toString("ascii") === "RIFF" &&
      buf.subarray(8, 12).toString("ascii") === "WEBP"
    );
  }
  if (mime === "image/svg+xml") {
    const text = buf.toString("utf8");
    if (!/<svg[\s>]/i.test(text)) return false;
    if (/<script[\s>]|on\w+\s*=|javascript:|<foreignObject[\s>]/i.test(text)) {
      return false;
    }
    return true;
  }
  return false;
}

export function validateImageDataUrl(
  rawUrl: string,
  maxBytes = 2 * 1024 * 1024
): { ok: true; url: string } | { ok: false; error: string } {
  const trimmed = rawUrl.trim();
  if (/^https?:\/\//i.test(trimmed)) {
    if (trimmed.length > 2048) {
      return { ok: false, error: "Image URL is too long." };
    }
    return { ok: true, url: trimmed };
  }

  const match = trimmed.match(
    /^data:(image\/(?:png|jpeg|jpg|webp|gif|svg\+xml));base64,([A-Za-z0-9+/=\s]+)$/i
  );
  if (!match) {
    return { ok: false, error: "Unsupported image format. Use PNG, JPEG, WEBP, GIF, or SVG." };
  }

  const mime = match[1].toLowerCase();
  const buf = Buffer.from(match[2].replace(/\s+/g, ""), "base64");
  if (buf.length === 0 || buf.length > maxBytes) {
    return {
      ok: false,
      error: `Image size must be between 1 byte and ${Math.round(maxBytes / (1024 * 1024))} MB.`,
    };
  }
  if (!matchesImageMagicBytes(mime, buf)) {
    return { ok: false, error: "Uploaded file content does not match its declared image type." };
  }
  return { ok: true, url: trimmed };
}
