import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "SMPT-Server — Business Mail Workspace",
  description:
    "Enterprise Gmail-style business email client with integrated SMTP relay configuration and domain authentication.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className="h-full antialiased">
      <body className="h-full bg-[#f6f8fc] text-[#1f1f1f] overflow-hidden select-none sm:select-auto">
        {children}
      </body>
    </html>
  );
}
