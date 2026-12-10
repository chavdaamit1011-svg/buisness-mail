import React from "react";
import MailWorkspace from "../components/MailWorkspace";

export default function MailLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <>
      <MailWorkspace />
      {children}
    </>
  );
}
