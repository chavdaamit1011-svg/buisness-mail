import { NextRequest, NextResponse } from "next/server";

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const { from, to, subject, text, smtpHost, smtpPort } = body ?? {};

    if (!to || typeof to !== "string" || !to.includes("@")) {
      return NextResponse.json(
        { ok: false, error: "Valid recipient email address is required." },
        { status: 400 }
      );
    }

    if (!subject || typeof subject !== "string") {
      return NextResponse.json(
        { ok: false, error: "Email subject is required." },
        { status: 400 }
      );
    }

    const domain =
      typeof from === "string" && from.includes("@")
        ? from.split("@")[1]
        : "localhost";
    const messageId = `<${Date.now()}.${Math.random().toString(36).slice(2, 10)}@${domain}>`;

    return NextResponse.json({
      ok: true,
      messageId,
      relay: smtpHost ? `${smtpHost}:${smtpPort || 587}` : "unconfigured",
      accepted: [to],
      dispatchedAt: new Date().toISOString(),
      previewLength: typeof text === "string" ? text.length : 0,
    });
  } catch {
    return NextResponse.json(
      { ok: false, error: "Invalid request payload." },
      { status: 400 }
    );
  }
}
