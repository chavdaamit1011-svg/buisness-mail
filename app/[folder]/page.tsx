import { notFound } from "next/navigation";
import MailWorkspace from "../components/MailWorkspace";
import { FolderId } from "../types/mail";

const VALID_FOLDERS: FolderId[] = [
  "inbox",
  "starred",
  "snoozed",
  "sent",
  "drafts",
  "spam",
  "trash",
];

export function generateStaticParams() {
  return VALID_FOLDERS.map((folder) => ({ folder }));
}

export default async function FolderPage({
  params,
}: {
  params: Promise<{ folder: string }>;
}) {
  const { folder } = await params;
  if (!VALID_FOLDERS.includes(folder as FolderId)) {
    notFound();
  }
  return <MailWorkspace initialFolder={folder as FolderId} />;
}
