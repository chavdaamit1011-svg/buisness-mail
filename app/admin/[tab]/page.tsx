import { notFound } from "next/navigation";
import AdminWorkspace, { AdminTab } from "../../components/AdminWorkspace";

const VALID_TABS: AdminTab[] = ["dashboard", "domains", "mailboxes", "reports"];

export function generateStaticParams() {
  return VALID_TABS.map((tab) => ({ tab }));
}

export default async function AdminTabPage({
  params,
}: {
  params: Promise<{ tab: string }>;
}) {
  const { tab } = await params;
  if (!VALID_TABS.includes(tab as AdminTab)) {
    notFound();
  }
  return <AdminWorkspace initialTab={tab as AdminTab} />;
}
