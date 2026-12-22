import React, { Suspense } from "react";
import MailWorkspace from "../components/MailWorkspace";

export default function MailLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <>
      <Suspense fallback={null}>
        <MailWorkspace />
      </Suspense>
      {children}
    </>
  );
}
