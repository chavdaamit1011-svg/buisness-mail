import React, { Suspense } from "react";
import { notFound } from "next/navigation";
import type { AccountTab } from "../../components/AccountWorkspace";

const VALID_TABS: AccountTab[] = ["home", "personal", "security", "storage"];

export function generateStaticParams() {
  return VALID_TABS.map((tab) => ({ tab }));
}

async function AccountTabValidator({
  params,
}: {
  params: Promise<{ tab: string }>;
}) {
  const { tab } = await params;
  if (!VALID_TABS.includes(tab as AccountTab)) {
    notFound();
  }
  return null;
}

export default function AccountTabPage({
  params,
}: {
  params: Promise<{ tab: string }>;
}) {
  return (
    <Suspense fallback={null}>
      <AccountTabValidator params={params} />
    </Suspense>
  );
}
