import React from "react";
import OwnerWorkspace from "../components/OwnerWorkspace";

export default function OwnerLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <>
      <OwnerWorkspace />
      {children}
    </>
  );
}
