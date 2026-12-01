import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";

const JWT_EXPIRES_IN = "7d";

export interface AuthTokenPayload {
  userId: number;
  email: string;
  role: "admin" | "user";
}

function getJwtSecret(): string {
  return process.env.JWT_SECRET || "dev-only-insecure-secret-change-in-env";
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
