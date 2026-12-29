import { NextRequest, NextResponse } from "next/server";

const PROTECTED_PREFIXES = [
  "/inbox",
  "/sent",
  "/drafts",
  "/starred",
  "/snoozed",
  "/scheduled",
  "/spam",
  "/trash",
  "/all-inboxes",
  "/admin",
  "/owner",
  "/whatsapp",
  "/unified",
  "/account",
  "/mail/original",
];

function isProtectedPath(pathname: string): boolean {
  return PROTECTED_PREFIXES.some(
    (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`)
  );
}

export function middleware(req: NextRequest) {
  const { pathname, searchParams } = req.nextUrl;
  const hasSession = Boolean(req.cookies.get("smpt_token")?.value);

  if (isProtectedPath(pathname)) {
    if (!hasSession) {
      const loginUrl = new URL("/login", req.url);
      const res = NextResponse.redirect(loginUrl);
      res.headers.set("Cache-Control", "no-store, no-cache, must-revalidate, private");
      return res;
    }

    const res = NextResponse.next();
    res.headers.set("Cache-Control", "no-store, no-cache, must-revalidate, private");
    res.headers.set("Pragma", "no-cache");
    res.headers.set("Expires", "0");
    return res;
  }

  if (pathname === "/login" && hasSession && searchParams.get("add") !== "1") {
    const inboxUrl = new URL("/inbox", req.url);
    const res = NextResponse.redirect(inboxUrl);
    res.headers.set("Cache-Control", "no-store, no-cache, must-revalidate, private");
    return res;
  }

  return NextResponse.next();
}

export const config = {
  matcher: [
    "/login",
    "/inbox/:path*",
    "/sent/:path*",
    "/drafts/:path*",
    "/starred/:path*",
    "/snoozed/:path*",
    "/scheduled/:path*",
    "/spam/:path*",
    "/trash/:path*",
    "/all-inboxes/:path*",
    "/admin/:path*",
    "/owner/:path*",
    "/whatsapp/:path*",
    "/unified/:path*",
    "/account/:path*",
    "/mail/original",
  ],
};
