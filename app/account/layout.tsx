import React from "react";
import AccountWorkspace from "../components/AccountWorkspace";

export default function AccountLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <>
      <AccountWorkspace />
      {children}
    </>
  );
}
