import crypto from "node:crypto";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import { NextRequest } from "next/server";

const JWT_EXPIRES_IN = "7d";

export interface AuthTokenPayload {
  userId: number;
  email: string;
  role: "admin" | "user";
  encryptedPass?: string;
}

function getJwtSecret(): string {
  return process.env.JWT_SECRET || "dev-only-insecure-secret-change-in-env";
}

function getAesKey(): Buffer {
  return crypto.createHash("sha256").update(getJwtSecret()).digest();
}

export function encryptMailSecret(plain: string): string {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", getAesKey(), iv);
  const encrypted = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${iv.toString("hex")}:${tag.toString("hex")}:${encrypted.toString("hex")}`;
}

export function decryptMailSecret(payload: string): string {
  const [ivHex, tagHex, dataHex] = payload.split(":");
  if (!ivHex || !tagHex || !dataHex) return "";
  const decipher = crypto.createDecipheriv(
    "aes-256-gcm",
    getAesKey(),
    Buffer.from(ivHex, "hex")
  );
  decipher.setAuthTag(Buffer.from(tagHex, "hex"));
  const decrypted = Buffer.concat([
    decipher.update(Buffer.from(dataHex, "hex")),
    decipher.final(),
  ]);
  return decrypted.toString("utf8");
}

export async function hashPassword(plain: string): Promise<string> {
  return bcrypt.hash(plain, 12);
}

export async function verifyPassword(plain: string, hash: string): Promise<boolean> {
  return bcrypt.compare(plain, hash);
}

export function signAuthToken(payload: AuthTokenPayload): string {
  return jwt.sign(payload, getJwtSecret(), { expiresIn: JWT_EXPIRES_IN });
}

export function verifyAuthToken(token: string): AuthTokenPayload {
  return jwt.verify(token, getJwtSecret()) as AuthTokenPayload;
}

export function getSessionFromRequest(
  req: NextRequest
): { email: string; password: string; role: "admin" | "user" } | null {
  const token = req.cookies.get("smpt_token")?.value;
  if (!token) return null;
  try {
    const decoded = verifyAuthToken(token);
    const password = decoded.encryptedPass
      ? decryptMailSecret(decoded.encryptedPass)
      : "";
    return {
      email: decoded.email,
      password,
      role: decoded.role,
    };
  } catch {
    return null;
  }
}

export function isAdminRequest(authHeader: string | null): boolean {
  const adminKey = process.env.ADMIN_API_KEY;
  if (!adminKey) return false;
  if (!authHeader) return false;
  const token = authHeader.replace(/^Bearer\s+/i, "").trim();
  if (token === adminKey) return true;
  try {
    const decoded = verifyAuthToken(token);
    return decoded.role === "admin";
  } catch {
    return false;
  }
}
