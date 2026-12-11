import React, { Suspense } from "react";
import { notFound } from "next/navigation";
import type { OwnerTab } from "../../components/OwnerWorkspace";

const VALID_TABS: OwnerTab[] = ["dashboard", "users", "dns", "reports"];

export function generateStaticParams() {
  return VALID_TABS.map((tab) => ({ tab }));
}

async function OwnerTabValidator({
  params,
}: {
  params: Promise<{ tab: string }>;
}) {
  const { tab } = await params;
  if (!VALID_TABS.includes(tab as OwnerTab)) {
    notFound();
  }
  return null;
}

export default function OwnerTabPage({
  params,
}: {
  params: Promise<{ tab: string }>;
}) {
  return (
    <Suspense fallback={null}>
      <OwnerTabValidator params={params} />
    </Suspense>
  );
}
