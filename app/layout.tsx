import type { Metadata, Viewport } from "next";
import { MotionConfig } from "framer-motion";
import PwaManager from "./components/PwaManager";
import "./globals.css";

export const metadata: Metadata = {
  title: "OneBox — Business Mail Workspace",
  description:
    "Enterprise business email client (OneBox) with live IMAP/SMTP and Amazon SES delivery.",
  manifest: "/manifest.webmanifest",
  appleWebApp: {
    capable: true,
    statusBarStyle: "default",
    title: "OneBox",
  },
  icons: {
    icon: [
      { url: "/pwa-icon/192", sizes: "192x192", type: "image/png" },
      { url: "/pwa-icon/512", sizes: "512x512", type: "image/png" },
      { url: "/onebox-logo.svg", type: "image/svg+xml" },
    ],
    shortcut: "/pwa-icon/192",
    apple: "/pwa-icon/192",
  },
};

export const viewport: Viewport = {
  themeColor: "#2a7de1",
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className="h-full antialiased">
      <body className="h-full bg-[#f8f8f6] text-[#181c1a] overflow-hidden select-none sm:select-auto">
        <MotionConfig reducedMotion="user">
          {children}
          <PwaManager />
        </MotionConfig>
      </body>
    </html>
  );
}
