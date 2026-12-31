import { NextResponse } from "next/server";

/**
 * Logs full error details server-side for debugging while returning a safe,
 * generic error message to the client (preventing stack trace, path, or raw DB leakage).
 */
export function serverError(
  context: string,
  err: unknown,
  publicMessage = "An unexpected server error occurred. Please try again later."
): NextResponse {
  console.error(`[${context}]`, err);
  return NextResponse.json({ ok: false, error: publicMessage }, { status: 500 });
}
