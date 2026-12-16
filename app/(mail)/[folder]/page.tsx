import React, { Suspense } from "react";
import { notFound } from "next/navigation";
import { FolderId } from "../../types/mail";

const VALID_FOLDERS: FolderId[] = [
  "all-inboxes",
  "inbox",
  "starred",
  "snoozed",
  "sent",
  "drafts",
  "important",
  "scheduled",
  "archive",
  "all",
  "spam",
  "trash",
];

export function generateStaticParams() {
  return VALID_FOLDERS.map((folder) => ({ folder }));
}

async function FolderValidator({
  params,
}: {
  params: Promise<{ folder: string }>;
}) {
  const { folder } = await params;
  if (!VALID_FOLDERS.includes(folder as FolderId)) {
    notFound();
  }
  return null;
}

export default function FolderPage({
  params,
}: {
  params: Promise<{ folder: string }>;
}) {
  return (
    <Suspense fallback={null}>
      <FolderValidator params={params} />
    </Suspense>
  );
}
