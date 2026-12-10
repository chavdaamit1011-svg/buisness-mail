import { NextRequest, NextResponse } from "next/server";
import { getSessionFromRequest } from "@/lib/services/auth.service";
import { sendMailViaSmtp } from "@/lib/services/smtp.service";

export async function POST(req: NextRequest) {
  try {
    const session = getSessionFromRequest(req);
    const body = await req.json();
    const {
      from,
      to,
      cc,
      subject,
      text,
      html,
      attachments,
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

    const resolvedUser = smtpUser || session?.email || process.env.SMTP_USER;
    const resolvedPass = smtpPass || session?.password || process.env.SMTP_PASS;
    const resolvedFrom = from || session?.email || resolvedUser || "noreply@localhost";

    const result = await sendMailViaSmtp({
      from: resolvedFrom,
      to,
      cc,
      subject,
      text: typeof text === "string" ? text : "",
      html: typeof html === "string" ? html : undefined,
      attachments: Array.isArray(attachments) ? attachments : undefined,
      smtpHost,
      smtpPort,
      smtpUser: resolvedUser,
      smtpPass: resolvedPass,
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
