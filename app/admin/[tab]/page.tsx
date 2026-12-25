import React, { Suspense } from "react";
import { notFound } from "next/navigation";
import type { AdminTab } from "../../components/AdminWorkspace";

const VALID_TABS: AdminTab[] = ["dashboard", "domains", "mailboxes", "reports", "api-keys"];

export function generateStaticParams() {
  return VALID_TABS.map((tab) => ({ tab }));
}

async function AdminTabValidator({
  params,
}: {
  params: Promise<{ tab: string }>;
}) {
  const { tab } = await params;
  if (!VALID_TABS.includes(tab as AdminTab)) {
    notFound();
  }
  return null;
}

export default function AdminTabPage({
  params,
}: {
  params: Promise<{ tab: string }>;
}) {
  return (
    <Suspense fallback={null}>
      <AdminTabValidator params={params} />
    </Suspense>
  );
}
