import { NextRequest, NextResponse } from "next/server";
import { sendMailViaSmtp } from "@/lib/services/smtp.service";

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const {
      from,
      to,
      cc,
      subject,
      text,
      html,
      smtpHost,
      smtpPort,
      smtpUser,
      smtpPass,
      smtpSecure,
    } = body ?? {};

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

    const result = await sendMailViaSmtp({
      from: from || process.env.SMTP_USER || "noreply@localhost",
      to,
      cc,
      subject,
      text: typeof text === "string" ? text : "",
      html,
      smtpHost,
      smtpPort,
      smtpUser,
      smtpPass,
      smtpSecure,
    });

    return NextResponse.json({ ok: true, ...result });
  } catch (err) {
    return NextResponse.json(
      {
        ok: false,
        error:
          err instanceof Error ? err.message : "Failed to dispatch email.",
      },
      { status: 502 }
    );
  }
}
